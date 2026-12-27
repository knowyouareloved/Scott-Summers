"""The candidates of docs/NEXT.md: no look ahead, forecasts that agree with known answers, and a rule that can say no."""
import copy
import datetime as dt
import json

import numpy as np
import pandas as pd
import pytest
from scipy import stats

from arena import cases
from arena.cases import QCOLS, Finished, Known
from guidance.next import both, config, forecast, forest, known, pair_power, report, study
from lab.study import sha256
from nowcast import backtest, prior, synth
from nowcast.panel import FY, Fact, Panel

LEVELS = np.array(config.QUANTILES)
PLACES = [name for name in ("smoke", "real") if (study.OUT / name / "results.json").exists()]


# ---------- no look ahead ----------

CUT = dt.date(2021, 9, 30)
WORLD = synth.World(companies=24, sectors=3, first_report=2015, last_cohort=2023, half_year_from=2022)
LIGHT = forecast.Settings(chains=1, warmup=50, draws=30, use=30, refit_after=40, trees=10, insist=False)


def made(panel, priors):
    everything = cases.build(panel, backtest.run(panel, priors))
    # the old experts of `stack` stand in as they are in the table: the simple rules, twice, since the arena's own models have their own leak test
    old = {t: {name: {(c.code, c.fy_end): c.baselines[as_] for c in everything if c.target == t and as_ in c.baselines}
               for name, as_ in (("rest", "rest"), ("carried", "carried"), ("share", "share"), ("carry", "carry"), ("hier", "share"), ("trees", "carry"))} for t in config.TARGETS}
    run = forecast.walk(panel, everything, old, LIGHT, lambda line: None)
    early, late = {}, {}
    for t, columns in run.quantiles.items():
        for name, found in columns.items():
            for key, q in found.items():
                (early if run.cases[t][key].day <= CUT else late)[(t, name, *key)] = q
    for name, found in run.levels.items():
        for key, levels in found.items():
            if run.cases["O"][key].day <= CUT:
                early[("together", name, *key)] = levels
    return early, late


def test_planted_future_values_move_no_earlier_forecast():
    panel, annual, _ = synth.make(WORLD, seed=5)
    priors = prior.from_table(prior.compute(annual, with_pool=False))
    before, later = made(panel, priors)
    planted = []
    for document in panel.documents():
        document = copy.deepcopy(document)
        if document.filed_on > CUT:
            factor = 1 + (sum(map(ord, document.doc_id)) % 7)
            document.values = {key: Fact(fact.value * (factor if key[1] == FY else 1.0), fact.months) for key, fact in document.values.items()}
        planted.append(document)
    after, moved = made(Panel(planted, panel.sector, True), priors)
    assert before.keys() == after.keys() and len(before) > 200
    assert {key[1] for key in before} == set(config.CANDIDATES)
    assert not [key for key in before if not np.array_equal(before[key], after[key])]
    assert any(not np.array_equal(later[key], moved[key]) for key in later if key in moved), "the planted figures reached nothing: the test tests nothing"


# ---------- `forest` ----------

def test_weighted_quantiles():
    values, weights = np.array([3.0, 1.0, 2.0]), np.array([0.25, 0.5, 0.25])
    assert forest.weighted_quantiles(values, weights, np.array([0.25, 0.625, 0.875])).tolist() == [1.0, 2.0, 3.0]
    x = np.random.default_rng(1).normal(size=20_001)
    np.testing.assert_allclose(forest.weighted_quantiles(x, np.ones(len(x)), LEVELS), np.quantile(x, LEVELS), atol=2e-3)


class _NoSeason:
    of: dict = {}

    def median(self, cohort, day):
        return 0.0


def _two_kinds(seed=3, companies=120, years=6):
    """Profit misses are four times as large after a loss; sales and profit misses go together with 0.7."""
    rng = np.random.default_rng(seed)
    rows, levels, truth = {"R": [], "O": []}, {}, {}
    for i in range(companies):
        for k in range(years):
            code, end = f"{i:04d}", dt.date(2015 + k, 3, 31)
            loss = rng.random() < 0.4
            e = rng.multivariate_normal([0, 0], [[1, 0.7], [0.7, 1]])
            y = rng.normal(size=2) * [0.1, 0.02]
            rows["R"].append(Finished(code, "s", end, 2014 + k, False, float(0.03 * e[0] - 0.5 * y[0]), 0.0, float(y[0])))
            rows["O"].append(Finished(code, "s", end, 2014 + k, False, float(0.01 * (4 if loss else 1) * e[1] - 0.5 * y[1]), 0.0, float(y[1])))
            levels[(code, end)] = both.Level(-0.05 if loss else 0.05, 0.05, 1e9)
            truth[(code, end)] = loss
    day = dt.date(2021, 1, 1)
    known = {t: Known(day, tuple(r)) for t, r in rows.items()}
    return both.Both(day, known["R"], known["O"], levels, {}), truth


def _case(target, margin, y=0.0):
    return cases.Case(target, "new", "s", dt.date(2022, 3, 31), 2021, dt.date(2021, 11, 1), False, 0.0, y, 1e9 if target == "R" else 1e9 * margin, 1e9, 0.0 if target == "R" else margin, 2e9, "x")


def test_the_forest_finds_the_state_that_was_put_in_and_the_dependence():
    data, _ = _two_kinds()
    grown = forest.fit(data, {"R": _NoSeason(), "O": _NoSeason()}, trees=80)
    wide = {}
    for margin in (-0.05, 0.05):
        sales, profit = _case("R", margin), _case("O", margin)
        q = grown.quantiles(profit, grown.features(profit, sales, profit))
        wide[margin] = q[17] - q[1]
    assert 2.5 < wide[-0.05] / wide[0.05] < 6                                    # put in: 4
    levels = grown.levels(grown.features(profit, sales, profit), 4000, np.random.default_rng(1))
    half = grown.halves["O"]
    calm = np.array([data.levels[(row.code, row.fy_end)].margin > 0 for row in data.profit.linked()])
    there = stats.spearmanr(half.other[calm], half.ratio[calm]).statistic       # after each company's own usual miss is divided out, some of the 0.7 is gone
    assert there > 0.5 and np.corrcoef(levels, rowvar=False)[0, 1] == pytest.approx(there, abs=0.12)
    for column in levels.T:
        assert stats.kstest(column, "uniform").statistic < 0.01


# ---------- sales and profit together ----------

def test_levels_go_through_the_quantiles_and_back():
    q = {"R": np.linspace(-1, 1, 19), "O": np.sort(np.random.default_rng(2).normal(size=19))}
    u = np.random.default_rng(3).random((5000, 2))
    drawn = forecast.through(q, u)
    for k, t in enumerate(config.TARGETS):
        assert forecast.level_of(q[t], float(q[t][4])) == pytest.approx(0.25)
        assert np.mean(drawn[:, k] <= q[t][9]) == pytest.approx(0.5, abs=0.02)
    z = forecast.Correlation.levels(0.6, 20_000, np.random.default_rng(4))
    assert np.corrcoef(stats.norm.ppf(z), rowvar=False)[0, 1] == pytest.approx(0.6, abs=0.02)


def test_the_joint_score_puts_the_right_dependence_ahead_and_is_the_committed_simulation():
    held = json.loads((pair_power.HERE / "pair.json").read_text(encoding="utf-8"))
    assert (pair_power.HERE / "pair.md").read_text(encoding="utf-8") == pair_power.markdown(held)
    assert all(row["scores"]["sum and difference"]["independent"]["seven_years"] >= 0.95 for row in held)
    fresh = pair_power.table(8)
    assert all(row["scores"]["sum and difference"]["independent"]["seven_years"] >= 0.6 for row in fresh)


# ---------- the rule ----------

def _frames(profit_factor, loss_factor):
    """Invented forecasts: every method N(0, 1) wide, a candidate's miss `factor` times that of the others."""
    rng, new, old = np.random.default_rng(5), [], []
    z = stats.norm.ppf(LEVELS)
    for target in config.TARGETS:
        for year in config.WORKSHOP:
            for i in range(40):
                loss = target == "O" and i < 12
                key = {"target": target, "code": f"{i:04d}", "fy_end": f"{year + 1}-03-31", "cohort": year, "sector": "s", "scored": True, "truth": rng.normal() * (3 if loss else 1),
                       "scale": 1.0 + i, "ytd": -1.0 if loss else 1.0, "y": float(i)}
                for name in config.OLD:
                    old.append({**key, "entrant": name, **dict(zip(QCOLS, z))})
                for name in config.CANDIDATES:
                    sd = (loss_factor if loss else profit_factor) if target == "O" else 1.0
                    new.append({**key, "entrant": name, **dict(zip(QCOLS, z * sd))})
    return pd.DataFrame(new), pd.DataFrame(old)


def _joint(ratio):
    return {"methods": {name: {"sum_and_difference over hier, learned correlation": {"mean_yearly_ratio": ratio}} for name in config.CANDIDATES}}


def test_the_rule_passes_what_it_should_and_drops_the_rest():
    ok = {"ok": True}
    cubes = lambda *f: {t: report.Cube(*_frames(*f), t, report.METHODS) for t in config.TARGETS}      # noqa: E731
    better = cubes(1.0, 3.0)
    found = report.decide(better, _joint(0.99), ok)
    assert found["chosen"] == "forest" and {c["verdict"] for c in found["candidates"].values()} == {"candidate for the lock"}
    assert {c["verdict"] for c in report.decide(better, _joint(1.05), ok)["candidates"].values()} == {"candidate for operating profit only"}
    sick = report.decide(better, _joint(0.99), {"ok": False})["candidates"]
    assert sick["pair"]["verdict"] == sick["stack"]["verdict"] == "dropped: the sampler did not pass" and sick["forest"]["verdict"] == "candidate for the lock"
    same = report.decide(cubes(1.0, 1.0), _joint(1.0), ok)
    assert same["chosen"] is None and all(not c["passed"]["K1"] and not c["passed"]["K2"] for c in same["candidates"].values())
    wide = report.decide(cubes(4.0, 12.0), _joint(1.0), ok)["candidates"]["pair"]              # ranges that hold because they say nothing
    assert wide["K2"]["held80"] > 0.95 and not wide["passed"]["K1"]


# ---------- what is on file ----------

@pytest.fixture(params=PLACES)
def place(request):
    out = study.OUT / request.param
    return request.param, out, json.loads((out / "results.json").read_text(encoding="utf-8"))


def test_the_files_are_what_the_run_wrote_and_say_what_they_are(place):
    name, out, found = place
    for line in (out / "SHA256SUMS").read_text().splitlines():
        digest, file = line.split("  ")
        assert sha256(out / file) == digest, file
    text = (out / "tables.md").read_text(encoding="utf-8")
    assert text == report.markdown(found) and "not evidence" in text and found["synthetic"] == (name == "smoke")
    assert json.loads((out / "specification.json").read_text(encoding="utf-8")) == json.loads(json.dumps(study.specification(True) if name == "smoke" else study.at_the_look()))


def test_no_outcome_after_the_workshop_is_shown(place):
    folds = study.read(place[1] / "folds.csv.gz")
    assert folds[folds.cohort > max(config.WORKSHOP)].truth.isna().all() and not folds[folds.cohort > max(config.WORKSHOP)].scored.any()
    assert {int(y) for cell in place[2]["targets"].values() for y in cell["by_year"]} <= set(config.WORKSHOP)


def test_every_forecast_is_in_order_and_sales_are_not_below_what_was_reported(place):
    folds = study.read(place[1] / "folds.csv.gz")
    q = folds[list(QCOLS)].to_numpy(dtype=float)
    assert np.isfinite(q).all() and (np.diff(q, axis=1) >= 0).all()
    sales = folds.target == "R"
    assert (q[sales, 0] >= np.log(folds.ytd[sales].to_numpy(dtype=float)) - 1e-6).all()


def test_the_known_answers_on_file_are_those_of_this_code_and_the_sampler_passes():
    found = json.loads((known.OUT / "known.json").read_text(encoding="utf-8"))
    assert found["code"] == known.code_hash()
    assert (known.OUT / "known.md").read_text(encoding="utf-8") == known.markdown(found)
    assert found["calibration"]["repeats"] == 300 and not found["calibration"]["rejected_after_holm"]
    new = found["worlds"]["all new parts are true"]
    assert new["old"]["held80_loss"] < 0.7 < new["new"]["held80_loss"] < 0.9 and new["crps_ratio"] < 1
