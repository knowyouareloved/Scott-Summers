"""A company's emissions of a year, forecast by three rules from what had been published (docs/SCALE.md, section 7). No model.

    python -m guidance.scale.carbon --warehouse DIR --out DIR      from the ready tables `emission`, `annual` and `company`
    python -m guidance.scale.carbon --invented                     made-up companies, printed

    last     the last known figure
    sales    the last known figure times the company's sales of the year over its sales of the last known year
    trend    the last known figure times the middle yearly change in its industry, once for each year between

A figure is known from the day its file was put on the ministry's page, sales from the day the annual report was filed. The ministry counts one legal entity and the reports
the group, so sales here say how busy a company was, never how much it emits per yen.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Mapping

import numpy as np

from arena import config

LEVELS = np.array(config.QUANTILES)
RULES = ("last", "sales", "trend")
ENOUGH_ERRORS, ENOUGH_COMPANIES = 20, 5
NEW_METHOD = 2023                               # the first fiscal year of the ministry's new way of counting

Series = Mapping[str, Mapping[int, float]]      # company -> fiscal year -> figure


@dataclass(frozen=True)
class Figure:
    company: str
    year: int                                   # the fiscal year emitted: 2022 is April 2022 to March 2023
    value: float
    known: dt.date


def as_of(figures: Iterable[Figure], day: dt.date) -> dict[str, dict[int, float]]:
    """The newest version of every figure that was known on `day`, as logarithms."""
    out: dict[str, dict[int, float]] = defaultdict(dict)
    for f in sorted(figures, key=lambda f: f.known):
        if f.known <= day and f.value > 0:
            out[f.company][f.year] = math.log(f.value)
    return out


def era(year: int) -> bool:
    return year >= NEW_METHOD


def trends(e: Series, industry: Mapping[str, str], year: int) -> dict[str | None, float]:
    """The middle change of ln emissions from the year before `year` to it, by industry and (None) of all."""
    found: dict[str | None, list[float]] = defaultdict(list)
    for company, known in e.items():
        if year in known and year - 1 in known and era(year) == era(year - 1):
            for who in (industry.get(company), None):
                found[who].append(known[year] - known[year - 1])
    return {who: float(np.median(v)) for who, v in found.items() if who is None or len(v) >= ENOUGH_COMPANIES}


def newest(trend: Mapping[int, dict[str | None, float]], year: int) -> dict[str | None, float]:
    """The trend of `year`, or of the last year before it that has one: a year whose file is missing leaves two without. Never of the other method."""
    return next((trend[y] for y in sorted(trend, reverse=True) if y <= year and era(y) == era(year) and trend[y]), {})


def points(e: Mapping[int, float], s: Mapping[int, float], trend: Mapping[str | None, float], industry: str | None, last: int, year: int) -> dict[str, float]:
    """ln emissions of `year` by each rule, from the last known year. A rule that lacks a figure says nothing."""
    out = {"last": e[last]}
    if last in s and year in s:
        out["sales"] = e[last] + s[year] - s[last]
    if trend:
        out["trend"] = e[last] + (year - last) * trend.get(industry, trend[None])
    return out


def on(day: dt.date, emissions: Iterable[Figure], sales: Iterable[Figure], industry: Mapping[str, str]) -> list[dict[str, Any]]:
    """Every year that could be forecast on `day`: the points of all three rules, and ranges where there are enough earlier errors at the same distance."""
    e, s = as_of(emissions, day), as_of(sales, day)
    trend = {year: trends(e, industry, year) for year in {y for known in e.values() for y in known}}
    change = {year: newest(trend, year) for year in trend}
    errors: dict[tuple[str, int], list[float]] = defaultdict(list)
    for company, known in e.items():
        for a in known:
            for b in known:
                if a < b and era(a) == era(b):
                    for rule, x in points(known, s.get(company, {}), change[a], industry.get(company), a, b).items():
                        errors[(rule, b - a)].append(known[b] - x)
    out = []
    for company, known in sorted(e.items()):
        for year in sorted(s.get(company, {})):
            last = max(known)
            if year <= last or era(last) != era(year):
                continue
            made = points(known, s[company], change[last], industry.get(company), last, year)
            if len(made) < len(RULES):          # all three on the same company-years, or none
                continue
            rows = {}
            for rule, x in made.items():
                past = errors.get((rule, year - last), [])
                rows[rule] = {"point": x, "quantiles": (x + np.quantile(past, LEVELS)).tolist() if len(past) >= ENOUGH_ERRORS else None}
            out.append({"day": day.isoformat(), "company": company, "year": year, "ahead": year - last, "rules": rows})
    return out


def study(emissions: list[Figure], sales: list[Figure], industry: Mapping[str, str]) -> dict[str, Any]:
    """Forecasts on every day a file came out, scored against the first figure that came later."""
    first: dict[tuple[str, int], Figure] = {}
    for f in sorted(emissions, key=lambda f: f.known):
        first.setdefault((f.company, f.year), f)
    days = []
    for day in sorted({f.known for f in emissions}):
        rows = [r for r in on(day, emissions, sales, industry) if (r["company"], r["year"]) in first]          # known later: `on` leaves out what is known by the day
        if not rows:
            continue
        cell: dict[str, Any] = {"day": day.isoformat(), "n": len(rows), "companies": len({r["company"] for r in rows}), "ahead": sorted({r["ahead"] for r in rows}), "rules": {}}
        ranged = all(r["rules"][rule]["quantiles"] for r in rows for rule in RULES)
        for rule in RULES:
            truth = np.array([math.log(first[(r["company"], r["year"])].value) for r in rows])
            cell["rules"][rule] = {"miss": float(np.mean(np.abs(truth - [r["rules"][rule]["point"] for r in rows])))}
            if ranged:
                q = np.array([r["rules"][rule]["quantiles"] for r in rows])
                gap = truth[:, None] - q
                cell["rules"][rule] |= {"crps": float(2 * np.mean(np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap))), "held80": float(np.mean((q[:, 1] <= truth) & (truth <= q[:, 17])))}
        days.append(cell)
    score = [("crps" if "crps" in d["rules"]["last"] else "miss") for d in days]
    better = {rule: sum(d["rules"][rule][k] < d["rules"]["last"][k] for d, k in zip(days, score)) for rule in RULES[1:]}
    return {"schema": "tokyo-comps/carbon-rules@1", "days": days, "days_better_than_last": better,
            "verdict": {rule: "better than the last figure" if n >= 3 and n >= 0.75 * len(days) else "no difference claimed" for rule, n in better.items()}}


def tables(r: dict[str, Any], label: str) -> str:
    out = ["# Emissions by three rules", "", label, "", "Errors in ln emissions: 0.10 is about 10%.", "",
           "| Known on | forecasts | companies | years ahead | " + " | ".join(f"{rule}: miss | CRPS | 80% held" for rule in RULES) + " |", "|---|---:|---:|---|" + "---:|---:|---:|" * len(RULES)]
    for d in r["days"]:
        cells = " | ".join(f"{v['miss']:.3f} | " + (f"{v['crps']:.3f} | {100 * v['held80']:.0f}%" if "crps" in v else "no range | ") for v in d["rules"].values())
        out.append(f"| {d['day']} | {d['n']} | {d['companies']} | {d['ahead'][0]} to {d['ahead'][-1]} | {cells} |")
    out += [""] + [f"`{rule}`: ahead of the last figure on {n} of {len(r['days'])} days; {r['verdict'][rule]}." for rule, n in r["days_better_than_last"].items()]
    return "\n".join(out) + "\n"


def invented(rng: np.random.Generator, companies: int = 700, follow: float = 0.6) -> tuple[list[Figure], list[Figure], dict[str, str]]:
    """`follow`: the share of a change of sales that reaches the emissions. The days are those of the ministry's files (docs/EMISSIONS.md)."""
    day_of = {**dict.fromkeys((2009, 2010, 2011, 2012, 2014), dt.date(2020, 3, 31)), 2015: dt.date(2021, 3, 16), 2016: dt.date(2022, 12, 13), **dict.fromkeys(range(2017, 2021), dt.date(2023, 10, 27)),
              2021: dt.date(2027, 1, 15), 2022: dt.date(2027, 1, 15)}
    years = range(2009, 2023)
    group = rng.integers(0, 20, companies)
    trend, shock = rng.normal(-0.02, 0.01, 20), rng.normal(0, 0.04, len(years))
    s, e = 24 + rng.normal(0, 1.5, companies), 10 + rng.normal(0, 1.5, companies)
    emissions, sales = [], []
    for k, year in enumerate(years):
        g = shock[k] + 0.08 * rng.standard_t(4, companies)
        s, e = s + g, e + follow * g + trend[group] + 0.06 * rng.standard_t(3, companies)
        for i in range(companies):
            sales.append(Figure(f"E{i:05d}", year, math.exp(s[i]), dt.date(year + 1, 6, 28)))
            if year in day_of and rng.random() < 0.95:
                emissions.append(Figure(f"E{i:05d}", year, math.exp(e[i]), day_of[year]))
    return emissions, sales, {f"E{i:05d}": f"industry {group[i]}" for i in range(companies)}


def from_warehouse(folder: Path) -> tuple[list[Figure], list[Figure], dict[str, str]]:
    from nowcast.panel import cohort
    from warehouse import tables as ready
    con = ready.connect(folder)
    emissions = [Figure(c, int(y), float(v), k) for c, y, v, k in con.execute(
        "select edinet_code, fiscal_year, t_co2e, known_from from emission where scope = 'total' and basis = 'basic' and state = 'stated' and t_co2e > 0").fetchall()]
    sales = [Figure(c, cohort(end), float(v), k) for c, end, v, k in con.execute(
        "select edinet_code, fiscal_year_end::date, value, known_from from annual where metric = 'revenue' and \"primary\" = 1 and rel_year = 0 and flags not like '%irregular_period%' and value > 0").fetchall()]
    return emissions, sales, dict(con.execute("select edinet_code, industry from company where industry is not null and grp <> 'sealed'").fetchall())


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--warehouse", type=Path)
    which.add_argument("--invented", action="store_true")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    if args.invented:
        print(tables(study(*invented(np.random.default_rng(1))), "Made-up companies: 60% of a change in sales reaches the emissions."))
        return 0
    emissions, sales, industry = from_warehouse(args.warehouse)
    if not emissions:
        print("the table `emission` is empty: the ministry's files have not been loaded yet")
        return 0
    result = study(emissions, sales, industry)
    text = tables(result, "Matched companies of the known, reader and workshop groups. Past years: exploratory.")
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
        (args.out / "results.json").write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
        (args.out / "tables.md").write_text(text, encoding="utf-8", newline="\n")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
