"""No entrant of the arena can see the future: later figures are made absurd and no earlier forecast moves by a bit.

Study 2's own leak tests cover its loaders; these cover what the arena adds: the finished years a fit is given, the
calendar of the fits, the company's own history, the season so far, the outcomes behind the weights and behind the
self-correcting ranges.
"""
import copy
import datetime as dt

import numpy as np
import pytest

from arena import cases, config, entrants
from nowcast import backtest, prior, synth
from nowcast.panel import FY, Document, Fact, Panel

CUT = dt.date(2021, 9, 30)
WORLD = synth.World(companies=24, sectors=3, first_report=2015, last_cohort=2023, half_year_from=2022)
LIGHT = entrants.Settings(chains=1, warmup=60, draws=40, refit_after=30, use=40)


def forecasts(panel, priors):
    """(target, code, year end, entrant) -> its quantiles, for the forecasts made by the cut; and the same for later ones."""
    everything = cases.build(panel, backtest.run(panel, priors))
    early, late = {}, {}
    for target in config.TARGETS:
        made = entrants.forecast_all(panel, everything, target, LIGHT)
        for name, column in made.quantiles.items():
            for case, q in zip(made.cases, column):
                if q is not None:
                    (early if case.day <= CUT else late)[(target, case.code, case.fy_end, name)] = q
    return early, late


@pytest.fixture(scope="module")
def world():
    panel, annual, _ = synth.make(WORLD, seed=5)
    priors = prior.from_table(prior.compute(annual, with_pool=False))
    return panel, priors, *forecasts(panel, priors)


def same(a, b):
    assert a.keys() == b.keys() and len(a) > 500
    assert {key[3] for key in a} == {*entrants.BASELINES, *entrants.NEW}
    moved = [key for key in a if not np.array_equal(a[key], b[key])]
    assert not moved, moved[:5]


def test_planted_future_values_move_nothing(world):
    panel, priors, early, late = world
    planted = []
    for document in panel.documents():
        document = copy.deepcopy(document)
        if document.filed_on > CUT:             # every year a little different, or a common factor would cancel in the ratios
            factor = 1 + (sum(map(ord, document.doc_id)) % 7)
            document.values = {key: Fact(fact.value * (factor if key[1] == FY else 1.0), fact.months) for key, fact in document.values.items()}
        planted.append(document)
    after, moved = forecasts(Panel(planted, panel.sector, True), priors)
    same(early, after)
    shared = [key for key in late if key in moved and key[3] in entrants.NEW and key[2] > dt.date(2023, 1, 1)]     # made after planted annual reports
    assert len(shared) > 100
    assert np.mean([not np.array_equal(late[key], moved[key]) for key in shared]) > 0.9, "the plant is real: later forecasts do move"


def test_planted_restatements_and_late_reports_move_nothing(world):
    panel, priors, early, _ = world
    extra = []
    for document in panel.documents():
        if document.filed_on > CUT or document.amendment:
            continue
        amended = Document(document.doc_id + "Z", document.code, document.kind, True, CUT + dt.timedelta(days=20), document.fiscal_year_end, document.period)
        amended.values = {key: Fact(fact.value * 1.5, fact.months) for key, fact in document.values.items() if key[0] == document.fiscal_year_end}
        extra.append(amended)
    after, _ = forecasts(Panel([*panel.documents(), *extra], panel.sector, True), priors)
    same(early, after)


def test_a_year_in_progress_is_known_only_through_finished_years(world):
    """What a fit knows of the year being forecast is the full years already filed by its day; half-year reports of open years are
    never rows of a fit. In every past season the rule was the same."""
    panel = world[0]
    for day in (dt.date(2019, 11, 10), CUT, dt.date(2022, 11, 10)):
        for target in config.TARGETS:
            for row in cases.known(panel.as_of(day), day, target).linked():
                filed = panel.first_report(row.code, row.fy_end, FY)
                assert filed is not None and filed.filed_on <= day


def test_the_season_so_far_ends_on_the_day(world):
    from arena.trees import Season
    panel, priors = world[:2]
    everything = cases.build(panel, backtest.run(panel, priors))
    season = Season(everything, "R")
    cohort = max(c.cohort for c in everything if c.target == "R" and c.day <= CUT)
    first = min(c.day for c in everything if c.cohort == cohort and c.target == "R")
    seen = [c.y for c in everything if c.target == "R" and c.cohort == cohort and c.day <= first]
    assert season.median(cohort, first) == pytest.approx(np.median(seen))
    assert np.isnan(season.median(cohort, first - dt.timedelta(days=1)))


def test_the_shape_and_the_year_undo_each_other_and_hold_the_simple_rules(world):
    panel, priors = world[:2]
    for case in cases.build(panel, backtest.run(panel, priors)):
        w = np.array([case.before - case.y, case.before])
        year = case.year(w)
        assert year[0] == pytest.approx(case.centres["rest"], abs=1e-9)
        if case.target == "R":
            assert year[1] == pytest.approx(case.centres["carried"], abs=1e-9)
        np.testing.assert_allclose(case.shape(year), w, atol=1e-7)
