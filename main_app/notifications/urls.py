from django.urls import path

from .views import LogListView, PreferenceView, PushPublicKeyView, PushSubscribeView

urlpatterns = [
    path(
        "notifications/preferences",
        PreferenceView.as_view(),
        name="notification-preferences",
    ),
    path("notifications/log", LogListView.as_view(), name="notification-log"),
    path("push/public-key", PushPublicKeyView.as_view(), name="push-public-key"),
    path("push/subscribe", PushSubscribeView.as_view(), name="push-subscribe"),
]
