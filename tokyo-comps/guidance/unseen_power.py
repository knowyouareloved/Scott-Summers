"""How much a whole market of companies nobody has looked at can say (docs/UNSEEN.md), from the 136 that were.

    python -m guidance.unseen_power            # writes guidance/record/unseen.json and unseen.md (about ten seconds)
    python -m guidance.unseen_power --check    # exit 1 unless the committed files are what this gives

Read: only the arena's published workshop table. A company's score z = (B's CRPS - A's CRPS) / (their sum) is taken apart into

    whole year        all companies of a year together
    industry, always  what an industry's companies share in every year
    industry-year     what they share in one year
    company           the rest

by moments, with seven years: rough. Then the test of docs/UNSEEN.md is run on made-up markets with these pieces.
"""
from __future__ import annotations

import argparse
import json
import math
import sys

import numpy as np
import pandas as pd
from scipy import stats

from arena import sequential as sq

from .power import FOLDS, OUT

SEED = 20261228
PAIRS = (("R", "share", "rest"), ("R", "hier", "share"), ("O", "pool", "rest"), ("O", "hier", "rest"))
QCOLS = [f"q{5 * k:02d}" for k in range(1, 20)]
INDUSTRIES, PER_YEAR, YEARS = 33, 1700, 7       # the exchange's 33 industries; half of the market with a half-year report, a guess until the census
STUDIES = 4000


def scores(target: str, a: str, b: str) -> pd.DataFrame:
    t = pd.read_csv(FOLDS, dtype={"code": str}, low_memory=False)
    t = t[(t.point == "H1") & (t.target == target) & t.scored & t.truth.notna() & t.entrant.isin([a, b])]
    t = t.assign(crps=sq.crps(t[QCOLS].to_numpy(dtype=float), np.arange(1, 20) / 20.0, t.truth.to_numpy(dtype=float)))
    wide = t.pivot(index=["cohort", "sector", "code"], columns="entrant", values="crps").dropna()
    return wide.assign(z=sq.relative_score(wide[a].to_numpy(), wide[b].to_numpy())).reset_index()[["cohort", "sector", "code", "z"]]


def pieces(d: pd.DataFrame) -> dict[str, float]:
    """Standard deviations of the pieces, by moments; a piece that comes out below zero is zero."""
    cell = d.groupby(["cohort", "sector"]).z
    company = float(((d.z - cell.transform("mean")) ** 2).sum() / (len(d) - cell.ngroups))
    table = cell.mean().unstack()                                               # years x industries
    noise = float((company / cell.size().unstack()).to_numpy()[table.notna().to_numpy()].mean())
    t, s = table.shape
    grand = table.to_numpy()[table.notna().to_numpy()].mean()
    rest = table.sub(table.mean(axis=1), axis=0).sub(table.mean(axis=0), axis=1) + grand
    both = float((rest.to_numpy()[rest.notna().to_numpy()] ** 2).sum() / ((t - 1) * (s - 1)))
    always = max(0.0, float(table.mean(axis=0).var(ddof=1)) - both / t)
    share = (cell.size() ** 2).groupby("cohort").sum() / d.groupby("cohort").size() ** 2
    industry_year = max(0.0, both - noise)
    means = d.groupby("cohort").z.mean()
    n = len(d) / t
    year = max(0.0, float(means.var(ddof=1)) - industry_year * float(share.mean()) - company / n)
    return {"mean": float(means.mean()), "company": math.sqrt(company), "industry_year": math.sqrt(industry_year), "industry_always": math.sqrt(always),
            "year": math.sqrt(year), "year_mean_of_119": math.sqrt(year + industry_year * float(share.mean()) + company / 119),
            "year_mean_of_3500": math.sqrt(year + industry_year / 20 + company / 3500),
            "worth_at_most": company / (year + industry_year / 20) if year + industry_year > 0 else math.inf}


def halves(d: pd.DataFrame, rng: np.random.Generator, times: int = 1000) -> dict[str, float]:
    """Split the companies by lot: how often the second half also shows a mean above zero, and how alike the halves' years are."""
    z = d.pivot(index="cohort", columns="code", values="z").to_numpy()
    agreed, alike = 0, []
    for _ in range(times):
        first = rng.permutation(z.shape[1]) < z.shape[1] // 2
        one, two = np.nanmean(z[:, first], axis=1), np.nanmean(z[:, ~first], axis=1)
        agreed += int(two.mean() > 0)
        alike.append(np.corrcoef(one, two)[0, 1])
    return {"second_half_above_zero": agreed / times, "correlation_of_years": float(np.median(alike))}


def found(p: dict[str, float], edge: float, rng: np.random.Generator, year: bool = False) -> float:
    """Share of made-up markets in which the test of docs/UNSEEN.md says "above zero" (2.5%, one side), for a true mean of `edge`.
    With `year` the common luck of the years is left in: the test read as if it spoke about years in general."""
    weight = rng.dirichlet(np.full(INDUSTRIES, 2.0), STUDIES)
    n = np.maximum(3.0, weight * PER_YEAR)
    cells = edge + rng.normal(0, 1, (STUDIES, 1, INDUSTRIES)) * p["industry_always"] + rng.normal(0, 1, (STUDIES, YEARS, INDUSTRIES)) * p["industry_year"]
    cells = cells + rng.normal(0, 1, cells.shape) * p["company"] / np.sqrt(n)[:, None, :]
    if year:
        cells = cells + rng.normal(0, 1, (STUDIES, YEARS, 1)) * p["year"]
    share = n / n.sum(1, keepdims=True)
    mean = (cells.mean(1) * share).sum(1)
    error = np.sqrt(((share * (cells.mean(1) - mean[:, None])) ** 2).sum(1) * INDUSTRIES / (INDUSTRIES - 1))
    return float((mean / error > stats.t.ppf(0.975, INDUSTRIES - 1)).mean())


def build() -> dict[str, object]:
    rows = []
    for k, (target, a, b) in enumerate(PAIRS):
        d = scores(target, a, b)
        p = pieces(d)
        rng = np.random.default_rng([SEED, k])
        rows.append({"target": target, "a": a, "b": b, **{name: round(v, 4) for name, v in p.items()},
                     **{name: round(v, 3) for name, v in halves(d, rng).items()},
                     "found": {f"{edge:.3f}": round(found(p, edge, rng), 3) for edge in (0.0, 0.025, 0.04, 0.055, 0.07, 0.1)},
                     "false_alarm_as_a_rule": round(found(p, 0.0, rng, year=True), 3)})
    return {"schema": "tokyo-comps/unseen-power@1", "simulated": True, "seed": SEED, "studies": STUDIES, "industries": INDUSTRIES, "companies_a_year": PER_YEAR,
            "years": YEARS, "pairs": rows}


def markdown(result: dict[str, object]) -> str:
    rows: list[dict[str, object]] = result["pairs"]                                                 # type: ignore[assignment]
    lines = ["# What companies nobody has looked at can say", "", "From the arena's workshop table (the 136, fiscal 2019 to 2025, half-year, CRPS). Seven years: rough.", "",
             "## What a company's score z is made of (standard deviations)", "",
             "| Pair | mean z | company | industry in one year | industry in every year | whole year | a year's mean of 119 | of 3,500 | 3,500 are worth |", "|---|" + "---:|" * 8]
    for r in rows:
        lines.append(f"| {r['a']}, {r['b']} ({r['target']}) | " + " | ".join(f"{r[k]:.3f}" for k in (
            "mean", "company", "industry_year", "industry_always", "year", "year_mean_of_119", "year_mean_of_3500")) + f" | {r['worth_at_most']:.0f} |")
    lines += ["", "## The 136 split in two by lot, 1,000 times", "", "| Pair | second half above zero | yearly means of the halves correlate |", "|---|---:|---:|"]
    lines += [f"| {r['a']}, {r['b']} ({r['target']}) | {100 * r['second_half_above_zero']:.1f}% | {r['correlation_of_years']:.2f} |" for r in rows]      # type: ignore[operator]
    edges = list(rows[0]["found"])                                                                  # type: ignore[call-overload]
    lines += ["", f"## How often the test finds a true mean z ({result['companies_a_year']} companies a year, {result['industries']} industries, {result['years']} years)", "",
              "| Pair | " + " | ".join(edges) + " | nothing to find, read as a rule for all years |", "|---|" + "---:|" * (len(edges) + 1)]
    for r in rows:
        lines.append(f"| {r['a']}, {r['b']} ({r['target']}) | " + " | ".join(f"{100 * v:.0f}%" for v in r["found"].values())                               # type: ignore[attr-defined]
                     + f" | {100 * r['false_alarm_as_a_rule']:.0f}% |")                             # type: ignore[operator]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    result = build()
    files = {"unseen.json": json.dumps(result, separators=(",", ":")) + "\n", "unseen.md": markdown(result)}
    if args.check:
        wrong = [name for name, text in files.items() if not (OUT / name).exists() or (OUT / name).read_text(encoding="utf-8") != text]
        print("differs: " + ", ".join(wrong) if wrong else "the committed files are what this gives", file=sys.stderr)
        return 1 if wrong else 0
    for name, text in files.items():
        (OUT / name).write_text(text, encoding="utf-8", newline="\n")
    print(files["unseen.md"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
