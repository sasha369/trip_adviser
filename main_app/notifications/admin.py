from django.contrib import admin

from .models import NotificationLog, NotificationPreference


@admin.register(NotificationLog)
class LogAdmin(admin.ModelAdmin):
    fields = [
        "id",
        "user",
        "trip",
        "title",
        "message",
        "channel",
        "type",
        "sent_at",
    ]


@admin.register(NotificationPreference)
class PreferenceAdmin(admin.ModelAdmin):
    fields = ["id", "user", "email_enabled", "push_enabled", "reminder_offset_seconds"]
