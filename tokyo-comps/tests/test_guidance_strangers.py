"""The locked models asked about strangers, tried on the 136 themselves: the old rules to the digits printed, the old model to a small part of its range."""
import dataclasses
import datetime as dt

import numpy as np
import pandas as pd
import pytest

from arena import config
from guidance import newcomer, strangers, unseen
from nowcast import panel as inyear
from nowcast.panel import Panel
from nowcast.study import read_folds

ROOT = strangers.ROOT
YEARS = (2019, 2022, 2025)


@pytest.fixture(scope="module")
def ours():
    whole = inyear.read(ROOT / "data" / "inyear")
    some = set(whole.codes[::5])
    panel = Panel([d for d in whole.documents() if d.code in some], whole.sector)
    exchange = {code: industry for code, (industry, _) in newcomer.exchange_of().items()}
    sure = {code: {sector: 1.0} for code, (_, sector) in newcomer.exchange_of().items()}
    learned = strangers.old()
    rows, why = strangers.table(panel, exchange, learned, sure, YEARS)
    return panel, exchange, learned, sure, rows, why


def test_the_simple_rules_are_study_2s_to_the_digits_it_printed(ours):
    rows = ours[4]
    folds = read_folds(strangers.STUDY2)
    folds = folds[(folds.point == "H1") & folds.entry.isin(strangers.RULES)].set_index(["target", "entry", "code", "fy_end"])
    mine = rows[rows.entrant.isin(strangers.RULES)]
    assert len(mine) > 250
    for row in mine.to_dict("records"):
        old = folds.loc[(row["target"], row["entrant"], row["code"], row["fy_end"])]
        near = 3e-6 if row["target"] == "R" else 3e-8       # eight digits are printed, and the errors are differences of two such numbers
        np.testing.assert_allclose([row[q] for q in strangers.QCOLS], [float(old[q]) for q in strangers.QCOLS], rtol=0, atol=near, err_msg=str(row))
        assert row["truth"] == pytest.approx(old.truth, abs=near) and row["day"] == old.origin


def test_nobody_scored_there_is_lost_here(ours):
    panel, rows = ours[0], ours[4]
    folds = read_folds(strangers.STUDY2)
    folds = folds[(folds.point == "H1") & (folds.entry == "rest") & folds.scored & folds.cohort.isin(YEARS) & folds.code.isin(panel.codes)]
    here = {(r.target, r.code, r.fy_end) for r in rows[rows.entrant == "hier"].itertuples()}
    assert {(r.target, r.code, r.fy_end) for r in folds.itertuples()} <= here


def test_the_model_says_about_a_known_company_what_it_said_when_it_was_in_the_fit(ours):
    rows = ours[4]
    arena = pd.read_csv(ROOT / "arena" / "out" / "real" / "folds.csv.gz", dtype={"code": str})
    arena = arena[(arena.entrant == "hier")].set_index(["target", "code", "fy_end"])
    mine = rows[rows.entrant == "hier"]
    for target in config.TARGETS:
        shift = []
        for row in mine[mine.target == target].to_dict("records"):
            old = arena.loc[(target, row["code"], row["fy_end"])]
            shift.append(abs(row["q50"] - old.q50) / (old.q90 - old.q10))
        assert np.median(shift) < 0.04 and np.quantile(shift, 0.95) < 0.2, target


def test_the_table_is_what_the_scorer_eats(ours):
    rows = ours[4]
    for _, target, a, b in unseen.CLAIMS:
        pairs = unseen.pairs(rows, target, a, b)
        assert len(pairs) and pairs.z.abs().max() <= 1
    with_groups = unseen.groups(unseen.pairs(rows, "O", "hier", "rest"), ["first_half_loss", "industry_we_have"])
    assert sum(g["n"] for g in with_groups if g["by"] == "first_half_loss") == (rows[rows.target == "O"].entrant == "hier").sum()


def test_what_is_filed_later_and_what_other_strangers_did_change_no_forecast(ours):
    panel, exchange, learned, sure, rows, _ = ours
    day = dt.date(2022, 11, 20)
    wild = [dataclasses.replace(d, values={k: dataclasses.replace(f, value=f.value * 3) for k, f in d.values.items()}) if d.filed_on > day else d for d in panel.documents()]
    code = rows[(rows.year == 2022) & (rows.entrant == "hier") & (rows.day <= day.isoformat()) & (rows.fy_end == "2023-03-31")].code.iloc[0]
    alone = Panel([d for d in wild if d.code == code], panel.sector)
    again, _ = strangers.table(alone, exchange, learned, sure, (2019, 2022))
    a = rows[(rows.code == code) & rows.year.isin([2019, 2022])].reset_index(drop=True)
    assert len(a) and a.truth.tolist() != again.truth.tolist()
    pd.testing.assert_frame_equal(a[["target", "entrant", "fy_end", *strangers.QCOLS]], again[["target", "entrant", "fy_end", *strangers.QCOLS]])


def test_a_bank_is_not_scored_and_a_builder_is_of_no_industry_we_have(ours):
    panel, _, learned, _, _, _ = ours
    first, second = panel.codes[:2]
    two = Panel([d for d in panel.documents() if d.code in (first, second)], panel.sector)
    rows, why = strangers.table(two, {first: "銀行業", second: "建設業"}, learned, None, (2025,))
    assert why["finance"] == 1 and set(rows.code) == {second} and not rows.industry_we_have.any()


def test_a_year_in_progress_gives_the_locked_forecasts_and_no_outcome(ours):
    panel, exchange, learned, sure, _, _ = ours
    rows, why = strangers.table(panel, exchange, learned, sure, (2026,), still_open=True)
    assert len(rows) and rows.truth.isna().all()
    lock = pd.read_csv(ROOT / "arena" / "record" / "2026" / "forecasts.csv", dtype={"code": str})
    lock = lock[lock.code.isin(panel.codes)].set_index(["target", "entrant", "code", "fy_end"])
    seen = 0
    for row in rows[rows.entrant.isin(strangers.RULES)].to_dict("records"):
        key = (row["target"], row["entrant"], row["code"], row["fy_end"])
        if key in lock.index:
            seen += 1
            np.testing.assert_allclose([row[q] for q in strangers.QCOLS], [float(lock.loc[key][q]) for q in strangers.QCOLS], rtol=0, atol=3e-6, err_msg=str(key))
    assert seen > 60 and not {"R: no_report", "O: no_report"} & set(why)
