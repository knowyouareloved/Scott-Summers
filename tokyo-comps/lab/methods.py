"""Point forecasts: the four simple rules, and the methods that try to beat them.

Every method is a function of a `Snapshot`: the usable observations of one target for every
company in a panel as it stood on one day (`Snapshot.of(facts.as_of(day), ...)`). A method
never sees a `Facts` object, a date or a truth, so it cannot look ahead even by accident.

Targets and horizons (docs/RESEARCH.md, section 2):

    G(h)  log revenue growth over the next h years   M(h)  operating margin h years on

Baselines (section 4), with h the horizon:

    rw       growth 0; margin stays                               "no change"
    last     last growth, h times; margin moves again by its last change, h times
    own      the company's mean growth, h times; the company's mean margin
    sector   the sector's mean growth, h times; last margin plus the sector's mean change, h times

Candidates (section 5): `pool` (below), `qreg` (qreg.py), `fade` (fade.py).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Mapping, Sequence

import numpy as np
from scipy import stats

from . import config
from .facts import Facts

ALL = "*all*"


@dataclass(frozen=True)
class Series:
    cohorts: np.ndarray         # fiscal years of the usable observations, ascending
    values: np.ndarray
    sector: str                 # the group its sector statistics come from (ALL when its own sector is too small)


@dataclass(frozen=True)
class Snapshot:
    """One target as known on one day: a series per company, and the cohort each forecast starts from."""
    target: str
    series: Mapping[str, Series]
    base: Mapping[str, int]                     # for the companies to forecast: cohort of the report just filed

    @staticmethod
    def of(panel: Facts, target: str, base: Mapping[str, int]) -> "Snapshot":
        raw = {}
        for code in panel.codes:
            history = panel.history(code, target)
            if history:
                raw[code] = (np.array([o.cohort for o in history]), np.array([o.value for o in history]))
        members: dict[str, list[str]] = {}
        for code in raw:
            members.setdefault(panel.sector_of(code), []).append(code)
        series = {}
        for code, (cohorts, values) in raw.items():
            sector = panel.sector_of(code)
            enough = (len(members[sector]) >= config.SECTOR_MIN_COMPANIES
                      and sum(len(raw[c][0]) for c in members[sector]) >= config.SECTOR_MIN_OBSERVATIONS)
            series[code] = Series(cohorts, values, sector if enough else ALL)
        return Snapshot(target, series, dict(base))

    def group(self, sector: str) -> list[Series]:
        return [s for s in self.series.values() if sector == ALL or s.sector == sector]

    def forecastable(self, code: str) -> str | None:
        """None when the company can be forecast here, else the reason it cannot (section 3)."""
        series = self.series.get(code)
        if series is None or len(series.values) < config.MIN_HISTORY:
            return "short_history"
        if self.target == "M" and series.cohorts[-1] != self.base[code]:
            return "no_base_year"               # "margin stays" needs the margin of the year just reported
        return None


Forecast = dict[tuple[str, int], float]         # (company, horizon) -> point
Method = Callable[[Snapshot, Sequence[str]], Forecast]


def _each(snapshot: Snapshot, codes: Sequence[str], rule: Callable[[Series, int], float]) -> Forecast:
    return {(code, h): rule(snapshot.series[code], h) for code in codes for h in config.HORIZONS}


def rw(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    if snapshot.target == "G":
        return _each(snapshot, codes, lambda s, h: 0.0)
    return _each(snapshot, codes, lambda s, h: float(s.values[-1]))


def last(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    if snapshot.target == "G":
        return _each(snapshot, codes, lambda s, h: h * float(s.values[-1]))

    def rule(s: Series, h: int) -> float:
        change = (s.values[-1] - s.values[-2]) / (s.cohorts[-1] - s.cohorts[-2])     # per year, if a year is missing
        return float(s.values[-1] + h * change)
    return _each(snapshot, codes, rule)


def own(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    if snapshot.target == "G":
        return _each(snapshot, codes, lambda s, h: h * float(np.mean(s.values)))
    return _each(snapshot, codes, lambda s, h: float(np.mean(s.values)))


def sector(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    cache: dict[str, float] = {}

    def mean_of(group: str) -> float:
        if group not in cache:
            if snapshot.target == "G":
                cache[group] = float(np.mean(np.concatenate([s.values for s in snapshot.group(group)])))
            else:
                changes = [np.diff(s.values)[np.diff(s.cohorts) == 1] for s in snapshot.group(group)]
                joined = np.concatenate(changes) if changes else np.array([])
                cache[group] = float(np.mean(joined)) if len(joined) else 0.0
        return cache[group]

    if snapshot.target == "G":
        return _each(snapshot, codes, lambda s, h: h * mean_of(s.sector))
    return _each(snapshot, codes, lambda s, h: float(s.values[-1]) + h * mean_of(s.sector))


# ---------- pool: partial pooling towards the sector, with a fade ----------

@dataclass(frozen=True)
class PoolFit:
    phi: float                  # share of a deviation that survives a year
    ratio: float                # sd of company levels / sd of yearly news
    sigma2: float               # variance of yearly news
    means: Mapping[str, float]  # level of each sector group
    mean_weight: Mapping[str, float]    # 1' C^-1 1 summed over the group's companies: precision of its level / sigma2
    observations: int


def _covariance(cohorts: np.ndarray, phi: float, ratio: float, ahead: Sequence[int] = ()) -> np.ndarray:
    """Covariance / sigma2 of a company's years (and of `ahead` later cohorts): ratio^2 + phi^|lag| / (1 - phi^2)."""
    times = np.concatenate([cohorts, np.asarray(ahead, dtype=cohorts.dtype)])
    lag = np.abs(times[:, None] - times[None, :])
    return ratio ** 2 + np.power(phi, lag, dtype=float) / (1 - phi ** 2)


_GRID = [(phi, ratio) for phi in config.POOL_PHI_GRID for ratio in config.POOL_RATIO_GRID]
_factored: dict[tuple[int, ...], tuple[np.ndarray, np.ndarray]] = {}
_fitted: list[tuple[Snapshot, PoolFit]] = []


def _factor(pattern: tuple[int, ...]) -> tuple[np.ndarray, np.ndarray]:
    """For one pattern of years: the inverse covariance at every grid point (grid x T x T) and its log determinant."""
    if pattern not in _factored:
        stack = np.stack([_covariance(np.array(pattern), phi, ratio) for phi, ratio in _GRID])
        _factored[pattern] = (np.linalg.inv(stack), np.linalg.slogdet(stack)[1])
    return _factored[pattern]


def fit_pool(snapshot: Snapshot) -> PoolFit:
    """Restricted maximum likelihood over the grid of (phi, ratio), sector levels by generalised least squares.

    Model: x[i,t] = level of the sector + a[i] + d[i,t], a[i] ~ N(0, tau^2), d a stationary AR(1) with
    persistence phi and innovation variance sigma^2. All years of a company are then jointly normal with
    covariance sigma^2 (ratio^2 + phi^|lag| / (1 - phi^2)), ratio = tau / sigma, and companies are independent.
    For each grid point the sector levels and sigma^2 have closed forms; the grid point with the highest
    restricted likelihood wins. A grid, not an optimiser: the same panel gives the same fit on any machine.
    """
    if _fitted and _fitted[0][0] is snapshot:
        return _fitted[0][1]
    groups = sorted({s.sector for s in snapshot.series.values()})
    # Companies with the same years share a covariance matrix: it is factored once per pattern, for the whole grid.
    patterns: dict[tuple[int, ...], tuple[list[int], list[np.ndarray]]] = {}
    for code in sorted(snapshot.series):
        s = snapshot.series[code]
        members = patterns.setdefault(tuple(int(c - s.cohorts[0]) for c in s.cohorts), ([], []))
        members[0].append(groups.index(s.sector))
        members[1].append(s.values)
    observations = sum(len(s.values) for s in snapshot.series.values())
    dof = observations - len(groups)
    if dof < 1:
        raise ValueError("pool: fewer observations than sector levels")
    one_x = np.zeros((len(_GRID), len(groups)))       # sum over a group's companies of 1' C^-1 x, per grid point
    one_one = np.zeros((len(_GRID), len(groups)))
    x_x = np.zeros(len(_GRID))
    logdet = np.zeros(len(_GRID))
    for pattern in sorted(patterns):
        group_index, rows = patterns[pattern]
        values = np.stack(rows)                                         # companies x years
        inverse, pattern_logdet = _factor(pattern)
        row = inverse.sum(axis=1)                                       # grid x years: 1' C^-1
        total = row.sum(axis=1)                                         # grid
        weighted = row @ values.T                                       # grid x companies
        x_x += np.einsum("it,gtu,iu->g", values, inverse, values)
        logdet += pattern_logdet * len(rows)
        for column, group in enumerate(group_index):
            one_x[:, group] += weighted[:, column]
            one_one[:, group] += total
    means = one_x / one_one
    sigma2 = (x_x - np.sum(one_x * means, axis=1)) / dof
    with np.errstate(divide="ignore", invalid="ignore"):
        likelihood = -0.5 * (dof * np.log(sigma2) + logdet + np.sum(np.log(one_one), axis=1))
    likelihood[~(sigma2 > 0)] = -np.inf
    best = int(np.argmax(likelihood))                                   # the first of equals: the grid's order decides ties
    if not np.isfinite(likelihood[best]):
        raise ValueError("pool: no variation in the panel")
    phi, ratio = _GRID[best]
    fit = PoolFit(phi, ratio, float(sigma2[best]), dict(zip(groups, map(float, means[best]))),
                  dict(zip(groups, map(float, one_one[best]))), observations)
    _fitted[:] = [(snapshot, fit)]
    return fit


def predict_pool(fit: PoolFit, series: Series, base: int, horizon: int, cumulative: bool) -> tuple[float, float, float]:
    """The conditional mean of the target `horizon` years after cohort `base`, given the company's years.

    -> (point, scale, degrees of freedom) of the native Student-t range. `cumulative` adds up the years on
    the way (growth over h years); otherwise the value in the last year is forecast (margin).
    The scale includes the uncertainty of the sector level; the company's own variance is the common one
    and its own residuals, weighted as POOL_SCALE_WEIGHT observations against its number of years.
    """
    ahead = [base + k for k in range(1, horizon + 1)]
    n = len(series.values)
    full = _covariance(series.cohorts, fit.phi, fit.ratio, ahead)
    inverse = np.linalg.inv(full[:n, :n])
    weights = full[n:, :n] @ inverse                       # (h, n): what each past year says about each future year
    mean = fit.means[series.sector]
    residual = series.values - mean
    future = mean + weights @ residual
    conditional = full[n:, n:] - weights @ full[:n, n:]
    slack = 1 - weights.sum(axis=1)                        # how much of the forecast rests on the sector level itself
    conditional = conditional + np.outer(slack, slack) / fit.mean_weight[series.sector]
    pick = np.ones(horizon) if cumulative else np.eye(horizon)[-1]
    weight = config.POOL_SCALE_WEIGHT
    own_variance = (weight * fit.sigma2 + float(residual @ inverse @ residual)) / (weight + n)
    return float(pick @ future), math.sqrt(own_variance * float(pick @ conditional @ pick)), weight + n


def pool(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    fit = fit_pool(snapshot)
    return {(code, h): predict_pool(fit, snapshot.series[code], snapshot.base[code], h, snapshot.target == "G")[0]
            for code in codes for h in config.HORIZONS}


def pool_native(snapshot: Snapshot, codes: Sequence[str]) -> dict[tuple[str, int], np.ndarray]:
    """The 19 quantiles of pool's own Student-t range (a secondary entry; the paper compares it with the common layer)."""
    fit = fit_pool(snapshot)
    out = {}
    for code in codes:
        for h in config.HORIZONS:
            point, scale, dof = predict_pool(fit, snapshot.series[code], snapshot.base[code], h, snapshot.target == "G")
            out[(code, h)] = point + scale * stats.t.ppf(np.array(config.QUANTILES), dof)
    return out


BASELINES: dict[str, Method] = {"rw": rw, "last": last, "own": own, "sector": sector}
