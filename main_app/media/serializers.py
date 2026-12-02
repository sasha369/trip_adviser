from io import BytesIO
from pathlib import Path

from django.core.files.base import ContentFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework import serializers
from trips.models import Day, Goal

from .models import Media

MAX_UPLOAD_SIZE = 50 * 1024 * 1024
THUMB_SIZE = (640, 640)
THUMB_QUALITY = 85
KIND_PHOTO = "photo"
KIND_VIDEO = "video"

EXTENSION_KIND = {
    ".jpg": KIND_PHOTO,
    ".jpeg": KIND_PHOTO,
    ".png": KIND_PHOTO,
    ".mp4": KIND_VIDEO,
}

CONTENT_TYPE_KIND = {
    "image/jpeg": KIND_PHOTO,
    "image/png": KIND_PHOTO,
    "video/mp4": KIND_VIDEO,
}


def detect_kind(upload):
    """Определяет kind по расширению и MIME. None — формат не поддержан."""
    ext_kind = EXTENSION_KIND.get(Path(upload.name).suffix.lower())
    if ext_kind is None:
        return None

    mime = (getattr(upload, "content_type", "") or "").lower()
    mime_kind = CONTENT_TYPE_KIND.get(mime)

    if mime_kind is not None and mime_kind != ext_kind: # не совпадают расширения
        return None

    return ext_kind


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


class MediaSerializer(serializers.ModelSerializer):
    day_date = serializers.DateField(source="day.date", read_only=True, allow_null=True)
    day = serializers.PrimaryKeyRelatedField(
        allow_null=True, required=False, queryset=Day.objects.none()
    )
    goal = serializers.PrimaryKeyRelatedField(
        allow_null=True, required=False, queryset=Goal.objects.none()
    )
    kind = serializers.ChoiceField(
        choices=Media.KIND_CHOICES,
        required=False,
    )
    original_path = serializers.FileField(max_length=255)
    thumb_path = serializers.FileField(
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = Media
        fields = [
            "id",
            "trip",
            "day",
            "day_date",
            "goal",
            "kind",
            "original_path",
            "thumb_path",
            "size_bytes",
        ]
        read_only_fields = ["id", "trip", "thumb_path", "size_bytes"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)

        trip = self.context.get("trip")
        if trip is not None:
            self.fields["day"].queryset = trip.days.all()
            self.fields["goal"].queryset = Goal.objects.filter(day__trip=trip)
            return

        # Запасной вариант, если сериализатор используют без trip в контексте.
        request = self.context.get("request")
        if request is not None and request.user.is_authenticated:
            self.fields["day"].queryset = Day.objects.filter(trip__user=request.user)
            self.fields["goal"].queryset = Goal.objects.filter(
                day__trip__user=request.user
            )

    def validate_original_path(self, value):
        if not value.size:
            raise serializers.ValidationError("Файл пустой.")

        if value.size > MAX_UPLOAD_SIZE:
            raise serializers.ValidationError("Файл больше 50 МБ.")

        if detect_kind(value) is None:
            raise serializers.ValidationError("Поддерживаются только JPEG, PNG и MP4.")

        return value

    def validate(self, attrs):
        trip = self.context.get("trip") or getattr(self.instance, "trip", None)
        if trip is None:
            raise serializers.ValidationError(
                {"trip": "Не удалось определить поездку."}
            )

        day = attrs.get("day", getattr(self.instance, "day", None))
        goal = attrs.get("goal", getattr(self.instance, "goal", None))

        if day is not None and day.trip_id != trip.id:
            raise serializers.ValidationError(
                {"day": "День относится к другой поездке."}
            )

        if goal is not None:
            if goal.day.trip_id != trip.id:
                raise serializers.ValidationError(
                    {"goal": "Цель относится к другой поездке."}
                )

            if day is None:
                # Удобство для клиента: goal сам задаёт день.
                attrs["day"] = goal.day
                day = goal.day
            elif goal.day_id != day.id:
                raise serializers.ValidationError(
                    {"goal": "Цель относится к другому дню."}
                )

        upload = attrs.get("original_path")
        if upload is not None:
            detected = detect_kind(upload)
            declared = attrs.get("kind")

            if declared is not None and declared != detected:
                raise serializers.ValidationError(
                    {"kind": f"Для этого файла тип должен быть «{detected}»."}
                )

            # Клиент может не передавать kind — ставим определённый сервером.
            attrs["kind"] = detected

        return attrs

    def create(self, validated_data):
        trip = validated_data.pop("trip", None) or self.context.get("trip")
        if trip is None:
            raise serializers.ValidationError(
                {"trip": "Не удалось определить поездку."}
            )

        original = validated_data.pop("original_path")

        media = Media(
            trip=trip,
            original_path=original,
            size_bytes=original.size,
            thumb_path=None,
            **validated_data,
        )

        if media.kind == KIND_PHOTO:
            thumb = make_thumbnail(original)
            if thumb is None:
                raise serializers.ValidationError(
                    {"original_path": "Не удалось прочитать изображение."}
                )
            # save=False: файл запишется, но запись в БД сделаем ниже, одним save().
            media.thumb_path.save(f"{media.pk}.jpg", thumb, save=False)

        media.save()
        return media
