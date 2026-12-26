"""Faults in the locked program that are PROVEN and NOT REPAIRED. Each test is an expected failure.

arena/*.py was hashed into the lock of 25 December 2026, so none of it changes quietly. What each fault does, and until when it
does nothing, stands in docs/ARENA.md under "Deviations". None touches a locked forecast or the score of fiscal 2026.
A test here starts to PASS when its fault is repaired, and `strict` then fails the suite: take the mark off.
"""
import datetime as dt
from pathlib import Path

import pytest

from arena import locking, score
from nowcast import panel as inyear
from nowcast.panel import Document, Fact, Panel

ROOT = Path(__file__).resolve().parents[1]
NEXT = dt.date(2027, 11, 25)


def year_later(day):
    return (day + dt.timedelta(days=1)).replace(year=day.year + 1) - dt.timedelta(days=1)


@pytest.fixture(scope="module")
def panel_of_november_2027():
    """The panel as pipeline.extend will give it then: every company of the 2026 lock has filed its year, and the next half-year."""
    now = inyear.read(ROOT / "data" / "inyear")
    more = []
    for c in score.locks_on_file()[0].meta["companies"]:
        end, last = dt.date.fromisoformat(c["fy_end"]), c["R"]["last_year"]
        for kind, period, filed, year_end in (("annual", "FY", dt.date(2027, 6, 20), end), ("half_year", "H1", dt.date(2027, 11, 12), year_later(end))):
            doc = Document(f"{c['code']}-{period}-later", c["code"], kind, False, filed, year_end, period)
            value = {"FY": last * 1.03, "H1": c["R"]["ytd"] * 1.03}[period]
            doc.add(year_end, period, "revenue", c["source"], c["standard"], c["scope"], Fact(value, {"FY": 12, "H1": 6}[period]))
            if period == "H1":
                doc.add(end, "H1", "revenue", c["source"], c["standard"], c["scope"], Fact(c["R"]["ytd"], 6))
            more.append(doc)
    return Panel([d for code in now.by_code for d in now.by_code[code]] + more, now.sector)


def lock_in_november(monkeypatch, panel):
    asked = {}
    monkeypatch.setattr(score, "whole_panel", lambda: panel)
    monkeypatch.setattr(score, "read_until", lambda: dt.date(2027, 11, 22))
    monkeypatch.setattr(locking, "create", lambda folder, panel, year, *rest, **more: asked.update(year=year, panel=panel, hashes=rest[-1]))
    score.lock_now(ROOT / "arena/out/entries", ROOT / "arena/out/real", NEXT)
    return asked


@pytest.mark.xfail(strict=True, raises=locking.LockError, reason="known fault: the next lock reads the frozen panel only, sees fiscal 2026 and refuses")
def test_the_next_lock_can_be_made_from_the_reports_filed_since(monkeypatch, panel_of_november_2027):
    assert lock_in_november(monkeypatch, panel_of_november_2027)["year"] == 2027


@pytest.mark.xfail(strict=True, raises=AssertionError, reason="known fault: a lock names the frozen files only, and the next one will stand on data/live as well")
def test_a_lock_names_every_file_it_stands_on():
    named = set(locking.DATA)
    assert {"data/live/history/facts.csv", "data/live/inyear/facts.csv"} <= named


def test_the_world_these_tests_are_made_in_is_the_one_of_november_2027(panel_of_november_2027):
    """So that the first test fails for its reason and no other: on this panel the rule itself finds the companies of fiscal 2027."""
    found = locking.company_years(panel_of_november_2027, 2027, NEXT)
    assert sum(c["set"] == "evidence" for c in found) > 100
