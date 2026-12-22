from django.contrib import admin

from .models import Media


@admin.register(Media)
class MediaAdmin(admin.ModelAdmin):
    fields = [
        "trip",
        "day",
        "goal",
        "kind",
        "original_path",
        "thumb_path",
    ]
