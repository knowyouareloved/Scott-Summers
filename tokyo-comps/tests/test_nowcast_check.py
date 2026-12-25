"""The second program (nowcast/analysis/check.py) and the package's results file say the same about the other readings of
`carry` against the mechanical rule, so that the table of robustness rows in docs/NOWCAST.md has one meaning."""
import importlib.util
import json
from pathlib import Path

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
REAL = ROOT / "nowcast" / "out" / "real"


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "nowcast" / "analysis" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def recomputed():
    check = load("check")
    folds = pd.read_csv(REAL / "folds.csv.gz", dtype={"code": str, "truth_filed_on": str, "origin": str, "fy_end": str, "entry": str}, low_memory=False)
    folds["truth_filed_on"], folds["entry"] = folds.truth_filed_on.fillna(""), folds.entry.fillna("")
    return check, check.study(folds), json.loads((REAL / "results.json").read_text(encoding="utf-8"))


def test_the_largest_one_percent_left_out_are_the_largest_misses_and_not_the_largest_companies(recomputed):
    """The row "without the largest 1% of outcomes" once dropped the companies whose log revenue lies furthest from the
    median: the biggest and the smallest companies. It is about outcomes that fell far from the mechanical rule."""
    _, mine, theirs = recomputed
    for target in ("R", "O"):
        for point in ("Q1", "H1", "Q3"):
            here = mine["targets"][target]["points"][point]["sensitivity"]["without the largest 1% of outcomes"]
            package = theirs["sensitivity"][target][point]["largest_1pct_left_out"]
            assert here["n"] == package["n"]
            assert here["candidate"]["rest"]["share"] == pytest.approx(package["skill"], abs=5e-6), (target, point)
            assert [here["candidate"]["rest"][k] for k in ("lo", "hi")] == pytest.approx(package["year_interval"], abs=5e-6)


def test_every_other_reading_is_compared_with_the_package(recomputed):
    check, mine, _ = recomputed
    compared, differ, signs, examples = check.against_package(mine, str(REAL / "results.json"))
    assert (differ, signs) == (0, 0), examples
    assert compared == 502, "402 before, and two or four numbers of each of the 28 other readings (22 of them have an interval over years)"
