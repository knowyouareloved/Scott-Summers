"""The test on companies nobody here has looked at (docs/UNSEEN.md, sections 3 and 5): two claims, one table by groups, one opening.

    forecasts     one row per company-year, figure and entrant: the 19 quantiles, the outcome, year, industry, group and size of the company
    `claim`       mean over the fiscal years of the yearly mean z, all years of an industry moving together
    `groups`      the same by size, industry, year and the rest, without a verdict

The statement is about THESE years. The years are not a sample here: they are the ones the models were built on. Reading the sealed companies' figures is
market/seal.py's business; nothing in this file opens anything. No clock, no random number.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any, Sequence

import numpy as np
import pandas as pd
from scipy import stats

from arena import sequential as sq

LEVELS = np.arange(1, 20) / 20.0
QCOLS = [f"q{5 * k:02d}" for k in range(1, 20)]
NEEDED = ("year", "code", "industry", "target", "entrant", "truth", *QCOLS)
LEVEL = 0.025                                   # two-sided, each claim: 1 in 20 for both together
CLAIMS = (("U1", "O", "hier", "rest"), ("U2", "R", "hier", "share"))
YEARS = tuple(range(2019, 2026))
MIN_INDUSTRIES = 15
HOLDS, OTHER, CANNOT_TELL, TOO_FEW = "also_holds", "other_way", "cannot_tell", "too_few"


@dataclass(frozen=True)
class Found:
    n: int                      # company-years
    companies: int
    years: int
    industries: int
    mean_z: float               # mean over years of the yearly mean, every year the same weight
    low: float
    high: float
    a_closer: float             # share of company-years
    crps_a: float
    crps_b: float
    held_a: float               # share inside A's 80% range


def pairs(forecasts: pd.DataFrame, target: str, a: str, b: str) -> pd.DataFrame:
    """The company-years for which both sides made a forecast and the outcome is known: crps of each, z, and whether A's 80% range held."""
    missing = [c for c in NEEDED if c not in forecasts]
    if missing:
        raise ValueError("columns missing: " + ", ".join(missing))
    t = forecasts[(forecasts.target == target) & forecasts.entrant.isin([a, b])]
    key = ["year", "code"]
    if t.duplicated([*key, "entrant"]).any():
        raise ValueError("a company-year is forecast twice by the same entrant")
    values = t[[*QCOLS, "truth"]].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (np.diff(values[:, :-1], axis=1) < 0).any():
        raise ValueError("quantiles or outcomes are missing or not in order")
    t = t.assign(crps=sq.crps(values[:, :-1], LEVELS, values[:, -1]), held=(values[:, 1] <= values[:, -1]) & (values[:, -1] <= values[:, 17]))
    one, two = t[t.entrant == a].set_index(key), t[t.entrant == b].set_index(key)
    both = one.join(two[["crps", "truth"]], rsuffix="_b", how="inner")
    if not np.array_equal(both.truth, both.truth_b):
        raise ValueError("the two sides were scored on different outcomes")
    return both.assign(z=sq.relative_score(both.crps.to_numpy(), both.crps_b.to_numpy())).reset_index()


def over_the_years(p: pd.DataFrame, level: float = LEVEL) -> Found:
    count, middle = p.groupby("year").z.transform("size"), p.groupby("year").z.transform("mean")
    years = p.year.nunique()
    mean = float(p.groupby("year").z.mean().mean())
    pull = ((p.z - middle) / (years * count)).groupby(p.industry).sum()          # what each industry adds to the mean, all its years together
    g = len(pull)
    if g < 2:
        raise ValueError("one industry says nothing about the scatter between industries")
    half = float(stats.t.ppf(1 - level / 2, g - 1)) * math.sqrt(float((pull ** 2).sum()) * g / (g - 1))
    by_year = p.groupby("year")
    return Found(len(p), p.code.nunique(), years, g, mean, mean - half, mean + half, float((p.z > 0).mean()), float(by_year.crps.mean().mean()),
                 float(by_year.crps_b.mean().mean()), float(p.held.mean()))


def verdict(f: Found, years: Sequence[int] = YEARS) -> str:
    if f.industries < MIN_INDUSTRIES or f.years < len(years):
        return TOO_FEW
    if f.low > 0 and f.crps_a < f.crps_b:
        return HOLDS
    if f.high < 0 and f.crps_b < f.crps_a:
        return OTHER
    return CANNOT_TELL


def groups(p: pd.DataFrame, columns: Sequence[str]) -> list[dict[str, Any]]:
    """Per value of each column: how many, mean z, who was closer, both CRPS, and how often A's range held. Description, no interval."""
    return [{"by": c, "group": str(name), "n": len(part), "companies": int(part.code.nunique()), "mean_z": round(float(part.z.mean()), 4),
             "a_closer": round(float((part.z > 0).mean()), 3), "crps_a": round(float(part.crps.mean()), 5), "crps_b": round(float(part.crps_b.mean()), 5),
             "held_a": round(float(part.held.mean()), 3)} for c in columns for name, part in p.groupby(c)]


def report(forecasts: pd.DataFrame, columns: Sequence[str] = ("year", "industry")) -> dict[str, Any]:
    out = []
    for name, target, a, b in CLAIMS:
        p = pairs(forecasts[forecasts.year.isin(YEARS)], target, a, b)
        f = over_the_years(p)
        out.append({"id": name, "target": target, "a": a, "b": b, "verdict": verdict(f), **asdict(f), "groups": groups(p, columns)})
    return {"schema": "tokyo-comps/unseen-results@1", "years": list(YEARS), "claims": out}
