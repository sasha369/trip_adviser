from django.urls import path

from .views import MediaDetailView, MediaListCreateView

urlpatterns = [
    path(
        "trips/<uuid:trip_id>/media/",
        MediaListCreateView.as_view(),
        name="trip-media",
    ),
    path(
        "media/<uuid:pk>/",
        MediaDetailView.as_view(),
        name="media-detail",
    ),
]
