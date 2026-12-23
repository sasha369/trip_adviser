from pathlib import Path

from accounts.models import Traveler
from django.utils.translation import gettext as _
from rest_framework import serializers

from .models import Ticket, TicketExtraction, TicketGroup

MAX_EXTRACTION_FILE_SIZE = 10 * 1024 * 1024
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
ALLOWED_EXTRACTION_TYPES = {
    "image/jpeg": "image",
    "image/png": "image",
    "application/pdf": "pdf",
}


def _detect_extraction_source(file) -> str | None:
    """Определяет тип OCR-файла по MIME, а при его отсутствии — по расширению."""
    content_type = (getattr(file, "content_type", "") or "").lower()
    if source := ALLOWED_EXTRACTION_TYPES.get(content_type):
        return source

    suffix = Path(file.name).suffix.lower()
    if suffix == ".pdf":
        return "pdf"
    if suffix in IMAGE_SUFFIXES:
        return "image"
    return None


class _UserScopeMixin:
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if not (request and request.user.is_authenticated):
            return
        if "travelers" in self.fields:
            self.fields["travelers"].child_relation.queryset = Traveler.objects.filter(
                user=request.user
            )
        if "group" in self.fields:
            self.fields["group"].queryset = TicketGroup.objects.filter(
                trip__user=request.user
            )


class _TicketFormMixin:
    def validate(self, attrs):
        depart = attrs.get("departure_at", getattr(self.instance, "departure_at", None))
        arrive = attrs.get("arrival_at", getattr(self.instance, "arrival_at", None))
        if depart and arrive and depart >= arrive:
            raise serializers.ValidationError(
                {"departure_at": _("Дата вылета должна быть раньше даты прилета")}
            )
        return attrs


class TicketSerializer(_UserScopeMixin, _TicketFormMixin, serializers.ModelSerializer):
    travelers = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Traveler.objects.none(), required=False
    )

    class Meta:
        model = Ticket
        fields = [
            "id",
            "group",
            "transport_type",
            "departure_at",
            "arrival_at",
            "origin_point",
            "destination_point",
            "route_number",
            "seat",
            "travelers",
            "order",
            "status",
            "ticket_file_link",
        ]
        read_only_fields = ["id"]


class TicketCreateSerializer(
    _UserScopeMixin, _TicketFormMixin, serializers.ModelSerializer
):
    group = serializers.PrimaryKeyRelatedField(
        queryset=TicketGroup.objects.none(),
        required=False,
        allow_null=True,
    )
    travelers = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Traveler.objects.none(), required=False
    )
    direction = serializers.ChoiceField(
        choices=TicketGroup.DIRECTION_CHOICES,
        required=False,
        write_only=True,
    )
    for_all_travelers = serializers.BooleanField(required=False, write_only=True)
    order = serializers.IntegerField(read_only=True)

    class Meta:
        model = Ticket
        fields = [
            "id",
            "group",
            "transport_type",
            "direction",
            "departure_at",
            "arrival_at",
            "origin_point",
            "destination_point",
            "route_number",
            "seat",
            "travelers",
            "order",
            "for_all_travelers",
            "status",
            "ticket_file_link",
        ]
        read_only_fields = ["id"]


class TicketExtractionCreateSerializer(serializers.Serializer):
    text = serializers.CharField(
        required=False,
        allow_blank=False,
        max_length=20000,
        trim_whitespace=True,
    )
    file = serializers.FileField(required=False)

    def validate(self, attrs):
        text = attrs.get("text")
        file = attrs.get("file")

        if bool(text) == bool(file):
            raise serializers.ValidationError(_("Передайте либо text, либо file."))

        if file is not None:
            if file.size > MAX_EXTRACTION_FILE_SIZE:
                raise serializers.ValidationError({"file": _("Файл больше 10 МБ.")})
            if _detect_extraction_source(file) is None:
                raise serializers.ValidationError(
                    {"file": _("Поддерживаются JPEG, PNG и PDF.")}
                )

        return attrs

    def create(self, validated_data):
        text = validated_data.get("text", "")
        source_file = validated_data.get("file")

        if source_file is None:
            source = "text"
        else:
            source = _detect_extraction_source(source_file)

        return TicketExtraction.objects.create(
            user=self.context["request"].user,
            source=source,
            input_text=text,
            source_file=source_file,
        )
