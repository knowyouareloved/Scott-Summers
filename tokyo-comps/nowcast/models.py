"""The three models of the study, as numerics on plain arrays: no panel, no date, no truth in reach.

Notation (docs/NOWCAST.md): at an information point a company has reported a share s of last
year's revenue pattern; y is the year-to-date change and r the change of the REST of the year,
on scales for which the full year is an exact identity of (y, r) (see `engine.py`). All three
models predict r, or the share itself, and each has a closed-form predictive distribution.

carry (the one confirmatory candidate)
    r[n] = b[g(n)] y[n] + e[n],   e ~ N(0, v),   b[g] ~ N(b, tau^2),   g = sector
    No intercept: b = 0 is "year-to-date plus last year's rest", b = 1 is "the change so far
    carries". Given tau, with lam = tau^2 / v, a sector's rows are jointly normal with covariance
    v (I + lam y y'), so with S_yy, S_yr, S_rr the sector's sums of squares and products:
        quadratic form  [S_rr - 2 b S_yr + b^2 S_yy - lam (S_yr - b S_yy)^2 / (1 + lam S_yy)] / v
        log determinant n log v + log(1 + lam S_yy)
    For each tau on a fixed grid b and v have closed forms (generalised least squares and the
    residual quadratic form over N - 1); the tau with the highest restricted likelihood wins. A
    grid, not an optimiser: the same rows give the same fit on any machine.
    Posterior of a sector's carry: b + B_g (b_g,ols - b), B_g = lam S_yy / (1 + lam S_yy).
    Predictive of a new r given y: Student-t, N - 1 degrees of freedom, centre b_g y, scale^2 =
    v [1 + y^2 (lam / (1 + lam S_yy) + (1 - B_g)^2 / sum_g S_yy / (1 + lam S_yy))].
    The variance components are plugged in (empirical Bayes): their own uncertainty is not carried.

bayes (exploratory: does round 1's start-of-year distribution add anything?)
    c ~ N(m0, (k s0)^2)       the year's change, prior from round 1 (centre m0, spread s0), k a common factor
    y | c ~ N(c, w^2)         likelihood of the in-year evidence
    r | c ~ N(c, p^2)         the rest of the year
    => r | y ~ N(m0 + K (y - m0), (k s0)^2 (1 - K) + p^2),  K = (k s0)^2 / ((k s0)^2 + w^2)
    (k, w, p) by maximum likelihood of the pairs (y - m0, r - m0) on a fixed grid.

share (exploratory: does a pooled seasonal share beat a company's own mean share?)
    z[i,t] = logit(year-to-date / full year) = mu[g(i)] + a[i] + e[i,t],  a ~ N(0, tau^2),  e ~ N(0, sigma^2)
    One-way random effects with unequal counts; for rho = tau^2 / sigma^2 on a fixed grid the
    sector levels (weights n_i / (1 + rho n_i)) and sigma^2 have closed forms, restricted
    likelihood picks rho. Predictive of a company's next z: Student-t, N - G degrees of freedom,
    centre mu_g + B_i (mean_i - mu_g), B_i = rho n_i / (1 + rho n_i), scale^2 =
    sigma^2 [1 + rho / (1 + rho n_i) + (1 - B_i)^2 / sum_g w].
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Mapping, Sequence

import numpy as np
from scipy import stats

from . import config

LEVELS = np.array(config.QUANTILES)
SHARE_RATIO_GRID = (0.0, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0, 8.0, 12.0, 20.0)   # tau / sigma
ALL = "*all*"


def winsorise(values: np.ndarray, clip: float = config.CARRY_CLIP) -> np.ndarray:
    """Values further than `clip` scaled median absolute deviations from the median are moved to that distance.

    A guard against a mis-tagged figure in a training row, not a model of outliers: at 8 deviations
    it touches nothing that a normal sample would hold.
    """
    centre = float(np.median(values))
    spread = 1.4826 * float(np.median(np.abs(values - centre)))
    if not spread > 0:
        return values
    return np.clip(values, centre - clip * spread, centre + clip * spread)


@dataclass(frozen=True)
class CarryFit:
    b: float                            # the all-company carry
    b_se: float
    v: float                            # variance of the rest's change around its line
    tau: float                          # sd of a sector's carry around the all-company one
    sector_b: Mapping[str, float]       # posterior mean of each sector's carry
    sector_syy: Mapping[str, float]
    weight: float                       # sum over sectors of S_yy / (1 + lam S_yy): precision of b, in units of 1 / v
    n: int
    winsorised: int = 0                 # training rows whose y or r was moved in by `winsorise`

    def carry_of(self, sector: str) -> float:
        return self.sector_b.get(sector, self.b)

    def predict(self, sector: str, y: float) -> tuple[float, float, float]:
        """-> (centre, scale, degrees of freedom) of the Student-t predictive of r."""
        lam = self.tau ** 2 / self.v
        syy = self.sector_syy.get(sector, 0.0)
        shrink = lam * syy / (1 + lam * syy)
        spread = lam / (1 + lam * syy) + (1 - shrink) ** 2 / self.weight
        return self.carry_of(sector) * y, math.sqrt(self.v * (1 + y * y * spread)), float(self.n - 1)

    def quantiles(self, sector: str, y: float) -> np.ndarray:
        centre, scale, dof = self.predict(sector, y)
        return centre + scale * stats.t.ppf(LEVELS, dof)


def fit_carry(y: np.ndarray, r: np.ndarray, sector: Sequence[str]) -> CarryFit | None:
    """Restricted maximum likelihood over the grid of tau (config.CARRY_TAU_GRID). None with too few rows or no variation in y."""
    n = len(y)
    if n < config.CARRY_MIN_ROWS:
        return None
    raw_y, raw_r = np.asarray(y, dtype=float), np.asarray(r, dtype=float)
    y, r = winsorise(raw_y), winsorise(raw_r)
    moved = int(np.sum((y != raw_y) | (r != raw_r)))
    names, index = np.unique(np.asarray(sector), return_inverse=True)
    syy = np.bincount(index, weights=y * y, minlength=len(names))
    syr = np.bincount(index, weights=y * r, minlength=len(names))
    srr = float(r @ r)
    if not syy.sum() > 0:
        return None
    v0 = max((srr - syr.sum() ** 2 / syy.sum()) / (n - 1), 1e-300)        # residual variance of one common line

    def at(lam: float) -> tuple[float, float, float]:
        w = 1 / (1 + lam * syy)
        weight = float(np.sum(w * syy))
        b = float(np.sum(w * syr) / weight)
        q = srr - 2 * b * syr.sum() + b * b * syy.sum() - float(np.sum(lam * w * (syr - b * syy) ** 2))
        return b, max(q, 1e-300), weight

    best: tuple[float, float, float, float, float] | None = None
    for tau in config.CARRY_TAU_GRID:
        # lam = tau^2 / v, and v depends on lam: a few fixed-point steps from the common line's variance settle it.
        v = v0
        for _ in range(8):
            v = at(tau * tau / v)[1] / (n - 1)
        lam = tau * tau / v
        b, q, weight = at(lam)
        likelihood = -0.5 * ((n - 1) * math.log(v) + q / v + float(np.sum(np.log1p(lam * syy))) + math.log(weight))
        if best is None or likelihood > best[0]:                # the first of equals: the grid's order decides ties
            best = (likelihood, tau, b, v, weight)
    assert best is not None
    _, tau, b, v, weight = best
    lam = tau * tau / v
    shrink = lam * syy / (1 + lam * syy)
    with np.errstate(divide="ignore", invalid="ignore"):
        own = np.where(syy > 0, syr / np.where(syy > 0, syy, 1), b)
    sector_b = b + shrink * (own - b)
    return CarryFit(b, math.sqrt(v / weight), v, tau, dict(zip(map(str, names), map(float, sector_b))),
                    dict(zip(map(str, names), map(float, syy))), weight, n, moved)


@dataclass(frozen=True)
class BayesFit:
    k: float                            # factor on round 1's prior spread
    w: float                            # sd of the year-to-date change around the year's change
    p: float                            # sd of the rest's change around the year's change
    n: int

    def predict(self, y: float, m0: float, s0: float) -> tuple[float, float, float]:
        """Posterior predictive of r -> (centre, sd, gain K)."""
        a = (self.k * s0) ** 2
        gain = a / (a + self.w ** 2)
        return m0 + gain * (y - m0), math.sqrt(a * (1 - gain) + self.p ** 2), gain

    def quantiles(self, y: float, m0: float, s0: float) -> np.ndarray:
        centre, sd, _ = self.predict(y, m0, s0)
        return centre + sd * stats.norm.ppf(LEVELS)


def fit_bayes(y: np.ndarray, r: np.ndarray, m0: np.ndarray, s0: np.ndarray) -> BayesFit | None:
    """Maximum likelihood of (k, w, p) on a fixed grid; the grid is in multiples of the sd of y - m0."""
    n = len(y)
    if n < config.CARRY_MIN_ROWS:
        return None
    dy, dr = winsorise(np.asarray(y - m0, dtype=float)), winsorise(np.asarray(r - m0, dtype=float))
    reference = float(np.sqrt(np.mean(dy * dy)))
    if not reference > 0:
        return None
    grid = np.array(config.BAYES_GRID)
    sds = grid * reference * 0.25
    best: tuple[float, float, float, float] | None = None
    s2 = np.asarray(s0, dtype=float) ** 2
    for k in grid:
        a = (k * k) * s2                                         # (n,)
        for w in sds:
            vy = a + w * w
            # log density of dy, then of dr given dy: mean (a / vy) dy, variance a (1 - a / vy) + p^2
            head = float(np.sum(-0.5 * (np.log(vy) + dy * dy / vy)))
            gain = a / vy
            left = dr - gain * dy
            vr = (a * (1 - gain))[None, :] + (sds * sds)[:, None]        # every p at once: (grid, n)
            tail = -0.5 * np.sum(np.log(vr) + (left * left)[None, :] / vr, axis=1)
            at = int(np.argmax(tail))                                   # the first of equals
            if best is None or head + float(tail[at]) > best[0]:
                best = (head + float(tail[at]), float(k), float(w), float(sds[at]))
    assert best is not None
    return BayesFit(best[1], best[2], best[3], n)


@dataclass(frozen=True)
class ShareFit:
    rho: float                          # tau^2 / sigma^2
    sigma2: float
    means: Mapping[str, float]          # level of each sector group
    weight: Mapping[str, float]         # sum of n_i / (1 + rho n_i) over the group's companies
    dof: int

    def predict(self, group: str, own: np.ndarray) -> tuple[float, float, float]:
        """A company's next logit share from its own past ones -> (centre, scale, degrees of freedom)."""
        n = len(own)
        mean = self.means[group]
        shrink = self.rho * n / (1 + self.rho * n)
        centre = mean + shrink * ((float(np.mean(own)) if n else mean) - mean)
        spread = 1 + self.rho / (1 + self.rho * n) + (1 - shrink) ** 2 / self.weight[group]
        return centre, math.sqrt(self.sigma2 * spread), float(self.dof)


def fit_share(z: Mapping[str, np.ndarray], group: Mapping[str, str]) -> ShareFit | None:
    """`z`: each company's past logit shares; `group`: its sector group. Restricted likelihood over the grid of rho."""
    codes = sorted(code for code in z if len(z[code]))
    groups = sorted({group[code] for code in codes})
    total = sum(len(z[code]) for code in codes)
    dof = total - len(groups)
    if dof < 2 or len(codes) < 2:
        return None
    count = np.array([len(z[code]) for code in codes], dtype=float)
    mean = np.array([float(np.mean(z[code])) for code in codes])
    within = float(sum(np.sum((z[code] - np.mean(z[code])) ** 2) for code in codes))
    index = np.array([groups.index(group[code]) for code in codes])
    best: tuple[float, float, float, np.ndarray, np.ndarray] | None = None
    for ratio in SHARE_RATIO_GRID:
        rho = ratio ** 2
        w = count / (1 + rho * count)
        weight = np.bincount(index, weights=w, minlength=len(groups))
        level = np.bincount(index, weights=w * mean, minlength=len(groups)) / weight
        sigma2 = (within + float(np.sum(w * (mean - level[index]) ** 2))) / dof
        if not sigma2 > 0:
            continue
        likelihood = -0.5 * (dof * math.log(sigma2) + float(np.sum(np.log1p(rho * count))) + float(np.sum(np.log(weight))))
        if best is None or likelihood > best[0]:
            best = (likelihood, rho, sigma2, level, weight)
    if best is None:
        return None
    _, rho, sigma2, level, weight = best
    return ShareFit(rho, sigma2, dict(zip(groups, map(float, level))), dict(zip(groups, map(float, weight))), dof)


def logit(share: float) -> float:
    return math.log(share / (1 - share))
