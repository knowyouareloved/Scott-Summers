"""Findings made after the registered run (nowcast/analysis/after_run.py): the counts docs/NOWCAST.md prints for them, and
a fault that cannot be repaired without changing the registered run, pinned as an expected failure."""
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
    folds, facts = module.read()
    return module, folds, facts


def test_the_full_year_ended_above_the_middle_figure_more_often_than_not(after):
    module, folds, _ = after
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


def test_the_half_year_numbers_are_printed_apart_for_the_two_kinds_of_report(after):
    """Part I, section 3: "Part II prints every H1 number split by regime beside the pooled one"."""
    module, folds, _ = after
    found = module.by_kind_of_report(folds)
    assert {key: (v["held"], v["n"]) for key, v in found.items()} == {
        ("R", "quarterly"): (388, 577), ("R", "half_year"): (230, 248), ("O", "quarterly"): (414, 609), ("O", "half_year"): (200, 234)}
    assert found["R", "quarterly"]["saved"]["share"] < 0 < found["R", "half_year"]["saved"]["share"]
    assert found["O", "half_year"]["saved"]["share"] < 0 < found["O", "quarterly"]["saved"]["share"], "opposite signs, both printed"
    for v in found.values():
        assert f"{v['held']} of {v['n']}" in PART_II
        assert all(f"{share:+.1%}".replace("-", "−") in PART_II for share in v["saved"].values())


@pytest.mark.xfail(strict=True, reason="docs/NOWCAST.md, Deviations 10: 21 scored cells of six company-years compare a Japanese-GAAP year to date "
                                       "with an IFRS annual report. Repairing it changes the scored set of the registered run.")
def test_no_scored_outcome_is_under_another_standard_than_the_years_reports(after):
    module, folds, facts = after
    assert module.other_standard(folds, facts).empty


def test_what_the_changed_standard_touches(after):
    module, folds, facts = after
    cells = module.other_standard(folds, facts)
    assert len(cells) == 21
    assert set(zip(cells.code, cells.fy_end)) == {("4507", "2020-03-31"), ("2801", "2021-03-31"), ("2651", "2023-02-28"),
                                                  ("9843", "2025-03-31"), ("4680", "2025-03-31"), ("7202", "2025-03-31")}
    for target, saved in (("R", 0.238), ("O", 0.131)):
        left = module.without(folds, set(zip(cells.code, cells.fy_end, cells.point)), target)
        assert left["rest"]["share"] == pytest.approx(saved, abs=5e-4)
        assert left["share"]["p"] > 0.3, "the verdict stays 'no clear difference' without them"
