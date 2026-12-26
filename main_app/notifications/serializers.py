from rest_framework import serializers

from .models import NotificationLog, NotificationPreference


class LogSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationLog
        fields = [
            "id",
            "trip",
            "title",
            "message",
            "channel",
            "type",
            "sent_at",
        ]
        read_only_fields = ["id", "trip"]


class PreferenceSerializer(serializers.ModelSerializer):
    reminder_offset_seconds = serializers.IntegerField(min_value=1, required=False)

    class Meta:
        model = NotificationPreference
        fields = ["id", "email_enabled", "push_enabled", "reminder_offset_seconds"]
        read_only_fields = ["id"]


class PushKeysSerializer(serializers.Serializer):
    p256dh = serializers.CharField(max_length=100)
    auth = serializers.CharField(max_length=100)


class PushSubscriptionSerializer(serializers.Serializer):
    endpoint = serializers.URLField(max_length=500)
    keys = PushKeysSerializer()
    browser = serializers.CharField(max_length=100, required=False, default="unknown")
    user_agent = serializers.CharField(
        max_length=500, required=False, allow_blank=True, default=""
    )


class PushUnsubscribeSerializer(serializers.Serializer):
    endpoint = serializers.URLField(max_length=500)
