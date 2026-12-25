"""Ranges that learn from their misses: the promise, and what they do when the weather changes."""
import datetime as dt

import numpy as np
import pytest
from scipy import stats

from arena import adapt, config

DAY = dt.date(2015, 1, 1)


def seasons(sds, companies=125, seed=1, shock=0.0):
    """One batch of forecasts a year, outcomes seven months later; the forecaster always believes the sd is one."""
    rng = np.random.default_rng(seed)
    fine = stats.norm.ppf(adapt.FINE)
    out = []
    for year, sd in enumerate(sds):
        day = DAY + dt.timedelta(days=365 * year)
        common = rng.normal(0, shock)
        out += [adapt.Issued(day, fine, float(common + sd * rng.normal()), day + dt.timedelta(days=210)) for _ in range(companies)]
    return out


def held(issued, published, year, companies=125):
    at = slice(year * companies, (year + 1) * companies)
    truth = np.array([f.truth for f in issued[at]])
    return float(np.mean((truth >= published[at, 1]) & (truth <= published[at, 17])))


def test_place_and_read_undo_each_other():
    fine = stats.norm.ppf(adapt.FINE)
    for u in (0.02, 0.3, 0.5, 0.977):
        assert adapt.place(fine, float(adapt.read(fine, np.array([u]))[0])) == pytest.approx(u, abs=1e-9)
    assert adapt.place(fine, -99) == 0 and adapt.place(fine, 99) == 1
    assert adapt.place(np.zeros(len(fine)), 0.0) == pytest.approx(0.5)


def test_nothing_known_nothing_changed():
    issued = seasons([1.0])
    published, levels = adapt.steer(issued)
    np.testing.assert_allclose(levels, np.tile(adapt.LEVELS, (125, 1)))
    np.testing.assert_allclose(published[0], stats.norm.ppf(adapt.LEVELS), atol=1e-12)


def test_it_leaves_a_calibrated_forecast_nearly_alone():
    found = []
    for seed in range(30):
        issued = seasons([1.0] * 8, seed=seed)
        published, _ = adapt.steer(issued)
        found += [held(issued, published, year) for year in range(1, 8)]
    assert np.mean(found) == pytest.approx(0.80, abs=0.02)


def test_it_repairs_a_range_that_became_too_narrow_and_then_too_wide():
    """Study 2's weakness made on purpose: four wild years, then four calm ones."""
    fixed, steered = np.zeros(8), np.zeros(8)
    for seed in range(30):
        issued = seasons([1.8] * 4 + [0.6] * 4, seed=seed)
        published, _ = adapt.steer(issued)
        plain, _ = adapt.steer(issued, step=0.0)
        fixed += [held(issued, plain, year) / 30 for year in range(8)]
        steered += [held(issued, published, year) / 30 for year in range(8)]
    assert fixed[3] < 0.56 and steered[3] > 0.66            # closer in the wild years
    assert abs(steered[7] - 0.8) < abs(fixed[7] - 0.8)      # and closer again in the calm ones
    assert steered[4] > fixed[4] - 0.02                     # the price: the first calm year is too wide, wider than the fixed one


def test_a_shock_every_company_shares_is_chased_not_caught():
    """When each year misses in its own direction there is nothing to learn: the steered range must not be much worse."""
    fixed, steered = [], []
    for seed in range(40):
        issued = seasons([1.0] * 8, seed=seed, shock=0.7)
        published, _ = adapt.steer(issued)
        plain, _ = adapt.steer(issued, step=0.0)
        fixed += [held(issued, plain, year) for year in range(1, 8)]
        steered += [held(issued, published, year) for year in range(1, 8)]
    assert np.mean(steered) > np.mean(fixed) and np.std(steered) < 1.3 * np.std(fixed)


@pytest.mark.parametrize("delay", [1, 40])
def test_the_long_run_promise_holds_for_any_sequence(delay):
    """The outcome is always put where it hurts the 10% quantile most; the share below still comes back to 10%."""
    fine, step, n = stats.norm.ppf(adapt.FINE), 0.05, 1500
    issued: list[adapt.Issued] = []
    rng = np.random.default_rng(3)
    for k in range(n):
        side = -99.0 if (k // 200) % 2 else float(rng.normal(2, 1))
        issued.append(adapt.Issued(DAY + dt.timedelta(days=k), fine, side, DAY + dt.timedelta(days=k + delay)))
    _, levels = adapt.steer(issued, step)
    places = np.array([adapt.place(f.fine, f.truth) for f in issued])
    done = n - delay
    for slot, level in enumerate(adapt.LEVELS):
        share = np.mean(places[:done] <= levels[:done, slot])
        assert abs(share - level) <= adapt.promise(step, done, delay) + 1e-12


def test_a_simple_rules_distribution_is_its_own_past_errors():
    errors = np.arange(100.0)
    fine = adapt.from_errors(10.0, errors)
    assert fine[adapt.FINE.tolist().index(0.5)] == pytest.approx(10 + 49.5)
    assert config.SIMPLE == {"R": "share", "O": "rest"}
