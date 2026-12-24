"""data/nowcast.json: what the pages read (schema "tokyo-comps/nowcast@1").

Per company, for its fiscal year in progress on the panel's day: the reports filed so far and,
at each information point reached, the forecast of the full year by the entry that ships at
that point (report.py decides which, by the protocol's rule), as seven quantiles in yen, with
the mechanical rule's middle and range beside it. EVERY POINT NAMES THE RULE THAT MADE IT
(`rule`), and the numbers printed are that rule's row of the fold table at that point: round
1's fault was a label taken from another horizon, and tests/test_nowcast_artefact.py checks
every published point against the table.

Beside the forecasts stands the record of ranges made the same way at the same point, as
COUNTS (how many of how many landed inside, over how many companies and years, split by the
kind of report), because a range without its record is not shown; the page applies the
display rule from those counts. Where there is no nowcast the file says why, from a short
closed list (REASONS).

Units: revenue quantiles are exp(log-revenue quantile); operating-profit quantiles are the
ratio quantile times last year's revenue as known at the start point.
"""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path
from typing import Any

import pandas as pd

from . import config, engine
from .backtest import QCOLS, next_year_end
from .panel import FY, OPERATING_INCOME, REVENUE, Document, Panel

SCHEMA = "tokyo-comps/nowcast@1"
TARGETS = {"R": "revenue", "O": "operating_income"}
SHOWN = ("q05", "q10", "q25", "q50", "q75", "q90", "q95")
REASONS = {
    "no_base_year": "last year's annual report, or a usable figure in it, was not on file on the day",
    "no_report": "no report about this year has been filed yet",
    "no_comparative": "the report does not give the same period of last year",
    "no_revenue": "the report gives no revenue for the period",
    "no_operating_income": "the company reports no operating income for the period",
    "irregular_period": "the fiscal year or the reported period is not of the usual length (a moved year end)",
    "standard_changed": "the accounting standard changed between last year's annual report and this year's reports",
    "scope_changed": "the company started or stopped reporting consolidated figures",
    "not_positive": "a figure the arithmetic needs is zero or negative",
    "after_annual_report": "the annual report for the year is already filed",
    "no_year_in_progress": "the panel holds no fiscal year in progress for this company",
    "annual_report_due": "the fiscal year ended more than three months before the panel's day and its annual report is not on file",
}
METHODS = {
    "rw": ("No change", "This year like last year. Uses no report about this year."),
    "start": ("Start-of-year forecast, held", "The figure the earlier study's page showed before any report about this year."),
    "rest": ("Reported so far + the rest of last year",
             "What has been reported this year, plus what the same remaining months brought last year. Addition; no model."),
    "carried": ("The change so far, carried to the year", "Last year's total times the change in the months reported so far."),
    "share": ("Reported so far ÷ the usual share", "What has been reported, divided by the share of the year the company usually has reported by now."),
    "carry": ("Part of the change so far carried into the rest",
              "Between the two rules above: the share of the change so far that showed again in the rest of earlier years, by sector."),
}


def _figures(document: Document, year_end: dt.date, period: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for metric in (REVENUE, OPERATING_INCOME):
        for source in config.SOURCES:
            found = document.get(year_end, period, metric, source)
            if found is not None:
                out[metric] = {"value": found[0].value, "element": found[0].element, "context": found[0].context, "source": source}
                out.setdefault("_span", (found[0].months, found[0].period_end))
                break
    return out


def _version(document: Document, fy_end: dt.date, last_end: dt.date) -> dict[str, Any]:
    ytd, before = _figures(document, fy_end, document.period), _figures(document, last_end, document.period)
    span = ytd.pop("_span", (None, ""))
    before.pop("_span", None)
    return {"doc_id": document.doc_id, "filed": document.filed_on.isoformat(), "ytd": ytd, "last_year_same_period": before, "_span": span}


def _report(document: Document, first: Document, fy_end: dt.date, last_end: dt.date) -> dict[str, Any]:
    """One in-year report of the year in progress: what it says so far, and the same months of last year beside it.

    `first` is the report as first filed: the version the forecast at that information point was made from (figure,
    document and day belong together). `latest` is there only where the company has since filed the report again (an
    amendment); the top-level figures are the newest version's, with `filed` the first filing day."""
    original, newest = _version(first, fy_end, last_end), _version(document, fy_end, last_end)
    months, period_end = newest.pop("_span")
    original.pop("_span")
    out = {"period": document.period, "kind": document.kind, "months": months, "period_end": period_end,
           "filed": first.filed_on.isoformat(), "doc_id": document.doc_id, "amended": document.amendment,
           "ytd": newest["ytd"], "last_year_same_period": newest["last_year_same_period"], "first": original}
    if document.doc_id != first.doc_id:
        out["latest"] = newest
    return out


def _yen(target: str, value: float, rev0: float) -> float:
    return math.exp(value) if target == "R" else value * rev0


def _point(rows: pd.DataFrame, target: str, rule: str) -> dict[str, Any] | None:
    """One published point from the fold-table rows of one company-year, target and point."""
    made = rows[rows.entry == rule]
    if made.empty:
        return None
    row = made.iloc[0]
    rev0 = float(row.rev0)          # for profit rows this column holds S, the fixed scale of the company-year
    out: dict[str, Any] = {"point": str(row.point), "made": str(row.origin), "doc_id": str(row.doc_id), "rule": rule,
                           "fell_back": bool(row.fell_back),         # the rule could not be applied; a simpler one stands under its name
                           "n_errors": int(row.n_errors),
                           "ytd": None if pd.isna(row.ytd) else float(row.ytd),
                           "q50": _yen(target, float(row.value), rev0), "has_range": bool(pd.notna(row.q10))}
    if out["has_range"]:
        out.update({name: _yen(target, float(row[name]), rev0) for name in SHOWN})
    beside = "rw" if str(row.point) == engine.START else config.MECHANICAL
    base = rows[rows.entry == beside]
    if not base.empty:
        b = base.iloc[0]
        out["baseline"] = {"rule": beside, "q50": _yen(target, float(b.value), rev0),
                           "q10": _yen(target, float(b.q10), rev0) if pd.notna(b.q10) else None,
                           "q90": _yen(target, float(b.q90), rev0) if pd.notna(b.q90) else None}
    return out


def build(table: pd.DataFrame, panel: Panel, shipped: dict[str, dict[str, Any]], record: dict[str, Any],
          as_of: dt.date, hashes: dict[str, str], run_report: dict[str, Any] | None = None) -> dict[str, Any]:
    """The whole file. `as_of`: the panel's day (its manifest's, or its last filing day)."""
    cut = panel.as_of(as_of)
    companies: dict[str, Any] = {}
    cells = table.groupby(["code", "fy_end"], sort=False)
    held = {key: rows for key, rows in cells}
    for code in cut.codes:
        view = cut.view(code)
        annual = [d for d in view.documents if d.period == FY and not d.amendment]
        company: dict[str, Any] = {"sector": cut.sector_of(code)}
        if not annual:
            company["nowcast"] = {name: {"status": "none", "reason": "no_base_year"} for name in TARGETS.values()}
            companies[code] = company
            continue
        last = max(annual, key=lambda d: (d.fiscal_year_end, d.filed_on))
        fy_end = next_year_end(last.fiscal_year_end)
        latest = view.own(last.fiscal_year_end, FY) or last
        reports = [d for d in view.documents if d.period != FY and d.fiscal_year_end > last.fiscal_year_end]
        if reports:
            fy_end = max(d.fiscal_year_end for d in reports)
        current: dict[str, Document] = {}
        for document in reports:
            if document.fiscal_year_end == fy_end:
                current[document.period] = document         # filing order: the newest version of each period stays
        first = {period: cut.first_report(code, fy_end, period) for period in current}
        company.update({
            "fy_end": fy_end.isoformat(),
            "regime": next((d.kind for d in current.values()), ""),
            "last_year": {"fy_end": last.fiscal_year_end.isoformat(), "doc_id": latest.doc_id, "filed": last.filed_on.isoformat(),
                          **_figures(latest, last.fiscal_year_end, FY)},
            "reports": [_report(document, first[period] or document, fy_end, last.fiscal_year_end)
                        for period, document in sorted(current.items(), key=lambda item: config.POINTS.index(item[0]))],
        })
        company["last_year"].pop("_span", None)
        if run_report is not None:
            years = run_report.get("companies", {}).get(code, {}).get("years", {}).get(fy_end.isoformat(), {})
            company["missing"] = [{"period": period, "reason": why} for period, why in years.items()
                                  if period != FY and why not in ("held", "held_late")]
        stale = (as_of - fy_end).days > 92
        rows = held.get((code, fy_end.isoformat()))
        nowcast: dict[str, Any] = {}
        for target, name in TARGETS.items():
            if stale:
                nowcast[name] = {"status": "none", "reason": "annual_report_due"}
                continue
            part = None if rows is None else rows[rows.target == target]
            if part is None or part.empty:
                nowcast[name] = {"status": "none", "reason": "no_year_in_progress"}
                continue
            points = []
            reason = ""
            for point in config.POINTS:
                at = part[part.point == point]
                if at.empty:
                    continue
                if (at.status != "ok").all():
                    reason = str(at.status.iloc[0])
                    points.append({"point": point, "made": str(at.origin.iloc[0]), "status": "none", "reason": reason})
                    continue
                rule = shipped[target][point]["entry"]
                made = _point(at, target, rule)
                if made is not None:
                    points.append({**made, "status": "ok"})
            if any(p["status"] == "ok" for p in points):
                nowcast[name] = {"status": "ok", "points": points}
            else:
                nowcast[name] = {"status": "none", "reason": reason or "no_report", "points": points}
        company["nowcast"] = nowcast
        companies[code] = company
    return {
        "schema": SCHEMA, "synthetic": panel.synthetic, "level": 0.8, "as_of": as_of.isoformat(), **hashes,
        "quantiles": list(SHOWN), "reasons": REASONS,
        # only the baselines and the one confirmatory candidate can ever be shown; an exploratory entry is never in this file
        "methods": {name: {"name_en": words[0], "note_en": words[1], "kind": "candidate" if name == config.PRIMARY else "baseline"}
                    for name, words in METHODS.items()},
        "rules": {TARGETS[target]: {point: {"rule": step["entry"], "kept": step["kept"], "show_range": step["show_range"],
                                            "n": step["n"], "inside": step["inside80"], "years": step["years"]}
                                    for point, step in steps.items()} for target, steps in shipped.items()},
        "display_rule": {"band": list(config.SHOW_RANGE_BETWEEN), "min_cells": config.RECORD_MIN_CELLS, "min_years": config.MIN_COHORTS},
        "record": {group: {TARGETS[target]: points for target, points in block.items()} for group, block in record.items()},
        "companies": companies,
    }


def panel_day(directory: Path, panel: Panel) -> dt.date:
    manifest = directory / "manifest.json"
    if manifest.exists():
        day = json.loads(manifest.read_text(encoding="utf-8")).get("as_of")
        if day:
            return dt.date.fromisoformat(day)
    return panel.last_day()


def check(nowcast: dict[str, Any], table: pd.DataFrame) -> int:
    """Every published point against the fold table: the rule it names, at the point it names, made the numbers.
    -> how many points were checked. Raises AssertionError on the first that does not match (to six digits: the
    table on file is rounded to eight)."""
    label = {name: target for target, name in TARGETS.items()}
    index = {(r.code, r.fy_end, r.target, r.point, r.entry): r for r in table[table.entry != ""].itertuples(index=False)}
    checked = 0
    for code, company in nowcast["companies"].items():
        for name, forecast in company["nowcast"].items():
            for point in forecast.get("points", []):
                if point["status"] != "ok":
                    continue
                row = index[(code, company["fy_end"], label[name], point["point"], point["rule"])]
                assert row.origin == point["made"] and row.doc_id == point["doc_id"], (code, name, point["point"])
                rev0 = float(row.rev0)
                assert math.isclose(point["q50"], _yen(label[name], float(row.value), rev0), rel_tol=1e-6), (code, name, point["point"])
                if point["has_range"]:
                    for q in SHOWN:
                        assert math.isclose(point[q], _yen(label[name], float(getattr(row, q)), rev0), rel_tol=1e-6), (code, name, q)
                checked += 1
    return checked
