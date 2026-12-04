import pytest

from routing.services.risk import Level, assess, classify_load, classify_rain, classify_snow, classify_wind


@pytest.mark.parametrize(
    "mph,expected",
    [
        (0, Level.LOW), (24, Level.LOW), (24.4, Level.LOW),
        (24.5, Level.MODERATE), (25, Level.MODERATE), (34, Level.MODERATE),
        (35, Level.HIGH), (44, Level.HIGH),
        (45, Level.SEVERE), (54, Level.SEVERE), (54.4, Level.SEVERE),
        (54.5, Level.NO_TRAVEL), (55, Level.NO_TRAVEL), (80, Level.NO_TRAVEL),
    ],
)
def test_wind_bands(mph, expected):
    assert classify_wind(mph) == expected


@pytest.mark.parametrize(
    "inch,expected",
    [
        (0, Level.LOW), (0.09, Level.LOW), (0.094, Level.LOW),
        (0.10, Level.MODERATE), (0.24, Level.MODERATE),
        (0.25, Level.HIGH), (0.49, Level.HIGH),
        (0.50, Level.SEVERE), (1.00, Level.SEVERE),
        (1.01, Level.NO_TRAVEL), (2.0, Level.NO_TRAVEL),
    ],
)
def test_rain_bands(inch, expected):
    assert classify_rain(inch) == expected


@pytest.mark.parametrize(
    "inch,expected",
    [
        (0.49, Level.LOW), (0.5, Level.MODERATE), (0.99, Level.MODERATE),
        (1.0, Level.HIGH), (1.99, Level.HIGH), (2.0, Level.SEVERE),
        (3.0, Level.SEVERE), (3.01, Level.NO_TRAVEL),
    ],
)
def test_snow_bands(inch, expected):
    assert classify_snow(inch) == expected


@pytest.mark.parametrize(
    "mph,cargo,expected",
    [
        (55, 0, Level.NO_TRAVEL),
        (60, 1000, Level.NO_TRAVEL),
        (45, 30_000, None),          # rule is strictly > 30,000 lb
        (45, 30_001, Level.NO_TRAVEL),
        (54, 45_000, Level.NO_TRAVEL),
        (44, 40_000, None),          # strictly > 40,000 lb
        (35, 40_001, Level.SEVERE),
        (44, 80_000, Level.SEVERE),
        (34, 80_000, None),
        (None, 80_000, None),
    ],
)
def test_load_rules(mph, cargo, expected):
    assert classify_load(mph, cargo) == expected


def test_worst_factor_wins():
    a = assess(wind_mph=10, rain_in=0.6, snow_in=0.0, cargo_lb=10_000)
    assert a.level == Level.SEVERE
    assert a.reasons == ("Rain 0.60 in/hr: Severe",)


def test_load_rule_raises_level_and_explains():
    a = assess(wind_mph=47, rain_in=0, snow_in=0, cargo_lb=35_000)
    assert a.level == Level.NO_TRAVEL
    assert "35,000 lb cargo" in a.reasons[0]
    light = assess(wind_mph=47, rain_in=0, snow_in=0, cargo_lb=20_000)
    assert light.level == Level.SEVERE


def test_heavy_load_moderate_wind_is_severe():
    a = assess(wind_mph=38, rain_in=0, snow_in=0, cargo_lb=42_000)
    assert a.level == Level.SEVERE
    assert "over 40,000 lb" in a.reasons[0]


def test_missing_data():
    assert assess(None, None, None, 1000).level is None
    assert assess(None, 0.3, None, 1000).level == Level.HIGH


def test_low_has_no_reasons():
    a = assess(5, 0, 0, 1000)
    assert a.level == Level.LOW and a.reasons == ()
