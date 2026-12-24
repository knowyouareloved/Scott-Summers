"""The REAL in-year panel (data/inyear), once it is held: that it follows
from the kept reports, that its full-year rows are the annual panel's, and
that every disagreement the panel has with itself is either explained by a
documented rule or has been read in the filing and written down.

Skipped while data/inyear holds no panel. No figure of any company is
asserted here: only that the files agree with each other."""
import datetime as dt
import json
from pathlib import Path

import pytest

from pipeline import inyear as iy, panel as pn

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "inyear"
pytestmark = pytest.mark.skipif(not (OUT / "facts.csv").exists(), reason="no real in-year panel held yet")


@pytest.fixture(scope="module")
def rows():
    return iy.read_csv(OUT / "facts.csv")


def test_the_committed_panel_follows_from_the_reports_held():
    assert iy.main(["--check"]) == 0
    manifest = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["synthetic"] is False and "EDINET" in manifest["source"] and manifest["schema"] == iy.SCHEMA
    assert manifest["unreadable"] == [], "a held report gave no rows: read it, then fix the reader or list it"


def test_as_of_is_the_day_in_japan_and_the_documents_say_up_to_when(rows):
    """`as_of` is the calendar day in Japan on which the files were built, one day later than the last full day of filings."""
    manifest = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    built = dt.datetime.fromisoformat(manifest["generated_at"]).astimezone(dt.timezone(dt.timedelta(hours=9)))
    assert manifest["as_of"] == built.date().isoformat()
    last_full_day = built.date() - dt.timedelta(days=1)
    assert max(r["filed_on"] for r in rows) <= last_full_day.isoformat()
    words = f"eports filed up to {last_full_day.day} {last_full_day:%B %Y}"
    for name in ("data/INYEAR.md", "docs/SPEC.md", "docs/NOWCAST.md"):
        assert words in (ROOT / name).read_text(encoding="utf-8"), name


def test_full_year_rows_are_the_annual_panels_rows_cell_for_cell(rows):
    annual = {(r["doc_id"], r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"], r["element"],
               r["context"], r["rel_year"], r["primary"]): r
              for r in pn.read_csv(ROOT / "data" / "history" / "facts.csv") if r["metric"] in iy.METRICS}
    # (the annual panel holds six net-income rows twice, once as the row that speaks and once not: one company's
    # statement line is read by two mappings. Equal values; `primary` tells them apart.)
    ours = [r for r in rows if r["period"] == "FY"]
    assert len(ours) == len(annual) > 0
    for r in ours:
        t = annual[(r["doc_id"], r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"],
                    r["element"], r["context"], r["rel_year"], r["primary"])]
        assert (t["value"], t["filed_on"], t["primary"]) == (r["value"], r["filed_on"], r["primary"])
    manifest = json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    theirs = json.loads((ROOT / "data" / "history" / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["annual_panel"]["facts_sha256"] == theirs["files"]["facts.csv"]["sha256"]


def test_every_in_year_row_names_its_document_element_context_and_day(rows):
    for r in rows:
        assert r["doc_id"] and r["element"] and r["context"] and len(r["filed_on"]) == 10
        assert r["doc_kind"] in ("quarterly", "half_year", "annual") and r["basis"] in ("ytd", "single")
        if r["period"] != "FY":
            assert r["period_start"] < r["period_end"] <= r["doc_period_end"] <= r["filed_on"]
            assert r["unit"] in ("JPY", "ratio")
    keys = [(r["doc_id"], *iy.key_of(r)) for r in rows if r["primary"]]
    assert len(keys) == len(set(keys)), "two rows speak for one document, period, metric and basis"


def test_only_context_names_that_were_seen_in_real_reports_are_read(rows):
    names = {r["context"].split("Duration")[0] for r in rows if r["period"] != "FY"}
    assert names <= set(iy.SPANS), names - set(iy.SPANS)


def test_every_disagreement_is_explained_by_a_rule_or_has_been_read(rows):
    """data/inyear/reviewed.json: {"<check> <code> <fiscal_year_end> <period> <metric>": "what the filing shows"}
    for the findings no rule explains. A finding that is in neither is a fault to look at."""
    got = iy.consistency(rows)
    assert json.loads((OUT / "checks.json").read_text(encoding="utf-8")) == json.loads(json.dumps(got))
    reviewed = json.loads((OUT / "reviewed.json").read_text(encoding="utf-8")) if (OUT / "reviewed.json").exists() else {}
    name = lambda f: " ".join((f["check"], f["code"], f["fiscal_year_end"], f["period"], f["metric"])).strip()  # noqa: E731
    open_ = sorted(name(f) for f in got["findings"] if not f["explained_by"] and name(f) not in reviewed)
    assert open_ == [], f"{len(open_)} findings nobody has read"
    stale = sorted(set(reviewed) - {name(f) for f in got["findings"]} - {"note"})
    assert stale == [], "reviewed.json explains findings that no longer exist"
    assert all(len(str(v)) > 20 for k, v in reviewed.items()), "a reason, not a tick"


def test_known_on_a_day_never_shows_a_later_document(rows):
    for day in ("2018-01-01", "2020-06-30", "2023-11-15", "2026-12-01"):
        known = iy.as_of(rows, day)
        assert all(r["filed_on"] <= day for r in known.values())
        own = iy.as_of(rows, day, own=True)
        assert all(r["rel_year"] == 0 for r in own.values()) and set(own) <= set(known)


def test_a_frozen_panel_and_its_parser_are_as_frozen_or_the_change_is_a_listed_deviation():
    problems = iy.frozen_problems(OUT)
    if problems is None:
        pytest.skip("the real in-year panel is not frozen yet")
    assert problems == [], "run `python -m pipeline.inyear --deviate REASON AGREED_WITH` once THINKER has agreed"
