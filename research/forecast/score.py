"""Grading forecasts that are distributions.

CRPS (continuous ranked probability score) is the main one. It is the absolute
error, generalised: for a point forecast it equals |forecast - outcome|, and
for a distribution it rewards being close and being honest about the width.
Lower is better, and it is in the units of the variable (percentage points of
ROE). It is "proper": nobody can improve their expected score by reporting
something they don't believe (Gneiting & Raftery 2007).

    CRPS = E|X - y| - 0.5 E|X - X'|      X, X' independent draws of the forecast

Pinball loss grades one quantile at a time, coverage counts how often the
outcome fell inside the stated range.
"""
from __future__ import annotations

import numpy as np

LEVELS = (0.5, 0.8, 0.95)
QUANTILES = (0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95)


def crps(draws: np.ndarray, y: np.ndarray) -> np.ndarray:
    """draws (D, ...), y (...). E|X - X'| comes from the sorted draws."""
    D = draws.shape[0]
    weight = (2 * np.arange(1, D + 1) - D - 1).reshape(-1, *[1] * y.ndim)
    half_spread = (weight * np.sort(draws, axis=0)).sum(axis=0) / (D * (D - 1))
    return np.abs(draws - y).mean(axis=0) - half_spread


def pinball(draws: np.ndarray, y: np.ndarray, quantiles: tuple[float, ...] = QUANTILES) -> np.ndarray:
    """(Q, ...): missing on the side the quantile calls unlikely costs more."""
    q = np.quantile(draws, quantiles, axis=0)
    p = np.array(quantiles).reshape(-1, *[1] * y.ndim)
    return np.maximum(p * (y - q), (p - 1) * (y - q))


def covered(draws: np.ndarray, y: np.ndarray, levels: tuple[float, ...] = LEVELS) -> np.ndarray:
    """(L, ...) booleans: was y inside the central range?"""
    out = []
    for level in levels:
        lo, hi = np.quantile(draws, [0.5 - level / 2, 0.5 + level / 2], axis=0)
        out.append((lo <= y) & (y <= hi))
    return np.array(out)


def pit(draws: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Where the outcome fell in the forecast, 0..1. Even if well calibrated."""
    return (draws < y).mean(axis=0)


def skill(model: np.ndarray, benchmark: np.ndarray, axis: int | None = None) -> np.ndarray:
    """Share of the benchmark's score that the model saves. 0.1 = 10% better,
    negative = worse."""
    return 1 - np.nansum(model, axis=axis) / np.nansum(benchmark, axis=axis)


def skill_interval(model: np.ndarray, benchmark: np.ndarray, rng: np.random.Generator,
                   n: int = 2000, level: float = 0.95) -> tuple[float, float]:
    """Bootstrap range of the skill, resampling whole companies: the rows are
    companies, the columns forecast years. A company's two forecasts are not
    two independent facts, so they are drawn together.

    What this can NOT see is that all companies share the same one or two
    years. simulate.py measures how much too narrow that makes the range."""
    N = model.shape[0]
    a, b = np.nansum(model, axis=1), np.nansum(benchmark, axis=1)
    pick = rng.integers(0, N, size=(n, N))
    s = 1 - a[pick].sum(axis=1) / b[pick].sum(axis=1)
    lo, hi = np.quantile(s, [0.5 - level / 2, 0.5 + level / 2])
    return float(lo), float(hi)
