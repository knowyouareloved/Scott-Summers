"""`boost`: one learner for all companies, without a formula (docs/SCALE.md, section 3).

As in arena/trees.py the trees see the error a simple line leaves, over the company's own usual error, and learn how its 19 quantiles move. New here: one table
for sales and profit, so that profit sees what happened to sales; the margin; and the news, the middle change among the companies that have
reported by the day, in the industry and in all. Rounds, rate and leaves are fixed. Levels are fitted one by one and sorted.

A hidden company brings its own past years for its own shape and usual error. The line, the common error and the trees come from the teachers, and so does the news.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, replace
from typing import Mapping, Sequence

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

from arena import config as arena_config
from arena.cases import Case, Known
from guidance.leftout import only
from guidance.next.both import Both, Key
from guidance.next.forest import Line

LEVELS = np.array(arena_config.QUANTILES)
SETTINGS = {"learning_rate": 0.05, "max_iter": 100, "max_leaf_nodes": 8, "min_samples_leaf": 20}
FEATURES = ("sales: change so far", "sales: own usual shape less last year's", "sales: last year's shape", "sales: own usual miss",
            "profit: change so far", "profit: own usual shape less last year's", "profit: last year's shape", "profit: own usual miss",
            "margin of the first half", "margin of last year's rest", "log of last year's sales", "own past years", "half-year report", "month of the year end",
            "sales: change in the industry so far", "sales: change of all so far", "profit: change in the industry so far", "profit: change of all so far")
FEWEST = 3                                      # companies of an industry whose middle is called news


class News:
    """The median change of the companies whose half-year report for a fiscal year had been filed by a day."""

    def __init__(self, cases: Sequence[Case], teachers: set[str]) -> None:
        self.day_of: dict[Key, dt.date] = {(c.code, c.fy_end): c.day for c in cases}
        self.size_of: dict[Key, float] = {(c.code, c.fy_end): c.scale for c in cases}
        found: dict[tuple[str, int, str | None], list[tuple[dt.date, float]]] = {}
        for c in cases:
            if c.code in teachers:
                for sector in (c.sector, None):
                    found.setdefault((c.target, c.cohort, sector), []).append((c.day, c.y))
        self.reported = {}
        for key, rows in found.items():
            rows.sort()
            self.reported[key] = (np.array([day for day, _ in rows], dtype="datetime64[D]"), np.array([y for _, y in rows]))

    def median(self, target: str, cohort: int, sector: str | None, day: dt.date | None) -> float:
        days, values = self.reported.get((target, cohort, sector), (np.empty(0, dtype="datetime64[D]"), np.empty(0)))
        seen = 0 if day is None else int(np.searchsorted(days, np.datetime64(day), side="right"))
        return float(np.median(values[:seen])) if seen >= FEWEST else np.nan


@dataclass(frozen=True)
class Boost:
    lines: Mapping[str, Line]
    news: News
    models: Mapping[str, Sequence[HistGradientBoostingRegressor]]

    def features(self, code: str, sector: str, fy_end: dt.date, cohort: int, half: bool, day: dt.date | None, parts: Mapping[str, tuple[float, float] | None],
                 margin: float, last_rest: float, sales: float) -> list[float]:
        """`parts`: figure -> (last year's shape, change so far), None where it is missing. What is missing is missing to the trees too."""
        out: list[float] = []
        years = 0
        for target in arena_config.TARGETS:
            part = parts[target]
            found, count = ([np.nan] * 4, 0) if part is None else self.lines[target].features(code, fy_end, *part)
            out += found
            years = max(years, count)
        out += [margin, last_rest, float(np.log(sales)) if sales > 0 else np.nan, years, float(half), fy_end.month]
        return out + [self.news.median(target, cohort, who, day) for target in arena_config.TARGETS for who in (sector, None)]

    def quantiles(self, target: str, asked: Sequence[Case], partner: Mapping[tuple[str, str, dt.date], Case]) -> np.ndarray:
        """(asked, 19) quantiles of w of open years. `partner`: every open case by (figure, company, year end)."""
        if not asked:
            return np.empty((0, len(LEVELS)))
        x, centre, usual = [], [], []
        for case in asked:
            both = {t: partner.get((t, case.code, case.fy_end)) for t in arena_config.TARGETS}
            profit = both["O"]
            margin, last = (np.nan, np.nan) if profit is None else (profit.first_margin, profit.before + profit.first_margin - profit.y)
            x.append(self.features(case.code, case.sector, case.fy_end, case.cohort, case.half, case.day, {t: None if c is None else (c.before, c.y) for t, c in both.items()},
                                   margin, last, case.scale))
            line = self.lines[target]
            centre.append(line.centre(case.sector, case.before, case.y))
            usual.append(line.usual(case.code, case.fy_end))
        table = np.array(x, dtype=np.float32)
        with threadpool_limits(1):
            ratio = np.sort(np.stack([model.predict(table) for model in self.models[target]], axis=1), axis=1)
        return np.array(centre)[:, None] + np.array(usual)[:, None] * ratio


def _line(known: Known, teachers: set[str]) -> Line:
    """The line of the teachers, with the past years of everybody hung on it."""
    line = Line.fit(only(known, teachers))
    for row in known.linked():
        if row.code not in teachers:
            miss = row.w - line.centre(row.sector, row.before or 0.0, row.y or 0.0)
            line.errors[(row.code, row.fy_end)] = miss
            line.by_code.setdefault(row.code, []).append((row.fy_end, miss))
    return replace(line, known=known)


def fit(both: Both, cases: Sequence[Case], teachers: set[str], targets: Sequence[str] = arena_config.TARGETS) -> Boost:
    known = {"R": both.sales, "O": both.profit}
    lines = {t: _line(known[t], teachers) for t in arena_config.TARGETS}
    bare = Boost(lines, News(cases, teachers), {})
    linked = {t: {(row.code, row.fy_end): row for row in known[t].linked()} for t in arena_config.TARGETS}
    models = {}
    for target in targets:
        x, ratio = [], []
        for key, row in linked[target].items():
            if row.code not in teachers:
                continue
            level = both.levels.get(key)
            parts = {t: (float(linked[t][key].before or 0.0), float(linked[t][key].y or 0.0)) if key in linked[t] else None for t in arena_config.TARGETS}
            x.append(bare.features(row.code, row.sector, row.fy_end, row.cohort, row.half, bare.news.day_of.get(key), parts, np.nan if level is None else level.margin,
                                   np.nan if level is None else level.last_rest, level.sales if level is not None else bare.news.size_of.get(key, np.nan)))
            ratio.append(lines[target].errors[key] / lines[target].usual(*key))
        table, aim = np.array(x, dtype=np.float32), np.array(ratio)
        table[:, np.isnan(table).all(axis=0)] = 0                                                   # a column nobody has: the trees cannot split on it
        with threadpool_limits(1):
            models[target] = [HistGradientBoostingRegressor(loss="quantile", quantile=q, early_stopping=False, random_state=0, **SETTINGS).fit(table, aim) for q in LEVELS]
    return Boost(lines, bare.news, models)
