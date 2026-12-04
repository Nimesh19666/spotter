"""Checkpoint sampling along a route, with the truck's ETA at each one."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from .route_model import Route

ALLOWED_INTERVALS = (10, 25, 50, 75, 100)


@dataclass
class Checkpoint:
    index: int
    mile: float
    lat: float
    lng: float
    elapsed_s: float
    eta: datetime
    covers_from_mi: float
    covers_to_mi: float

    @property
    def covers_mi(self) -> float:
        return self.covers_to_mi - self.covers_from_mi


def checkpoint_miles(total_mi: float, interval_mi: float) -> list[float]:
    """0, i, 2i, ... plus the destination. A tail shorter than a quarter interval
    is merged into the destination so the last checkpoint is not a near-duplicate."""
    if total_mi <= 0:
        return [0.0]
    marks = [0.0]
    m = interval_mi
    while m < total_mi:
        marks.append(m)
        m += interval_mi
    if len(marks) > 1 and total_mi - marks[-1] < interval_mi * 0.25:
        marks[-1] = total_mi
    else:
        marks.append(total_mi)
    return marks


def build_checkpoints(route: Route, interval_mi: float, departure: datetime) -> list[Checkpoint]:
    marks = checkpoint_miles(route.distance_mi, interval_mi)
    out: list[Checkpoint] = []
    for i, mile in enumerate(marks):
        # Each checkpoint represents the road up to halfway to its neighbours,
        # so the covered miles add up exactly to the route length.
        start = 0.0 if i == 0 else (marks[i - 1] + mile) / 2
        end = route.distance_mi if i == len(marks) - 1 else (mile + marks[i + 1]) / 2
        lat, lng = route.point_at_mile(mile)
        elapsed = route.elapsed_at_mile(mile)
        out.append(
            Checkpoint(
                index=i,
                mile=mile,
                lat=lat,
                lng=lng,
                elapsed_s=elapsed,
                eta=departure + timedelta(seconds=elapsed),
                covers_from_mi=start,
                covers_to_mi=end,
            )
        )
    return out
