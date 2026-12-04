"""Route summaries and the recommendation order from the brief:

0. Any No Travel miles rank last (the brief does not cover this; it's our rule)
1. Fewest Severe miles
2. Fewest High miles
3. Lowest average risk (distance-weighted, Low=0 ... No Travel=4)
4. Shortest travel time

Differences smaller than a tolerance count as a tie and fall through to the next
criterion. Without this, one extra Severe mile would beat a route that is hours
faster, which is not a sensible "balance of weather risk and travel time".
"""
from __future__ import annotations

from dataclasses import dataclass, field
from functools import cmp_to_key

from .risk import Level

MILES_TOLERANCE = 5.0
AVG_RISK_TOLERANCE = 0.05


@dataclass
class RouteScore:
    route_id: str
    name: str
    duration_s: float
    distance_mi: float
    miles_by_level: dict[Level, float]
    unknown_mi: float
    avg_risk: float | None

    @property
    def no_travel_mi(self) -> float:
        return self.miles_by_level[Level.NO_TRAVEL]

    @property
    def severe_mi(self) -> float:
        return self.miles_by_level[Level.SEVERE]

    @property
    def high_mi(self) -> float:
        return self.miles_by_level[Level.HIGH]


def score_route(route_id, name, duration_s, distance_mi, segments) -> RouteScore:
    """segments: iterable of (level | None, miles)."""
    miles = {lv: 0.0 for lv in Level}
    unknown = 0.0
    weighted = 0.0
    known = 0.0
    for level, mi in segments:
        if level is None:
            unknown += mi
            continue
        miles[level] += mi
        weighted += int(level) * mi
        known += mi
    return RouteScore(
        route_id=route_id,
        name=name,
        duration_s=duration_s,
        distance_mi=distance_mi,
        miles_by_level=miles,
        unknown_mi=unknown,
        avg_risk=(weighted / known) if known > 0 else None,
    )


@dataclass
class Decision:
    criterion: str
    detail: str


def _fmt_hm(seconds: float) -> str:
    m = int(round(abs(seconds) / 60))
    h, m = divmod(m, 60)
    return f"{h}h {m:02d}m" if h else f"{m}m"


def compare(a: RouteScore, b: RouteScore) -> tuple[int, Decision]:
    """Negative if a is better. Also says which criterion decided it."""
    a_nt, b_nt = a.no_travel_mi > 0, b.no_travel_mi > 0
    if a_nt != b_nt:
        better, worse = (b, a) if a_nt else (a, b)
        return (1 if a_nt else -1), Decision(
            "no_travel", f"{better.name} has no No Travel miles; {worse.name} has {worse.no_travel_mi:.0f}"
        )
    if a_nt and b_nt and abs(a.no_travel_mi - b.no_travel_mi) > MILES_TOLERANCE:
        d = a.no_travel_mi - b.no_travel_mi
        return (1 if d > 0 else -1), Decision("no_travel", f"{abs(d):.0f} fewer No Travel miles")

    for crit, attr, label in (("severe", "severe_mi", "Severe"), ("high", "high_mi", "High")):
        d = getattr(a, attr) - getattr(b, attr)
        if abs(d) > MILES_TOLERANCE:
            return (1 if d > 0 else -1), Decision(crit, f"{abs(d):.0f} fewer {label} miles")

    ar = a.avg_risk if a.avg_risk is not None else 0.0
    br = b.avg_risk if b.avg_risk is not None else 0.0
    if abs(ar - br) > AVG_RISK_TOLERANCE:
        return (1 if ar > br else -1), Decision("avg_risk", f"lower average risk ({min(ar, br):.2f} vs {max(ar, br):.2f})")

    d = a.duration_s - b.duration_s
    if d == 0:
        return 0, Decision("tie", "identical on every criterion")
    return (1 if d > 0 else -1), Decision("time", f"{_fmt_hm(d)} faster with similar weather risk")


@dataclass
class Ranking:
    order: list[RouteScore]
    reasons: dict[str, list[str]] = field(default_factory=dict)
    all_no_travel: bool = False
    fastest_id: str = ""


def rank(scores: list[RouteScore]) -> Ranking:
    order = sorted(scores, key=cmp_to_key(lambda a, b: compare(a, b)[0]))
    best = order[0]
    reasons: dict[str, list[str]] = {best.route_id: []}
    for i, other in enumerate(order[1:], start=1):
        _, decision = compare(best, other)
        reasons[best.route_id].append(f"vs {other.name}: {decision.detail}")
        ahead = order[i - 1]
        _, d2 = compare(ahead, other)
        reasons[other.route_id] = [f"{ahead.name} ranks higher: {d2.detail}"]
    fastest = min(scores, key=lambda s: s.duration_s)
    return Ranking(
        order=order,
        reasons=reasons,
        all_no_travel=all(s.no_travel_mi > 0 for s in scores),
        fastest_id=fastest.route_id,
    )
