import logging

from core.views import OwnedViewSet
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext as _
from rest_framework import generics, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from trips.models import Trip

from . import services
from .models import Ticket, TicketExtraction
from .parsing import REQUIRED_FIELDS
from .serializers import (
    TicketCreateSerializer,
    TicketExtractionCreateSerializer,
    TicketSerializer,
)
from .tasks import extract_ticket_data

logger = logging.getLogger(__name__)


def _enqueue_extraction(extraction_id: str) -> None:
    try:
        extract_ticket_data.delay(extraction_id)
    except Exception as exc:
        # Брокер недоступен: не оставляем заявку навсегда в queued.
        logger.exception("Не удалось поставить OCR-задачу %s", extraction_id)
        TicketExtraction.objects.filter(pk=extraction_id).update(
            status="failed",
            error=(_("Не удалось поставить задачу: %(error)s") % {"error": exc})[:255],
        )


class ExtractView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        serializer = TicketExtractionCreateSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        extraction = serializer.save()

        transaction.on_commit(
            lambda: _enqueue_extraction(str(extraction.pk))
        )

        return Response(
            {
                "task_id": str(extraction.pk),
                "status": extraction.status,
            },
            status=status.HTTP_202_ACCEPTED,
        )


class ExtractResultView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, task_id):
        extraction = get_object_or_404(
            TicketExtraction,
            pk=task_id,
            user=request.user,
        )

        payload = {
            "task_id": str(extraction.pk),
            "status": extraction.status,
        }

        if extraction.status == "ready":
            payload["result"] = self._localize_result(extraction.result)
        elif extraction.status == "failed":
            payload["detail"] = extraction.error or _("Не удалось распознать билет")

        return Response(payload)

    @staticmethod
    def _localize_result(result):
        """Переводит коды предупреждений OCR в текст на языке запроса."""
        if not isinstance(result, dict):
            return result
        warnings = result.get("warnings")
        if not isinstance(warnings, list):
            return result
        translated = []
        for item in warnings:
            if isinstance(item, str) and item in REQUIRED_FIELDS:
                translated.append(_("Не распознано поле: %(field)s") % {"field": item})
            else:
                # Старые записи могли сохранить уже готовый текст.
                translated.append(item)
        return {**result, "warnings": translated}


class TripTicketListCreateView(generics.ListCreateAPIView):
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_trip(self):
        return get_object_or_404(
            Trip,
            id=self.kwargs["trip_id"],
            user=self.request.user,
        )

    def get_queryset(self):
        return (
            Ticket.objects.filter(group__trip=self.get_trip())
            .select_related("group")
            .prefetch_related("travelers")
        )

    def get_serializer_class(self):
        if self.request.method == "POST":
            return TicketCreateSerializer
        return TicketSerializer

    def perform_create(self, serializer):
        data = dict(serializer.validated_data)
        for_all_travelers = data.pop("for_all_travelers", False)
        serializer.instance = services.create_ticket(
            trip=self.get_trip(), data=data, for_all_travelers=for_all_travelers
        )


class TicketsViewSet(OwnedViewSet):
    queryset = Ticket.objects.select_related("group__trip")
    serializer_class = TicketSerializer
    http_method_names = ["get", "patch", "put", "delete", "head", "options"]

    def get_queryset(self):
        return self.queryset.filter(group__trip__user=self.request.user)

    def perform_update(self, serializer):
        data = dict(serializer.validated_data)
        group_id = data.pop("group_id", None)
        order = data.pop("order", None)
        serializer.instance = services.update_ticket(
            ticket=serializer.instance, data=data, group_id=group_id, order=order
        )

    def perform_destroy(self, instance):
        services.delete_ticket(ticket=instance)
