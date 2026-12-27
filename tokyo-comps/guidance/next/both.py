"""Sales and profit of the same company-years, as known on a day: what `pair` and `forest` are given.

Everything is cut from Panel.as_of(day) by the arena's loader (arena/cases.py); this file adds what a finished year's half-year report said about
the level of its margin, and brings sales and profit of one year together.
"""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass

import numpy as np

from arena import cases, config as arena_config
from arena.cases import Case, Finished, Known
from nowcast.panel import Panel

from . import config, pair

Key = tuple[str, dt.date]


@dataclass(frozen=True)
class Level:
    """Of a finished year, from its half-year report: profit so far, profit in last year's rest (both over last year's sales in the same months), last year's sales."""
    margin: float
    last_rest: float
    sales: float


@dataclass(frozen=True)
class Both:
    day: dt.date
    sales: Known
    profit: Known
    levels: dict[Key, Level]
    growth: dict[Key, tuple[float, float]]      # sales of the first half and of the rest, each over the year before, less one


def growth_of(row: Finished) -> tuple[float, float] | None:
    if row.y is None or row.before is None:
        return None
    return math.expm1(row.y), math.expm1(row.w - row.before + row.y)


def known(panel: Panel, day: dt.date) -> Both:
    cut = panel.as_of(day)
    sales, profit = (cases.known(cut, day, target) for target in config.TARGETS)
    levels: dict[Key, Level] = {}
    for code in cut.codes:
        for done in cut.view(code).training(arena_config.POINT):
            e = done.evidence
            if e.op_ytd is not None and e.op_rest_prev is not None:
                levels[(code, e.fy_end)] = Level(e.op_ytd / (e.fy_prev - e.rest_prev), e.op_rest_prev / e.rest_prev, e.fy_prev)
    growth = {(row.code, row.fy_end): found for row in sales.rows if (found := growth_of(row)) is not None}
    return Both(day, sales, profit, levels, growth)


def rows(both: Both, target: str) -> pair.Rows:
    """The arrays of one half of `pair`. A year whose sales cannot be compared with the year before enters the profit's half without the link."""
    kept = both.sales if target == "R" else both.profit
    linked, unit = kept.linked(), config.UNIT[target]
    none = np.zeros(len(linked))
    if target == "R":
        return pair.Rows(kept.data(target), none, none, none)
    growth = np.array([both.growth.get((row.code, row.fy_end), (0.0, 0.0)) for row in linked], dtype=float).reshape(-1, 2) / unit
    loss = np.array([both.levels[(row.code, row.fy_end)].margin < 0 for row in linked], dtype=float)
    return pair.Rows(kept.data(target), loss, growth[:, 0], growth[:, 1])


def open_case(case: Case, sales: Case | None) -> pair.Open:
    g1 = math.expm1(sales.y) if sales is not None and case.target == "O" else 0.0
    return pair.Open(case.code, case.sector, case.cohort, case.half, case.before, case.y, case.target == "O" and case.ytd < 0, g1)
