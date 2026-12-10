from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext_lazy as _
from rest_framework import generics, status, views
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from webpush.models import PushInformation, SubscriptionInfo

from .models import NotificationLog, NotificationPreference
from .serializers import (
    LogSerializer,
    PreferenceSerializer,
    PushSubscriptionSerializer,
    PushUnsubscribeSerializer,
)


class PreferenceView(generics.RetrieveUpdateAPIView):
    """/api/notifications/preferences (GET / PUT) - создание и получение настроек уведомлений."""

    permission_classes = [IsAuthenticated]
    serializer_class = PreferenceSerializer
    http_method_names = ["get", "put", "head", "options"]

    def get_object(self):
        preference, _ = NotificationPreference.objects.get_or_create(
            user=self.request.user
        )
        return preference


class LogListView(generics.ListAPIView):
    """/api/notifications/log (GET) - получение истории отправленных уведомлений."""

    permission_classes = [IsAuthenticated]
    serializer_class = LogSerializer
    pagination_class = None

    def get_queryset(self):
        return NotificationLog.objects.filter(user=self.request.user).select_related(
            "trip"
        )


class PushPublicKeyView(views.APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        key = getattr(settings, "WEBPUSH_SETTINGS", {}).get("VAPID_PUBLIC_KEY", "")
        return Response({"public_key": key})


class PushSubscribeView(views.APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = PushSubscriptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        keys = data.pop("keys")
        user_agent = (
            data.get("user_agent") or request.META.get("HTTP_USER_AGENT", "")[:500]
        )

        with transaction.atomic():
            subscription, __ = SubscriptionInfo.objects.update_or_create(
                endpoint=data["endpoint"],
                defaults={
                    "auth": keys["auth"],
                    "p256dh": keys["p256dh"],
                    "browser": data["browser"],
                    "user_agent": user_agent,
                },
            )

            PushInformation.objects.filter(subscription=subscription).exclude(
                user=request.user
            ).delete()

            PushInformation.objects.get_or_create(
                user=request.user, subscription=subscription
            )

        return Response(
            {"detail": _("Подписка сохранена")}, status=status.HTTP_201_CREATED
        )

    def delete(self, request):
        serializer = PushUnsubscribeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        endpoint = serializer.validated_data["endpoint"]

        infos = list(
            PushInformation.objects.filter(
                user=request.user, subscription__endpoint=endpoint
            ).select_related("subscription")
        )

        for info in infos:
            subscription = info.subscription
            info.delete()
            if not subscription.webpush_info.exists():
                subscription.delete()

        return Response(status=status.HTTP_204_NO_CONTENT)
