"""Orchestrates a trip plan: routes -> checkpoints -> weather -> risk -> ranking -> heatmap."""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from . import geo
from .checkpoints import build_checkpoints
from .heatmap import build_heatmap, cell_center, corridor_cells
from .ranking import rank, score_route
from .risk import Level, assess, round_precip, round_wind
from .route_model import Route
from .routing_providers import get_routes
from django.conf import settings

from .weather import choose_snap, forecast_limit, get_forecasts, snap

TRUCK_TARE_LB = 35_000  # typical empty tractor + 53 ft trailer; used for routing only
HEATMAP_MIN_HOURS = 48
HEATMAP_MAX_HOURS = 120
SIMPLIFY_TOLERANCE_DEG = 0.0008  # ~80 m; keeps the line accurate at highway zoom
ROUTE_NAMES = ("Route A", "Route B", "Route C")


@dataclass
class PlanInput:
    origin: geo.LatLng
    origin_label: str
    destination: geo.LatLng
    destination_label: str
    departure: datetime
    cargo_lb: float
    interval_mi: int


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _simplified(route: Route) -> tuple[list[list[float]], list[float], list[float]]:
    idx = geo.simplify_indices(route.coords, SIMPLIFY_TOLERANCE_DEG)
    coords = [[round(route.coords[i][1], 5), round(route.coords[i][0], 5)] for i in idx]
    times = [round(route.times_s[i], 1) for i in idx]
    miles = [round(route.cum_mi[i], 3) for i in idx]
    return coords, times, miles


def plan_trip(inp: PlanInput, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    notes: list[str] = []
    departure = inp.departure.astimezone(timezone.utc)
    departure_adjusted = False
    if departure < now - timedelta(minutes=1):
        departure = now.replace(second=0, microsecond=0)
        departure_adjusted = True
        notes.append("Departure was in the past, so the plan uses the current time.")

    gross_lb = inp.cargo_lb + TRUCK_TARE_LB
    routes = get_routes(inp.origin, inp.destination, departure, gross_lb)
    if routes[0].provider != "here":
        notes.append("Using the free demo router (car profile). Set HERE_API_KEY for truck routing.")
    if len(routes) < 3:
        notes.append(f"Only {len(routes)} distinct route(s) exist between these places.")

    checkpoints = [build_checkpoints(r, inp.interval_mi, departure) for r in routes]

    longest_h = max(r.duration_s for r in routes) / 3600
    limit = forecast_limit(now)
    heat_hours = min(HEATMAP_MAX_HOURS, max(HEATMAP_MIN_HOURS, math.ceil(longest_h)))
    heat_hours = max(0, min(heat_hours, int((limit - departure).total_seconds() // 3600)))
    cell_size, cells = corridor_cells(routes)

    points = [(c.lat, c.lng) for cps in checkpoints for c in cps]
    points += [cell_center(cell_size, c) for c in cells]
    # A fixed window per departure hour, so any plan leaving in the same hour
    # (different interval, cargo or destination) reuses cached forecasts.
    wx_start = departure - timedelta(hours=1)
    wx_end = min(limit, wx_start + timedelta(hours=HEATMAP_MAX_HOURS + 3))
    budget = settings.WEATHER_LOCATION_BUDGET
    snap_deg = choose_snap(points, budget)
    if snap_deg > 0.05:
        notes.append(
            f"Long trip: weather is sampled on a ~{snap_deg * 111:.0f} km grid to stay within the weather API limit "
            "(each checkpoint still uses its own arrival time)."
        )
    forecasts = get_forecasts(points, wx_start, wx_end, snap_deg)
    if getattr(forecasts, "source", "") == "met":
        notes.append(
            "The free Open-Meteo limit was reached, so weather comes from MET Norway (backup). "
            "Gusts are not available and snow is estimated from the forecast temperature."
        )

    out_routes = []
    scores = []
    for i, (route, cps) in enumerate(zip(routes, checkpoints)):
        route_id = "ABC"[i]
        name = ROUTE_NAMES[i]
        coords, times, miles = _simplified(route)
        cp_out, segments_for_score, no_travel = [], [], []
        for cp in cps:
            series = forecasts.get(snap((cp.lat, cp.lng), snap_deg))
            smp = series.sample(cp.eta) if series else None
            a = assess(
                smp.wind_mph if smp else None,
                smp.rain_in if smp else None,
                smp.snow_in if smp else None,
                inp.cargo_lb,
            )
            level = a.level
            segments_for_score.append((level, cp.covers_mi))
            cp_out.append(
                {
                    "index": cp.index,
                    "mile": round(cp.mile, 1),
                    "lat": round(cp.lat, 5),
                    "lng": round(cp.lng, 5),
                    "eta": _iso(cp.eta),
                    "elapsed_s": round(cp.elapsed_s),
                    "level": None if level is None else int(level),
                    "level_label": a.label,
                    "wind_mph": round_wind(smp.wind_mph) if smp else None,
                    "gust_mph": round_wind(smp.gust_mph) if smp else None,
                    "rain_in": round_precip(smp.rain_in) if smp else None,
                    "snow_in": round_precip(smp.snow_in) if smp else None,
                    "reasons": list(a.reasons),
                    "covers_from_mi": round(cp.covers_from_mi, 1),
                    "covers_to_mi": round(cp.covers_to_mi, 1),
                }
            )
            if level == Level.NO_TRAVEL:
                no_travel.append(
                    {"mile": round(cp.mile, 1), "eta": _iso(cp.eta), "reasons": list(a.reasons)}
                )
        score = score_route(route_id, name, route.duration_s, route.distance_mi, segments_for_score)
        scores.append(score)
        out_routes.append(
            {
                "id": route_id,
                "name": name,
                "provider": route.provider,
                "note": route.note,
                "distance_mi": round(route.distance_mi, 1),
                "duration_s": round(route.duration_s),
                "arrival": _iso(departure + timedelta(seconds=route.duration_s)),
                "geometry": coords,
                "times_s": times,
                "miles": miles,
                "checkpoints": cp_out,
                "miles_by_level": {lv.label: round(score.miles_by_level[lv], 1) for lv in Level},
                "unknown_mi": round(score.unknown_mi, 1),
                "avg_risk": None if score.avg_risk is None else round(score.avg_risk, 3),
                "no_travel": no_travel,
            }
        )

    ranking = rank(scores)
    rank_of = {s.route_id: i + 1 for i, s in enumerate(ranking.order)}
    fastest = next(r for r in out_routes if r["id"] == ranking.fastest_id)
    for r in out_routes:
        r["rank"] = rank_of[r["id"]]
        r["recommended"] = r["rank"] == 1
        r["fastest"] = r["id"] == ranking.fastest_id
        r["extra_time_vs_fastest_s"] = r["duration_s"] - fastest["duration_s"]
        r["ranking_reasons"] = ranking.reasons.get(r["id"], [])
    out_routes.sort(key=lambda r: r["rank"])
    best = out_routes[0]

    if any(r["unknown_mi"] > 0 for r in out_routes):
        notes.append("Part of the trip is beyond the weather forecast range; those miles show as No data.")

    heatmap = build_heatmap(cell_size, cells, forecasts, departure, heat_hours, inp.cargo_lb, snap_deg)
    heatmap["start"] = _iso(departure)

    return {
        "request": {
            "origin": {"label": inp.origin_label, "lat": inp.origin[0], "lng": inp.origin[1]},
            "destination": {"label": inp.destination_label, "lat": inp.destination[0], "lng": inp.destination[1]},
            "departure": _iso(departure),
            "departure_adjusted": departure_adjusted,
            "cargo_lb": inp.cargo_lb,
            "truck_tare_lb": TRUCK_TARE_LB,
            "est_gross_lb": gross_lb,
            "interval_mi": inp.interval_mi,
        },
        "recommendation": {
            "route_id": best["id"],
            "all_no_travel": ranking.all_no_travel,
            "reasons": best["ranking_reasons"],
        },
        "routes": out_routes,
        "heatmap": heatmap,
        "notes": notes,
        "generated_at": _iso(now),
    }
