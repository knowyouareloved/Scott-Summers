"""The total on any day of a season, as draws: what has been filed is known, what has not is drawn, all companies at once.

Two things happen to every company and share a part with the year and its industry (docs/TIDE.md, section 5): its NEWS, how far
the half-year report moved its forecast, and its SURPRISE, where the year ended within the half-year forecast. Both are normal scores

    z = sqrt(ry) Y + sqrt(rs) S[industry] + sqrt(1 - ry - rs) E

and the start-of-year score of a silent company is sqrt(v) news + sqrt(1 - v) surprise. `Shared` holds the posterior of (ry, rs) of one of
the two, from earlier years only; `given` draws Y and S once some scores of the year itself are in.
"""
from __future__ import annotations

import datetime as dt
import hashlib
from dataclasses import dataclass
from typing import Sequence

import numpy as np

from guidance import together

from . import config, margins
from .basket import Basket, Row, yen


def rng_of(*parts: object) -> np.random.Generator:
    return np.random.default_rng(int.from_bytes(hashlib.sha256("|".join(map(str, (config.SEED, *parts))).encode()).digest()[:8], "big"))


@dataclass(frozen=True)
class Shared:
    """Draws of the two shares and of the stretch: what the earlier years say about one of the two layers."""
    ry: np.ndarray
    rs: np.ndarray
    stretch: np.ndarray                         # the common sd of the scores; 1 if the ranges were right
    years: int
    mean: tuple[float, float, float]


def learn(years: Sequence[together.Year], draws: int, rng: np.random.Generator) -> Shared:
    factors = together.learn(years)
    ry, rs = factors.draw(rng, draws)
    count, square = 0, np.zeros(draws)
    for year in years:
        if len(year.z) >= 2:
            square += together._log_likelihood(year, ry, rs)[1]
            count += len(year.z)
    stretch = np.sqrt((square + config.PULL) / rng.chisquare(count + config.PULL, draws))
    return Shared(ry, rs, stretch, len([year for year in years if len(year.z) >= 2]), (*factors.mean(), float(np.median(stretch))))


def given(shared: Shared, z: np.ndarray, seen: np.ndarray, industry: np.ndarray, normal_y: np.ndarray, normal_s: np.ndarray,
          stretch: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """(Y, S) for every draw, from their exact conditional normal distribution given the scores z[seen]. Without any seen: the prior."""
    ry, rs = shared.ry, shared.rs
    own = 1 - ry - rs
    groups = normal_s.shape[1]
    size = np.bincount(industry[seen], minlength=groups).astype(float)
    total = np.bincount(industry[seen], weights=z[seen], minlength=groups)[None, :]
    if stretch is not None:
        total = total / stretch[:, None]
    inner = own[:, None] + rs[:, None] * size[None, :]
    precision = 1 + ry * np.sum(size / inner, axis=1)
    y = np.sqrt(ry) * np.sum(total / inner, axis=1) / precision + normal_y / np.sqrt(precision)
    s = np.sqrt(rs)[:, None] * (total - size[None, :] * (np.sqrt(ry) * y)[:, None]) / inner + np.sqrt(own[:, None] / inner) * normal_s
    return y, s


def news_of(row: Row) -> float | None:
    """How far the half-year report moved the middle, as a score within the start-of-year range."""
    return None if row.hier is None or not np.all(np.isfinite(row.start)) else margins.score(row.start, margins.middle(row.hier))


def surprise_of(target: str, row: Row) -> float | None:
    if row.hier is None or not np.isfinite(row.truth):
        return None
    return margins.score(row.hier, float(np.log(row.truth)) if target == "R" else row.truth / row.scale)


@dataclass(frozen=True)
class Learned:
    """Everything the opening day knows from earlier years."""
    news: Shared
    surprise: Shared
    resolved: float                             # v


def resolved(rows: Sequence[Row]) -> float:
    """v: one minus the median squared ratio of the half-year range to the start-of-year range."""
    ratio = [margins.width(r.hier) / margins.width(r.start) for r in rows if r.hier is not None and np.all(np.isfinite(r.start)) and margins.width(r.start) > 0]
    if len(ratio) < config.ROWS:
        return config.RESOLVED
    return float(np.clip(1 - np.median(np.square(ratio)), *config.RESOLVED_WITHIN))


def learn_all(earlier: Sequence[Basket], day: dt.date, industries: Sequence[str], draws: int, tag: str) -> Learned:
    """From earlier baskets of the same target, and of them only what had been filed by `day`."""
    news: list[together.Year] = []
    surprise: list[together.Year] = []
    seen = [[r for r in basket.rows if r.half_day is not None and r.half_day <= day] for basket in earlier]
    v = resolved([r for rows in seen for r in rows])
    for basket, rows in zip(earlier, seen):
        halves = [(n, r.sector) for r in rows if (n := news_of(r)) is not None]
        ends = [(e, r.sector) for r in rows if r.truth_day is not None and r.truth_day <= day and (e := surprise_of(basket.target, r)) is not None]
        for pairs, into, unit in ((halves, news, np.sqrt(v)), (ends, surprise, 1.0)):
            if len(pairs) >= 2:
                into.append(together.Year(np.array([p[0] for p in pairs]) / unit, np.array([industries.index(p[1]) for p in pairs])))
    return Learned(learn(news, draws, rng_of(tag, "news")), learn(surprise, draws, rng_of(tag, "surprise")), v)


class Season:
    """One basket with its random numbers, the same on every day: a change from one day to the next is a report, not noise."""

    def __init__(self, basket: Basket, learned: Learned, industries: Sequence[str], draws: int = config.DRAWS) -> None:
        rows = basket.rows
        self.basket, self.learned, self.draws = basket, learned, draws
        self.industry = np.array([industries.index(r.sector) for r in rows])
        self.half = np.array([np.inf if r.half_day is None else r.half_day.toordinal() for r in rows])
        self.done = np.array([np.inf if r.truth_day is None else r.truth_day.toordinal() for r in rows])
        self.news = np.array([np.nan if (n := news_of(r)) is None else n / np.sqrt(learned.resolved) for r in rows])
        self.surprise = np.array([np.nan if (e := surprise_of(basket.target, r)) is None else e for r in rows])
        rng = rng_of(basket.target, basket.year, "draws")
        shape = (draws, len(rows))
        self.own = {"news": rng.normal(size=shape), "surprise": rng.normal(size=shape)}
        self.year = {name: rng.normal(size=draws) for name in self.own}
        self.group = {name: rng.normal(size=(draws, len(industries))) for name in self.own}

    def _layer(self, name: str, way: str, seen: np.ndarray, z: np.ndarray, who: np.ndarray) -> np.ndarray:
        """Scores of the companies `who`, one row a draw."""
        own = self.own[name][:, who]
        if way == "apart":
            return own
        shared = getattr(self.learned, name)
        stretch = shared.stretch if way == "stretched" else None
        heard = seen if way in ("hearing", "stretched") else np.zeros(len(seen), dtype=bool)
        y, s = given(shared, z, heard, self.industry, self.year[name], self.group[name], stretch)
        out = np.sqrt(shared.ry)[:, None] * y[:, None] + np.sqrt(shared.rs)[:, None] * s[:, self.industry[who]] + np.sqrt(1 - shared.ry - shared.rs)[:, None] * own
        return out if stretch is None else out * stretch[:, None]

    def state(self, day: dt.date) -> tuple[np.ndarray, np.ndarray]:
        """(half-year report in, annual report in) at the end of the day."""
        return self.half <= day.toordinal(), self.done <= day.toordinal()

    def scores(self, day: dt.date, way: str) -> tuple[np.ndarray, np.ndarray]:
        """(companies still open, their scores): of the surprise with a half-year report, of the start-of-year range without."""
        half, done = self.state(day)
        open_ = np.flatnonzero(~done)
        surprise = self._layer("surprise", way, done & np.isfinite(self.surprise), self.surprise, open_)
        silent = ~half[open_]
        if silent.any():
            v = self.learned.resolved
            news = self._layer("news", way, half & np.isfinite(self.news), self.news, open_[silent])
            surprise[:, silent] = np.sqrt(v) * news + np.sqrt(1 - v) * surprise[:, silent]
        return open_, surprise

    def total(self, day: dt.date, way: str, only: np.ndarray | None = None) -> np.ndarray:
        """Draws of the total in yen. `only`: a part of the companies (an industry, or the basket without some)."""
        rows, target = self.basket.rows, self.basket.target
        half, done = self.state(day)
        inside = np.ones(len(rows), dtype=bool) if only is None else only
        out = np.full(self.draws, sum(rows[k].truth for k in np.flatnonzero(done & inside)), dtype=float)
        open_, z = self.scores(day, way)
        for at, k in enumerate(open_):
            if inside[k]:
                row = rows[k]
                x = margins.values(row.hier, z[:, at], row.floor) if half[k] and row.hier is not None else margins.values(row.start, z[:, at])
                out += yen(target, x, row.scale)
        return out


def rules(basket: Basket, day: dt.date, keep: np.ndarray | None = None) -> dict[str, float]:
    """The three simple rules of section 6 on a day: totals in yen."""
    rows = [r for k, r in enumerate(basket.rows) if keep is None or keep[k]]
    half = [r.half_day is not None and r.half_day <= day for r in rows]
    done = [r.truth_day is not None and r.truth_day <= day for r in rows]
    known = [r.truth if d else r.plain if h else r.last for r, h, d in zip(rows, half, done)]
    usual = [r.truth if d else r.share if h else r.last for r, h, d in zip(rows, half, done)]
    halves, years = [r for r, h in zip(rows, half) if h], [r for r, h, d in zip(rows, half, done) if h and d]
    if basket.target == "R":
        first = sum(r.plain for r in halves) / sum(r.last for r in halves) if halves else 1.0
        then = sum(r.truth for r in years) / sum(r.plain for r in years) if years else 1.0
        carried = [r.truth if d else r.plain * then if h else r.last * first * then for r, h, d in zip(rows, half, done)]
    else:
        first = sum(r.plain - r.last for r in halves) / sum(r.scale for r in halves) if halves else 0.0
        then = sum(r.truth - r.plain for r in years) / sum(r.scale for r in years) if years else 0.0
        carried = [r.truth if d else r.plain + then * r.scale if h else r.last + (first + then) * r.scale for r, h, d in zip(rows, half, done)]
    return {"sums": float(sum(known)), "shares": float(sum(usual)), "carried": float(sum(carried))}
