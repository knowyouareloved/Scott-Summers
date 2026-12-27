"""`forest`: a joint distribution of sales and profit without a formula (docs/NEXT.md, section 3).

A line carries a part of the first half's change on (study 2's, by industry). What it misses, over the company's own usual miss, is the ratio. A random
forest groups past company-years by what was known on the day, so that ratios of one group have the same level and the same size; a new company-year gets the
past ratios with the weights the trees give them. Nothing is tuned.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from typing import Mapping, Sequence

import numpy as np
from scipy import special, stats
from sklearn.ensemble import RandomForestRegressor
from threadpoolctl import threadpool_limits

from arena.cases import Case, Finished, Known
from arena.trees import Season
from nowcast import models

from . import config
from .both import Both, Key

LEVELS = np.array(config.QUANTILES)
FEATURES = ("sales: change so far", "sales: own usual shape less last year's", "sales: last year's shape", "sales: own usual miss",
            "profit: change so far", "profit: own usual shape less last year's", "profit: last year's shape", "profit: own usual miss",
            "margin of the first half", "margin of last year's rest", "log of last year's sales", "own past years", "half-year report", "month of the year end",
            "sales: median change of those that have reported", "profit: median change of those that have reported")


@dataclass
class Line:
    """The line of one target, and how far a company usually is from it."""
    known: Known
    carry: models.CarryFit
    common: float = 1.0
    errors: dict[Key, float] = field(default_factory=dict)
    by_code: dict[str, list[tuple[dt.date, float]]] = field(default_factory=dict)

    @staticmethod
    def fit(known: Known) -> "Line":
        linked = known.linked()
        carry = models.fit_carry(np.array([row.y for row in linked], dtype=float),
                                 np.array([row.w - (row.before or 0.0) + (row.y or 0.0) for row in linked], dtype=float), [row.sector for row in linked])
        assert carry is not None
        line = Line(known, carry)
        for row in linked:
            miss = row.w - line.centre(row.sector, row.before or 0.0, row.y or 0.0)
            line.errors[(row.code, row.fy_end)] = miss
            line.by_code.setdefault(row.code, []).append((row.fy_end, miss))
        line.common = 1.4826 * float(np.median(np.abs(list(line.errors.values()))))
        return line

    def centre(self, sector: str, before: float, y: float) -> float:
        return before - (1 - self.carry.carry_of(sector)) * y

    def usual(self, code: str, year_end: dt.date) -> float:
        """A company's usual miss, from its years before this one, pulled to the common one."""
        past = np.clip([miss for end, miss in self.by_code.get(code, []) if end < year_end], -5 * self.common, 5 * self.common)
        return float(np.sqrt((np.sum(past ** 2) + config.SPREAD_YEARS * self.common ** 2) / (len(past) + config.SPREAD_YEARS)))

    def features(self, code: str, year_end: dt.date, before: float, y: float) -> tuple[list[float], int]:
        past = [row.w for row in self.known.by_code().get(code, []) if row.fy_end < year_end]
        return [y, (float(np.mean(past)) if past else before) - before, before, self.usual(code, year_end)], len(past)


Seasons = Mapping[str, Season]


def _x(lines: Mapping[str, Line], seasons: Seasons, code: str, year_end: dt.date, cohort: int, half: bool, day: dt.date | None,
       parts: Mapping[str, tuple[float, float] | None], margin: float, last_rest: float, sales: float) -> np.ndarray:
    """`parts`: target -> (last year's shape, change so far), None where the figure is missing. A missing number is missing to the trees too."""
    out: list[float] = []
    years = 0
    for target in config.TARGETS:
        part = parts[target]
        found, count = ([np.nan] * 4, 0) if part is None else lines[target].features(code, year_end, *part)
        out += found
        years = max(years, count)
    out += [margin, last_rest, float(np.log(sales)) if sales > 0 else np.nan, years, float(half), year_end.month]
    return np.array(out + [np.nan if day is None else seasons[target].median(cohort, day) for target in config.TARGETS])


@dataclass(frozen=True)
class Half:
    """The forest of one target, with the ratios of its training rows (and, for profit, those of sales in the same company-years)."""
    model: RandomForestRegressor
    leaves: np.ndarray
    ratio: np.ndarray
    other: np.ndarray

    def weights(self, x: np.ndarray) -> np.ndarray:
        with threadpool_limits(1):
            leaves = self.model.apply(x[None, :].astype(np.float32))[0]
        same = self.leaves == leaves
        return np.mean(same / np.sum(same, axis=0), axis=1)


def weighted_quantiles(values: np.ndarray, weights: np.ndarray, levels: np.ndarray) -> np.ndarray:
    order = np.argsort(values, kind="stable")
    w = weights[order] / np.sum(weights)
    return np.interp(levels, np.cumsum(w) - w / 2, values[order])


@dataclass(frozen=True)
class Forest:
    lines: Mapping[str, Line]
    seasons: Seasons
    halves: Mapping[str, Half]

    def features(self, case: Case, sales: Case | None, profit: Case | None) -> np.ndarray:
        parts = {"R": None if sales is None else (sales.before, sales.y), "O": None if profit is None else (profit.before, profit.y)}
        margin = np.nan if profit is None else profit.first_margin
        last = np.nan if profit is None else profit.before + profit.first_margin - profit.y        # before = last rest - last year's first half
        return _x(self.lines, self.seasons, case.code, case.fy_end, case.cohort, case.half, case.day, parts, margin, last, case.scale)

    def quantiles(self, case: Case, x: np.ndarray) -> np.ndarray:
        half, line = self.halves[case.target], self.lines[case.target]
        ratio = weighted_quantiles(half.ratio, half.weights(x), LEVELS)
        return line.centre(case.sector, case.before, case.y) + line.usual(case.code, case.fy_end) * ratio

    def levels(self, x: np.ndarray, count: int, rng: np.random.Generator) -> np.ndarray:
        """(count, 2) levels of sales and profit drawn together: past company-years, picked with the weights of the profit's forest."""
        half = self.halves["O"]
        weights = np.where(np.isfinite(half.other), half.weights(x), 0.0)
        k = rng.choice(len(weights), size=count, p=weights / np.sum(weights))
        return np.stack([(np.lexsort((rng.random(count), values[k])).argsort() + 0.5) / count for values in (half.other, half.ratio)], axis=1)


def fit(both: Both, seasons: Seasons, targets: Sequence[str] = config.TARGETS, trees: int = config.TREES) -> Forest:
    known = {"R": both.sales, "O": both.profit}
    lines = {target: Line.fit(known[target]) for target in config.TARGETS}
    linked: dict[str, dict[Key, Finished]] = {t: {(row.code, row.fy_end): row for row in known[t].linked()} for t in config.TARGETS}
    ratios = {t: {key: miss / lines[t].usual(*key) for key, miss in lines[t].errors.items()} for t in config.TARGETS}
    halves = {}
    for number, target in enumerate(targets):
        x = []
        for key, row in linked[target].items():
            level, case = both.levels.get(key), seasons[target].of.get(key)
            parts = {t: (float(linked[t][key].before or 0.0), float(linked[t][key].y or 0.0)) if key in linked[t] else None for t in config.TARGETS}
            x.append(_x(lines, seasons, row.code, row.fy_end, row.cohort, row.half, None if case is None else case.day, parts,
                        np.nan if level is None else level.margin, np.nan if level is None else level.last_rest,
                        level.sales if level is not None else (case.scale if case is not None else np.nan)))
        ratio = np.array([ratios[target][key] for key in linked[target]])
        z = special.ndtri((stats.rankdata(ratio) - 0.5) / len(ratio))
        size = np.abs(z)
        aim = np.stack([z, (size - size.mean()) / size.std()], axis=1)                              # level and size count alike when a tree splits
        model = RandomForestRegressor(n_estimators=trees, min_samples_leaf=config.LEAF, max_features=config.FEATURES, random_state=config.SEED % 2 ** 31 + number,
                                      n_jobs=1)
        table = np.stack(x).astype(np.float32)
        with threadpool_limits(1):
            model.fit(table, aim)
            leaves = model.apply(table)
        halves[target] = Half(model, leaves, ratio, np.array([ratios["R"].get(key, np.nan) for key in linked[target]]))
    return Forest(lines, seasons, halves)
