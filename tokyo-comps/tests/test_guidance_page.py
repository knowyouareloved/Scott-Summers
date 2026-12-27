"""home/tools/company.py: what the two readers entered, as the page "Who is closer?" gets it. Every number here is invented."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from guidance import entry as g

SPEC = importlib.util.spec_from_file_location("company_page", Path(__file__).resolve().parents[2] / "home" / "tools" / "company.py")
page = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(page)

FYE, DAY = "2027-03-31", "2026-11-12"


def row(said_on: str, low="", high="", kind="point", usable="yes", why="", **more):
    high = high or low
    return {"code": "0001", "fiscal_year_end": FYE, "target": "R", "release": "H1", "said_on": said_on, "kind": kind, "low": low, "high": high,
            "middle": (low + high) // 2 if low else "", "usable": usable, "why_not": why, "watched_until": DAY, **more}


def word(*numbers, disputes=()):
    return page.own_word(numbers, disputes, "0001", FYE, "R", DAY)


M = 10**6


def test_a_number_two_ends_and_none():
    assert word(row("2026-11-05", 500 * M)) == {"value": 500, "on": "2026-11-05"}
    assert word(row("2026-11-05", 480 * M, 520 * M, "range")) == {"low": 480, "high": 520, "on": "2026-11-05"}
    assert word() is None
    for kind in ("none", "words", "other_period", "withdrawn"):
        assert word(row("2026-11-05", kind=kind, usable="no", why=kind)) == {"kind": kind, "on": "2026-11-05"}


@pytest.mark.parametrize("why", ["other_measure", "measure_not_checked", "open_dispute", "later_notice_not_looked_for"])
def test_a_number_that_did_not_pass_is_never_shown(why):
    assert word(row("2026-11-05", 500 * M, usable="no", why=why)) == {"kind": "not_used", "on": "2026-11-05"}


def test_two_readers_who_disagree_have_read_it():
    assert word(disputes=[{"code": "0001", "fiscal_year_end": FYE}]) == {"kind": "not_used"}
    assert word(disputes=[{"code": "0002", "fiscal_year_end": FYE}]) is None


def test_since_when_and_what_before():
    may, aug, nov, late = (row("2026-05-09", 480 * M), row("2026-08-05", 500 * M), row("2026-11-05", 500 * M), row("2026-11-20", 900 * M))
    assert word(may, aug, nov, late) == {"value": 500, "on": "2026-11-05", "since": "2026-08-05", "before": 480}   # and nothing said after the day
    assert word(aug, nov) == {"value": 500, "on": "2026-11-05", "since": "2026-08-05"}
    assert word(may, nov) == {"value": 500, "on": "2026-11-05", "before": 480}
    assert word(row("2026-05-09", usable="no", why="words", kind="words"), nov) == {"value": 500, "on": "2026-11-05"}


def test_the_page_today_holds_no_company_number():
    """As long as no company has a yes in sources.csv the readers' files are empty, and so is the page."""
    if g.allowed(g.rows_of(g.FOLDER / "sources.csv", g.SOURCE_COLUMNS)):
        pytest.skip("a company may be read now")
    assert all(c[t] is None or c[t]["said"] is None for c in page.build()["companies"] for t in ("R", "O"))


def test_a_page_made_from_another_folder_than_the_readers_own_is_marked_as_a_test(tmp_path):
    """home/build.mjs refuses a contest.json with "test": true, so numbers invented for a trial cannot become the page by mistake."""
    (tmp_path / "readings").mkdir()
    for name, columns in (("sources.csv", g.SOURCE_COLUMNS), ("decisions.csv", g.DECISION_COLUMNS), ("readings/A.csv", g.READING_COLUMNS), ("readings/B.csv", g.READING_COLUMNS)):
        (tmp_path / name).write_text(",".join(columns) + "\n", encoding="utf-8")
    assert page.build(tmp_path)["test"] is True
    assert page.build()["test"] is False
