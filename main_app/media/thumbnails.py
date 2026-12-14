from io import BytesIO

from django.core.files.base import ContentFile
from PIL import Image, ImageOps, UnidentifiedImageError

THUMB_SIZE = (640, 640)
THUMB_QUALITY = 85


def make_thumbnail(upload) -> ContentFile | None:
    """Делает JPEG-превью до 640×640. None — файл не удалось прочитать."""
    upload.seek(0)
    try:
        with Image.open(upload) as image:
            image = ImageOps.exif_transpose(image)
            image.thumbnail(THUMB_SIZE, Image.Resampling.LANCZOS)

            # Прозрачность JPEG не поддерживает — кладём на белый фон.
            if image.mode in {"RGBA", "LA"} or (
                image.mode == "P" and "transparency" in image.info
            ):
                rgba = image.convert("RGBA")
                background = Image.new("RGB", rgba.size, (255, 255, 255))
                background.paste(rgba, mask=rgba.getchannel("A"))
                image = background
            else:
                image = image.convert("RGB")

            buffer = BytesIO()
            image.save(buffer, format="JPEG", quality=THUMB_QUALITY, optimize=True)
    except (UnidentifiedImageError, OSError, ValueError):
        return None
    finally:
        # После Pillow указатель может остаться в конце файла.
        upload.seek(0)

    return ContentFile(buffer.getvalue(), name="thumb.jpg")
