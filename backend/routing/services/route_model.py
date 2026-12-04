"""Provider-independent route representation."""
from __future__ import annotations

from dataclasses import dataclass, field

from . import geo


@dataclass
class Route:
    """A drivable route. `times_s[i]` is elapsed seconds from departure at coords[i]."""

    coords: list[geo.LatLng]
    times_s: list[float]
    distance_mi: float
    duration_s: float
    provider: str
    note: str = ""
    cum_mi: list[float] = field(default_factory=list)

    def __post_init__(self) -> None:
        if len(self.coords) != len(self.times_s):
            raise ValueError("coords and times_s must align")
        if not self.cum_mi:
            raw = geo.cumulative_miles(self.coords)
            # Scale haversine distance to the provider's official length so mile
            # markers match the reported route distance.
            scale = self.distance_mi / raw[-1] if raw[-1] > 0 else 1.0
            self.cum_mi = [d * scale for d in raw]

    def elapsed_at_mile(self, mile: float) -> float:
        return geo.value_at(self.cum_mi, self.times_s, mile)

    def point_at_mile(self, mile: float) -> geo.LatLng:
        return geo.point_at(self.coords, self.cum_mi, mile)


def times_from_spans(
    coords: list[geo.LatLng],
    span_offsets: list[int],
    span_durations: list[float],
    total_duration: float,
) -> list[float]:
    """Per-vertex elapsed seconds. Each span's duration is spread over its vertices
    in proportion to distance, so slower stretches (cities, mountains) take longer.
    Falls back to uniform speed over the whole line when no spans are given."""
    n = len(coords)
    seg = [geo.haversine_mi(coords[i], coords[i + 1]) for i in range(n - 1)]
    seconds = [0.0] * (n - 1)
    if span_offsets and len(span_offsets) == len(span_durations):
        bounds = list(span_offsets) + [n - 1]
        for k, dur in enumerate(span_durations):
            a, b = bounds[k], bounds[k + 1]
            length = sum(seg[a:b])
            for i in range(a, b):
                seconds[i] = dur * (seg[i] / length) if length > 0 else dur / max(1, b - a)
    else:
        total_len = sum(seg)
        for i in range(n - 1):
            seconds[i] = total_duration * (seg[i] / total_len) if total_len > 0 else 0.0
    out = [0.0]
    for s in seconds:
        out.append(out[-1] + s)
    if out[-1] > 0 and total_duration > 0:
        k = total_duration / out[-1]
        out = [t * k for t in out]
    return out
