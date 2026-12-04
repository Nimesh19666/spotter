"""Place search. HERE Geocoding when a key is set, otherwise Open-Meteo's free
place-name search. "lat,lng" input is accepted directly."""
from __future__ import annotations

import re

import requests
from django.conf import settings
from django.core.cache import cache

COORD_RE = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$")


class GeocodeError(Exception):
    pass


def search(q: str, limit: int = 6) -> list[dict]:
    q = q.strip()
    if len(q) < 2:
        return []
    m = COORD_RE.match(q)
    if m:
        lat, lng = float(m.group(1)), float(m.group(2))
        if -90 <= lat <= 90 and -180 <= lng <= 180:
            return [{"label": f"{lat:.5f}, {lng:.5f}", "lat": lat, "lng": lng}]
    key = f"geo:v1:{bool(settings.HERE_API_KEY)}:{q.lower()}"
    hit = cache.get(key)
    if hit is not None:
        return hit
    results = _here(q, limit) if settings.HERE_API_KEY else _open_meteo(q, limit)
    cache.set(key, results, 60 * 60 * 24)
    return results


def _here(q: str, limit: int) -> list[dict]:
    try:
        resp = requests.get(
            "https://geocode.search.hereapi.com/v1/geocode",
            params={"q": q, "limit": limit, "in": "countryCode:USA,CAN,MEX", "apiKey": settings.HERE_API_KEY},
            timeout=10,
        )
    except requests.RequestException as exc:
        raise GeocodeError(f"Geocoding unreachable: {exc}") from exc
    if resp.status_code != 200:
        raise GeocodeError(f"Geocoding error ({resp.status_code})")
    return [
        {"label": it.get("title", ""), "lat": it["position"]["lat"], "lng": it["position"]["lng"]}
        for it in resp.json().get("items", [])
        if "position" in it
    ]


def _open_meteo(q: str, limit: int) -> list[dict]:
    try:
        resp = requests.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": q.split(",")[0].strip(), "count": limit * 2, "language": "en"},
            timeout=10,
        )
    except requests.RequestException as exc:
        raise GeocodeError(f"Geocoding unreachable: {exc}") from exc
    if resp.status_code != 200:
        raise GeocodeError(f"Geocoding error ({resp.status_code})")
    out = []
    for it in resp.json().get("results", []) or []:
        if it.get("country_code") not in ("US", "CA", "MX"):
            continue
        parts = [it.get("name"), it.get("admin1"), it.get("country_code")]
        out.append({"label": ", ".join(p for p in parts if p), "lat": it["latitude"], "lng": it["longitude"]})
    return out[:limit]
