"""`pair`: its density, its arithmetic and its forecast against answers known beforehand."""
import dataclasses
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from scipy import integrate

from arena import hier
from guidance.next import config, known, pair
from guidance.next.pair import PROFIT, Mixture, Open

RNG = np.random.default_rng


def panel(seed=1, companies=24, years=5, **change):
    rng = RNG(seed)
    t = {**known.CENTRE, **known.NEW, **change}
    e = known.effects(t, rng, 4, years, companies)
    y = rng.standard_t(4, (years + 1, companies))
    rows, w = known.simulate(t, e, y, rng.random(y.shape) < 0.3, rng.normal(0, 3, y.shape), rng.normal(0, 3, y.shape), years - 2, rng)
    return t, rows, w


@pytest.mark.parametrize("flags", range(8))
def test_the_gradient_is_the_slope_of_the_density(flags):
    _, rows, _ = panel()
    q = RNG(3).normal(0, 0.6, rows.dimension)
    _, g = pair.log_density(q, rows, flags)
    for k in range(rows.dimension):
        up, down = q.copy(), q.copy()
        up[k] += 1e-5
        down[k] -= 1e-5
        slope = (pair.log_density(up, rows, flags)[0] - pair.log_density(down, rows, flags)[0]) / 2e-5
        assert g[k] == pytest.approx(slope, abs=2e-4 * (1 + abs(slope))), (k, flags)


@pytest.mark.skipif(pair.library() is None, reason="no C compiler here: the numpy version is the only one")
@pytest.mark.parametrize("flags", range(8))
def test_the_c_version_is_the_numpy_version(flags):
    _, rows, _ = panel()
    fast, _ = pair.compiled(rows, flags)
    for spread in (0.1, 0.7, 1.5):
        q = RNG(4).normal(0, spread, rows.dimension)
        a, ga = pair.log_density(q, rows, flags)
        b, gb = fast(q)
        assert b == pytest.approx(a, rel=1e-11)
        np.testing.assert_allclose(gb, ga, rtol=1e-8, atol=1e-7)


def test_without_its_new_parts_it_is_the_arenas_model():
    _, rows, _ = panel()
    d = rows.base
    shared = np.r_[0:12, 19:19 + 2 * len(d.sectors) + 2 * len(d.years) + 2 * len(d.companies)]
    q = RNG(5).normal(0, 0.5, rows.dimension)
    others = np.setdiff1d(np.arange(rows.dimension), shared)
    a, ga = pair.log_density(q, rows, 0)
    b, gb = hier.log_density(q[shared], d)
    assert a + 0.5 * np.sum(q[others] ** 2) == pytest.approx(b, rel=1e-12)
    np.testing.assert_allclose(ga[shared], gb, rtol=1e-9, atol=1e-9)
    np.testing.assert_allclose(ga[others], -q[others])


def test_switched_on_and_set_to_nothing_the_new_parts_change_nothing():
    """lambda = d = delta = alpha = 0 is the arena's model also with the flags on: the likelihood part is the same."""
    _, rows, _ = panel()
    q = RNG(6).normal(0, 0.5, rows.dimension)
    for name in ("d0", "delta", "alpha0", "alpha1", "lambda0"):
        q[pair._G[name]] = 0.0
    q[pair._G["log_tau_d"]] = q[pair._G["log_tau_lambda"]] = -60.0
    empty = dataclasses.replace(rows.base, w=rows.base.w[:0], before=rows.base.before[:0], y=rows.base.y[:0], half=rows.base.half[:0],
                                company=rows.base.company[:0], year=rows.base.year[:0], loose_company=rows.base.loose_company[:0], loose_w=rows.base.loose_w[:0])
    nothing = pair.Rows(empty, rows.loss[:0], rows.g1[:0], rows.g2[:0])
    likelihood = [pair.log_density(q, rows, flags)[0] - pair.log_density(q, nothing, flags)[0] for flags in (0, PROFIT)]
    assert likelihood[0] == pytest.approx(likelihood[1], rel=1e-12)


def one(alpha=0.4, nu=5.0):
    return Mixture(np.array([0.3]), np.array([1.2]), np.array([nu]), np.array([alpha]))


def test_the_distribution_function_is_the_integral_of_the_density_that_is_fitted():
    """One finished year, everything else at zero: the density as a function of w has to be the slope of the forecast's distribution function."""
    _, rows, _ = panel(companies=4)
    d = rows.base
    single = dataclasses.replace(d, w=np.zeros(1), before=np.array([0.7]), y=np.array([-1.5]), half=np.ones(1), company=np.array([2]), year=np.array([1]),
                                 loose_company=d.loose_company[:0], loose_w=d.loose_w[:0])
    q = RNG(7).normal(0, 0.4, rows.dimension)
    row = lambda w: pair.Rows(dataclasses.replace(single, w=np.array([w])), np.ones(1), np.array([2.0]), np.array([-3.0]))
    none = pair.Rows(dataclasses.replace(single, w=np.zeros(0), before=np.zeros(0), y=np.zeros(0), half=np.zeros(0), company=np.zeros(0, int), year=np.zeros(0, int)),
                     np.zeros(0), np.zeros(0), np.zeros(0))
    base = pair.log_density(q, none, PROFIT)[0]
    density = lambda w: float(np.exp(pair.log_density(q, row(w), PROFIT)[0] - base))
    fit = pair.Fit(rows, PROFIT, 1.0, q[None, :], {}, rows.slices())
    mix = pair.predictive(fit, Open(d.companies[2], d.sectors[d.sector_of[2]], 1, True, 0.7, -1.5, True, 2.0), RNG(1), 1, np.array([-3.0]))
    middle, wide = float(mix.centre[0]), float(mix.scale[0])
    for a, b in ((-4, -1), (-1, 0), (0, 1), (1, 5)):
        a, b = middle + a * wide, middle + b * wide
        area = integrate.quad(density, a, b)[0]
        assert area == pytest.approx(float(np.diff(mix.height(np.array([a, b])))[0]), abs=1e-7)


@pytest.mark.skipif(pair.library() is None, reason="no C compiler here")
def test_every_processor_samples_the_same_chain():
    """numpy picks its log and exp by the processor. On GitHub's, without AVX-512, their last digits differed, and so did every chain."""
    code = ("import hashlib, sys; sys.path[:0] = ['.', 'tests']\n"
            "from test_guidance_next_pair import panel\nfrom guidance.next import pair\n"
            "_, rows, _ = panel(seed=8, companies=30)\n"
            "print(hashlib.sha256(pair.fit(rows, 1.0, [1], 7, chains=1, warmup=80, draws=20).draws.tobytes()).hexdigest())")
    said = set()
    for off in ("", "X86_V4 AVX512_ICL AVX512_SPR", "X86_V4 X86_V3 AVX512_ICL AVX512_SPR"):
        done = subprocess.run([sys.executable, "-W", "ignore", "-c", code], cwd=Path(__file__).parents[1], env={**os.environ, "NPY_DISABLE_CPU_FEATURES": off},
                              capture_output=True, text=True, check=True)
        said.add(done.stdout.strip())
    assert len(said) == 1


def test_the_state_is_the_logarithm_and_the_tangent_it_says_it_is():
    y = np.concatenate([[0.0, -1.0, 1.0, 300.0, -300.0, 800.0, -800.0], RNG(1).standard_t(2, 2000)])
    size, lean = pair.state_of(y)
    np.testing.assert_allclose(size, np.log((1 + np.abs(y)) / 2), rtol=1e-13, atol=1e-15)
    np.testing.assert_allclose(lean, np.tanh(y / 2), rtol=1e-13, atol=1e-15)


def test_draws_quantiles_and_the_distribution_function_agree():
    mix = one()
    wide = Mixture(*(np.repeat(part, 200_000) for part in (mix.centre, mix.scale, mix.nu, mix.alpha)))
    drawn = wide.draw(RNG(2))
    levels = np.array(config.QUANTILES)
    q = mix.quantiles(levels)
    np.testing.assert_allclose(mix.height(q), levels, atol=2e-4)
    assert np.max(np.abs(np.mean(drawn[:, None] <= q[None, :], axis=0) - levels)) < 0.005
    assert q[-1] - 0.3 > 0.3 - q[0]                                             # alpha above zero: the long side is up


def test_a_half_year_with_a_loss_gets_the_wider_range_that_was_put_in():
    t, rows, _ = panel(seed=8, companies=80, years=6, delta=1.0, d0=0.0, tau_d=0.0)
    # by the rule of the real fits: four chains, once more and twice as long where they do not agree (a chain can be caught in a narrow corner for some hundred draws)
    fit = pair.believed(rows, 1.0, [1], PROFIT, chains=4, warmup=400, draws=400)
    assert fit.diagnostics["rhat_max"] <= config.RHAT and fit.diagnostics["ess_min"] >= config.ESS
    low, high = np.quantile(fit.of("delta"), [0.01, 0.99])
    assert low < 1.0 < high and low > 0.3
    d = rows.base
    wide = [float(np.ptp(pair.predictive(fit, Open(d.companies[0], d.sectors[0], 99, True, 0.0, 0.5, loss), RNG(3), 200, np.zeros(200)).quantiles(np.array([0.1, 0.5, 0.9]))))
            for loss in (False, True)]
    assert 1.8 < wide[1] / wide[0] < 3.6


def test_sales_that_fall_take_the_profit_with_them():
    t, rows, _ = panel(seed=9, companies=60, years=5, lambda0=0.3, tau_lambda=0.0)
    fit = pair.fit(rows, 1.0, [2], PROFIT, chains=2, warmup=250, draws=250)
    assert np.mean(fit.of("lambda0")) == pytest.approx(0.3, abs=0.08)
    d = rows.base
    case = Open(d.companies[0], d.sectors[0], 99, True, 0.0, 0.0)
    down, up = (np.median(pair.predictive(fit, case, RNG(3), 200, np.full(200, g)).centre) for g in (-3.0, 3.0))
    assert up - down == pytest.approx(6 * 0.3, abs=0.6)
