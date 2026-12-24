"""The rule a forecast names is the rule that made it.

The simple rule is chosen per target AND per horizon (lab/backtest.py: `chosen`). The forecast file
once gave a target one `method`, that of its last horizon, so the page said "the company's own
average" beside a one-year number made by "no change". Every horizon now names its own rule, and
the target's `method` is that of its first horizon (the one the page and the snapshot lead with).
"""
import gzip
import io
import json
from pathlib import Path

import pandas as pd
import pytest

from lab import artefact, study

ROOT = Path(__file__).resolve().parents[1]
TARGET_OF = {label: target for target, label in artefact.TARGETS.items()}


def chosen_rules(out: Path) -> dict[tuple[str, str, str, int], str]:
    with gzip.open(out / "folds.csv.gz", "rt", encoding="utf-8") as handle:
        folds = pd.read_csv(io.StringIO(handle.read()), dtype={"code": str}, keep_default_na=False, na_values=[""], low_memory=False)
    simple = folds[folds.method == "simple"]
    return {(r.code, r.base_year_end, r.target, int(r.h)): r.chosen for r in simple.itertuples()}


def wrong_labels(forecasts: dict, chosen: dict) -> list[tuple]:
    wrong, steps = [], 0
    for code, company in forecasts["companies"].items():
        for label, forecast in company["forecasts"].items():
            if forecast["status"] != "ok":
                continue
            assert forecast["method"] == forecast["horizons"][0].get("method"), (code, label)
            for step in forecast["horizons"]:
                steps += 1
                made_by = chosen[(code, company["base_fy"], TARGET_OF[label], step["h"])]
                if step.get("method") != made_by:
                    wrong.append((code, label, step["h"], step.get("method"), made_by))
    assert steps > 50
    return wrong


@pytest.mark.parametrize("where, file", [("smoke", "lab/out/smoke/forecasts.json"), ("real", "data/forecasts.json")])
def test_every_forecast_step_names_the_rule_that_made_it(where, file):
    forecasts = json.loads((ROOT / file).read_text(encoding="utf-8"))
    chosen = chosen_rules(ROOT / "lab" / "out" / where)
    wrong = wrong_labels(forecasts, chosen)
    assert wrong == [], f"{len(wrong)} steps name another rule than the one that made them, e.g. {wrong[:3]}"


def test_the_rules_do_differ_between_horizons_in_the_real_file():
    """Otherwise the test above could not have failed: Toyota's margin is 'no change' for one year, its own mean for two."""
    forecasts = json.loads((ROOT / "data" / "forecasts.json").read_text(encoding="utf-8"))
    margin = forecasts["companies"]["7203"]["forecasts"]["operating_margin"]
    assert [step["method"] for step in margin["horizons"]] == ["rw", "own"] and margin["method"] == "rw"
    assert all(step["method"] in forecasts["methods"] for c in forecasts["companies"].values()
               for f in c["forecasts"].values() if f["status"] == "ok" for step in f["horizons"])


def test_republishing_takes_the_rules_from_the_fold_table_and_leaves_the_run_alone(tmp_path):
    """lab/out/real is the registered run and is never rewritten; its forecasts.json keeps the label it was written with."""
    run = json.loads((ROOT / "lab" / "out" / "real" / "forecasts.json").read_text(encoding="utf-8"))
    before = json.dumps(run, sort_keys=True)
    fixed = artefact.relabel(run, study.read_folds(ROOT / "lab" / "out" / "real"))
    assert json.dumps(run, sort_keys=True) == before                      # a copy is corrected, not the run's own
    assert wrong_labels(fixed, chosen_rules(ROOT / "lab" / "out" / "real")) == []
    quantiles = lambda f: [[step[q] for q in artefact.SHOWN] for c in f["companies"].values() for t in c["forecasts"].values()      # noqa: E731
                           if t["status"] == "ok" for step in t["horizons"]]
    assert quantiles(fixed) == quantiles(run)                             # no number moves
