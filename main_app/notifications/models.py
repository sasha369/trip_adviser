import uuid
from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _

class NotificationPreference(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notification_preferences",
        verbose_name=_("пользователь")
    )
    email_enabled = models.BooleanField(default=False)
    push_enabled = models.BooleanField(default=True)
    # частота напоминания в секундах, стандарт - сутки
    reminder_offset_seconds = models.PositiveIntegerField(default=86400, db_index=True)

    class Meta:
        verbose_name = _("Частота напоминаний")
        verbose_name_plural = _("Частоты напоминаний")

    def __str__(self):
        return str(self.user)

class NotificationLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name= "notification_logs",
        verbose_name=_("пользователь"),
        on_delete=models.CASCADE
    )
    trip = models.ForeignKey(
        "trips.Trip",
        on_delete=models.SET_NULL,
        related_name="notification-logs",
        verbose_name=_("путешествие"),
        null=True,
        blank=True
    )
    title = models.CharField(max_length=255)
    message = models.TextField(blank=True)
    CHANNEL_CHOICES = [
        ("email", "email"),
        ("push", _("пуш"))
    ]
    channel = models.CharField(max_length=10, choices=CHANNEL_CHOICES, default="push")
    TYPE_CHOICES = [
        ("ticket_purchase", _("покупка билетов")),
        ("packing", _("важные вещи")),
        ("day_event", _("событие дня")),
        ("post_trip", _("после поездки"))
    ]
    type = models.CharField(max_length=40, choices=TYPE_CHOICES, default="ticket_purchase")
    sent_at = models.DateTimeField(
        _("время отправки"), auto_now_add=True
    )

    class Meta:
        ordering = ["-sent_at"]
        verbose_name = _("История уведомления")
        verbose_name_plural = _("Истории уведомлений")

    def __str__(self):
        return f"{self.user} {self.title} - {self.sent_at}"

# TODO: сделаит для webpush