"""The backtest cannot see the future: three plants, and no forecast made before them may move.

1. future values: every figure in every document filed after the cut day becomes absurd, in the
   in-year panel AND in the annual panel round 1's start-of-year rules read;
2. a restated quarter: after the cut day, amendments to in-year reports filed before it, and next
   year's reports restating those quarters as their comparatives, with absurd figures;
3. a late filing: reports about periods that closed long before the cut day, filed after it
   (a quarter that was missing, an annual report for an old year).

Compared bit for bit: the point, the 19 quantiles, the count of errors behind them, the fitted
carry and the status of every forecast whose day is on or before the cut. (Truth columns may
differ: the truth is read from the future by design.)
"""
import copy
import datetime as dt

import numpy as np
import pandas as pd
import pytest

from lab import facts as annual_facts
from nowcast import backtest, prior, synth
from nowcast.panel import FY, OPERATING_INCOME, REVENUE, Document, Fact, Panel

CUT = dt.date(2021, 9, 30)
WORLD = synth.World(companies=20, sectors=3, first_report=2015, last_cohort=2023, half_year_from=2022)
FORECAST = ["origin", "code", "target", "point", "fy_end", "status", "entry", "value", "n_errors", *backtest.QCOLS,
            "fell_back", "floor", "doc_id", "ytd", "rest_prev", "y", "share_prev", "rev0", "restated", "standard", "source",
            "carry_b", "carry_b_sector", "carry_se", "carry_tau", "carry_n", "carry_winsorised"]


def made_by(table: pd.DataFrame, day: dt.date = CUT) -> pd.DataFrame:
    return table[table.origin <= day.isoformat()][FORECAST].reset_index(drop=True)


@pytest.fixture(scope="module")
def world():
    panel, annual, _ = synth.make(WORLD, seed=5)
    priors = prior.from_table(prior.compute(annual))
    return panel, annual, priors, backtest.run(panel, priors)


def same(a: pd.DataFrame, b: pd.DataFrame) -> None:
    assert len(a) == len(b) and len(a) > 2000
    pd.testing.assert_frame_equal(a, b, check_exact=True)


def test_the_cut_holds_forecasts_at_every_point_and_with_ranges(world):
    before = made_by(world[3])
    assert set(before.point) == {"start", "Q1", "H1", "Q3"}
    assert before.q10.notna().sum() > 500 and before.carry_b.notna().sum() > 500, "the plants must have something to move"


def test_stopping_the_backtest_at_the_cut_changes_nothing_before_it(world):
    panel, _, priors, full = world
    same(made_by(full), made_by(backtest.run(panel, priors, until=CUT)))


def test_planted_future_values_move_nothing(world):
    panel, annual, _, full = world
    planted = []
    for document in panel.documents():
        document = copy.deepcopy(document)
        if document.filed_on > CUT:
            document.values = {key: Fact(fact.value * 1000 + 7, fact.months) for key, fact in document.values.items()}
        planted.append(document)
    old = []
    for document in annual.documents():
        document = copy.deepcopy(document)
        if document.filed_on > CUT:
            document.values = {key: annual_facts.Value(value.value * 1000 + 7) for key, value in document.values.items()}
        old.append(document)
    priors = prior.from_table(prior.compute(annual_facts.Facts(old, annual.sector, synthetic=True)))
    moved = backtest.run(Panel(planted, panel.sector, True), priors)
    same(made_by(full), made_by(moved))
    after = moved[(moved.origin > CUT.isoformat()) & (moved.entry == "rest")].value.to_numpy()
    assert np.nanmax(after) > np.nanmax(full[full.entry == "rest"].value.to_numpy()) + 3, "the plant is real: later forecasts do move"


def test_a_planted_restated_quarter_moves_nothing(world):
    panel, _, priors, full = world
    extra = []
    for document in panel.documents():
        if document.period == FY or document.filed_on > CUT or document.amendment:
            continue
        # an amendment to a report filed before the cut, arriving after it, with absurd figures
        amended = Document(document.doc_id + "Z", document.code, document.kind, True, CUT + dt.timedelta(days=20),
                           document.fiscal_year_end, document.period)
        amended.values = {key: Fact(fact.value * 50, fact.months) for key, fact in document.values.items()}
        extra.append(amended)
    planted = list(panel.documents()) + extra
    # and next year's reports (filed after the cut) restate those quarters as their comparatives
    for k, document in enumerate(planted):
        if document.filed_on > CUT and document.period != FY and not document.doc_id.endswith("Z"):
            document = copy.deepcopy(document)
            document.values = {key: (Fact(fact.value * 0.02, fact.months) if key[0] != document.fiscal_year_end else fact)
                               for key, fact in document.values.items()}
            planted[k] = document
    moved = backtest.run(Panel(planted, panel.sector, True), priors)
    same(made_by(full), made_by(moved))
    assert not made_by(full, dt.date(2030, 1, 1)).equals(made_by(moved, dt.date(2030, 1, 1))), "the plant is real"


def test_a_planted_late_filing_moves_nothing(world):
    panel, _, priors, full = world
    held = {(d.code, d.fiscal_year_end, d.period) for d in panel.documents()}
    late = []
    for code in panel.codes:
        years = sorted({d.fiscal_year_end for d in panel.by_code[code] if d.filed_on < CUT - dt.timedelta(days=400)})
        if len(years) < 3:
            continue
        for period in ("Q3", "Q1"):                         # a quarter of an old year that was never filed ... or filed again as a second original
            year_end, before = years[-1], years[-2]
            document = Document(f"L{code}{period}", code, "quarterly", False, CUT + dt.timedelta(days=3), year_end, period)
            for metric in (REVENUE, OPERATING_INCOME):
                document.add(year_end, period, metric, "statement", "JGAAP", "consolidated", Fact(9e15, 9.0 if period == "Q3" else 3.0))
                document.add(before, period, metric, "statement", "JGAAP", "consolidated", Fact(1.0, 9.0 if period == "Q3" else 3.0))
            if (code, year_end, period) not in held or period == "Q1":
                late.append(document)
        # an annual report for a year before the panel's first, filed after the cut
        first = min(d.fiscal_year_end for d in panel.by_code[code])
        old = Document(f"L{code}FY", code, "annual", False, CUT + dt.timedelta(days=5), first - dt.timedelta(days=365), FY)
        for metric in (REVENUE, OPERATING_INCOME):
            for source in ("statement", "summary"):
                old.add(old.fiscal_year_end, FY, metric, source, "JGAAP", "consolidated", Fact(9e15, 12.0))
        late.append(old)
    assert len(late) > 30
    moved = backtest.run(Panel(list(panel.documents()) + late, panel.sector, True), priors)
    kept = moved[~moved.doc_id.isin({d.doc_id for d in late})]
    same(made_by(full), made_by(kept))


def test_a_report_that_arrives_late_is_an_information_point_on_its_own_day_only(world):
    """A Q1 report filed after the half-year report exists from its filing day, and what it says is used from then."""
    panel = world[0]
    code = panel.codes[0]
    amended = {d.doc_id[:-1] for d in panel.by_code[code] if d.amendment}
    target = [d for d in panel.by_code[code] if d.period == "Q1" and not d.amendment and d.doc_id not in amended][3]
    moved_day = target.filed_on + dt.timedelta(days=200)
    documents = [copy.deepcopy(d) for d in panel.documents() if d.doc_id != target.doc_id]
    late = copy.deepcopy(target)
    late.filed_on = moved_day
    points = [(day, point) for day, c, fy_end, point in backtest.calendar(Panel(documents + [late], panel.sector, True))
              if c == code and fy_end == target.fiscal_year_end]
    assert (moved_day, "Q1") in points and [p for _, p in points].index("Q1") > [p for _, p in points].index("H1")
    cut = Panel(documents + [late], panel.sector, True).as_of(moved_day - dt.timedelta(days=1))
    assert cut.view(code).evidence(target.fiscal_year_end, "Q1") == "no_report"
