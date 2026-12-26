"""The study of Spendscape's "Plan ahead", counted again: the row file against the study's own summary, by a program that shares no code with it."""
import gzip
import hashlib
import json
import math
from pathlib import Path

import pytest

from lab.household import plan_check

OUT = Path(__file__).resolve().parents[1] / "lab" / "out" / "household" / "plan"
SEED = 171224718
DOCUMENT = Path(__file__).resolve().parents[2] / "spendscape" / "docs" / "PLAN-AHEAD.md"


@pytest.fixture(scope="module")
def rows():
    return plan_check.read(OUT / f"{SEED}-rows.jsonl.gz")


def test_the_seed_is_the_hash_of_the_commit_that_fixed_the_bar():
    assert int("a34ae8e", 16) == SEED


def test_the_row_file_is_the_one_the_paper_names(rows):
    raw = gzip.decompress((OUT / f"{SEED}-rows.jsonl.gz").read_bytes())
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == json.loads((OUT / f"{SEED}.json").read_text())["rows"]
    if DOCUMENT.exists():
        assert digest in DOCUMENT.read_text(encoding="utf-8")
    assert len({row["k"] for row in rows}) == 3600


def test_both_programs_find_the_same_shares_and_the_same_verdicts(rows):
    study = json.loads((OUT / f"{SEED}.json").read_text())["leads"]
    for lead, found in plan_check.verdicts(rows).items():
        theirs = study[str(lead)]
        for pool in ("everyday", "hard", "second"):
            assert found["n"][pool] == theirs["groups"][pool]["n"]
            assert found["held"][pool] == pytest.approx(theirs["groups"][pool]["held"], abs=1e-12)
        for kind, share in found["kinds"].items():
            assert share == pytest.approx(theirs["kinds"][kind]["share"], abs=1e-12)
        for ours, name in zip(found["miss"], ("miss", "shippedMiss", "plainMiss")):
            assert ours == pytest.approx(theirs["groups"]["everyday"][name], rel=1e-9)
        for ours, name in zip(found["score"], ("score", "shippedScore", "plainScore")):
            assert ours == pytest.approx(theirs["groups"]["everyday"][name], rel=1e-9)
        assert found["chances_apart"] == pytest.approx(theirs["chances"]["everyday"]["average"], abs=1e-12)
        assert found["after_a_break"] == pytest.approx(theirs["groups"]["broken before"]["held"], abs=1e-12)
        assert found["bill"] == pytest.approx(theirs["bill"]["held"], abs=1e-12)
        assert found["bar"] == theirs["bar"] and found["passes"] == theirs["passes"]


def test_six_months_passed_and_eleven_failed(rows):
    found = plan_check.verdicts(rows)
    assert [lead for lead, f in found.items() if f["passes"]] == [0, 1, 3, 6]
    assert [name for name, ok in found[11]["bar"].items() if not ok] == ["a"]
    # What the page prints about lives that changed (spendscape/src/ui/plan.js, TESTED).
    broken = [plan_check.held(r) for r in rows if r["group"] == "broken after" and r["lead"] <= 6]
    shifted = [plan_check.held(r) for r in rows if r["group"] == "unseen" and 1 <= r["lead"] <= 6]
    assert (sum(broken), len(broken), sum(shifted), len(shifted)) == (406, 770, 39, 175)


def test_the_counting_itself_on_a_case_done_by_hand():
    row = {"typical": 100.0, "truth": 130.0, "months": 1.0, "lo": 90.0, "hi": 120.0}
    assert not plan_check.held(row)
    assert plan_check.interval_score([row], lambda r: r["lo"], lambda r: r["hi"]) == pytest.approx((30 + 10 * 10) / 100)
    assert plan_check.fifths([{"chance": 0.7, "truth": 1, "asked": 2}, {"chance": 0.6, "truth": 3, "asked": 2}]) == [(2, pytest.approx(0.65), 0.5)]
    assert math.isnan(plan_check.share([]))
