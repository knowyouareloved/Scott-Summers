"""The models for the whole market (docs/SCALE.md) against known answers: the sampler, the learner, and what a forecast may see."""
import csv
import dataclasses
import datetime as dt
import json
import math
from pathlib import Path

import numpy as np
import pytest
from scipy import stats

from arena import cases as arena_cases, config, hier
from guidance.scale import boost, carbon, known, report, study, tree, world
from nowcast import panel as inyear

ROOT = Path(__file__).resolve().parents[1]
SHARED = known.vector(known.CENTRE["sales"])


def small(seed=1, companies=60, **more):
    return world.make(np.random.default_rng(seed), companies, 6, 6, SHARED, **more)


# ---------- tree.c ----------

def dense(data, shared, precision):
    """The same density as one normal with a full covariance matrix, written from the docstring of tree.py."""
    q = dict(zip(tree.SHARED, shared))
    var = {name[8:]: math.exp(2 * v) for name, v in q.items() if name.startswith("log_tau_")}
    rho = 1 / (1 + math.exp(-q["logit_rho"]))
    who = np.repeat(np.arange(len(data.companies)), np.diff(data.first))
    keep = data.teaches[who]
    who, year, y = who[keep], data.year[keep], data.y[keep]
    linked = year >= 0
    industry = data.industry_of[who]
    a, minus_y = np.where(linked, 1 - rho, 1.0), np.where(linked, -y, 0.0)
    same = lambda x: (x[:, None] == x[None, :]).astype(float)                                        # noqa: E731
    both, year_same = np.outer(linked, linked), same(year)
    p = config.PRIORS
    cover = np.outer(a, a) * (p["m_sd"] ** 2 + var["m"] * same(industry) + var["a"] * same(who)) + np.outer(minus_y, minus_y) * (p["c_sd"] ** 2 + var["c"] * same(industry))
    cover += both * year_same * (var["u"] + var["v"] * same(industry))
    prec = precision[keep] * np.where(linked, 1.0, 1 - rho ** 2)
    cover += np.diag(1 / prec)
    seen = data.w[keep] - np.where(linked, rho * data.before[keep], 0.0)
    return stats.multivariate_normal(minus_y * p["c_mean"], cover).logpdf(seen) - 0.5 * np.sum(np.log(precision[keep]))


def test_the_density_with_all_effects_integrated_out_is_that_of_one_large_normal():
    data = small(hidden=0.3).panel
    rng = np.random.default_rng(2)
    precision = rng.gamma(3, 1, len(data.w))
    gaps = []
    for _ in range(5):
        shared = SHARED + rng.normal(0, 0.4, len(SHARED))
        gaps.append(tree.marginal(data, shared, precision) - dense(data, shared, precision))
    assert np.ptp(gaps) < 1e-7


def test_the_old_model_sampled_the_new_way_has_the_old_posterior():
    w = world.make(np.random.default_rng(4), 60, 6, 6, np.where(np.array(tree.SHARED) == "d", 0.0, np.where(np.array(tree.SHARED) == "log_tau_v", -8.0, SHARED)))
    d = w.panel
    who = np.repeat(np.arange(60), np.diff(d.first))
    linked = d.year >= 0
    old_data = hier.Data(d.companies, d.industries, d.years[:-1], d.industry_of, who[linked], d.year[linked], d.half[linked], d.w[linked], d.before[linked], d.y[linked], who[~linked], d.w[~linked])
    old = hier.fit(old_data, 1.0, (3,), chains=2, warmup=400, draws=800)
    new = tree.fit(d, 1.0, (3,), tree.OLD, warmup=400, draws=800)
    assert new.mixed
    for name in hier.GLOBALS:
        a, b = old.of(name), new.of(name)
        error = math.hypot(a.std() / math.sqrt(tree.nuts.ess(a.reshape(2, -1))), b.std() / math.sqrt(tree.nuts.ess(b.reshape(2, -1))))
        assert abs(a.mean() - b.mean()) < 4.5 * error, name
        assert b.std() / a.std() == pytest.approx(1, abs=0.25), name


def test_a_hidden_company_teaches_nothing_but_learns_its_own_level():
    w = small(companies=80, hidden=0.4)
    other = dataclasses.replace(w.panel, w=np.where(np.repeat(w.panel.teaches, np.diff(w.panel.first)), w.panel.w, w.panel.w + 0.6), before=np.where(
        np.repeat(w.panel.teaches, np.diff(w.panel.first)) | (w.panel.year < 0), w.panel.before, w.panel.before + 0.6))
    one, two = (tree.fit(p, 1.0, (1,), levels=True) for p in (w.panel, other))
    error = one.shared.std(axis=0) / math.sqrt(min(one.ess, two.ess))
    assert np.all(np.abs(one.shared.mean(axis=0) - two.shared.mean(axis=0)) < 5 * error + 1e-9)
    hidden = ~w.panel.teaches & (np.diff(w.panel.first) >= 5)
    assert np.mean(two.levels[:, 0, hidden] - one.levels[:, 0, hidden]) > 0.2    # 0.6 higher every year, pulled to its industry


def test_the_same_seed_gives_the_same_bits_and_a_number_that_is_none_is_refused():
    data = small().panel
    one, two = (tree.fit(data, 1.0, (5,), warmup=20, draws=20) for _ in range(2))
    assert np.array_equal(one.shared, two.shared) and np.array_equal(one.centre, two.centre)
    broken = data.w.copy()
    broken[3] = np.nan
    with pytest.raises(ValueError, match="not finite"):
        tree.fit(dataclasses.replace(data, w=broken), 1.0, (5,))


def test_companies_of_one_draw_share_their_year_and_their_industry():
    w = small(companies=120)
    fit = tree.fit(w.panel, 1.0, (6,))
    drawn = fit.together(np.random.default_rng(1), 4)
    z = (drawn - np.median(drawn, axis=0)) / (np.quantile(drawn, 0.9, axis=0) - np.quantile(drawn, 0.1, axis=0))
    r = np.corrcoef(stats.rankdata(z, axis=0).T)
    industry = w.panel.industry_of[w.panel.ask_company]
    same = industry[:, None] == industry[None, :]
    off = ~np.eye(len(r), dtype=bool)
    assert r[same & off].mean() > r[~same].mean() + 0.02 > 0.02


def test_the_committed_calibration_rejects_nothing_and_the_page_says_what_the_file_says():
    r = json.loads((known.OUT / "known.json").read_text(encoding="utf-8"))
    assert known.markdown(r) == (known.OUT / "known.md").read_text(encoding="utf-8")
    assert r["calibration"]["repeats"] >= 300 and min(v["holm"] for v in r["calibration"]["quantities"].values()) > 0.05


# ---------- what a forecast may see ----------

@pytest.fixture(scope="module")
def source():
    return study.frozen(ROOT / "data" / "inyear_synthetic", ROOT / "nowcast" / "out" / "smoke")


def asked(source, year=2024):
    day = dt.date(year, *study.FIT_DAY)
    both = source.known(day)
    test = study._open(source, "R", year, day)
    teachers = {r.code for r in both.sales.rows} - {test[0].code}
    return study.forecasts(both, "R", teachers, test, study._reported(source.cases, day, test), study.SMOKE, [1])[0], test


def test_figures_labels_and_closing_days_planted_in_later_filings_move_no_forecast(source, tmp_path):
    before, test = asked(source)
    last = max(c.day for c in test)
    folder = ROOT / "data" / "inyear_synthetic"
    with (folder / "facts.csv").open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        rows, columns = list(reader), reader.fieldnames
    moved = 0
    for k, row in enumerate(rows):
        if dt.date.fromisoformat(row["filed_on"]) > last:
            moved += 1
            row["value"] = str(float(row["value"]) * 3) if row["value"] else ""
            if k % 3 == 0:
                row["flags"] = ";".join(filter(None, [row["flags"], "irregular_period"]))
            if k % 3 == 1:                      # a closing day moved by a month
                row["fiscal_year_end"] = (dt.date.fromisoformat(row["fiscal_year_end"]) + dt.timedelta(days=31)).isoformat()
    assert moved > 50
    for name in ("companies.csv", "manifest.json"):
        if (folder / name).exists():
            (tmp_path / name).write_bytes((folder / name).read_bytes())
    with (tmp_path / "facts.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, columns)
        writer.writeheader()
        writer.writerows(rows)
    planted = inyear.read(tmp_path)
    after, _ = asked(study.Source(planted.as_of, [dataclasses.replace(c, truth=None if c.day > last else c.truth) for c in source.cases if c.day <= last], "planted", {}))
    for name in before:
        assert np.array_equal(before[name], after[name]), name


def test_news_is_what_had_been_reported_by_the_day(source):
    mine = [c for c in source.cases if c.target == "R" and c.cohort == 2024]
    news = boost.News(source.cases, {c.code for c in mine})
    day = sorted(c.day for c in mine)[len(mine) // 2]
    assert news.median("R", 2024, None, day) == pytest.approx(np.median([c.y for c in mine if c.day <= day]))
    assert math.isnan(news.median("R", 2024, None, min(c.day for c in mine) - dt.timedelta(days=1)))


# ---------- the words ----------

def scores(ratio, sizes=(50, 100, 200)):
    rows = []
    rng = np.random.default_rng(1)
    for year in range(2019, 2026):
        luck = rng.normal(1, 0.2)
        for k, size in enumerate((*sizes, 400)):
            for code in range(40):
                rows.append(dict(run="sizes", target="R", year=year, code=code, sector="s", fy_end="x", model="tree", arm="all" if size == 400 else str(size), size=size, choice=0,
                                 crps=luck * ratio ** k * (1 + 0.001 * rng.normal()), held50=0.5, held80=float(code % 10 < (6 if k == 0 else 8)), rhat=1.0, ess=500))
    return study.pd.DataFrame(rows)


@pytest.mark.parametrize("ratio, word", [(0.97, "gain"), (1.0, "no gain worth having"), (0.995, "no gain worth having"), (1.05, "cannot tell")])
def test_the_word_for_more_companies(ratio, word):
    table = scores(ratio)
    got = report._sizes(table, table[table.run == "rule"], "tree", report.complete_years(table, "tree"))
    assert got["more_companies"] == word and got["ranges"] == "more honest"
    assert np.expm1(got["slope"]["mean"]) == pytest.approx(ratio - 1, abs=0.002)


def test_a_year_in_which_a_size_lacks_companies_is_left_out():
    table = scores(0.97)
    hard = table.assign(crps=np.where((table.year == 2020) & (table.code < 20), 5 * table.crps, table.crps))
    missing = hard[~((hard.year == 2020) & (hard.arm == "50") & (hard.code < 20))]                   # half of one size, and the hard half
    assert report.complete_years(hard, "tree") == list(range(2019, 2026))
    assert report.complete_years(missing, "tree") == [2019, *range(2021, 2026)]
    got = report._sizes(missing, missing[:0], "tree", report.complete_years(missing, "tree"))
    assert np.expm1(got["slope"]["mean"]) == pytest.approx(-0.03, abs=0.002) and got["slope"]["units"] == 6


@pytest.mark.parametrize("over, named", [((0.95, 0.90, 0.93), "boost"), ((0.904, 0.95, 0.90), "tree"), ((0.9, 0.901, 0.896), "tree"), ((0.97, 0.904, 0.90), "boost"), ((0.97, 0.91, 0.90), "both"),
                                         ((1.01, 1.0, 1.2), None), ((1.002, 1.1, 0.999), "both"), ((0.95, 1.3, 1.1), "tree")])
def test_the_model_is_chosen_as_the_protocol_says(over, named):
    made = {t: {"sizes": {m: {"years": [2019, 2020], "of_hier": {"mean": x}} for m, x in zip(report.MODELS, over)}} for t in ("R", "O")}
    assert report.choose(made)["O"]["named"] == named
    made["R"]["sizes"]["both"]["years"] = [2020]
    with pytest.raises(ValueError, match="same years"):
        report.choose(made)


def test_the_frozen_files_are_the_model_the_rule_names():
    from guidance.scale import frozen
    made = report.choose(json.loads((study.OUT / "market" / "results.json").read_text(encoding="utf-8")))
    held = frozen.load()
    assert {t: next(iter(years.values())).model for t, years in held.items()} == {t: c["named"] for t, c in made.items() if c["named"]}
    assert all(set(years) == set(config.WORKSHOP) for years in held.values())


def test_the_tables_follow_from_the_committed_scores():
    folders = [study.OUT / name for name in ("smoke", "real", "market") if (study.OUT / name / "about.json").exists()]
    assert folders
    for folder in folders:
        about = json.loads((folder / "about.json").read_text(encoding="utf-8"))
        table = study.pd.read_csv(folder / "scores.csv.gz", dtype={"code": str, "arm": str}, keep_default_na=False, na_values=[""], low_memory=False)
        made = report.results(table, json.loads((folder / "totals.json").read_text(encoding="utf-8")))
        assert report.tables(made, about["label"]) == (folder / "tables.md").read_text(encoding="utf-8")


def test_the_whole_run_on_made_up_companies_gives_the_committed_files():
    assert study.main(["--smoke", "--check"]) == 0


def test_the_one_command_for_new_companies_refuses_the_sealed_group(tmp_path):
    pytest.importorskip("duckdb")
    from guidance.scale import ready
    with pytest.raises(ValueError, match="sealed"):
        ready.source(tmp_path, "sealed", tmp_path)


# ---------- emissions ----------

def figures(rows):
    return [carbon.Figure(c, y, v, dt.date.fromisoformat(d)) for c, y, v, d in rows]


def test_the_three_rules_by_hand_and_nothing_from_a_later_file():
    emissions = figures([("A", 2015, 100, "2020-03-31"), ("A", 2016, 110, "2020-03-31"), ("A", 2018, 500, "2023-10-27"), ("A", 2016, 999, "2023-10-27")])
    sales = figures([("A", y, v, f"{y + 1}-06-28") for y, v in ((2015, 10), (2016, 20), (2017, 30), (2018, 40), (2022, 90))])
    rows = carbon.on(dt.date(2020, 3, 31), emissions, sales, {"A": "x"})
    assert [r["year"] for r in rows] == [2017, 2018]                                                # sales of 2022 are not known on that day
    points = {rule: math.exp(v["point"]) for rule, v in rows[1]["rules"].items()}
    assert points == pytest.approx({"last": 110, "sales": 110 * 40 / 20, "trend": 110 * 1.1 ** 2})
    said = carbon.study(emissions, sales, {"A": "x"})
    assert said["days"][0]["n"] == 1 and said["days"][0]["rules"]["last"]["miss"] == pytest.approx(math.log(500 / 110))


def test_old_and_new_method_are_never_compared():
    emissions = figures([("A", y, 100, "2026-01-01") for y in (2021, 2022, 2023)])
    sales = figures([("A", y, 10, "2025-06-28") for y in range(2021, 2025)])
    assert [r["year"] for r in carbon.on(dt.date(2026, 1, 1), emissions, sales, {})] == []           # 2023 alone has no change of its own method to take a trend from
    assert carbon.trends(carbon.as_of(emissions, dt.date(2026, 1, 1)), {}, 2023) == {}


def test_where_emissions_follow_sales_the_rule_with_sales_wins_and_where_not_it_does_not():
    follows, apart = (carbon.study(*carbon.invented(np.random.default_rng(3), 300, follow)) for follow in (0.8, 0.0))
    assert follows["verdict"]["sales"] == "better than the last figure"
    assert apart["verdict"]["sales"] == "no difference claimed"
