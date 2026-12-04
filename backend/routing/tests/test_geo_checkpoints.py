from datetime import datetime, timezone

import flexpolyline
import pytest

from routing.services import geo
from routing.services.checkpoints import build_checkpoints, checkpoint_miles
from routing.services.route_model import Route, times_from_spans
from routing.services.routing_providers import _parse_here_route, overlap_ratio

DEP = datetime(2026, 12, 5, 6, 0, tzinfo=timezone.utc)


def straight_route(miles=100.0, hours=2.0, n=101):
    # Along the equator, 1 degree of longitude ~ 69.1 miles.
    deg = miles / 69.093
    coords = [(0.0, deg * i / (n - 1)) for i in range(n)]
    times = times_from_spans(coords, [], [], hours * 3600)
    return Route(coords=coords, times_s=times, distance_mi=miles, duration_s=hours * 3600, provider="test")


def test_checkpoint_marks():
    assert checkpoint_miles(100, 25) == [0, 25, 50, 75, 100]
    assert checkpoint_miles(103, 25) == [0, 25, 50, 75, 103]  # short tail merged
    assert checkpoint_miles(110, 25) == [0, 25, 50, 75, 100, 110]
    assert checkpoint_miles(8, 10) == [0, 8]


def test_checkpoints_have_eta_and_cover_whole_route():
    r = straight_route(100, 2)
    cps = build_checkpoints(r, 25, DEP)
    assert [c.mile for c in cps] == [0, 25, 50, 75, 100]
    assert cps[2].eta == datetime(2026, 12, 5, 7, 0, tzinfo=timezone.utc)
    assert sum(c.covers_mi for c in cps) == pytest.approx(100)
    assert cps[0].covers_mi == pytest.approx(12.5)
    assert cps[1].covers_mi == pytest.approx(25)


def test_span_durations_change_speed():
    coords = [(0.0, 0.0), (0.0, 1.0), (0.0, 2.0)]
    # first span (vertex 0-1) takes 3h, second takes 1h
    t = times_from_spans(coords, [0, 1], [3 * 3600, 3600], 4 * 3600)
    assert t == pytest.approx([0, 3 * 3600, 4 * 3600])


def test_slice_line_and_point_at():
    r = straight_route(100, 2)
    seg = geo.slice_line(r.coords, r.cum_mi, 10, 20)
    assert geo.haversine_mi(seg[0], seg[-1]) == pytest.approx(10, rel=0.01)
    lat, lng = r.point_at_mile(50)
    assert lng == pytest.approx(r.coords[-1][1] / 2, rel=1e-3)


def test_simplify_keeps_endpoints_and_drops_collinear():
    coords = [(0.0, i * 0.01) for i in range(100)]
    assert geo.simplify_indices(coords, 0.0005) == [0, 99]


def test_parse_here_route_joins_sections_and_uses_spans():
    sec1 = [(40.0, -100.0), (40.0, -99.5), (40.0, -99.0)]
    sec2 = [(40.0, -99.0), (40.0, -98.0)]
    route = {
        "sections": [
            {
                "polyline": flexpolyline.encode(sec1),
                "summary": {"length": 85_000, "duration": 3600},
                "spans": [{"offset": 0, "duration": 600}, {"offset": 1, "duration": 3000}],
            },
            {"polyline": flexpolyline.encode(sec2), "summary": {"length": 85_000, "duration": 3600}},
        ]
    }
    r = _parse_here_route(route)
    assert len(r.coords) == 4
    assert r.duration_s == 7200
    assert r.times_s[1] == pytest.approx(600, abs=1)
    assert r.times_s[2] == pytest.approx(3600, abs=1)
    assert r.times_s[-1] == pytest.approx(7200, abs=1)
    assert r.distance_mi == pytest.approx(170_000 / 1609.344)


def test_overlap_ratio_identifies_duplicates():
    a = straight_route(100)
    b = straight_route(100)
    far = Route(
        coords=[(1.0, c[1]) for c in a.coords], times_s=a.times_s, distance_mi=100, duration_s=7200, provider="t"
    )
    assert overlap_ratio(a, b) == 1.0
    assert overlap_ratio(a, far) == 0.0
