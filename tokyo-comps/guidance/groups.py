"""When does a forecaster know that it does not know? Its ranges, held or not, group by group.

A range of 80% can hold 80% on average and be wrong for every group. The groups are named here, before any table was made:
year, industry, size, loss-makers, the month the year ends, and how wide the forecast itself is. No test is made
of them (there are about forty groups): the table says how many company-years each rests on and leaves the judgement open.
"""
from __future__ import annotations

from typing import Any, Sequence

import numpy as np
from scipy import stats

from arena.cases import Case

from .together import FINE

_AT = {level: int(round(200 * level)) - 1 for level in (0.1, 0.25, 0.5, 0.75, 0.9)}


def width(margin: np.ndarray) -> float:
    return float(margin[_AT[0.9]] - margin[_AT[0.1]])


def middle(margin: np.ndarray) -> float:
    return float(margin[_AT[0.5]])


def _thirds(values: np.ndarray, years: np.ndarray, names: tuple[str, str, str]) -> list[str]:
    """Which third of its own fiscal year each value is in."""
    out = [""] * len(values)
    for year in np.unique(years):
        at = np.flatnonzero(years == year)
        order = np.argsort(np.argsort(values[at], kind="stable"), kind="stable")
        for k, place in zip(at, order):
            out[k] = names[int(3 * place // len(at))]
    return out


def labels(cases: Sequence[Case], margins: Sequence[np.ndarray]) -> dict[str, list[str]]:
    years = np.array([c.cohort for c in cases])
    out = {"fiscal year": [str(c.cohort) for c in cases], "industry": [c.sector for c in cases],
           "size, by last year's sales": _thirds(np.array([c.scale for c in cases]), years, ("smallest third", "middle third", "largest third")),
           "year ends in": ["March" if c.fy_end.month == 3 else "another month" for c in cases],
           "width of the range": _thirds(np.array([width(m) for m in margins]), years, ("narrowest third", "middle third", "widest third"))}
    if cases and cases[0].target == "O":
        out["first half"] = ["operating loss" if c.ytd < 0 else "operating profit" for c in cases]
    return out


def table(cases: Sequence[Case], margins: Sequence[np.ndarray]) -> dict[str, Any]:
    truth = np.array([c.truth for c in cases], dtype=float)
    cube = np.stack(list(margins))
    held = {name: (truth >= cube[:, _AT[lo]]) & (truth <= cube[:, _AT[hi]]) for name, lo, hi in (("held50", 0.25, 0.75), ("held80", 0.1, 0.9))}
    above = truth > cube[:, _AT[0.5]]
    miss, wide = np.abs(truth - cube[:, _AT[0.5]]), np.array([width(m) for m in margins])

    def row(at: np.ndarray) -> dict[str, float]:
        return {"n": float(at.sum()), "held50": float(np.mean(held["held50"][at])), "held80": float(np.mean(held["held80"][at])),
                "above_the_middle": float(np.mean(above[at])), "typical_miss": float(np.median(miss[at])), "typical_width": float(np.median(wide[at]))}

    out: dict[str, Any] = {"all": row(np.ones(len(cases), dtype=bool)), "groups": {}}
    for kind, names in labels(cases, margins).items():
        named = np.array(names)
        out["groups"][kind] = {name: row(named == name) for name in sorted(set(names))}
    out["rank_correlation_of_width_and_miss"] = float(stats.spearmanr(wide, miss).statistic) if np.ptp(wide) > 0 else None
    assert len(FINE) == cube.shape[1]
    return out
