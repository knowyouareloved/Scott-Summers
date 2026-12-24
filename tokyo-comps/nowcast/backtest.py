"""The rolling-origin backtest: every forecast made on the day its report was filed, from that day's panel.

Information points, by filing day (docs/NOWCAST.md):

    start   the day the annual report for the year before was filed
    Q1, H1, Q3   the day the ORIGINAL in-year report of that period was filed (an amendment never moves a point)

On each such day D the engine cuts `panel.as_of(D)`, builds the tasks of the companies that
filed and the training rows every company's completed years give on D, and asks every entry
for its forecast. Nothing dated after D is in reach: tests/test_nowcast_leak.py plants later
values, a later restatement of a quarter and a late report, and no forecast made before them
moves. The truth is read afterwards from the whole panel: the first annual report of the year.

Then, in order of time, the range layer (round 1's, `lab.ranges`): a forecast made on D gets its
quantiles from the errors of earlier forecasts by the same entry AT THE SAME INFORMATION POINT
whose truth had been filed by D. Last, `coherent`: for revenue the full year cannot be below the
year-to-date figure already reported, so every in-year entry's quantiles are floored there. The
same function writes what the pages show, so the record printed beside a range is the record
of that range.

The result is one table, a row per day x company x target x point x entry (`folds.csv.gz`).
"""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from typing import Callable, Mapping, Sequence

import numpy as np
import pandas as pd

from lab import ranges
from lab.facts import crosses_asbj29

from . import config, engine, models
from .engine import START, Made, Task, Training
from .panel import FY, OPERATING_INCOME, REVENUE, Completed, Evidence, Panel, cohort
from .prior import Prior

QCOLS = [f"q{int(round(q * 100)):02d}" for q in config.QUANTILES]
IFRS15 = (dt.date(2018, 1, 1), dt.date(2019, 1, 1))     # the first fiscal year under IFRS 15 starts in here
Priors = Mapping[tuple[str, dt.date], Prior]


def next_year_end(year_end: dt.date) -> dt.date:
    """The same day a year on; the last day of the month stays the last day of the month."""
    following = year_end + dt.timedelta(days=1)
    if following.day == 1:
        return dt.date(following.year + 1, following.month, 1) - dt.timedelta(days=1)
    return year_end.replace(year=year_end.year + 1)


def excluded(prev_end: dt.date, standard: str) -> str:
    """Why a year's revenue may not be compared with the year before, by date (known in advance): '' if it may."""
    if crosses_asbj29(prev_end, standard):
        return "asbj29"
    start = prev_end + dt.timedelta(days=1)
    if standard == "IFRS" and IFRS15[0] <= start < IFRS15[1]:
        return "ifrs15"
    return ""


@dataclass
class Cell:
    """One forecast task and target, with what every entry said and, later, the truth."""
    task: Task
    target: str
    regime: str = ""
    status: str = "ok"
    made: dict[str, Made] = field(default_factory=dict)
    truth: float | None = None
    truth_status: str = "ok"
    truth_filed_on: dt.date | None = None
    truth_sensitivity: float | None = None      # the outcome of a year left out by date (asbj29, ifrs15): scored in a sensitivity row only
    fit: dict[str, float | None] = field(default_factory=dict)
    two_truths: bool = False                    # the year's revenue differs between the statements and the table by more than TWO_TRUTHS_BY

    @property
    def floor(self) -> float | None:
        """Revenue: the log of what has been reported, where the company's reports never fell within a year."""
        e = self.task.evidence
        if self.target != "R" or e is None or not config.NONNEGATIVE_FLOOR or not self.task.monotone:
            return None
        return math.log(e.ytd)


def coherent(name: str, quantiles: np.ndarray, floor: float | None) -> np.ndarray:
    """The quantiles as published: ascending, and for an in-year entry never below what has been reported."""
    base = name.split("+")[0]
    if floor is None or base not in engine.IN_YEAR_AWARE:
        return quantiles
    return np.maximum(quantiles, floor)


def calendar(panel: Panel) -> list[tuple[dt.date, str, dt.date, str]]:
    """(day, company, fiscal year forecast, point) of every information point, in order of time."""
    found = []
    for document in panel.reports():
        if document.period == FY:
            found.append((document.filed_on, document.code, next_year_end(document.fiscal_year_end), START))
        else:
            found.append((document.filed_on, document.code, document.fiscal_year_end, document.period))
    order = {point: k for k, point in enumerate(config.POINTS)}
    return sorted(found, key=lambda f: (f[0], f[1], f[2], order[f[3]]))


def _stated(document: object, year_end: dt.date, metric: str, sources: Sequence[str]) -> tuple[float, str, str] | None:
    """A full year's figure in an annual report -> (value, source, standard), twelve months only."""
    for source in sources:
        found = document.get(year_end, FY, metric, source)             # type: ignore[attr-defined]
        if found is not None and found[0].regular(FY):
            return found[0].value, source, found[1]
    return None


def task_of(root: Panel, cut: Panel, day: dt.date, code: str, fy_end: dt.date, point: str, priors: Priors) -> tuple[Task, str]:
    """The task as known on `day` -> (task, reason there is no evidence or '')."""
    view = cut.view(code)
    reason = ""
    evidence = None
    prev_end = None
    if point == START:
        prev_end = max((d.fiscal_year_end for d in view.documents if d.period == FY and next_year_end(d.fiscal_year_end) == fy_end),
                       default=None)
        if view.own(fy_end, FY) is not None:    # last year's report arrived after this year's: nothing is left to forecast
            reason = "after_annual_report"
    else:
        found: object = "after_annual_report" if view.own(fy_end, FY) is not None else view.evidence(fy_end, point)
        if isinstance(found, str):
            reason = found
            report = view.own(fy_end, point)
            prev_end = None if report is None else report.previous_year_end()
        else:
            assert isinstance(found, Evidence)
            evidence, prev_end = found, found.prev_end
    rev0 = scale = rev_prev = op_prev = None
    if prev_end is not None:
        sources = config.SOURCES if evidence is None else (evidence.source,)
        first = root.first_report(code, prev_end, FY)
        if first is not None and first.filed_on <= day:             # the start point lies behind: its figure is known
            stated = _stated(first, prev_end, REVENUE, sources)
            rev0 = None if stated is None or not stated[0] > 0 else stated[0]
            fixed = _stated(first, prev_end, REVENUE, config.SOURCES)
            scale = None if fixed is None or not fixed[0] > 0 else fixed[0]
        annual = view.own(prev_end, FY)
        if annual is not None:
            stated = _stated(annual, prev_end, REVENUE, sources)
            rev_prev = None if stated is None or not stated[0] > 0 else stated[0]
            profit = _stated(annual, prev_end, OPERATING_INCOME, config.SOURCES)
            op_prev = None if profit is None else profit[0]
    shares = tuple(s for year_end, s in view.shares(point) if year_end < fy_end) if point != START else ()
    progress = tuple(s for year_end, s in view.progress(point) if year_end < fy_end) if point != START else ()
    task = Task(day, code, cut.sector_of(code), fy_end, prev_end or fy_end, point, rev0, scale, op_prev, rev_prev,
                None if prev_end is None else priors.get((code, prev_end)), evidence, shares, progress, view.monotone())
    return task, reason


def training_of(cut: Panel, period: str, priors: Priors) -> Training:
    """Every completed company-year at one period, as known in `cut`. Years left out by date are no training rows either."""
    rows: list[Completed] = []
    sector: list[str] = []
    row_priors: list[Prior | None] = []
    shares: dict[str, np.ndarray] = {}
    for code in cut.codes:
        view = cut.view(code)
        for done in view.training(period):
            if excluded(done.evidence.prev_end, done.evidence.standard):
                continue
            rows.append(done)
            sector.append(cut.sector_of(code))
            row_priors.append(priors.get((code, done.evidence.prev_end)))
        own = [models.logit(s) for _, s in view.shares(period)]
        if own:
            shares[code] = np.array(own)
    group = engine.groups(cut.sector, {code: len(values) for code, values in shares.items()})
    return Training(rows, sector, row_priors, shares, group)


def truth_of(root: Panel, cell: Cell) -> None:
    """Fill in what the cell is scored against: the first annual report of the year, the same source as the evidence."""
    task = cell.task
    report = root.first_report(task.code, task.fy_end, FY)
    if report is None:
        cell.truth_status = "no_report"
        return
    cell.truth_filed_on = report.filed_on
    sources = config.SOURCES if task.evidence is None else (task.evidence.source,)
    if cell.target == "R":
        stated = _stated(report, task.fy_end, REVENUE, sources)
        if stated is None or not stated[0] > 0:
            cell.truth_status = "not_comparable"
            return
        both = [found[0].value for source in config.SOURCES
                if (found := report.get(task.fy_end, FY, REVENUE, source)) is not None and found[0].value > 0]
        cell.two_truths = len(both) == 2 and abs(both[0] / both[1] - 1) > config.TWO_TRUTHS_BY
        why = excluded(task.prev_end, stated[2])
        if why:
            cell.truth_status, cell.truth_sensitivity = "excluded_" + why, math.log(stated[0])
        else:
            cell.truth = math.log(stated[0])
    else:
        stated = _stated(report, task.fy_end, OPERATING_INCOME, config.SOURCES)
        if stated is None or task.scale is None:
            cell.truth_status = "not_comparable"
            return
        cell.truth = stated[0] / task.scale
    if cell.truth is None and cell.truth_sensitivity is None:
        cell.truth_filed_on = None


def run(panel: Panel, priors: Priors, until: dt.date | None = None,
        progress: Callable[[str], None] | None = None) -> pd.DataFrame:
    """The whole backtest -> the fold table (see `layer`)."""
    by_day: dict[dt.date, list[tuple[str, dt.date, str]]] = {}
    for day, code, fy_end, point in calendar(panel):
        if until is None or day <= until:
            by_day.setdefault(day, []).append((code, fy_end, point))
    regimes = {(d.code, d.fiscal_year_end): d.kind for d in panel.reports("H1")}
    fits: dict[tuple[str, tuple[int, float, float, int, float]], Training] = {}
    cells: list[Cell] = []
    for count, day in enumerate(sorted(by_day)):
        cut = panel.as_of(day)
        trainings: dict[str, Training] = {}
        for code, fy_end, point in by_day[day]:
            task, reason = task_of(panel, cut, day, code, fy_end, point, priors)
            training = None
            if point != START:
                if point not in trainings:
                    fresh = training_of(cut, point, priors)
                    trainings[point] = fits.setdefault((point, fresh.signature()), fresh)      # the same rows: the same fits
                training = trainings[point]
            for target in config.TARGETS:
                cell = Cell(task, target, regimes.get((code, fy_end), ""))
                cell.status = reason or engine.forecastable(task, target) or "ok"
                if cell.status == "ok":
                    cell.made = engine.forecast(task, target, training)
                    cell.fit = engine.fitted(training, target, task.sector)
                    truth_of(panel, cell)
                cells.append(cell)
        if progress and count % 50 == 0:
            progress(f"{day}  {count + 1}/{len(by_day)} filing days")
    return layer(cells)


def layer(cells: Sequence[Cell]) -> pd.DataFrame:
    """Give every forecast its quantiles from the errors known on its day at its own point, and lay the table out."""
    rows: list[dict[str, object]] = []
    for target in config.TARGETS:
        for point in config.POINTS:
            group = sorted((c for c in cells if c.target == target and c.task.point == point),
                           key=lambda c: (c.task.day, c.task.code, c.task.fy_end))
            made = [c for c in group if c.status == "ok"]
            names = list(engine.ENTRIES[target])
            # An error is known on a day if its truth had been filed by then. Every forecast precedes its truth (a point on or
            # after the day of the year's annual report is no forecast: "after_annual_report"), so it was also made by then.
            assert all(c.truth_filed_on is None or c.task.day < c.truth_filed_on for c in made)
            arrived = sorted((c for c in made if c.truth is not None),
                             key=lambda c: (c.truth_filed_on, c.task.day, c.task.code, c.task.fy_end))
            errors, error_filed = {}, {}
            for name in names:                  # an entry's pool holds the forecasts it actually made
                own = [c for c in arrived if name in c.made]
                errors[name] = np.array([c.truth - c.made[name].point for c in own])            # type: ignore[operator]
                error_filed[name] = np.array([c.truth_filed_on for c in own], dtype="datetime64[D]")
            for cell in group:
                task, e = cell.task, cell.task.evidence
                common: dict[str, object] = {
                    "origin": task.day.isoformat(), "code": task.code, "sector": task.sector, "target": target, "point": point,
                    "fy_end": task.fy_end.isoformat(), "cohort": cohort(task.fy_end), "regime": cell.regime, "status": cell.status,
                    "truth": cell.truth, "truth_status": cell.truth_status if cell.status == "ok" else "",
                    "truth_filed_on": cell.truth_filed_on.isoformat() if cell.truth_filed_on else "",
                    "truth_sensitivity": cell.truth_sensitivity, "rev0": task.rev0 if target == "R" else task.scale,
                    "doc_id": "" if e is None else e.doc_id, "ytd": None if e is None else (e.ytd if target == "R" else e.op_ytd),
                    "rest_prev": None if e is None else (e.rest_prev if target == "R" else e.op_rest_prev),
                    "rest_prev_revenue": None if e is None else e.rest_prev,
                    "y": None if e is None else (e.y if target == "R" else e.y_op),
                    "share_prev": None if e is None else e.share,
                    "restated": bool(e is not None and e.restated), "standard": "" if e is None else e.standard,
                    "source": "" if e is None else e.source,
                    "floor": cell.floor, "two_truths": cell.two_truths, **cell.fit}
                if cell.status != "ok":
                    rows.append({**common, "entry": "", "scored": False})
                    continue
                entries: dict[str, tuple[float, np.ndarray | None, int, bool]] = {}
                for name in names:
                    if name not in cell.made:
                        continue
                    forecast = cell.made[name]
                    known = int(np.searchsorted(error_filed[name], np.datetime64(task.day), side="right"))
                    pool = np.sort(errors[name][:known])
                    layered = ranges.from_errors(forecast.point, pool)
                    entries[name] = (forecast.point, None if layered is None else coherent(name, layered, cell.floor), len(pool),
                                     forecast.fell_back)
                    if forecast.native is not None and name in engine.NATIVE:
                        entries[name + "+native"] = (float(forecast.native[len(forecast.native) // 2]),
                                                     coherent(name, ranges.monotone(forecast.native), cell.floor), 0, forecast.fell_back)
                required = engine.REQUIRED_AT_START if point == START else engine.REQUIRED
                scored = cell.truth is not None and all(name in entries and entries[name][1] is not None for name in required)
                for name, (value, quantiles, n_errors, fell_back) in entries.items():
                    row = {**common, "entry": name, "value": value, "n_errors": n_errors, "scored": scored, "fell_back": fell_back}
                    if quantiles is not None:
                        row.update(zip(QCOLS, map(float, quantiles)))
                    rows.append(row)
    columns = ["origin", "code", "sector", "target", "point", "fy_end", "cohort", "regime", "status", "truth", "truth_status",
               "truth_filed_on", "truth_sensitivity", "entry", "value", "n_errors", *QCOLS, "scored", "fell_back", "floor", "doc_id",
               "ytd", "rest_prev", "rest_prev_revenue", "y", "share_prev", "rev0", "restated", "standard", "source",
               "carry_b", "carry_b_sector", "carry_se", "carry_tau", "carry_n", "carry_winsorised", "two_truths"]
    table = pd.DataFrame(rows, columns=columns)
    for flag in ("scored", "fell_back", "restated", "two_truths"):
        table[flag] = table[flag].astype("boolean").fillna(False).astype(bool)
    # A cohort with only a handful of scored forecasts at a point is not a year (round 1, A8).
    counted = table[table.scored & (table.entry == "rw")].groupby(["target", "point", "cohort"]).size()
    thin = {key for key, count in counted.items() if count < config.MIN_COHORT_CELLS}
    if thin:
        keys = pd.MultiIndex.from_frame(table[["target", "point", "cohort"]])
        table.loc[keys.isin(thin), "scored"] = False
    order = {point: k for k, point in enumerate(config.POINTS)}
    table["_point"] = table["point"].map(order)
    table = table.sort_values(["target", "_point", "origin", "code", "fy_end", "entry"], kind="stable").drop(columns="_point")
    return table.reset_index(drop=True)
