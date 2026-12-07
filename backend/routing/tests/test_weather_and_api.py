from datetime import datetime, timedelta, timezone

import pytest
from rest_framework.test import APIClient

from routing.services import planner, weather
from routing.services.weather import HourlySeries, _parse

T0 = datetime(2026, 12, 5, 6, 0, tzinfo=timezone.utc)


def series(n=60, wind=10.0, rain=0.0, snow=0.0):
    return HourlySeries(
        start_ts=int(T0.timestamp()),
        wind=[wind] * n,
        gust=[wind * 1.4] * n,
        rain_in=[rain] * n,
        snow_in=[snow] * n,
    )


def test_sample_interpolates_wind_and_uses_hour_bucket_for_precip():
    s = series(4)
    s.wind = [10, 20, 30, 40]
    s.rain_in = [0.0, 0.1, 0.3, 0.6]
    smp = s.sample(T0 + timedelta(minutes=90))  # 07:30
    assert smp.wind_mph == pytest.approx(25)
    assert smp.rain_in == 0.3  # 08:00 value = rain during 07:00-08:00
    exact = s.sample(T0 + timedelta(hours=1))
    assert exact.rain_in == 0.1 and exact.wind_mph == 20


def test_sample_out_of_range_is_missing():
    s = series(3)
    assert s.sample(T0 + timedelta(hours=5)).wind_mph is None
    assert s.sample(T0 - timedelta(hours=1)).rain_in is None


def test_parse_converts_units_and_adds_showers():
    loc = {
        "hourly": {
            "time": [int(T0.timestamp())],
            "wind_speed_10m": [30.0],
            "wind_gusts_10m": [45.0],
            "rain": [2.54],
            "showers": [2.54],
            "snowfall": [2.54],
        }
    }
    s = _parse(loc)
    assert s.rain_in[0] == pytest.approx(0.2)
    assert s.snow_in[0] == pytest.approx(1.0)
    assert s.wind[0] == 30.0


# ------------------------------------------------------------------ API end to end
def _fake_routes(origin, destination, departure, gross_lb):
    from routing.services.route_model import Route, times_from_spans

    def line(lat_offset, miles, hours):
        n = 60
        coords = [
            (origin[0] + (destination[0] - origin[0]) * i / (n - 1) + lat_offset * (1 - abs(2 * i / (n - 1) - 1)),
             origin[1] + (destination[1] - origin[1]) * i / (n - 1))
            for i in range(n)
        ]
        return Route(coords, times_from_spans(coords, [], [], hours * 3600), miles, hours * 3600, "here")

    return [line(0.0, 300, 5), line(0.6, 320, 5.5), line(-0.6, 330, 6)]


def _fake_forecasts(points, start, end, snap_deg=weather.SNAP_DEG):
    # Storm (60 mph wind) north of lat 40.1, i.e. only on the northern route's bulge.
    out = {}
    for p in points:
        sp = weather.snap(p, snap_deg)
        out[sp] = series(200, wind=60.0 if sp[0] > 40.1 else 12.0)
        out[sp].start_ts = int((start.replace(minute=0, second=0, microsecond=0)).timestamp())
    return out


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(planner, "get_routes", _fake_routes)
    monkeypatch.setattr(planner, "get_forecasts", _fake_forecasts)
    return APIClient()


def payload(**kw):
    dep = (datetime.now(timezone.utc) + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    body = {
        "origin": {"label": "A", "lat": 39.7, "lng": -104.9},
        "destination": {"label": "B", "lat": 39.7, "lng": -100.0},
        "departure": dep,
        "cargo_lb": 20000,
        "interval_mi": 25,
    }
    body.update(kw)
    return body


def test_plan_endpoint_recommends_route_avoiding_storm(client):
    res = client.post("/api/plan/", payload(), format="json")
    assert res.status_code == 200, res.content
    data = res.json()
    assert len(data["routes"]) == 3
    best = data["routes"][0]
    assert best["recommended"] and best["rank"] == 1
    northern = next(r for r in data["routes"] if r["id"] == "B")
    assert northern["no_travel"], "northern route crosses the storm"
    assert northern["rank"] == 3
    assert best["checkpoints"][0]["mile"] == 0
    assert data["heatmap"]["hours"] >= 48
    assert len(data["heatmap"]["levels"]) == len(data["heatmap"]["cells"])
    assert data["request"]["est_gross_lb"] == 20000 + planner.TRUCK_TARE_LB


@pytest.mark.parametrize("interval", [10, 25, 50, 75, 100])
def test_all_checkpoint_intervals_accepted(client, interval):
    res = client.post("/api/plan/", payload(interval_mi=interval), format="json")
    assert res.status_code == 200, res.content
    cps = res.json()["routes"][0]["checkpoints"]
    assert cps[0]["mile"] == 0 and len(cps) >= 2


def test_past_departure_uses_now(client):
    res = client.post("/api/plan/", payload(departure="2020-01-01T00:00:00Z"), format="json")
    assert res.status_code == 200
    assert res.json()["request"]["departure_adjusted"] is True


@pytest.mark.parametrize(
    "override",
    [
        {"interval_mi": 15},
        {"cargo_lb": -1},
        {"departure": "2099-01-01T00:00:00Z"},
        {"destination": {"label": "A", "lat": 39.7, "lng": -104.9}},
    ],
)
def test_validation_errors(client, override):
    res = client.post("/api/plan/", payload(**override), format="json")
    assert res.status_code == 400


def test_choose_snap_coarsens_until_within_budget():
    pts = [(20 + i * 0.01, -120 + i * 0.01) for i in range(5000)]  # 1000 cells at 0.05
    assert weather.choose_snap(pts[:10], 450) == 0.05
    deg = weather.choose_snap(pts, 450)
    assert deg > 0.05
    assert len({weather.snap(p, deg) for p in pts}) <= 450


# ---------------------------------------------------------------- MET Norway backup
def _met_payload():
    def entry(hour, wind, temp, mm1=None, mm6=None):
        d = {"instant": {"details": {"wind_speed": wind, "air_temperature": temp}}}
        if mm1 is not None:
            d["next_1_hours"] = {"details": {"precipitation_amount": mm1}}
        if mm6 is not None:
            d["next_6_hours"] = {"details": {"precipitation_amount": mm6}}
        return {"time": f"2026-12-05T{hour:02d}:00:00Z", "data": d}

    return {"properties": {"timeseries": [
        entry(6, 10.0, 5.0, mm1=2.54),
        entry(7, 20.0, 5.0, mm1=0.0),
        entry(8, 20.0, -3.0, mm1=1.0),
        entry(9, 20.0, -3.0, mm1=0.0),
    ]}}


def test_parse_met_converts_units_and_splits_rain_and_snow():
    s = weather._parse_met(_met_payload(), T0, T0 + timedelta(hours=3))
    assert s.start_ts == int(T0.timestamp()) and len(s.wind) == 4
    assert s.wind[0] == pytest.approx(10.0 * 2.2369363)
    assert s.wind[1] == pytest.approx(20.0 * 2.2369363)
    assert s.gust == [None] * 4
    # 06:00-07:00 had 2.54 mm of rain, reported on the hour ending at 07:00
    assert s.rain_in[1] == pytest.approx(0.1) and s.snow_in[1] == 0.0
    # 08:00-09:00 had 1 mm at -3 C: snow at 10:1 => ~0.39 in, no rain
    assert s.snow_in[3] == pytest.approx(10 / 25.4) and s.rain_in[3] == 0.0


def test_get_forecasts_falls_back_to_met_when_primary_is_rate_limited(monkeypatch):
    from django.core.cache import cache

    cache.clear()

    def limited(points, start, end):
        raise weather.WeatherRateLimited("limit")

    monkeypatch.setattr(weather, "_fetch_batch", limited)
    monkeypatch.setattr(weather, "_fetch_met_point", lambda p, s, e: weather._parse_met(_met_payload(), s, e))
    out = weather.get_forecasts([(40.0, -100.0), (41.0, -101.0)], T0, T0 + timedelta(hours=2))
    assert out.source == "met" and len(out) == 2
    cache.clear()


def test_rate_limit_without_fallback_raises(monkeypatch, settings):
    from django.core.cache import cache

    cache.clear()
    settings.WEATHER_FALLBACK = False
    monkeypatch.setattr(weather, "_fetch_batch", lambda *a: (_ for _ in ()).throw(weather.WeatherRateLimited("limit")))
    with pytest.raises(weather.WeatherError):
        weather.get_forecasts([(40.0, -100.0)], T0, T0 + timedelta(hours=2))
    cache.clear()
