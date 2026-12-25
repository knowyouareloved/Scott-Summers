"""The in-year panel read two ways: through this package's loader and through the pipeline's own doors.

The forecaster's review of the pipeline's panel, kept as a test: on the synthetic panel the two
loaders must agree on every information point, on what each in-year report says on sampled days
(this year's figure, the comparative column, last year's full year, each from the document the
protocol names), on every past share of a year, and the full-year rows must be the annual
panel's own figures. A disagreement is a fault in one of the two; neither is trusted alone.
"""
import collections
import datetime as dt
import json
import os
from pathlib import Path

import pytest

from lab import facts as annual
from nowcast import backtest, config
from nowcast import panel as mine
from pipeline import inyear as iy

ROOT = Path(__file__).resolve().parents[1]
# NOWCAST_REVIEW_PANEL=data/inyear runs the same comparison on the real panel (it reads no outcome against a forecast).
PANEL = ROOT / os.environ.get("NOWCAST_REVIEW_PANEL", "data/inyear_synthetic")
ANNUAL = ROOT / "data" / ("history_synthetic" if PANEL.name.endswith("synthetic") else "history")
SYNTHETIC = bool(json.loads((PANEL / "manifest.json").read_text(encoding="utf-8")).get("synthetic"))


@pytest.fixture(scope="module")
def both():
    return iy.read_csv(PANEL / "facts.csv"), mine.read(PANEL)


def test_the_two_loaders_date_every_information_point_alike(both):
    rows, panel = both
    calendar: dict[tuple[str, str], dict[str, str]] = collections.defaultdict(dict)
    for day, code, fy_end, point in backtest.calendar(panel):
        calendar[(code, fy_end.isoformat())][point] = day.isoformat()
    checked = 0
    for (code, fy_end), periods in iy.information_points(rows).items():
        for period, day in periods.items():
            if period == "FY":          # the annual report of a year is the start point of the next
                found = calendar.get((code, backtest.next_year_end(dt.date.fromisoformat(fy_end)).isoformat()), {}).get("start")
            else:
                assert period in config.IN_YEAR, f"a period this package does not know: {period}"
                found = calendar.get((code, fy_end), {}).get(period)
            assert found == day, (code, fy_end, period)
            checked += 1
    assert checked > 1400


def test_the_two_loaders_read_the_same_evidence_on_the_same_day(both):
    rows, panel = both
    days = sorted({day for day, *_ in backtest.calendar(panel)})
    by_document: dict[tuple, float] = {}
    for r in rows:
        if r["basis"] == "ytd" and r["metric"] in ("revenue", "operating_income"):
            by_document.setdefault((r["doc_id"], r["fiscal_year_end"], r["period"], r["metric"], r["source"], r["scope"]), float(r["value"]))
    checked, reasons = 0, collections.Counter()
    for day in days[::40]:
        cut = panel.as_of(day)
        own = {source: iy.as_of(rows, day.isoformat(), source=source, own=True) for source in config.SOURCES}
        for code in cut.codes:
            view = cut.view(code)
            for period in config.IN_YEAR:
                for fy_end in view.years(period):
                    e = view.evidence(fy_end, period)
                    if isinstance(e, str):
                        reasons[e] += 1
                        continue
                    scope = view.own(fy_end, period).scope()
                    key = lambda year, per, metric: (code, year.isoformat(), per, metric, "ytd", scope)      # noqa: E731
                    # this year's figure: the report of the period, its latest version (the pipeline's own=True)
                    assert float(own[e.source][key(e.fy_end, period, "revenue")]["value"]) == e.ytd
                    assert own[e.source][key(e.fy_end, period, "revenue")]["doc_id"] == e.doc_id
                    # last year's full year: last year's own annual report, amendments by the day included (A2)
                    assert float(own[e.source][key(e.prev_end, "FY", "revenue")]["value"]) == e.fy_prev
                    # the comparative column: the same document as this year's figure
                    assert by_document[(e.doc_id, e.prev_end.isoformat(), period, "revenue", e.source, scope)] == e.ytd_prev
                    assert e.rest_prev == e.fy_prev - e.ytd_prev
                    if e.op_ytd is not None:
                        assert any(float(own[source][key(e.fy_end, period, "operating_income")]["value"]) == e.op_ytd
                                   for source in config.SOURCES if key(e.fy_end, period, "operating_income") in own[source])
                    checked += 1
    assert checked > 3000
    if SYNTHETIC:
        assert reasons["standard_changed"] > 0 and reasons["irregular_period"] > 0, "the panel's traps are met on the way"


def test_a_past_share_is_the_years_own_report_over_its_own_annual_report(both):
    rows, panel = both
    own = iy.as_of(rows, None, source="statement", own=True)
    checked = 0
    for code in panel.codes:
        view = panel.view(code)
        for period in config.IN_YEAR:
            for fy_end, share in view.shares(period):
                part = own.get((code, fy_end.isoformat(), period, "revenue", "ytd", "consolidated"))
                whole = own.get((code, fy_end.isoformat(), "FY", "revenue", "ytd", "consolidated"))
                if part is not None and whole is not None and part["standard"] == whole["standard"]:
                    assert share == pytest.approx(float(part["value"]) / float(whole["value"]), rel=1e-12), (code, fy_end, period)
                    checked += 1
    assert checked > 800


def test_the_full_year_rows_are_the_annual_panels_figures(both):
    _, panel = both
    old = annual.read(ANNUAL)
    checked = 0
    for document in old.documents():
        twin = next(d for d in panel.by_code[document.code] if d.doc_id == document.doc_id)
        assert twin.period == "FY" and twin.filed_on == document.filed_on and twin.amendment == (document.doc_type == annual.AMENDMENT)
        for (metric, year_end, standard, scope, source), value in document.values.items():
            if metric in ("revenue", "operating_income"):
                assert twin.values[(year_end, "FY", metric, source, standard, scope)].value == value.value
                checked += 1
    assert checked > 3000


def test_the_nine_month_year_is_no_evidence_here_and_irregular_there(both):
    rows, panel = both
    odd = {(r["code"], r["fiscal_year_end"]) for r in rows if "irregular_period" in r["flags"]}
    assert odd or not SYNTHETIC, "the synthetic panel plants a moved year end"
    for code, fy_end in sorted(odd):
        view = panel.view(code)
        for period in config.IN_YEAR:
            found = view.evidence(dt.date.fromisoformat(fy_end), period)
            assert isinstance(found, str), (code, fy_end, period, "a year that is not twelve months is never evidence")
