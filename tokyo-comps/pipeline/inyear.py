"""The in-year panel: what each quarterly and half-year report states, with
where and when, next to the annual figure the year ended on.

`panel.py` keeps one observation per company and year. During a year a company
also files in-year reports, each with figures for the year so far and a filing
date. This module lays them out so that a forecast of the full year can be
tested at each moment a report arrived:

    data/inyear/facts.csv       one row per (document, fiscal year, period, metric, basis, source)
    data/inyear/panel.csv       the newest view per company x fiscal year x period x metric
    data/inyear/companies.csv   who is in it, and from when to when
    data/inyear/manifest.json   counts, checksums, synthetic or real
    data/inyear/run_report.json per company and fiscal year: which periods are held, and why not

    python -m pipeline.archive --inyear --budget-minutes 25   # needs EDINET_API_KEY: find and fetch
    python -m pipeline.inyear                                 # held reports -> the files above
    python -m pipeline.inyear --check                         # write nothing, exit 1 if they would change
    python -m pipeline.inyear --contexts                      # which context names the held reports use

It adds no second parser and no second store. The reports are found and kept
by `archive.py` (another folder, other document types), the statements are
read by the reader of `parse.py` with the mappings of `elements.yaml`, the
summary table by the name patterns of `history.py`, and the rows of the full
year (period FY) ARE the annual panel's rows: same document, element and
value, laid out in this file's columns.

Periods. A fiscal year has up to four: Q1 (three months from its start), H1
(six), Q3 (nine) and FY. The label follows the months between the start of the
fiscal year and the end of the period, both stated in the report itself. Every
in-year figure is either `ytd` (from the start of the fiscal year) or `single`
(the three months a report prints as a column of its own). No report exists
for the fourth quarter alone.

"As known on day D" (`as_of`): the rows of documents submitted on or before
D, and for each company, fiscal year, period, metric and basis the row of the
document about the latest period (then the later submission, an amendment
after its original). The first-quarter report of the next year states last
year's first quarter again, so from its filing day that is the figure.

What this file assumes about EDINET was first written from memory and then
checked against EDINET's own lists and 29 real reports of 2017 to 2026 (the
probe of 24 December 2026, tools/probe_inyear.py on the data branch). Each
such line says what was seen. `--contexts` repeats the check on every report
held, and the tests on real extracts keep it.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from . import archive as ar
from . import edinet as ed
from . import facts as fs
from . import history as hi
from . import panel as pn
from . import parse as ps

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "inyear"
ANNUAL = DATA / "history"
SCHEMA = "tokyo-comps/inyear@1"
PARSER = 2  # raise when the same filings would give different rows

FACT_COLUMNS = ["code", "fiscal_year_end", "period", "period_start", "period_end", "months", "metric", "basis",
                "single_months", "value", "unit", "scope", "standard", "doc_id", "doc_type", "doc_kind",
                "amendment", "filed_on", "doc_period", "doc_period_end", "doc_fiscal_year_end", "rel_year", "source",
                "primary",
                "element", "context", "flags"]
PANEL_COLUMNS = ["code", "fiscal_year_end", "period", "period_end", "months", "metric", "ytd", "single",
                 "single_months", "single_how", "unit", "scope", "standard", "regime", "doc_id", "doc_type",
                 "filed_on", "source", "element", "context", "n_reports", "first_ytd", "first_filed_on",
                 "restated", "flags"]
COMPANY_COLUMNS = ["code", "name_en", "name_ja", "sector", "sector_en", "sector_ja", "fye_month",
                   "standard_latest", "first_period", "last_period", "n_quarterly", "n_half_year", "n_annual"]

# docTypeCode -> (kind, is an amendment). Seen in EDINET's lists for our 136 companies over ten
# years: 140 四半期報告書 (2,951), 150 訂正四半期報告書 (78), 160 半期報告書 (406), 170 訂正半期報告書 (8),
# every one with a CSV. Quarterly reports are served for the whole ten-year window.
DOC_KINDS: dict[str, tuple[str, int]] = {
    ed.ANNUAL_REPORT: ("annual", 0), ed.ANNUAL_REPORT_AMENDED: ("annual", 1),
    ed.QUARTERLY_REPORT: ("quarterly", 0), ed.QUARTERLY_REPORT_AMENDED: ("quarterly", 1),
    ed.HALF_YEAR_REPORT: ("half_year", 0), ed.HALF_YEAR_REPORT_AMENDED: ("half_year", 1),
}
# Context names of an in-year report, without Duration/Instant: (years back, basis). All six seen
# in real reports. A quarterly report states the year to date (CurrentYTD, Prior1YTD) and, where
# the company prints them, the latest three months (CurrentQuarter, Prior1Quarter: IFRS filers
# mostly; under Japanese GAAP usually nothing but earnings per share). The half-year reports
# that replaced it were first filed on the quarterly form with the same names (2024, 2025:
# file jpcrp040300-q2r, period "Q2") and later on a form of their own (file jpcrp040300-ssr,
# period "HY") that calls its six months Interim and Prior1Interim. Both are read.
SPANS: dict[str, tuple[int, str]] = {
    "CurrentYTD": (0, "ytd"), "Prior1YTD": (1, "ytd"),
    "CurrentQuarter": (0, "single"), "Prior1Quarter": (1, "single"),
    "Interim": (0, "ytd"), "Prior1Interim": (1, "ytd"),
}
SPAN_CONTEXT = re.compile(rf"^({'|'.join(SPANS)})Duration(_NonConsolidatedMember)?$")
ANY_PERIOD = re.compile(r"^[A-Za-z0-9]+(Duration|Instant)(_NonConsolidatedMember)?$")
# Months from the start of the fiscal year -> the period's name.
PERIODS = {3: "Q1", 6: "H1", 9: "Q3"}
ORDER = {"Q1": 1, "H1": 2, "Q3": 3, "FY": 4}
# What the report calls its own period (TypeOfCurrentPeriodDEI; these four values seen).
STATED_PERIOD = {"Q1": 3, "Q2": 6, "HY": 6, "Q3": 9}
# The statements' metrics, and the summary table's (history.py's names -> ours).
STATEMENT_METRICS = ("revenue", "operating_income", "net_income")
SUMMARY_METRICS = {"sales": "revenue", "operating_income": "operating_income", "net_income": "net_income"}
METRICS = ("revenue", "operating_income", "ordinary_income", "pretax_income", "net_income", "operating_margin")
# Quarterly reports stopped with the quarters that begin on or after this day; the report on the
# first half became a half-year report and nothing is filed for the first and third quarter.
# EDINET's lists agree: of our companies' years ending in 2025, 15 have a first-quarter report
# (years that began before April 2024) and none a third-quarter one; from 2026 none has either.
NO_QUARTERLY_FROM = "2024-04-01"
DUE_DAYS = {"Q1": 45, "H1": 45, "Q3": 45, "FY": 92}  # days after the period's end by which a report is due
QUIET_DAYS = 250  # no document of any kind for this long: the company has stopped filing

Row = dict[str, Any]
Key = tuple[str, str, str, str, str, str]  # code, fiscal_year_end, period, metric, basis, scope


def keep(f: ps.Fact) -> bool:
    """What is kept of an in-year report (`archive.Archive(root, keep=...)`).
    Wider than what `filing_rows` reads today, on purpose: the context names
    above are remembered, not seen, so every plain period column of the
    summary table and of the statements of income and cash flow is kept
    (group and parent, no segment or other breakdown), and a wrong guess can
    be corrected offline from the kept rows."""
    if f.element.startswith("jpdei_cor:"):
        return 0 < len(f.raw.strip()) <= 100
    if not (f.number() is not None or f.is_dash):
        return False
    plain = ANY_PERIOD.match(f.context)
    if not plain:
        return False
    if fs.SUMMARY.search(f.local):
        return True
    own = not f.element.split(":", 1)[0].endswith("_cor")
    return (own or f.element.startswith(ar.STATEMENTS)) and plain[1] == "Duration"


# -- one in-year report -------------------------------------------------------
def _date(text: Any) -> str | None:
    try:
        return dt.date.fromisoformat(str(text)).isoformat()
    except ValueError:
        return None


def add_months(iso: str, n: int) -> str:
    """The day before the same day n months later, for a period that starts
    on `iso`: add_months('2024-04-01', 3) = '2024-06-30'."""
    d = dt.date.fromisoformat(iso)
    m = d.month - 1 + n
    first = dt.date(d.year + m // 12, m % 12 + 1, 1)
    day = min(d.day, (dt.date(first.year + first.month // 12, first.month % 12 + 1, 1) - dt.timedelta(days=1)).day)
    return (first.replace(day=day) - dt.timedelta(days=1)).isoformat()


def day_after(iso: str) -> str:
    return (dt.date.fromisoformat(iso) + dt.timedelta(days=1)).isoformat()


def period_of(facts: list[ps.Fact], meta: dict[str, Any]) -> dict[str, Any]:
    """Which period of which fiscal year an in-year report is about, from the
    dates it states itself (the DEI elements read here were in every real
    report looked at, 2017 to 2026; each still has a fallback). EDINET's
    list is a poor second: for a quarterly report it gives the three months
    of the quarter, for a half-year report mostly the whole fiscal year, and
    for an amendment nothing. So the list's end is used for quarterly
    reports only, and a half-year report without its own date ends six
    months after its year began.

    {"fy_start", "fy_end", "start", "end", "months", "period", "fy_months", "flags",
     "prior": {"fy_end", "end"}}"""
    dei = pn._dei(facts)
    flags: list[str] = []
    fy_start, fy_end = _date(dei.get("CurrentFiscalYearStartDateDEI")), _date(dei.get("CurrentFiscalYearEndDateDEI"))
    half_year = DOC_KINDS.get(str(meta.get("doc_type")), ("", 0))[0] == "half_year"
    end = _date(dei.get("CurrentPeriodEndDateDEI"))
    if end is None and half_year and fy_start:
        end = add_months(fy_start, 6)
    if end is None and not half_year:
        end = _date(meta.get("period_end"))
    stated = STATED_PERIOD.get((dei.get("TypeOfCurrentPeriodDEI") or "").strip().upper())
    if end is None:
        raise ValueError(f"{meta.get('doc_id')}: no period end in the report or in EDINET's list")
    if fy_start is None and stated is not None:
        # the day after the month end `stated` months before the period's end
        first = dt.date.fromisoformat(end).replace(day=1)
        m = first.month - 1 - (stated - 1)
        fy_start = dt.date(first.year + m // 12, m % 12 + 1, 1).isoformat()
        flags.append("fy_start_inferred")
    if fy_start is None:
        raise ValueError(f"{meta.get('doc_id')}: the report states neither the start of its fiscal year nor its period")
    months = hi.months_between(fy_start, end)
    if fy_end is None:
        fy_end = add_months(fy_start, 12)
        flags.append("fye_inferred")
    fy_months = hi.months_between(fy_start, fy_end)
    if stated is not None and stated != months:
        flags.append("period_type_differs")  # the report's own label and its dates disagree: the dates are used
    if months >= fy_months:
        raise ValueError(f"{meta.get('doc_id')}: the period ({months} months) is the whole fiscal year: not an in-year report")
    if fy_months != 12 or months not in PERIODS:
        flags.append("irregular_period")
    period = PERIODS.get(months, f"M{months}")
    prior_fy_end = _date(dei.get("PreviousFiscalYearEndDateDEI")) or hi.years_back(fy_end, 1)
    prior_end = _date(dei.get("ComparativePeriodEndDateDEI")) or hi.years_back(end, 1)
    prior_fy_start = _date(dei.get("PreviousFiscalYearStartDateDEI")) or hi.years_back(fy_start, 1)
    return {"fy_start": fy_start, "fy_end": fy_end, "start": fy_start, "end": end, "months": months,
            "period": period, "fy_months": fy_months, "flags": flags,
            "prior": {"fy_start": prior_fy_start, "fy_end": prior_fy_end, "end": prior_end,
                      "months": hi.months_between(prior_fy_start, prior_end),
                      "fy_months": hi.months_between(prior_fy_start, prior_fy_end)}}


def _summary_rows(facts: list[ps.Fact], member: str) -> list[Row]:
    """The in-year columns of the summary table (主要な経営指標等の推移): the
    first element of a metric in the filing's own order, as history.py does.
    The column of the last full year (Prior1YearDuration) is not read: the
    annual report is the source of a full year."""
    out: list[Row] = []
    chosen: dict[tuple[str, str], str] = {}
    seen: set[tuple[str, str, str]] = set()
    for f in facts:
        ctx, suffix, value = SPAN_CONTEXT.match(f.context), hi.SUFFIX.search(f.local), f.number()
        if not ctx or not suffix or value is None or (ctx[2] or "") != member:
            continue
        base, std = hi.standard_of(f.local[: suffix.start()])
        name = next((m for m, rx in hi.PATTERNS[std].items() if rx.match(base)), None)
        metric = SUMMARY_METRICS.get(name or "") or next((m for m, rx in pn.EXTRA.items() if rx.match(base)), None)
        if metric is None and member:
            metric = next((m for m, rx in pn.PARENT_EXTRA.items() if rx.match(base)), None)
        if metric is None:
            continue
        if chosen.setdefault((metric, std), f.element) != f.element or (metric, std, ctx[1]) in seen:
            continue
        seen.add((metric, std, ctx[1]))
        k, basis = SPANS[ctx[1]]
        flags = ["unit_scaled"] if f.unit.strip() in ps.UNIT_SCALE and f.unit.strip() != "円" else []
        out.append({**pn._row(metric, value, k, std, "summary", f.element, f.context, flags), "basis": basis})
    return out


def filing_rows(code: str, facts: list[ps.Fact], meta: dict[str, Any], cfg: dict[str, Any]) -> list[Row]:
    """Every panel row one in-year report gives. `meta` is the report's entry
    in EDINET's list (doc_id, doc_type, filing_date, period_end)."""
    doc_type = str(meta.get("doc_type") or "")
    if doc_type not in DOC_KINDS or DOC_KINDS[doc_type][0] == "annual":
        raise ValueError(f"{meta.get('doc_id')}: document type {doc_type!r} is not an in-year report")
    kind, amendment = DOC_KINDS[doc_type]
    span = period_of(facts, meta)
    idx = ps.FactIndex(facts)
    doc_standard = ps.detect_accounting(idx, cfg)
    present = {m[1] for f in facts if (m := SPAN_CONTEXT.match(f.context)) and f.number() is not None}
    rows: list[tuple[str, Row]] = []
    suffix = ""
    for base in SPANS:
        if base not in present:
            continue
        k, basis = SPANS[base]
        statement, suffix = pn._statement_rows(idx, cfg, code, doc_standard, ((base, k),))
        rows += [("nonconsolidated" if suffix else "consolidated", {**r, "basis": basis}) for r in statement]
    group = _summary_rows(facts, "")
    rows += [("consolidated", r) for r in group]
    if not any(r["metric"] == "revenue" for r in group):
        rows += [("nonconsolidated", r) for r in _summary_rows(facts, pn.MEMBER)]
    # sales and the margin, one basis at a time (panel.py's rule: the statement line that equals the table's total)
    done: list[tuple[str, Row]] = []
    for basis in ("ytd", "single"):
        part = [(scope, r) for scope, r in rows if r["basis"] == basis]
        pn._reconcile_revenue(part, facts, doc_standard)
        by_key = {(scope, r["rel_year"], r["standard"], r["metric"]): r for scope, r in part if r["source"] == "summary"}
        for (scope, k, std, metric), r in list(by_key.items()):
            if metric == "operating_income":
                margin = pn._margin(r, by_key.get((scope, k, std, "revenue")))
                if margin:
                    part.append((scope, margin))
        for scope, r in part:
            r.setdefault("basis", basis)  # rows that _reconcile_revenue made
        done += part

    out: list[Row] = []
    for scope, r in done:
        if r["metric"] not in METRICS:
            continue
        k = r["rel_year"]
        when = span if k == 0 else {**span["prior"], "start": span["prior"]["fy_start"]}
        months = when["months"]
        if months >= when["fy_months"] or months <= 0:
            continue  # after a moved year end the comparative column can be a whole (short) year: the annual report's business
        flags = set(r["flags"])
        if k == 0:
            flags |= set(span["flags"])
        else:
            # The comparative column is about LAST year. A moved year end this year says nothing about the
            # length of last year: that year is odd only if its own dates say so. (The first real panel
            # marked Nitori's, Pigeon's, Ryohin Keikaku's and Tsuruha's last regular year as irregular
            # because the short year's reports state it as their comparative.)
            flags |= {f for f in span["flags"] if f != "irregular_period"}
            if when["fy_months"] != 12 or months not in PERIODS:
                flags.add("irregular_period")
            if months != span["months"]:
                flags.add("comparative_span_differs")  # e.g. six months beside this year's three
        single_months: int | None = None
        if r["basis"] == "single":
            single_months = min(3, months)
        if kind == "half_year" and months != 6:
            flags.add("irregular_period")
        out.append({
            "code": code, "fiscal_year_end": when["fy_end"], "period": PERIODS.get(months, f"M{months}"),
            "period_start": when["start"], "period_end": when["end"], "months": months, "metric": r["metric"],
            "basis": r["basis"], "single_months": single_months, "value": r["value"], "unit": r["unit"],
            "scope": scope, "standard": r["standard"] or doc_standard, "doc_id": meta["doc_id"],
            "doc_type": doc_type, "doc_kind": kind, "amendment": amendment, "filed_on": meta["filing_date"],
            "doc_period": span["period"], "doc_period_end": span["end"], "doc_fiscal_year_end": span["fy_end"],
            "rel_year": k,
            "source": r["source"], "primary": 0, "element": r["element"], "context": r["context"],
            "flags": sorted(flags), "_doc_standard": doc_standard,
        })
    out = _drop_mistagged_quarters(out)
    out = _drop_partial_statement_sales(out)
    _quarter_column_only(out)
    pn._mark_differences(out)
    pn._mark_other_standard(out)
    _mark_primary(out)
    return out


def _drop_mistagged_quarters(rows: list[Row]) -> list[Row]:
    """A "three-month" figure that is exactly the year-to-date figure of the
    same report, in a period longer than three months, is the year-to-date
    figure under the wrong context name, not a quarter. (Seen once in ten
    years: Tohoku Electric Power's third quarter of the year to March 2023
    tags its nine-month sales as CurrentQuarterDuration.) Not kept."""
    ytd = {(r["rel_year"], r["metric"], r["scope"], r["standard"]): r["value"] for r in rows
           if r["basis"] == "ytd" and r["unit"] != "ratio"}
    values = {(k[0], k[1], k[2], k[3], v) for k, v in ytd.items()}
    bad = {id(r) for r in rows if r["basis"] == "single" and r["unit"] != "ratio" and int(r["months"]) > 3
           and r["value"] != 0 and (r["rel_year"], r["metric"], r["scope"], r["standard"], r["value"]) in values}
    if not bad:
        return rows
    # the margin made from such a figure goes with it
    gone = {(r["rel_year"], r["scope"], r["standard"], r["source"]) for r in rows if id(r) in bad and r["metric"] == "revenue"}
    return [r for r in rows if id(r) not in bad and not (
        r["basis"] == "single" and r["metric"] == "operating_margin"
        and (r["rel_year"], r["scope"], r["standard"], r["source"]) in gone)]


def _drop_partial_statement_sales(rows: list[Row]) -> list[Row]:
    """Where the income statement's sales line differs from the sales of the
    summary table of the SAME report, year, basis and standard, and no
    statement line equals the table's (panel.py looked), the statement shows
    sales in parts: the table's figure is the company's own total and the
    line is one part of it. (Shionogi, year to March 2024: product sales on
    one line, a licence transfer on another, their sum in the table; its
    annual statement tags the total.) The part is not kept as "revenue":
    a reader of the statement alone would take it for the year to date and
    set it against a full year that is the total. The table's row says so
    (`statement_sales_in_parts`); the margin already stands on the table's
    sales (`margin_on_table_revenue`)."""
    table = {(r["rel_year"], r["basis"], r["scope"], r["standard"]): r for r in rows
             if r["metric"] == "revenue" and r["source"] == "summary"}
    keep: list[Row] = []
    for r in rows:
        total = table.get((r["rel_year"], r["basis"], r["scope"], r["standard"]))
        if r["metric"] == "revenue" and r["source"] == "statement" and total is not None \
                and pn.differs(r["value"], total["value"]):
            total["flags"] = sorted({*total["flags"], "statement_sales_in_parts"})
            continue
        keep.append(r)
    return keep


def _quarter_column_only(rows: list[Row]) -> None:
    """A first-quarter report whose only column is the quarter: its three
    months ARE the year to date. (The real first-quarter reports looked at
    all use the year-to-date names; the rule costs nothing if none differs.)"""
    have = {(r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"]) for r in rows if r["basis"] == "ytd"}
    for r in rows:
        key = (r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"])
        if r["basis"] == "single" and r["months"] == r["single_months"] and key not in have:
            r["basis"], r["single_months"] = "ytd", None
            r["flags"] = sorted({*r["flags"], "ytd_from_quarter_column"})


def _mark_primary(rows: list[Row]) -> None:
    """One row per (fiscal year, period, metric, basis, scope) speaks for the
    report: panel.py's rule (the report's own standard, then the table for
    sales and the statement for operating income)."""
    groups: dict[tuple[Any, ...], list[Row]] = {}
    for r in rows:
        groups.setdefault((r["fiscal_year_end"], r["period"], r["metric"], r["basis"], r["scope"]), []).append(r)
    for key, group in groups.items():
        order = ["statement", "summary"] if key[2] in pn.STATEMENT_FIRST else ["summary", "statement"]
        min(group, key=lambda r: (r["standard"] != r["_doc_standard"], order.index(r["source"]), r["element"]))["primary"] = 1


# -- the full year: the annual panel's rows -----------------------------------
def fy_rows(annual: Iterable[Row]) -> list[Row]:
    """The annual panel's facts in this panel's columns, period FY. Nothing
    is read again: same document, element, context and value."""
    out: list[Row] = []
    for r in annual:
        if r["metric"] not in METRICS:
            continue
        months = r["period_months"] or 12
        end = r["fiscal_year_end"]
        start = day_after(hi.years_back(end, 1)) if months == 12 else _months_before(end, months)
        kind, amendment = DOC_KINDS.get(str(r["doc_type"]), ("annual", 0))
        out.append({
            "code": r["code"], "fiscal_year_end": end, "period": "FY", "period_start": start, "period_end": end,
            "months": months, "metric": r["metric"], "basis": "ytd", "single_months": None, "value": r["value"],
            "unit": r["unit"], "scope": r["scope"], "standard": r["standard"], "doc_id": r["doc_id"],
            "doc_type": str(r["doc_type"]), "doc_kind": kind, "amendment": amendment, "filed_on": r["filed_on"],
            "doc_period": "FY", "doc_period_end": r["doc_fiscal_year_end"],
            "doc_fiscal_year_end": r["doc_fiscal_year_end"],
            "rel_year": r["rel_year"], "source": r["source"], "primary": int(r["primary"]), "element": r["element"],
            "context": r["context"], "flags": list(r["flags"]),
        })
    return out


def _months_before(end: str, months: int) -> str:
    """The first day of a period of `months` months that ends on `end`."""
    d = dt.date.fromisoformat(end) + dt.timedelta(days=1)
    m = d.month - 1 - months
    return dt.date(d.year + m // 12, m % 12 + 1, 1).replace(day=min(d.day, 28) if d.day > 28 else d.day).isoformat()


# -- all reports --------------------------------------------------------------
def vintage(r: Row) -> tuple[str, str, int, str]:
    """Later = knows more. The document about the latest period, then the
    later submission, then an amendment over an original of the same day."""
    return (r["doc_period_end"], r["filed_on"], int(r["amendment"]), r["doc_id"])


def key_of(r: Row) -> Key:
    return (r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["basis"], r["scope"])


def build_facts(filings: Iterable[tuple[str, list[ps.Fact], dict[str, Any]]], annual: Iterable[Row],
                cfg: dict[str, Any] | None = None, problems: list[dict[str, str]] | None = None) -> list[Row]:
    """`filings` = (code, facts, meta) of every in-year report held; `annual`
    = the annual panel's facts (panel.read_csv of its facts.csv, or
    panel.build_facts). A report that can't be read is left out and named in
    `problems`."""
    cfg = cfg or ps.load_elements()
    rows: list[Row] = []
    seen: set[str] = set()
    for code, facts, meta in filings:
        if meta["doc_id"] in seen:
            continue
        seen.add(meta["doc_id"])
        try:
            got = filing_rows(code, facts, meta, cfg)
        except (ValueError, KeyError) as e:
            if problems is not None:
                problems.append({"code": code, "doc_id": str(meta.get("doc_id")), "problem": str(e)})
            continue
        if not got and problems is not None:
            problems.append({"code": code, "doc_id": meta["doc_id"], "problem": "no in-year rows in the report"})
        rows += got
    for r in rows:
        r.pop("_doc_standard", None)
    align_moved_year_ends(rows)
    rows += fy_rows(annual)
    spread_irregular(rows)
    pn.mark_revenue_standard(rows)
    mark_restatements(rows)
    rows.sort(key=sort_key)
    return rows


def align_moved_year_ends(rows: list[Row]) -> None:
    """A company that decides during a year to move its year end has, for
    that one fiscal year, early reports that still name the old end and later
    ones that name the new (Nitori: its first quarter from 21 February 2022
    says the year ends 20 February 2023, its half-year report says 31 March
    2023; Pigeon in 2019 likewise). The reports are about one fiscal year:
    the one that began on their common first day. All of them take the year
    end the latest of them names, and say so (`fye_moved_during_year`, with
    `irregular_period`: such a year is not twelve months long).

    This puts a label on the early rows that their own day did not know. No
    value moves, and the year is marked irregular on every row, so nothing
    that is scored can use it."""
    named: dict[tuple[str, str], dict[tuple[str, str, str], str]] = {}
    for r in rows:
        if int(r["rel_year"]) == 0:
            named.setdefault((r["code"], r["period_start"]), {})[(r["doc_period_end"], r["filed_on"], r["doc_id"])] = \
                r["doc_fiscal_year_end"]
    for (code, start), docs in named.items():
        ends = set(docs.values())
        if len(ends) < 2:
            continue
        final = docs[max(docs)]
        for r in rows:
            if r["code"] != code or r["doc_fiscal_year_end"] not in ends or r["doc_fiscal_year_end"] == final:
                continue
            if int(r["rel_year"]) == 0 and r["period_start"] == start:
                r["fiscal_year_end"] = final
                r["flags"] = sorted({*r["flags"], "fye_moved_during_year", "irregular_period"})
            if r["doc_period_end"] < final and any(k[2] == r["doc_id"] for k in docs):
                r["doc_fiscal_year_end"] = final


def sort_key(r: Row) -> tuple[Any, ...]:
    return (r["code"], r["fiscal_year_end"], ORDER.get(r["period"], 9), r["period"], r["metric"], r["basis"],
            r["scope"], *vintage(r), r["source"], r["standard"], r["element"])


def spread_irregular(rows: list[Row]) -> None:
    """A fiscal year that is not twelve months long (a moved year end) is
    marked on every row about it, whichever report states the row: the
    in-year reports of that year say so themselves in their dates, and the
    annual panel has marked its own rows."""
    odd = {(r["code"], r["fiscal_year_end"]) for r in rows if "irregular_period" in r["flags"]}
    for r in rows:
        if (r["code"], r["fiscal_year_end"]) in odd and "irregular_period" not in r["flags"]:
            r["flags"] = sorted({*r["flags"], "irregular_period"})


def mark_restatements(rows: list[Row]) -> None:
    """`restates_earlier` on a primary row whose value differs from what the
    document before it (in vintage order) said for the same key. The earlier
    row is untouched: it was the figure until this one was filed."""
    groups: dict[Key, list[Row]] = {}
    for r in rows:
        if int(r["primary"]):
            groups.setdefault(key_of(r), []).append(r)
    for group in groups.values():
        group.sort(key=vintage)
        for before, now in zip(group, group[1:]):
            if before["standard"] == now["standard"] and pn.differs(before["value"], now["value"], now["metric"]):
                now["flags"] = sorted({*now["flags"], "restates_earlier"})


def as_of(rows: Iterable[Row], day: str | None = None, source: str | None = None,
          own: bool = False) -> dict[Key, Row]:
    """What was known on `day` (ISO date; None = everything held):
    {(code, fiscal_year_end, period, metric, basis, scope): row}.

    Only documents submitted on or before `day` count. Of those, the row of
    the document about the latest period wins, then the later submission,
    then an amendment over its original. Without `source` it is each
    document's `primary` row; with source="statement" or "summary" the
    newest figure from that place only, under the document's own standard.

    own=True asks a narrower question: what the documents ABOUT that fiscal
    year said (the report of the period and its amendments; for the full
    year the annual report of that year and its amendments), ignoring the
    comparative columns of later years. A ratio of two figures of one year
    (a quarter's share of its year) then never mixes a restated numerator
    with an unrestated denominator.

    This is the only door a backtest may use. Nothing in a returned row was
    filed after `day`, and a row's flags are computed from documents no later
    than its own, except `irregular_period` and the revenue-standard flags,
    which depend on dates alone."""
    best: dict[Key, Row] = {}
    for r in rows:
        if day is not None and r["filed_on"] > day:
            continue
        if own and int(r["rel_year"]) != 0:
            continue
        if source is None and not int(r["primary"]):
            continue
        if source is not None and (r["source"] != source or "other_standard" in r["flags"]):
            continue
        key = key_of(r)
        if key not in best or vintage(r) > vintage(best[key]):
            best[key] = r
    return best


def cohort(fiscal_year_end: str) -> int:
    """The research protocol's "year": a fiscal year ending in April to
    December of Y, or January to March of Y+1, is cohort Y."""
    return int(fiscal_year_end[:4]) - (int(fiscal_year_end[5:7]) <= 3)


def first_reported(rows: Iterable[Row], source: str | None = None) -> dict[Key, Row]:
    """Each figure as the first document ABOUT its period stated it: the
    original report (not an amendment, not a later comparative), the earliest
    if there are two. The research protocol's truth is this for period FY.
    A period whose original is not held has no entry here, even where an
    amendment is held."""
    best: dict[Key, Row] = {}
    for r in rows:
        if int(r["rel_year"]) != 0 or int(r["amendment"]):
            continue
        if source is None and not int(r["primary"]):
            continue
        if source is not None and (r["source"] != source or "other_standard" in r["flags"]):
            continue
        key = key_of(r)
        if key not in best or (r["filed_on"], r["doc_id"]) < (best[key]["filed_on"], best[key]["doc_id"]):
            best[key] = r
    return best


def information_points(rows: Iterable[Row]) -> dict[tuple[str, str], dict[str, str]]:
    """{(code, fiscal_year_end): {period: day}}: the day the first held
    report ABOUT each period of that year was submitted. A comparative in
    next year's report is not a report about the period, and an amendment
    never moves the day (unless the original is not held: then the day is
    the first one on which this panel could know the period)."""
    out: dict[tuple[str, str], dict[str, str]] = {}
    for r in rows:
        if int(r["rel_year"]) != 0:
            continue
        points = out.setdefault((r["code"], r["fiscal_year_end"]), {})
        if r["period"] not in points or r["filed_on"] < points[r["period"]]:
            points[r["period"]] = r["filed_on"]
    return out


def latest_period(rows: Iterable[Row], code: str, fiscal_year_end: str, day: str) -> tuple[str, str] | None:
    """(period, day it was filed) of the furthest period of that fiscal year
    reported on or before `day`, or None."""
    points = information_points(r for r in rows if r["code"] == code and r["fiscal_year_end"] == fiscal_year_end
                                and r["filed_on"] <= day).get((code, fiscal_year_end), {})
    if not points:
        return None
    period = max(points, key=lambda p: ORDER.get(p, 0))
    return period, points[period]


def single(rows: Iterable[Row], day: str | None = None, source: str | None = None,
           own: bool = False) -> dict[tuple[str, str, str, str, str], Row]:
    """The latest stretch of each period on its own, as known on `day`:
    {(code, fiscal_year_end, period, metric, scope): {"value", "single_months", "how", "doc_id",
    "filed_on", "minus_doc_id", "flags"}}.

    how = "reported": the document that speaks for the period's year to date
    prints the three months itself; "difference": year to date minus the
    year to date of the period before it that is known (three months, or six
    where a period in between was never reported); "same_as_ytd": nothing
    earlier in that year is known, so the stretch is the whole year to date.
    Both terms of a difference are the figures known on `day`; when they come
    from documents about different fiscal years (one restated as a comparative,
    the other not yet) the row is flagged `mixed_vintage`. Ratios have no
    difference and are left out."""
    known = as_of(rows, day, source, own)
    by_year: dict[tuple[str, str, str, str], dict[str, Row]] = {}
    for (code, fye, period, metric, basis, scope), r in known.items():
        if basis == "ytd" and r["unit"] != "ratio":
            by_year.setdefault((code, fye, metric, scope), {})[period] = r
    out: dict[tuple[str, str, str, str, str], Row] = {}
    for (code, fye, metric, scope), periods in by_year.items():
        ordered = sorted(periods.values(), key=lambda r: (int(r["months"]), ORDER.get(r["period"], 9)))
        for i, r in enumerate(ordered):
            printed = known.get((code, fye, r["period"], metric, "single", scope))
            flags: list[str] = []
            if printed is not None and printed["doc_id"] == r["doc_id"]:
                value, months, how, minus = printed["value"], printed["single_months"], "reported", ""
            elif not (earlier := [x for x in ordered[:i] if int(x["months"]) < int(r["months"])]):
                value, months, how, minus = r["value"], r["months"], "same_as_ytd", ""
            else:
                before = earlier[-1]
                value, months, how, minus = r["value"] - before["value"], int(r["months"]) - int(before["months"]), \
                    "difference", before["doc_id"]
                if before["doc_fiscal_year_end"] != r["doc_fiscal_year_end"] and "FY" not in (r["period"], before["period"]):
                    flags.append("mixed_vintage")
                elif r["period"] == "FY" and int(before["rel_year"]) != int(r["rel_year"]):
                    flags.append("mixed_vintage")
                if before["standard"] != r["standard"]:
                    flags.append("mixed_standard")
            out[(code, fye, r["period"], metric, scope)] = {
                "value": value, "single_months": int(months), "how": how, "doc_id": r["doc_id"],
                "filed_on": r["filed_on"] if how != "difference" else max(r["filed_on"], before["filed_on"]),
                "minus_doc_id": minus, "flags": flags}
    return out


def regime_of(rows: Iterable[Row]) -> dict[tuple[str, str], str]:
    """{(code, fiscal_year_end): "quarterly" | "half_year" | "annual_only"}
    from the kinds of in-year report held for that year. A year with both
    (the first quarter still reported, then a half-year report) is
    "half_year": its third quarter will not come."""
    kinds: dict[tuple[str, str], set[str]] = {}
    for r in rows:
        if int(r["rel_year"]) == 0:
            kinds.setdefault((r["code"], r["fiscal_year_end"]), set()).add(r["doc_kind"])
    return {k: "half_year" if "half_year" in v else "quarterly" if "quarterly" in v else "annual_only"
            for k, v in kinds.items()}


# -- the views ----------------------------------------------------------------
def build_panel(rows: list[Row]) -> list[Row]:
    """The newest view, one row per company, fiscal year, period and metric
    (group accounts where a company has them). Not for backtests: it knows
    every later restatement."""
    reports: dict[Key, list[Row]] = {}
    for r in rows:
        if int(r["primary"]) and r["basis"] == "ytd":
            reports.setdefault(key_of(r), []).append(r)
    group_scope = {(k[0], k[3]) for k in reports if k[5] == "consolidated"}
    singles = single(rows)
    regimes = regime_of(rows)
    out: list[Row] = []
    for key, seen in sorted(reports.items(), key=lambda kv: (kv[0][0], kv[0][1], ORDER.get(kv[0][2], 9), kv[0][2:])):
        code, fye, period, metric, _, scope = key
        if scope != "consolidated" and (code, metric) in group_scope:
            continue
        seen.sort(key=vintage)
        now = seen[-1]
        first = min(seen, key=lambda r: (r["filed_on"], int(r["amendment"]), r["doc_id"]))
        one = singles.get((code, fye, period, metric, scope))
        out.append({
            "code": code, "fiscal_year_end": fye, "period": period, "period_end": now["period_end"],
            "months": now["months"], "metric": metric, "ytd": now["value"],
            "single": one["value"] if one else None, "single_months": one["single_months"] if one else None,
            "single_how": one["how"] if one else "missing", "unit": now["unit"], "scope": scope,
            "standard": now["standard"], "regime": regimes.get((code, fye), "annual_only"), "doc_id": now["doc_id"],
            "doc_type": now["doc_type"], "filed_on": now["filed_on"], "source": now["source"],
            "element": now["element"], "context": now["context"], "n_reports": len({r["doc_id"] for r in seen}),
            "first_ytd": first["value"], "first_filed_on": first["filed_on"],
            "restated": int(any(pn.differs(r["value"], now["value"], metric) for r in seen)),
            "flags": sorted({*now["flags"], *(one["flags"] if one else [])}),
        })
    return out


def build_companies(rows: list[Row], universe: dict[str, Any]) -> list[Row]:
    out = []
    by_code: dict[str, list[Row]] = {}
    for r in rows:
        by_code.setdefault(r["code"], []).append(r)
    for sector, sec in universe["sectors"].items():
        for code, meta in sec["companies"].items():
            mine = [r for r in by_code.get(code, []) if int(r["rel_year"]) == 0]
            docs = {r["doc_id"]: r for r in mine}
            inyear = sorted({(r["period_end"], r["fiscal_year_end"], r["period"]) for r in mine if r["period"] != "FY"})
            newest = max(mine, key=vintage) if mine else None
            n = {kind: sum(1 for r in docs.values() if r["doc_kind"] == kind) for kind in ("quarterly", "half_year", "annual")}
            out.append({
                "code": code, "name_en": meta["name_en"], "name_ja": meta["name_ja"], "sector": sector,
                "sector_en": sec["name_en"], "sector_ja": sec["name_ja"],
                "fye_month": int(newest["doc_fiscal_year_end"][5:7]) if newest else "",
                "standard_latest": newest["standard"] if newest else "",
                "first_period": f"{inyear[0][1]} {inyear[0][2]}" if inyear else "",
                "last_period": f"{inyear[-1][1]} {inyear[-1][2]}" if inyear else "",
                "n_quarterly": n["quarterly"], "n_half_year": n["half_year"], "n_annual": n["annual"],
            })
    out.sort(key=lambda r: r["code"])
    return out


# -- what is held and what is not ---------------------------------------------
def expected_periods(fy_start: str, fy_end: str) -> list[tuple[str, str, str]]:
    """(period, its last day, the first day of its last quarter) of a fiscal
    year, the full year last."""
    out = []
    total = hi.months_between(fy_start, fy_end)
    for months, name in PERIODS.items():
        if months < total:
            out.append((name, add_months(fy_start, months), day_after(add_months(fy_start, months - 3))
                        if months > 3 else fy_start))
    out.append(("FY", fy_end, day_after(add_months(fy_start, total - 3)) if total > 3 else fy_start))
    return out


def coverage(rows: list[Row], index: dict[str, Any], universe: dict[str, Any], today: dt.date,
             years: float) -> dict[str, Any]:
    """Per company and fiscal year, each period's state:

    held              a report about it is in the panel
    not_filed_regime  first or third quarter that began on or after 1 April 2024: no report exists
    not_due           the period is not over, or its report is not due yet on `today`
    outside_window    its report was due before the window EDINET was searched for
    before_listing    due before the company's first document of any kind that we hold
    after_last_filing due after the company's last document of any kind, which is more than 250 days old:
                      the company has stopped filing (taken over, merged)
    no_csv | failed | empty | wanted   EDINET lists a report with that period end; it is not held, for that reason
    not_found         none of the above: EDINET's lists, as far as they were searched, show no such report

    The fiscal years are those the held documents state, plus the year in
    progress."""
    first_day = (today - dt.timedelta(days=round(years * 365.25))).isoformat()
    held: dict[tuple[str, str], set[str]] = {}
    spans: dict[tuple[str, str], str] = {}
    first_doc: dict[str, str] = {}
    last_doc: dict[str, str] = {}
    quiet = (today - dt.timedelta(days=QUIET_DAYS)).isoformat()
    for r in rows:
        last_doc[r["code"]] = max(last_doc.get(r["code"], ""), r["filed_on"])
        if int(r["rel_year"]) != 0:
            continue
        held.setdefault((r["code"], r["fiscal_year_end"]), set()).add(r["period"])
        first_doc[r["code"]] = min(first_doc.get(r["code"], "9999"), r["filed_on"])
        start = r["period_start"]
        if start and start < spans.get((r["code"], r["fiscal_year_end"]), "9999"):
            spans[(r["code"], r["fiscal_year_end"])] = start
    listed: dict[tuple[str, str], str] = {}
    for rec in index.get("filings", {}).values():
        if rec.get("filing_date"):  # a listed report is a sign of life even when it could not be read
            last_doc[rec["code"]] = max(last_doc.get(rec["code"], ""), rec["filing_date"])
        if rec["status"] == "held" or not rec.get("period_end"):
            continue
        end = rec["period_end"]
        if DOC_KINDS.get(str(rec.get("doc_type")), ("", 0))[0] == "half_year" and rec.get("period_start"):
            end = add_months(rec["period_start"], 6)  # the list gives a half-year report its whole fiscal year
        listed[(rec["code"], end)] = rec["status"]
    companies: dict[str, Any] = {}
    totals: dict[str, int] = {}
    cohorts: dict[str, dict[str, dict[str, int]]] = {}
    points = information_points(rows)
    # the days annual reports were filed, by the day AFTER the year they are about ends: the next year's start
    annual_days: dict[tuple[str, str], list[str]] = {}
    for (code_, fye_), got_ in points.items():
        if "FY" in got_:
            annual_days.setdefault((code_, day_after(fye_)), []).append(got_["FY"])
    for sector, sec in universe["sectors"].items():
        for code in sec["companies"]:
            ends = sorted({fye for (c, fye) in held if c == code})
            if ends:  # the year in progress: one after the last one stated
                nxt = hi.years_back(ends[-1], -1)
                if day_after(ends[-1]) <= today.isoformat() < add_months(day_after(ends[-1]), 15) \
                        and last_doc.get(code, "") >= quiet:
                    # a company whose last stated year ended long ago has stopped filing: no year is made up for it
                    ends.append(nxt)
                    spans[(code, nxt)] = day_after(ends[-2])
            years_out: dict[str, Any] = {}
            for fye in ends:
                start = spans.get((code, fye)) or day_after(hi.years_back(fye, 1))
                got = held.get((code, fye), set())
                states: dict[str, str] = {}
                for period, end, quarter_start in expected_periods(start, fye):
                    due = (dt.date.fromisoformat(end) + dt.timedelta(days=DUE_DAYS[period])).isoformat()
                    if period in got:
                        state = "held"
                    elif period in ("Q1", "Q3") and quarter_start >= NO_QUARTERLY_FROM:
                        state = "not_filed_regime"
                    elif due > today.isoformat():
                        state = "not_due"
                    elif (code, end) in listed:
                        state = listed[(code, end)]
                    elif due < first_day:
                        state = "outside_window"
                    elif due < first_doc.get(code, "9999"):
                        state = "before_listing"
                    elif due > last_doc.get(code, "") and last_doc.get(code, "") < quiet:
                        state = "after_last_filing"
                    else:
                        state = "not_found"
                    states[period] = state
                    totals[state] = totals.get(state, 0) + 1
                    cell = cohorts.setdefault(str(cohort(fye)), {}).setdefault(period, {})
                    cell[state] = cell.get(state, 0) + 1
                    filed = points.get((code, fye), {}).get(period)
                    if state == "held" and filed and filed > due_day(end, period):
                        cell["held_late"] = cell.get("held_late", 0) + 1
                    if state == "held" and filed and period != "FY" and \
                            not any(day <= filed for day in annual_days.get((code, start), [])):
                        cell["held_no_base_year"] = cell.get("held_no_base_year", 0) + 1
                for period in sorted(got - set(states)):
                    states[period] = "held"  # a period of an irregular year
                years_out[fye] = states
            companies[code] = {"sector": sector, "years": years_out}
    return {"today": today.isoformat(), "window_from": first_day, "periods": dict(sorted(totals.items())),
            "cohorts": {y: {p: dict(sorted(c.items())) for p, c in sorted(ps_.items(), key=lambda kv: ORDER[kv[0]])}
                        for y, ps_ in sorted(cohorts.items())},
            "cohorts_note": "cohort Y = fiscal years ending April to December of Y or January to March of Y+1, as in "
                            "docs/NOWCAST.md. held_no_base_year (a subset of held): the annual report of the year before was "
                            "not filed by the report's day or lies outside the window, so nothing can be said "
                            "about a change from last year. held_late (a subset of held): first filed "
                            "after the due day (45 days after a quarter or half year, three months after a year, moved "
                            "to the next weekday; public holidays are not known here, so a report filed on the day "
                            "after one counts as late).",
            "companies": companies}


# -- the panel against itself -------------------------------------------------
SHARE_BOUNDS = {"Q1": (0.10, 0.45), "H1": (0.28, 0.70), "Q3": (0.50, 0.93)}  # of a twelve-month year's sales
ROUNDING = 2_000_000.0  # figures rounded to millions, two of them subtracted


def consistency(rows: list[Row]) -> dict[str, Any]:
    """Every way the panel can be checked against itself. Returns
    {"counts": {...}, "findings": [...], "operating_income": {...}}.

    A finding is one disagreement: {"check", "code", "fiscal_year_end",
    "period", "metric", "detail", "explained_by"}. `explained_by` names the
    documented rule that accounts for it, or is None: then it has to be read
    in the filing, and is either a fault of the parser (fix it, with a
    fixture) or a fact about the company that gets a line in
    data/inyear/reviewed.json. The checks:

    ytd_order        sales for the year so far do not fall from one period to the next (Q1 <= H1 <= Q3 <= FY),
                     each as first reported by the year's own documents. Explained by: irregular_period;
                     standard_differs (the annual report is under another standard than the in-year one);
                     restated_by_next_year (next year's reports state one of the two figures more than 1%
                     differently, and in THEIR figures the order holds: the company changed how it
                     presents sales during the year).
    printed_quarter  a three-month figure a report prints equals the year to date minus the year to date of
                     the report before it, within rounding. Explained by: amended_between (the earlier
                     report was amended before the later one was filed, and the later builds on the
                     amended figure); revised_within_year (the later report stands on a revised figure
                     for the earlier period, and next year's report states exactly that revised figure).
    comparative      the same, inside ONE document: last year's printed quarter against the difference of
                     its two comparative columns is not possible (a report has one year-to-date column per
                     year), so comparatives are checked against the originals instead and COUNTED, not
                     judged: a restatement is information, not a fault.
    share            a year-to-date share of the year's sales far outside what a season can do
                     (Q1 10-45%, H1 28-70%, Q3 50-93%): a wrong column, unit or period would show here.
                     Explained by: irregular_period; standard_differs; restated_by_next_year (the share is
                     in range in next year's figures).
    two_originals    two original reports about one period of one year.
    original_missing the first held document about a period is an amendment.
    weekend          a document dated on a Saturday or Sunday (the client keeps an empty weekend list for
                     good, so such a filing would be a hole in the search).
    sources_differ   a report whose statement and summary table disagree on a figure after reconciliation."""
    first = first_reported(rows)
    amended: dict[tuple[str, str, str], list[str]] = {}
    originals: dict[tuple[str, str, str], set[str]] = {}
    first_doc: dict[tuple[str, str, str], Row] = {}
    comparatives: dict[tuple[str, str, str, str, str], Row] = {}
    docs: dict[str, Row] = {}
    for r in rows:
        docs.setdefault(r["doc_id"], r)
        if int(r["rel_year"]) == 0:
            slot = (r["code"], r["fiscal_year_end"], r["period"])
            if int(r["amendment"]):
                amended.setdefault(slot, []).append(r["filed_on"])
            else:
                originals.setdefault(slot, set()).add(r["doc_id"])
            if slot not in first_doc or (r["filed_on"], r["doc_id"]) < (first_doc[slot]["filed_on"], first_doc[slot]["doc_id"]):
                first_doc[slot] = r
        elif int(r["rel_year"]) == 1 and int(r["primary"]) and r["basis"] == "ytd":
            k = (r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["scope"])
            if k not in comparatives or vintage(r) < vintage(comparatives[k]):
                comparatives[k] = r  # the first comparative: next year's own report
    findings: list[Row] = []

    def later(r: Row) -> float:
        """The figure as the next year's report states it, if it does."""
        c = comparatives.get((r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["scope"]))
        return c["value"] if c is not None and c["standard"] == r["standard"] else r["value"]

    def moved(r: Row) -> bool:
        return abs(later(r) - r["value"]) > 0.01 * max(abs(later(r)), abs(r["value"]))

    def add(check: str, r: Row, detail: str, why: str | None) -> None:
        findings.append({"check": check, "code": r["code"], "fiscal_year_end": r["fiscal_year_end"],
                         "period": r["period"], "metric": r["metric"], "detail": detail, "explained_by": why})

    by_year: dict[tuple[str, str, str, str], list[Row]] = {}
    for key, r in first.items():
        if key[4] == "ytd" and r["unit"] != "ratio":
            by_year.setdefault((key[0], key[1], key[3], key[5]), []).append(r)
    compared = {"ytd_order": 0, "printed_quarter": 0, "share": 0, "comparative": 0}
    restated_counts = {"over_0.1%": 0, "over_1%": 0}
    for (code, fye, metric, scope), series in sorted(by_year.items()):
        series.sort(key=lambda r: (int(r["months"]), ORDER.get(r["period"], 9)))
        odd = any("irregular_period" in r["flags"] for r in series)
        full = next((r for r in series if r["period"] == "FY"), None)
        for before, now in zip(series, series[1:]):
            other = before["standard"] != now["standard"]
            if metric == "revenue":
                compared["ytd_order"] += 1
                if before["value"] > now["value"] * (1 + pn.TOLERANCE):
                    # explained by a restatement only if the order holds in next year's figures
                    mended = (moved(before) or moved(now)) and later(before) <= later(now) * (1 + pn.TOLERANCE)
                    add("ytd_order", now, f"{before['period']} {before['value']:.0f} ({before['doc_id']}) is above "
                        f"{now['period']} {now['value']:.0f} ({now['doc_id']})",
                        "irregular_period" if odd else "standard_differs" if other else
                        "restated_by_next_year" if mended else None)
            printed = first.get((code, fye, now["period"], metric, "single", scope))
            if printed is not None and printed["doc_id"] == now["doc_id"] and \
                    int(now["months"]) - int(before["months"]) == int(printed["single_months"] or 0):
                compared["printed_quarter"] += 1
                gap = abs(printed["value"] - (now["value"] - before["value"]))
                tolerance = max(ROUNDING, pn.TOLERANCE * abs(now["value"]))
                implied = now["value"] - printed["value"]  # what the later report takes the earlier period to be
                if gap > tolerance:
                    between = any(before["filed_on"] < day <= now["filed_on"]
                                  for day in amended.get((code, fye, before["period"]), []))
                    add("printed_quarter", printed, f"printed {printed['value']:.0f}, but {now['value']:.0f} "
                        f"({now['doc_id']}) minus {before['value']:.0f} ({before['doc_id']}) is "
                        f"{now['value'] - before['value']:.0f}",
                        "irregular_period" if odd else "amended_between" if between else
                        "revised_within_year" if abs(later(before) - before["value"]) > tolerance
                        and abs(later(before) - implied) <= tolerance else None)
        for r in series:
            c = comparatives.get((code, fye, r["period"], metric, scope))
            if c is not None and r["period"] != "FY" and c["standard"] == r["standard"]:  # in-year figures only
                compared["comparative"] += 1
                gap = abs(c["value"] - r["value"]) / max(abs(c["value"]), abs(r["value"]), 1.0)
                restated_counts["over_0.1%"] += gap > 0.001
                restated_counts["over_1%"] += gap > 0.01
            if metric != "revenue" or full is None or r["period"] not in SHARE_BOUNDS or full["value"] <= 0:
                continue
            compared["share"] += 1
            share = r["value"] / full["value"]
            low, high = SHARE_BOUNDS[r["period"]]
            if not low <= share <= high:
                mended = (moved(r) or moved(full)) and later(full) > 0 and low <= later(r) / later(full) <= high
                why = "irregular_period" if odd else "standard_differs" if r["standard"] != full["standard"] else \
                    "restated_by_next_year" if mended else None
                add("share", r, f"{r['period']} is {share:.1%} of the year ({r['value']:.0f} of {full['value']:.0f}; "
                    f"{r['doc_id']}, {full['doc_id']})", why)
    for slot, ids in sorted(originals.items()):
        if len(ids) > 1:
            add("two_originals", {"code": slot[0], "fiscal_year_end": slot[1], "period": slot[2], "metric": ""},
                ", ".join(sorted(ids)), None)
    for slot, r in sorted(first_doc.items()):
        if int(r["amendment"]):
            add("original_missing", {**r, "metric": ""}, f"first held document is the amendment {r['doc_id']}", None)
    for doc_id, r in sorted(docs.items()):
        if dt.date.fromisoformat(r["filed_on"]).weekday() >= 5:
            add("weekend", {**r, "metric": ""}, f"{doc_id} is dated {r['filed_on']}", None)
    seen: set[tuple[str, str, str, str]] = set()
    for r in rows:
        if "statement_summary_differ" in r["flags"] and int(r["rel_year"]) == 0 and r["period"] != "FY":
            which = (r["doc_id"], r["metric"], r["basis"], r["scope"])
            if which not in seen:
                seen.add(which)
                add("sources_differ", r, f"{r['doc_id']}: statement and summary table differ", None)
    counts: dict[str, Any] = {"compared": compared, "comparatives_differing_from_the_original": restated_counts}
    for f in findings:
        cell = counts.setdefault(f["check"], {"explained": 0, "to_read": 0})
        cell["explained" if f["explained_by"] else "to_read"] += 1
    return {"counts": counts, "findings": findings, "operating_income": operating_income_matrix(rows)}


def operating_income_matrix(rows: list[Row]) -> dict[str, Any]:
    """Where an in-year report gives sales but no operating income, by
    company and cohort: {"by_cohort": {cohort: {period: {"reports", "with_operating_income"}}},
    "by_standard": {...}, "companies": {code: {cohort: "Q1 H1 Q3" as letters: + has it, - has not, . no report}}}.
    The research protocol prints this beside every result on profit: the gap is not at random."""
    have: dict[tuple[str, str, str], set[str]] = {}
    standard: dict[tuple[str, str, str], str] = {}
    for r in rows:
        if int(r["rel_year"]) == 0 and r["period"] in PERIODS.values() and r["basis"] == "ytd" and int(r["primary"]):
            slot = (r["code"], r["fiscal_year_end"], r["period"])
            have.setdefault(slot, set()).add(r["metric"])
            if r["metric"] == "revenue":
                standard[slot] = r["standard"]
    by_cohort: dict[str, dict[str, dict[str, int]]] = {}
    by_standard: dict[str, dict[str, int]] = {}
    companies: dict[str, dict[str, str]] = {}
    marks: dict[tuple[str, str], dict[str, str]] = {}
    for (code, fye, period), metrics in sorted(have.items()):
        if "revenue" not in metrics:
            continue
        y = str(cohort(fye))
        ok = "operating_income" in metrics
        cell = by_cohort.setdefault(y, {}).setdefault(period, {"reports": 0, "with_operating_income": 0})
        cell["reports"] += 1
        cell["with_operating_income"] += ok
        s = by_standard.setdefault(f"{standard.get((code, fye, period), '?')} {y}", {"reports": 0, "with_operating_income": 0})
        s["reports"] += 1
        s["with_operating_income"] += ok
        marks.setdefault((code, y), {})[period] = "+" if ok else "-"
    for (code, y), m in sorted(marks.items()):
        companies.setdefault(code, {})[y] = "".join(m.get(p, ".") for p in ("Q1", "H1", "Q3"))
    return {"by_cohort": by_cohort, "by_standard": dict(sorted(by_standard.items())), "companies": companies}


def due_day(end: str, period: str) -> str:
    """The last day a report on a period ending `end` is on time."""
    if period == "FY":
        d = dt.date.fromisoformat(add_months(day_after(end), 3))
    else:
        d = dt.date.fromisoformat(end) + dt.timedelta(days=DUE_DAYS[period])
    while d.weekday() >= 5:
        d += dt.timedelta(days=1)
    return d.isoformat()


def context_census(filings: Iterable[tuple[str, list[ps.Fact], dict[str, Any]]]) -> dict[str, Any]:
    """Which context names and period labels the held in-year reports use, by
    document type: how the VERIFY lines of this file are checked."""
    out: dict[str, Any] = {}
    for _, facts, meta in filings:
        t = out.setdefault(str(meta.get("doc_type")), {"documents": 0, "contexts": {}, "period_types": {}, "dei": {},
                                                       "units": {}})
        t["documents"] += 1
        for ctx in {f.context for f in facts if not f.element.startswith("jpdei_cor:")}:
            t["contexts"][ctx] = t["contexts"].get(ctx, 0) + 1
        for unit in {f.unit.strip() for f in facts if f.number() is not None and f.unit.strip()}:
            t["units"][unit] = t["units"].get(unit, 0) + 1
        dei = pn._dei(facts)
        for name in dei:
            t["dei"][name] = t["dei"].get(name, 0) + 1
        label = dei.get("TypeOfCurrentPeriodDEI", "(absent)")
        t["period_types"][label] = t["period_types"].get(label, 0) + 1
    for t in out.values():
        for k in ("contexts", "period_types", "dei", "units"):
            t[k] = dict(sorted(t[k].items(), key=lambda kv: (-kv[1], kv[0])))
    return dict(sorted(out.items()))


# -- files --------------------------------------------------------------------
def read_csv(path: Path) -> list[Row]:
    """facts.csv or panel.csv back as rows: numbers as numbers, flags as lists."""
    import csv
    out: list[Row] = []
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            row: Row = dict(r)
            for k in ("value", "ytd", "single", "first_ytd"):
                if k in row:
                    row[k] = float(row[k]) if row[k] != "" else None
            for k in ("months", "single_months", "amendment", "rel_year", "primary", "n_reports", "restated"):
                if k in row:
                    row[k] = int(row[k]) if row[k] != "" else None
            if "flags" in row:
                row["flags"] = row["flags"].split(";") if row["flags"] else []
            out.append(row)
    return out


def render(rows: list[Row], universe: dict[str, Any], report: dict[str, Any], *, synthetic: bool, generated_at: str,
           annual_manifest: dict[str, Any] | None = None, extra: dict[str, str] | None = None,
           notes: dict[str, Any] | None = None) -> dict[str, str]:
    """Every file of the in-year panel as text."""
    files = {
        "facts.csv": pn.to_csv(rows, FACT_COLUMNS),
        "panel.csv": pn.to_csv(build_panel(rows), PANEL_COLUMNS),
        "companies.csv": pn.to_csv(build_companies(rows, universe), COMPANY_COLUMNS),
        "run_report.json": json.dumps(report, ensure_ascii=False, indent=1) + "\n",
        "checks.json": json.dumps(consistency(rows), ensure_ascii=False, indent=1) + "\n",
        **(extra or {}),
    }
    own = [r for r in rows if int(r["rel_year"]) == 0]
    docs = {r["doc_id"]: r["doc_kind"] for r in rows}
    manifest = {
        "schema": SCHEMA, "parser": PARSER, "annual_parser": pn.PARSER, "synthetic": synthetic,
        "generated_at": generated_at, "as_of": report.get("today"),
        "source": ("SYNTHETIC: invented companies and numbers in the layout of the real files. Not data."
                   if synthetic else
                   "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan (PDL 1.0), "
                   "quarterly, half-year and annual reports. Processed by pipeline/inyear.py."),
        "annual_panel": {"facts_sha256": ((annual_manifest or {}).get("files", {}).get("facts.csv") or {}).get("sha256")},
        "counts": {"companies": len({r["code"] for r in rows}), "facts": len(rows),
                   "documents": {kind: sum(1 for k in docs.values() if k == kind)
                                 for kind in ("quarterly", "half_year", "annual")},
                   "company_years": len({(r["code"], r["fiscal_year_end"]) for r in own}),
                   "periods": {p: len({(r["code"], r["fiscal_year_end"]) for r in own if r["period"] == p})
                               for p in ("Q1", "H1", "Q3", "FY")}},
        "files": {name: {"sha256": hashlib.sha256(text.encode()).hexdigest(), "rows": max(text.count("\n") - 1, 0)}
                  for name, text in sorted(files.items())},
        **(notes or {}),
    }
    files["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=1) + "\n"
    return files


# -- the freeze ---------------------------------------------------------------
FROZEN = "FROZEN.json"
# What decides the panel's rows: the files that read a report, and the mappings.
PARSER_FILES = ("inyear.py", "panel.py", "parse.py", "history.py", "archive.py", "facts.py", "notes.py", "elements.yaml")
PANEL_FILES = ("facts.csv", "panel.csv", "companies.csv", "checks.json", "filings.json")


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def state(out: Path = OUT, code: Path | None = None) -> dict[str, Any]:
    """The hashes a freeze holds: the panel's files and the parser's."""
    code = code or Path(__file__).parent
    manifest = fs.read_json(out / "manifest.json", {})
    return {"panel": {name: _sha(out / name) for name in PANEL_FILES if (out / name).exists()},
            "parser": {name: _sha(code / name) for name in PARSER_FILES},
            "parser_version": PARSER, "annual_parser_version": pn.PARSER,
            "annual_facts_sha256": (manifest.get("annual_panel") or {}).get("facts_sha256"),
            "counts": manifest.get("counts")}


def freeze(out: Path = OUT, when: str = "", note: str = "", code: Path | None = None) -> dict[str, Any]:
    """Record the panel and the parser as they are (data/inyear/FROZEN.json).
    From then on `frozen_problems` reports any difference. A frozen panel is
    changed only by `deviate`: a numbered entry with its reason and who
    agreed, which is what the research protocol asks for (docs/NOWCAST.md,
    section 3 and A9): no parser fix prompted by a forecast error can pass
    unseen."""
    if (out / FROZEN).exists():
        raise ValueError(f"{out / FROZEN} exists: a frozen panel changes only through a listed deviation")
    record = {"schema": "tokyo-comps/inyear-freeze@1", "frozen_at": when, "note": note, **state(out, code),
              "deviations": []}
    fs.write_json(out / FROZEN, record)
    return record


def deviate(out: Path, when: str, reason: str, agreed_with: str, code: Path | None = None) -> dict[str, Any]:
    """Add a deviation to a frozen panel: the present state becomes the valid
    one, the one before stays on record."""
    record = fs.read_json(out / FROZEN, None)
    if record is None:
        raise ValueError(f"no {out / FROZEN}: nothing is frozen")
    if len(reason.strip()) < 30 or not agreed_with.strip():
        raise ValueError("a deviation needs its reason in a full sentence and the name of who agreed to it")
    now = state(out, code)
    last = record["deviations"][-1] if record["deviations"] else record
    changed = sorted(f"{part}/{name}" for part in ("panel", "parser")
                     for name in {*now[part], *last[part]} if now[part].get(name) != last[part].get(name))
    if not changed:
        raise ValueError("nothing differs from the frozen state: no deviation to record")
    record["deviations"].append({"n": len(record["deviations"]) + 1, "at": when, "reason": reason.strip(),
                                 "agreed_with": agreed_with.strip(), "changed": changed, **now})
    fs.write_json(out / FROZEN, record)
    return record


def frozen_problems(out: Path = OUT, code: Path | None = None) -> list[str] | None:
    """None if the panel is not frozen; else what differs from the frozen
    state (or from its last listed deviation): an empty list is good."""
    record = fs.read_json(out / FROZEN, None)
    if record is None:
        return None
    last = record["deviations"][-1] if record["deviations"] else record
    now = state(out, code)
    return sorted(f"{part}/{name} differs from the frozen state" for part in ("panel", "parser")
                  for name in {*now[part], *last[part]} if now[part].get(name) != last[part].get(name))


def archive_of(out: Path = OUT) -> ar.Archive:
    return ar.Archive(out, keep=keep)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--annual", default=str(ANNUAL), help="the annual panel's folder (its facts.csv gives the FY rows)")
    ap.add_argument("--check", action="store_true", help="write nothing, exit 1 if the files would change")
    ap.add_argument("--contexts", action="store_true", help="print which context names the held reports use")
    ap.add_argument("--checks", action="store_true", help="print the panel's checks against itself (checks.json)")
    ap.add_argument("--years", type=float, default=10.0)
    ap.add_argument("--freeze", metavar="NOTE", help="record the panel and the parser as they are (FROZEN.json)")
    ap.add_argument("--deviate", nargs=2, metavar=("REASON", "AGREED_WITH"),
                    help="a frozen panel was changed on purpose: list the change with its reason and who agreed")
    ap.add_argument("--frozen", action="store_true", help="exit 1 if panel or parser differ from the frozen state")
    args = ap.parse_args(argv)
    out, annual_dir = Path(args.out), Path(args.annual)
    archive = archive_of(out)
    if args.contexts:
        print(json.dumps(context_census(archive.filings()), ensure_ascii=False, indent=1))
        return 0
    stamp = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    if args.freeze is not None or args.deviate or args.frozen:
        try:
            if args.freeze is not None:
                freeze(out, stamp, args.freeze)
                print(f"frozen: {out / FROZEN}")
            elif args.deviate:
                made = deviate(out, stamp, *args.deviate)["deviations"][-1]
                print(f"deviation {made['n']}: {', '.join(made['changed'])}")
        except ValueError as e:
            print(f"error: {e}", file=sys.stderr)
            return 1
        problems_ = frozen_problems(out)
        if problems_ is None:
            print("the panel is not frozen")
            return 1
        print("\n".join(problems_) if problems_ else "panel and parser are as frozen")
        return 1 if problems_ else 0
    if args.checks:
        got = fs.read_json(out / "checks.json", None)
        if got is None:
            print(f"no {out / 'checks.json'}: run `python -m pipeline.inyear` first", file=sys.stderr)
            return 1
        print(json.dumps(got["counts"], ensure_ascii=False, indent=1))
        to_read = [f for f in got["findings"] if not f["explained_by"]]
        for f in to_read:
            print(f"- {f['check']} {f['code']} {f['fiscal_year_end']} {f['period']} {f['metric']}: {f['detail']}")
        return 0
    universe = ar.wide_universe(DATA)
    problems: list[dict[str, str]] = []
    annual = pn.read_csv(annual_dir / "facts.csv")
    rows = build_facts(archive.filings(), annual, problems=problems)
    old = fs.read_json(out / "manifest.json", {})
    # the day the panel stands on (EDINET's day, Japanese time): kept from the files so that a check rebuilds the same
    today = dt.date.fromisoformat(old["as_of"]) if old.get("as_of") else dt.datetime.now(ed.JST).date()
    annual_manifest = fs.read_json(annual_dir / "manifest.json", {})

    def files_for(stamp: str, day: dt.date) -> dict[str, str]:
        return render(rows, universe, coverage(rows, archive.index, universe, day, args.years), synthetic=False,
                      generated_at=stamp, annual_manifest=annual_manifest, notes={"unreadable": problems})

    files = files_for(old.get("generated_at", ""), today)
    if pn.differences({k: v for k, v in files.items() if k not in ("manifest.json", "run_report.json")}, out) or not old:
        # (run_report.json depends on the day; it is rewritten only when the facts change)
        now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
        files = files_for(now.isoformat().replace("+00:00", "Z"), now.astimezone(ed.JST).date())
    changed = pn.differences(files, out)
    if args.check:
        print("data/inyear matches a rebuild from the held reports" if not changed else
              f"a rebuild changes {', '.join(changed)}: run `python -m pipeline.inyear`")
        return 1 if changed else 0
    pn.write(files, out)
    counts = json.loads(files["manifest.json"])["counts"]
    print(f"in-year panel: {counts['companies']} companies, {counts['documents']} documents, {counts['facts']} facts"
          + (f"; {len(problems)} reports unreadable" if problems else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
