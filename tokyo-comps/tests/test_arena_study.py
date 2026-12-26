"""What the workshop publishes: labelled, complete, and saying the same thing in every file. Nothing is computed again here."""
import csv
import io
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from arena import config, entrants, report, study
from arena.cases import QCOLS
from lab import scores
from lab.study import sha256
from nowcast.study import read_folds

ROOT = Path(__file__).resolve().parents[1]
PLACES = {"smoke": (study.OUT / "smoke", study.OUT / "smoke" / "entries", ROOT / "nowcast/out/smoke"),
          "real": (study.OUT / "real", study.OUT / "entries", ROOT / "nowcast/out/real")}


@pytest.fixture(scope="module", params=list(PLACES))
def place(request):
    out, entries, study2 = PLACES[request.param]
    folds = pd.read_csv(out / "folds.csv.gz", dtype={"code": str, "doc_id": str}, keep_default_na=False, na_values=[""])
    return request.param, out, entries, study2, folds, json.loads((out / "results.json").read_text(encoding="utf-8"))


def test_the_files_are_the_ones_the_run_wrote_and_every_one_says_workshop(place):
    _, out, _, _, folds, results = place
    for line in (out / "SHA256SUMS").read_text().splitlines():
        digest, name = line.split("  ")
        assert sha256(out / name) == digest, name
    assert set(folds.label) == {"workshop"}
    assert "exploratory" in results["label"] and "exploratory" in (out / "tables.md").read_text(encoding="utf-8")
    assert results["config_sha256"] == config.config_hash(), "the constants changed after the run"


def test_no_outcome_after_the_workshops_years_is_scored_or_repeated(place):
    folds = place[4]
    later = folds[folds.cohort > max(config.WORKSHOP)]
    assert len(later) and later.truth.isna().all() and not later.scored.any()


def test_one_scored_set_for_everybody_and_it_is_study_2s(place):
    kind, _, _, study2, folds, results = place
    old = read_folds(study2 / "folds.csv.gz")
    old = old[(old.point == "H1") & old.scored]
    for target in config.TARGETS:
        wanted = {(r.code, r.fy_end) for r in old[(old.target == target) & (old.entry == "rw")].itertuples()}
        inside = folds[(folds.target == target) & folds.scored]
        for name in (*entrants.BASELINES, *entrants.NEW):
            assert {(r.code, r.fy_end) for r in inside[inside.entrant == name].itertuples()} == wanted, name
        assert results["targets"][target]["left_out"] == 0
        assert kind == "smoke" or len(wanted) == {"R": 825, "O": 843}[target]


def test_the_baselines_are_study_2s_forecasts_untouched(place):
    study2, folds = place[3], place[4]
    old = read_folds(study2 / "folds.csv.gz")
    both = folds.merge(old[old.point == "H1"], left_on=["target", "code", "fy_end", "entrant"], right_on=["target", "code", "fy_end", "entry"],
                       suffixes=("", "_old"))
    assert set(both.entrant) == set(entrants.BASELINES)
    for name in QCOLS:
        np.testing.assert_allclose(both[name], both[name + "_old"], rtol=0, atol=1e-12)


def test_quantiles_are_in_order_and_revenue_is_not_below_what_is_reported(place):
    folds = place[4]
    q = folds[list(QCOLS)].to_numpy()
    assert np.isfinite(q).all() and (np.diff(q, axis=1) >= 0).all()
    new = folds[(folds.target == "R") & ~folds.entrant.isin(entrants.BASELINES)]
    assert (new.q05 >= np.log(new.ytd) - 1e-5).all()


def test_the_table_and_the_champion_follow_from_the_forecasts(place):
    """CRPS and the rule for the champion, worked out again from the fold table alone."""
    _, _, entries, _, folds, results = place
    for target in config.TARGETS:
        inside = folds[(folds.target == target) & folds.scored]
        loss = {name: pd.Series(scores.crps(rows[list(QCOLS)].to_numpy(), rows.truth.to_numpy()), index=rows.cohort.to_numpy())
                for name, rows in inside.groupby("entrant")}
        ratio = {name: float((v.groupby(level=0).mean() / loss["rest"].groupby(level=0).mean()).mean()) for name, v in loss.items()}
        cell = results["targets"][target]
        for name in (*entrants.BASELINES, *entrants.NEW):
            assert cell["entries"][name]["crps"] == pytest.approx(loss[name].mean(), rel=1e-4)
            assert cell["entries"][name]["mean_yearly_ratio"] == pytest.approx(ratio[name], rel=1e-4)
        assert cell["champion"] in entrants.NEW
        assert ratio[cell["champion"]] <= min(ratio[name] for name in entrants.NEW) + 0.0011
        listed = {row["id"]: row for row in json.loads((entries / "entrants.json").read_text(encoding="utf-8"))}
        assert [name for name, row in listed.items() if target in row["champion_of"]] == [cell["champion"]]


def test_the_forecasts_for_the_open_years_are_in_the_agreed_format(place):
    kind, _, entries, _, folds, _ = place
    text = (entries / "forecasts.csv").read_text(encoding="utf-8")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert tuple(rows[0]) == report.ENTRY_COLUMNS == ("entrant", "version", "code", "fy_end", "target", "point", "known_on", "scale", "ytd", *QCOLS)
    order = [(r["target"], r["fy_end"], r["code"], r["entrant"]) for r in rows]
    assert order == sorted(order) and len(set(order)) == len(order)
    made = {(r.target, r.fy_end, r.code, r.entrant): r for r in folds[folds.cohort > max(config.WORKSHOP)].itertuples()}
    for r in rows:
        assert r["version"] == entrants.VERSION[r["entrant"]] and r["point"] == "H1" and r["known_on"] < r["fy_end"]
        assert float(r["q50"]) == pytest.approx(made[(r["target"], r["fy_end"], r["code"], r["entrant"])].q50, abs=6e-6)
    by_company: dict[tuple[str, str], set[str]] = {}
    for r in rows:
        by_company.setdefault((r["target"], r["code"]), set()).add(r["entrant"])
    assert all(names == {*entrants.BASELINES, *entrants.NEW} for names in by_company.values())
    if kind == "real":
        assert len([1 for target, _ in by_company if target == "R"]) >= 119 and len([1 for target, _ in by_company if target == "O"]) >= 112


def test_every_fit_of_the_real_run_is_one_to_believe():
    results = json.loads((PLACES["real"][0] / "results.json").read_text(encoding="utf-8"))
    for target, cell in results["targets"].items():
        for fit in cell["fits"]:
            if fit["entrant"] == "hier":
                assert fit["rhat_max"] < 1.05 and fit["ess_min"] > 100, (target, fit["day"])
                assert fit["divergences"] <= 0.005 * fit["draws"], (target, fit["day"])


def test_every_entrant_is_described_in_both_languages():
    assert set(entrants.ABOUT) == {*entrants.BASELINES, *entrants.NEW}
    for name, row in entrants.ABOUT.items():
        assert all(row[key] for key in ("kind", "name_en", "name_ja", "what_en", "what_ja")), name


def test_a_tie_goes_to_the_simpler_entrant():
    ratios = {name: {"mean_yearly_ratio": 0.8} for name in entrants.NEW}
    assert report.champion(ratios) == "simple+adapt"
    ratios["hier"] = {"mean_yearly_ratio": 0.7}
    ratios["pool"] = {"mean_yearly_ratio": 0.7005}
    assert report.champion(ratios) == "pool"
    ratios["pool"] = {"mean_yearly_ratio": 0.702}
    assert report.champion(ratios) == "hier"


def test_the_smoke_run_refuses_nothing_and_the_real_one_a_changed_panel(tmp_path, monkeypatch):
    from pipeline import inyear as pipeline_inyear
    monkeypatch.setattr(pipeline_inyear, "frozen_problems", lambda directory: ["facts.csv differs"])
    with pytest.raises(SystemExit, match="differs from what was frozen"):
        study.run(ROOT / "data" / "inyear", ROOT / "nowcast/out/real", tmp_path, study.SMOKE, False, tmp_path)


def test_the_known_answer_tables_are_the_full_ones_and_the_readme_quotes_them():
    found = json.loads((study.OUT / "known" / "known.json").read_text(encoding="utf-8"))
    readme = (ROOT / "arena" / "README.md").read_text(encoding="utf-8")
    assert found["calibration"]["repeats"] == 300 and found["calibration"]["rejected_after_holm"] == []
    assert f"smallest p {min(row['p'] for row in found['calibration']['quantities'].values()):.3f}" in readme
    held = lambda name: " / ".join(f"{100 * found['worlds'][name][k]:.0f}" for k in ("held50", "held80", "held90"))      # noqa: E731
    for name in found["worlds"]:
        if name.startswith("as assumed, model without a scale") or name.endswith("normal errors"):
            continue
        assert held(name) + "%" in readme, name


def test_the_readme_quotes_the_table_of_the_real_run():
    cells = json.loads((PLACES["real"][0] / "results.json").read_text(encoding="utf-8"))["targets"]
    readme = (ROOT / "arena" / "README.md").read_text(encoding="utf-8").replace("**", "")
    for name in ("hier", "equal", "hier+adapt", "pool", "trees", "online", "simple+adapt"):
        line = next(row for row in readme.splitlines() if row.startswith(f"| `{name}` |"))
        r, o = (cells[target]["entries"][name] for target in config.TARGETS)
        got = [cell.strip() for cell in line.split("|")[2:6]]
        assert got == [f"{r['mean_yearly_ratio']:.3f}", got[1], f"{o['mean_yearly_ratio']:.3f}", got[3]], name
        for cell, m in ((got[1], r), (got[3], o)):
            assert cell.startswith(f"{100 * m['cov80']:.0f}% ({100 * m['worst_year_miss']:.0f}"), (name, cell)


def test_the_readme_quotes_the_ablation_and_the_ablation_is_of_the_locked_model():
    found = json.loads((study.OUT / "ablation" / "ablation.json").read_text(encoding="utf-8"))
    real = json.loads((PLACES["real"][0] / "results.json").read_text(encoding="utf-8"))
    readme = (ROOT / "arena" / "README.md").read_text(encoding="utf-8").replace("**", "")
    names = {"own scale per company": "hier-company_scale", "own level per company": "hier-company_level", "year shock and year scale": "hier-year",
             "fat tails": "hier-tails", "factor for half-year reports": "hier-regime", "sectors": "hier-sectors"}
    assert set(names.values()) == set(entrants.ABLATIONS)
    for target in config.TARGETS:
        assert found["targets"][target]["full"] == real["targets"][target]["entries"]["hier"]
    for words, name in names.items():
        cells = [cell.strip() for cell in next(row for row in readme.splitlines() if row.startswith(f"| {words} |")).split("|")[2:6]]
        for target, at in (("R", 0), ("O", 2)):
            c = found["targets"][target]["ablation"][name]["against_full"]
            lo, hi = c["year_interval_skill"]
            assert cells[at] == f"{-100 * c['skill']:+.1f}% ({-100 * hi:+.1f}% to {-100 * lo:+.1f}%)", (words, target)
            assert cells[at + 1] == f"{c['cohorts'] - c['wins']} of {c['cohorts']}", (words, target)


def test_the_readme_quotes_the_second_seed():
    found = json.loads((study.OUT / "seeds" / "seeds.json").read_text(encoding="utf-8"))["targets"]
    real = json.loads((PLACES["real"][0] / "results.json").read_text(encoding="utf-8"))["targets"]
    readme = " ".join((ROOT / "arena" / "README.md").read_text(encoding="utf-8").split())
    for target, words in (("R", "revenue"), ("O", "profit")):
        first, second = found[target]["first"]["crps"], found[target]["second"]["crps"]
        assert first == real[target]["entries"]["hier"]["crps"]
        assert f"from {first:.5f} to {second:.5f} for {words}" in readme
    ends = [found[target][q] for target in config.TARGETS for q in ("q10", "q90")]
    middles = [found[target]["q50"] for target in config.TARGETS]
    assert max(row["typical"] for row in ends) < 0.0245 and max(row["typical"] for row in middles) < 0.01
    assert f"{100 * max(row['largest'] for row in ends):.1f}% and {100 * max(row['largest'] for row in middles):.1f}%" in readme
