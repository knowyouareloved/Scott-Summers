"""The study command's outputs, as committed for the synthetic panel (lab/out/smoke).

`python -m lab.study --smoke --check` (CI) proves the files can be reproduced byte for byte; these tests read
them and hold them to what the paper and the pages rely on. Everything here is synthetic: not a finding.
"""
import gzip
import hashlib
import io
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from lab import artefact, config, report, scores, study
from lab.backtest import QCOLS

OUT = Path(__file__).resolve().parents[1] / "lab" / "out" / "smoke"


@pytest.fixture(scope="module")
def results():
    return json.loads((OUT / "results.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def folds():
    with gzip.open(OUT / "folds.csv.gz", "rt", encoding="utf-8") as handle:
        return pd.read_csv(io.StringIO(handle.read()), dtype={"code": str}, keep_default_na=False, na_values=[""])


def test_the_committed_files_are_the_ones_the_checksums_name():
    for line in (OUT / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ")
        assert study.sha256(OUT / name) == digest, name          # a .gz is hashed unpacked: zlib builds differ
    assert {line.split("  ")[1] for line in (OUT / "SHA256SUMS").read_text().splitlines()} == set(study.FILES)


def test_every_output_says_what_it_was_made_from(results):
    assert results["synthetic"] is True and results["config_sha256"] == config.config_hash()
    assert results["protocol_sha256"] and results["protocol_review_sha256"] and len(results["panel_sha256"]) == 64
    assert "SYNTHETIC" in (OUT / "tables.md").read_text(encoding="utf-8").splitlines()[0]
    forecasts = json.loads((OUT / "forecasts.json").read_text(encoding="utf-8"))
    assert forecasts["synthetic"] is True and forecasts["schema"] == artefact.SCHEMA
    assert forecasts["config_sha256"] == results["config_sha256"]


def test_a_headline_number_can_be_recomputed_from_the_folds(results, folds):
    scored = folds[folds.scored & (folds.target == "G") & (folds.h == 1)]
    assert len(scored[scored.method == "rw"]) == results["targets"]["G"]["1"]["n"]
    crps = {}
    for method in ("rw", "pool"):
        rows = scored[scored.method == method].sort_values(["origin", "code"])
        crps[method] = scores.crps(rows[QCOLS].to_numpy(float), rows.truth.to_numpy(float))
        assert crps[method].mean() == pytest.approx(results["targets"]["G"]["1"]["methods"][method]["crps"], rel=1e-6)
    cohort = scored[scored.method == "rw"].sort_values(["origin", "code"]).target_cohort.to_numpy()
    means = [float((crps["rw"] - crps["pool"])[cohort == c].mean()) for c in np.unique(cohort)]
    stored = results["targets"]["G"]["1"]["against"]["pool"]["rw"]
    assert means == pytest.approx(list(stored["cohort_means"].values()), rel=1e-5, abs=1e-9)
    assert all(count >= config.MIN_COHORT_CELLS for count in results["targets"]["G"]["1"]["by_cohort"].values())


def test_the_verdict_follows_the_registered_rule(results):
    for target, test in results["confirmatory"].items():
        against = results["targets"][target]["1"]["against"]["pool"]
        better = test["passes_holm"] and all(against[b]["mean"] > 0 and against[b]["company_interval"][0] > 0 for b in config.BASELINES)
        assert (test["verdict"] == "better") == better
        assert test["p"] == max(1.0 if against[b]["mean"] <= 0 else against[b]["year_p"] for b in config.BASELINES)
        for step in results["ships"][target].values():
            assert step["method"] == ("pool" if test["verdict"] == "better" else "simple")
            assert step["show_range"] == (config.SHOW_RANGE_BETWEEN[0] <= step["cov80"] <= config.SHOW_RANGE_BETWEEN[1])


def test_counts_add_up(results):
    for key, c in results["counts"]["by_target"].items():
        assert c["origins"] == c["forecast_made"] + sum(c["no_forecast"].values()), key
        assert c["forecast_made"] == sum(c["truth"].values())
        assert c["truth"].get("ok", 0) == c["scored"] + c["no_range_yet"] + c["thin_cohort"]


def test_the_forecast_file_is_what_the_pages_read(results):
    forecasts = json.loads((OUT / "forecasts.json").read_text(encoding="utf-8"))
    assert set(forecasts["record"]["all"]) == {"revenue", "operating_margin", "operating_income"}
    seen = set()
    for code, company in forecasts["companies"].items():
        assert set(company["forecasts"]) == set(artefact.TARGETS.values()) and company["base_fy"] and company["doc_id"]
        for target, forecast in company["forecasts"].items():
            seen.add(forecast["status"])
            if forecast["status"] != "ok":
                assert forecast["reason"] in artefact.REASONS, forecast
                continue
            assert forecast["method"] in forecasts["methods"] and forecasts["methods"][forecast["method"]]["kept"] is False
            for step in forecast["horizons"]:
                values = [step[q] for q in artefact.SHOWN]
                assert values == sorted(values) and step["fy_end"] > company["base_fy"]
                record = forecasts["record"]["all"][target][str(step["h"])]
                assert 0 <= record["inside"] <= record["n"] and record["years"] >= 1 and record["companies"] >= 1
            if target == "revenue":         # yen: around the revenue just reported
                reported = company["history"][-1]["revenue"]
                assert 0.5 * reported < forecast["horizons"][0]["q50"] < 2 * reported
    assert seen == {"ok", "none"}
    for method in forecasts["methods"].values():
        assert method["name_en"] and method["name_ja"] and method["note_en"] and method["note_ja"]


def test_rounding_and_protocol_hashes(tmp_path):
    assert study.rounded({"a": [0.1 + 0.2, float("nan"), 3], 2: (1.23456789012345,)}) == {"a": [0.3, None, 3], "2": [1.23456789]}
    paper = tmp_path / "paper.md"
    paper.write_text("intro\n# Part I. Protocol\nfrozen\n# Part I-A. Review\nagreed\n# Part II. Results\nnumbers\n", encoding="utf-8")
    one = study.protocol_hashes(paper)
    paper.write_text("other intro\n# Part I. Protocol\nfrozen\n# Part I-A. Review\nagreed\n# Part II. Results\nNEW numbers\n", encoding="utf-8")
    assert study.protocol_hashes(paper) == one and all(one.values())          # results may change, the protocol's hash may not
    paper.write_text("intro\n# Part I. Protocol\nfrozen!\n# Part I-A. Review\nagreed\n# Part II. Results\n", encoding="utf-8")
    assert study.protocol_hashes(paper)["protocol_sha256"] != one["protocol_sha256"]


def test_publishing_synthetic_forecasts_is_refused(tmp_path):
    with pytest.raises(SystemExit, match="synthetic"):
        study.main(["--smoke", "--publish", "--out", str(tmp_path)])


def test_only_the_two_registered_tests_may_say_better(results):
    said = set()
    for target, by_h in results["targets"].items():
        for h, cell in by_h.items():
            for name, verdict in cell["verdicts"].items():
                if not (name == "pool" and h == "1" and target in ("G", "M")):
                    said.add(verdict)
    assert said <= {"ahead, uncorrected", "behind, uncorrected", "no clear difference", "too few years to judge"}
    assert report.EXPLORATORY == {"better": "ahead, uncorrected", "worse": "behind, uncorrected"}


def test_the_published_file_keeps_every_forecast_and_only_the_shown_companies_years(tmp_path):
    forecasts = json.loads((OUT / "forecasts.json").read_text(encoding="utf-8"))
    codes = sorted(forecasts["companies"])
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "universe.json").write_text(json.dumps({"sectors": {"s": {"companies": {codes[0]: {}, codes[1]: {}}}}}))
    study.publish(forecasts, tmp_path)
    text = (tmp_path / "data" / "forecasts.json").read_text(encoding="utf-8")
    page = json.loads(text)
    assert "\n" not in text.strip() and set(page["companies"]) == set(codes) and page["record"] == study.rounded(forecasts["record"])
    for code in codes:
        assert page["companies"][code]["forecasts"] == study.rounded(forecasts["companies"][code]["forecasts"])
        assert bool(page["companies"][code]["history"]) == (code in codes[:2])


def test_a_packed_file_is_hashed_by_what_is_in_it(tmp_path):
    import zlib
    rows = b"a,b\n1,2\n" * 500
    for level, name in ((1, "one.gz"), (9, "two.gz")):
        packer = zlib.compressobj(level, zlib.DEFLATED, 31)
        (tmp_path / name).write_bytes(packer.compress(rows) + packer.flush())
    assert (tmp_path / "one.gz").read_bytes() != (tmp_path / "two.gz").read_bytes()
    assert study.sha256(tmp_path / "one.gz") == study.sha256(tmp_path / "two.gz") == hashlib.sha256(rows).hexdigest()
