"""New companies for guidance/scale/study.py, out of the warehouse's ready tables (docs/WAREHOUSE.md). Never the sealed group.

    python -m guidance.scale.study --ready WAREHOUSE --group workshop --out DIR

Every fit sees a panel that the reader made again from the reports filed by its day (warehouse/replay.py), and every open year is read from the panel of 30 November of
its own year, so no label comes from a later report. Outcomes, and the forecasts of the locked `hier` and the two simple rules (guidance/strangers.py), come from the panel as it is today.
The industry is the exchange's; banks, insurers and brokers are left out.
"""
from __future__ import annotations

import csv
import datetime as dt
import json
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from arena import config
from arena.cases import QCOLS, Case
from guidance import strangers
from market import split
from market.industries import FINANCE
from nowcast import backtest, engine
from nowcast.panel import Panel, cohort, read
from warehouse import panel as warehouse_panel, tables

from .study import FIT_DAY, TOTAL_DAY, Source


def load(warehouse: Path, group: str, into: Path, day: dt.date | None) -> Panel:
    """The panel of a group, whole or as it stood on a day, without the finance industries; `sector` is the exchange's industry. Written once and kept in `into`."""
    folder = into / ("today" if day is None else day.isoformat())
    if not (folder / "companies.csv").exists():
        warehouse_panel.write(tables.connect(warehouse), group, folder, None if day is None else day.isoformat())      # companies.csv last
    with (folder / "companies.csv").open(encoding="utf-8", newline="") as handle:
        industry = {row["code"]: row["industry"] for row in csv.DictReader(handle)}
    panel = read_with(folder)
    kept = {code for code in panel.codes if industry.get(code, "") not in FINANCE}
    panel.sector = {code: industry.get(code) or "not known" for code in kept}
    panel._visible = {code: panel._visible[code] if code in kept else 0 for code in panel.by_code}
    return panel


def read_with(folder: Path) -> Panel:
    """nowcast.panel.read wants facts.csv beside companies.csv."""
    beside = folder / "inyear" / "companies.csv"
    beside.write_bytes((folder / "companies.csv").read_bytes())
    return read(folder / "inyear")


def source(warehouse: Path, group: str, into: Path) -> tuple[Source, pd.DataFrame, dict[str, int]]:
    """-> (what the runs may see, the locked hier's forecasts, counts)"""
    if group not in split.GROUPS or group == "sealed":
        raise ValueError(f"{group}: only known, reader and workshop are read here")
    today = load(warehouse, group, into, None)
    kept = into / f"old-{json.loads((warehouse / 'current.json').read_text(encoding='utf-8'))['snapshot']}-{group}.csv.gz"
    if not kept.exists():                       # the locked model on every company-year takes longest of all, and a stopped run should not ask again
        kept.parent.mkdir(parents=True, exist_ok=True)
        part = kept.with_suffix(".part")
        strangers.table(today, today.sector)[0].to_csv(part, index=False, compression="gzip")
        part.replace(kept)
    old = pd.read_csv(kept, dtype={"code": str, "fy_end": str}, keep_default_na=False, na_values=[""], float_precision="round_trip")
    by_key = {(r["target"], r["code"], r["fy_end"], r["entrant"]): r for r in old.to_dict("records")}
    cases, count = [], Counter[str]()
    for year in config.WORKSHOP:
        seen = load(warehouse, group, into, dt.date(year, *TOTAL_DAY))
        for document in seen.reports(config.POINT):
            day, code, fy_end = document.filed_on, document.code, document.fiscal_year_end
            if cohort(fy_end) != year:
                continue
            for target, case in opened(seen, day, code, fy_end).items():
                other = opened(today, day, code, fy_end).get(target)
                count["open years"] += 1
                count["read differently today, because of a later report"] += other is None or (other.before, other.y) != (case.before, case.y)
                rules = {name: by_key.get((target, code, fy_end.isoformat(), name)) for name in ("rest", "share", "hier")}
                rest = rules["rest"]
                if rest is None:                                                                    # no comparable outcome, or no range yet: used by nobody
                    count["without an outcome or a rule's forecast"] += 1
                    continue
                case.baselines = {name: np.array([r[q] for q in QCOLS], dtype=float) for name, r in rules.items() if r is not None}
                case.truth, case.scored = float(rest["truth"]), True
                case.truth_filed_on = filed(today, code, fy_end)
                cases.append(case)
    locked = pd.DataFrame([{"target": c.target, "code": c.code, "fy_end": c.fy_end.isoformat(), **dict(zip(QCOLS, c.baselines["hier"]))} for c in cases if "hier" in c.baselines])
    held: dict[dt.date, Panel] = {}

    def at(day: dt.date) -> Panel:
        if (day.month, day.day) not in (FIT_DAY, TOTAL_DAY):
            raise ValueError(f"no panel is kept for {day}")
        if day not in held:
            held.clear()
            held[day] = load(warehouse, group, into, day)
        return held[day].as_of(day)

    name = json.loads((warehouse / "current.json").read_text(encoding="utf-8"))["snapshot"]
    return Source(at, sorted(cases, key=lambda c: (c.target, c.day, c.code, c.fy_end)), f"{name} {group}", {}), locked, dict(count)


def opened(panel: Panel, day: dt.date, code: str, fy_end: dt.date) -> dict[str, Case]:
    """Both figures of a half-year report on the day it was filed, where they can be forecast."""
    task, reason = backtest.task_of(panel, panel.as_of(day), day, code, fy_end, config.POINT, {})
    out = {}
    for target in config.TARGETS:
        if not reason and not engine.forecastable(task, target):
            case = strangers.case_of(task, target)
            if case is not None:
                out[target] = case
    return out


def filed(panel: Panel, code: str, fy_end: dt.date) -> dt.date | None:
    first = panel.first_report(code, fy_end, "FY")
    return None if first is None else first.filed_on
