"""research/forecast: the sampler, the scores, the backtest and the whole path.
All panels here are SYNTHETIC: drawn from known parameters."""
import json
import math
from pathlib import Path

import numpy as np
import pytest

from pipeline import history as hi
from research.forecast import __main__ as app
from research.forecast import backtest as bt
from research.forecast import required as rq
from research.forecast import score, simulate as sim, vectors
from research.forecast.model import Prior, fit, paths, rhat
from research.forecast.panel import PRIORS, make_panel, run

ROOT = Path(__file__).resolve().parents[1]
QUICK = dict(draws=300, burn=200)


# -- scores -------------------------------------------------------------------
def test_crps_matches_the_closed_form_for_a_normal():
    draws = np.random.default_rng(1).normal(2, 3, size=(200_000, 1))
    y = np.array([4.0])
    z = (4 - 2) / 3
    cdf, pdf = 0.5 * (1 + math.erf(z / math.sqrt(2))), math.exp(-z * z / 2) / math.sqrt(2 * math.pi)
    assert score.crps(draws, y)[0] == pytest.approx(3 * (z * (2 * cdf - 1) + 2 * pdf - 1 / math.sqrt(math.pi)), abs=0.01)


def test_crps_of_a_point_forecast_is_the_absolute_error():
    assert score.crps(np.full((10, 1), 5.0), np.array([3.0]))[0] == 2


def test_honest_forecasts_score_best():
    rng = np.random.default_rng(2)
    y = rng.normal(size=4000)
    base = rng.normal(size=(1000, 1))
    honest, narrow, shifted = (score.crps(d + np.zeros_like(y), y).mean() for d in (base, 0.3 * base, base + 0.5))
    assert honest < narrow and honest < shifted


def test_pinball_coverage_and_pit_on_known_numbers():
    draws, y = np.arange(101.0)[:, None], np.array([95.0])
    assert score.pinball(draws, y, (0.9,))[0, 0] == pytest.approx(0.9 * 5)
    assert score.covered(draws, y, (0.8, 0.95))[:, 0].tolist() == [False, True]
    assert score.pit(draws, y)[0] == pytest.approx(95 / 101)


def test_clustered_range_is_wider_when_a_companys_years_move_together():
    rng = np.random.default_rng(3)
    bench = np.ones((40, 4))
    once = rng.normal(0.95, 0.3, (40, 1)).repeat(4, 1)          # four copies of one fact
    apart = rng.normal(0.95, 0.3, (40, 4))                       # four facts
    width = [np.subtract(*score.skill_interval(m, bench, np.random.default_rng(4))[::-1]) for m in (once, apart)]
    assert width[0] > 1.5 * width[1]


# -- the model ----------------------------------------------------------------
def test_the_model_recovers_what_regressions_get_wrong():
    rng = np.random.default_rng(5)
    x = sim.world(rng, 30, 0.6, 6, **sim.ROE_WORLD)
    f = fit(x[..., :5], sim.SECTOR, [PRIORS["roe"]] * 30, rng, **QUICK)
    assert f.phi.mean() == pytest.approx(0.6, abs=0.08)
    assert sim.pooled_ols(x[..., :5]).mean() > 0.7           # mixes good companies with good years
    assert sim.within_ols(x[..., :5]).mean() < 0.3           # Nickell bias
    inside = score.covered(paths(f, 1, rng)[..., 0], x[..., 5]).mean(axis=(1, 2))
    assert inside == pytest.approx([0.5, 0.8, 0.95], abs=0.05)


def test_fixed_phi_and_zero_levels_are_a_random_walk():
    rng = np.random.default_rng(6)
    x = sim.world(rng, 2, 1.0, 5, **sim.ROE_WORLD)
    draws, f = bt.forecast_draws("no_change", x, sim.SECTOR, [PRIORS["roe"]] * 2, False, rng, horizon=3, draws=3000, burn=200)
    assert (f.level == 0).all() and (f.phi == 0).all()
    np.testing.assert_allclose(np.median(draws[..., 0], 0), x[..., -1], atol=0.01)
    spread = draws.std(axis=0).mean(axis=(0, 1))
    assert spread[2] / spread[0] == pytest.approx(math.sqrt(3), abs=0.15)     # uncertainty grows with the root of time


def test_short_runs_are_allowed_and_gaps_are_refused():
    rng = np.random.default_rng(7)
    x = sim.world(rng, 1, 0.5, 5, **sim.ROE_WORLD)
    x[0, :10, :3] = np.nan
    x[0, 10, :4] = np.nan                                     # one year only: leans on its sector
    f = fit(x, sim.SECTOR, [PRIORS["roe"]], rng, **QUICK)
    assert np.isfinite(paths(f, 2, rng)).all()
    x[0, 20, 2] = np.nan
    with pytest.raises(ValueError, match="gap"):
        fit(x, sim.SECTOR, [PRIORS["roe"]], rng, **QUICK)
    x[0, 20, 4] = np.nan
    with pytest.raises(ValueError, match="latest"):
        fit(x, sim.SECTOR, [PRIORS["roe"]], rng, **QUICK)


def test_chains_agree_and_rhat_notices_when_they_dont():
    rng = np.random.default_rng(8)
    x = np.repeat(sim.world(rng, 1, 0.6, 5, **sim.ROE_WORLD), 4, 0)
    f = fit(x, sim.SECTOR, [PRIORS["roe"]] * 4, rng, draws=1500, burn=500)
    assert max(rhat(getattr(f, k)) for k in ("phi", "tau", "omega", "kappa", "scale")) < 1.1
    assert rhat(np.concatenate([rng.normal(0, 1, (100, 2)), rng.normal(3, 1, (100, 2))], axis=1)) > 1.5


# -- the backtest ---------------------------------------------------------------
def test_origins():
    assert bt.origins(5, growth=False) == [3, 4]              # learn from years 1-3, then 1-4
    assert bt.origins(4, growth=True) == [2, 3]               # the same years, one growth rate fewer
    assert bt.origins(5, growth=False, horizon=2) == [3]
    assert bt.origins(3, growth=False) == []


def test_no_forecast_sees_its_own_outcome():
    rng = np.random.default_rng(9)
    x = sim.world(rng, 1, 0.6, 5, **sim.ROE_WORLD)
    changed = x.copy()
    changed[..., 4] += 1.0
    a, b = (bt.run(v, sim.SECTOR, [PRIORS["roe"]], False, 1, **QUICK) for v in (x, changed))
    for m in bt.METHODS:
        np.testing.assert_array_equal(a["methods"][m]["median"], b["methods"][m]["median"])


def test_verdict_needs_every_year_to_agree():
    bench = np.ones((10, 2))
    good = np.full((10, 2), 0.8)
    mixed = np.column_stack([np.full(10, 0.5), np.full(10, 1.1)])
    assert bt.verdict(good, bench, (0.1, 0.3)) == "better"
    assert bt.verdict(mixed, bench, (0.1, 0.3)) == "no_clear_difference"
    assert bt.verdict(good, bench, (-0.1, 0.3)) == "no_clear_difference"


# -- residual income ------------------------------------------------------------
def test_formula_equals_the_sum_it_stands_for():
    for phi in (0.0, 0.4, 0.9):
        assert rq.pb_of_fade(0.15, 0.1, phi, 0.08, 0.02) == pytest.approx(rq.pb_by_adding_up(0.15, 0.1, phi, 0.08, 0.02))


def test_required_values_put_back_give_the_price():
    level = rq.required_level(1.7, 0.12, 0.6, 0.08, 0.01)
    assert rq.pb_of_fade(0.12, level, 0.6, 0.08, 0.01) == pytest.approx(1.7)
    phi = rq.required_phi(1.2, 0.15, 0.08, 0.08, 0.01)
    assert rq.pb_of_fade(0.15, 0.08, phi, 0.08, 0.01) == pytest.approx(1.2)
    assert rq.required_phi(5.0, 0.09, 0.08, 0.08, 0.01) is None       # no persistence explains that
    with pytest.raises(ValueError):
        rq.pb_of_fade(0.1, 0.1, 0.5, 0.02, 0.03)


def test_shared_vectors_are_current():
    assert json.loads(vectors.OUT.read_text(encoding="utf-8")) == vectors.build()


# -- history -> panel -> forecast.json --------------------------------------------
def synthetic_history(n=24, phi=0.5, years=5):
    """SYNTHETIC companies as pipeline/history.py would write them."""
    rng = np.random.default_rng(10)
    roe = sim.world(rng, 1, phi, years, **sim.ROE_WORLD)[0, :n]
    growth = sim.world(rng, 1, 0.2, years, **sim.GROWTH_WORLD)[0, :n]
    companies, sector_of = {}, {}
    for i in range(n):
        code = f"SY{i:02d}"
        rows, sales, equity = [], 1e12, 5e11
        for t in range(years):
            sales, equity = sales * math.exp(growth[i, t]), equity * math.exp(rng.normal(0.04, 0.05))
            rows.append({"year_end": f"{2022 + t}-03-31", "back": years - 1 - t, "standard": "IFRS", "sales": sales,
                         "net_income": roe[i, t] * equity, "equity": equity, "roe": round(roe[i, t], 3), "roe_decimals": 3})
        doc = {"doc_id": "SYNTHETIC", "filing_date": "2026-06-20", "period_end": "2026-03-31", "elements": {}, "rows": rows}
        companies[code] = {"filings": [doc], "series": hi.build_series([doc])}
        sector_of[code] = f"s{i % 4}"
    return {"schema": 1, "companies": companies}, sector_of


def test_runs_stop_at_breaks():
    s = {"year_ends": ["2022-02-28", "2023-02-28", "2024-02-29", "2025-02-28"], "sales": [200, 100, 110, 121],
         "net_margin": [0.1, 0.2, 0.2, 0.2], "breaks": {"sales": ["2023-02-28"]}}
    assert run(s, "sales_growth") == pytest.approx([math.log(1.1)] * 2)
    assert run(s, "net_margin") == [0.2, 0.2, 0.2]
    assert run(s | {"sales": [200, 100, None, 121]}, "sales_growth") == []


def test_panel_is_aligned_on_the_latest_report():
    history, sector_of = synthetic_history(6)
    short = history["companies"]["SY00"]["series"]
    for k in ("year_ends", "sales", "equity", "roe", "net_margin", "net_income"):
        short[k] = short[k][2:]
    p = make_panel(history, sector_of, "roe")
    row = p.x[p.codes.index("SY00")]
    assert p.x.shape == (6, 5) and np.isnan(row[:2]).all() and not np.isnan(row[2:]).any()
    assert [sector_of[c] for c in p.codes] == sorted(sector_of.values())


def test_whole_path_on_synthetic_history():
    history, sector_of = synthetic_history()
    assert app.enough(history, sector_of)[0]
    kw = dict(fit_kw=dict(draws=100, burn=80), test_kw=dict(draws=150, burn=80), max_rhat=9)
    out = app.rounded(app.build(history, sector_of, **kw))
    assert out == app.rounded(app.build(history, sector_of, **kw))              # same input, same output
    json.dumps(out, allow_nan=False)
    record = out["companies"]["SY00"]["roe"]
    assert [h["year"] for h in record["history"]][-1] == "2026-03-31"
    assert [f["year"] for f in record["fan"]] == ["2027-03-31", "2028-03-31", "2029-03-31"]
    for f in record["fan"]:
        assert f["p5"] < f["p10"] < f["p25"] < f["p50"] < f["p75"] < f["p90"] < f["p95"]
    e = out["variables"]["roe"]["evaluation"]
    assert e["forecast_years"] == 2 and e["forecasts"] == 48 and e["methods"]["fade"]["verdict"]
    assert out["companies"]["SY00"]["sales_growth"]["fan"][0]["p5"] > -1
    assert "price" not in json.dumps(out["companies"])
    # chains that disagree publish nothing
    none = app.build(history, sector_of, **kw | {"max_rhat": 0.0})
    assert none["companies"] == {} and all("left_out" in v for v in none["variables"].values())


def test_a_measure_without_data_is_left_out_and_the_others_go_on():
    history, sector_of = synthetic_history()
    for c in history["companies"].values():
        c["series"]["net_margin"] = [None] * len(c["series"]["year_ends"])      # nobody
    for c in list(history["companies"].values())[5:]:
        c["series"]["roe"] = [None] * len(c["series"]["year_ends"])             # five companies
    kw = dict(fit_kw=dict(draws=60, burn=40), test_kw=dict(draws=60, burn=40), max_rhat=99)
    out = app.build(history, sector_of, **kw)
    assert "left_out" in out["variables"]["net_margin"] and "left_out" in out["variables"]["roe"]
    assert "evaluation" in out["variables"]["sales_growth"]
    assert all("roe" not in c for c in out["companies"].values())


def test_nothing_is_written_while_the_committed_history_is_too_short(tmp_path, monkeypatch, capsys):
    history = {"schema": 1, "companies": {"7203": {"series": {"year_ends": ["2026-03-31"]}, "filings": []}}}
    path = tmp_path / "history.json"
    path.write_text(json.dumps(history))
    monkeypatch.setattr(app, "HISTORY", path)
    monkeypatch.setattr(app, "OUT", tmp_path / "forecast.json")
    assert app.main([]) == 0
    assert "not enough history" in capsys.readouterr().out and not (tmp_path / "forecast.json").exists()


def test_prior_scaling():
    p = Prior(0.1, 0.1, 1, 2, 3, 4).scaled(tau=2.0)
    assert (p.tau, p.omega) == (2, 2)
