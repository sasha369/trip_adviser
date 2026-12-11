"""Инициализация Sentry для Django и Celery.

Модуль намеренно не зависит от Django settings: его можно безопасно
подключать в конце settings.py, до загрузки приложений. Если ``SENTRY_DSN``
не задан (локальная разработка, тесты), Sentry просто не включается.
"""

import logging
import os
from typing import Any

import sentry_sdk
from sentry_sdk.integrations.celery import CeleryIntegration
from sentry_sdk.integrations.django import DjangoIntegration
from sentry_sdk.integrations.logging import LoggingIntegration
from sentry_sdk.integrations.redis import RedisIntegration

logger = logging.getLogger(__name__)

# Заголовки, которые нельзя отправлять в Sentry (токены, cookies, CSRF).
SENSITIVE_HEADERS = {
    "authorization",
    "cookie",
    "set-cookie",
    "x-csrftoken",
    "x-csrf-token",
    "x-api-key",
    "proxy-authorization",
}

# Ключи в extra/tags/breadcrumbs с потенциально секретными значениями.
SENSITIVE_KEYS = {
    "password",
    "new_password",
    "old_password",
    "password_confirm",
    "token",
    "access",
    "refresh",
    "access_token",
    "refresh_token",
    "secret",
    "api_key",
    "authorization",
}

REDACTED = "[Filtered]"


def _scrub_mapping(mapping: Any) -> Any:
    if not isinstance(mapping, dict):
        return mapping

    return {
        key: REDACTED
        if str(key).lower() in SENSITIVE_KEYS
        or str(key).lower() in SENSITIVE_HEADERS
        else value
        for key, value in mapping.items()
    }


def _before_send(event: dict, hint: dict) -> dict:
    """Вырезает секреты и тела запросов перед отправкой события."""
    request = event.get("request")
    if isinstance(request, dict):
        request["headers"] = _scrub_mapping(request.get("headers", {}))
        # Тела запросов могут содержать пароли, файлы билетов и прочие ПД.
        request.pop("data", None)
        request.pop("cookies", None)

    for section in ("extra", "tags"):
        if section in event:
            event[section] = _scrub_mapping(event[section])

    breadcrumbs = event.get("breadcrumbs", {})
    if not isinstance(breadcrumbs, dict):
        breadcrumbs = {}

    for crumb in breadcrumbs.get("values", []):
        if isinstance(crumb.get("data"), dict):
            crumb["data"] = _scrub_mapping(crumb["data"])

    return event


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        logger.warning("Некорректное значение %s, использую %s", name, default)
        return default


def init_sentry() -> bool:
    """Включает Sentry, если задан DSN. Возвращает True при успешной инициализации."""
    dsn = (os.environ.get("SENTRY_DSN") or "").strip()
    if not dsn:
        return False

    environment = (
        os.environ.get("SENTRY_ENVIRONMENT")
        or os.environ.get("ENVIRONMENT")
        or "production"
    )

    try:
        sentry_sdk.init(
            dsn=dsn,
            environment=environment,
            release=(os.environ.get("SENTRY_RELEASE") or None),
            # Производительность: 10% транзакций по умолчанию, чтобы не тратить квоту.
            traces_sample_rate=_env_float("SENTRY_TRACES_SAMPLE_RATE", 0.1),
            profiles_sample_rate=_env_float("SENTRY_PROFILES_SAMPLE_RATE", 0.0),
            # Персональные данные (IP, email) по умолчанию не отправляем.
            send_default_pii=False,
            max_request_body_size="never",
            integrations=[
                DjangoIntegration(transaction_style="url"),
                CeleryIntegration(),
                RedisIntegration(),
                LoggingIntegration(
                    level=logging.INFO,  # breadcrumbs
                    event_level=logging.ERROR,  # отдельные события
                ),
            ],
            before_send=_before_send,
        )
    except Exception:
        # Ошибка мониторинга не должна ронять приложение.
        logger.exception("Не удалось инициализировать Sentry")
        return False

    logger.info("Sentry включён (environment=%s)", environment)
    return True
