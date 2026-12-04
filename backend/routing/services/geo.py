"""Small geometry helpers. Coordinates are (lat, lng) tuples throughout."""
from __future__ import annotations

import math
from bisect import bisect_right
from typing import Sequence

EARTH_RADIUS_MI = 3958.7613
METERS_PER_MILE = 1609.344

LatLng = tuple[float, float]


def haversine_mi(a: LatLng, b: LatLng) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    dlat, dlng = lat2 - lat1, lng2 - lng1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_MI * math.asin(min(1.0, math.sqrt(h)))


def cumulative_miles(coords: Sequence[LatLng]) -> list[float]:
    cum = [0.0]
    for i in range(1, len(coords)):
        cum.append(cum[-1] + haversine_mi(coords[i - 1], coords[i]))
    return cum


def _locate(cum: Sequence[float], d: float) -> tuple[int, float]:
    """Segment index i (cum[i] <= d <= cum[i+1]) and the fraction along it."""
    if d <= 0:
        return 0, 0.0
    if d >= cum[-1]:
        return max(0, len(cum) - 2), 1.0
    i = bisect_right(cum, d) - 1
    seg = cum[i + 1] - cum[i]
    return i, 0.0 if seg <= 0 else (d - cum[i]) / seg


def point_at(coords: Sequence[LatLng], cum: Sequence[float], d: float) -> LatLng:
    if len(coords) == 1:
        return coords[0]
    i, f = _locate(cum, d)
    (lat1, lng1), (lat2, lng2) = coords[i], coords[i + 1]
    return (lat1 + (lat2 - lat1) * f, lng1 + (lng2 - lng1) * f)


def value_at(cum: Sequence[float], values: Sequence[float], d: float) -> float:
    """Linearly interpolate a per-vertex value (e.g. elapsed seconds) at distance d."""
    if len(values) == 1:
        return values[0]
    i, f = _locate(cum, d)
    return values[i] + (values[i + 1] - values[i]) * f


def slice_line(coords: Sequence[LatLng], cum: Sequence[float], d0: float, d1: float) -> list[LatLng]:
    """Sub-polyline between distances d0 and d1 (inclusive, interpolated ends)."""
    d0, d1 = max(0.0, d0), min(cum[-1], d1)
    if d1 <= d0:
        p = point_at(coords, cum, d0)
        return [p, p]
    out = [point_at(coords, cum, d0)]
    i0 = bisect_right(cum, d0)
    i1 = bisect_right(cum, d1)
    out.extend(coords[i0:i1])
    out.append(point_at(coords, cum, d1))
    return out


def simplify_indices(coords: Sequence[LatLng], tolerance_deg: float) -> list[int]:
    """Ramer-Douglas-Peucker; returns kept vertex indices (first and last always kept)."""
    n = len(coords)
    if n <= 2:
        return list(range(n))
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    tol2 = tolerance_deg * tolerance_deg
    while stack:
        s, e = stack.pop()
        if e <= s + 1:
            continue
        (y1, x1), (y2, x2) = coords[s], coords[e]
        k = math.cos(math.radians((y1 + y2) / 2))
        x1k, x2k = x1 * k, x2 * k
        dx, dy = x2k - x1k, y2 - y1
        seg2 = dx * dx + dy * dy
        best, best_i = -1.0, s
        for i in range(s + 1, e):
            y, x = coords[i]
            xk = x * k
            if seg2 == 0:
                d2 = (xk - x1k) ** 2 + (y - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((xk - x1k) * dx + (y - y1) * dy) / seg2))
                px, py = x1k + t * dx, y1 + t * dy
                d2 = (xk - px) ** 2 + (y - py) ** 2
            if d2 > best:
                best, best_i = d2, i
        if best > tol2:
            keep[best_i] = True
            stack.append((s, best_i))
            stack.append((best_i, e))
    return [i for i, k in enumerate(keep) if k]


def offset_point(origin: LatLng, bearing_deg: float, distance_mi: float) -> LatLng:
    lat1, lng1 = map(math.radians, origin)
    brg = math.radians(bearing_deg)
    dr = distance_mi / EARTH_RADIUS_MI
    lat2 = math.asin(math.sin(lat1) * math.cos(dr) + math.cos(lat1) * math.sin(dr) * math.cos(brg))
    lng2 = lng1 + math.atan2(
        math.sin(brg) * math.sin(dr) * math.cos(lat1), math.cos(dr) - math.sin(lat1) * math.sin(lat2)
    )
    return (math.degrees(lat2), (math.degrees(lng2) + 540) % 360 - 180)


def bearing_deg(a: LatLng, b: LatLng) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    y = math.sin(lng2 - lng1) * math.cos(lat2)
    x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lng2 - lng1)
    return (math.degrees(math.atan2(y, x)) + 360) % 360
