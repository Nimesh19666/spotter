"""Weather risk grid along the trip corridor, hour by hour.

The corridor is every grid cell touched by any route plus one ring of neighbours.
Cell size grows for long trips so the grid stays under MAX_CELLS (keeps the weather
request count and the payload small). Each cell gets a risk level for every hour
from departure, so the frontend slider never calls the server.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

from . import geo
from .risk import assess, round_precip, round_wind
from .route_model import Route
from .weather import HourlySeries, snap

CELL_SIZES = (0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75, 1.0)
MAX_CELLS = 90  # each cell is one weather location; kept small to stay well inside shared free-tier limits


def corridor_cells(routes: list[Route]) -> tuple[float, list[tuple[int, int]]]:
    for size in CELL_SIZES:
        cells: set[tuple[int, int]] = set()
        step_mi = size * 69.0 / 3  # several samples per cell
        for r in routes:
            n = max(2, int(r.distance_mi / step_mi) + 1)
            for i in range(n + 1):
                lat, lng = r.point_at_mile(r.distance_mi * i / n)
                ci, cj = math.floor(lat / size), math.floor(lng / size)
                for di in (-1, 0, 1):
                    for dj in (-1, 0, 1):
                        cells.add((ci + di, cj + dj))
        if len(cells) <= MAX_CELLS or size == CELL_SIZES[-1]:
            return size, sorted(cells)
    raise AssertionError("unreachable")


def cell_center(size: float, cell: tuple[int, int]) -> geo.LatLng:
    return ((cell[0] + 0.5) * size, (cell[1] + 0.5) * size)


def build_heatmap(
    size: float,
    cells: list[tuple[int, int]],
    forecasts: dict[geo.LatLng, HourlySeries],
    start: datetime,
    hours: int,
    cargo_lb: float,
    snap_deg: float,
) -> dict:
    out_cells, levels, wind, rain, snow = [], [], [], [], []
    for cell in cells:
        center = cell_center(size, cell)
        series = forecasts.get(snap(center, snap_deg))
        lv_row, w_row, r_row, s_row = [], [], [], []
        for h in range(hours + 1):
            if series is None:
                lv_row.append(-1)
                w_row.append(None)
                r_row.append(None)
                s_row.append(None)
                continue
            smp = series.sample(start + timedelta(hours=h))
            a = assess(smp.wind_mph, smp.rain_in, smp.snow_in, cargo_lb)
            lv_row.append(-1 if a.level is None else int(a.level))
            w_row.append(round_wind(smp.wind_mph))
            r_row.append(round_precip(smp.rain_in))
            s_row.append(round_precip(smp.snow_in))
        out_cells.append([round(cell[1] * size, 4), round(cell[0] * size, 4)])  # SW corner [lng, lat]
        levels.append(lv_row)
        wind.append(w_row)
        rain.append(r_row)
        snow.append(s_row)
    return {
        "start": start,
        "hours": hours,
        "cell_deg": size,
        "cells": out_cells,
        "levels": levels,
        "wind_mph": wind,
        "rain_in": rain,
        "snow_in": snow,
    }
