"""Would these forecasts have been any good? Pretend to stand in the past.

Rolling origin: with five years of data, learn from years 1-3 and forecast year
4, then learn from years 1-4 and forecast year 5. Everything is re-estimated
each time, so no forecast has seen its own outcome.

(One leak stays: a five-year table shows old years as restated today, not as
first published. Only filings from past years would cure that.)

The competitors, all as full distributions with the same fat tails and the
same common shocks as the model:

    no_change      next year's ROE is this year's ROE; sales and equity stay
                   where they are. The random walk, and THE benchmark:
                   beating it is known to be hard.
    repeat_change  last year's change happens again (growth stays what it was)
    sector_mean    everybody is an average member of the sector
    fade           the model: part of the way back to a level of one's own
"""
from __future__ import annotations

from typing import Any

import numpy as np

from . import score
from .model import Fit, Prior, fit, paths
from .panel import GROWTH, changes

METHODS = ("no_change", "repeat_change", "sector_mean", "fade")
BENCHMARK = "no_change"
FIRST_ORIGIN = 3        # years of data the first forecast may learn from


def forecast_draws(method: str, x: np.ndarray, sector: np.ndarray, priors: list[Prior], growth: bool,
                   rng: np.random.Generator, horizon: int = 1, **kw: Any) -> tuple[np.ndarray, Fit]:
    """(D, R, N, horizon) draws of the variable itself. x is (R, N, T)."""
    if method == "fade":
        f = fit(x, sector, priors, rng, **kw)
        return paths(f, horizon, rng), f
    if method == "sector_mean":
        f = fit(x, sector, priors, rng, phi=0.0, levels="sector", **kw)
        return paths(f, horizon, rng), f
    # The other two say that some series only moves by news around zero:
    #   growth itself, or the change in ROE       -> no change
    #   the change of the growth, or of the change -> last year's change repeats
    order = (0 if growth else 1) + (method == "repeat_change")
    news = x
    for _ in range(order):
        news = changes(news)
    f = fit(_fill(news), sector, priors, rng, phi=0.0, levels="zero", **kw)
    step = paths(f, horizon, rng)
    if order == 0:
        return step, f
    if order == 1:
        return x[None, ..., -1:] + np.cumsum(step, axis=-1), f
    slope = changes(x)[None, ..., -1:]
    return x[None, ..., -1:] + np.cumsum(slope + np.cumsum(step, axis=-1), axis=-1), f


def _fill(news: np.ndarray) -> np.ndarray:
    """A company with too short a run has no change to learn from. Zero is what
    'no news' means, and it keeps the company in the table."""
    if news.shape[-1] == 0:
        raise ValueError("not enough years to difference")
    out = news.copy()
    last = out[..., -1]
    last[np.isnan(last)] = 0.0
    return out


def origins(T: int, growth: bool, horizon: int = 1) -> list[int]:
    """Column counts to learn from. A growth panel has one column fewer than
    the years it was made from."""
    years = T + growth
    return [y - growth for y in range(FIRST_ORIGIN, years - horizon + 1)]


def run(x: np.ndarray, sector: np.ndarray, priors: list[Prior], growth: bool, seed: int,
        methods: tuple[str, ...] = METHODS, horizon: int = 1, chains: int = 1, **kw: Any) -> dict[str, Any]:
    """Score every method at every origin. x is (R, N, T); results are arrays
    (R, N, origins), NaN where a company wasn't there yet. With chains > 1
    every fit runs that many times side by side and the draws are put together."""
    R, N, T = x.shape
    cuts = origins(T, growth, horizon)
    out = {m: {"crps": np.full((R, N, len(cuts)), np.nan), "median": np.full((R, N, len(cuts)), np.nan),
               "pit": np.full((R, N, len(cuts)), np.nan),
               "covered": np.full((len(score.LEVELS), R, N, len(cuts)), np.nan),
               "pinball": np.full((len(score.QUANTILES), R, N, len(cuts)), np.nan)} for m in methods}
    actual = np.full((R, N, len(cuts)), np.nan)
    for j, cut in enumerate(cuts):
        # who has enough of a past at this origin (the same for all R)
        need = 1 if growth else 2
        have = np.flatnonzero((~np.isnan(x[0, :, :cut])).sum(axis=1) >= need)
        past, y = x[:, have, :cut], x[:, have, cut - 1 + horizon]
        actual[:, have, j] = y
        _, sec = np.unique(sector[have], return_inverse=True)
        for m in methods:
            rng = np.random.default_rng([seed, j, METHODS.index(m)])
            draws, _ = forecast_draws(m, np.repeat(past, chains, 0), sec, [p for p in priors for _ in range(chains)],
                                      growth, rng, horizon, **kw)
            d = draws[..., -1].reshape(len(draws), R, chains, len(have)).swapaxes(1, 2).reshape(-1, R, len(have))
            res = out[m]
            res["crps"][:, have, j] = score.crps(d, y)
            res["median"][:, have, j] = np.median(d, axis=0)
            res["pit"][:, have, j] = score.pit(d, y)
            res["covered"][:, :, have, j] = score.covered(d, y)
            res["pinball"][:, :, have, j] = score.pinball(d, y)
    return {"methods": out, "actual": actual, "cuts": cuts}


def verdict(model: np.ndarray, benchmark: np.ndarray, interval: tuple[float, float]) -> str:
    """Decided before seeing data. "better" needs both: a company-clustered 95%
    range above zero, and a gain in every single forecast year."""
    by_year = score.skill(model, benchmark, axis=0)
    if interval[0] > 0 and (by_year > 0).all():
        return "better"
    if interval[1] < 0 and (by_year < 0).all():
        return "worse"
    return "no_clear_difference"


def summarise(result: dict[str, Any], seed: int, problem: int = 0) -> dict[str, Any]:
    """One problem's scores as plain numbers, against the benchmark."""
    rng = np.random.default_rng([seed, 99])
    bench = result["methods"][BENCHMARK]["crps"][problem]
    out: dict[str, Any] = {"forecasts": int((~np.isnan(bench)).sum()),
                           "companies": int((~np.isnan(bench)).any(axis=1).sum()),
                           "forecast_years": len(result["cuts"]), "methods": {}}
    y = result["actual"][problem]
    for m, r in result["methods"].items():
        c = r["crps"][problem]
        row = {"crps": float(np.nanmean(c)),
               "mean_absolute_error": float(np.nanmean(np.abs(r["median"][problem] - y))),
               "coverage": {str(int(100 * lv)): float(np.nanmean(r["covered"][k, problem]))
                            for k, lv in enumerate(score.LEVELS)},
               "pinball": {str(q): float(np.nanmean(r["pinball"][k, problem]))
                           for k, q in enumerate(score.QUANTILES)}}
        if m != BENCHMARK:
            ci = score.skill_interval(c, bench, rng)
            row |= {"skill": float(score.skill(c, bench)), "skill_range": list(ci),
                    "skill_by_year": [float(v) for v in score.skill(c, bench, axis=0)],
                    "companies_better": float(np.mean(np.nansum(c, 1) < np.nansum(bench, 1))),
                    "verdict": verdict(c, bench, ci)}
        out["methods"][m] = row
    return out
