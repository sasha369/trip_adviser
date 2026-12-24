import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser, UserManager
from django.db import models
from django.utils.translation import gettext_lazy as _


class User(AbstractUser):
    """Базовый пользователь, почта - уникальна."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = models.CharField(_("имя"), max_length=150)
    email = models.EmailField(
        _("email"),
        unique=True,
        error_messages={"unique": _("Пользователь с таким email уже существует.")},
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["username"]

    objects = UserManager()

    class Meta:  # noqa: D106
        verbose_name = _("Пользователь")
        verbose_name_plural = _("Пользователи")

    def __str__(self) -> str:
        return str(self.username)


class Traveler(models.Model):
    """Путник - участник путешествия, может быть прикрепоен к билетам."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="travelers",
        verbose_name=_("пользователь"),
    )
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    birth_date = models.DateField(null=True, blank=True)

    class Meta:
        verbose_name = _("Путник")
        verbose_name_plural = _("Путники")

    def __str__(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()
