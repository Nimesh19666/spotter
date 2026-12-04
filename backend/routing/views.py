import logging

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import PlanRequestSerializer
from .services import geocoding
from .services.planner import PlanInput, plan_trip
from .services.routing_providers import RoutingError
from .services.weather import WeatherError

log = logging.getLogger(__name__)


class PlanView(APIView):
    def post(self, request):
        ser = PlanRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        inp = PlanInput(
            origin=(v["origin"]["lat"], v["origin"]["lng"]),
            origin_label=v["origin"]["label"],
            destination=(v["destination"]["lat"], v["destination"]["lng"]),
            destination_label=v["destination"]["label"],
            departure=v["departure"],
            cargo_lb=v["cargo_lb"],
            interval_mi=int(v["interval_mi"]),
        )
        try:
            return Response(plan_trip(inp))
        except (RoutingError, WeatherError) as exc:
            log.warning("plan failed: %s", exc)
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


class GeocodeView(APIView):
    def get(self, request):
        q = request.query_params.get("q", "")
        try:
            return Response({"results": geocoding.search(q)})
        except geocoding.GeocodeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


class HealthView(APIView):
    def get(self, request):
        from django.conf import settings

        return Response({"ok": True, "routing": "here" if settings.HERE_API_KEY else "osrm-demo"})
