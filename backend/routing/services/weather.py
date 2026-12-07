"""Open-Meteo hourly forecasts, batched and cached.

We request base units (mm, cm) and convert ourselves, so the conversion is explicit:
rain = rain + showers (mm -> in), snow = snowfall (cm -> in). Wind is requested in mph.
Precipitation values are "sum over the preceding hour", so for a truck passing at
10:20 we use the 11:00 value (the hour that contains 10:20). Wind is instantaneous,
so it is interpolated between the two surrounding hours.
"""
from __future__ import annotations

import bisect
import logging
import math
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import requests
from django.conf import settings
from django.core.cache import cache

from .geo import LatLng

log = logging.getLogger(__name__)

MM_PER_IN = 25.4
CM_PER_IN = 2.54
FORECAST_HORIZON_DAYS = 16
BATCH_SIZE = 50
SNAP_DEG = 0.05  # ~5 km; nearby points (and overlapping routes) share one forecast
HOURLY_VARS = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"


class WeatherError(Exception):
    pass


class WeatherRateLimited(WeatherError):
    """The primary weather provider refused the request because of its usage limits."""


class Forecasts(dict):
    """Forecast series keyed by snapped point, plus which provider produced them."""

    source = "open-meteo"


@dataclass
class Sample:
    wind_mph: float | None
    gust_mph: float | None
    rain_in: float | None
    snow_in: float | None


@dataclass
class HourlySeries:
    start_ts: int  # unix seconds of first hour
    wind: list[float | None]
    gust: list[float | None]
    rain_in: list[float | None]
    snow_in: list[float | None]

    def _idx(self, ts: float) -> float:
        return (ts - self.start_ts) / 3600.0

    def sample(self, when: datetime) -> Sample:
        x = self._idx(when.timestamp())
        n = len(self.wind)
        if x < 0 or x > n - 1:
            return Sample(None, None, None, None)
        lo = int(math.floor(x))
        hi = min(n - 1, lo + 1)
        f = x - lo

        def lerp(arr):
            a, b = arr[lo], arr[hi]
            if a is None or b is None:
                return a if b is None else b
            return a + (b - a) * f

        bucket = int(math.ceil(x - 1e-9))  # hour whose preceding-hour sum covers `when`
        return Sample(
            wind_mph=lerp(self.wind),
            gust_mph=lerp(self.gust),
            rain_in=self.rain_in[bucket],
            snow_in=self.snow_in[bucket],
        )


SNAP_STEPS = (0.05, 0.1, 0.15, 0.2, 0.3, 0.5)


def snap(p: LatLng, deg: float = SNAP_DEG) -> LatLng:
    return (round(round(p[0] / deg) * deg, 4), round(round(p[1] / deg) * deg, 4))


def choose_snap(points: list[LatLng], budget: int) -> float:
    """Finest grid whose unique locations fit the per-request budget."""
    for deg in SNAP_STEPS:
        if len({snap(p, deg) for p in points}) <= budget:
            return deg
    return SNAP_STEPS[-1]


def _hour_floor(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)


def _cache_key(p: LatLng, start: datetime, end: datetime) -> str:
    return f"wx:v1:{p[0]:.4f}:{p[1]:.4f}:{start:%Y%m%d%H}:{end:%Y%m%d%H}"


def _parse(loc: dict) -> HourlySeries:
    h = loc["hourly"]

    def conv(vals, k):
        return [None if v is None else v / k for v in vals]

    rain = [
        None if (r is None and s is None) else ((r or 0.0) + (s or 0.0)) / MM_PER_IN
        for r, s in zip(h["rain"], h["showers"])
    ]
    return HourlySeries(
        start_ts=int(h["time"][0]),
        wind=list(h["wind_speed_10m"]),
        gust=list(h["wind_gusts_10m"]),
        rain_in=rain,
        snow_in=conv(h["snowfall"], CM_PER_IN),
    )


def _fetch_batch(points: list[LatLng], start: datetime, end: datetime) -> list[HourlySeries]:
    base = "https://customer-api.open-meteo.com" if settings.OPEN_METEO_API_KEY else "https://api.open-meteo.com"
    params = {
        "latitude": ",".join(f"{p[0]:.4f}" for p in points),
        "longitude": ",".join(f"{p[1]:.4f}" for p in points),
        "hourly": HOURLY_VARS,
        "wind_speed_unit": "mph",
        "timeformat": "unixtime",
        "timezone": "GMT",
        "start_hour": start.strftime("%Y-%m-%dT%H:%M"),
        "end_hour": end.strftime("%Y-%m-%dT%H:%M"),
    }
    if settings.OPEN_METEO_API_KEY:
        params["apikey"] = settings.OPEN_METEO_API_KEY
    resp = None
    for attempt in range(4):
        try:
            resp = requests.get(f"{base}/v1/forecast", params=params, timeout=25)
        except requests.RequestException as exc:
            if attempt == 3:
                raise WeatherError(f"Weather service unreachable: {exc}") from exc
            time.sleep(1.5 * (attempt + 1))
            continue
        if resp.status_code == 429:
            try:
                reason = str(resp.json().get("reason", "")).lower()
            except ValueError:
                reason = ""
            hard = "daily" in reason or "hourly" in reason  # waiting a few seconds won't help
            if hard or attempt == 3:
                if "daily" in reason:
                    when = "The free weather service's daily limit is used up. Try again later today or tomorrow."
                elif "hourly" in reason:
                    when = "The free weather service's hourly limit is used up. Try again in a few minutes."
                else:
                    when = "The free weather service is busy right now. Wait about a minute and try again."
                raise WeatherRateLimited(
                    f"{when} Plans for a trip you already planned recently load instantly from cache."
                )
            time.sleep((3, 6, 10)[attempt])  # per-minute limit: back off and retry
            continue
        break
    if resp.status_code != 200:
        try:
            reason = resp.json().get("reason", resp.text[:200])
        except ValueError:
            reason = resp.text[:200]
        raise WeatherError(f"Weather service error ({resp.status_code}): {reason}")
    data = resp.json()
    if isinstance(data, dict):
        data = [data]
    return [_parse(loc) for loc in data]


# ---------------------------------------------------------------- backup: MET Norway
MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
MS_TO_MPH = 2.2369363


def _interp(times: list[int], vals: list[float | None], t: int) -> float | None:
    if not times or t < times[0] or t > times[-1]:
        return None
    hi = bisect.bisect_left(times, t)
    if times[hi] == t:
        return vals[hi]
    lo = hi - 1
    a, b = vals[lo], vals[hi]
    if a is None or b is None:
        return a if b is None else b
    f = (t - times[lo]) / (times[hi] - times[lo])
    return a + (b - a) * f


def _parse_met(data: dict, start: datetime, end: datetime) -> HourlySeries:
    """Hourly series on the same grid as the primary provider.

    MET's compact feed has wind speed and temperature at each timestep and a precipitation
    total for the period that follows it (1 h early on, then 6 h). It has no gust or snowfall
    fields, so gusts are left unknown and precipitation is treated as snow (10:1 snow-to-water)
    when the air temperature is at or below 0.5 C, otherwise as rain.
    """
    entries = data["properties"]["timeseries"]
    times = [int(datetime.fromisoformat(e["time"].replace("Z", "+00:00")).timestamp()) for e in entries]
    wind = [e["data"]["instant"]["details"].get("wind_speed") for e in entries]
    temp = [e["data"]["instant"]["details"].get("air_temperature") for e in entries]
    start_ts = int(start.timestamp())
    n = int((end - start).total_seconds() // 3600) + 1

    out_wind, out_rain, out_snow = [], [], []
    for h in range(n):
        t = start_ts + h * 3600
        w = _interp(times, wind, t)
        out_wind.append(None if w is None else w * MS_TO_MPH)
        idx = bisect.bisect_right(times, t - 3600) - 1  # period that contains the hour ending at t
        mm = None
        if 0 <= idx < len(entries) and t - 3600 <= times[-1]:
            d = entries[idx]["data"]
            for key, hours in (("next_1_hours", 1), ("next_6_hours", 6), ("next_12_hours", 12)):
                if key in d:
                    mm = d[key]["details"].get("precipitation_amount")
                    mm = None if mm is None else mm / hours
                    break
        c = _interp(times, temp, t)
        if mm is None:
            out_rain.append(None)
            out_snow.append(None)
        elif c is not None and c <= 0.5:
            out_rain.append(0.0)
            out_snow.append(mm * 10 / MM_PER_IN)
        else:
            out_rain.append(mm / MM_PER_IN)
            out_snow.append(0.0)
    return HourlySeries(start_ts=start_ts, wind=out_wind, gust=[None] * n, rain_in=out_rain, snow_in=out_snow)


def _fetch_met_point(p: LatLng, start: datetime, end: datetime) -> HourlySeries:
    time.sleep(0.1)  # stay well inside MET's 20 requests/second courtesy limit
    try:
        resp = requests.get(
            MET_URL,
            params={"lat": f"{p[0]:.4f}", "lon": f"{p[1]:.4f}"},
            headers={"User-Agent": settings.MET_USER_AGENT},
            timeout=20,
        )
    except requests.RequestException as exc:
        raise WeatherError(f"Backup weather service unreachable: {exc}") from exc
    if resp.status_code != 200:
        raise WeatherError(f"Backup weather service error ({resp.status_code})")
    return _parse_met(resp.json(), start, end)


def _fetch_met(points: list[LatLng], start: datetime, end: datetime) -> list[HourlySeries]:
    with ThreadPoolExecutor(max_workers=5) as pool:
        return list(pool.map(lambda p: _fetch_met_point(p, start, end), points))


def get_forecasts(
    points: list[LatLng], start: datetime, end: datetime, snap_deg: float = SNAP_DEG
) -> Forecasts:
    """Hourly series for each snapped point covering [start, end] (UTC).
    Returns a dict keyed by the *snapped* point; look up with `snap(p, snap_deg)`."""
    start, end = _hour_floor(start), _hour_floor(end) + timedelta(hours=1)
    unique = sorted({snap(p, snap_deg) for p in points})
    result = Forecasts()
    missing: list[LatLng] = []
    cached = cache.get_many([_cache_key(p, start, end) for p in unique])
    for p in unique:
        hit = cached.get(_cache_key(p, start, end))
        if hit is not None:
            result[p] = hit
        else:
            missing.append(p)

    if missing:
        to_cache = {}
        try:
            batches = [missing[i : i + BATCH_SIZE] for i in range(0, len(missing), BATCH_SIZE)]
            with ThreadPoolExecutor(max_workers=4) as pool:
                fetched = list(pool.map(lambda b: _fetch_batch(b, start, end), batches))
            for batch, series_list in zip(batches, fetched):
                if len(series_list) != len(batch):
                    raise WeatherError("Weather service returned an unexpected number of locations")
                for p, s in zip(batch, series_list):
                    result[p] = s
                    to_cache[_cache_key(p, start, end)] = s
        except WeatherRateLimited as limited:
            if not settings.WEATHER_FALLBACK:
                raise
            log.warning("Open-Meteo limit reached; using MET Norway for %d points", len(missing))
            try:
                series_list = _fetch_met(missing, start, end)
            except WeatherError as exc:
                raise WeatherError(f"{limited} (Backup weather service also failed: {exc})") from exc
            result.source = "met"
            for p, s in zip(missing, series_list):
                result[p] = s
                to_cache[_cache_key(p, start, end)] = s
        cache.set_many(to_cache, timeout=settings.WEATHER_CACHE_SECONDS)
    log.info("weather: %d points, %d cached, %d fetched", len(unique), len(unique) - len(missing), len(missing))
    return result


def forecast_limit(now: datetime | None = None) -> datetime:
    now = now or datetime.now(timezone.utc)
    return _hour_floor(now) + timedelta(days=FORECAST_HORIZON_DAYS) - timedelta(hours=1)
