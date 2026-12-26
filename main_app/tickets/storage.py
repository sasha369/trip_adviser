from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.utils.deconstruct import deconstructible


@deconstructible
class PrivateMediaStorage(FileSystemStorage):
    """Хранилище OCR-файлов вне MEDIA_ROOT.

    Nginx раздаёт MEDIA_ROOT как /media/ без авторизации, поэтому скриншоты
    билетов и PDF с персональными данными нужно держать отдельно.
    """

    def __init__(self, **kwargs):
        kwargs.setdefault("location", settings.EXTRACT_ROOT)
        kwargs.setdefault("base_url", None)
        super().__init__(**kwargs)

    def deconstruct(self):
        # location берётся из настроек при старте, а не фиксируется в миграции.
        return ("tickets.storage.PrivateMediaStorage", [], {})
