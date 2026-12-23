"""qreg: pooled linear quantile regression, one line per quantile, fitted by linear programming.

A candidate from docs/RESEARCH.md, section 5: the range may depend on the state a company is in
(wider after a weak year), which a pool of past errors cannot express. One regression for all
companies, per target and horizon, on

    1, the last value of the target, the sector's median of the target so far

fitted on every (company, year) pair of the panel as it stood: features from the years up to
s, response h years later. The loss is the pinball loss, minimised exactly as a linear
programme (variables: coefficients, and the positive and negative parts of each residual).

Known weakness, stated before any result: a tail quantile needs far more than a few hundred
rows, and nineteen separate lines can cross. Crossing is undone by sorting; the weakness stays.
"""
from __future__ import annotations

from typing import Sequence

import numpy as np
from scipy.optimize import linprog

from . import config
from .methods import Forecast, Snapshot

_fitted: list[tuple[Snapshot, dict[int, tuple[np.ndarray, dict[str, np.ndarray]] | None]]] = []


def quantile_line(design: np.ndarray, response: np.ndarray, level: float) -> np.ndarray:
    """argmin over b of the pinball loss of response - design @ b at `level`.

    Solved through the dual programme, which is small: one variable d[i] in [0, 1] per row,
    maximise response . d subject to design' d = (1 - level) design' 1. The coefficients are the
    multipliers of those constraints. (The primal has two variables per row and is seven times
    slower; tests/test_lab_qreg.py checks the two against each other.) HiGHS dual simplex, one
    thread: the same input gives the same line.
    """
    solved = linprog(-response, A_eq=design.T, b_eq=(1 - level) * design.sum(axis=0), bounds=(0, 1), method="highs-ds")
    if not solved.success:
        raise ValueError(f"quantile regression did not solve: {solved.message}")
    return -np.asarray(solved.eqlin.marginals)


def _sector_median(snapshot: Snapshot, sector: str, up_to: int) -> float:
    values = np.concatenate([s.values[s.cohorts <= up_to] for s in snapshot.group(sector)] or [np.array([])])
    return float(np.median(values)) if len(values) else 0.0


def _rows(snapshot: Snapshot, horizon: int) -> tuple[np.ndarray, np.ndarray, dict[tuple[str, int], float]]:
    """Training rows from the panel's own past: features at year s, the target `horizon` years later."""
    cumulative = snapshot.target == "G"
    medians: dict[tuple[str, int], float] = {}
    design, response = [], []
    for code in sorted(snapshot.series):
        s = snapshot.series[code]
        at = {int(c): float(v) for c, v in zip(s.cohorts, s.values)}
        for cohort in at:
            ahead = [at.get(cohort + k) for k in range(1, horizon + 1)]
            if any(value is None for value in ahead):
                continue
            key = (s.sector, cohort)
            if key not in medians:
                medians[key] = _sector_median(snapshot, s.sector, cohort)
            design.append([1.0, at[cohort], medians[key]])
            response.append(sum(ahead) if cumulative else ahead[-1])        # type: ignore[arg-type]
    return np.array(design), np.array(response), medians


def _fit(snapshot: Snapshot) -> dict[int, tuple[np.ndarray, dict[str, np.ndarray]] | None]:
    """Per horizon: the coefficients of the 19 lines, or None when there are too few rows."""
    if _fitted and _fitted[0][0] is snapshot:
        return _fitted[0][1]
    lines: dict[int, tuple[np.ndarray, dict[str, np.ndarray]] | None] = {}
    for horizon in config.HORIZONS:
        design, response, _ = _rows(snapshot, horizon)
        if len(response) < config.QREG_MIN_ROWS:
            lines[horizon] = None
            continue
        scale = np.maximum(np.abs(design).max(axis=0), 1e-12)                # columns on one scale for the solver
        coefficients = np.stack([quantile_line(design / scale, response, level) / scale for level in config.QUANTILES])
        lines[horizon] = (coefficients, {})
    _fitted[:] = [(snapshot, lines)]
    return lines


def _features(snapshot: Snapshot, code: str) -> np.ndarray:
    s = snapshot.series[code]
    return np.array([1.0, float(s.values[-1]), _sector_median(snapshot, s.sector, int(s.cohorts[-1]))])


def native(snapshot: Snapshot, codes: Sequence[str]) -> dict[tuple[str, int], np.ndarray]:
    """The 19 fitted quantiles per company and horizon, sorted so that they do not cross."""
    lines = _fit(snapshot)
    out = {}
    for horizon, fitted in lines.items():
        if fitted is None:
            continue
        for code in codes:
            out[(code, horizon)] = np.sort(fitted[0] @ _features(snapshot, code))
    return out


def median(snapshot: Snapshot, codes: Sequence[str]) -> Forecast:
    """The point forecast: the median line. Where it has too few rows there is no number (scored as "no change")."""
    middle = len(config.QUANTILES) // 2
    return {key: float(quantiles[middle]) for key, quantiles in native(snapshot, codes).items()}
