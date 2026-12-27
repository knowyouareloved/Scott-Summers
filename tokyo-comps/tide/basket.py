"""The companies of one fiscal year whose total is followed, with every day on which something about them became known.

Read from the frozen tables of study 2 (start-of-year forecasts, outcomes, the plain sum and the usual share), from the arena's
(`hier`) and, for the accounting standard and restatements, from the frozen in-year panel. Nothing is fitted here.
"""
from __future__ import annotations

import datetime as dt
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np
import pandas as pd

from arena import config as arena
from lab.facts import consecutive
from nowcast import config as study2
from nowcast.panel import FY, OPERATING_INCOME, REVENUE, Document, Panel
from nowcast.study import read_folds

from . import config

QCOLS = [f"q{round(100 * level):02d}" for level in config.LEVELS]
METRIC = {"R": REVENUE, "O": OPERATING_INCOME}


@dataclass(frozen=True)
class Row:
    """One company in one fiscal year. Figures in yen; quantiles in the forecast's own unit (ln yen, or profit over last year's sales)."""
    code: str
    sector: str
    fy_end: dt.date
    base_day: dt.date                           # last year's annual report was filed
    last: float                                 # last year's figure
    scale: float                                # last year's sales
    start: np.ndarray                           # study 1's quantiles, as they were on base_day
    half_day: dt.date | None = None             # the half-year report was filed, and hier made a forecast of it
    hier: np.ndarray | None = None
    floor: float = -np.inf                      # ln of the sales reported
    plain: float = np.nan                       # the plain sum
    share: float = np.nan                       # by the own usual share
    truth: float = np.nan
    truth_day: dt.date | None = None
    restated: bool = False                      # the annual report states last year's figure anew, by more than RESTATED_BY


@dataclass(frozen=True)
class Basket:
    target: str
    year: int
    rows: tuple[Row, ...]
    left_out: Mapping[str, Mapping[str, float]]     # reason -> companies, and their part of last year's sales
    opens: dt.date

    @property
    def last_total(self) -> float:
        return float(sum(row.last for row in self.rows))

    @property
    def last_sales(self) -> float:
        return float(sum(row.scale for row in self.rows))

    @property
    def truth(self) -> float:
        return float(sum(row.truth for row in self.rows))

    def worth(self) -> float:
        """How many equally large companies it is worth, by last year's sales."""
        size = np.array([row.scale for row in self.rows])
        return float(np.sum(size) ** 2 / np.sum(size ** 2))

    def ends(self) -> dt.date:
        days = [row.truth_day for row in self.rows if row.truth_day is not None]
        return max(days)


def yen(target: str, value: Any, scale: Any) -> Any:
    return np.exp(value) if target == "R" else value * scale


def _stated(document: Document, year_end: dt.date, metric: str) -> tuple[float, str] | None:
    for source in study2.SOURCES:
        found = document.get(year_end, FY, metric, source)
        if found is not None and found[0].regular(FY):
            return found[0].value, found[1]
    return None


def _base(annual: Document, metric: str) -> tuple[float, str] | None:
    before = annual.previous_year_end()
    return None if before is None else _stated(annual, before, metric)


def without_report(panel: Panel, code: str, fy_end: dt.date) -> str:
    """Why there is no annual report for the twelve months to `fy_end`: the company closed another year instead, or it left."""
    ends = {d.fiscal_year_end for d in panel.by_code[code]}
    base = max(end for end in ends if consecutive(end, fy_end))
    return "not_comparable" if any(end > base and end != fy_end for end in ends) else "no_annual_report"


def read(root: Path, name: str, panel: Panel, now: bool = True) -> list[Basket]:
    """Every basket of the panel `name` ("real" or "smoke"), sales first. Years before the replay are kept: they are what is learned from."""
    folds = read_folds(root / "nowcast" / "out" / name / "folds.csv.gz")
    folds = folds[folds.status == "ok"]
    ours = pd.read_csv(root / "arena" / "out" / name / "folds.csv.gz", dtype={"code": str}, keep_default_na=False, na_values=[""], low_memory=False)
    ours = ours[ours.entrant == "hier"]
    out = []
    for target in arena.TARGETS:
        of = folds[folds.target == target]
        first = {(r["code"], r["fy_end"]): r for r in of[(of.point == "start") & (of.entry == "start")].to_dict("records")}
        flat = {(r["code"], r["fy_end"]): r["value"] for r in of[(of.point == "start") & (of.entry == "rw")].to_dict("records")}
        half = {rule: {(r["code"], r["fy_end"]): r for r in of[(of.point == arena.POINT) & (of.entry == rule)].to_dict("records")} for rule in ("rest", "share")}
        model = {(r["code"], r["fy_end"]): np.array([r[c] for c in QCOLS], dtype=float) for r in ours[ours.target == target].to_dict("records")}
        by_year: dict[int, list[tuple[Any, Any]]] = {}
        for key, r in first.items():
            by_year.setdefault(int(r["cohort"]), []).append((key, r))
        for year in sorted(by_year):
            if year > config.OPEN_YEAR:
                continue
            rows: list[Row] = []
            gone: list[tuple[str, float]] = []
            for key, r in sorted(by_year[year], key=lambda pair: pair[0]):
                row, reason = _row(target, r, float(flat[key]), half["rest"].get(key), half["share"].get(key), model.get(key), panel, year)
                if row is not None:
                    rows.append(row)
                else:
                    gone.append((str(reason), float(r["rev0"])))
            if not rows:
                continue
            every = sum(row.scale for row in rows) + sum(scale for _, scale in gone)
            counted = Counter(reason for reason, _ in gone)
            left = {reason: {"companies": float(n), "share_of_sales": sum(s for why, s in gone if why == reason) / every} for reason, n in sorted(counted.items())}
            opens = max([dt.date(year, *config.OPENS), *(row.base_day for row in rows)])
            out.append(Basket(target, year, tuple(rows), left, opens))
    return out


def _row(target: str, r: Mapping[str, Any], flat: float, rest: Mapping[str, Any] | None, share: Mapping[str, Any] | None,
         hier: np.ndarray | None, panel: Panel, year: int) -> tuple[Row | None, str | None]:
    code, fy_end, scale = str(r["code"]), dt.date.fromisoformat(str(r["fy_end"])), float(r["rev0"])
    start = np.array([r[c] for c in QCOLS], dtype=float)
    status = str(r["truth_status"])
    if status.startswith("excluded_"):
        return None, "new_revenue_standard"
    annual = panel.first_report(code, fy_end, FY)
    if annual is None:
        if year < config.OPEN_YEAR:
            return None, without_report(panel, code, fy_end)
    elif status != "ok" or not np.isfinite(float(r["truth"])):
        return None, "not_comparable"
    truth, truth_day, restated = np.nan, None, False
    last = float(yen(target, flat, scale))
    if annual is not None:
        now = _stated(annual, fy_end, METRIC[target])
        base = next((d for d in panel.by_code[code] if d.period == FY and not d.amendment and consecutive(d.fiscal_year_end, fy_end)), None)
        before = None if base is None else _stated(base, base.fiscal_year_end, METRIC[target])
        if now is not None and before is not None and now[1] != before[1]:
            return None, "standard_changed"
        truth, truth_day = float(yen(target, float(r["truth"]), scale)), annual.filed_on
        again = _base(annual, METRIC[target])
        restated = again is not None and abs(again[0] - last) > config.RESTATED_BY * (last if target == "R" else abs(last))
    half_day = None
    if rest is not None and hier is not None and np.all(np.isfinite(hier)):
        half_day = dt.date.fromisoformat(str(rest["origin"]))
        if truth_day is not None and half_day >= truth_day:
            half_day = None
    if half_day is None or rest is None or share is None:
        return Row(code, str(r["sector"]), fy_end, dt.date.fromisoformat(str(r["origin"])), last, scale, start,
                   truth=truth, truth_day=truth_day, restated=restated), None
    return Row(code, str(r["sector"]), fy_end, dt.date.fromisoformat(str(r["origin"])), last, scale, start, half_day, hier,
               float(np.log(float(rest["ytd"]))) if target == "R" else -np.inf, float(yen(target, float(rest["value"]), scale)),
               float(yen(target, float(share["value"]), scale)), truth, truth_day, restated), None


def sectors(baskets: Sequence[Basket]) -> list[str]:
    return sorted({row.sector for basket in baskets for row in basket.rows})
