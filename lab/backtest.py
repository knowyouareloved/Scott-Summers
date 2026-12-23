"""The rolling-origin backtest: every forecast made on the day its company filed, from that day's panel.

One origin per company and fiscal year: the day D its annual report for year t was filed. On D
the engine builds `facts.as_of(D)` and hands every method a `Snapshot` of it; forecasts for
t + 1 and t + 2 are made, and nothing dated after D is in reach (tests/test_lab_leak.py plants
later values and checks that nothing moves). The truth each forecast is scored against is read
afterwards from the whole panel: the first annual report for the target year.

Then, in order of time, the range layer (ranges.py): a forecast made on D gets its quantiles
from the errors of earlier forecasts by the same method whose truth had been filed by D.

The result is one table, a row per origin x company x target x horizon x entry, with the 19
quantiles, the truth and the dates: everything the paper's numbers are computed from, so that
someone else can recompute them (`lab/out/folds.csv`).

Entries: each point method under the shared layer (`rw`, `last`, `own`, `sector`, `pool`, `qreg`,
`fade`); `pool+sector` and `pool+adapt` (the layer fed by errors of the same sector, or of the
last cohorts only); `pool+native`, `qreg+native`, `fade+native` (a method's own range, no
layer); `simple` (the nested choice among the four baselines, see `select`).
"""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from typing import Callable, Mapping, Sequence

import numpy as np
import pandas as pd

from . import config, methods, ranges, scores
from .facts import STATEMENT, SUMMARY, Facts, cohort_of, other_truths, truth

TARGETS = ("G", "M", "P")
QCOLS = [f"q{int(round(q * 100)):02d}" for q in config.QUANTILES]
Native = Callable[[methods.Snapshot, Sequence[str]], Mapping[tuple[str, int], np.ndarray]]


@dataclass
class Cell:
    """One forecast task: a company, the report it starts from, a target and a horizon."""
    origin: dt.date
    code: str
    sector: str
    target: str
    horizon: int
    base_year_end: dt.date
    status: str = "ok"                          # or why no forecast was made
    truth: float | None = None
    truth_status: str = "ok"                    # or no_report / not_comparable
    truth_filed_on: dt.date | None = None
    target_cohort: int = 0
    revenue_at_origin: float | None = None      # statements: what the profit ratio P divides by (A13)
    table_revenue: float | None = None          # five-year table: what the growth forecast multiplies
    other: dict[str, float] = field(default_factory=dict)       # the truth read other ways (robustness rows)
    suspect_history: bool = False               # a growth observation it was made from touches a possible part-year (B2)
    points: dict[str, float] = field(default_factory=dict)
    native: dict[str, np.ndarray] = field(default_factory=dict)

    @property
    def base_cohort(self) -> int:
        return cohort_of(self.base_year_end)


def origins(facts: Facts) -> list[tuple[dt.date, str, dt.date]]:
    """(day filed, company, fiscal year end) of every first annual report, in order of time."""
    found = []
    for code in facts.codes:
        for year_end in facts.reported_years(code):
            report = facts.first_report(code, year_end)
            assert report is not None
            found.append((report.filed_on, code, year_end))
    return sorted(found)


def forecast_day(panel: Facts, day: dt.date, filing: Sequence[tuple[str, dt.date]], point_methods: Mapping[str, methods.Method],
                 native_methods: Mapping[str, Native]) -> list[Cell]:
    """Every forecast made on `day` for the companies that filed then. `panel` must be `facts.as_of(day)`."""
    cells: dict[tuple[str, str, int], Cell] = {}
    base = {code: cohort_of(year_end) for code, year_end in filing}
    year_ends = dict(filing)
    for code, year_end in filing:
        known, table = panel.revenue_known(code, year_end, STATEMENT), panel.revenue_known(code, year_end, SUMMARY)
        marked = any(o.suspect for o in panel.growth_history(code))
        for target in TARGETS:
            for h in config.HORIZONS:
                cells[(code, target, h)] = Cell(day, code, panel.sector_of(code), target, h, year_end,
                                                target_cohort=cohort_of(year_end) + h,
                                                revenue_at_origin=None if known is None else known[0],
                                                table_revenue=None if table is None else table[0],
                                                suspect_history=marked and target != "M")
    for target in ("G", "M"):
        snapshot = methods.Snapshot.of(panel, target, base)
        ready = []
        for code in sorted(year_ends):
            reason = snapshot.forecastable(code)
            if reason is None:
                ready.append(code)
            else:
                for h in config.HORIZONS:
                    cells[(code, target, h)].status = reason
        if not ready:
            continue
        fallback = methods.rw(snapshot, ready)
        for name, method in point_methods.items():
            made = method(snapshot, ready)
            for key in fallback:
                value = made.get(key)
                # A method that has no number here is scored as "no change" under its own name (section 3).
                cells[(key[0], target, key[1])].points[name] = fallback[key] if value is None or not math.isfinite(value) else value
        for name, native in native_methods.items():
            for (code, h), quantiles in native(snapshot, ready).items():
                cells[(code, target, h)].native[name] = ranges.monotone(np.asarray(quantiles, dtype=float))
    # P, operating profit over the revenue just reported: margin times growth, per method.
    for code in year_ends:
        for h in config.HORIZONS:
            growth, margin, profit = (cells[(code, target, h)] for target in TARGETS)
            if growth.status != "ok" or margin.status != "ok":
                profit.status = margin.status if margin.status != "ok" else growth.status
                continue
            if profit.revenue_at_origin is None:
                profit.status = "no_base_year"
                continue
            for name in growth.points:
                profit.points[name] = margin.points[name] * math.exp(growth.points[name])
    return list(cells.values())


def run(facts: Facts, point_methods: Mapping[str, methods.Method], native_methods: Mapping[str, Native] | None = None,
        until: dt.date | None = None, progress: Callable[[str], None] | None = None) -> pd.DataFrame:
    """The whole backtest -> the folds table (see `layer`)."""
    native_methods = native_methods or {}
    by_day: dict[dt.date, list[tuple[str, dt.date]]] = {}
    for day, code, year_end in origins(facts):
        if until is None or day <= until:
            by_day.setdefault(day, []).append((code, year_end))
    cells: list[Cell] = []
    for count, day in enumerate(sorted(by_day)):
        made = forecast_day(facts.as_of(day), day, by_day[day], point_methods, native_methods)
        for cell in made:
            found = truth(facts, cell.code, cell.base_year_end, cell.target, cell.horizon, cell.revenue_at_origin)
            if isinstance(found, str):
                cell.truth_status = found
            else:
                cell.truth, cell.truth_filed_on = found[0], found[1].filed_on
            if cell.status == "ok":
                cell.other = other_truths(facts, cell.code, cell.base_year_end, cell.target, cell.horizon, cell.table_revenue)
        cells.extend(made)
        if progress and count % 25 == 0:
            progress(f"{day}  {count + 1}/{len(by_day)} filing days")
    return layer(cells)


def layer(cells: Sequence[Cell]) -> pd.DataFrame:
    """Give every forecast its quantiles from the errors known on its day, and lay the table out."""
    rows: list[dict[str, object]] = []
    for target in TARGETS:
        for h in config.HORIZONS:
            group = sorted((c for c in cells if c.target == target and c.horizon == h), key=lambda c: (c.origin, c.code))
            made = [c for c in group if c.status == "ok"]
            names = sorted({name for c in made for name in c.points})
            # Errors in the order their truth arrived, per method; sector and cohort beside them for the two variants.
            arrived = sorted((c for c in made if c.truth is not None), key=lambda c: (c.truth_filed_on, c.origin, c.code))
            filed = np.array([c.truth_filed_on for c in arrived], dtype="datetime64[D]")
            errors = {name: np.array([c.truth - c.points[name] for c in arrived]) for name in names}        # type: ignore[operator]
            sector_of = np.array([c.sector for c in arrived])
            cohort = np.array([c.target_cohort for c in arrived])
            history: dict[str, list[tuple[dt.date, float]]] = {name: [] for name in config.BASELINES}       # (truth filed, CRPS)
            for cell in group:
                common = {"origin": cell.origin.isoformat(), "code": cell.code, "sector": cell.sector, "target": target,
                          "h": h, "base_year_end": cell.base_year_end.isoformat(), "base_cohort": cell.base_cohort,
                          "target_cohort": cell.target_cohort, "status": cell.status, "truth": cell.truth,
                          "truth_status": cell.truth_status if cell.status == "ok" else "",
                          "truth_filed_on": cell.truth_filed_on.isoformat() if cell.truth_filed_on else "",
                          "truth_origin": cell.other.get("origin"), "truth_latest": cell.other.get("latest"),
                          "truth_asbj29": cell.other.get("asbj29"), "ifrs15": bool(cell.other.get("ifrs15_first_year")),
                          "suspect": bool(cell.other.get("suspect_period")) or cell.suspect_history,
                          "base_revenue": cell.revenue_at_origin if target == "P" else cell.table_revenue if target == "G" else None}
                if cell.status != "ok":
                    rows.append({**common, "method": "", "scored": False})
                    continue
                known = int(np.searchsorted(filed, np.datetime64(cell.origin), side="right"))
                entries: dict[str, tuple[float, np.ndarray | None, int]] = {}
                for name in names:
                    pool = np.sort(errors[name][:known])
                    entries[name] = (cell.points[name], ranges.from_errors(cell.points[name], pool), len(pool))
                if "pool" in cell.points:
                    # The two variants of the layer: errors of the same sector, or of the last cohorts only.
                    # Either falls back to all errors while its own are fewer than a range needs.
                    point, everything = cell.points["pool"], errors["pool"][:known]
                    narrowed = {"pool+sector": sector_of[:known] == cell.sector,
                                "pool+adapt": cohort[:known] > (cohort[:known].max() if known else 0) - config.ERROR_WINDOW_COHORTS}
                    for name, mask in narrowed.items():
                        own_errors = everything[mask] if int(mask.sum()) >= config.MIN_ERRORS else everything
                        entries[name] = (point, ranges.from_errors(point, np.sort(own_errors)), len(own_errors))
                for name, quantiles in cell.native.items():         # native ranges exist for G and M only
                    entries[f"{name}+native"] = (float(quantiles[len(quantiles) // 2]), quantiles, 0)
                # The nested choice among the simple rules: lowest mean CRPS on the forecasts whose truth is in by now.
                seen = {name: [score for when, score in history[name] if when <= cell.origin] for name in config.BASELINES}
                chosen = "rw"
                if all(len(seen[name]) >= config.MIN_ERRORS for name in config.BASELINES):
                    chosen = min(config.BASELINES, key=lambda name: (float(np.mean(seen[name])), config.BASELINES.index(name)))
                entries["simple"] = entries[chosen]
                scored = cell.truth is not None and all(entries[name][1] is not None for name in names)
                for name, (point, layered, n_errors) in entries.items():
                    row = {**common, "method": name, "point": point, "n_errors": n_errors, "scored": scored,
                           "chosen": chosen if name == "simple" else ""}
                    if layered is not None:
                        row.update(zip(QCOLS, map(float, layered)))
                    rows.append(row)
                if cell.truth is not None:
                    for name in config.BASELINES:
                        layered = entries[name][1]
                        if layered is not None:
                            assert cell.truth_filed_on is not None
                            history[name].append((cell.truth_filed_on, float(scores.crps(layered[None, :], np.array([cell.truth]))[0])))
    table = pd.DataFrame(rows, columns=["origin", "code", "sector", "target", "h", "base_year_end", "base_cohort", "target_cohort",
                                        "status", "truth", "truth_status", "truth_filed_on", "method", "point", "n_errors",
                                        *QCOLS, "scored", "chosen", "truth_origin", "truth_latest", "truth_asbj29", "base_revenue", "ifrs15", "suspect"])
    table["scored"] = table["scored"].fillna(False).astype(bool)
    # A cohort with only a handful of scored forecasts (early filers of the first season) is not a year (A8).
    counted = table[table.scored & (table.method == "rw")].groupby(["target", "h", "target_cohort"]).size()
    thin = {key for key, count in counted.items() if count < config.MIN_COHORT_CELLS}
    if thin:
        keys = pd.MultiIndex.from_frame(table[["target", "h", "target_cohort"]])
        table.loc[keys.isin(thin), "scored"] = False
    table["chosen"] = table["chosen"].fillna("")
    for flag in ("ifrs15", "suspect"):
        table[flag] = table[flag].fillna(False).astype(bool)
    return table.sort_values(["target", "h", "origin", "code", "method"], kind="stable").reset_index(drop=True)
