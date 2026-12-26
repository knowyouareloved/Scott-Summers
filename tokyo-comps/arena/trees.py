"""Gradient-boosted quantiles: does anything known on the day bend the simple picture?

What is learned is small on purpose. The centre is study 2's carry line, refitted on the same rows; the
trees see its error divided by the company's own usual error, and learn how the 19 quantiles of that
ratio move with nine numbers known on the day. With no boosting rounds at all (one of the choices) the
entrant is "the carry line with a range as wide as the company has been hard to forecast".

Every feature of a past row is computed as it stood when that row was itself a forecast (own history: the
years before it; season so far: the reports filed by its day). Rounds and depth are chosen inside the
training rows, by forecasting the newest finished years from the years before them. The levels are
fitted one by one and can cross, so they are sorted (Chernozhukov, Fernandez-Val and Galichon 2010: sorting
never makes the pinball loss worse).
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

from nowcast import models

from . import config
from .cases import Case, Finished, Known

FEATURES = ("change so far", "own usual shape minus last year's", "last year's shape", "own past years", "own past spread",
            "log of last year's revenue", "half-year report", "median change of the companies already in this year", "month of the year end")
LEVELS = np.array(config.QUANTILES)


class Season:
    """The median change of the companies whose report for a fiscal year was filed by a day."""

    def __init__(self, cases: Sequence[Case], target: str) -> None:
        self.by_cohort: dict[int, tuple[np.ndarray, np.ndarray]] = {}
        self.of: dict[tuple[str, dt.date], Case] = {}
        for cohort in sorted({c.cohort for c in cases if c.target == target}):
            rows = sorted((c for c in cases if c.target == target and c.cohort == cohort), key=lambda c: (c.day, c.code))
            self.by_cohort[cohort] = (np.array([c.day for c in rows], dtype="datetime64[D]"), np.array([c.y for c in rows]))
        for c in cases:
            if c.target == target:
                self.of[(c.code, c.fy_end)] = c

    def median(self, cohort: int, day: dt.date) -> float:
        days, values = self.by_cohort.get(cohort, (np.empty(0, dtype="datetime64[D]"), np.empty(0)))
        seen = int(np.searchsorted(days, np.datetime64(day), side="right"))
        return float(np.median(values[:seen])) if seen else float("nan")


@dataclass(frozen=True)
class Trees:
    known: Known
    season: Season
    line: models.CarryFit
    common: float                               # the usual size of the carry line's error over all companies
    fitted: tuple[HistGradientBoostingRegressor, ...]
    flat: np.ndarray                            # 19 quantiles of the ratio, used where no rounds won
    rounds: int
    depth: int

    def _spread(self, code: str, before_year: dt.date) -> tuple[float, int]:
        past = np.array([_error(self.line, row) for row in self.known.by_code().get(code, []) if row.y is not None and row.fy_end < before_year])
        past = np.clip(past, -5 * self.common, 5 * self.common)
        k = config.SPREAD_YEARS
        return float(np.sqrt((np.sum(past ** 2) + k * self.common ** 2) / (len(past) + k))), len(past)

    def quantiles(self, cases: Sequence[Case]) -> np.ndarray:
        """(cases, 19) quantiles of w for open years."""
        spread = np.array([self._spread(case.code, case.fy_end)[0] for case in cases])
        ratio = np.tile(self.flat, (len(cases), 1))
        if self.fitted and len(cases):
            x = np.stack([_features(self, c.code, c.fy_end, c.cohort, c.half, c.before, c.y, wide, c.scale, c.day) for c, wide in zip(cases, spread)])
            with threadpool_limits(1):          # small data: more threads only wait for each other
                ratio = np.sort(np.stack([model.predict(x) for model in self.fitted], axis=1), axis=1)
        centre = np.array([c.before - (1 - self.line.carry_of(c.sector)) * c.y for c in cases])
        return centre[:, None] + spread[:, None] * ratio


def _error(line: models.CarryFit, row: Finished) -> float:
    assert row.before is not None and row.y is not None
    return row.w - (row.before - (1 - line.carry_of(row.sector)) * row.y)


def _features(t: Trees, code: str, fy_end: dt.date, cohort: int, half: bool, before: float, y: float, spread: float, scale: float,
              day: dt.date | None) -> np.ndarray:
    past = [row.w for row in t.known.by_code().get(code, []) if row.fy_end < fy_end]
    return np.array([y, (float(np.mean(past)) if past else before) - before, before, len(past), spread, np.log(scale) if scale > 0 else np.nan,
                     float(half), np.nan if day is None else t.season.median(cohort, day), fy_end.month])


def _boost(level: float, rounds: int, depth: int) -> HistGradientBoostingRegressor:
    return HistGradientBoostingRegressor(loss="quantile", quantile=level, learning_rate=config.TREES_RATE, max_iter=rounds, max_depth=depth,
                                         min_samples_leaf=config.TREES_LEAF, early_stopping=False, random_state=0)


def _pinball(quantile: np.ndarray, truth: np.ndarray, level: float) -> float:
    gap = truth - quantile
    return float(np.mean(np.where(gap >= 0, level * gap, (level - 1) * gap)))


def tune(x: np.ndarray, ratio: np.ndarray, cohorts: np.ndarray) -> tuple[int, int]:
    """(rounds, depth) with the lowest pinball loss on the newest finished years, each forecast from earlier ones. Fewer rounds
    win where they come within TREES_MARGIN of the best: a gain that small is what noise gives the best of seven choices."""
    years = [c for c in np.unique(cohorts) if np.sum(cohorts == c) >= 20 and np.sum(cohorts < c) >= 2 * config.TREES_LEAF][-config.TREES_TUNE_YEARS:]
    if not years:
        return 0, config.TREES_DEPTHS[0]
    loss = {(rounds, depth): 0.0 for depth in config.TREES_DEPTHS for rounds in config.TREES_ROUNDS}
    for year in years:
        old, new = cohorts < year, cohorts == year
        for level in config.TREES_TUNE_LEVELS:
            flat = _pinball(np.full(int(new.sum()), np.quantile(ratio[old], level)), ratio[new], level)
            for depth in config.TREES_DEPTHS:
                loss[(0, depth)] += flat / len(years)
                staged = _boost(level, max(config.TREES_ROUNDS), depth).fit(x[old], ratio[old]).staged_predict(x[new])
                for done, predicted in enumerate(staged, start=1):
                    if done in config.TREES_ROUNDS:
                        loss[(done, depth)] += _pinball(predicted, ratio[new], level) / len(years)
    enough = min(loss.values()) * (1 + config.TREES_MARGIN)
    return min(key for key, value in loss.items() if value <= enough)


def fit(known: Known, season: Season) -> Trees:
    linked = known.linked()
    line = models.fit_carry(np.array([row.y for row in linked], dtype=float),
                            np.array([row.w - row.before + row.y for row in linked], dtype=float),             # type: ignore[operator]
                            [row.sector for row in linked])
    assert line is not None
    errors = np.array([_error(line, row) for row in linked])
    common = 1.4826 * float(np.median(np.abs(errors)))
    bare = Trees(known, season, line, common, (), np.zeros(len(LEVELS)), 0, 1)
    spreads = np.array([bare._spread(row.code, row.fy_end)[0] for row in linked])
    ratio = errors / spreads
    x = np.stack([_features(bare, row.code, row.fy_end, row.cohort, row.half, float(row.before or 0.0), float(row.y or 0.0), spread,
                            *_filed(season, row)) for row, spread in zip(linked, spreads)])
    with threadpool_limits(1):
        rounds, depth = tune(x, ratio, np.array([row.cohort for row in linked]))
        fitted = tuple(_boost(level, rounds, depth).fit(x, ratio) for level in config.QUANTILES) if rounds else ()
    return Trees(known, season, line, common, fitted, np.quantile(ratio, LEVELS), rounds, depth)


def _filed(season: Season, row: Finished) -> tuple[float, dt.date | None]:
    case = season.of.get((row.code, row.fy_end))
    return (np.nan, None) if case is None else (case.scale, case.day)
