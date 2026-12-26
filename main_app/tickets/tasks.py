import io
import logging

from celery import shared_task
from celery.exceptions import SoftTimeLimitExceeded
from django.utils.translation import gettext as _

from .models import TicketExtraction
from .parsing import parse_ticket_text

logger = logging.getLogger(__name__)


def _source_text(extraction: TicketExtraction) -> str:
    if extraction.input_text:
        return extraction.input_text

    if extraction.source == "image":
        import pytesseract
        from PIL import Image

        with extraction.source_file.open("rb") as fh:
            return pytesseract.image_to_string(
                Image.open(fh),
                lang="rus+eng",
            )

    if extraction.source == "pdf":
        import fitz

        with extraction.source_file.open("rb") as fh:
            with fitz.open(stream=fh.read(), filetype="pdf") as doc:
                text = "\n".join(page.get_text() for page in doc)
                if text.strip():
                    return text

                # Скан без текстового слоя: рендерим страницы и распознаём.
                import pytesseract
                from PIL import Image

                pages = []
                for page in doc:
                    png = page.get_pixmap(dpi=200).tobytes("png")
                    pages.append(
                        pytesseract.image_to_string(
                            Image.open(io.BytesIO(png)),
                            lang="rus+eng",
                        )
                    )
                return "\n".join(pages)

    raise ValueError(_("Нет входных данных для распознавания"))


@shared_task(
    bind=True,
    name="tickets.tasks.extract_ticket_data",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=3,
    soft_time_limit=60,
    time_limit=90,
)
def extract_ticket_data(self, extraction_id):
    extraction = TicketExtraction.objects.filter(pk=extraction_id).first()
    if extraction is None:
        # Заявку успели удалить, пока задача ждала в очереди.
        return "not found"

    if extraction.status == "ready":
        # Идемпотентность: повторная доставка не перезаписывает результат.
        return "already ready"

    TicketExtraction.objects.filter(pk=extraction_id).update(
        status="processing",
        error="",
    )

    try:
        text = _source_text(extraction)
        result = parse_ticket_text(text)

        TicketExtraction.objects.filter(pk=extraction_id).update(
            status="ready",
            result=result,
            error="",
        )

        # Скриншот билета после распознавания больше не нужен.
        if extraction.source_file:
            extraction.source_file.delete(save=False)

        return "ready"

    except (SoftTimeLimitExceeded, ValueError) as exc:
        # Это постоянные ошибки: ретраить бессмысленно.
        TicketExtraction.objects.filter(pk=extraction_id).update(
            status="failed",
            error=str(exc)[:255],
        )
        logger.warning("Ticket extraction %s failed: %s", extraction_id, exc)
        return "failed"

    except Exception as exc:
        if self.request.retries >= self.max_retries:
            TicketExtraction.objects.filter(pk=extraction_id).update(
                status="failed",
                error=str(exc)[:255],
            )
            logger.exception("Ticket extraction %s failed after retries", extraction_id)
            return "failed"
        raise
