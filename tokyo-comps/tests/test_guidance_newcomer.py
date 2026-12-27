"""A company the locked model never met, and the market's coordinates: both must give the model's own answers."""
import dataclasses
import datetime as dt

import numpy as np
import pytest
from scipy import stats

from arena import config, hier, known, nuts
from arena.cases import Case, Finished
from guidance import leftout, market, newcomer

DAY = dt.date(2024, 10, 20)


def finished(data: hier.Data, i: int) -> list[Finished]:
    rows = [Finished(data.companies[i], data.sectors[data.sector_of[i]], dt.date(2017 + data.years[t], 3, 31), data.years[t], bool(h), w, b, y)
            for c, t, h, w, b, y in zip(data.company, data.year, data.half, data.w, data.before, data.y) if c == i]
    first = [Finished(data.companies[i], data.sectors[data.sector_of[i]], dt.date(2016, 3, 31), -1, False, w) for c, w in zip(data.loose_company, data.loose_w) if c == i]
    return first + rows


def hidden(data: hier.Data, i: int) -> hier.Data:
    keep, loose = data.company != i, data.loose_company != i
    return dataclasses.replace(data, company=data.company[keep], year=data.year[keep], half=data.half[keep], w=data.w[keep], before=data.before[keep], y=data.y[keep],
                               loose_company=data.loose_company[loose], loose_w=data.loose_w[loose])


def case(data: hier.Data, new, i: int, sector: str | None = None) -> Case:
    return Case("R", data.companies[i], sector or data.sectors[data.sector_of[i]], dt.date(2025, 3, 31), len(data.years), DAY, bool(new["half"][i]), float(new["before"][i]),
                float(new["y"][i]), 1.0, 1.0, 0.0, 1.0, "")


@pytest.fixture(scope="module")
def world():
    rng = np.random.default_rng(11)
    truth = known.fill(dict(known.CENTRE), rng, 5, 6, 60)
    data, new = known.simulate(truth, rng, half_from=4)
    odd = int(np.argmax(np.abs(truth["a"] - truth["m"][truth["sector_of"]])))
    return data, new, hier.fit(data, 1.0, [1], chains=2, warmup=400, draws=600), hier.fit(hidden(data, odd), 1.0, [2], chains=2, warmup=400, draws=600), odd


LEVELS = np.array([0.1, 0.25, 0.5, 0.75, 0.9])


def test_with_its_own_years_a_hidden_company_is_forecast_as_if_it_had_been_in_the_fit(world):
    data, new, full, without, odd = world
    row = case(data, new, odd)
    met = hier.mixture_quantiles(*full.predictive(row.code, row.sector, row.cohort, row.half, row.before, row.y, np.random.default_rng(1), 1200), LEVELS)
    general = newcomer.shared(without, "R", DAY, 1200)
    own = hier.mixture_quantiles(*newcomer.forecast(general, finished(data, odd), row, np.random.default_rng(2)), LEVELS)
    industry = hier.mixture_quantiles(*newcomer.forecast(general, [], row, np.random.default_rng(3)), LEVELS)
    wide = met[-1] - met[0]
    assert np.max(np.abs(own - met)) < 0.12 * wide
    assert abs(industry[2] - met[2]) > 2 * abs(own[2] - met[2]), "the company was chosen for being unlike its industry"


def test_without_own_years_it_is_the_model_s_answer_for_a_stranger(world):
    data, new, _, without, odd = world
    for sector in (None, "an industry nobody has seen"):
        row = case(data, new, odd, sector)
        a = hier.mixture_quantiles(*without.predictive("stranger", row.sector, row.cohort, row.half, row.before, row.y, np.random.default_rng(4), 1200), LEVELS)
        b = hier.mixture_quantiles(*newcomer.forecast(newcomer.shared(without, "R", DAY, 1200), [], row, np.random.default_rng(5)), LEVELS)
        assert np.max(np.abs(a - b)) < 0.1 * (a[-1] - a[0]), sector


def test_the_grid_is_the_integral():
    """One draw, repeated: the picked levels must have the mean and spread that a much finer sum gives."""
    values = {"logit_rho": 0.0, "c0": 0.5, "log_tau_c": -9, "m0": 0.3, "log_tau_m": -9, "log_tau_a": 0.2, "lam": -0.5, "log_tau_omega": -0.7, "kappa": 0.0,
              "log_tau_u": -9, "log_tau_h": -9, "log_nu": 1.0}
    n = 40_000
    general = newcomer.Shared("R", DAY, 1.0, ("s",), (0, 1), np.tile([values[k] for k in hier.GLOBALS], (n, 1)), {k: np.zeros((n, 1 if k in ("z_c", "z_m") else 2)) for k in newcomer.EFFECTS})
    own = [Finished("x", "s", DAY, t, False, w, b, y) for t, w, b, y in ((0, 1.9, 1.2, 0.3), (1, 1.4, 1.9, -0.5))]
    row = Case("R", "x", "s", DAY, 1, DAY, False, 1.4, 0.2, 1.0, 1.0, 0.0, 1.0, "")
    centre, scale, _ = newcomer.forecast(general, own, row, np.random.default_rng(6))
    a, w = np.meshgrid(np.linspace(-7, 7, 1401), np.linspace(-3, 3, 301), indexing="ij")
    log = stats.norm.logpdf(a, 0.3, np.exp(0.2)) + stats.norm.logpdf(w, 0, np.exp(-0.7))
    for r in own:
        log += stats.t.logpdf(r.w, 2 + np.e, a + 0.5 * (r.before - a) - 0.5 * r.y, np.exp(-0.5 + w))
    p = np.exp(log - log.max())
    p /= p.sum()
    level = 2 * (centre + 0.1 - 0.7)                        # centre = a / 2 + 1.4 / 2 - 0.1
    assert np.mean(level) == pytest.approx(float(np.sum(p * a)), abs=0.02)
    assert np.std(level) == pytest.approx(float(np.sqrt(np.sum(p * a * a) - np.sum(p * a) ** 2)), abs=0.02)
    assert np.mean(np.log(scale)) == pytest.approx(float(np.sum(p * (w - 0.5))), abs=0.02)


def test_the_file_gives_back_what_was_written_and_the_same_bytes(world, tmp_path):
    general = [newcomer.shared(world[3], "R", day, 50) for day in (dt.date(2020, 1, 5), DAY)]
    for name in ("a.npz", "b.npz"):
        newcomer.write(tmp_path / name, general)
    assert (tmp_path / "a.npz").read_bytes() == (tmp_path / "b.npz").read_bytes()
    back = newcomer.read(tmp_path / "a.npz")
    assert [one.day for one in back] == [one.day for one in general] and back[1].sectors == general[1].sectors and back[1].years == general[1].years
    np.testing.assert_allclose(back[1].globals, general[1].globals, rtol=1e-6)
    assert newcomer.as_of(back, dt.date(2020, 1, 4)) is None
    assert newcomer.as_of(back, dt.date(2024, 10, 19)).day == dt.date(2020, 1, 5) and newcomer.as_of(back, DAY).day == DAY


def test_a_hidden_company_is_in_no_fit_that_forecasts_it(monkeypatch):
    from arena import cases, entrants
    from guidance import study
    from nowcast import panel as inyear
    from nowcast.study import read_folds
    panel = inyear.read(study.ROOT / "data" / "inyear_synthetic")
    own = [c for c in cases.build(panel, read_folds(study.ROOT / "nowcast" / "out" / "smoke" / "folds.csv.gz")) if c.target == "R"]
    fitted, asked = [], []
    real = entrants.believed

    def watch(known_, *rest):
        fitted.append({row.code for row in known_.rows})
        assert all(row.fy_end < known_.day for row in known_.rows)
        return real(known_, *rest)

    ask = newcomer.forecast
    monkeypatch.setattr(entrants, "believed", watch)
    monkeypatch.setattr(newcomer, "forecast", lambda general, rows, one, *rest: (asked.append((len(fitted) - 1, one.code)), ask(general, rows, one, *rest))[1])
    small = entrants.Settings(chains=1, warmup=30, draws=30, use=20, insist=False)
    leftout.table(panel, own, "R", leftout.Plan((2024,), 2, (leftout.ALL, leftout.Arm("14", 14)), small), lambda line: None)
    assert asked and all(code not in fitted[k] for k, code in asked)
    assert {len(some) for some in fitted[2::2]} == {14}


# ---------- the market's coordinates ----------

def test_the_moved_density_is_the_old_one_with_its_jacobian(world):
    data = world[0]
    density, moved = (lambda q: hier.log_density(q, data)), None
    moved = market.direct(density, data)
    rng = np.random.default_rng(7)
    q = market.start(data, rng)
    lp, g = moved(q)
    z = market.to_standard(q, data)
    jacobian = sum((data.slices()[e].stop - data.slices()[e].start) * q[hier.GLOBALS.index(t)] for e, t in market.PAIRS)
    assert lp == pytest.approx(density(z)[0] - jacobian, rel=1e-12)
    for k in range(data.dimension):
        up, down = q.copy(), q.copy()
        up[k] += 1e-5
        down[k] -= 1e-5
        slope = (moved(up)[0] - moved(down)[0]) / 2e-5
        assert g[k] == pytest.approx(slope, abs=2e-4 * (1 + abs(slope))), k
    np.testing.assert_allclose(market.to_standard(np.stack([q, q]), data), np.stack([z, z]))


def test_small_panels_are_refused_and_on_a_larger_one_both_coordinates_have_the_same_posterior(world):
    with pytest.raises(ValueError, match="use arena.hier.fit"):
        market.fit(world[0], 1.0, [3], chains=1, warmup=5, draws=5)
    rng = np.random.default_rng(12)
    data, _ = known.simulate(known.fill(dict(known.CENTRE), rng, 10, 8, 250), rng, half_from=6)
    full = hier.fit(data, 1.0, [4], chains=2, warmup=400, draws=600)
    other = market.fit(data, 1.0, [3], chains=2, warmup=400, draws=600)
    assert other.diagnostics["rhat_max"] < 1.06
    for name in hier.GLOBALS:
        a, b = full.of(name), other.of(name)
        sizes = [nuts.ess(x.reshape(2, -1)) for x in (a, b)]
        error = np.sqrt(np.var(a) / sizes[0] + np.var(b) / sizes[1])
        assert abs(np.mean(a) - np.mean(b)) < 4.5 * error, name
    levels = full.levels().mean(axis=0), other.levels().mean(axis=0)
    assert np.max(np.abs(levels[0] - levels[1])) < 0.35 * np.std(levels[0])


def test_the_constants_are_the_arena_s():
    assert len(config.FINE) == 199 and newcomer.EFFECTS == ("z_c", "z_m", "z_u", "z_h")


def test_own_years_find_the_industry_among_several(world):
    data, new, _, without, odd = world
    general, row = newcomer.shared(without, "R", DAY, 1200), case(data, new, odd)
    own = finished(data, odd)
    ask = lambda industries, rows, seed: hier.mixture_quantiles(*newcomer.forecast(general, rows, row, np.random.default_rng(seed), industries), LEVELS)     # noqa: E731
    one = ask(None, [], 1)
    np.testing.assert_allclose(ask({row.sector: 7.0}, [], 1), one)
    several: dict[str | None, float] = {name: 1.0 for name in general.sectors}
    vague, sure = ask({**several, None: 5.0}, [], 2), ask({**several, None: 5.0}, own, 3)
    assert vague[-1] - vague[0] > 0.95 * (one[-1] - one[0])
    known_industry = ask(None, own, 4)
    assert np.max(np.abs(sure - known_industry)) < 0.2 * (known_industry[-1] - known_industry[0])
    with pytest.raises(ValueError):
        ask({row.sector: 0.0}, [], 1)


def test_the_exchange_s_industry_becomes_weights_and_leaves_room_for_none():
    held = newcomer.read(newcomer.Path(newcomer.__file__).with_name("frozen") / "shared-R.npz")[-1]
    ours = newcomer.exchange_of()
    assert len(ours) == 136 and {sector for _, sector in ours.values()} == set(held.sectors)
    for industry in {industry for industry, _ in ours.values()}:
        weights = newcomer.industries_of(industry)
        assert weights.pop(None) == 5.0 and sum(weights.values()) == sum(one == industry for one, _ in ours.values())
    assert newcomer.industries_of("建設業") == {None: 5.0}                 # construction: none of ours
    whole, less = newcomer.industries_of("小売業"), newcomer.industries_of("小売業", "restaurants")
    assert less["restaurants"] == whole["restaurants"] - 1 and {k: v for k, v in less.items() if k != "restaurants"} == {k: v for k, v in whole.items() if k != "restaurants"}
