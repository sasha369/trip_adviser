import logging
from datetime import datetime, time, timedelta

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext as _
from trips.models import Trip
from webpush import send_user_notification

from .models import NotificationLog, NotificationPreference

logger = logging.getLogger(__name__)


def _channels(preference: NotificationPreference) -> list[str]:
    channels = []
    if preference.email_enabled and preference.user.email:
        channels.append("email")
    if preference.push_enabled:
        channels.append("push")
    return channels


def _queue(
    preference: NotificationPreference,
    *,
    trip: Trip,
    type_: str,
    title: str,
    message: str,
    dedup_key: str,
) -> None:
    for channel in _channels(preference):
        log, created = NotificationLog.objects.get_or_create(
            dedup_key=f"{dedup_key}:{channel}",
            defaults={
                "user": preference.user,
                "trip": trip,
                "title": title,
                "message": message,
                "channel": channel,
                "type": type_,
                "status": "pending",
            },
        )
        if not created:
            continue

        try:
            send_notification.delay(str(log.pk))
        except Exception as exc:
            # Брокер недоступен: не оставляем запись вечно в pending.
            logger.exception("Не удалось поставить уведомление %s", log.pk)
            NotificationLog.objects.filter(pk=log.pk).update(
                status="failed",
                error=f"Не удалось поставить задачу: {exc}"[:255],
            )


def _target(date, at=time(9, 0)):
    return timezone.make_aware(datetime.combine(date, at))


def _is_due(target, now, offset):
    # плюс 5 минут — чтобы не пропустить запуск, если beat чуть опоздал
    return target - offset <= now < target + timedelta(minutes=5)


@shared_task(
    name="notifications.tasks.send_due_reminders",
)
def send_due_reminders():
    """Проверяет, кому пора отправить напоминание. Запускается beat раз в минуту."""
    now = timezone.now()
    today = timezone.localdate()

    preferences = NotificationPreference.objects.select_related("user").filter(
        Q(email_enabled=True) | Q(push_enabled=True)
    )

    for preference in preferences:
        offset = timedelta(seconds=preference.reminder_offset_seconds)
        max_start = today + timedelta(days=offset.days + 1)

        trips = Trip.objects.filter(
            user=preference.user,
            start_date__lte=max_start,
            end_date__gte=today - timedelta(days=1),
        )

        for trip in trips:
            _ticket_reminder(preference, trip, now, offset)
            _packing_reminder(preference, trip, now, offset)
            _day_event_reminders(preference, trip, now, offset, today)
            _post_trip_reminder(preference, trip, now)


def _ticket_reminder(preference, trip, now, offset):
    if not _is_due(_target(trip.start_date), now, offset):
        return

    if not trip.ticket_groups.filter(
        tickets__status__in=["required", "booked"]
    ).exists():
        return

    _queue(
        preference,
        trip=trip,
        type_="ticket_purchase",
        title=_("Билеты для «%(title)s»") % {"title": trip.title},
        message=_("Есть некупленные билеты. Проверьте цепочки и статусы."),
        dedup_key=f"ticket_purchase:{trip.pk}:{trip.start_date}",
    )


def _packing_reminder(preference, trip, now, offset):
    if not _is_due(_target(trip.start_date), now, offset):
        return

    if not trip.items.filter(is_important=True, is_packed=False).exists():
        return

    _queue(
        preference,
        trip=trip,
        type_="packing",
        title=_("Вещи для «%(title)s»") % {"title": trip.title},
        message=_("Есть важные вещи, которые ещё не упакованы."),
        dedup_key=f"packing:{trip.pk}:{trip.start_date}",
    )


def _day_event_reminders(preference, trip, now, offset, today):
    days = trip.days.filter(
        date__range=(today, today + timedelta(days=offset.days + 1))
    ).prefetch_related("goals")

    for day in days:
        for goal in day.goals.all():
            if goal.start_time is None:
                continue
            if not _is_due(_target(day.date, goal.start_time), now, offset):
                continue

            _queue(
                preference,
                trip=trip,
                type_="day_event",
                title=goal.title,
                message=_("Событие дня %(date)s в %(time)s")
                % {
                    "date": f"{day.date:%d.%m.%Y}",
                    "time": f"{goal.start_time:%H:%M}",
                },
                dedup_key=f"day_event:{goal.pk}:{day.date}",
            )


def _post_trip_reminder(preference, trip, now):
    target = _target(trip.end_date, time(20, 0))
    if not (target <= now < target + timedelta(days=1)):
        return

    _queue(
        preference,
        trip=trip,
        type_="post_trip",
        title=_("Как прошла поездка «%(title)s»?") % {"title": trip.title},
        message=_("Можно добавить медиа и завершить путешествие."),
        dedup_key=f"post_trip:{trip.pk}",
    )


@shared_task(
    bind=True,
    name="notifications.tasks.send_notification",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=5,
)
def send_notification(self, log_id):
    """Отправляет одно уведомление по выбранному каналу."""
    log = (
        NotificationLog.objects.select_related("user", "trip")
        .filter(pk=log_id)
        .first()
    )
    if log is None:
        return "not found"

    if log.status == "sent":
        return "already sent"

    try:
        if log.channel == "email":
            send_mail(
                subject=log.title,
                message=log.message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[log.user.email],
                fail_silently=False,
            )
        else:
            send_user_notification(
                user=log.user,
                payload={
                    "head": log.title,
                    "body": log.message,
                    "url": "/",
                },
                ttl=86400,
            )
    except Exception as exc:
        if self.request.retries >= self.max_retries:
            NotificationLog.objects.filter(pk=log.pk).update(
                status="failed",
                error=str(exc)[:255],
            )
            logger.exception("Не удалось отправить уведомление %s", log.pk)
            return "failed"
        raise

    NotificationLog.objects.filter(pk=log.pk).update(
        status="sent",
        sent_at=timezone.now(),
        error="",
    )
    return "sent"
