"""The hierarchical model and its sampler against answers known beforehand."""
import dataclasses
import math

import numpy as np
import pytest
from scipy import special, stats

from arena import config, hier, known, native, nuts

RNG = np.random.default_rng


def panel(seed: int = 1, companies: int = 40, years: int = 5, **change) -> tuple[dict, hier.Data, dict]:
    rng = RNG(seed)
    truth = known.fill({**known.CENTRE, **change}, rng, 5, years, companies)
    data, new = known.simulate(truth, rng, half_from=years - 2)
    return truth, data, new


ALL_FLAGS = [hier.FULL, 0, *(hier.without(part) for part in hier.PARTS)]


@pytest.mark.parametrize("flags", ALL_FLAGS)
def test_the_gradient_is_the_slope_of_the_density(flags):
    _, data, _ = panel()
    rng = RNG(3)
    for _ in range(2):
        q = rng.normal(0, 0.6, data.dimension)
        _, g = hier.log_density(q, data, flags)
        for k in range(data.dimension):
            up, down = q.copy(), q.copy()
            up[k] += 1e-5
            down[k] -= 1e-5
            slope = (hier.log_density(up, data, flags)[0] - hier.log_density(down, data, flags)[0]) / 2e-5
            assert g[k] == pytest.approx(slope, abs=2e-4 * (1 + abs(slope))), (k, flags)


@pytest.mark.skipif(native.library() is None, reason="no C compiler here: the numpy version is the only one")
@pytest.mark.parametrize("flags", ALL_FLAGS)
def test_the_c_version_is_the_numpy_version(flags):
    _, data, _ = panel()
    rng = RNG(4)
    fast, _ = hier.compiled(data, flags)
    for spread in (0.1, 0.7, 2.0):
        q = rng.normal(0, spread, data.dimension)
        a, ga = hier.log_density(q, data, flags)
        b, gb = fast(q)
        assert b == pytest.approx(a, rel=1e-11)
        np.testing.assert_allclose(gb, ga, rtol=1e-9, atol=1e-8)


@pytest.mark.skipif(native.library() is None, reason="no C compiler here")
def test_a_chain_in_c_is_the_chain_in_python():
    _, data, _ = panel()
    density, move = hier.compiled(data)
    assert move is not None
    start = hier.start_points(data, 1, RNG(5))[0]
    a = nuts.sample(density, start, 60, 40, RNG(6), 0.9, 7, move)
    b = nuts.sample(density, start, 60, 40, RNG(6), 0.9, 7, None)
    assert (a.depth == b.depth).all() and a.depth.max() > 3
    np.testing.assert_allclose(a.draws, b.draws, rtol=1e-6, atol=1e-6)


def test_the_density_is_the_model_written_a_second_time():
    """The likelihood and the priors from scipy's distributions, term by term; equal up to one constant."""
    _, data, _ = panel(companies=10)
    p, at = config.PRIORS, data.slices()

    def plain(q: np.ndarray) -> float:
        g = dict(zip(hier.GLOBALS, q))
        half = lambda x, s: stats.halfnorm.logpdf(math.exp(x), scale=s) + x                          # noqa: E731
        rho, tau_c, tau_m, tau_a = special.expit(g["logit_rho"]), math.exp(g["log_tau_c"]), math.exp(g["log_tau_m"]), math.exp(g["log_tau_a"])
        c, m = g["c0"] + tau_c * q[at["z_c"]], g["m0"] + tau_m * q[at["z_m"]]
        u, h, a = math.exp(g["log_tau_u"]) * q[at["z_u"]], math.exp(g["log_tau_h"]) * q[at["z_h"]], q[at["a"]]
        scale = np.exp(g["lam"] + math.exp(g["log_tau_omega"]) * q[at["z_omega"]])
        nu = 2 + math.exp(g["log_nu"])
        total = (stats.norm.logpdf(g["logit_rho"], 0, p["logit_rho_sd"]) + stats.norm.logpdf(g["c0"], p["c_mean"], p["c_sd"])
                 + stats.norm.logpdf(g["m0"], 0, p["m_sd"]) + stats.norm.logpdf(g["lam"], p["log_scale_mean"], p["log_scale_sd"])
                 + stats.norm.logpdf(g["kappa"], 0, p["regime_sd"]) + stats.norm.logpdf(g["log_nu"], p["log_nu_mean"], p["log_nu_sd"])
                 + half(g["log_tau_c"], p["c_sector"]) + half(g["log_tau_m"], p["m_sector"]) + half(g["log_tau_a"], p["a_company"])
                 + half(g["log_tau_omega"], p["log_scale_company"]) + half(g["log_tau_u"], p["year_level"]) + half(g["log_tau_h"], p["year_scale"]))
        total += sum(stats.norm.logpdf(q[at[name]]).sum() for name in ("z_c", "z_m", "z_u", "z_h", "z_omega"))
        total += stats.norm.logpdf(a, m[data.sector_of], tau_a).sum()
        for i, t, half_year, w, before, y in zip(data.company, data.year, data.half, data.w, data.before, data.y):
            mean = a[i] + rho * (before - a[i]) - c[data.sector_of[i]] * y + u[t]
            total += stats.t.logpdf(w, nu, mean, scale[i] * math.exp(h[t] + g["kappa"] * half_year))
        for i, w in zip(data.loose_company, data.loose_w):
            total += stats.t.logpdf(w, nu, a[i], scale[i] / math.sqrt(1 - rho ** 2))
        return float(total)

    rng = RNG(8)
    gaps = [plain(q) - hier.log_density(q, data)[0] for q in (rng.normal(0, 0.8, data.dimension) for _ in range(6))]
    assert np.ptp(gaps) < 1e-8


# ---------- the sampler on targets whose answer is known ----------

def test_the_sampler_finds_a_correlated_normal():
    cover = np.array([[1.0, 0.9 * 20, 0], [0.9 * 20, 400.0, 0], [0, 0, 1e-4]])
    inverse, mean = np.linalg.inv(cover), np.array([1.0, -30.0, 0.5])
    target = lambda q: (-0.5 * float((q - mean) @ inverse @ (q - mean)), -inverse @ (q - mean))      # noqa: E731
    x = np.stack([nuts.sample(target, np.zeros(3), 600, 1500, RNG(k)).draws for k in range(4)])
    for k in range(3):
        size, sd = nuts.ess(x[:, :, k]), math.sqrt(cover[k, k])
        assert nuts.rhat(x[:, :, k]) < 1.01 and size > 800
        assert abs(x[:, :, k].mean() - mean[k]) < 4.5 * sd / math.sqrt(size)
        assert x[:, :, k].std() == pytest.approx(sd, rel=0.08)
    assert np.corrcoef(x[:, :, 0].ravel(), x[:, :, 1].ravel())[0, 1] == pytest.approx(0.9, abs=0.03)


def test_the_sampler_finds_heavy_tails():
    nu = 5.0
    target = lambda q: (-(nu + 1) / 2 * float(np.sum(np.log1p(q * q / nu))), -(nu + 1) * q / (nu + q * q))       # noqa: E731
    x = np.concatenate([nuts.sample(target, np.zeros(2), 400, 2500, RNG(k)).draws.ravel() for k in range(4)])
    for level in (0.05, 0.25, 0.75, 0.95):
        assert np.mean(x < stats.t.ppf(level, nu)) == pytest.approx(level, abs=0.02)


def test_a_funnel_is_reported_as_divergent():
    """Neal's funnel cannot be sampled with one step size: the count of divergences has to say so."""
    def funnel(q: np.ndarray) -> tuple[float, np.ndarray]:
        v, x = q[0], q[1:]
        with np.errstate(over="ignore", invalid="ignore"):
            weight = np.exp(-v) if v > -700 else np.inf
            total = float(np.sum(x * x)) * weight
            return -v * v / 18 - 0.5 * total - 0.5 * len(x) * v, np.concatenate([[-v / 9 + 0.5 * total - 0.5 * len(x)], -x * weight])
    assert sum(nuts.sample(funnel, np.zeros(10), 300, 700, RNG(k), target=0.8).divergences for k in range(3)) > 0


def test_r_hat_and_effective_size_on_series_with_a_known_answer():
    rng = RNG(9)
    good = rng.normal(size=(4, 1000))
    assert nuts.rhat(good) < 1.01 and 3000 < nuts.ess(good) < 5500
    stuck = good.copy()
    stuck[0] += 1.0
    assert nuts.rhat(stuck) > 1.05
    wide = good.copy()
    wide[0] *= 3                                        # same level, another spread: the folded version sees it
    assert nuts.rhat(wide) > 1.05
    phi, x = 0.8, np.zeros((4, 5000))
    for k in range(1, 5000):
        x[:, k] = phi * x[:, k - 1] + rng.normal(size=4)
    assert nuts.ess(x) == pytest.approx(20000 * (1 - phi) / (1 + phi), rel=0.25)


# ---------- the model ----------

def test_it_recovers_what_was_put_in_and_the_sampler_is_healthy():
    truth, data, _ = panel(seed=11, companies=130, years=7)
    fit = hier.fit(data, 1.0, [1], warmup=300, draws=300)
    assert fit.diagnostics["rhat_max"] < 1.06 and fit.diagnostics["ess_min"] > 100 and fit.diagnostics["divergences"] <= 6
    wide = {name: (np.quantile(fit.of(name), 0.005), np.quantile(fit.of(name), 0.995)) for name in hier.GLOBALS}
    put_in = known.truths(truth)
    outside = [name for name in hier.GLOBALS if not wide[name][0] <= put_in[name] <= wide[name][1]]
    assert len(outside) <= 1, outside
    level = fit.of("a").mean(axis=0)
    own = np.array([np.mean(np.concatenate([data.w[data.company == i], data.loose_w[data.loose_company == i]])) for i in range(130)])
    assert np.mean((level - truth["a"]) ** 2) < 0.9 * np.mean((own - truth["a"]) ** 2), "pooling and the carry have to help"


def test_simulation_based_calibration_in_small():
    """The full table (300 panels) is arena/out/known; here 40 panels guard against a broken density or sampler."""
    found = known.calibration(40, bins=5)
    assert found["rejected_after_holm"] == []


def test_the_simple_rules_are_points_of_the_model():
    """With rho and c at the corners, no year shock and a tiny error, the model's year is the rule's."""
    before, y, own = 0.13, 0.05, 0.02
    for rho, c, wanted in ((1.0, 1.0, before - y), (1.0, 0.0, before), (0.0, 0.0, own), (1.0, 0.45, before - 0.45 * y)):
        q = np.zeros(len(hier.GLOBALS) + 6)
        q[0], q[1] = (40.0 if rho else -40.0), c
        q[[2, 4, 5, 7, 9, 10]] = -30.0
        q[6] = -20.0
        data = hier.Data(("x",), ("s",), (2020,), np.zeros(1, int), *(np.zeros(1, k) for k in (int, int, float, float, float, float, int, float)))
        q[data.slices()["a"]] = own / 0.1
        fit = hier.Fit(data, 0.1, hier.FULL, q[None, :], {}, data.slices())
        centre, scale, _ = fit.predictive("x", "s", 2021, False, before, y, RNG(1))
        assert centre[0] == pytest.approx(wanted, abs=1e-9) and scale[0] < 1e-8


def test_mixture_quantiles_are_those_of_a_large_sample():
    rng = RNG(12)
    centre, scale, nu = rng.normal(0, 1, 50), rng.lognormal(-1, 0.8, 50), rng.uniform(2.1, 30, 50)
    levels = np.array(config.FINE)
    q = hier.mixture_quantiles(centre, scale, nu, levels)
    height = np.array([np.mean(special.stdtr(nu, (x - centre) / scale)) for x in q])
    np.testing.assert_allclose(height, levels, atol=2e-4)
    assert (np.diff(q) > 0).all()


def test_an_unknown_company_and_an_unknown_year_widen_the_range():
    _, data, _ = panel(seed=13, companies=60)
    fit = hier.fit(data, 1.0, [2], chains=2, warmup=200, draws=200)
    levels = np.array([0.1, 0.9])
    width = lambda code, year: float(np.ptp(hier.mixture_quantiles(*fit.predictive(code, "s00", year, True, 0.2, 0.0, RNG(1)), levels)))      # noqa: E731
    known_one = np.median([width(f"c{i:03d}", 4) for i in range(0, 60, 5)])
    assert width("new", 4) > 1.3 * known_one
    assert width("c000", 99) > 0.95 * width("c000", 4)


def test_without_a_compiler_the_numpy_version_answers(monkeypatch):
    monkeypatch.setenv("ARENA_NO_C", "1")
    native.library.cache_clear()
    try:
        _, data, _ = panel(companies=8, years=3)
        density, move = hier.compiled(data)
        assert move is None and math.isfinite(density(np.zeros(data.dimension))[0])
        assert hier.fit(data, 1.0, [3], chains=1, warmup=30, draws=10).draws.shape == (10, data.dimension)
    finally:
        native.library.cache_clear()


def test_switched_off_parts_leave_the_likelihood():
    _, data, _ = panel()
    q = RNG(1).normal(0, 0.5, data.dimension)
    changed = dataclasses.replace(data, half=1 - data.half)
    assert hier.log_density(q, data)[0] != hier.log_density(q, changed)[0]
    assert hier.log_density(q, data, hier.without("regime"))[0] == hier.log_density(q, changed, hier.without("regime"))[0]
