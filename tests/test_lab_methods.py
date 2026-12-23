"""lab/methods.py, ranges.py and scores.py against answers worked out by hand or known in closed form."""
import math

import numpy as np
import pytest
from scipy import stats

from lab import config, methods, ranges, scores
from lab.methods import ALL, PoolFit, Series, Snapshot


def snapshot(target, table, base=None, sector=None):
    """table: code -> (first cohort, values) or (cohorts, values)."""
    series = {}
    for code, (start, values) in table.items():
        cohorts = np.array(start) if not isinstance(start, int) else np.arange(start, start + len(values))
        series[code] = Series(cohorts, np.array(values, dtype=float), (sector or {}).get(code, "s"))
    return Snapshot(target, series, base or {code: int(s.cohorts[-1]) for code, s in series.items()})


# ---------- baselines ----------

def test_baselines_for_growth_by_hand():
    snap = snapshot("G", {"a": (2015, [0.10, 0.00, 0.05]), "b": (2015, [0.02, 0.04, 0.06])})
    assert methods.rw(snap, ["a"]) == {("a", 1): 0.0, ("a", 2): 0.0}
    assert methods.last(snap, ["a"]) == {("a", 1): 0.05, ("a", 2): 0.10}
    assert methods.own(snap, ["a"])[("a", 2)] == pytest.approx(0.10)
    assert methods.sector(snap, ["a"])[("a", 1)] == pytest.approx(0.045)            # all six observations, its own included


def test_baselines_for_margin_by_hand():
    snap = snapshot("M", {"a": (2015, [0.10, 0.12, 0.11]), "b": (2015, [0.05, 0.06, 0.08])})
    assert methods.rw(snap, ["a"]) == {("a", 1): 0.11, ("a", 2): 0.11}
    assert methods.last(snap, ["a"])[("a", 2)] == pytest.approx(0.11 - 2 * 0.01)
    assert methods.own(snap, ["a"])[("a", 1)] == pytest.approx(0.11)
    # sector: last margin plus the sector's mean yearly change, (0.02 - 0.01 + 0.01 + 0.02) / 4 = 0.01
    assert methods.sector(snap, ["a"])[("a", 2)] == pytest.approx(0.13)
    # a year missing between the last two margins: the change is per year
    gap = snapshot("M", {"a": ([2015, 2016, 2018], [0.10, 0.10, 0.14])})
    assert methods.last(gap, ["a"])[("a", 1)] == pytest.approx(0.16)


def test_who_can_be_forecast():
    snap = snapshot("M", {"a": (2015, [0.1, 0.1]), "b": (2014, [0.1, 0.1, 0.1]), "c": (2015, [0.1, 0.1, 0.1])},
                    base={"a": 2016, "b": 2017, "c": 2017, "d": 2017})
    assert [snap.forecastable(code) for code in "abcd"] == ["short_history", "no_base_year", None, "short_history"]


# ---------- pool ----------

def fit_of(phi, ratio, mean=0.0, sigma2=1.0, weight=1e12):
    return PoolFit(phi, ratio, sigma2, {"s": mean}, {"s": weight}, 100)


def test_pool_without_fade_is_the_textbook_shrinkage_of_a_company_mean():
    # phi = 0: years are level + independent news. The best forecast of the next year is the sector mean plus
    # the share n rho^2 / (1 + n rho^2) of the company's distance from it.
    series = Series(np.arange(2015, 2019), np.array([0.3, 0.1, 0.4, 0.2]), "s")
    for ratio in (0.0, 0.5, 2.0):
        share = 4 * ratio ** 2 / (1 + 4 * ratio ** 2)
        point, _, dof = methods.predict_pool(fit_of(0.0, ratio, mean=0.05), series, 2018, 1, cumulative=False)
        assert point == pytest.approx(0.05 + share * (0.25 - 0.05))
        assert dof == config.POOL_SCALE_WEIGHT + 4


def test_pool_without_company_levels_is_a_plain_fade():
    # ratio = 0: an AR(1) around the sector mean; only the latest year matters, and a missing year squares phi.
    series = Series(np.array([2015, 2016, 2017]), np.array([0.5, -0.2, 0.3]), "s")
    fit = fit_of(0.6, 0.0, mean=0.1)
    assert methods.predict_pool(fit, series, 2017, 1, False)[0] == pytest.approx(0.1 + 0.6 * 0.2)
    assert methods.predict_pool(fit, series, 2017, 2, False)[0] == pytest.approx(0.1 + 0.36 * 0.2)
    assert methods.predict_pool(fit, series, 2018, 1, False)[0] == pytest.approx(0.1 + 0.36 * 0.2)      # base year not observed
    assert methods.predict_pool(fit, series, 2017, 2, True)[0] == pytest.approx(0.2 + (0.6 + 0.36) * 0.2)   # growth adds up
    # Its own range: one year ahead the variance is the news alone; two years ahead, added up, (1 + phi)^2 + 1.
    lone = Series(np.array([2017]), np.array([0.3]), "s")
    weight = config.POOL_SCALE_WEIGHT
    own = (weight * 1.0 + (0.2 ** 2) * (1 - 0.36)) / (weight + 1)       # the one residual, in units of its stationary spread
    assert methods.predict_pool(fit, lone, 2017, 1, False)[1] == pytest.approx(math.sqrt(own))
    assert methods.predict_pool(fit, lone, 2017, 2, True)[1] == pytest.approx(math.sqrt(own * (1.6 ** 2 + 1)))


def test_pool_equals_the_conditional_mean_of_a_simulated_world():
    """Draw many companies from the model; among those that look alike, the mean next year is the forecast."""
    rng = np.random.default_rng(3)
    phi, ratio, mean, n = 0.5, 1.5, 0.02, 400_000
    level = rng.normal(0, ratio, n)
    x = np.empty((n, 4))
    x[:, 0] = level + rng.normal(0, 1 / math.sqrt(1 - phi ** 2), n)
    for t in range(1, 4):
        x[:, t] = level + phi * (x[:, t - 1] - level) + rng.normal(0, 1, n)
    x += mean
    # Regress year 4 on years 1 to 3: the fitted coefficients are the model's weights.
    design = np.column_stack([np.ones(n), x[:, :3]])
    coefficients = np.linalg.lstsq(design, x[:, 3], rcond=None)[0]
    for history in ([0.5, -1.0, 2.0], [3.0, 3.0, 3.0], [-2.0, 0.0, 0.1]):
        expected = coefficients @ np.array([1.0, *history])
        point = methods.predict_pool(fit_of(phi, ratio, mean), Series(np.arange(3), np.array(history), "s"), 2, 1, False)[0]
        assert point == pytest.approx(expected, abs=0.02)


def test_pool_finds_the_parameters_it_was_given():
    rng = np.random.default_rng(11)
    phi, ratio, sigma, companies, years = 0.6, 2.0, 0.02, 500, 10
    table, sector = {}, {}
    for i in range(companies):
        group = f"s{i % 5}"
        centre = 0.02 * (i % 5) + rng.normal(0, ratio * sigma)
        x = [centre + rng.normal(0, sigma / math.sqrt(1 - phi ** 2))]
        for _ in range(years - 1):
            x.append(centre + phi * (x[-1] - centre) + rng.normal(0, sigma))
        table[f"c{i}"] = (2010, x)
        sector[f"c{i}"] = group
    fit = methods.fit_pool(snapshot("M", table, sector=sector))
    assert abs(fit.phi - phi) <= 0.1 and 1.5 <= fit.ratio <= 3.0
    assert math.sqrt(fit.sigma2) == pytest.approx(sigma, rel=0.1)
    assert [fit.means[f"s{k}"] for k in range(5)] == pytest.approx([0.02 * k for k in range(5)], abs=0.012)


def test_pool_does_not_depend_on_the_order_of_companies_and_small_sectors_join_the_rest():
    rng = np.random.default_rng(5)
    table = {f"c{i}": (2012 + i % 3, list(rng.normal(0.05, 0.03, 4 + i % 4))) for i in range(30)}
    one = methods.pool(snapshot("G", table), ["c3", "c7"])
    two = methods.pool(snapshot("G", dict(reversed(list(table.items())))), ["c7", "c3"])
    assert one == two
    assert methods.pool_native(snapshot("G", table), ["c3"])[("c3", 1)][9] == pytest.approx(one[("c3", 1)])


def test_snapshot_groups_small_sectors_with_everyone():
    from lab import synth
    facts, _ = synth.make(synth.World(companies=12, sectors=6), seed=2)
    snap = Snapshot.of(facts, "G", {})
    assert {s.sector for s in snap.series.values()} == {ALL}                       # two companies a sector: too few
    facts, _ = synth.make(synth.World(companies=60, sectors=6), seed=2)
    assert ALL not in {s.sector for s in Snapshot.of(facts, "G", {}).series.values()}


# ---------- the range layer ----------

def test_the_layer_takes_the_order_statistics_that_keep_the_promise():
    errors = np.arange(1.0, 21.0) - 10.5            # 20 errors, -9.5 ... 9.5
    q = ranges.from_errors(100.0, errors)
    at = {round(level, 2): value for level, value in zip(config.QUANTILES, q)}
    assert at[0.5] == 100.0
    assert at[0.05] == 100 + errors[0] and at[0.95] == 100 + errors[19]     # floor(21 x 0.05) = 1, ceil(21 x 0.95) = 20
    assert at[0.1] == 100 + errors[1] and at[0.9] == 100 + errors[18]       # floor(2.1) = 2, ceil(18.9) = 19
    assert ranges.from_errors(100.0, errors[:19]) is None                    # fewer than 20: no range
    assert list(q) == sorted(q)


def test_a_biased_method_gets_quantiles_that_do_not_cross():
    errors = np.linspace(0.01, 0.2, 40)             # always too low: every error positive
    q = ranges.from_errors(0.0, errors)
    assert list(q) == sorted(q) and q[9] == 0.0 and all(q[:9] == 0.0) and all(q[10:] > 0)


def test_the_range_holds_at_least_as_often_as_it_says_when_errors_are_exchangeable():
    rng = np.random.default_rng(1)
    for n in (20, 37, 200):
        draws = rng.standard_t(3, size=(20000, n + 1))                       # heavy tails on purpose
        past = np.sort(draws[:, :n], axis=1)
        k_lo, k_hi = ((n + 1) * 2) // 20, -((-(n + 1) * 18) // 20)
        inside = (draws[:, n] >= past[:, k_lo - 1]) & (draws[:, n] <= past[:, k_hi - 1])
        exact = (k_hi - k_lo) / (n + 1)
        assert exact >= 0.8 and inside.mean() == pytest.approx(exact, abs=0.01)
        q = ranges.from_errors(0.0, past[0])
        assert q[1] == min(0.0, past[0, k_lo - 1]) and q[17] == max(0.0, past[0, k_hi - 1])


# ---------- scores ----------

def test_pinball_and_interval_score_by_hand():
    q = np.tile(np.arange(1.0, 20.0), (2, 1))       # quantiles 1 ... 19 at levels 0.05 ... 0.95
    losses = scores.pinball(q, np.array([10.0, 25.0]))
    assert losses[0, 9] == 0 and losses[0, 0] == pytest.approx(0.05 * 9) and losses[0, 18] == pytest.approx(0.05 * 9)
    assert losses[1, 18] == pytest.approx(0.95 * 6)
    assert scores.interval_score(q, np.array([10.0, 25.0])).tolist() == pytest.approx([16.0, 16.0 + 10 * 7])
    assert scores.covered(q, np.array([10.0, 25.0, 2.0, 18.0])[:2]).tolist() == [True, False]
    assert scores.covered(q, np.array([4.0, 5.0]), 0.5).tolist() == [False, True] and scores.RANGES[0.9] == (0, 18)


def test_the_quantile_score_is_close_to_the_exact_crps_of_a_normal_forecast():
    rng = np.random.default_rng(2)
    y = rng.normal(0.3, 1.4, 4000)
    q = np.tile(stats.norm.ppf(np.array(config.QUANTILES)), (len(y), 1))
    exact = y * (2 * stats.norm.cdf(y) - 1) + 2 * stats.norm.pdf(y) - 1 / math.sqrt(math.pi)
    approx = scores.crps(q, y)
    # Nineteen levels are not the whole integral: for a normal forecast the score reads about 5% above the exact
    # CRPS, by the same factor for every method, so comparisons between methods are not affected.
    assert approx.mean() == pytest.approx(exact.mean(), rel=0.06)
    assert np.corrcoef(approx, exact)[0, 1] > 0.999
    # It is proper: the true quantiles score better on average than shifted or narrowed ones.
    truth = rng.normal(0, 1, 20000)
    base = np.tile(stats.norm.ppf(np.array(config.QUANTILES)), (len(truth), 1))
    assert scores.crps(base, truth).mean() < min(scores.crps(base + 0.3, truth).mean(), scores.crps(base * 0.6, truth).mean(),
                                                 scores.crps(base * 1.6, truth).mean())


def test_the_year_interval_by_hand_and_holm():
    # Four cohorts with mean differences 1, 2, 3, 4: mean 2.5, sd 1.291, t(0.975, 3) = 3.182.
    d = np.repeat([1.0, 2.0, 3.0, 4.0], 5)
    result = scores.compare(d + 10, np.full(20, 10.0), [f"c{k % 5}" for k in range(20)], np.repeat([2019, 2020, 2021, 2022], 5))
    assert result.cohort_means == (1.0, 2.0, 3.0, 4.0) and result.wins == 4 and result.cohorts == 4 and result.companies == 5
    half = 3.182446 * 1.2909944 / 2
    assert result.year_interval == pytest.approx((2.5 - half, 2.5 + half), rel=1e-5)
    assert result.year_p == pytest.approx(2 * stats.t.sf(2.5 / (1.2909944 / 2), 3), rel=1e-5)
    assert result.detectable == pytest.approx((3.182446 + stats.t.ppf(0.8, 3)) * 1.2909944 / 2, rel=1e-5)
    assert result.skill == pytest.approx(2.5 / 12.5)
    assert result.company_interval == (2.5, 2.5)                    # every company has the same four years
    three = scores.compare(d[:15] + 10, np.full(15, 10.0), ["c"] * 15, np.repeat([2019, 2020, 2021], 5))
    assert three.year_interval is None and scores.verdict([three], True) == "too few years to judge"
    assert scores.holm([0.03, 0.02]) == [True, True] and scores.holm([0.03, 0.04]) == [False, False]
    assert scores.holm([0.2, 0.01]) == [False, True]
    assert scores.verdict([result], True) == "better" and scores.verdict([result], False) == "no clear difference"


def test_companies_share_their_years_so_only_the_year_interval_keeps_its_promise():
    """No true difference, a strong shared year: how often does each "95%" interval hold zero?"""
    rng = np.random.default_rng(4)
    companies, cohorts, reps = 40, 7, 300
    name = np.repeat([f"c{k}" for k in range(companies)], cohorts)
    year = np.tile(np.arange(cohorts), companies)
    held_year = held_company = 0
    for rep in range(reps):
        d = rng.normal(0, 1, cohorts)[year] + rng.normal(0, 1, companies * cohorts)
        result = scores.compare(d + 5, np.full(len(d), 5.0), name, year, seed=rep)
        held_year += result.year_interval[0] <= 0 <= result.year_interval[1]
        held_company += result.company_interval[0] <= 0 <= result.company_interval[1]
    assert held_year / reps >= 0.9
    assert held_company / reps <= 0.6
