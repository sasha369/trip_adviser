import logging

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext_lazy as _
from rest_framework import generics
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from trips.models import Trip

from .models import Media
from .serializers import MediaSerializer
from .tasks import generate_thumbnail

logger = logging.getLogger(__name__)


def _enqueue_thumbnail(media_id: str) -> None:
    try:
        generate_thumbnail.delay(media_id)
    except Exception:
        # Файл уже сохранён; миниатюру можно перегенерировать позже.
        logger.exception("Не удалось поставить задачу миниатюры для %s", media_id)


class MediaListCreateView(generics.ListCreateAPIView):
    """§7: /api/trips/{id}/media — загрузка и галерея, сгруппированная по дням.

    POST принимает multipart с файлом и необязательными `day`/`goal`.
    GET возвращает список групп: день + его медиа. Медиа без дня попадают
    в отдельную группу в конце.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = MediaSerializer
    pagination_class = None

    def get_trip(self) -> Trip:
        if not hasattr(self, "_trip"):
            self._trip = get_object_or_404(
                Trip,
                id=self.kwargs["trip_id"],
                user=self.request.user,
            )
        return self._trip

    def get_queryset(self):
        return (
            self.get_trip()
            .mediae.select_related("day", "goal")
            .order_by("day__date", "id")
        )

    def get_serializer_context(self):
        # Сериализатор скоупит day/goal по поездке из контекста.
        context = super().get_serializer_context()
        context["trip"] = self.get_trip()
        return context

    def list(self, request, *args, **kwargs):
        media = list(self.get_queryset())
        items = self.get_serializer(media, many=True).data
        return Response(self._group_by_day(media, items))

    def perform_create(self, serializer):
        media = serializer.save(trip=self.get_trip())
        transaction.on_commit(lambda: _enqueue_thumbnail(str(media.pk)))

    @staticmethod
    def _group_by_day(media, items):
        """Собирает плоский список медиа в группы по дням поездки."""
        groups: dict = {}

        for media_item, data in zip(media, items, strict=True):
            day = media_item.day
            group = groups.get(media_item.day_id)
            if group is None:
                group = {
                    "day_id": media_item.day_id,
                    "date": day.date if day is not None else None,
                    "title": day.title if day is not None else str(_("Без дня")),
                    "items": [],
                }
                groups[media_item.day_id] = group
            group["items"].append(data)

        # Дни — по дате; медиа без дня — в конце.
        return sorted(
            groups.values(),
            key=lambda group: (
                group["date"] is None,
                group["date"] or "",
            ),
        )


class MediaDetailView(generics.DestroyAPIView):
    """§7: /api/media/{id} — удаление записи вместе с файлами."""

    permission_classes = [IsAuthenticated]
    queryset = Media.objects.all()
    serializer_class = MediaSerializer

    def get_object(self):
        return get_object_or_404(
            Media,
            id=self.kwargs["pk"],
            trip__user=self.request.user,
        )

    def perform_destroy(self, instance):
        original = instance.original_path
        thumb = instance.thumb_path

        # Сначала запись в БД: если удаление не удастся, файлы останутся на месте.
        instance.delete()

        for file in (original, thumb):
            if file and file.name:
                file.storage.delete(file.name)
