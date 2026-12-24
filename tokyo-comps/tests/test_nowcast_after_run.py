"""Findings made after the registered run (nowcast/analysis/after_run.py): the counts docs/NOWCAST.md prints for them."""
import importlib.util
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PART_II = (ROOT / "docs" / "NOWCAST.md").read_text(encoding="utf-8").partition("# Part II. Results")[2]


@pytest.fixture(scope="module")
def after():
    spec = importlib.util.spec_from_file_location("after_run", ROOT / "nowcast" / "analysis" / "after_run.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, module.read()


def test_the_full_year_ended_above_the_middle_figure_more_often_than_not(after):
    module, folds = after
    found = module.above_the_middle(folds)
    assert {key: (v["above"], v["n"]) for key, v in found.items()} == {
        ("R", "start"): (623, 914), ("R", "Q1"): (413, 588), ("R", "H1"): (610, 825), ("R", "Q3"): (388, 566),
        ("O", "start"): (581, 931), ("O", "Q1"): (382, 629), ("O", "H1"): (519, 843), ("O", "Q3"): (337, 600)}
    assert all(v["equal"] == 0 for v in found.values())
    for target in ("R", "O"):
        shares = {year: above / n for year, (above, n) in found[target, "H1"]["by_year"].items()}
        assert {year for year, share in shares.items() if share < 0.5} == {2019, 2020}, "below half in the two pandemic years only"
    for above, n in ((v["above"], v["n"]) for v in found.values()):
        assert re.search(rf"\b{above} of {n}\b", PART_II), f"Part II prints {above} of {n}"
