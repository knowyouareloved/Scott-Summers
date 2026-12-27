"""Write home/cases.json, the past cases that "Beat the sum" is played on, and home/sources.json, their filings.

    python3 home/tools/cases.py            write the file
    python3 home/tools/cases.py --check    fail if the committed files are not what this script writes

A case is one company-year of the second study (tokyo-comps/docs/NOWCAST.md): full-year sales, forecast on the
day the half-year report was filed. Every scored case is in the game except those whose picture would compare
two different things, by three rules that look at the reports and never at how far anyone's forecast was off:

  standard   the annual report counts sales under another accounting standard than the half-year report did
  restated   the half-year report restates last year's first half by more than 1%, so last year's first half
             and last year's full year are on two bases (the study's own flag)
  rebased    the annual report itself states last year's full year more than 1% away from the figure known at the
             half year (a business sold, a new way of counting, a year of another length): this year's full year
             and the last one are on two bases. Found on 27 December 2026 by a second reading of every case

The money comes from the filings (tokyo-comps/data/inyear/facts.csv); each figure must equal what the study's
frozen fold table holds for the case, or the script stops. The forecasts come from the fold table. Both files are
frozen, so these files never change unless the rules above do.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pandas as pd

HOME = Path(__file__).resolve().parents[1]
TOKYO = HOME.parent / "tokyo-comps"
FOLDS = TOKYO / "nowcast" / "out" / "real" / "folds.csv.gz"
FACTS = TOKYO / "data" / "inyear" / "facts.csv"
COMPANIES = TOKYO / "data" / "inyear" / "companies.csv"
OUT, SOURCES = HOME / "cases.json", HOME / "sources.json"
MILLION = 1_000_000
REBASED = 0.01                              # the study's own limit for a restated first half
FIELDS = ["code", "fy_end", "last_half", "last_full", "half", "full", "own", "low", "high"]
FILED = ["report", "filed", "annual", "annual_filed"]       # looked at only by a reader who asks, so a file of its own


def close(a: float, b: float) -> bool:
    return abs(a / b - 1) < 1e-6                # the fold table keeps nine decimals of a logarithm


def stated(rows: pd.DataFrame) -> pd.Series:
    """What a report states under its own standard. In the year a company changes standard one report carries both."""
    own = rows[~rows["flags"].fillna("").str.contains("other_standard")]
    return own.sort_values("filed_on").iloc[-1]


def fold_cells() -> pd.DataFrame:
    """One row per scored case: the study's inputs, its answer, and the forecasts the game shows."""
    table = pd.read_csv(FOLDS, dtype={"code": str})
    table = table[(table.target == "R") & (table.point == "H1") & table.scored]
    keys = ["code", "fy_end"]
    rest = table[table.entry == "rest"].set_index(keys)
    share = table[table.entry == "share"].set_index(keys)
    if rest.fell_back.any() or not rest.index.is_unique or set(rest.index) != set(share.index):
        raise SystemExit("the fold table is not what this script expects")
    cells = rest[["origin", "truth", "truth_filed_on", "ytd", "rest_prev", "q10", "q90", "restated", "standard", "source", "doc_id"]].copy()
    cells["own"], cells["own_fell_back"] = share.value, share.fell_back
    return cells.sort_index()


def build() -> tuple[dict[str, object], dict[str, object]]:
    cells = fold_cells()
    facts = pd.read_csv(FACTS, dtype={"code": str})
    facts = facts[(facts.metric == "revenue") & (facts.basis == "ytd")]        # not the second quarter alone
    by = {key: group for key, group in facts.groupby(["code", "fiscal_year_end", "period", "source"])}
    same = {key: group for key, group in facts[(facts.period == "H1") & (facts.rel_year == 1)].groupby(["doc_id", "source"])}
    cases: list[list[object]] = []
    filed: list[list[str]] = []
    left_out: list[list[str]] = []
    gains: list[float] = []
    unseen = 0
    gone: list[list[object]] = []            # where a case stood that left when the third rule came: the days keep their other companies
    for (code, fy_end), cell in cells.iterrows():
        reports = by[(code, fy_end, "H1", cell.source)]
        half = stated(reports[reports.doc_id == cell.doc_id])
        annual = by[(code, fy_end, "FY", cell.source)]
        final = facts[(facts.code == code) & (facts.period == "FY") & (facts.rel_year == 1) & (facts.source == cell.source)]
        annual = stated(annual[(annual.rel_year == 0) & (annual.filed_on == cell.truth_filed_on)])
        # last year: its first half as this report restates it, its full year as last known on the day
        before = stated(same[(cell.doc_id, cell.source)])
        years = by[(code, before.fiscal_year_end, "FY", cell.source)]
        known = stated(years[(years.rel_year == 0) & (years.filed_on <= cell.origin)])
        for mine, study in ((half.value, cell.ytd), (known.value - before.value, cell.rest_prev), (annual.value, math.exp(cell.truth))):
            if not close(mine, study):
                raise SystemExit(f"{code} {fy_end}: {mine} in the filings, {study} in the fold table")
        # last year once more, as this year's annual report prints it beside its own figure
        final = final[(final.doc_id == annual.doc_id) & (final.fiscal_year_end == known.fiscal_year_end)]
        rebased = not final.empty and abs(stated(final).value / known.value - 1) > REBASED
        unseen += final.empty
        why = "standard" if annual.standard != cell.standard else "restated" if cell.restated else "rebased" if rebased else None
        if why:
            left_out.append([code, fy_end, why])
            if why == "rebased":
                gone.append([len(cases) + len(gone), code])
            continue
        own = math.exp(cell.own)
        cases.append([code, fy_end, *(round(v / MILLION) for v in (before.value, known.value, half.value, annual.value,
                      own, math.exp(cell.q10), math.exp(cell.q90)))])
        filed.append([cell.doc_id, cell.origin, annual.doc_id, annual.filed_on])
        miss = [abs(v - annual.value) / known.value * 100 for v in (half.value + known.value - before.value, own)]
        gains.append(miss[0] - miss[1])
    names = pd.read_csv(COMPANIES, dtype=str).set_index("code")
    used = sorted({str(case[0]) for case in cases})
    sectors = {row.sector: [row.sector_en, row.sector_ja] for row in names.loc[used].itertuples()}
    gain = pd.Series(gains)
    if unseen:
        print(f"{unseen} annual reports without last year's figure beside their own: kept", file=sys.stderr)
    return {
        "schema": "scott-summers/cases@1",
        "unit": "million yen",
        "fields": FIELDS,
        "scored": len(cells),
        "left_out": left_out,
        "gone": gone,
        # what a round is worth to a player exactly as good as the own-share rule (home/luck.js turns it into rounds)
        "own_gain": {"mean": round(float(gain.mean()), 3), "sd": round(float(gain.std()), 3)},
        "sectors": dict(sorted(sectors.items())),
        "companies": {code: [names.name_en[code], names.name_ja[code], names.sector[code]] for code in used},
        "cases": cases,
    }, {"schema": "scott-summers/case-sources@1", "fields": FILED, "filings": filed}


def text(found: dict[str, object]) -> str:
    """One case a line, so a change can be read as a diff."""
    long = ("left_out", "gone", "companies", "cases", "filings")
    head = {k: v for k, v in found.items() if k not in long}
    lines = json.dumps(head, ensure_ascii=False, separators=(",", ":"))[:-1]
    for key in (k for k in long if k in found):
        value = found[key]
        rows = ([f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in value.items()] if isinstance(value, dict)
                else [json.dumps(v, ensure_ascii=False, separators=(",", ":")) for v in value])           # type: ignore[attr-defined]
        a, b = "{}" if isinstance(value, dict) else "[]"
        lines += f',\n"{key}":{a}\n' + ",\n".join(rows) + f"\n{b}"
    return lines + "}\n"


def main(argv: list[str]) -> int:
    made = dict(zip((OUT, SOURCES), map(text, build())))
    if "--check" in argv:
        stale = [path.name for path, body in made.items() if not path.exists() or path.read_text(encoding="utf-8") != body]
        print(f"not what the frozen files give: {', '.join(stale)}" if stale else "home/cases.json and home/sources.json are what the frozen files give")
        return 1 if stale else 0
    for path, body in made.items():
        path.write_text(body, encoding="utf-8")
    found = json.loads(made[OUT])
    print(f"{len(found['cases'])} cases of {found['scored']} scored, {len(found['left_out'])} left out, own-share gain {found['own_gain']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
