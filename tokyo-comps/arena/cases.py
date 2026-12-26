"""What a forecaster knew on a day, in the arena's own terms, read through study 2's loaders and nothing else.

`Known` holds the finished company-years as known at the end of a day D, cut from `Panel.as_of(D)`: a report,
a restatement or a late filing dated after D does not exist in it. `Case` is one half-year report with the
year still open: what the report and last year's documents say, turned into the pair (w', y) of
arena/hier.py. The outcome sits in a separate field that only the scoring and, once its filing day has
come, the training read; tests/test_arena_leak.py plants later figures and asks for identical forecasts.

    revenue     w = log(rest / ytd)                                    ln FY = ln ytd + ln(1 + e^w)
    profit      w = rest / rest_prev - ytd / ytd_prev                  FY = ytd + rest_prev (w + ytd / ytd_prev)
                (profits over last year's revenue in the same months; O = FY / last year's revenue)

Both maps rise in w, so a quantile of w becomes a quantile of the year by applying the map.
"""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from typing import Mapping, Sequence

import numpy as np
import pandas as pd

from nowcast import backtest
from nowcast.panel import Completed, Panel, cohort

from . import config, hier

QCOLS = tuple(backtest.QCOLS)


@dataclass(frozen=True)
class Finished:
    """One finished company-year as known on some day. `before` and `y` are None where only its own shape is usable."""
    code: str
    sector: str
    fy_end: dt.date
    cohort: int
    half: bool
    w: float
    before: float | None = None
    y: float | None = None


@dataclass(frozen=True)
class Known:
    """The finished company-years of one target known at the end of `day`, in a fixed order."""
    day: dt.date
    rows: tuple[Finished, ...]
    _by_code: dict[str, list[Finished]] = field(default_factory=dict, repr=False, compare=False)

    def linked(self) -> list[Finished]:
        return [row for row in self.rows if row.y is not None]

    def by_code(self) -> dict[str, list[Finished]]:
        """Every known year of each company, in the panel's order."""
        if not self._by_code:
            for row in self.rows:
                self._by_code.setdefault(row.code, []).append(row)
        return self._by_code

    def data(self, target: str) -> hier.Data:
        unit = config.UNIT[target]
        linked, loose = self.linked(), [row for row in self.rows if row.y is None]
        companies = tuple(sorted({row.code for row in self.rows}))
        sector = {row.code: row.sector for row in self.rows}
        sectors, years = tuple(sorted(set(sector.values()))), tuple(sorted({row.cohort for row in linked}))
        at = {code: k for k, code in enumerate(companies)}
        number = lambda values: np.array(values, dtype=float)                                       # noqa: E731
        return hier.Data(companies, sectors, years, np.array([sectors.index(sector[code]) for code in companies], dtype=int),
                         np.array([at[row.code] for row in linked], dtype=int), np.array([years.index(row.cohort) for row in linked], dtype=int),
                         number([row.half for row in linked]), number([row.w for row in linked]) / unit, number([row.before for row in linked]) / unit,
                         number([row.y for row in linked]) / unit, np.array([at[row.code] for row in loose], dtype=int),
                         number([row.w for row in loose]) / unit)


@dataclass
class Case:
    """A half-year report on the day it was filed. Nothing after `day` is in any field but the last three."""
    target: str
    code: str
    sector: str
    fy_end: dt.date
    cohort: int
    day: dt.date
    half: bool                                  # reported in a half-year report (else a second-quarter report)
    before: float                               # w', last year's w on this report's basis
    y: float
    ytd: float                                  # yen, of the target's own figure
    rest_prev: float                            # last year's revenue in the remaining months, yen
    first_margin: float                         # profit so far over last year's revenue in the same months (0 for revenue)
    scale: float                                # last year's revenue, yen
    doc_id: str
    baselines: dict[str, np.ndarray] = field(default_factory=dict)      # study 2's entries with their 19 quantiles, as frozen
    centres: dict[str, float] = field(default_factory=dict)             # the points of study 2's entries
    scored: bool = False                        # in study 2's scored set and in the workshop's years
    truth: float | None = None
    truth_filed_on: dt.date | None = None

    def year(self, w: np.ndarray) -> np.ndarray:
        """w -> the target: ln of the year's revenue, or the year's operating profit over last year's revenue."""
        if self.target == "R":
            return math.log(self.ytd) + np.logaddexp(0.0, w)
        return (self.ytd + self.rest_prev * (w + self.first_margin)) / self.scale

    def shape(self, year: np.ndarray) -> np.ndarray:
        """The inverse of `year`; revenue below what is already reported has no shape (minus infinity)."""
        if self.target == "R":
            with np.errstate(divide="ignore", invalid="ignore"):
                left = np.expm1(np.asarray(year, dtype=float) - math.log(self.ytd))
                return np.where(left > 0, np.log(np.where(left > 0, left, 1.0)), -np.inf)
        return (np.asarray(year, dtype=float) * self.scale - self.ytd) / self.rest_prev - self.first_margin


def _finished(done: Completed, sector: str, target: str) -> Finished | None:
    e = done.evidence
    usable = not backtest.excluded(e.prev_end, e.standard)          # a year whose basis changed keeps its own shape, not its change
    ytd_prev = e.fy_prev - e.rest_prev
    if target == "R":
        rest = done.fy - e.ytd
        if not rest > 0:
            return None
        w, before, y = math.log(rest / e.ytd), math.log(e.rest_prev / ytd_prev), e.y
    else:
        if done.r_op is None or e.op_ytd is None or e.op_ytd_prev is None or e.op_rest_prev is None or e.y_op is None:
            return None
        before, y = e.op_rest_prev / e.rest_prev - e.op_ytd_prev / ytd_prev, e.y_op
        w = before + done.r_op - y
    common = (e.code, sector, e.fy_end, cohort(e.fy_end), e.kind == "half_year", w)
    return Finished(*common, before, y) if usable else Finished(*common)


def known(cut: Panel, day: dt.date, target: str) -> Known:
    """Everything finished in a panel cut at `day`. The year before a company's first finished year is kept for its shape."""
    rows: list[Finished] = []
    for code in cut.codes:
        sector, seen = cut.sector_of(code), set()
        for done in cut.view(code).training(config.POINT):
            row = _finished(done, sector, target)
            if row is None:
                continue
            if row.before is not None and done.evidence.prev_end not in seen:
                rows.append(Finished(code, sector, done.evidence.prev_end, cohort(done.evidence.prev_end), False, row.before))
            seen.add(row.fy_end)
            rows.append(row)
    return Known(day, tuple(rows))


def build(panel: Panel, folds: pd.DataFrame) -> list[Case]:
    """Every half-year point study 2 made a forecast at, in order of day. `folds` is study 2's table for the same panel."""
    table = folds[(folds["point"] == config.POINT) & (folds["status"] == "ok")]
    entries: dict[tuple[str, str, str], list[dict[str, object]]] = {}
    for row in table.to_dict("records"):
        entries.setdefault((row["target"], str(row["code"]), str(row["fy_end"])), []).append(row)
    out: list[Case] = []
    for document in panel.reports(config.POINT):
        day, code, fy_end = document.filed_on, document.code, document.fiscal_year_end
        cut = panel.as_of(day)
        for target in config.TARGETS:
            rows = entries.get((target, code, fy_end.isoformat()))
            if not rows:
                continue
            e = cut.view(code).evidence(fy_end, config.POINT)
            assert not isinstance(e, str), (code, fy_end, e)
            first = rows[0]
            if str(first["origin"]) != day.isoformat() or str(first["doc_id"]) != e.doc_id:
                raise ValueError(f"study 2's table and the panel disagree about {code} {fy_end}")
            ytd_prev = e.fy_prev - e.rest_prev
            if target == "R":
                before, y, ytd, margin = math.log(e.rest_prev / ytd_prev), e.y, e.ytd, 0.0
            else:
                assert e.op_ytd is not None and e.op_ytd_prev is not None and e.op_rest_prev is not None and e.y_op is not None
                before, y = e.op_rest_prev / e.rest_prev - e.op_ytd_prev / ytd_prev, e.y_op
                ytd, margin = e.op_ytd, e.op_ytd / ytd_prev
            case = Case(target, code, cut.sector_of(code), fy_end, cohort(fy_end), day, e.kind == "half_year", before, y, ytd, e.rest_prev, margin,
                        float(first["rev0"]), e.doc_id)                                             # type: ignore[arg-type]
            for row in rows:
                case.centres[str(row["entry"])] = float(row["value"])                               # type: ignore[arg-type]
                quantiles = np.array([row[name] for name in QCOLS], dtype=float)
                if np.all(np.isfinite(quantiles)):
                    case.baselines[str(row["entry"])] = quantiles
            truth = float(first["truth"]) if first["truth"] is not None else math.nan                # type: ignore[arg-type]
            if math.isfinite(truth):
                case.truth, case.truth_filed_on = truth, dt.date.fromisoformat(str(first["truth_filed_on"]))
            case.scored = bool(first["scored"]) and case.cohort in config.WORKSHOP
            out.append(case)
    return sorted(out, key=lambda c: (c.target, c.day, c.code, c.fy_end))


def refits(cases: Sequence[Case], panel: Panel, target: str, after: int = config.REFIT_AFTER) -> tuple[list[Known], dict[tuple[str, dt.date], int]]:
    """The fitting calendar -> (what was known at each fit, (company, year end) -> which fit its forecast uses).

    A model is refitted on the first forecast day by which `after` more finished company-years are known than at the
    last fit; a forecast uses the newest fit made on or before its own day. What happened in between is not used, which
    costs a little and leaks nothing.
    """
    fits: list[Known] = []
    use: dict[tuple[str, dt.date], int] = {}
    day: dt.date | None = None
    for case in cases:
        if case.target != target:
            continue
        if case.day != day:
            day = case.day
            now = known(panel.as_of(day), day, target)
            size = len(now.linked())
            if size >= config.MIN_ROWS and (not fits or size - len(fits[-1].linked()) >= after):
                fits.append(now)
        if fits:
            use[(case.code, case.fy_end)] = len(fits) - 1
    return fits, use


def by_key(cases: Sequence[Case]) -> Mapping[tuple[str, str, dt.date], Case]:
    return {(case.target, case.code, case.fy_end): case for case in cases}
