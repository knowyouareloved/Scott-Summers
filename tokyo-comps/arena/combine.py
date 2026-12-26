"""Three ways to use several forecasts at once, from the plainest to the most careful.

equal    the mean of the experts' quantiles, level by level. No weight is estimated, which is why it is so hard to
         beat (the "forecast combination puzzle"): the other two have to earn their weights against it.
pool     a linear pool, sum_k w_k F_k, with the weights that would have given the lowest CRPS on the outcomes
         known by the day, pulled towards equal weights. For a mixture the CRPS is quadratic in w,
             CRPS(w) = sum_k w_k E|X_k - y| - 1/2 sum_jk w_j w_k E|X_j - X_k|,
         (Gneiting and Raftery 2007, the energy form), so the best weights solve a small quadratic programme on
         the simplex; with six experts every set of non-zero weights is tried and the solution is exact.
online   exponentiated gradient on the CRPS of the weighted mean of quantiles (Kivinen and Warmuth 1997;
         Cesa-Bianchi and Lugosi 2006). Outcomes arrive months later and many at once; `bound` says what
         that costs and tests/test_arena_combine.py checks it on sequences built to hurt.
"""
from __future__ import annotations

import itertools
import math
from typing import Sequence

import numpy as np

from . import config

LEVELS = np.array(config.QUANTILES)
_KNOTS = np.concatenate([[0.0], LEVELS, [1.0]])


def distances(quantiles: np.ndarray, truth: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(n, experts, 19) quantiles and (n,) outcomes -> mean E|X_k - y| (experts,) and mean E|X_j - X_k| (experts, experts)."""
    to_truth = np.abs(quantiles - truth[:, None, None]).mean(axis=(0, 2))
    experts = quantiles.shape[1]
    between = np.zeros((experts, experts))
    for j, k in itertools.combinations_with_replacement(range(experts), 2):
        between[j, k] = between[k, j] = float(np.mean(np.abs(quantiles[:, j, :, None] - quantiles[:, k, None, :])))
    return to_truth, between


def simplex_minimum(linear: np.ndarray, square: np.ndarray) -> np.ndarray:
    """The w >= 0, sum w = 1 that minimises linear.w + w' square w / 2 (convex on the simplex), by trying every support."""
    count, best, found = len(linear), math.inf, np.full(len(linear), 1 / len(linear))
    for size in range(1, count + 1):
        for support in itertools.combinations(range(count), size):
            at = list(support)
            system = np.ones((size + 1, size + 1))
            system[:size, :size], system[size, size] = square[np.ix_(at, at)], 0.0
            try:
                solved = np.linalg.solve(system, np.concatenate([-linear[at], [1.0]]))[:size]
            except np.linalg.LinAlgError:
                continue
            if np.any(solved < -1e-12):
                continue
            w = np.zeros(count)
            w[at] = np.maximum(solved, 0.0)
            w /= w.sum()
            value = float(linear @ w + 0.5 * w @ square @ w)
            if value < best - 1e-15:
                best, found = value, w
    return found


def pool_weights(quantiles: np.ndarray, truth: np.ndarray, years: int) -> np.ndarray:
    """CRPS-optimal weights, shrunk to equal ones by a penalty that fades as finished fiscal years accumulate."""
    experts = quantiles.shape[1]
    if not len(truth):
        return np.full(experts, 1 / experts)
    to_truth, between = distances(quantiles, truth)
    equal = np.full(experts, 1 / experts)
    penalty = config.POOL_SHRINK * float(to_truth @ equal - 0.5 * equal @ between @ equal) / max(years, 1)
    return simplex_minimum(to_truth - 2 * penalty * equal, 2 * penalty * np.eye(experts) - between)


def mix(quantiles: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """(experts, 19) quantiles -> the 19 quantiles of the weighted mixture; each expert is linear between its quantiles and ends
    one last step beyond its outer ones."""
    used = [k for k in range(len(weights)) if weights[k] > 1e-9]
    ends = np.stack([np.concatenate([[2 * q[0] - q[1]], q, [2 * q[-1] - q[-2]]]) for q in quantiles[used]])
    width = float(np.max(ends) - np.min(ends)) or 1.0
    ends = ends + 1e-10 * width * np.arange(ends.shape[1])                      # equal neighbours become a very steep step
    knots = np.unique(ends)
    height = np.zeros(len(knots))
    for k, q in zip(used, ends):
        height += weights[k] * np.interp(knots, q, _KNOTS, left=0.0, right=1.0)
    return np.interp(LEVELS, height, knots)


# ---------- online ----------

def linear_losses(quantiles: np.ndarray, weights: np.ndarray, truth: float) -> np.ndarray:
    """The gradient of the pooled forecast's CRPS by each weight. For any fixed weights v,
    CRPS(pooled by w) - CRPS(pooled by v) <= (w - v) . this, because the pinball loss is convex."""
    pooled = weights @ quantiles
    slope = np.where(truth < pooled, 1.0, 0.0) - LEVELS
    return 2 * np.mean(slope * quantiles, axis=1)


def capped(losses: np.ndarray, cap: float) -> tuple[np.ndarray, bool]:
    """Losses with the smallest at zero; an outcome whose losses spread wider than `cap` is scaled down to it (and counted)."""
    shifted = losses - np.min(losses)
    spread = float(np.max(shifted))
    return (shifted, False) if spread <= cap else (shifted * cap / spread, True)


def odds(total: np.ndarray, rate: float) -> np.ndarray:
    raw = np.exp(-rate * (total - np.min(total)))
    return raw / raw.sum()


def bound(experts: int, rate: float, cap: float, rounds: int, missing: int) -> float:
    """The most the online pool can lose, summed over `rounds`, against the best fixed weights chosen afterwards.

    Without delay exponential weights lose at most ln K / rate + rate cap^2 rounds / 8 (Hoeffding's lemma). An outcome
    that has not arrived when a forecast is made changes the weights by at most rate cap / 4 in total variation (Pinsker on
    an exponential tilt), hence the loss by at most rate cap^2 / 4; `missing` is the number of such pairs, summed over the rounds.
    """
    return math.log(experts) / rate + rate * cap ** 2 * (rounds / 8 + missing / 4)


def run_online(quantiles: np.ndarray, truth: np.ndarray, made: Sequence[int], arrives: Sequence[int], rate: float,
               cap: float) -> tuple[np.ndarray, dict[str, float]]:
    """(n, experts, 19) forecasts made at times `made`, outcomes arriving at `arrives` (never: a huge number) ->
    the weights each forecast was pooled with, and the regret so far with its bound.

    A forecast made at time t uses every outcome that arrived at or before t."""
    n, experts = quantiles.shape[:2]
    weights, total = np.zeros((n, experts)), np.zeros(experts)
    losses: dict[int, np.ndarray] = {}
    waiting = sorted(range(n), key=lambda k: (arrives[k], k))
    at, clipped, missing = 0, 0, 0
    last = max(made) if n else 0
    scored = [k for k in range(n) if arrives[k] <= last]
    for k in sorted(range(n), key=lambda k: (made[k], k)):
        while at < n and arrives[waiting[at]] <= made[k]:
            done = waiting[at]
            total += losses[done]
            at += 1
        weights[k] = odds(total, rate)
        if math.isfinite(truth[k]):
            losses[k], cut = capped(linear_losses(quantiles[k], weights[k], float(truth[k])), cap)
            clipped += cut
        else:
            losses[k] = np.zeros(experts)
    order = {k: slot for slot, k in enumerate(sorted(range(n), key=lambda k: (made[k], k)))}
    for k in scored:                            # earlier rounds whose outcome was still on its way when k was forecast
        missing += sum(1 for j in scored if order[j] < order[k] and arrives[j] > made[k])
    facts = {"rounds": float(len(scored)), "clipped": float(clipped), "missing": float(missing),
             "bound": bound(experts, rate, cap, len(scored), missing) if scored else 0.0}
    if scored:
        paid = sum(float(weights[k] @ losses[k]) for k in scored)
        facts["regret"] = paid - float(np.min(np.sum([losses[k] for k in scored], axis=0)))
    return weights, facts
