"""Ranges that learn from their own misses, aimed at one weakness: too narrow for years, then too wide.

Study 2's ranges come from all earlier errors, so they answer a change of weather years late: they held 55 to 71%
of the outcomes while a shock was passing (fiscal 2019 to 2022) and 92 to 93% afterwards. Here each published level is
steered. Let U = F(outcome) be where an outcome fell in the forecast's own distribution. The q-quantile should be
read at the level t(q) for which U <= t(q) happens a share q of the time; t starts at q, and every outcome that
arrives moves it,

    t(q) <- t(q) + step (q - [U <= t(q) as published]),

the adaptive conformal rule of Gibbs and Candes (2021) with every level tracked by itself, in the space of U. No
assumption about the errors is needed for its promise, which is about the long run only: after T outcomes, at most d
of them on their way at a time, the share of U <= t(q) differs from q by at most

    (1 + step (d + 1)) / (step T).

With step 0.004, 800 outcomes and 130 on their way that is 0.48, so for this data the promise is empty and
only a simulation can say what the rule does (tests/test_arena_adapt.py, and the workshop's own table).
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from typing import Sequence

import numpy as np

from . import config

LEVELS = np.array(config.QUANTILES)
FINE = np.array(config.FINE)


@dataclass(frozen=True)
class Issued:
    """A forecast as a distribution: its quantiles at the FINE levels, the day it was made, and its outcome with the day that arrived."""
    day: dt.date
    fine: np.ndarray
    truth: float | None
    filed: dt.date | None


def place(fine: np.ndarray, truth: float) -> float:
    """U: the level at which the forecast's distribution reaches the outcome (0 or 1 beyond its outermost quantile)."""
    if truth < fine[0]:
        return 0.0
    if truth > fine[-1]:
        return 1.0
    below, upto = np.searchsorted(fine, truth, side="left"), np.searchsorted(fine, truth, side="right")
    if upto > below:                            # the outcome is a quantile, or sits on a flat stretch: the middle of it
        return float((FINE[below] + FINE[upto - 1]) / 2)
    gap = fine[below] - fine[below - 1]
    return float(FINE[below - 1] + (FINE[below] - FINE[below - 1]) * (truth - fine[below - 1]) / gap)


def read(fine: np.ndarray, levels: np.ndarray) -> np.ndarray:
    return np.interp(np.clip(levels, config.ADAPT_CLIP, 1 - config.ADAPT_CLIP), FINE, fine)


def steer(issued: Sequence[Issued], step: float = config.ADAPT_STEP) -> tuple[np.ndarray, np.ndarray]:
    """Forecasts in order of day -> (n, 19) published quantiles and the (n, 19) levels they were read at."""
    assert all(a.day <= b.day for a, b in zip(issued, issued[1:]))
    arrivals = sorted((k for k, f in enumerate(issued) if f.truth is not None and f.filed is not None),
                      key=lambda k: (issued[k].filed, k))
    t, at = LEVELS.copy(), 0
    used = np.empty((len(issued), len(LEVELS)))
    out = np.empty_like(used)
    for k, forecast in enumerate(issued):
        while at < len(arrivals) and issued[arrivals[at]].filed <= forecast.day:                    # type: ignore[operator]
            done = arrivals[at]
            u = place(issued[done].fine, float(issued[done].truth))                                 # type: ignore[arg-type]
            t = t + step * (LEVELS - (u <= used[done]))
            at += 1
        used[k] = t
        out[k] = np.sort(read(forecast.fine, t))
    return out, used


def promise(step: float, outcomes: int, on_their_way: int) -> float:
    return (1 + step * (on_their_way + 1)) / (step * outcomes)


def from_errors(centre: float, errors: np.ndarray) -> np.ndarray:
    """A simple rule's distribution at the FINE levels: its centre plus the empirical quantiles of its own past errors."""
    return centre + np.quantile(errors, FINE)

