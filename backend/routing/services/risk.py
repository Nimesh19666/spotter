"""Weather risk classification using the assessment's risk and load rules.

Decisions on gaps in the brief (also documented in README):
- Values are rounded to the table's precision before classifying (wind to whole
  mph, rain/snow to 0.01 in/hr), so the number shown always matches its level.
- A value on a shared boundary goes to the higher band (0.25 in/hr rain is High),
  except No Travel, which starts strictly above the limit as written (">1.00").
- A checkpoint's level is the worst of wind, rain, snow and the load rule.
- Load rules apply to cargo weight; ">30,000 lb" is strictly greater.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import IntEnum


class Level(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return LEVEL_LABELS[self]


LEVEL_LABELS = {
    Level.LOW: "Low",
    Level.MODERATE: "Moderate",
    Level.HIGH: "High",
    Level.SEVERE: "Severe",
    Level.NO_TRAVEL: "No Travel",
}

LOAD_NO_TRAVEL_LB = 30_000
LOAD_SEVERE_LB = 40_000


def _round_half_up(x: float, digits: int = 0) -> float:
    # Python's round() rounds halves to even (24.5 -> 24); the table expects 24.5 -> 25.
    k = 10**digits
    return math.floor(x * k + 0.5 + 1e-9) / k


def round_wind(mph: float | None) -> float | None:
    return None if mph is None else _round_half_up(mph)


def round_precip(inches: float | None) -> float | None:
    return None if inches is None else _round_half_up(inches, 2)


def classify_wind(mph: float | None) -> Level | None:
    if mph is None:
        return None
    mph = round_wind(mph)
    if mph < 25:
        return Level.LOW
    if mph < 35:
        return Level.MODERATE
    if mph < 45:
        return Level.HIGH
    if mph < 55:
        return Level.SEVERE
    return Level.NO_TRAVEL


def classify_rain(in_per_hr: float | None) -> Level | None:
    if in_per_hr is None:
        return None
    v = round_precip(in_per_hr)
    if v < 0.10:
        return Level.LOW
    if v < 0.25:
        return Level.MODERATE
    if v < 0.50:
        return Level.HIGH
    if v <= 1.00:
        return Level.SEVERE
    return Level.NO_TRAVEL


def classify_snow(in_per_hr: float | None) -> Level | None:
    if in_per_hr is None:
        return None
    v = round_precip(in_per_hr)
    if v < 0.5:
        return Level.LOW
    if v < 1.0:
        return Level.MODERATE
    if v < 2.0:
        return Level.HIGH
    if v <= 3.0:
        return Level.SEVERE
    return Level.NO_TRAVEL


def classify_load(mph: float | None, cargo_lb: float) -> Level | None:
    """Level forced by the load rules, or None when no load rule applies."""
    if mph is None:
        return None
    mph = round_wind(mph)
    if mph >= 55:
        return Level.NO_TRAVEL
    if 45 <= mph < 55 and cargo_lb > LOAD_NO_TRAVEL_LB:
        return Level.NO_TRAVEL
    if 35 <= mph < 45 and cargo_lb > LOAD_SEVERE_LB:
        return Level.SEVERE
    return None


@dataclass(frozen=True)
class Assessment:
    level: Level | None
    wind_level: Level | None = None
    rain_level: Level | None = None
    snow_level: Level | None = None
    load_level: Level | None = None
    reasons: tuple[str, ...] = field(default_factory=tuple)

    @property
    def label(self) -> str:
        return "No data" if self.level is None else self.level.label


def _fmt_lb(lb: float) -> str:
    return f"{lb:,.0f} lb"


def assess(
    wind_mph: float | None,
    rain_in: float | None,
    snow_in: float | None,
    cargo_lb: float,
) -> Assessment:
    wind = round_wind(wind_mph)
    rain = round_precip(rain_in)
    snow = round_precip(snow_in)

    wl, rl, sl = classify_wind(wind), classify_rain(rain), classify_snow(snow)
    ll = classify_load(wind, cargo_lb)
    levels = [lv for lv in (wl, rl, sl, ll) if lv is not None]
    if not levels:
        return Assessment(level=None, reasons=("No forecast available for this time",))
    final = max(levels)

    reasons: list[str] = []
    if final > Level.LOW:
        if ll == final and (wl is None or ll > wl):
            if wind >= 55:
                reasons.append(f"Wind {wind:.0f} mph: No Travel for any load")
            elif ll == Level.NO_TRAVEL:
                reasons.append(
                    f"Wind {wind:.0f} mph with {_fmt_lb(cargo_lb)} cargo "
                    f"(over {_fmt_lb(LOAD_NO_TRAVEL_LB)}): No Travel"
                )
            else:
                reasons.append(
                    f"Wind {wind:.0f} mph with {_fmt_lb(cargo_lb)} cargo "
                    f"(over {_fmt_lb(LOAD_SEVERE_LB)}): Severe"
                )
        elif wl == final:
            reasons.append(f"Wind {wind:.0f} mph: {final.label}")
        if rl == final:
            reasons.append(f"Rain {rain:.2f} in/hr: {final.label}")
        if sl == final:
            reasons.append(f"Snow {snow:.2f} in/hr: {final.label}")

    return Assessment(
        level=final,
        wind_level=wl,
        rain_level=rl,
        snow_level=sl,
        load_level=ll,
        reasons=tuple(reasons),
    )
