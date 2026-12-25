"""The decision rule, the published file and the committed smoke run."""
import copy
import gzip
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from lab import scores
from nowcast import artefact, backtest, config, engine, prior, report, study, synth

ROOT = Path(__file__).resolve().parents[1]
SMOKE = ROOT / "nowcast" / "out" / "smoke"


@pytest.fixture(scope="module")
def smoke():
    return (study.read_folds(SMOKE / "folds.csv.gz"), json.loads((SMOKE / "results.json").read_text(encoding="utf-8")),
            json.loads((SMOKE / "nowcast.json").read_text(encoding="utf-8")))


# ---- the registered decision rule, on comparisons written by hand ----

def against(p, ahead=True, companies=True):
    one = {"year_p": p, "cohort_mean": 0.01 if ahead else -0.01,
           "company_interval": ([0.001 if companies else -0.001, 0.02] if ahead else [-0.02, -0.001]),
           "year_interval": [0.001, 0.02] if ahead else [-0.02, -0.001]}
    return {name: dict(one) for name in config.BASELINES}


def targets(**p):
    """targets(R_H1=0.01, O_Q3=(0.2, False)) -> the structure report.confirm reads."""
    out = {target: {} for target in config.TARGETS}
    for key, value in p.items():
        target, point = key.split("_")
        out[target][point] = {"against": {config.PRIMARY: against(*(value if isinstance(value, tuple) else (value,)))}}
    return out


def verdicts(**p):
    found = report.confirm(targets(**p))
    return {f"{t}_{point}": c["verdict"] for t, by in found.items() for point, c in by.items()}


def test_the_half_year_point_is_the_gate():
    v = verdicts(R_H1=0.2, R_Q1=0.0001, R_Q3=0.0001, O_H1=0.2, O_Q1=0.0001, O_Q3=0.0001)
    assert v["R_H1"] == "no clear difference" and v["R_Q1"].startswith("no verdict") and v["R_Q3"].startswith("no verdict")


def test_holm_across_the_two_targets_at_the_gate():
    v = verdicts(R_H1=0.01, O_H1=0.03, R_Q1=1, R_Q3=1, O_Q1=1, O_Q3=1)
    assert v["R_H1"] == "better" and v["O_H1"] == "better", "0.01 against 0.025, then 0.03 against 0.05"
    v = verdicts(R_H1=0.03, O_H1=0.04, R_Q1=0.001, R_Q3=0.001, O_Q1=0.001, O_Q3=0.001)
    assert v["R_H1"] == v["O_H1"] == "no clear difference", "0.03 does not clear 0.025, so the larger is not looked at"
    assert v["R_Q1"].startswith("no verdict")


def test_after_the_gate_q1_and_q3_share_the_level_the_target_held():
    # R passes at 0.025: its two later points are tested at 0.0125, then 0.025
    v = verdicts(R_H1=0.01, O_H1=0.9, R_Q1=0.012, R_Q3=0.02, O_Q1=0.001, O_Q3=0.001)
    assert v["R_Q1"] == "better" and v["R_Q3"] == "better" and v["O_Q1"].startswith("no verdict")
    v = verdicts(R_H1=0.01, O_H1=0.9, R_Q1=0.013, R_Q3=0.02, O_Q1=1, O_Q3=1)
    assert v["R_Q1"] == v["R_Q3"] == "no clear difference", "the smaller misses 0.0125, so Holm stops"
    # O passes second, at 0.05: its later points at 0.025, then 0.05
    v = verdicts(R_H1=0.01, O_H1=0.04, R_Q1=1, R_Q3=1, O_Q1=0.02, O_Q3=0.045)
    assert v["O_Q1"] == "better" and v["O_Q3"] == "better"


def test_better_needs_every_baseline_both_intervals_and_enough_years():
    assert verdicts(R_H1=(0.001, True, False), O_H1=0.9)["R_H1"] == "no clear difference", "a company interval that reaches zero"
    behind = report.confirm(targets(R_H1=(0.001, False), O_H1=0.9))["R"]["H1"]
    assert behind["p"] == 1.0 and behind["verdict"] == "worse", "behind the mechanical rule on both intervals"
    few = targets(R_H1=0.001, O_H1=0.001)
    for c in few["R"]["H1"]["against"][config.PRIMARY].values():
        c["year_p"] = None
    assert report.confirm(few)["R"]["H1"]["verdict"] == "too few years to judge"
    partial = targets(R_H1=0.001, O_H1=0.9)
    del partial["R"]["H1"]["against"][config.PRIMARY]["share"]
    assert report.confirm(partial)["R"]["H1"]["verdict"] == "too few years to judge", "a baseline is missing"


def test_sign_flip_test_by_hand():
    assert report.sign_flip_p([1.0, 1.0, 1.0, 1.0]) == pytest.approx(2 / 16)
    assert report.sign_flip_p([1.0, -1.0]) == 1.0 and report.sign_flip_p([3.0]) is None


# ---- the verdict on worlds with a known answer ----

@pytest.fixture(scope="module")
def worlds():
    """Two made-up worlds through the whole backtest and report. The exploratory quantile regression is left out here
    (nineteen linear programmes per fit; the verdict does not read it), as is round 1's pool."""
    monkeypatch = pytest.MonkeyPatch()
    monkeypatch.setattr(config, "QREG_MIN_ROWS", 10 ** 9)
    out = {}
    for name, world in (("middle", synth.World(companies=40, first_report=2011, first_cohort=2007, half_year_from=2099, restate=0, amend=0,
                                               late=0, missing_q3=0)),
                        ("no_carry", synth.World(companies=40, first_report=2011, first_cohort=2007, half_year_from=2099, restate=0, amend=0,
                                                 late=0, missing_q3=0, growth=0.0, level_sd=0.0, year_sd=0.0, news_sd=0.0))):
        panel, annual, _ = synth.make(world, seed=11)
        out[name] = report.build(backtest.run(panel, prior.from_table(prior.compute(annual, with_pool=False))))
    monkeypatch.undo()
    return out


def test_where_the_carry_sits_between_the_rules_the_candidate_is_found_better(worlds):
    found = worlds["middle"]
    assert found["confirmatory"]["R"]["H1"]["verdict"] == "better"
    b = found["carry"]["R"]["H1"]
    assert 0.5 < b["mean_of_years"] < 0.85 and b["year_interval"][0] > 0.3 and b["year_interval"][1] < 1.0
    assert found["carry"]["R"]["Q1"]["mean_of_years"] < b["mean_of_years"] < found["carry"]["R"]["Q3"]["mean_of_years"], \
        "the more of the year is reported, the more of its change carries"
    assert found["ships"]["R"]["H1"]["entry"] == "carry" and found["ships"]["R"]["start"]["entry"] == "start"


def test_where_nothing_carries_the_candidate_is_never_called_better(worlds):
    """No shared part at all, and no growth: a constant growth would itself count as carry, since the model has no
    intercept (nowcast/known.py, "the rest grows 3% whatever happened")."""
    found = worlds["no_carry"]
    for target in config.TARGETS:
        for point, c in found["confirmatory"][target].items():
            assert c["verdict"] != "better", (target, point)
    assert abs(found["carry"]["R"]["H1"]["mean_of_years"]) < 0.1
    assert found["ships"]["R"]["H1"]["entry"] == "rest", "the stopping rule: the mechanical rule ships"


# ---- the committed smoke run ----

def test_smoke_outputs_are_marked_synthetic_and_hashed(smoke):
    _, results, nowcast = smoke
    assert results["synthetic"] is True and nowcast["synthetic"] is True
    assert "SYNTHETIC" in (SMOKE / "tables.md").read_text(encoding="utf-8").splitlines()[0]
    assert results["config_sha256"] == config.config_hash()
    sums = dict(reversed(line.split("  ")) for line in (SMOKE / "SHA256SUMS").read_text(encoding="utf-8").splitlines())
    assert set(sums) == set(study.FILES) and all(study.sha256(SMOKE / name) == sums[name] for name in study.FILES)


def test_one_scored_set_per_target_and_point_and_every_count_recomputes(smoke):
    table, results, _ = smoke
    q = backtest.QCOLS
    for target, by_point in results["targets"].items():
        for point, cell in by_point.items():
            rows = table[table.scored & (table.target == target) & (table.point == point)]
            required = engine.REQUIRED_AT_START if point == "start" else engine.REQUIRED
            for name in required:
                part = rows[rows.entry == name]
                assert len(part) == cell["n"] and part[q].notna().all().all(), (target, point, name)
                inside = scores.covered(part[q].to_numpy(float), part.truth.to_numpy(float)).sum()
                assert cell["entries"][name]["inside80"] == inside and cell["entries"][name]["n"] == cell["n"]
            assert all(count >= config.MIN_COHORT_CELLS for count in cell["by_cohort"].values())
            for name, scored in cell["entries"].items():
                assert scored["n"] <= cell["n"], "an exploratory entry is compared on the scored cells where it exists"


def test_no_forecast_was_ranged_with_an_error_it_could_not_have_known(smoke):
    table, _, _ = smoke
    rows = table[(table.entry == "rest") & table.q10.notna()]
    for (target, point), part in rows.groupby(["target", "point"]):
        done = table[(table.entry == "rest") & (table.target == target) & (table.point == point) & table.truth.notna()]
        filed = np.sort(done.truth_filed_on.to_numpy())
        known = np.searchsorted(filed, part.origin.to_numpy(), side="right")
        assert (part.n_errors.to_numpy() == known).all(), (target, point)


def test_the_floor_is_in_every_published_revenue_range(smoke):
    table, _, _ = smoke
    rows = table[(table.target == "R") & (table.point != "start") & table.floor.notna() & table.q05.notna()]
    aware = rows[rows.entry.str.split("+").str[0].isin(engine.IN_YEAR_AWARE)]
    assert len(aware) > 1000 and (aware.q05 >= aware.floor - 1e-12).all()
    free = rows[rows.entry.isin(["rw", "start"])]
    assert (free.q05 < free.floor).any(), "the two rules that use no report are not floored (and so can contradict it)"


def test_the_fitted_carry_is_in_the_table_for_the_paper(smoke):
    table, results, _ = smoke
    rows = table[(table.entry == "carry") & (table.point == "H1") & (table.target == "R")]
    assert rows.carry_b.notna().all() and rows.carry_n.min() >= config.CARRY_MIN_ROWS
    done = report.realised(table)
    part = done[(done.target == "R") & (done.point == "H1")]
    assert results["carry"]["R"]["H1"]["pooled"] == pytest.approx(float(part.y @ part.r) / float(part.y @ part.y))


# ---- the published file ----

def test_every_published_point_names_the_rule_that_made_it(smoke):
    """Round 1's fault: a label taken from another horizon. Here every point is checked against the fold table."""
    table, results, nowcast = smoke
    assert artefact.check(nowcast, table) > 60
    rules = {(name, point): step["rule"] for name, by in nowcast["rules"].items() for point, step in by.items()}
    seen = set()
    for company in nowcast["companies"].values():
        for name, forecast in company["nowcast"].items():
            for point in forecast.get("points", []):
                if point["status"] == "ok":
                    assert point["rule"] == rules[(name, point["point"])], "the rule of THIS point, not of another"
                    seen.add((name, point["point"], point["rule"]))
    # the smoke run ships different rules at different points of one target: exactly the case that went wrong before
    assert len({rule for name, _, rule in seen if name == "operating_income"}) >= 2
    for target, name in artefact.TARGETS.items():
        for point in config.POINTS:
            assert rules[(name, point)] == results["ships"][target][point]["entry"]


def test_a_wrong_label_or_a_number_from_another_point_is_caught(smoke):
    table, _, nowcast = smoke
    code, company = next((c, v) for c, v in nowcast["companies"].items()
                         if v["nowcast"]["operating_income"]["status"] == "ok" and len(v["nowcast"]["operating_income"]["points"]) >= 2
                         and all(p["status"] == "ok" for p in v["nowcast"]["operating_income"]["points"]))
    wrong = copy.deepcopy(nowcast)
    points = wrong["companies"][code]["nowcast"]["operating_income"]["points"]
    points[-1]["rule"] = "carried"
    with pytest.raises(AssertionError):
        artefact.check(wrong, table)
    wrong = copy.deepcopy(nowcast)
    points = wrong["companies"][code]["nowcast"]["operating_income"]["points"]
    points[-1]["q50"] = points[0]["q50"] * 1.0001
    with pytest.raises(AssertionError):
        artefact.check(wrong, table)


def test_the_record_is_the_record_of_the_range_that_is_published(smoke):
    table, _, nowcast = smoke
    q = backtest.QCOLS
    label = {name: target for target, name in artefact.TARGETS.items()}
    for name, by_point in nowcast["record"]["all"].items():
        for point, cell in by_point.items():
            rows = table[table.scored & (table.target == label[name]) & (table.point == point) & (table.entry == cell["rule"])]
            rows = rows[rows.q10.notna()]
            inside = int(scores.covered(rows[q].to_numpy(float), rows.truth.to_numpy(float)).sum())
            assert (cell["n"], cell["inside"], cell["companies"], cell["years"]) == (len(rows), inside, rows.code.nunique(), rows.cohort.nunique())
            assert sum(part["n"] for part in cell["by_regime"].values()) <= cell["n"]
            assert cell["baseline"]["rule"] == ("rw" if point == "start" else "rest") and cell["baseline"]["n"] > 0
    h1 = nowcast["record"]["all"]["revenue"]["H1"]["by_regime"]
    assert set(h1) == {"quarterly", "half_year"}, "the half-year point pools two kinds of report and says how many of each"


def test_where_there_is_no_nowcast_the_file_says_why(smoke):
    _, _, nowcast = smoke
    reasons = set()
    for company in nowcast["companies"].values():
        for forecast in company["nowcast"].values():
            if forecast["status"] == "none":
                reasons.add(forecast["reason"])
                assert forecast["reason"] in nowcast["reasons"]
            for point in forecast.get("points", []):
                if point["status"] == "ok":
                    assert {"rule", "made", "doc_id", "point", "q50", "has_range", "n_errors"} <= set(point)
                    if point["has_range"]:
                        assert point["q05"] <= point["q10"] <= point["q25"] <= point["q50"] <= point["q75"] <= point["q90"] <= point["q95"]
    assert len(reasons) >= 2


def test_a_year_in_progress_shows_the_reports_filed_so_far(smoke):
    _, _, nowcast = smoke
    live = [c for c in nowcast["companies"].values() if c["nowcast"]["revenue"]["status"] == "ok"]
    assert len(live) >= 20
    after_h1 = [c for c in live if any(p["point"] == "H1" for p in c["nowcast"]["revenue"]["points"])]
    assert after_h1 and all(c["regime"] == "half_year" and c["reports"][0]["period"] == "H1" for c in after_h1)
    for c in after_h1:
        h1 = next(p for p in c["nowcast"]["revenue"]["points"] if p["point"] == "H1")
        assert h1["ytd"] == c["reports"][0]["first"]["ytd"]["revenue"]["value"] and h1["doc_id"] == c["reports"][0]["first"]["doc_id"]
        assert h1["made"] == c["reports"][0]["first"]["filed"], "the point stands on the report as first filed"
        if h1["has_range"]:
            assert h1["q05"] >= h1["ytd"] * (1 - 1e-12), "the full year is never below what is already reported"


def test_an_amended_report_is_published_as_first_filed_and_as_it_stands():
    """Figure, document and day of the version the forecast used stay together; a later version is named beside it."""
    import datetime as dt
    from nowcast.panel import Document, Fact
    first = Document("H1", "0001", "half_year", False, dt.date(2026, 11, 10), dt.date(2027, 3, 31), "H1")
    later = Document("H1A", "0001", "half_year", True, dt.date(2026, 12, 1), dt.date(2027, 3, 31), "H1")
    for document, value in ((first, 440.0), (later, 450.0)):
        document.add(dt.date(2027, 3, 31), "H1", "revenue", "statement", "JGAAP", "consolidated", Fact(value, 6.0, period_end="2026-09-30"))
        document.add(dt.date(2026, 3, 31), "H1", "revenue", "statement", "JGAAP", "consolidated", Fact(400.0, 6.0))
    report = artefact._report(later, first, dt.date(2027, 3, 31), dt.date(2026, 3, 31))
    assert report["kind"] == "half_year" and report["months"] == 6.0 and report["period_end"] == "2026-09-30" and report["amended"]
    assert report["first"]["doc_id"] == "H1" and report["first"]["filed"] == "2026-11-10" and report["first"]["ytd"]["revenue"]["value"] == 440.0
    assert report["latest"]["doc_id"] == "H1A" and report["latest"]["filed"] == "2026-12-01" and report["latest"]["ytd"]["revenue"]["value"] == 450.0
    assert report["filed"] == "2026-11-10" and report["ytd"]["revenue"]["value"] == 450.0
    assert "latest" not in artefact._report(first, first, dt.date(2027, 3, 31), dt.date(2026, 3, 31))


def test_synthetic_nowcasts_are_never_published(tmp_path):
    with pytest.raises(SystemExit, match="synthetic"):
        study.run(ROOT / "data" / "inyear_synthetic", ROOT / "lab" / "out" / "smoke", tmp_path, True, True, True)


def test_a_registered_run_is_refused_without_saying_so_and_never_twice(tmp_path, monkeypatch):
    with pytest.raises(SystemExit):
        study.main([])
    if not (ROOT / "docs" / "NOWCAST.md").exists():
        with pytest.raises(SystemExit, match="before the protocol"):
            study.main(["--registered"])
        return
    held = tmp_path / "real"
    held.mkdir()
    (held / "SHA256SUMS").write_text("x", encoding="utf-8")
    with pytest.raises(SystemExit, match="second run is a deviation"):
        study.main(["--registered", "--out", str(held), "--panel", str(ROOT / "data" / "inyear_synthetic"),
                    "--round1", str(ROOT / "lab" / "out" / "smoke")])


def test_protocol_hash_covers_part_one_only(tmp_path):
    text = "# Title\n\n# Part I. Protocol (frozen)\n\nrules\n\n# Part I-A. Added\n\nmore\n\n# Part R. Later\n\nx\n\n# Part II. Results\n\ny\n"
    path = tmp_path / "NOWCAST.md"
    path.write_text(text, encoding="utf-8")
    first = study.protocol_hashes(path)
    path.write_text(text.replace("\ny\n", "\nother results\n").replace("\nx\n", "\nz\n"), encoding="utf-8")
    assert study.protocol_hashes(path) == first and first["protocol_sha256"] and first["protocol_added_sha256"]
    path.write_text(text.replace("rules", "other rules"), encoding="utf-8")
    assert study.protocol_hashes(path)["protocol_sha256"] != first["protocol_sha256"]


def test_a_panel_that_is_not_frozen_is_never_scored_as_real(tmp_path):
    """A copy of the synthetic panel that claims to be real, with no FROZEN.json beside it."""
    import shutil
    panel = tmp_path / "inyear"
    shutil.copytree(ROOT / "data" / "inyear_synthetic", panel)
    manifest = json.loads((panel / "manifest.json").read_text(encoding="utf-8"))
    manifest["synthetic"] = False
    (panel / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(SystemExit, match="not frozen"):
        study.run(panel, ROOT / "lab" / "out" / "smoke", tmp_path / "out", False, True, True)
    assert not (tmp_path / "out").exists(), "nothing was computed, nothing was written"


def test_the_check_is_on_the_numbers_and_not_on_a_machines_picture_bytes(tmp_path, monkeypatch, capsys):
    """A PNG's bytes depend on the font library that drew it: other bytes are no failure, a picture that
    is not drawn is one, and so is one changed byte in any of the four data files."""
    import shutil

    def drawn_elsewhere(panel, round1, out, *_):
        for name in study.FILES:
            shutil.copy(SMOKE / name, out / name)
            if name.endswith(".png"):
                (out / name).write_bytes(b"another machine's picture")
        study.write_sums(out)
        return {}

    monkeypatch.setattr(study, "run", drawn_elsewhere)
    assert study.main(["--smoke", "--check"]) == 0
    assert "4 files" in capsys.readouterr().out

    for name in ("folds.csv.gz", "results.json", "tables.md", "nowcast.json"):
        def one_file_changed(panel, round1, out, *rest, changed=name):
            drawn_elsewhere(panel, round1, out)
            (out / changed).write_bytes(gzip.compress(b"x") if changed.endswith(".gz") else b"x")
            study.write_sums(out)
            return {}
        monkeypatch.setattr(study, "run", one_file_changed)
        assert study.main(["--smoke", "--check"]) == 1, name
        assert name in capsys.readouterr().err

    def one_picture_missing(panel, round1, out, *_):
        drawn_elsewhere(panel, round1, out)
        (out / "carry.png").write_bytes(b"")
        return {}
    monkeypatch.setattr(study, "run", one_picture_missing)
    assert study.main(["--smoke", "--check"]) == 1
    assert "carry.png" in capsys.readouterr().err


def test_the_registered_run_on_file_is_as_it_was_written():
    """nowcast/out/real is written once (protocol, section 11): every file still has the bytes its SHA256SUMS names."""
    real = ROOT / "nowcast" / "out" / "real"
    if not real.exists():
        pytest.skip("no registered run in this checkout")
    sums = dict(reversed(line.split("  ")) for line in (real / "SHA256SUMS").read_text(encoding="utf-8").splitlines())
    assert set(sums) == set(study.FILES) and all(study.sha256(real / name) == sums[name] for name in study.FILES)
    published = json.loads((ROOT / "data" / "nowcast.json").read_text(encoding="utf-8"))
    assert published["synthetic"] is False and published["panel_sha256"] == json.loads((real / "results.json").read_text(encoding="utf-8"))["panel_sha256"]


def test_the_check_accepts_the_registered_tables_which_lack_the_later_reading_note(tmp_path, monkeypatch, capsys):
    """nowcast/out/real/tables.md was written before the note on how to read a share was added to every later run, and it is
    never rewritten. The command that repeats the run failed on that note alone; any other difference still fails."""
    import shutil
    final, text = tmp_path / "final", (SMOKE / "tables.md").read_text(encoding="utf-8")
    assert text.count(study.READING_NOTE) == 1
    shutil.copytree(SMOKE, final)
    (final / "tables.md").write_text(text.replace(study.READING_NOTE + "\n\n", ""), encoding="utf-8", newline="\n")
    study.write_sums(final)

    def again(changed):
        def run(panel, round1, out, *_):
            for name in study.FILES:
                shutil.copy(SMOKE / name, out / name)
            (out / "tables.md").write_text(changed, encoding="utf-8", newline="\n")
            study.write_sums(out)
            return {}
        return run

    monkeypatch.setattr(study, "run", again(text))
    assert study.main(["--smoke", "--check", "--out", str(final)]) == 0
    monkeypatch.setattr(study, "run", again(text.replace("| R", "| r", 1) if "| R" in text else text + "x"))
    assert study.main(["--smoke", "--check", "--out", str(final)]) == 1
    assert "tables.md" in capsys.readouterr().err
