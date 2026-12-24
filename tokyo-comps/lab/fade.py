"""fade: the model of the earlier study (research/forecast/model.py), run unchanged as one more candidate.

A company's own level, partly pooled to its sector, a fade towards it at one rate for all, a
shock every company shares each year, fat tails; fitted by Gibbs sampling. docs/FORECASTS.md
describes and tests it. Here it only gets its input the way this study requires: the panel as
it stood on the origin's day.

The sampler wants a rectangle: each company's latest unbroken run of years, right-aligned (the
last column is each company's latest year, as in the earlier study, so "the same year" is
shared only roughly). A company whose latest observation is not the year it has just reported
gets no number from this method and is scored as "no change" under its name.

Random numbers: the seed is a function of the data handed in (and of nothing else), so the same
panel gives the same draws on any day, and a forecast cannot depend on when it was computed.
"""
from __future__ import annotations

import zlib
from typing import Sequence

import numpy as np

from research.forecast import model
from research.forecast.panel import PRIORS

from . import config
from .methods import Forecast, Snapshot

_drawn: list[tuple[Snapshot, dict[tuple[str, int], np.ndarray]]] = []


def _prior(target: str) -> model.Prior:
    return PRIORS["sales_growth"] if target == "G" else model.Prior(**config.FADE_PRIOR_M)


def _matrix(snapshot: Snapshot) -> tuple[list[str], np.ndarray, np.ndarray]:
    """-> codes, x (companies x years, NaN before a run starts), sector index."""
    runs: dict[str, np.ndarray] = {}
    for code in sorted(snapshot.series):
        s = snapshot.series[code]
        start = len(s.values) - 1
        while start > 0 and s.cohorts[start] - s.cohorts[start - 1] == 1:
            start -= 1
        run = s.values[max(start, len(s.values) - config.FADE_YEARS):]
        if len(run) >= 2:
            runs[code] = run
    codes = sorted(runs, key=lambda code: (snapshot.series[code].sector, code))
    groups = sorted({snapshot.series[code].sector for code in codes})
    width = max((len(run) for run in runs.values()), default=0)
    x = np.full((len(codes), width), np.nan)
    for row, code in enumerate(codes):
        x[row, width - len(runs[code]):] = runs[code]
    return codes, x, np.array([groups.index(snapshot.series[code].sector) for code in codes], dtype=int)


def draws(snapshot: Snapshot) -> dict[tuple[str, int], np.ndarray]:
    """(company, horizon) -> posterior draws of the target, for every company the sampler could take."""
    if _drawn and _drawn[0][0] is snapshot:
        return _drawn[0][1]
    codes, x, sector = _matrix(snapshot)
    out: dict[tuple[str, int], np.ndarray] = {}
    if len(codes) >= 2 and x.shape[1] >= 2:
        seed = [config.SEED, "GM".index(snapshot.target), zlib.crc32(np.nan_to_num(x, nan=-9.0).tobytes())]
        rng = np.random.default_rng(seed)
        fit = model.fit(np.repeat(x[None], config.FADE_CHAINS, 0), sector, [_prior(snapshot.target)] * config.FADE_CHAINS, rng,
                        draws=config.FADE_KEEP, burn=config.FADE_BURN)
        future = model.paths(fit, max(config.HORIZONS), rng)                      # (draws, chains, companies, years ahead)
        future = future.reshape(-1, len(codes), future.shape[-1])
        for column, code in enumerate(codes):
            for h in config.HORIZONS:
                path = future[:, column, :h]
                out[(code, h)] = path.sum(axis=1) if snapshot.target == "G" else path[:, -1]
    _drawn[:] = [(snapshot, out)]
    return out


def _usable(snapshot: Snapshot, code: str) -> bool:
    return int(snapshot.series[code].cohorts[-1]) == snapshot.base[code]


def native(snapshot: Snapshot, codes: Sequence[str]) -> dict[tuple[str, int], np.ndarray]:
    """The 19 quantiles of the posterior predictive draws."""
    drawn = draws(snapshot)
    return {(code, h): np.quantile(drawn[(code, h)], config.QUANTILES) for code in codes for h in config.HORIZONS
            if (code, h) in drawn and _usable(snapshot, code)}


def median(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    drawn = draws(snapshot)
    return {(code, h): float(np.median(drawn[(code, h)])) for code in codes for h in config.HORIZONS
            if (code, h) in drawn and _usable(snapshot, code)}
