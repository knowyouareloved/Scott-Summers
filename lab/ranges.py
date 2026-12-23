"""The range layer every method shares: a point becomes 19 quantiles through the method's own past errors.

docs/RESEARCH.md, section 5. At an origin the pool is the errors (truth - point) of the forecasts
the same method actually made at earlier origins, each with what was known then, whose truth
had been filed by the day of the new forecast. Nothing about the shape of the errors is assumed.

For a level q above one half the quantile is the point plus the k-th smallest error with
k = ceil((n + 1) q); below one half, k = floor((n + 1) q). Those are the order statistics for
which "at most a share q (at least a share q) of exchangeable errors falls below" holds, so a
q10-to-q90 range covers at least 80% if past and future errors are exchangeable (they are not
quite: companies share a year; the paper measures what that costs). The middle quantile is the
point itself, so a method stays its own idea, and a lower quantile is never above the point nor
an upper one below it: a method that is biased pays for it in the score instead of producing
quantiles that cross.
"""
from __future__ import annotations

import numpy as np

from . import config

_TWENTIETHS = tuple(int(round(q * 20)) for q in config.QUANTILES)      # 1 ... 19


def from_errors(point: float, errors: np.ndarray) -> np.ndarray | None:
    """`errors` in ascending order -> the 19 quantiles, or None when there are too few errors for a range."""
    n = len(errors)
    if n < config.MIN_ERRORS:
        return None
    out = np.empty(len(_TWENTIETHS))
    for slot, twentieth in enumerate(_TWENTIETHS):
        if twentieth == 10:
            out[slot] = point
        elif twentieth < 10:
            k = ((n + 1) * twentieth) // 20                             # floor((n + 1) q)
            if k < 1:
                return None
            out[slot] = min(point, point + errors[k - 1])
        else:
            k = -((-(n + 1) * twentieth) // 20)                         # ceil((n + 1) q)
            if k > n:
                return None
            out[slot] = max(point, point + errors[k - 1])
    return out


def monotone(quantiles: np.ndarray) -> np.ndarray:
    """A method's native quantiles in ascending order (quantile regression lines can cross)."""
    return np.sort(quantiles)
