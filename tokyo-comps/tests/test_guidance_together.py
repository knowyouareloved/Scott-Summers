"""The joint forecast: its likelihood, its draws and its scores against answers known beforehand."""
import dataclasses
import datetime as dt

import numpy as np
import pytest
from scipy import stats

from guidance import groups, season, study, together

RNG = np.random.default_rng


def correlation(industry, ry, rs):
    return ry + rs * (industry[:, None] == industry[None, :]) + (1 - ry - rs) * np.eye(len(industry))


@pytest.mark.parametrize("ry, rs", [(0.0, 0.0), (0.1, 0.24), (0.5, 0.02), (0.0, 0.4)])
def test_the_closed_form_is_the_normal_density(ry, rs):
    industry = np.array([0, 0, 0, 1, 1, 3, 3, 3, 3])            # an industry number may be missing
    z = RNG(1).normal(size=9)
    log_det, square = together._log_likelihood(together.Year(z, industry), np.array([ry]), np.array([rs]))
    exact = stats.multivariate_normal(np.zeros(9), correlation(industry, ry, rs)).logpdf(z)
    assert -0.5 * (log_det[0] + square[0] + 9 * np.log(2 * np.pi)) == pytest.approx(exact, abs=1e-10)


def test_without_a_finished_year_the_prior_speaks_and_with_many_the_data_do():
    ry, rs = together.learn([]).mean()
    assert ry == pytest.approx(rs) and 0.09 < ry < 0.14
    industry = np.arange(120) % 12
    true = together.Factors(np.array([0.2]), np.array([0.3]), np.array([1.0]), 0)
    years = [together.Year(together.normal_draws(true, industry, 1, RNG([2, k]))[0], industry) for k in range(60)]
    ry, rs = together.learn(years).mean()
    assert ry == pytest.approx(0.2, abs=0.06) and rs == pytest.approx(0.3, abs=0.04)
    none = [together.Year(RNG([3, k]).normal(size=120), industry) for k in range(60)]
    assert max(together.learn(none).mean()) < 0.02


def test_ranges_that_are_too_narrow_are_not_taken_for_dependence():
    industry = np.arange(120) % 12
    wild = [together.Year(1.6 * RNG([4, k]).normal(size=120), industry) for k in range(20)]
    assert max(together.learn(wild).mean()) < 0.03


def test_draws_have_the_correlation_they_should():
    industry = np.array([0, 0, 1, 1])
    z = together.normal_draws(together.Factors(np.array([0.1]), np.array([0.3]), np.array([1.0]), 1), industry, 200_000, RNG(5))
    np.testing.assert_allclose(np.corrcoef(z.T), correlation(industry, 0.1, 0.3), atol=0.012)
    np.testing.assert_allclose(z.std(axis=0), 1, atol=0.01)


def test_scores_and_quantiles_undo_each_other_and_every_margin_is_kept():
    margins = np.stack([stats.t(4, loc, scale).ppf(together.FINE) for loc, scale in ((0, 1), (3, 0.2), (-1, 5))])
    z = RNG(6).uniform(-2.3, 2.3, (50, 3))
    x = together.through(margins, z)
    for row, back in zip(x, z):
        np.testing.assert_allclose(together.scores(margins, row), back, atol=1e-9)
    for way in (together.normal_draws(together.learn([]), np.array([0, 0, 1]), 100_000, RNG(7)), together.all_together(np.array([0, 0, 1]), 100_000, RNG(8))):
        np.testing.assert_allclose(np.quantile(together.through(margins, way), 0.8, axis=0), margins[:, 159], rtol=0.03)


def test_an_outcome_on_the_floor_gets_the_middle_of_its_step():
    flat = np.concatenate([np.zeros(40), np.arange(1, 160)])
    assert together.scores(flat[None], np.array([0.0]))[0] == pytest.approx(stats.norm.ppf(np.mean(together.FINE[:40])))
    assert np.isfinite(together.scores(flat[None], np.array([-5.0]))[0]) and np.isfinite(together.scores(flat[None], np.array([1e9]))[0])


def test_the_crps_is_the_integral():
    draws, truth = RNG(9).normal(size=4000), 0.7
    assert together.crps(draws, truth) == pytest.approx(truth * (2 * stats.norm.cdf(truth) - 1) + 2 * stats.norm.pdf(truth) - 1 / np.sqrt(np.pi), abs=0.03)


def test_the_joint_scores_prefer_the_truth_to_both_extremes():
    industry, rng = np.arange(30) % 3, RNG(10)
    true = together.Factors(np.array([0.15]), np.array([0.35]), np.array([1.0]), 0)
    ways = {"true": together.normal_draws(true, industry, 1500, rng), "independent": together.normal_draws(None, industry, 1500, rng),
            "all": together.all_together(industry, 1500, rng)}
    came = together.normal_draws(true, industry, 60, rng)
    weights = np.ones((30, 30))
    vario = {name: np.mean([together.variogram(z, one, weights) for one in came]) for name, z in ways.items()}
    energy = {name: np.mean([together.energy(z, one) for one in came]) for name, z in ways.items()}
    total = {name: np.mean([together.crps(z.sum(axis=1), float(one.sum())) for one in came]) for name, z in ways.items()}
    for score in (vario, energy, total):
        assert score["true"] < min(score["independent"], score["all"])


def test_hearing_the_first_outcomes_is_the_conditional_normal():
    industry, seen = np.array([0, 0, 1, 1, 1]), np.array([True, False, True, False, True])
    z, r = np.array([1.2, 0, -0.4, 0, 0.9]), correlation(np.array([0, 0, 1, 1, 1]), 0.2, 0.3)
    one = together.Factors(np.array([0.2]), np.array([0.3]), np.array([1.0]), 1)
    mean, sd = together.after_seeing(one, z, seen, industry)
    gain = r[np.ix_(~seen, seen)] @ np.linalg.inv(r[np.ix_(seen, seen)])
    np.testing.assert_allclose(mean, gain @ z[seen])
    np.testing.assert_allclose(sd ** 2, np.diag(r[np.ix_(~seen, ~seen)] - gain @ r[np.ix_(seen, ~seen)]))
    margin = stats.norm.ppf(together.FINE)
    np.testing.assert_allclose(together.moved(margin, 0.0, 1.0), margin, atol=1e-9)
    np.testing.assert_allclose(together.moved(margin, 0.5, 0.8)[40:160], (0.5 + 0.8 * margin)[40:160], atol=1e-3)


@pytest.fixture(scope="module")
def world():
    """The synthetic panel's cases with distributions around the plain sum: no model is needed to test the walk."""
    from arena import cases
    from nowcast import panel
    from nowcast.study import read_folds
    everything = cases.build(panel.read(study.ROOT / "data" / "inyear_synthetic"), read_folds(study.ROOT / "nowcast" / "out" / "smoke" / "folds.csv.gz"))
    own = [c for c in everything if c.target == "R"]
    return own, {(c.code, c.fy_end): c.centres["rest"] + 0.05 * stats.norm.ppf(together.FINE) for c in own}


def test_nothing_filed_later_reaches_a_joint_forecast(world):
    own, margins = world
    day = max(c.day for c in own if c.cohort == 2023 and c.scored)
    before = study.known_years(own, margins, 2023, day)
    assert before
    wild = [dataclasses.replace(c, truth=99.0) if c.truth_filed_on and c.truth_filed_on > day else c for c in own]
    assert sum(a.truth != b.truth for a, b in zip(own, wild)) > 20
    after = study.known_years(wild, margins, 2023, day)
    assert len(before) == len(after) and all(np.array_equal(a.z, b.z) for a, b in zip(before, after))
    a, b = study.joint_year(own, margins, 2023, 200), study.joint_year(wild, margins, 2023, 200)
    assert a["year_share"] == b["year_share"] and a["all"]["ways"]["factors"]["width80"] == b["all"]["ways"]["factors"]["width80"]
    assert a["all"]["ways"]["factors"]["crps"] != b["all"]["ways"]["factors"]["crps"]


def test_companies_still_open_on_10_june_are_not_heard(world):
    own, margins = world
    rows = [c for c in own if c.cohort == 2023 and c.scored]
    line = dt.date(2024, *study.FIRST_OUTCOMES)
    a = study.first_outcomes(own, margins, rows, 2023)
    wild = [dataclasses.replace(c, truth=c.truth + 0.5) if c.truth_filed_on > line else c for c in rows]
    b = study.first_outcomes(own, margins, wild, 2023)
    assert a["seen"] + a["open"] == len(rows) and a["mean_shift"] == b["mean_shift"] and a["crps_after"] != b["crps_after"]


def test_industries_add_up_to_everybody_in_every_draw(world):
    own, margins = world
    rows = [c for c in own if c.cohort == 2024 and c.scored]
    industry = study._industries(rows)
    values = together.through(np.stack([margins[(c.code, c.fy_end)] for c in rows]), together.normal_draws(together.learn([]), industry, 50, RNG(1)))
    whole = study._total(rows, values) * sum(c.scale for c in rows)
    parts = np.zeros(50)
    for k in np.unique(industry):
        at = np.flatnonzero(industry == k)
        parts += study._total([rows[i] for i in at], values[:, at]) * sum(rows[i].scale for i in at)
    np.testing.assert_allclose(parts, whole, rtol=1e-12)


def test_the_groups_cover_every_company_year_once(world):
    own, margins = world
    rows = [c for c in own if c.scored]
    table = groups.table(rows, [margins[(c.code, c.fy_end)] for c in rows])
    for kind, some in table["groups"].items():
        assert sum(row["n"] for row in some.values()) == len(rows), kind
    assert groups._thirds(np.array([5.0, 1, 3, 9, 7, 2]), np.array([1, 1, 1, 2, 2, 2]), ("a", "b", "c")) == ["c", "a", "b", "c", "b", "a"]


def test_effective_number():
    assert together.effective(1, 0.3) == 1 and together.effective(1000, 0.0) == 1000 and together.effective(10 ** 9, 0.1) == pytest.approx(10, rel=1e-6)


# ---------- while the reports come in ----------

def _season(world):
    own, margins = world
    return own, season.start_margins(own), {key: m for key, m in margins.items()}


def test_the_finer_quantiles_pass_through_the_given_ones_and_go_on_outside():
    given = stats.norm(3, 2).ppf(season.LEVELS)
    np.testing.assert_allclose(season.finer(given), stats.norm(3, 2).ppf(together.FINE), atol=0.01)
    at = [int(round(200 * level)) - 1 for level in season.LEVELS]
    np.testing.assert_allclose(season.finer(given)[at], given, atol=1e-12)


def test_reports_filed_after_the_day_change_nothing(world):
    own, start, model = _season(world)
    rows = season.usable([c for c in own if c.cohort == 2024 and c.scored], start, model)
    day, industries = season.cut(rows, 0.5), sorted({c.sector for c in own})
    factors = together.learn(season.earlier_news(own, start, model, 2024, industries))
    before, reported = season.standing(rows, start, model, day, factors, industries)
    assert 0 < reported.sum() < len(rows)
    wild = {key: m + (7.0 if any((c.code, c.fy_end) == key and c.day > day for c in rows) else 0.0) for key, m in model.items()}
    after, _ = season.standing(rows, start, wild, day, factors, industries)
    np.testing.assert_array_equal(before, after)
    heard = {key: m + (7.0 if any((c.code, c.fy_end) == key and c.day <= day for c in rows) else 0.0) for key, m in model.items()}
    other, _ = season.standing(rows, start, heard, day, factors, industries)
    assert all(groups.middle(other[k]) > groups.middle(before[k]) for k in np.flatnonzero(~reported))


def test_before_the_first_report_all_stand_at_the_start_and_after_the_last_at_the_model(world):
    own, start, model = _season(world)
    rows = season.usable([c for c in own if c.cohort == 2024 and c.scored], start, model)
    industries, factors = sorted({c.sector for c in own}), together.learn([])
    for stage, source in ((0.0, start), (1.0, model)):
        cube, _ = season.standing(rows, start, model, season.cut(rows, stage), factors, industries)
        np.testing.assert_array_equal(cube, np.stack([source[(c.code, c.fy_end)] for c in rows]))
    days = [season.cut(rows, stage) for stage in season.STAGES[1:]]
    assert days == sorted(days) and days[-1] == max(c.day for c in rows)
