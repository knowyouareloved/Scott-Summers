"""How the record is read as outcomes arrive: evidence that may be looked at after any year.

docs/ARENA.md, Part I, section 6. The one idea: **the unit is the fiscal year, not the company.** All companies
of a year share its luck (a slump, a rebound, a jump of the yen), so a hundred companies that agree in one year
are close to one observation, not a hundred. The evidence therefore moves once a year, when the year is closed.

1. Per company, the relative score  z = (reference's CRPS - entrant's CRPS) / (their sum),  in [-1, 1], above zero
   where the entrant came closer. One company can never outweigh the rest, whatever its size or its accident.
2. Per closed year, x = the mean of z over the companies scored.
3. Null hypothesis: x scatters around zero (or below) from year to year. Alternative: around theta times its own
   year-to-year spread, theta one of THETAS. Model of the scatter: normal, same spread every year, years independent.
4. The spread is not known. It is learned from how far the seven years of the workshop lay FROM THEIR OWN MEAN; that
   mean itself, which everybody has seen, is not used. The spread is integrated out with the scale-invariant
   weight 1/s, so no value of it has to be believed; the workshop's scatter is widened by INFLATE first, because a
   comparison that was noticed for looking clear in the past also looks steadier in the past than it is.
5. evidence = likelihood of what the closed years showed under the alternative / under the null, averaged over THETAS.

Without step 4's widening this ratio is a martingale under the null for every true spread, so the chance that it EVER
reaches 20 is at most 1 in 20, however often one looks and whenever one stops (Ville's inequality; the family
of tests is known as e-values or testing by betting). What holds when the model of step 3 is wrong is not a theorem
but a measurement: arena/sequential_power.py, whose output is committed beside the record.

numpy only; no clock, no file, no random number.
"""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np

THETAS = (0.5, 1.0, 1.5, 2.0, 2.5)      # sizes of a real edge, in units of the year-to-year spread; equal weights
INFLATE = 1.25                          # the workshop's scatter counts as this many times wider than it was
NEEDED = 20.0                           # evidence at which the primary claim is called shown (1 in 20)
_LOG_S = np.linspace(-4.0, 4.0, 1601)   # log of the spread, relative to the workshop's


def crps(quantiles: np.ndarray, levels: np.ndarray, truth: np.ndarray) -> np.ndarray:
    """Study 2's score: twice the mean pinball loss over the quantile levels. (n, k) quantiles, (n,) truths -> (n,)."""
    gap = np.asarray(truth, dtype=float)[:, None] - np.asarray(quantiles, dtype=float)
    return 2.0 * np.maximum(levels * gap, (levels - 1.0) * gap).mean(axis=1)


def relative_score(entrant: np.ndarray, reference: np.ndarray) -> np.ndarray:
    """(reference - entrant) / (reference + entrant), 0 where both are exactly right."""
    entrant, reference = np.asarray(entrant, dtype=float), np.asarray(reference, dtype=float)
    total = entrant + reference
    return np.divide(reference - entrant, total, out=np.zeros_like(total), where=total > 0)


def scatter(past: Sequence[float]) -> tuple[float, int]:
    """(sum of squared distances from the past years' own mean, degrees of freedom)."""
    x = np.asarray(past, dtype=float)
    if len(x) < 4:
        raise ValueError("the scatter of fewer than four past years says nothing")
    return float(((x - x.mean()) ** 2).sum()), len(x) - 1


def log_evidence(years: Sequence[float], past: Sequence[float], inflate: float = INFLATE,
                 thetas: Sequence[float] = THETAS) -> float:
    """Natural log of the evidence that the entrant is ahead, after the closed `years`; 0 (no evidence) before the first."""
    x = np.asarray(years, dtype=float)
    if len(x) == 0:
        return 0.0
    ss, df = scatter(past)
    if ss <= 0:
        raise ValueError("the past years do not scatter at all")
    ss *= inflate ** 2
    s = np.exp(_LOG_S) * math.sqrt(ss / df)
    base = -(df + len(x)) * np.log(s) - (ss + float((x ** 2).sum())) / (2.0 * s * s)
    base -= base.max()
    log_null = _log_sum(base)
    parts = [_log_sum(base + theta * float(x.sum()) / s - len(x) * theta * theta / 2.0) - log_null for theta in thetas]
    return _log_sum(np.array(parts)) - math.log(len(parts))


def evidence(years: Sequence[float], past: Sequence[float]) -> float:
    """The evidence for "the entrant is ahead": 1 = none either way, 20 = needed."""
    return math.exp(log_evidence(years, past))


def evidence_against(years: Sequence[float], past: Sequence[float]) -> float:
    """The same for "the reference is ahead"."""
    return evidence([-x for x in years], [-x for x in past])


def _log_sum(values: np.ndarray) -> float:
    top = float(values.max())
    return top + math.log(float(np.exp(values - top).sum()))
