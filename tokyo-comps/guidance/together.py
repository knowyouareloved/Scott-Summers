"""Companies miss together: from one forecast per company to one forecast of all of them at once.

Every company keeps its own published distribution F_i (the margin). What is added is how they move together: with z_i the
normal score of company i,

    z_i = sqrt(ry) Y + sqrt(rs) S[industry of i] + sqrt(1 - ry - rs) E_i,         Y, S, E standard normal,     x_i = F_i^-1(Phi(z_i))

a Gaussian copula with one factor for the fiscal year and one per industry and year. ry and rs are learned from finished
years only, by their exact likelihood on a grid, and the whole posterior is used: with one to eight finished years they
are badly known, and that is part of the width of every total. Without a finished year the prior speaks alone.

Because the draws are of companies, any total is their sum in the same draw: company, industry and all of them add up
by construction, and no step that reconciles them afterwards is needed.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from scipy import special

FINE = np.arange(1, 200) / 200                  # the levels a margin is carried on: 0.005 ... 0.995 (arena.config.FINE)
STEP = 0.02
SIDE = 31                                       # ry and rs from 0 to 0.6 in steps of 0.02
PRIOR = 6.0                                     # density (1 - r)^PRIOR for each: mean 0.125, a tenth above 0.28


def scores(margins: np.ndarray, truth: np.ndarray) -> np.ndarray:
    """(n, 199) quantiles and (n,) outcomes -> normal scores; outside the outer quantiles the level is held there."""
    out = np.empty(len(truth))
    for k, (quantiles, value) in enumerate(zip(margins, truth)):
        low, high = np.searchsorted(quantiles, value, "left"), np.searchsorted(quantiles, value, "right")
        if low < high:                          # on a flat step (the floor of a year's sales): its middle
            level = float(np.mean(FINE[low:high]))
        else:
            level = float(np.interp(value, quantiles, FINE))
        out[k] = special.ndtri(level)
    return out


@dataclass(frozen=True)
class Year:
    """The normal scores of one finished year, with the industry of each company."""
    z: np.ndarray
    industry: np.ndarray                        # integers from 0


def _log_likelihood(year: Year, ry: np.ndarray, rs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(log det, z' R^-1 z) of the correlation matrix R at every (ry, rs), in closed form: R is diagonal plus two layers of blocks."""
    size = np.bincount(year.industry).astype(float)
    total = np.bincount(year.industry, weights=year.z)
    size, total = size[size > 0], total[size > 0]
    own = 1 - ry - rs
    inner = own[..., None] + size * rs[..., None]
    log_det = (len(year.z) - len(size)) * np.log(own) + np.sum(np.log(inner), axis=-1)
    square = (float(np.sum(year.z ** 2)) - np.sum(rs[..., None] * total ** 2 / inner, axis=-1)) / own
    ones, cross = np.sum(size / inner, axis=-1), np.sum(total / inner, axis=-1)
    log_det += np.log1p(ry * ones)
    square -= ry * cross ** 2 / (1 + ry * ones)
    return log_det, square


@dataclass(frozen=True)
class Factors:
    """The posterior of (ry, rs) on its grid."""
    ry: np.ndarray
    rs: np.ndarray
    weight: np.ndarray
    years: int

    def mean(self) -> tuple[float, float]:
        return float(np.sum(self.weight * self.ry)), float(np.sum(self.weight * self.rs))

    def draw(self, rng: np.random.Generator, count: int) -> tuple[np.ndarray, np.ndarray]:
        k = rng.choice(len(self.weight), size=count, p=self.weight)
        return self.ry[k], self.rs[k]


def learn(years: Sequence[Year]) -> Factors:
    """A common variance of the scores is integrated out: ranges that were too narrow or too wide are not taken for dependence."""
    axis = STEP * np.arange(SIDE)
    ry, rs = (part.ravel() for part in np.meshgrid(axis, axis, indexing="ij"))
    inside = ry + rs < 0.95
    ry, rs = ry[inside], rs[inside]
    log = PRIOR * (np.log1p(-ry) + np.log1p(-rs))
    count, square = 0, np.zeros(len(ry))
    for year in years:
        if len(year.z) < 2:
            continue
        log_det, one = _log_likelihood(year, ry, rs)
        log -= 0.5 * log_det
        square += one
        count += len(year.z)
    if count:
        log -= 0.5 * (count + 20) * np.log(square + 20)         # the common variance: a weak pull to 1, worth twenty companies
    weight = np.exp(log - np.max(log))
    return Factors(ry, rs, weight / np.sum(weight), len(years))


def normal_draws(factors: Factors | None, industry: np.ndarray, count: int, rng: np.random.Generator) -> np.ndarray:
    """(count, companies) scores drawn jointly. None: independent companies."""
    own = rng.normal(size=(count, len(industry)))
    if factors is None:
        return own
    ry, rs = factors.draw(rng, count)
    common = rng.normal(size=(count, 1))
    groups = rng.normal(size=(count, int(np.max(industry)) + 1))
    return np.sqrt(ry)[:, None] * common + np.sqrt(rs)[:, None] * groups[:, industry] + np.sqrt(1 - ry - rs)[:, None] * own


def all_together(industry: np.ndarray, count: int, rng: np.random.Generator) -> np.ndarray:
    """The other extreme: every company at the same level of its own distribution."""
    return np.repeat(rng.normal(size=(count, 1)), len(industry), axis=1)


def through(margins: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Scores -> outcomes, through each company's own quantiles (flat beyond the outermost)."""
    level = special.ndtr(z)
    return np.stack([np.interp(level[:, k], FINE, margins[k]) for k in range(len(margins))], axis=1)


# ---------- scores of a joint forecast ----------

def crps(draws: np.ndarray, truth: float) -> float:
    ordered = np.sort(draws)
    n = len(ordered)
    return float(np.mean(np.abs(ordered - truth)) - np.sum((2 * np.arange(1, n + 1) - n - 1) * ordered) / (n * (n - 1)))


def crps_of(margin: np.ndarray, truth: float) -> float:
    """The CRPS of one company's distribution given by its quantiles at FINE: twice the mean pinball loss."""
    gap = truth - margin
    return float(2 * np.mean(np.where(gap >= 0, FINE * gap, (FINE - 1) * gap)))


def energy(draws: np.ndarray, truth: np.ndarray) -> float:
    """E|X - x| - E|X - X'| / 2 in as many dimensions as companies; pairs are the draws and the same draws moved by one half."""
    other = np.roll(draws, len(draws) // 2, axis=0)
    return float(np.mean(np.linalg.norm(draws - truth, axis=1)) - 0.5 * np.mean(np.linalg.norm(draws - other, axis=1)))


def variogram(draws: np.ndarray, truth: np.ndarray, weights: np.ndarray, power: float = 0.5) -> float:
    """How far the expected |x_i - x_j|^p lies from the one that came, squared, over the pairs with a weight."""
    first, second = np.nonzero(np.triu(weights, 1))
    expected = np.array([np.mean(np.abs(draws[:, i] - draws[:, j]) ** power) for i, j in zip(first, second)])
    came = np.abs(truth[first] - truth[second]) ** power
    w = weights[first, second]
    return float(np.sum(w * (came - expected) ** 2) / np.sum(w))


# ---------- what the first outcomes of a year say about the rest ----------

def after_seeing(factors: Factors, z: np.ndarray, seen: np.ndarray, industry: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Mean and standard deviation of the scores still open, given those that are in. Averaged over the posterior of (ry, rs)."""
    open_ = ~seen
    first, second = np.zeros(int(open_.sum())), np.zeros(int(open_.sum()))
    if not seen.any():
        return first, np.ones(int(open_.sum()))
    same_seen = (industry[seen][:, None] == industry[seen][None, :]).astype(float)
    same_cross = (industry[open_][:, None] == industry[seen][None, :]).astype(float)
    keep = np.argsort(-factors.weight, kind="stable")[: 200]
    weight = factors.weight[keep] / np.sum(factors.weight[keep])
    for w, ry, rs in zip(weight, factors.ry[keep], factors.rs[keep]):
        matrix = ry + rs * same_seen + (1 - ry - rs) * np.eye(int(seen.sum()))
        cross = ry + rs * same_cross
        gain = np.linalg.solve(matrix, cross.T).T
        mean = gain @ z[seen]
        variance = 1 - np.sum(gain * cross, axis=1)
        first += w * mean
        second += w * (variance + mean ** 2)
    return first, np.sqrt(np.maximum(second - first ** 2, 1e-12))


def moved(margin: np.ndarray, mean: float, sd: float) -> np.ndarray:
    """A company's quantiles after its score became N(mean, sd^2)."""
    return np.interp(special.ndtr(mean + sd * special.ndtri(FINE)), FINE, margin)


def effective(count: int, share: float) -> float:
    """How many independent companies `count` of them are worth for a mean, if a share of the variance is the year's."""
    return count / (1 + (count - 1) * share) if count else math.nan
