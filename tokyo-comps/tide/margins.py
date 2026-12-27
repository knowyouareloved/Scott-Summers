"""One company's published forecast, 19 quantiles, as a map between a normal score and the figure.

Between the published levels: straight lines on the normal scale. Beyond the outer two: a straight line at the slope of the last step
or at the mean slope from the middle, whichever is steeper, so that a tail is never thinner than a normal one through the same points.
A forecast given at evenly spaced levels of any other odd number (the model's own 199) is read the same way: tide/standin.py compares the two.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
from scipy import special

from . import config

KNOTS = special.ndtri(np.array(config.LEVELS))


@lru_cache(maxsize=None)
def _knots(count: int) -> np.ndarray:
    return KNOTS if count == len(KNOTS) else special.ndtri(np.arange(1, count + 1) / (count + 1))


def _tails(q: np.ndarray, at: np.ndarray) -> tuple[float, float]:
    half = len(q) // 2
    low = max((q[1] - q[0]) / (at[1] - at[0]), (q[half] - q[0]) / -at[0])
    high = max((q[-1] - q[-2]) / (at[-1] - at[-2]), (q[-1] - q[half]) / at[-1])
    return float(low), float(high)


def values(q: np.ndarray, z: np.ndarray, floor: float = -np.inf) -> np.ndarray:
    """Normal scores -> figures. `floor`: a year's sales are not below what has been reported."""
    at = _knots(len(q))
    low, high = _tails(q, at)
    out = np.interp(z, at, q)
    out = np.where(z < at[0], q[0] + (z - at[0]) * low, out)
    out = np.where(z > at[-1], q[-1] + (z - at[-1]) * high, out)
    return np.maximum(out, floor)


def score(q: np.ndarray, x: float) -> float:
    """A figure -> its normal score. On a flat step (the floor, or one error met twice) the middle of the step."""
    at = _knots(len(q))
    low, high = _tails(q, at)
    if x < q[0]:
        z = at[0] + (x - q[0]) / low if low > 0 else -config.FURTHEST
    elif x > q[-1]:
        z = at[-1] + (x - q[-1]) / high if high > 0 else config.FURTHEST
    else:
        first, last = int(np.searchsorted(q, x, "left")), int(np.searchsorted(q, x, "right"))
        z = float(np.mean(at[first:last])) if first < last else float(np.interp(x, q, at))
    return float(np.clip(z, -config.FURTHEST, config.FURTHEST))


def width(q: np.ndarray) -> float:
    """Of the 80% range."""
    tenth = (len(q) + 1) // 10
    return float(q[-tenth] - q[tenth - 1])


def middle(q: np.ndarray) -> float:
    return float(q[len(q) // 2])
