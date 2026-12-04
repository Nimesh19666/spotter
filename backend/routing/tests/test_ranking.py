from routing.services.ranking import rank, score_route
from routing.services.risk import Level

H = 3600


def s(rid, hours, **miles):
    segs = [(getattr(Level, k.upper()), v) for k, v in miles.items()]
    return score_route(rid, f"Route {rid}", hours * H, sum(miles.values()), segs)


def ids(r):
    return [x.route_id for x in r.order]


def test_fewest_severe_first_even_if_slower():
    r = rank([s("A", 10, low=500, severe=40), s("B", 13, low=540)])
    assert ids(r) == ["B", "A"]
    assert "fewer Severe miles" in r.reasons["B"][0]
    assert r.fastest_id == "A"


def test_high_miles_break_severe_tie():
    r = rank([s("A", 10, low=400, high=100), s("B", 11, low=480, high=20)])
    assert ids(r) == ["B", "A"]


def test_average_risk_then_time():
    r = rank([s("A", 10, low=100, moderate=400), s("B", 12, low=450, moderate=50)])
    assert ids(r) == ["B", "A"]
    r2 = rank([s("A", 10, low=500), s("B", 12, low=500)])
    assert ids(r2) == ["A", "B"]
    assert "faster" in r2.reasons["A"][0]


def test_small_differences_are_ties_so_time_decides():
    # 3 Severe miles difference is within tolerance; much faster route wins on later criteria.
    r = rank([s("A", 10, low=497, severe=3), s("B", 14, low=500)])
    # avg risk differs by 0.018 (< tolerance) -> time decides
    assert ids(r) == ["A", "B"]


def test_no_travel_ranks_last():
    r = rank([s("A", 8, low=480, no_travel=20), s("B", 15, low=300, severe=200)])
    assert ids(r) == ["B", "A"]
    assert not r.all_no_travel


def test_all_no_travel_flag_and_fewest_no_travel_first():
    r = rank([s("A", 8, low=400, no_travel=100), s("B", 9, low=470, no_travel=30)])
    assert ids(r) == ["B", "A"]
    assert r.all_no_travel


def test_unknown_miles_excluded_from_average():
    sc = score_route("A", "Route A", H, 100, [(Level.HIGH, 50), (None, 50)])
    assert sc.avg_risk == 2.0 and sc.unknown_mi == 50
