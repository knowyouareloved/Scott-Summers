"""Two forecasts of one number, compared over the companies of one fiscal year (docs/GUIDANCE.md, Part I, sections 4 to 6).

The company names one number, so numbers are compared with numbers: a model's is its locked middle. Per company-year

    z = (B's miss - A's miss) / (their sum)     in [-1, 1], above zero where A came closer, 0 where both missed by the same,

so neither a big company nor one accident decides. Three sentences are kept apart:

    a fact               "closer for m of n companies"                        nothing to test
    `one_year`           "closer IN THIS FISCAL YEAR"                         the year is given, industries are the clusters
    `over_years`         "closer as a rule"                                   the unit is the year: arena.sequential, with a borrowed scatter

`one_year` read as "as a rule" would be wrong in up to three cases in ten when there is nothing to find (guidance/record/power.md).
No clock, no file, no random number.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from scipy import stats

from arena import sequential as sq

from . import config

# never "shown": that is the arena's word for a rule, and one year shows none
CLOSER, OTHER, CANNOT_TELL, TOO_FEW = "closer_that_year", "other_way_that_year", "cannot_tell", "too_few"


@dataclass(frozen=True)
class OneYear:
    n: int
    industries: int
    a_closer: int               # companies for which A's miss was smaller
    b_closer: int
    mean_z: float
    low: float                  # interval of mean z, given this year
    high: float
    t: float
    miss_a: float               # mean misses, on the arena's scale
    miss_b: float


def miss(forecast: np.ndarray, truth: np.ndarray) -> np.ndarray:
    return np.abs(np.asarray(forecast, dtype=float) - np.asarray(truth, dtype=float))


def z(miss_a: np.ndarray, miss_b: np.ndarray) -> np.ndarray:
    """Above zero where A was closer. The arena's relative score, taken of misses."""
    return sq.relative_score(miss_a, miss_b)


def clustered(values: np.ndarray, clusters: Sequence[str]) -> tuple[float, float, int]:
    """(mean, its standard error with companies of an industry moving together, number of industries)."""
    v = np.asarray(values, dtype=float)
    _, at = np.unique(np.asarray(clusters), return_inverse=True)
    g = int(at.max()) + 1
    if g < 2:
        raise ValueError("one industry says nothing about the scatter between industries")
    sums = np.bincount(at, weights=v - v.mean(), minlength=g)
    return float(v.mean()), math.sqrt(float((sums ** 2).sum()) * g / (g - 1)) / len(v), g


def one_year(miss_a: np.ndarray, miss_b: np.ndarray, industries: Sequence[str], level: float = config.LEVEL) -> OneYear:
    a, b = np.asarray(miss_a, dtype=float), np.asarray(miss_b, dtype=float)
    if not len(a) == len(b) == len(industries) or not (np.isfinite(a).all() and np.isfinite(b).all()):
        raise ValueError("both misses and an industry are needed for every company")
    score = z(a, b)
    mean, error, g = clustered(score, industries)
    half = float(stats.t.ppf(1 - level / 2, g - 1)) * error
    return OneYear(len(a), g, int((a < b).sum()), int((b < a).sum()), mean, mean - half, mean + half,
                   mean / error if error > 0 else math.copysign(math.inf, mean) if mean else 0.0, float(a.mean()), float(b.mean()))


def verdict(r: OneYear) -> str:
    """Of a closed year. Both have to agree: z, in which every company counts the same, and the mean miss."""
    if r.n < config.MIN_SCORED or r.industries < config.MIN_INDUSTRIES:
        return TOO_FEW
    if r.low > 0 and r.miss_a < r.miss_b:
        return CLOSER
    if r.high < 0 and r.miss_b < r.miss_a:
        return OTHER
    return CANNOT_TELL


def over_years(means: Sequence[float]) -> tuple[float, float]:
    """(evidence that A is closer as a rule, that B is), after closed years with these mean z; 1 = none, 20 = needed."""
    return sq.evidence(means, config.BORROWED), sq.evidence_against(means, config.BORROWED)


@dataclass(frozen=True)
class Weight:
    """How much of the distance from the company's number to the model's the outcome went, beyond what all companies share."""
    weight: float
    low: float
    high: float
    common: float               # the intercept: how far outcomes lay from the companies' numbers in general
    n: int


def weight_of_model(truth: np.ndarray, company: np.ndarray, model: np.ndarray, width: np.ndarray, industries: Sequence[str],
                    level: float = config.LEVEL) -> Weight:
    """truth - company = common + weight * (model - company) + rest, each company weighed by 1 / (the model's 80% range) squared.

    0: the model adds nothing to the company's number. 1: the company's number adds nothing to the model. An estimate made after the
    fact, clustered by industry; it is printed and carries no claim.
    """
    y, d = np.asarray(truth, dtype=float) - company, np.asarray(model, dtype=float) - company
    w = 1 / np.asarray(width, dtype=float)
    if not np.isfinite(w).all() or (w <= 0).any():
        raise ValueError("a range without width weighs a company infinitely")
    x = np.column_stack([w, w * d])
    length = np.linalg.norm(x, axis=0)
    if not length.all() or np.linalg.matrix_rank(x / length) < 2:
        raise ValueError("the model says the same as the company everywhere")
    inverse = np.linalg.inv(x.T @ x)
    beta = inverse @ x.T @ (w * y)
    rest = w * y - x @ beta
    _, at = np.unique(np.asarray(industries), return_inverse=True)
    g = int(at.max()) + 1
    scores = np.column_stack([np.bincount(at, weights=x[:, k] * rest, minlength=g) for k in range(2)])
    n = len(y)
    spread = inverse @ (scores.T @ scores) @ inverse * g / (g - 1) * (n - 1) / (n - 2)
    half = float(stats.t.ppf(1 - level / 2, g - 1)) * math.sqrt(float(spread[1, 1]))
    return Weight(float(beta[1]), float(beta[1]) - half, float(beta[1]) + half, float(beta[0]), n)
