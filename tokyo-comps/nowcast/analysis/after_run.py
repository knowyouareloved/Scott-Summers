"""Findings made after the registered run, from its files alone. EXPLORATORY: none was registered, none changes a rule.

    python nowcast/analysis/after_run.py            # prints the tables of docs/NOWCAST.md, Part II

Reads nowcast/out/real/folds.csv.gz and data/inyear/facts.csv. Nothing is fitted and nothing is
forecast. Scores and intervals are those of check.py beside it; no code of the package is used.

  above_the_middle      how often the full year ended above the middle figure of the rule that ships
  by_kind_of_report     every half-year number apart for quarterly and for half-year reports (Part I, section 3, asks for it)
  late                  first filings more than 45 days after the period's end, by fiscal year and point
"""
from __future__ import annotations

import sys
from pathlib import Path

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


def late(facts: pd.DataFrame, days: int = 45) -> pd.DataFrame:
    """Original in-year reports first filed more than `days` days after the period's end: point x fiscal year -> (late, all)."""
    rows = facts[(facts.doc_kind != "annual") & (facts.amendment == 0)].drop_duplicates("doc_id").copy()
    end = pd.to_datetime(rows.doc_fiscal_year_end)
    rows["year"] = end.dt.year - (end.dt.month <= 3)
    rows["late"] = (pd.to_datetime(rows.filed_on) - pd.to_datetime(rows.doc_period_end)).dt.days > days
    return rows.groupby(["doc_period", "year"]).late.agg(["sum", "size"])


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
    print("\nFirst filings more than 45 days after the period's end")
    print(late(facts).to_string())
    return 0


if __name__ == "__main__":
    sys.exit(main())
