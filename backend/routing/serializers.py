from datetime import datetime, timedelta, timezone

from rest_framework import serializers

from .services.checkpoints import ALLOWED_INTERVALS

MAX_DEPARTURE_DAYS = 14
MAX_CARGO_LB = 120_000


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=300, allow_blank=True, required=False, default="")
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lng = serializers.FloatField(min_value=-180, max_value=180)


class PlanRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField()
    cargo_lb = serializers.FloatField(min_value=0, max_value=MAX_CARGO_LB)
    interval_mi = serializers.ChoiceField(choices=ALLOWED_INTERVALS)

    def validate_departure(self, value: datetime) -> datetime:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        if value > datetime.now(timezone.utc) + timedelta(days=MAX_DEPARTURE_DAYS):
            raise serializers.ValidationError(
                f"Departure must be within {MAX_DEPARTURE_DAYS} days; weather forecasts don't go further."
            )
        return value

    def validate(self, attrs):
        o, d = attrs["origin"], attrs["destination"]
        if abs(o["lat"] - d["lat"]) < 1e-4 and abs(o["lng"] - d["lng"]) < 1e-4:
            raise serializers.ValidationError("Origin and destination are the same place.")
        return attrs
