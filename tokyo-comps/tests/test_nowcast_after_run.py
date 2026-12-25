"""Findings made after the registered run (nowcast/analysis/after_run.py): the counts docs/NOWCAST.md prints for them, and
three faults that cannot be repaired without changing a registered rule or a published output, pinned as expected failures."""
import importlib.util
import json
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


@pytest.mark.xfail(strict=True, reason="docs/NOWCAST.md, section 9: the registered flag compares the comparative with last year's own in-year report, "
                                       "so it misses a restatement where that report is not held or did not change. The flag is part of the run.")
def test_every_remainder_that_joins_two_bases_is_flagged(after):
    module, folds, _ = after
    cells = module.two_bases(folds)
    assert cells[cells.scored].restated.all()


def test_what_the_remainder_on_two_bases_touches(after):
    module, folds, _ = after
    cells = module.two_bases(folds)
    scored = cells[cells.scored]
    assert (len(cells), len(scored), int(scored.restated.sum())) == (39, 15, 7)
    worst = scored.loc[scored.gap.abs().idxmax()]
    assert worst.code == "9434" and worst.gap == pytest.approx(-0.1955, abs=1e-4)
    assert list(cells[cells.truth_status == "no_report"].code) == ["7550"], "the one company-year in progress it touches"


def test_outcomes_on_another_basis_and_the_reading_without_any_of_these_cells(after):
    module, folds, facts = after
    basis = module.restated_by_year_end(folds, facts)
    assert len(basis) == 21 and basis.loc[basis.months_anew.abs().idxmax(), "code"] == "8031"
    mixed = module.two_bases(folds)
    cells = {key for found in (basis, mixed[mixed.scored], module.other_standard(folds, facts)) for key in zip(found.code, found.fy_end, found.point)}
    left = module.without(folds, cells, "R")
    assert left["rest"]["share"] == pytest.approx(0.249, abs=5e-4) and left["share"]["share"] == pytest.approx(0.025, abs=5e-4)
    assert left["carried"]["p"] > 0.05 and left["share"]["p"] > 0.9


def _last_years(facts):
    """(company, its `last_year` block in the published file, the day that block's document was filed)"""
    published = json.loads((ROOT / "data" / "nowcast.json").read_text(encoding="utf-8"))["companies"]
    filed = facts.drop_duplicates("doc_id").set_index("doc_id").filed_on
    return [(code, company["last_year"], filed[company["last_year"]["doc_id"]]) for code, company in published.items()]


@pytest.mark.xfail(strict=True, reason="data/nowcast.json pairs last year's newest document and figures with the first filing's day (nowcast/artefact.py, "
                                       "build). The file is a published output of the registered run and is not rewritten; docs/SPEC.md says how to read it.")
def test_last_years_document_is_published_with_its_own_filing_day(after):
    assert all(block["filed"] == day for _, block, day in _last_years(after[2]))


def test_what_the_wrong_filing_day_touches(after):
    facts = after[2]
    wrong = [code for code, block, day in _last_years(facts) if block["filed"] != day]
    assert len(wrong) == 17
    first = facts[(facts.doc_kind == "annual") & (facts.rel_year == 0) & (facts.amendment == 0) & (facts.source == "statement")]
    first = {(r.code, r.fiscal_year_end, r.metric): r.value for r in first.itertuples()}
    changed = [(code, metric) for code, block, _ in _last_years(facts) for metric in ("revenue", "operating_income")
               if metric in block and abs(first.get((code, block["fy_end"], metric), block[metric]["value"]) - block[metric]["value"]) > 1]
    assert changed == [("4568", "operating_income")], "for the others the amended report repeats the figure"
