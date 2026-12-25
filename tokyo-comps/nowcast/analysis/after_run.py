"""Findings made after the registered run, from its files alone. EXPLORATORY: none was registered, none changes a rule.

    python nowcast/analysis/after_run.py            # prints the tables of docs/NOWCAST.md, Part II

Reads nowcast/out/real/folds.csv.gz, data/inyear/facts.csv and the kept reports (data/inyear/filings). Nothing is
fitted and nothing is forecast. Scores and intervals are those of check.py beside it; no code of the package is used.

  above_the_middle      how often the full year ended above the middle figure of the rule that ships
  by_kind_of_report     every half-year number apart for quarterly and for half-year reports (Part I, section 3, asks for it)
  other_standard        scored cells whose annual report is under another accounting standard than the year's own reports
  two_bases             scored cells whose remainder joins last year's full year as first filed to a comparative that the
                        report restates: the report prints last year's full year again, on its own basis, and the two differ
  restated_by_year_end  scored cells whose annual report counts sales on another basis than the year's own reports did
  late                  first filings more than 45 days after the period's end, by fiscal year and point
"""
from __future__ import annotations

import gzip
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
INYEAR = ROOT / "data" / "inyear"


def read() -> tuple[pd.DataFrame, pd.DataFrame]:
    """-> (the registered run's fold table, the in-year panel's facts)."""
    folds = pd.read_csv(ROOT / "nowcast/out/real/folds.csv.gz", low_memory=False,
                        dtype={"code": str, "truth_filed_on": str, "origin": str, "fy_end": str, "entry": str, "doc_id": str})
    folds["truth_filed_on"], folds["entry"] = folds.truth_filed_on.fillna(""), folds.entry.fillna("")
    return folds, pd.read_csv(INYEAR / "facts.csv", low_memory=False, dtype={"code": str, "doc_type": str})


def shipped(folds: pd.DataFrame, target: str, point: str) -> pd.DataFrame:
    """The scored forecasts of the rule that ships: `rest`, and at the start of the year `start`."""
    rule = "start" if point == "start" else check.MECHANICAL
    return folds[folds.scored & (folds.target == target) & (folds.point == point) & (folds.entry == rule)]


def above_the_middle(folds: pd.DataFrame) -> dict[tuple[str, str], dict]:
    """(target, point) -> how many full years ended above the middle, of how many, and the same by fiscal year."""
    out = {}
    for target in ("R", "O"):
        for point in check.POINTS:
            rows = shipped(folds, target, point)
            above = rows.truth > rows.value
            out[target, point] = {"above": int(above.sum()), "n": len(rows), "equal": int((rows.truth == rows.value).sum()),
                                  "by_year": {int(year): (int(v.sum()), len(v)) for year, v in above.groupby(rows.cohort)}}
    return out


def by_kind_of_report(folds: pd.DataFrame) -> dict[tuple[str, str], dict]:
    """(target, kind of report) -> the half-year numbers on those cells alone."""
    out = {}
    for target in ("R", "O"):
        keys, scores = check.wide(folds, target, "H1")
        rows = shipped(folds, target, "H1").sort_values(["code", "fy_end"])
        for kind in ("quarterly", "half_year"):
            mask = (keys.regime == kind).to_numpy()
            part = rows[rows.regime == kind]
            slope = check.carry(folds[folds.regime == kind], target, "H1")
            out[target, kind] = {
                "n": int(mask.sum()), "years": {int(c): int(n) for c, n in part.groupby("cohort").size().items()},
                "saved": {base: float(1 - scores["carry"][mask].mean() / scores[base][mask].mean()) for base in check.BASELINES},
                "held": int(((part.truth >= part.q10) & (part.truth <= part.q90)).sum()), "above": int((part.truth > part.value).sum()),
                "carry": float(slope["all"])}
    return out


def _annual_standard(facts: pd.DataFrame) -> dict[tuple[str, str], str]:
    """(company, fiscal year) -> the standard of the first annual report's own sales figure."""
    rows = facts[(facts.doc_kind == "annual") & (facts.rel_year == 0) & (facts.amendment == 0) & (facts.metric == "revenue") & (facts.primary == 1)]
    rows = rows.sort_values("filed_on").drop_duplicates(["code", "fiscal_year_end"])
    return {(r.code, r.fiscal_year_end): r.standard for r in rows.itertuples()}


def other_standard(folds: pd.DataFrame, facts: pd.DataFrame) -> pd.DataFrame:
    """The scored in-year cells whose outcome is under another standard than the year-to-date figure."""
    annual = _annual_standard(facts)
    rows = folds[folds.scored & (folds.entry == "rest")].copy()
    rows["annual_standard"] = [annual.get(key, "") for key in zip(rows.code, rows.fy_end)]
    return rows[(rows.annual_standard != "") & (rows.annual_standard != rows.standard)]


def _last_year_again(doc_id: str, ytd: float) -> float:
    """Last year's full-year sales as this in-year report prints them: the last-full-year column of a line whose column
    for the year to date is `ytd`. NaN where no such line has one."""
    with gzip.open(INYEAR / "filings" / f"{doc_id}.tsv.gz", "rt", encoding="utf-8") as handle:
        rows = [line.rstrip("\n").split("\t") for line in handle][1:]
    now = {(element, context.partition("_")[2]) for element, _, context, unit, value in rows
           if unit == "円" and context.startswith(("CurrentYTDDuration", "InterimDuration")) and abs(_number(value) - ytd) <= abs(ytd) * 1e-7}
    last = [_number(value) for element, _, context, _, value in rows
            if context.startswith("Prior1YearDuration") and (element, context.partition("_")[2]) in now]
    return last[0] if last else float("nan")


def _number(text: str) -> float:
    try:
        return float(text)
    except ValueError:
        return float("nan")


def two_bases(folds: pd.DataFrame, by_more_than: float = 0.01) -> pd.DataFrame:
    """Revenue cells with a forecast whose in-year report prints last year's full year again, and prints a figure that
    differs from last year's annual report by more than `by_more_than`."""
    rows = folds[(folds.target == "R") & (folds.entry == "rest")].copy()
    rows["last_year"] = rows.ytd / np.exp(rows.y) + rows.rest_prev                      # as last year's annual report gave it
    rows["last_year_again"] = [_last_year_again(doc_id, ytd) for doc_id, ytd in zip(rows.doc_id, rows.ytd)]
    rows["gap"] = rows.last_year / rows.last_year_again - 1
    return rows[rows.gap.abs() > by_more_than]


def restated_by_year_end(folds: pd.DataFrame, facts: pd.DataFrame, by_more_than: float = 0.01) -> pd.DataFrame:
    """Scored revenue cells whose outcome is on another basis than the year to date, as far as next year's report shows it:
    that report repeats the year's total as the annual report gave it, but states the same months anew, by more than `by_more_than`."""
    rows = folds[folds.scored & (folds.target == "R") & (folds.entry == "rest")].copy()
    after = facts[(facts.metric == "revenue") & (facts.basis == "ytd") & (facts.doc_kind != "annual") & (facts.amendment == 0)]
    now = {(r.doc_id, r.source): r.value for r in after[after.rel_year == 0].itertuples()}
    again = {(r.code, r.fiscal_year_end, r.period, r.source): (r.value, now.get((r.doc_id, r.source)), r.doc_id)
             for r in after[after.rel_year == 1].itertuples()}
    months, year = [], []
    for row in rows.itertuples():
        value, ytd, doc_id = again.get((row.code, row.fy_end, row.point, row.source), (np.nan, None, ""))
        months.append(value / row.ytd - 1)
        year.append(np.nan if ytd is None else _last_year_again(doc_id, ytd) / np.exp(row.truth) - 1)
    rows["months_anew"], rows["year_anew"] = months, year
    return rows[(rows.months_anew.abs() > by_more_than) & (rows.year_anew.abs() < 0.002)]


def late(facts: pd.DataFrame, days: int = 45) -> pd.DataFrame:
    """Original in-year reports first filed more than `days` days after the period's end: point x fiscal year -> (late, all)."""
    rows = facts[(facts.doc_kind != "annual") & (facts.amendment == 0)].drop_duplicates("doc_id").copy()
    end = pd.to_datetime(rows.doc_fiscal_year_end)
    rows["year"] = end.dt.year - (end.dt.month <= 3)
    rows["late"] = (pd.to_datetime(rows.filed_on) - pd.to_datetime(rows.doc_period_end)).dt.days > days
    return rows.groupby(["doc_period", "year"]).late.agg(["sum", "size"])


def without(folds: pd.DataFrame, keys: set[tuple[str, str, str]], target: str, point: str = "H1") -> dict[str, dict]:
    """`carry` against each baseline when the cells in `keys` (company, year, point) are left out of the scores."""
    kept = folds[[key not in keys for key in zip(folds.code, folds.fy_end, folds.point)]]
    cells, scores = check.wide(kept, target, point)
    return check.compare(cells, scores, np.ones(len(cells), bool), np.random.default_rng(check.SEED))


def main() -> int:
    folds, facts = read()
    names = {"R": "Revenue", "O": "Operating profit"}
    print("The full year against the middle figure (exploratory, found after the run)")
    for (target, point), v in above_the_middle(folds).items():
        years = ", ".join(f"{year}: {a / n:.0%}" for year, (a, n) in v["by_year"].items())
        print(f"  {names[target]:16s} {point:5s} above in {v['above']} of {v['n']} = {v['above'] / v['n']:.1%}; {years}")
    print("\nAfter the half-year point, by kind of report")
    for (target, kind), v in by_kind_of_report(folds).items():
        saved = ", ".join(f"{base} {share:+.1%}" for base, share in v["saved"].items())
        print(f"  {names[target]:16s} {kind:9s} n {v['n']}; carry saves against {saved}; range held {v['held']} = {v['held'] / v['n']:.1%}; "
              f"above the middle {v['above']}; carry {v['carry']:.2f}; years {v['years']}")
    changed, mixed = other_standard(folds, facts), two_bases(folds)
    print(f"\nOutcome under another standard than the year's reports: {len(changed)} scored cells, "
          f"{len(set(zip(changed.code, changed.fy_end)))} company-years")
    print(changed.groupby(["target", "point"]).size().to_string())
    scored = mixed[mixed.scored]
    print(f"\nRemainder on two bases (gap over 1%): {len(mixed)} revenue cells, {len(scored)} scored, {int(scored.restated.sum())} of them flagged "
          f"`restated`; year in progress: {', '.join(mixed[mixed.truth_status == 'no_report'].code) or 'none'}")
    print(scored[["code", "fy_end", "point", "restated", "gap"]].to_string(index=False))
    basis = restated_by_year_end(folds, facts)
    print(f"\nThe annual report counts the year's sales on another basis than the in-year report (over 1%): {len(basis)} scored cells")
    print(basis[["code", "fy_end", "point", "months_anew"]].to_string(index=False))
    for label, cells in (("another standard", changed), ("two bases", scored), ("all three", pd.concat([changed, scored, basis]))):
        for target in ("R", "O"):
            left = without(folds, set(zip(cells.code, cells.fy_end, cells.point)), target)
            print(f"  without the cells of '{label}', {names[target]} H1: "
                  + "; ".join(f"{base} {left[base]['share']:+.1%} p {left[base]['p']:.3f}" for base in ("rest", "carried", "share")))
    print("\nFirst filings more than 45 days after the period's end")
    print(late(facts).to_string())
    return 0


if __name__ == "__main__":
    sys.exit(main())
