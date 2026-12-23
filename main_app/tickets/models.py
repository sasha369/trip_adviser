import uuid
from pathlib import Path

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from .storage import PrivateMediaStorage


def extraction_upload_to(instance, filename):
    return f"{instance.user_id}/{instance.pk}{Path(filename).suffix.lower()}"


class TicketGroup(models.Model):
    """Упорядоченный набор билетов одного направления (туда / обратно / промежуточные); предмет проверки стыковок (минимум 30 минут между прибытием и отправлением)"""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    trip = models.ForeignKey(
        "trips.Trip",
        verbose_name=_("путешествие"),
        on_delete=models.CASCADE,
        related_name="ticket_groups",
    )
    DIRECTION_CHOICES = [
        ("outbound", _("Туда")),
        ("return", _("Обратно")),
        ("layover", _("Промежуточная")),
    ]
    direction = models.CharField(
        _("направление"), max_length=20, choices=DIRECTION_CHOICES, default="outbound"
    )

    class Meta:
        verbose_name = _("Группа билетов")
        verbose_name_plural = _("Группы билетов")
        constraints = [
            models.UniqueConstraint(
                fields=["trip", "direction"],
                condition=Q(direction__in=["outbound", "return"]),
                name="unique_main_direction__per_trip",
            )
        ]

    def __str__(self):
        return f"{self.trip} - {self.direction}"


class Ticket(models.Model):
    """Сегмент проезда/перелёта: тип транспорта, даты-времена с часовыми поясами, пункты отправления/прибытия, номер рейса/поезда, место/вагон, статус покупки, ссылка на электронный билет, привязка к путнику(ам)"""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    group = models.ForeignKey(
        TicketGroup,
        verbose_name=_("группа билетов"),
        on_delete=models.CASCADE,
        related_name="tickets",
    )
    TRANSPORT_CHOICES = [
        ("plane", _("Самолёт")),
        ("bus", _("Автобус")),
        ("train", _("Поезд")),
        ("car", _("Автомобиль")),
    ]
    transport_type = models.CharField(
        _("тип транспорта"), max_length=10, choices=TRANSPORT_CHOICES, default="train"
    )
    departure_at = models.DateTimeField(
        _("время отправления"), auto_now=False, auto_now_add=False
    )
    arrival_at = models.DateTimeField(
        _("время прибытия"), auto_now=False, auto_now_add=False
    )
    origin_point = models.CharField(_("пункт отправления"), max_length=200)
    destination_point = models.CharField(_("пункт прибытия"), max_length=200)
    route_number = models.CharField(_("номер рейса / поезда"), max_length=20)
    seat = models.CharField(_("место / вагон"), max_length=20)
    STATUS_CHOICES = [
        ("required", _("Требуется купить")),
        ("booked", _("Забронирован")),
        ("purchased", _("Куплен")),
    ]
    status = models.CharField(
        _("статус"), max_length=20, choices=STATUS_CHOICES, default="required"
    )
    ticket_file_link = models.URLField(
        _("ссылка на электронный билет"), max_length=200, blank=True, null=True
    )
    travelers = models.ManyToManyField(
        "accounts.Traveler",
        verbose_name=_("путники"),
        blank=True,
        related_name="tickets",
    )
    order = models.PositiveIntegerField(_("порядок"), default=0, db_index=True)

    class Meta:
        verbose_name = _("Билет")
        verbose_name_plural = _("Билеты")
        ordering = ["order", "id"]

    def __str__(self):
        return f"{self.group} - {self.route_number}"


class TicketExtraction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="ticket_extractions",
    )
    STATUS_CHOICES = [
        ("queued", _("В очереди")),
        ("processing", _("Обрабатывается")),
        ("ready", _("Готово")),
        ("failed", _("Ошибка")),
    ]
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="queued",
        db_index=True,
    )

    SOURCE_CHOICES = [
        ("text", _("Текст")),
        ("image", _("Изображение")),
        ("pdf", _("PDF")),
    ]
    source = models.CharField(max_length=10, choices=SOURCE_CHOICES)
    input_text = models.TextField(blank=True)
    source_file = models.FileField(
        upload_to=extraction_upload_to,
        storage=PrivateMediaStorage(),
        null=True,
        blank=True,
    )

    result = models.JSONField(null=True, blank=True)
    error = models.CharField(max_length=255, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = _("Распознавание билета")
        verbose_name_plural = _("Распознавания билетов")

    def __str__(self) -> str:
        return f"{self.user} — {self.status}"
