"""The test on companies nobody here has looked at (docs/UNSEEN.md, sections 3 and 5): two claims, one table by groups, one opening.

    forecasts     one row per company-year, figure and entrant: the 19 quantiles, the outcome, year, industry, group and size of the company
    `claim`       mean over the fiscal years of the yearly mean z, all years of an industry moving together
    `groups`      the same by size, industry, year and the rest, without a verdict

The statement is about THESE years. The years are not a sample here: they are the ones the models were built on. Reading the sealed companies' figures is
market/seal.py's business, and guidance/opening.py is the one command that does both; nothing in this file opens anything. No clock, no random number.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any, Collection, Sequence

import numpy as np
import pandas as pd
from scipy import stats

from arena import sequential as sq

LEVELS = np.arange(1, 20) / 20.0
QCOLS = [f"q{5 * k:02d}" for k in range(1, 20)]
NEEDED = ("year", "code", "fy_end", "industry", "target", "entrant", "last_sales", "first_half_loss", "industry_we_have", "truth", *QCOLS)
LEVEL = 0.025                                   # two-sided, each claim: 1 in 20 for both together
CLAIMS = (("U1", "O", "hier", "rest"), ("U2", "R", "hier", "share"))
# each against `hier`, and only if the claim before it came out: its share of the chance of error is then passed on (docs/UNSEEN.md, "Decided on 28 December 2026")
NEW_CLAIMS = (("N1", "O", "new", "hier", "U1"), ("N2", "R", "new", "hier", "U2"))
SHOWN = (("R", "share", "rest"),)               # printed without a claim
GROUPS = ("size", "industry", "year", "first_half_loss", "industry_we_have")
THIRDS = ("smallest third", "middle third", "largest third")
YEARS = tuple(range(2019, 2026))
MIN_INDUSTRIES = 15
HOLDS, OTHER, CANNOT_TELL, TOO_FEW = "also_holds", "other_way", "cannot_tell", "too_few"
BETTER, WORSE, NOT_TESTED = "new_is_better", "new_is_worse", "not_tested"


@dataclass(frozen=True)
class Found:
    n: int                      # company-years
    companies: int
    years: int
    industries: int
    mean_z: float               # mean over years of the yearly mean, every year the same weight
    low: float | None           # None where all companies are of one industry: it says nothing about the scatter between industries
    high: float | None
    a_closer: float             # share of company-years
    crps_a: float
    crps_b: float
    held_a: float               # share inside A's 80% range
    held_b: float


def pairs(forecasts: pd.DataFrame, target: str, a: str, b: str) -> pd.DataFrame:
    """The company-years for which both sides made a forecast and the outcome is known: crps of each, z, whether the 80% ranges held, and the
    company's size: which third of last year's sales it is in, among those of the same fiscal year."""
    missing = [c for c in NEEDED if c not in forecasts]
    if missing:
        raise ValueError("columns missing: " + ", ".join(missing))
    t = forecasts[(forecasts.target == target) & forecasts.entrant.isin([a, b])]
    key = ["year", "code", "fy_end"]            # two years of a company can end in one fiscal year, when it moves its closing day
    if t.duplicated([*key, "entrant"]).any():
        raise ValueError("a company-year is forecast twice by the same entrant")
    values = t[[*QCOLS, "truth"]].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (np.diff(values[:, :-1], axis=1) < 0).any():
        raise ValueError("quantiles or outcomes are missing or not in order")
    t = t.assign(crps=sq.crps(values[:, :-1], LEVELS, values[:, -1]), held=(values[:, 1] <= values[:, -1]) & (values[:, -1] <= values[:, 17]))
    one, two = t[t.entrant == a].set_index(key), t[t.entrant == b].set_index(key)
    both = one.join(two[["crps", "truth", "held"]], rsuffix="_b", how="inner")
    if not np.array_equal(both.truth, both.truth_b):
        raise ValueError("the two sides were scored on different outcomes")
    both = both.assign(z=sq.relative_score(both.crps.to_numpy(), both.crps_b.to_numpy())).reset_index().sort_values([*key], kind="stable", ignore_index=True)
    return both.assign(size=thirds(both))


def thirds(p: pd.DataFrame) -> pd.Series:
    """Last year's sales, cut into three equal groups within each fiscal year. Of equal sales the lower code comes first."""
    by_year = p.groupby("year").last_sales
    place = (by_year.rank(method="first") - 1) * 3 // by_year.transform("size")
    return place.map(dict(enumerate(THIRDS)))


def over_the_years(p: pd.DataFrame, level: float = LEVEL) -> Found:
    count, middle = p.groupby("year").z.transform("size"), p.groupby("year").z.transform("mean")
    years = p.year.nunique()
    mean = float(p.groupby("year").z.mean().mean())
    pull = ((p.z - middle) / (years * count)).groupby(p.industry).sum()          # what each industry adds to the mean, all its years together
    g = len(pull)
    half = math.nan if g < 2 else float(stats.t.ppf(1 - level / 2, g - 1)) * math.sqrt(float((pull ** 2).sum()) * g / (g - 1))
    by_year = p.groupby("year")
    return Found(len(p), p.code.nunique(), years, g, mean, None if g < 2 else mean - half, None if g < 2 else mean + half, float((p.z > 0).mean()), float(by_year.crps.mean().mean()),
                 float(by_year.crps_b.mean().mean()), float(p.held.mean()), float(p.held_b.mean()))


def verdict(f: Found, years: Sequence[int] = YEARS) -> str:
    if f.low is None or f.high is None or f.industries < MIN_INDUSTRIES or f.years < len(years):
        return TOO_FEW
    if f.low > 0 and f.crps_a < f.crps_b:
        return HOLDS
    if f.high < 0 and f.crps_b < f.crps_a:
        return OTHER
    return CANNOT_TELL


def groups(p: pd.DataFrame, columns: Sequence[str]) -> list[dict[str, Any]]:
    """Per value of each column: how many, mean z, who was closer, both CRPS, and how often the ranges held. Description, no interval."""
    return [{"by": c, "group": str(name), "n": len(part), "companies": int(part.code.nunique()), "mean_z": round(float(part.z.mean()), 4),
             "a_closer": round(float((part.z > 0).mean()), 3), "crps_a": round(float(part.crps.mean()), 5), "crps_b": round(float(part.crps_b.mean()), 5),
             "held_a": round(float(part.held.mean()), 3), "held_b": round(float(part.held_b.mean()), 3)} for c in columns for name, part in p.groupby(c)]


def report(forecasts: pd.DataFrame, apart: Collection[str] = (), columns: Sequence[str] = GROUPS) -> dict[str, Any]:
    """Everything docs/UNSEEN.md, section 3, asks for. `apart`: companies with a partner in another group; they are in no claim and no group, and
    are printed by themselves. A figure without a single company-year gives "too_few" and never an error: there is no second run."""
    inside = forecasts[forecasts.year.isin(YEARS)]
    linked = inside.code.isin(list(apart))

    def compared(target: str, a: str, b: str) -> dict[str, Any]:
        p, out = pairs(inside[~linked], target, a, b), pairs(inside[linked], target, a, b)
        found = over_the_years(p) if len(p) else None
        return {"target": target, "a": a, "b": b, "found": None if found is None else {k: round(v, 6) if isinstance(v, float) else v for k, v in asdict(found).items()},
                "verdict": TOO_FEW if found is None else verdict(found), "groups": groups(p, columns),
                "apart": groups(out.assign(apart="partner in another group"), ["apart"])}
    shown = [compared(*s) for s in SHOWN]
    for row in shown:
        del row["verdict"]
    claims = [{"id": name, **compared(target, a, b)} for name, target, a, b in CLAIMS]
    came_out = {c["id"]: c["verdict"] == HOLDS for c in claims}
    there = set(zip(forecasts.target, forecasts.entrant))
    for name, target, a, b, first in NEW_CLAIMS:
        if (target, a) in there:
            row = compared(target, a, b)
            row["verdict"] = {HOLDS: BETTER, OTHER: WORSE}.get(row["verdict"], row["verdict"]) if came_out[first] else NOT_TESTED
            claims.append({"id": name, **row})
    return {"schema": "tokyo-comps/unseen-results@1", "years": list(YEARS), "claims": claims, "shown_without_a_claim": shown}


SAID = {HOLDS: "also holds for companies that were not used, in the same years", OTHER: "the other way round for companies that were not used, in the same years",
        CANNOT_TELL: "these years cannot tell them apart", TOO_FEW: "too few industries or years for a verdict",
        BETTER: "the new model is better than the old one for companies that neither had met, in the same years", WORSE: "the new model is worse than the old one for companies that neither had met, in the same years",
        NOT_TESTED: "not tested, because the claim before it did not come out; the numbers are a description"}
FIGURES = {"R": "revenue", "O": "operating profit"}


def tables(result: dict[str, Any]) -> str:
    """The same as a page of text."""
    lines = []
    for c in [*result["claims"], *result["shown_without_a_claim"]]:
        lines += [f"## {c.get('id', 'Without a claim')}: {FIGURES[c['target']]}, `{c['a']}` against `{c['b']}`", ""]
        if "verdict" in c:
            lines += [f"**{SAID[c['verdict']]}** (`{c['verdict']}`)", ""]
        f = c["found"]
        if f is None:
            lines += ["No company-year.", ""]
            continue
        between = "no interval" if f["low"] is None else f"97.5% interval {f['low']:.3f} to {f['high']:.3f}"
        lines += [f"Mean z {f['mean_z']:.3f} ({between}); {f['n']} company-years of {f['companies']} companies, {f['years']} fiscal years, {f['industries']} industries; closer in "
                  f"{100 * f['a_closer']:.0f}%; mean CRPS {f['crps_a']:.5f} against {f['crps_b']:.5f}; 80% ranges held {100 * f['held_a']:.0f}% and {100 * f['held_b']:.0f}%.", "",
                  "| By | Group | Company-years | Companies | mean z | closer | CRPS | against | range held | against |", "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
        lines += [f"| {g['by']} | {g['group'] or 'not known'} | {g['n']} | {g['companies']} | {g['mean_z']:.3f} | {100 * g['a_closer']:.0f}% | {g['crps_a']:.5f} | {g['crps_b']:.5f} | "
                  f"{100 * g['held_a']:.0f}% | {100 * g['held_b']:.0f}% |" for g in [*c["groups"], *c["apart"]]]
        lines.append("")
    return "\n".join(lines)
