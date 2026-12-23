"""The backtest cannot see the future, shown by planting one.

A panel is run twice: as it is, and with absurd values written into everything filed after a
day D0 (future reports multiplied by a thousand, later amendments that restate every past
year, a company that appears later). Every forecast made on or before D0 has to be identical
to the last bit: its point, its 19 quantiles, the number of errors behind them, the simple
rule chosen. A control plants a value BEFORE D0 and expects the forecasts to move, so the test
is known to be able to fail.
"""
import copy
import datetime as dt

import numpy as np
import pandas as pd
import pytest

from lab import backtest, config, facts as fx, fade, methods, qreg, synth
from lab.facts import AMENDMENT, REVENUE, Document, Facts

POINTS = {**methods.BASELINES, "pool": methods.pool, "qreg": qreg.median}
NATIVE = {"pool": methods.pool_native, "qreg": qreg.native}
FORECAST_COLUMNS = ["origin", "code", "target", "h", "status", "method", "point", "n_errors", "chosen", *backtest.QCOLS]


@pytest.fixture(scope="module")
def world():
    facts, _ = synth.make(synth.World(companies=30, sectors=3, first_report=2018, filing_days=3), seed=7)
    table = backtest.run(facts, POINTS, NATIVE)
    days = sorted({day for day, _, _ in backtest.origins(facts)})
    return facts, table, days[len(days) * 2 // 3]


def planted(facts: Facts, day: dt.date) -> Facts:
    """A copy of the panel in which everything filed after `day` is absurd."""
    documents = copy.deepcopy(facts.documents())
    extra = []
    for document in documents:
        if document.filed_on > day:
            for key, value in document.values.items():
                document.values[key] = fx.Value(value.value * 1000.0 + 7.0, value.regular)
    for code in facts.codes:
        # A later amendment to the last report filed by `day`, restating every year in it.
        earlier = [d for d in documents if d.code == code and d.filed_on <= day]
        if earlier:
            source = earlier[-1]
            extra.append(Document(source.doc_id + "Z", code, AMENDMENT, day + dt.timedelta(days=1), source.fiscal_year_end,
                                  {key: fx.Value(value.value * 0.001, value.regular)
                                   for key, value in source.values.items()}))
    newcomer = Document("NEW1", "0999", "120", day + dt.timedelta(days=2), dt.date(day.year, 3, 31))
    for back in range(5):
        fx.add_value(newcomer, REVENUE, dt.date(day.year - back, 3, 31), "IFRS", "consolidated", fx.SUMMARY, 10.0 ** (12 - back))
    return Facts(documents + extra + [newcomer], {**facts.sector, "0999": facts.sector[facts.codes[0]]}, synthetic=True)


def made_by(table: pd.DataFrame, day: dt.date) -> pd.DataFrame:
    return table[table.origin <= day.isoformat()][FORECAST_COLUMNS].reset_index(drop=True)


def test_no_forecast_moves_when_the_future_is_replaced(world):
    facts, table, day = world
    again = backtest.run(planted(facts, day), POINTS, NATIVE)
    before, after = made_by(table, day), made_by(again, day)
    assert len(before) > 2000 and before.method.nunique() >= 10
    assert before.shape == after.shape
    pd.testing.assert_frame_equal(before, after, check_exact=True)
    # The same, stated on the numbers alone: not one bit differs.
    numbers = ["point", *backtest.QCOLS]
    assert before[numbers].to_numpy().tobytes() == after[numbers].to_numpy().tobytes()
    # ... and the planting did reach what came later (the test would be empty otherwise).
    later = table[table.origin > day.isoformat()][["point"]].to_numpy()
    assert not np.array_equal(later, again[(again.origin > day.isoformat()) & (again.code != "0999")][["point"]].to_numpy(), equal_nan=True)


def test_a_forecast_day_only_needs_the_panel_of_that_day(world):
    """Every method, the sampled one included (it is too slow for the whole replay above, not for one day)."""
    facts, _, day = world
    filing = [(code, year_end) for filed, code, year_end in backtest.origins(facts) if filed == day]
    assert filing
    points, native = {**POINTS, "fade": fade.median}, {**NATIVE, "fade": fade.native}
    whole = backtest.forecast_day(facts.as_of(day), day, filing, points, native)
    cut = backtest.forecast_day(planted(facts, day).as_of(day), day, filing, points, native)
    assert any("fade" in c.native for c in whole)
    assert [(c.code, c.target, c.horizon, c.status, c.points) for c in whole] == \
           [(c.code, c.target, c.horizon, c.status, c.points) for c in cut]
    for a, b in zip(whole, cut):
        assert a.native.keys() == b.native.keys() and all(np.array_equal(a.native[k], b.native[k]) for k in a.native)


def test_control_a_value_planted_in_the_past_does_move_the_forecasts(world):
    facts, table, day = world
    documents = copy.deepcopy(facts.documents())
    target = next(d for d in documents if d.filed_on < day - dt.timedelta(days=400))
    for key, value in target.values.items():
        target.values[key] = fx.Value(value.value * 3.0, value.regular)
    again = backtest.run(Facts(documents, facts.sector, True), POINTS, NATIVE)
    assert made_by(table, day)["point"].to_numpy().tobytes() != made_by(again, day)["point"].to_numpy().tobytes()


def test_as_of_holds_nothing_filed_later(world):
    facts, _, day = world
    cut = facts.as_of(day)
    assert all(d.filed_on <= day for d in cut.documents()) and len(cut.documents()) < len(facts.documents())
    assert {d.doc_id for d in cut.documents()} == {d.doc_id for d in facts.documents() if d.filed_on <= day}


# ---------- what the table promises ----------

def test_the_table_is_the_same_twice_and_every_method_is_scored_on_the_same_forecasts(world):
    facts, table, _ = world
    pd.testing.assert_frame_equal(table, backtest.run(facts, POINTS, NATIVE), check_exact=True)
    scored = table[table.scored]
    assert len(scored) > 500
    for (target, h), group in scored.groupby(["target", "h"]):
        cells = {method: set(zip(rows.origin, rows.code)) for method, rows in group.groupby("method")}
        common = cells["rw"]
        for method in ("last", "own", "sector", "pool", "qreg", "simple", "pool+sector", "pool+adapt"):
            assert cells[method] == common, (target, h, method)
        if target != "P":
            assert cells["pool+native"] == common
    quantiles = scored[backtest.QCOLS].to_numpy()
    assert np.all(np.diff(quantiles, axis=1) >= 0)                                       # no crossing anywhere
    layered = scored[~scored.method.str.endswith("+native")]
    assert np.array_equal(layered["q50"].to_numpy(), layered["point"].to_numpy())       # the point is the median


def test_no_range_before_twenty_errors_and_none_from_errors_not_yet_known(world):
    facts, table, _ = world
    made = table[(table.method == "rw") & (table.status == "ok")]
    assert made[made.n_errors < config.MIN_ERRORS]["q50"].isna().all() and not made[made.n_errors < config.MIN_ERRORS].scored.any()
    assert made[made.n_errors >= config.MIN_ERRORS]["q50"].notna().all()
    # n_errors is exactly the number of earlier forecasts of that kind whose truth had been filed by the origin.
    for (target, h), group in made.groupby(["target", "h"]):
        arrived = np.sort(group[group.truth_filed_on != ""].truth_filed_on.to_numpy())
        sample = group.iloc[:: max(1, len(group) // 40)]
        assert list(sample.n_errors) == [int(np.searchsorted(arrived, origin, side="right")) for origin in sample.origin]
    assert (table[table.truth_filed_on != ""].truth_filed_on > table[table.truth_filed_on != ""].origin).all()


def test_the_simple_rule_is_one_of_the_four_chosen_on_what_was_known(world):
    _, table, _ = world
    simple = table[table.method == "simple"]
    assert set(simple.chosen) <= set(config.BASELINES) and (simple[simple.n_errors < config.MIN_ERRORS].chosen == "rw").all()
    merged = simple.merge(table, left_on=["origin", "code", "target", "h", "chosen"], right_on=["origin", "code", "target", "h", "method"])
    assert len(merged) == len(simple)
    assert np.array_equal(merged["point_x"].to_numpy(), merged["point_y"].to_numpy())
    assert np.array_equal(merged["q10_x"].to_numpy(), merged["q10_y"].to_numpy(), equal_nan=True)
    assert simple[simple.scored].chosen.nunique() >= 2          # it does switch


def test_cells_without_a_forecast_say_why(world):
    _, table, _ = world
    silent = table[table.method == ""]
    assert set(silent.status) <= {"short_history", "no_base_year"} and len(silent) > 0
    assert set(table[table.status == "ok"].truth_status) <= {"ok", "no_report", "not_comparable"}
    assert (table[(table.status == "ok") & (table.truth_status != "ok")].truth.isna()).all()
