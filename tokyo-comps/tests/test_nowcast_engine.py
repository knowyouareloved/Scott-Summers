"""The panel as known on a day, the information points, and every baseline's arithmetic on a panel written by hand."""
import datetime as dt
import math

import numpy as np
import pytest

from nowcast import backtest, config, engine
from nowcast.panel import FY, OPERATING_INCOME, REVENUE, Completed, Document, Evidence, Fact, Panel
from nowcast.prior import Prior

D = dt.date
Y18, Y19, Y20 = D(2018, 3, 31), D(2019, 3, 31), D(2020, 3, 31)


def doc(doc_id, filed, year_end, period, figures, amendment=False, kind=None, months=None, standard="JGAAP"):
    """figures: {(year_end, period, metric): value}, stated in the statements and the summary alike."""
    document = Document(doc_id, "0001", kind or ("annual" if period == FY else "quarterly"), amendment, filed, year_end, period)
    for (end, per, metric), value in figures.items():
        for source in ("statement", "summary"):
            document.add(end, per, metric, source, standard, "consolidated", Fact(value, months or float(config.MONTHS[per])))
    return document


def small(extra=(), drop=()):
    """One company, year end March. FY2018: 1000 revenue (H1 400), profit 100 (H1 30). FY2019 H1: 440 and 45."""
    documents = [
        doc("A17", D(2017, 6, 25), D(2017, 3, 31), FY, {(D(2017, 3, 31), FY, REVENUE): 900, (D(2017, 3, 31), FY, OPERATING_INCOME): 80}),
        doc("H18", D(2017, 11, 10), Y18, "H1", {(Y18, "H1", REVENUE): 400, (D(2017, 3, 31), "H1", REVENUE): 380,
                                                 (Y18, "H1", OPERATING_INCOME): 30, (D(2017, 3, 31), "H1", OPERATING_INCOME): 25}),
        doc("A18", D(2018, 6, 25), Y18, FY, {(Y18, FY, REVENUE): 1000, (D(2017, 3, 31), FY, REVENUE): 900,
                                              (Y18, FY, OPERATING_INCOME): 100, (D(2017, 3, 31), FY, OPERATING_INCOME): 80}),
        doc("H19", D(2018, 11, 12), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 400,
                                                 (Y19, "H1", OPERATING_INCOME): 45, (Y18, "H1", OPERATING_INCOME): 30}),
        doc("A19", D(2019, 6, 24), Y19, FY, {(Y19, FY, REVENUE): 1080, (Y18, FY, REVENUE): 1000,
                                              (Y19, FY, OPERATING_INCOME): 120, (Y18, FY, OPERATING_INCOME): 100}),
    ]
    return Panel([d for d in documents if d.doc_id not in drop] + list(extra), {"0001": "retail"}, synthetic=True)


PRIORS = {("0001", Y18): Prior(D(2018, 6, 25), growth=0.02, growth_rule="rw", growth_pool=0.03, growth_sd=0.05,
                               profit=0.11, profit_rule="rw", profit_pool=0.105, margin_sd=0.02)}


def task(panel, day=D(2018, 11, 12)):
    return backtest.task_of(panel, panel.as_of(day), day, "0001", Y19, "H1", PRIORS)


def test_evidence_and_identities_by_hand():
    t, reason = task(small())
    e = t.evidence
    assert reason == "" and isinstance(e, Evidence)
    assert (e.ytd, e.ytd_prev, e.fy_prev, e.rest_prev) == (440, 400, 1000, 600) and e.share == pytest.approx(0.4)
    assert e.y == pytest.approx(math.log(1.1)) and not e.restated
    assert (e.op_ytd, e.op_rest_prev) == (45, 70) and e.op_progress_prev == pytest.approx(0.3)
    assert e.y_op == pytest.approx(15 / 400), "change of profit so far per unit of last year's revenue in the same months"
    assert t.rev0 == 1000
    assert t.shares == (pytest.approx(380 / 900), pytest.approx(0.4)), "FY2017 from the next year's comparative, FY2018 from its own report"
    assert t.progress == (pytest.approx(25 / 80), pytest.approx(0.3))


def test_baselines_are_the_arithmetic_they_are_named_for():
    t, _ = task(small())
    revenue = engine.forecast(t, "R", _empty())
    assert revenue["rw"].point == pytest.approx(math.log(1000))
    assert revenue["start"].point == pytest.approx(math.log(1000) + 0.02)
    assert revenue["rest"].point == pytest.approx(math.log(440 + 600)), "year to date plus last year's rest"
    assert revenue["carried"].point == pytest.approx(math.log(440 + 600 * 1.1)), "the rest grows like the year to date"
    assert revenue["share"].point == pytest.approx(math.log(440 / ((380 / 900 + 0.4) / 2))), "year to date over the own mean share"
    profit = engine.forecast(t, "O", _empty())
    assert profit["rw"].point == pytest.approx(0.100) and profit["start"].point == pytest.approx(0.11)
    assert profit["rest"].point == pytest.approx((45 + 70) / 1000)
    assert profit["carried"].point == pytest.approx(45 / 0.3 / 1000) and not profit["carried"].fell_back
    assert profit["share"].point == pytest.approx(45 / ((25 / 80 + 0.3) / 2) / 1000)
    assert "carry" not in revenue and "bayes" not in revenue and "qreg" not in revenue, "nothing fitted, nothing forecast under those names"


def _empty():
    return engine.Training([], [], [])


def test_where_round_1_made_no_forecast_start_is_no_change_under_its_own_name():
    """The baseline never removes a cell (protocol, Part I-A): fewer than three usable years at the start of the year."""
    panel = small()
    t, reason = backtest.task_of(panel, panel.as_of(D(2018, 11, 12)), D(2018, 11, 12), "0001", Y19, "H1", {})
    assert reason == "" and t.prior is None
    for target in ("R", "O"):
        assert engine.forecastable(t, target) is None
        made = engine.forecast(t, target, _empty())
        assert made["start"].fell_back and made["start"].point == made["rw"].point and not made["rw"].fell_back
    half = {("0001", Y18): Prior(D(2018, 6, 25), growth=0.02, growth_rule="rw")}          # growth, but no margin history
    t, _ = backtest.task_of(panel, panel.as_of(D(2018, 11, 12)), D(2018, 11, 12), "0001", Y19, "H1", half)
    assert not engine.forecast(t, "R", _empty())["start"].fell_back and engine.forecast(t, "O", _empty())["start"].fell_back


def test_profit_progress_rules_fall_back_outside_the_band_and_say_so():
    # last year's profit to date, as this year's report prints it, is 5 of 100: outside [0.10, 1.00]
    thin = doc("H19", D(2018, 11, 12), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 400,
                                                    (Y19, "H1", OPERATING_INCOME): 45, (Y18, "H1", OPERATING_INCOME): 5})
    t, _ = task(small(extra=[thin], drop=("H19",)))
    profit = engine.forecast(t, "O", _empty())
    assert t.evidence.op_progress_prev == pytest.approx(0.05)
    assert profit["carried"].fell_back and profit["carried"].point == profit["rest"].point == pytest.approx((45 + 95) / 1000)
    assert not profit["share"].fell_back, "its own past rates (25 of 80, 30 of 100) are inside the band"
    # one past rate outside the band: the share rule falls back, the carried rule does not
    low = doc("H18", D(2017, 11, 10), Y18, "H1", {(Y18, "H1", REVENUE): 400, (D(2017, 3, 31), "H1", REVENUE): 380,
                                                   (Y18, "H1", OPERATING_INCOME): 5, (D(2017, 3, 31), "H1", OPERATING_INCOME): 25})
    t, _ = task(small(extra=[low], drop=("H18",)))
    profit = engine.forecast(t, "O", _empty())
    assert profit["share"].fell_back and profit["share"].point == profit["rest"].point and not profit["carried"].fell_back


def test_one_basis_per_ratio_when_the_comparative_was_restated():
    """The change so far is measured inside this year's report; last year's rest is last year's annual report minus
    the comparative column as this year's report prints it (docs/NOWCAST.md, section 2), and the restatement is flagged."""
    restated = doc("H19", D(2018, 11, 12), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 420,
                                                        (Y19, "H1", OPERATING_INCOME): 45, (Y18, "H1", OPERATING_INCOME): 30})
    t, _ = task(small(extra=[restated], drop=("H19",)))
    assert t.evidence.y == pytest.approx(math.log(440 / 420)) and t.evidence.rest_prev == 580 and t.evidence.restated


def test_without_last_years_own_report_nothing_changes_but_the_share_history():
    t, _ = task(small(drop=("H18",)))
    assert t.evidence.rest_prev == 600 and not t.evidence.restated
    assert t.shares == (pytest.approx(0.4),), "a past share comes from the next year's comparative column where the own report is not held"
    assert engine.forecast(t, "R", _empty())["share"].point == pytest.approx(math.log(440 / 0.4))


def test_a_past_share_prefers_the_years_own_report():
    restated = doc("H19", D(2018, 11, 12), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 420})
    assert task(small(extra=[restated], drop=("H19",)))[0].shares[-1] == pytest.approx(0.4), "400 of 1000 as first reported, not the restated 420"


def test_an_in_year_report_filed_after_its_years_annual_report_is_no_information_point():
    panel = small()
    _, reason = backtest.task_of(panel, panel.as_of(D(2019, 7, 1)), D(2019, 7, 1), "0001", Y19, "H1", PRIORS)
    assert reason == "after_annual_report"


def test_a_start_point_after_the_years_own_annual_report_is_no_forecast_and_no_error_for_any_range():
    """An annual report for an old year that arrives late (tests/test_nowcast_leak.py plants one) would otherwise make a
    'forecast' whose truth was filed years before, and that error would sit in the pools of every forecast since."""
    late = doc("A18", D(2019, 9, 1), Y18, FY, {(Y18, FY, REVENUE): 1000, (Y18, FY, OPERATING_INCOME): 100})
    panel = small(extra=[late], drop=("A18", "H19"))
    assert (D(2019, 9, 1), "0001", Y19, "start") in backtest.calendar(panel)
    _, reason = backtest.task_of(panel, panel.as_of(D(2019, 9, 1)), D(2019, 9, 1), "0001", Y19, "start", PRIORS)
    assert reason == "after_annual_report"
    table = backtest.run(panel, PRIORS)
    assert set(table[(table.point == "start") & (table.fy_end == Y19.isoformat())].status) == {"after_annual_report"}


def test_an_information_point_is_the_first_filing_and_an_amendment_never_moves_it():
    amended = doc("H19A", D(2018, 12, 20), Y19, "H1", {(Y19, "H1", REVENUE): 450, (Y18, "H1", REVENUE): 400}, amendment=True)
    panel = small(extra=[amended])
    points = [(day, point) for day, _, fy_end, point in backtest.calendar(panel) if fy_end == Y19]
    assert points == [(D(2018, 6, 25), "start"), (D(2018, 11, 12), "H1")]
    assert task(panel)[0].evidence.ytd == 440, "on the day of the point the amendment does not exist"
    assert task(panel, D(2018, 12, 20))[0].evidence.ytd == 450, "from its own day it is the latest version"
    assert panel.first_report("0001", Y19, "H1").doc_id == "H19"


def test_an_in_year_report_filed_before_last_years_annual_report_has_no_base_year():
    t, reason = backtest.task_of(small(), small().as_of(D(2017, 11, 10)), D(2017, 11, 10), "0001", Y18, "H1", PRIORS)
    assert reason == "" and t.rev0 == 900
    early = doc("H19", D(2018, 6, 1), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 400})
    panel = small(extra=[early], drop=("H19",))
    _, reason = backtest.task_of(panel, panel.as_of(D(2018, 6, 1)), D(2018, 6, 1), "0001", Y19, "H1", PRIORS)
    assert reason == "no_base_year"


@pytest.mark.parametrize("months, reason", [(5.0, "irregular_period")])
def test_a_span_that_is_not_three_six_or_nine_months_is_no_evidence(months, reason):
    odd = doc("H19", D(2018, 11, 12), Y19, "H1", {(Y19, "H1", REVENUE): 440, (Y18, "H1", REVENUE): 400}, months=months)
    assert task(small(extra=[odd], drop=("H19",)))[1] == reason


def test_a_year_in_which_the_accounting_standard_changes_is_no_evidence():
    panel = small()
    report = panel.by_code["0001"][3]
    assert report.doc_id == "H19"
    mixed = Document("H19", "0001", "quarterly", False, report.filed_on, Y19, "H1")
    mixed.add(Y19, "H1", REVENUE, "statement", "IFRS", "consolidated", Fact(440, 6.0))
    mixed.add(Y18, "H1", REVENUE, "statement", "JGAAP", "consolidated", Fact(400, 6.0))
    assert task(small(extra=[mixed], drop=("H19",)))[1] == "standard_changed"
    other = Document("H19", "0001", "quarterly", False, report.filed_on, Y19, "H1")
    other.add(Y19, "H1", REVENUE, "statement", "IFRS", "consolidated", Fact(440, 6.0))
    other.add(Y18, "H1", REVENUE, "statement", "IFRS", "consolidated", Fact(400, 6.0))
    assert task(small(extra=[other], drop=("H19",)))[1] == "standard_changed", "restated comparative, but last year's annual report is on the old standard"


def test_completed_year_gives_the_rest_of_the_year_and_the_share():
    done = small().view("0001").completed(Y19, "H1")
    assert isinstance(done, Completed)
    assert done.r == pytest.approx(math.log((1080 - 440) / 600)) and done.share == pytest.approx(440 / 1080)
    assert done.r_op == pytest.approx(((120 - 45) - 70) / 600) and done.op_progress == pytest.approx(45 / 120)
    # the identity the engine rests on, exact
    e = done.evidence
    assert math.log(e.ytd + e.rest_prev * math.exp(done.r)) == pytest.approx(math.log(1080))
    assert (e.op_ytd + e.op_rest_prev + e.rest_prev * done.r_op) == pytest.approx(120)


def test_truth_is_the_first_annual_report_not_its_amendment():
    amended = doc("A19A", D(2019, 8, 1), Y19, FY, {(Y19, FY, REVENUE): 2000, (Y19, FY, OPERATING_INCOME): 500}, amendment=True)
    panel = small(extra=[amended])
    t, _ = task(panel)
    for target, expected in (("R", math.log(1080)), ("O", 0.12)):
        cell = backtest.Cell(t, target)
        backtest.truth_of(panel, cell)
        assert cell.truth == pytest.approx(expected) and cell.truth_filed_on == D(2019, 6, 24)


def test_revenue_years_across_the_2021_rule_are_left_out_by_date():
    assert backtest.excluded(D(2021, 3, 31), "JGAAP") == "asbj29" and backtest.excluded(D(2021, 3, 31), "IFRS") == ""
    assert backtest.excluded(D(2018, 3, 31), "IFRS") == "ifrs15" and backtest.excluded(D(2019, 3, 31), "IFRS") == ""


def test_the_floor_holds_for_in_year_entries_only_and_only_for_revenue():
    t, _ = task(small())
    floor = backtest.Cell(t, "R").floor
    assert floor == pytest.approx(math.log(440)) and backtest.Cell(t, "O").floor is None
    low = np.linspace(math.log(300), math.log(1200), 19)
    for name in ("rest", "carried", "share", "carry", "carry+native", "qreg+native"):
        out = backtest.coherent(name, low, floor)
        assert out.min() == pytest.approx(floor) and np.all(np.diff(out) >= 0) and np.array_equal(out[low >= floor], low[low >= floor])
    for name in ("rw", "start"):
        assert np.array_equal(backtest.coherent(name, low, floor), low), "the two rules that use no in-year report stay as stated"


def test_no_floor_for_a_company_whose_reports_once_fell_within_a_year():
    shrinking = doc("A18", D(2018, 6, 25), Y18, FY, {(Y18, FY, REVENUE): 390, (Y18, FY, OPERATING_INCOME): 100})
    t, _ = task(small(extra=[shrinking], drop=("A18",)))
    assert not t.monotone and backtest.Cell(t, "R").floor is None


def test_profit_is_divided_by_one_figure_at_every_point_of_a_company_year():
    """S is last year's revenue as known at the start under one fixed order of sources, whatever source a point's evidence
    used (an in-year report with only the summary table scores revenue against the table's figure)."""
    panel = small()
    annual = next(d for d in panel.by_code["0001"] if d.doc_id == "A18")
    key = (Y18, FY, REVENUE, "summary", "JGAAP", "consolidated")
    annual.values[key] = Fact(1010.0, 12.0)                 # the five-year table prints another revenue than the statements
    report = next(d for d in panel.by_code["0001"] if d.doc_id == "H19")
    for stated in [k for k in report.values if k[3] == "statement"]:
        del report.values[stated]                           # this report carries the summary table only
    t, reason = task(Panel(panel.documents(), panel.sector, True))
    assert reason == "" and t.evidence.source == "summary"
    assert t.rev0 == 1010.0 and t.scale == 1000.0
    assert engine.forecast(t, "O", _empty())["rw"].point == pytest.approx(100 / 1000.0)
    assert engine.forecast(t, "R", _empty())["rw"].point == pytest.approx(math.log(1010.0))


def test_a_span_the_pipeline_could_not_name_is_never_evidence_and_never_a_point():
    odd = doc("M19", D(2018, 9, 1), Y19, "M5", {(Y19, "M5", REVENUE): 300, (Y18, "M5", REVENUE): 280}, months=5.0)
    panel = small(extra=[odd])
    assert all(point in config.POINTS for _, _, _, point in backtest.calendar(panel))
    assert panel.view("0001").evidence(Y19, "M5") == "irregular_period"


def test_next_year_end():
    assert backtest.next_year_end(D(2019, 2, 28)) == D(2020, 2, 29) and backtest.next_year_end(D(2020, 2, 29)) == D(2021, 2, 28)
    assert backtest.next_year_end(D(2017, 3, 20)) == D(2018, 3, 20) and backtest.next_year_end(D(2018, 12, 31)) == D(2019, 12, 31)
