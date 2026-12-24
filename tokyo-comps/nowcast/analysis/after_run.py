"""Findings made after the registered run, from its files alone. EXPLORATORY: none was registered, none changes a rule.

    python nowcast/analysis/after_run.py            # prints the tables of docs/NOWCAST.md, Part II, section 5a and the appendix

Reads nowcast/out/real/folds.csv.gz. Nothing is fitted and nothing is forecast; no code of the package is used.

  above_the_middle      how often the full year ended above the middle figure of the rule that ships
"""
from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def read() -> pd.DataFrame:
    """The registered run's fold table."""
    folds = pd.read_csv(ROOT / "nowcast/out/real/folds.csv.gz", low_memory=False,
                        dtype={"code": str, "truth_filed_on": str, "origin": str, "fy_end": str, "entry": str, "doc_id": str})
    folds["truth_filed_on"], folds["entry"] = folds.truth_filed_on.fillna(""), folds.entry.fillna("")
    return folds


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


def main() -> int:
    folds = read()
    names = {"R": "Revenue", "O": "Operating profit"}
    print("The full year against the middle figure (exploratory, found after the run)")
    for (target, point), v in above_the_middle(folds).items():
        years = ", ".join(f"{year}: {a / n:.0%}" for year, (a, n) in v["by_year"].items())
        print(f"  {names[target]:16s} {point:5s} above in {v['above']} of {v['n']} = {v['above'] / v['n']:.1%}; {years}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
