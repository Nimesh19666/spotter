"""Routing providers.

HERE Routing v8 (truck mode) is used when HERE_API_KEY is set. Without a key we fall
back to the public OSRM demo server (car profile, development only).

Both return up to 3 routes. If the provider gives fewer than 3 distinct routes
(common on short trips), we ask for extra routes forced through a via point offset
to either side of the main route's midpoint, and drop near-duplicates.
"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import flexpolyline
import requests
from django.conf import settings

from . import geo
from .route_model import Route, times_from_spans

log = logging.getLogger(__name__)

LB_PER_KG = 2.20462


class RoutingError(Exception):
    pass


# --------------------------------------------------------------------------- HERE
def _here_request(origin, destination, departure: datetime, gross_lb: float, via=None, alternatives=2):
    params = {
        "transportMode": "truck",
        "origin": f"{origin[0]},{origin[1]}",
        "destination": f"{destination[0]},{destination[1]}",
        "return": "polyline,summary",
        "spans": "duration",
        "alternatives": alternatives,
        "departureTime": departure.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "vehicle[grossWeight]": int(round(gross_lb / LB_PER_KG)),
        "apiKey": settings.HERE_API_KEY,
    }
    if via:
        params["via"] = f"{via[0]},{via[1]}!passThrough=true"
    try:
        resp = requests.get("https://router.hereapi.com/v8/routes", params=params, timeout=25)
    except requests.RequestException as exc:
        raise RoutingError(f"Routing service unreachable: {exc}") from exc
    if resp.status_code != 200:
        try:
            body = resp.json()
            msg = body.get("title") or body.get("error_description") or resp.text[:200]
        except ValueError:
            msg = resp.text[:200]
        raise RoutingError(f"Routing service error ({resp.status_code}): {msg}")
    return [_parse_here_route(r) for r in resp.json().get("routes", [])]


def _parse_here_route(r: dict) -> Route:
    coords: list[geo.LatLng] = []
    times: list[float] = []
    length_m = 0.0
    duration = 0.0
    for sec in r["sections"]:
        pts = [(p[0], p[1]) for p in flexpolyline.decode(sec["polyline"])]
        summ = sec.get("summary", {})
        spans = sec.get("spans") or []
        offsets = [s["offset"] for s in spans if "duration" in s]
        durs = [float(s["duration"]) for s in spans if "duration" in s]
        if offsets and offsets[0] != 0:
            offsets, durs = [], []
        sec_times = times_from_spans(pts, offsets, durs, float(summ.get("duration", 0)))
        if coords:  # join sections: shared vertex
            pts, sec_times = pts[1:], sec_times[1:]
        base = times[-1] if times else 0.0
        coords.extend(pts)
        times.extend(base + t for t in sec_times)
        length_m += float(summ.get("length", 0))
        duration += float(summ.get("duration", 0))
    return Route(
        coords=coords,
        times_s=times,
        distance_mi=length_m / geo.METERS_PER_MILE,
        duration_s=duration,
        provider="here",
    )


# --------------------------------------------------------------------------- OSRM
def _osrm_request(origin, destination, departure, gross_lb, via=None, alternatives=2):
    pts = [origin] + ([via] if via else []) + [destination]
    path = ";".join(f"{p[1]},{p[0]}" for p in pts)
    params = {
        "alternatives": "false" if via else str(alternatives + 1),
        "overview": "full",
        "geometries": "geojson",
        "annotations": "duration",
    }
    try:
        resp = requests.get(
            f"{settings.OSRM_URL}/route/v1/driving/{path}",
            params=params,
            timeout=25,
            headers={"User-Agent": "truck-weather-routing/1.0"},
        )
    except requests.RequestException as exc:
        raise RoutingError(f"Routing service unreachable: {exc}") from exc
    data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
    if resp.status_code != 200 or data.get("code") != "Ok":
        raise RoutingError(f"Routing service error ({resp.status_code}): {data.get('message', resp.text[:200])}")
    return [_parse_osrm_route(r) for r in data["routes"]]


def _parse_osrm_route(r: dict) -> Route:
    coords = [(c[1], c[0]) for c in r["geometry"]["coordinates"]]
    seg_durations: list[float] = []
    for leg in r["legs"]:
        seg_durations.extend(leg.get("annotation", {}).get("duration", []))
    if len(seg_durations) == len(coords) - 1:
        times = [0.0]
        for d in seg_durations:
            times.append(times[-1] + d)
        k = r["duration"] / times[-1] if times[-1] > 0 else 1.0
        times = [t * k for t in times]
    else:
        times = times_from_spans(coords, [], [], float(r["duration"]))
    return Route(
        coords=coords,
        times_s=times,
        distance_mi=float(r["distance"]) / geo.METERS_PER_MILE,
        duration_s=float(r["duration"]),
        provider="osrm",
        note="Car profile (demo server); truck speeds and restrictions not applied",
    )


# --------------------------------------------------------------------------- shared
def overlap_ratio(a: Route, b: Route, samples: int = 25, threshold_mi: float = 1.5) -> float:
    """Share of points sampled along `a` that lie within threshold of `b`'s line."""
    step = max(1, len(b.coords) // 600)
    b_pts = b.coords[::step] + [b.coords[-1]]
    hits = 0
    for i in range(samples):
        p = a.point_at_mile(a.distance_mi * (i + 0.5) / samples)
        if min(geo.haversine_mi(p, q) for q in b_pts) <= threshold_mi:
            hits += 1
    return hits / samples


def _distinct(routes: list[Route], candidate: Route, max_overlap: float = 0.9) -> bool:
    return all(overlap_ratio(candidate, r) < max_overlap and overlap_ratio(r, candidate) < max_overlap for r in routes)


def get_routes(origin: geo.LatLng, destination: geo.LatLng, departure: datetime, gross_lb: float) -> list[Route]:
    request = _here_request if settings.HERE_API_KEY else _osrm_request
    routes = request(origin, destination, departure, gross_lb)
    if not routes:
        raise RoutingError("No drivable route found between these places")

    unique: list[Route] = []
    for r in routes:
        if _distinct(unique, r):
            unique.append(r)

    if len(unique) < 3:
        main = unique[0]
        mid = main.point_at_mile(main.distance_mi / 2)
        brg = geo.bearing_deg(origin, destination)
        straight = geo.haversine_mi(origin, destination)
        offsets = [max(10.0, min(120.0, straight * f)) for f in (0.15, 0.3)]
        vias = [geo.offset_point(mid, brg + side, off) for off in offsets for side in (90, -90)]

        def try_via(v):
            try:
                found = request(origin, destination, departure, gross_lb, via=v, alternatives=0)
                return found[0] if found else None
            except RoutingError as exc:
                log.info("via route failed: %s", exc)
                return None

        with ThreadPoolExecutor(max_workers=4) as pool:
            candidates = list(pool.map(try_via, vias))
        for c in candidates:
            if c is None or len(unique) >= 3:
                continue
            # Reject detours that are absurdly long compared with the main route.
            if c.duration_s > main.duration_s * 1.6:
                continue
            if _distinct(unique, c):
                c.note = (c.note + "; " if c.note else "") + "Alternative generated via a waypoint"
                unique.append(c)

    return unique[:3]
