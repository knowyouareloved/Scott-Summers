"""Proper scores, and how sure a comparison of two methods is.

Scores (docs/RESEARCH.md, section 6), per forecast, from its 19 quantiles q05 ... q95:

    pinball(q)      (y - Q)(q - 1[y < Q]): the loss that the true q-quantile minimises
    CRPS            twice the mean pinball loss over the 19 levels (an approximation of the
                    continuous ranked probability score; the same for every method)
    interval score  of the 80% range (Gneiting and Raftery 2007): width + (2 / 0.2) x the
                    distance by which the outcome falls outside
    coverage        whether the 50%, 80% and 90% ranges held

Uncertainty of a mean difference d = score(baseline) - score(method), more than zero when the
method is better. Forecasts of one year share that year, so they are not independent; two
intervals are computed and the paper requires both:

    years      a Student-t interval over the cohort means of d (one number per fiscal year)
    companies  a percentile bootstrap that resamples whole companies
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from scipy import stats

from . import config

LEVELS = np.array(config.QUANTILES)
_AT = {round(q, 2): k for k, q in enumerate(config.QUANTILES)}
RANGES = {0.5: (_AT[0.25], _AT[0.75]), 0.8: (_AT[0.1], _AT[0.9]), 0.9: (_AT[0.05], _AT[0.95])}


def pinball(quantiles: np.ndarray, truth: np.ndarray) -> np.ndarray:
    """(n, 19) quantiles and (n,) outcomes -> (n, 19) losses."""
    gap = truth[:, None] - quantiles
    return np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap)


def crps(quantiles: np.ndarray, truth: np.ndarray) -> np.ndarray:
    return 2 * pinball(quantiles, truth).mean(axis=1)


def interval_score(quantiles: np.ndarray, truth: np.ndarray, level: float = 0.8) -> np.ndarray:
    lo, hi = (quantiles[:, k] for k in RANGES[level])
    alpha = 1 - level
    return (hi - lo) + (2 / alpha) * (np.maximum(lo - truth, 0) + np.maximum(truth - hi, 0))


def covered(quantiles: np.ndarray, truth: np.ndarray, level: float = 0.8) -> np.ndarray:
    lo, hi = (quantiles[:, k] for k in RANGES[level])
    return (truth >= lo) & (truth <= hi)


@dataclass(frozen=True)
class Comparison:
    """A paired comparison of two methods over the same forecasts."""
    n: int
    companies: int
    cohorts: int
    mean: float                             # mean of d over forecasts
    skill: float                            # mean d / mean score of the baseline
    cohort_means: tuple[float, ...]
    wins: int                               # cohorts in which the method was ahead
    year_interval: tuple[float, float] | None      # None with fewer than MIN_COHORTS cohorts
    year_p: float | None                    # two-sided p-value of the mean of the cohort means
    company_interval: tuple[float, float]
    detectable: float | None                # smallest true mean d a year test of this size finds 8 times in 10


def compare(baseline: np.ndarray, method: np.ndarray, company: Sequence[str], cohort: Sequence[int],
            seed: int = config.SEED) -> Comparison:
    """Scores of the two on the same forecasts, with the company and the cohort of each."""
    d = np.asarray(baseline, dtype=float) - np.asarray(method, dtype=float)
    cohorts = np.asarray(cohort)
    means = np.array([d[cohorts == c].mean() for c in np.unique(cohorts)])
    e = len(means)
    year_interval = year_p = detectable = None
    if e >= config.MIN_COHORTS:
        spread = means.std(ddof=1)
        centre = means.mean()
        t = stats.t.ppf(0.5 + config.CONFIDENCE / 2, e - 1)
        half = t * spread / math.sqrt(e)
        year_interval = (centre - half, centre + half)
        year_p = float(2 * stats.t.sf(abs(centre) / (spread / math.sqrt(e)), e - 1)) if spread > 0 else (0.0 if centre else 1.0)
        detectable = float((t + stats.t.ppf(0.8, e - 1)) * spread / math.sqrt(e))
    return Comparison(len(d), len(set(company)), e, float(d.mean()),
                      float(d.mean() / np.mean(baseline)) if np.mean(baseline) > 0 else float("nan"),
                      tuple(float(m) for m in means), int(np.sum(means > 0)), year_interval, year_p,
                      company_bootstrap(d, company, seed), detectable)


def company_bootstrap(d: np.ndarray, company: Sequence[str], seed: int = config.SEED,
                      resamples: int = config.BOOTSTRAP) -> tuple[float, float]:
    """Percentile interval of the mean of `d` when whole companies are drawn with replacement."""
    names, index = np.unique(np.asarray(company), return_inverse=True)
    total = np.bincount(index, weights=d, minlength=len(names))
    count = np.bincount(index, minlength=len(names)).astype(float)
    rng = np.random.default_rng(seed)
    draws = rng.integers(0, len(names), size=(resamples, len(names)))
    means = total[draws].sum(axis=1) / count[draws].sum(axis=1)
    tail = (1 - config.CONFIDENCE) / 2
    lo, hi = np.quantile(means, [tail, 1 - tail])
    return float(lo), float(hi)


def holm(p_values: Sequence[float], alpha: float = 1 - config.CONFIDENCE) -> list[bool]:
    """Holm's step-down procedure: which of the hypotheses are rejected at family-wise level alpha."""
    order = sorted(range(len(p_values)), key=lambda k: p_values[k])
    rejected = [False] * len(p_values)
    for rank, k in enumerate(order):
        if p_values[k] > alpha / (len(p_values) - rank):
            break
        rejected[k] = True
    return rejected


def verdict(against: Sequence[Comparison], year_passes: bool) -> str:
    """"better" needs, against every baseline, a year interval above zero (as corrected by the caller across
    targets, hence `year_passes`) and a company interval above zero; "too few years" when it cannot be judged."""
    if any(c.year_interval is None for c in against):
        return "too few years to judge"
    if year_passes and all(c.year_interval[0] > 0 and c.company_interval[0] > 0 for c in against if c.year_interval):
        return "better"
    return "no clear difference"


def worse(against_rw: Comparison) -> bool:
    """The mirror image against "no change" alone: both intervals below zero."""
    return (against_rw.year_interval is not None and against_rw.year_interval[1] < 0
            and against_rw.company_interval[1] < 0)
