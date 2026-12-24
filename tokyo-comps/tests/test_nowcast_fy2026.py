"""The FY2026 test of docs/NOWCAST.md, Part R, as it will run in July 2027: rehearsed on made-up outcomes with a made-up
calendar. No outcome of fiscal 2026 is read here."""
import datetime as dt
import importlib.util
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]


class Clock(dt.date):
    now = dt.date(2027, 7, 10)

    @classmethod
    def today(cls):
        return cls.now


@pytest.fixture()
def script(monkeypatch, tmp_path):
    """The script, on a chosen day, with a panel "generated" on a chosen day. Outcomes: the frozen ones for years up to 2025
    and for the 11 already filed; for the rest of fiscal 2026 the middle of `rw`, moved by a made-up amount."""
    spec = importlib.util.spec_from_file_location("fy2026_test", ROOT / "nowcast" / "analysis" / "fy2026_test.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    asked = []

    def outcomes(history, rows):
        asked.append(rows)
        frozen = rows.truth.copy()
        made_up = pd.Series(np.where(rows.code.astype(str).str[-1].isin(list("13579")), 0.01, -0.02), index=rows.index)
        return frozen.where(frozen.notna() | (rows.target_cohort < 2026), made_up)

    monkeypatch.setattr(module, "outcomes", outcomes)
    monkeypatch.setattr(module, "RESULT", tmp_path / "fy2026.json", raising=False)
    monkeypatch.setattr(module.dt, "date", Clock)

    def run(today="2027-07-10", generated="2027-07-05", *extra):
        Clock.now = dt.date.fromisoformat(today)
        (tmp_path / "manifest.json").write_text(json.dumps({"generated_at": f"{generated}T00:00:00Z"}))
        monkeypatch.setattr("sys.argv", ["fy2026_test.py", "--history", str(tmp_path), *extra])
        asked.clear()
        return module.main()

    return module, run, asked


@pytest.mark.parametrize("extra", [(), ("--deviation", "curious")])
def test_before_july_2027_nothing_unlocks_it_and_no_outcome_is_asked_for(script, capsys, extra):
    _, run, asked = script
    assert run("2027-06-30", "2027-07-05", *extra) == 2 and "REFUSED" in capsys.readouterr().out
    assert asked and all((rows.target_cohort < 2026).all() for rows in asked)


def test_a_panel_from_another_month_needs_a_stated_reason(script, capsys):
    _, run, asked = script
    assert run("2027-08-02", "2027-08-01") == 2
    assert all((rows.target_cohort < 2026).all() for rows in asked)
    assert run("2027-08-02", "2027-08-01", "--deviation", "EDINET was closed") == 0
    assert "DEVIATION from Part R, R4: EDINET was closed" in capsys.readouterr().out


def test_it_prints_everything_part_r_names(script, capsys):
    """R11: it prints R6, R7, R9 and R10; R2: the 11 early outcomes and the whole cohort beside the confirmatory set."""
    _, run, _ = script
    assert run() == 0
    out = capsys.readouterr().out
    assert "R6 G(1), confirmatory set: 122 of 122" in out and "R6 M(1), confirmatory set: 115 of 115" in out
    assert "R7 verdict" in out and "R9 verdict" in out
    r2, r10 = out[out.index("R2."):], out[out.index("R10."):]
    for target in ("G(1)", "M(1)"):
        assert f"{target}, already filed at registration: 11 of 11" in r2 and f"{target}, whole cohort: " in r2
    for target in ("G(2)", "M(2)", "P(1)", "P(2)"):
        assert f"{target}, whole cohort: " in r10, target


def test_it_runs_once(script, capsys):
    """R4: there is no second run. The first result stays; a later day of July cannot be chosen after seeing it."""
    module, run, asked = script
    assert run() == 0
    first = module.RESULT.read_bytes()
    capsys.readouterr()
    assert run("2027-07-20", "2027-07-19") == 2 and "REFUSED" in capsys.readouterr().out
    assert module.RESULT.read_bytes() == first and all((rows.target_cohort < 2026).all() for rows in asked)
