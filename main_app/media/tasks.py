from celery import shared_task
from django.utils.translation import gettext as _

from .models import Media
from .thumbnails import make_thumbnail


@shared_task(
    name="media.tasks.generate_thumbnail",
    autoretry_for=(Exception,),
    retry_backoff=5,
    retry_jitter=True,
    max_retries=3,
)
def generate_thumbnail(media_id):
    media = Media.objects.filter(pk=media_id).first()
    if media is None:
        # Медиа удалили, пока задача ждала в очереди.
        return "not found"

    if media.kind != "photo":
        return "skipped"

    if media.thumb_path and media.thumb_path.storage.exists(media.thumb_path.name):
        return "skipped"

    with media.original_path.open("rb") as source:
        thumb = make_thumbnail(source)

    if thumb is None:
        raise ValueError(_("Не удалось прочитать изображение"))

    media.thumb_path.save(f"{media.pk}.jpg", thumb, save=True)
    return str(media.pk)
