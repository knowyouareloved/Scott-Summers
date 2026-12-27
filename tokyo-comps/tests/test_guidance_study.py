"""What the guidance workshop publishes: labelled, complete, and resting on the locked model as it was."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from arena import cases, config, hier
from guidance import newcomer, report, study
from lab.study import sha256
from nowcast import panel as inyear
from nowcast.study import read_folds

PLACES = [name for name in ("smoke", "real") if (study.OUT / name / "results.json").exists()]


@pytest.fixture(params=PLACES)
def place(request):
    out = study.OUT / request.param
    return request.param, out, json.loads((out / "results.json").read_text(encoding="utf-8"))


def test_the_files_are_the_ones_the_run_wrote_and_say_what_they_are(place):
    name, out, results = place
    for line in (out / "SHA256SUMS").read_text().splitlines():
        digest, file = line.split("  ")
        assert sha256(out / file) == digest, file
    text = (out / "tables.md").read_text(encoding="utf-8")
    assert "Exploratory, not evidence" in text and results["synthetic"] == (name == "smoke") == ("made-up companies" in text)
    assert text == report.tables(results)


def test_no_year_after_the_workshop_is_in_any_table(place):
    for cell in place[2]["targets"].values():
        years = {int(y) for y in (*cell["years"], *cell["groups"]["groups"]["fiscal year"])}
        assert years <= set(config.WORKSHOP)


def test_a_table_can_show_a_loss():
    cell = {"years": {str(y): {"x": {"independent": 1.0, "factors": 2.0}} for y in range(3)}}
    assert report._ratio(cell, lambda year, way: year["x"][way], "factors") == (2.0, 2.0, 0, 3)


@pytest.fixture(scope="module")
def held():
    return {target: newcomer.read(study.FROZEN / f"shared-{target}.npz") for target in config.TARGETS}


def test_the_frozen_posteriors_are_the_listed_files_and_name_no_company(held):
    index = json.loads((study.FROZEN / "index.json").read_text(encoding="utf-8"))
    codes = set(pd.read_csv(study.ROOT / "data" / "inyear" / "companies.csv", dtype=str).iloc[:, 0])
    for target, some in held.items():
        name = f"shared-{target}.npz"
        assert sha256(study.FROZEN / name) == index["files"][name]["sha256"]
        assert [one.day.isoformat() for one in some] == index["files"][name]["days"] == sorted(index["files"][name]["days"])
        with np.load(study.FROZEN / name) as file:
            shapes = {key.split("/")[-1] for key in file.files if "/" in key}
            assert shapes == {"sectors", "years", "globals", *newcomer.EFFECTS}
            assert not codes & {str(v) for key in file.files if key.endswith("sectors") for v in file[key]}
        for one in some:
            assert max(one.years) <= one.day.year and one.globals.shape == (newcomer.KEPT, len(hier.GLOBALS))


def test_the_file_alone_gives_the_locked_forecasts_back(held):
    """The 136 themselves, asked as if they were strangers with a history: the frozen file must say what the lock says, to a small part of its range."""
    panel = inyear.read(study.ROOT / "data" / "inyear")
    everything = cases.build(panel, read_folds(study.ROOT / "nowcast" / "out" / "real" / "folds.csv.gz"))
    lock = pd.read_csv(study.ROOT / "arena" / "record" / "2026" / "forecasts.csv", dtype={"code": str})
    lock = lock[lock.entrant == "hier"].set_index(["target", "code", "fy_end"])
    for target, some in held.items():
        rows = [c for c in everything if c.target == target and (target, c.code, c.fy_end.isoformat()) in lock.index][::6]
        assert len(rows) > 15
        shift, wide, known = [], [], {}
        for case in rows:
            general = newcomer.as_of(some, case.day)
            if general.day not in known:
                known[general.day] = cases.known(panel.as_of(general.day), general.day, target).by_code()
            q = case.year(hier.mixture_quantiles(*newcomer.forecast(general, known[general.day].get(case.code, []), case, np.random.default_rng(1)), np.array([0.1, 0.5, 0.9])))
            old = lock.loc[(target, case.code, case.fy_end.isoformat())]
            shift.append(abs(q[1] - old.q50) / (old.q90 - old.q10))
            wide.append((q[2] - q[0]) / (old.q90 - old.q10))
        assert np.median(shift) < 0.03 and max(shift) < 0.15, target
        assert 0.95 < np.median(wide) < 1.05 and min(wide) > 0.75 and max(wide) < 1.3, target


def test_every_table_of_the_readme_is_a_table_of_the_outputs():
    """Numbers are copied into the text by hand once; after that this keeps them true."""
    written = set()
    for path in ("real/tables.md", "known/known.md"):
        written |= set((study.OUT / path).read_text(encoding="utf-8").splitlines())
    text = (study.OUT.parent / "README.md").read_text(encoding="utf-8")
    rows = [line for line in text.splitlines() if line.startswith("|") and line.count("|") > 4 and not line.startswith("|---")]
    assert len(rows) > 60
    assert [line for line in rows if line not in written] == []
