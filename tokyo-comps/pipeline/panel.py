"""The long panel: every value every annual report states, with where and when.

`pipeline/history.py` reads the five-year table of ONE filing per company and
keeps the newest view. A forecast that is tested on the past needs more than
that: what was known on a given day. So this module keeps every reported value
of every filing we hold, each with its document, element, context and filing
date, and nothing is ever overwritten:

    data/history/facts.csv       one row per (document, year, metric, source)
    data/history/panel.csv       the newest view per company x year x metric
    data/history/companies.csv   who is in it
    data/history/manifest.json   counts, checksums, synthetic or real

    python -m pipeline.panel                 # data/history/filings + data/facts -> the files above
    python -m pipeline.panel --check         # write nothing, exit 1 if they would change

It adds no second parser. The five-year table is read by
`history.read_filing`, the income statement by the reader of `parse.py` with
the mappings of `elements.yaml`; this file only lays their answers out as
rows and says which row speaks for a year.

Two sources per filing:
- `summary`: the five-year table (主要な経営指標等の推移). Five years of sales,
  profit, equity and assets under one definition. It carries no operating
  income except for the few companies that add a row of their own.
- `statement`: the income statement, this year and last year. The only place
  with operating income for most companies, so the operating margin has as
  many years as we hold filings, plus one.

"As known on day D" (`as_of`): take the rows of filings submitted on or before
D, and for each company, year and metric the row of the filing about the
latest fiscal year (then the later submission, an amendment after its
original). A restatement is therefore visible only from the day it was filed.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import re
import sys
from collections.abc import Iterable, Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

from . import facts as fs
from . import history as hi
from . import parse as ps

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "history"
SCHEMA = "tokyo-comps/panel@1"
PARSER = 3  # raise when the same filings would give different rows

FACT_COLUMNS = ["code", "fiscal_year_end", "metric", "value", "unit", "scope", "standard", "doc_id",
                "doc_type", "filed_on", "doc_fiscal_year_end", "rel_year", "source", "primary",
                "element", "context", "period_months", "flags"]
PANEL_COLUMNS = ["code", "fiscal_year_end", "metric", "value", "unit", "scope", "standard", "doc_id",
                 "filed_on", "source", "element", "context", "n_reports", "first_value", "first_filed_on",
                 "restated", "standard_change", "break_before", "flags"]
COMPANY_COLUMNS = ["code", "edinet_code", "name_en", "name_ja", "sector", "sector_en", "sector_ja",
                   "fye_month", "standard_latest", "first_fye", "last_fye", "listed_from", "n_docs"]

# history.py's names -> the panel's (comps.json says "revenue" too)
SUMMARY_METRICS = {"sales": "revenue", "operating_income": "operating_income", "net_income": "net_income",
                   "equity": "equity", "net_assets": "net_assets", "total_assets": "total_assets",
                   "operating_cash_flow": "op_cash_flow", "roe": "roe", "eps": "eps", "bps": "bps",
                   "equity_ratio": "equity_ratio"}
# Rows of the five-year table that history.py has no use for.
EXTRA = {
    "ordinary_income": re.compile(r"^OrdinaryIncome(Loss)?$"),
    "pretax_income": re.compile(r"^(Profit|Income)(Loss)?Before(Income)?Tax(es)?\w*$"),
}
# The parent company's own table calls its profit by a shorter name.
PARENT_EXTRA = {"net_income": re.compile(r"^(NetIncome|Profit)(Loss)?$")}
EMPLOYEES = re.compile(r"^NumberOfEmployees$")
STATEMENT_METRICS = ("revenue", "operating_income", "net_income")
UNITS = {"roe": "ratio", "equity_ratio": "ratio", "operating_margin": "ratio", "eps": "JPY_per_share",
         "bps": "JPY_per_share", "employees": "persons"}
# Which source speaks for a year when a filing has both. The five-year table
# first: its five columns share one definition, which a series needs. Operating
# income lives in the statement.
STATEMENT_FIRST = {"operating_income", "operating_margin"}
MEMBER = "_NonConsolidatedMember"
CONTEXT = re.compile(r"^(?:CurrentYear|Prior(\d)Year)(Duration|Instant)$")
TOLERANCE = 0.001  # as history.merge_filings: a restatement is a change of more than 0.1%

Row = dict[str, Any]


# -- one filing ---------------------------------------------------------------
def standard_of_element(element: str, doc_standard: str) -> str:
    prefix, local = element.split(":", 1) if ":" in element else ("", element)
    if prefix == "jpigp_cor" or "IFRS" in local:
        return "IFRS"
    if "USGAAP" in local:
        return "USGAAP"
    if prefix == "jppfs_cor":
        return "JGAAP"
    return doc_standard


def _dei(facts: list[ps.Fact]) -> dict[str, str]:
    return {f.local: f.raw.strip() for f in facts if f.element.startswith("jpdei_cor:") and f.raw.strip()}


def fiscal_year_end(facts: list[ps.Fact], meta: dict[str, Any]) -> str | None:
    """The filing's own year end: stated inside it, else from EDINET's list.
    Amendments come without one in the list."""
    end = _dei(facts).get("CurrentFiscalYearEndDateDEI") or meta.get("period_end")
    try:
        return dt.date.fromisoformat(str(end)).isoformat()
    except ValueError:
        return None


def _scoped(facts: list[ps.Fact], member: str) -> list[ps.Fact]:
    """The parent company's own table as if it were the group's, so that the
    one reader serves both."""
    return [f if f.element.startswith("jpdei_cor:") else replace(f, context=f.context[: -len(member)])
            for f in facts if f.element.startswith("jpdei_cor:") or f.context.endswith(member)]


def _row(metric: str, value: float, k: int, standard: str, source: str, element: str, context: str,
         flags: Iterable[str] = (), months: int | None = None) -> Row:
    return {"metric": metric, "value": value, "unit": UNITS.get(metric, "JPY"), "standard": standard,
            "rel_year": k, "source": source, "element": element, "context": context,
            "period_months": months, "flags": sorted(set(flags))}


def _summary_rows(facts: list[ps.Fact], meta: dict[str, Any], member: str) -> list[Row]:
    read = hi.read_filing(facts, meta)
    where: dict[tuple[str, str], ps.Fact] = {}
    for f in facts:
        if f.number() is not None:
            where.setdefault((f.element, f.context), f)
    out: list[Row] = []
    for r in read["rows"]:
        k, std = r["back"], r["standard"]
        base = "CurrentYear" if k == 0 else f"Prior{k}Year"
        for theirs, metric in SUMMARY_METRICS.items():
            if r.get(theirs) is None:
                continue
            element = read["elements"].get(std, {}).get(theirs)
            flags: list[str] = []
            if element is None:  # history.owners_equity: ratio x total assets
                element, fact, flags = "equity_ratio * total_assets", None, ["derived_from_ratio"]
                context = base + "Instant" + member
            else:
                fact = where.get((element, base + "Duration")) or where.get((element, base + "Instant"))
                context = (fact.context if fact else base + "Duration") + member
            source = "summary" if hi.SUFFIX.search(element) or fact is None else "statement"
            if fact is not None and fact.unit.strip() in ps.UNIT_SCALE and fact.unit.strip() != "円":
                flags.append("unit_scaled")
            out.append(_row(metric, r[theirs], k, std, source, element, context, flags, r.get("months")))
    # rows of the table that history.py doesn't read
    seen: set[tuple[str, int, str]] = set()
    name: str | None
    for f in facts:
        ctx, value = CONTEXT.match(f.context), f.number()
        if not ctx or value is None:
            continue
        k = int(ctx[1] or 0)
        suffix = hi.SUFFIX.search(f.local)
        if suffix:
            base_name, std = hi.standard_of(f.local[: suffix.start()])
            names = {**EXTRA, **PARENT_EXTRA} if member else EXTRA
            name = next((m for m, rx in names.items() if rx.match(base_name)), None)
        elif EMPLOYEES.match(f.local) and f.element.startswith("jpcrp_cor:"):
            name, std = "employees", ""
        else:
            continue
        if name is None or (name, k, std) in seen:
            continue
        seen.add((name, k, std))
        flags = ["unit_scaled"] if f.unit.strip() in ps.UNIT_SCALE and f.unit.strip() != "円" else []
        out.append(_row(name, value, k, std, "summary", f.element, f.context + member, flags))
    return out


def _statement_rows(idx: ps.FactIndex, cfg: dict[str, Any], code: str, doc_standard: str,
                    columns: Iterable[tuple[str, int]] = (("CurrentYear", 0), ("Prior1Year", 1))) -> tuple[list[Row], str]:
    """The income statement's rows. `columns` = (context name without
    Duration/Instant, years back); the in-year panel reads other columns
    (year to date, one quarter) with the same mappings."""
    out: list[Row] = []
    suffix = ""
    for year, k in columns:
        reader = ps._Reader(idx, cfg, code, doc_standard, year)
        suffix = reader.suffix
        got: dict[str, Row] = {}
        for metric in STATEMENT_METRICS:
            cand = reader.pick(metric, cfg["metrics"][metric])
            amount = reader.found.get(metric)
            if amount is None or any(hi.SUFFIX.search(s.element) for s in amount.sources):
                continue  # the mapping fell back to the five-year table: that is the summary's row
            flags = []
            if len(amount.sources) > 1:
                flags.append("summed")
            elif isinstance(cand, str) and cand.startswith("re:"):
                flags.append("via_pattern")
            first = amount.sources[0]
            got[metric] = _row(metric, amount.value, k, standard_of_element(first.element, doc_standard),
                               "statement", amount.describe(), first.context, flags)
        out += got.values()
    return out, suffix


REVENUE_LIKE = re.compile(r"Revenue|Sales")
NOT_REVENUE = re.compile(r"Cost|Expense|Proceeds|Payments|Gain|Loss|Segment|Customers|Summary|KeyFinancialData|"
                         r"Receivable|Promotion|Tax|Shares|Investment")


def _reconcile_revenue(rows: list[tuple[str, Row]], facts: list[ps.Fact], doc_standard: str) -> None:
    """Make the statement's sales the company's own total, then add the margin.

    The mappings of elements.yaml were written for the newest filing of 24
    companies. On ten years of 136 they sometimes find a part of the sales
    (Sony before 2026: goods without financial services) or nothing (an
    element named Revenue2IFRS; a telecom statement with two revenue lines).
    The five-year table states the total the company itself uses. So where
    the statement's sales are missing or differ from the table's for the same
    year and standard, the statement line with exactly the table's amount is
    taken instead, if there is one. The margin is operating income over
    those sales; if no statement line gives the total, over the table's
    sales of the same filing, and the row says so."""
    table = {(scope, r["rel_year"], r["standard"]): r for scope, r in rows
             if r["source"] == "summary" and r["metric"] == "revenue"}
    stated = {(scope, r["rel_year"], r["standard"], r["metric"]): r for scope, r in rows if r["source"] == "statement"}
    for (scope, k, std, metric), profit in sorted(stated.items()):
        if metric != "operating_income":
            continue
        total, sales = table.get((scope, k, std)), stated.get((scope, k, std, "revenue"))
        if total is not None and (sales is None or differs(sales["value"], total["value"])):
            context = profit["context"]
            same = [f for f in facts if f.context == context and (v := f.number()) is not None
                    and not differs(v, total["value"]) and REVENUE_LIKE.search(f.local) and not NOT_REVENUE.search(f.local)
                    and standard_of_element(f.element, doc_standard) == std]
            same.sort(key=lambda f: (not f.element.split(":", 1)[0].endswith("_cor"), len(f.local), f.element))
            if same:
                found = _row("revenue", float(same[0].number() or 0.0), k, std, "statement", same[0].element, context,
                             ["revenue_matched_to_table"])
                if sales is not None:
                    rows.remove((scope, sales))
                rows.append((scope, found))
                sales = found
        if sales is not None and (total is None or not differs(sales["value"], total["value"])):
            margin = _margin(profit, sales)
        else:
            margin = _margin(profit, total)
            if margin:
                margin["source"] = "statement"
                margin["element"] = "operating_income / revenue (five-year table)"
                margin["flags"] = sorted({*margin["flags"], "margin_on_table_revenue"})
        if margin:
            rows.append((scope, margin))


def _margin(profit: Row | None, sales: Row | None) -> Row | None:
    """Operating income over sales of the SAME filing and source, so that a
    restatement can never put a new profit over old sales."""
    if not profit or not sales or sales["value"] <= 0 or profit["standard"] != sales["standard"]:
        return None
    return _row("operating_margin", profit["value"] / sales["value"], profit["rel_year"], profit["standard"],
                profit["source"], "operating_income / revenue", profit["context"],
                {*profit["flags"], *sales["flags"]}, profit["period_months"])


def filing_rows(code: str, facts: list[ps.Fact], meta: dict[str, Any], cfg: dict[str, Any]) -> list[Row]:
    """Every panel row one filing gives. `meta` is the filing's entry in
    EDINET's list (doc_id, doc_type, filing_date, period_end)."""
    end = fiscal_year_end(facts, meta)
    if end is None:
        raise ValueError(f"{meta.get('doc_id')}: no fiscal year end in the filing or in EDINET's list")
    meta = {**meta, "period_end": end}
    idx = ps.FactIndex(facts)
    doc_standard = ps.detect_accounting(idx, cfg)
    rows: list[tuple[str, Row]] = []
    statement, suffix = _statement_rows(idx, cfg, code, doc_standard)
    rows += [("nonconsolidated" if suffix else "consolidated", r) for r in statement]
    group = _summary_rows(facts, meta, "")
    rows += [("consolidated", r) for r in group]
    if not any(r["metric"] == "revenue" for r in group):
        # a company without subsidiaries has only its own table
        rows += [("nonconsolidated", r) for r in _summary_rows(_scoped(facts, MEMBER), meta, MEMBER)]
    _reconcile_revenue(rows, facts, doc_standard)
    # the margin of the five-year table, where a company prints operating income there
    by_key = {(scope, r["rel_year"], r["standard"], r["metric"]): r for scope, r in rows if r["source"] == "summary"}
    for (scope, k, std, metric), r in list(by_key.items()):
        if metric == "operating_income":
            margin = _margin(r, by_key.get((scope, k, std, "revenue")))
            if margin:
                rows.append((scope, margin))

    out: list[Row] = []
    for scope, r in rows:
        std = r["standard"] or doc_standard
        flags = list(r["flags"])
        months = r["period_months"]
        if months is not None and months != 12:
            flags.append("irregular_period")
        out.append({
            "code": code, "fiscal_year_end": hi.years_back(end, r["rel_year"]), "metric": r["metric"],
            "value": r["value"], "unit": r["unit"], "scope": scope, "standard": std,
            "doc_id": meta["doc_id"], "doc_type": str(meta.get("doc_type") or "120"),
            "filed_on": meta["filing_date"], "doc_fiscal_year_end": end, "rel_year": r["rel_year"],
            "source": r["source"], "primary": 0, "element": r["element"], "context": r["context"],
            "period_months": months, "flags": sorted(set(flags)), "_doc_standard": doc_standard,
        })
    _mark_differences(out)
    _mark_other_standard(out)
    _mark_suspect_periods(out)
    _mark_primary(out)
    return out


def _mark_differences(rows: list[Row]) -> None:
    """The same year, metric and standard twice in one filing with different
    numbers: the statement and the table don't mean the same thing."""
    groups: dict[tuple[Any, ...], list[Row]] = {}
    for r in rows:
        groups.setdefault((r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r.get("basis")), []).append(r)
    for group in groups.values():
        if len(group) > 1 and any(differs(group[0]["value"], r["value"], r["metric"]) for r in group[1:]):
            for r in group:
                r["flags"] = sorted({*r["flags"], "statement_summary_differ"})


def _mark_other_standard(rows: list[Row]) -> None:
    """In the year a company moves to IFRS its report states last year twice.
    The row under the standard the report is NOT written in is marked, so a
    reader of one source never takes the old statement for the new."""
    own = {(r["fiscal_year_end"], r["metric"], r["scope"], r["source"], r.get("basis")) for r in rows
           if r["standard"] == r["_doc_standard"]}
    for r in rows:
        if r["standard"] != r["_doc_standard"] and \
                (r["fiscal_year_end"], r["metric"], r["scope"], r["source"], r.get("basis")) in own:
            r["flags"] = sorted({*r["flags"], "other_standard"})


def _mark_suspect_periods(rows: list[Row]) -> None:
    """EDINET's files date only this year and last year. An older column of
    the five-year table whose sales are under 60% or over 170% of BOTH its
    neighbours in the same table is more likely a part-year (a company formed
    by a carve-out, a moved year end before we hold reports) than a business
    that halved and doubled back. Marked `suspect_period`; nothing is dropped,
    and a year whose length is known is never marked."""
    tables: dict[tuple[str, str], list[Row]] = {}
    for r in rows:
        if r["metric"] == "revenue" and r["source"] == "summary":
            tables.setdefault((r["scope"], r["standard"]), []).append(r)
    suspects = set()
    for table in tables.values():
        table.sort(key=lambda r: r["fiscal_year_end"])
        for before, row, after in zip(table, table[1:], table[2:]):
            if row["period_months"] is not None or min(before["value"], row["value"], after["value"]) <= 0:
                continue
            low = row["value"] < 0.6 * min(before["value"], after["value"])
            high = row["value"] > 1.7 * max(before["value"], after["value"])
            if low or high:
                suspects.add(row["fiscal_year_end"])
    for r in rows:
        if r["fiscal_year_end"] in suspects and r["period_months"] is None:
            r["flags"] = sorted({*r["flags"], "suspect_period"})


def _mark_primary(rows: list[Row]) -> None:
    """One row per (year, metric, scope) speaks for the filing: under the
    filing's own standard if it states the year that way, then by source."""
    groups: dict[tuple[Any, ...], list[Row]] = {}
    for r in rows:
        groups.setdefault((r["fiscal_year_end"], r["metric"], r["scope"], r.get("basis")), []).append(r)
    for (_, metric, _, _), group in groups.items():
        order = ["statement", "summary"] if metric in STATEMENT_FIRST else ["summary", "statement"]
        best = min(group, key=lambda r: (r["standard"] != r["_doc_standard"], "derived_from_ratio" in r["flags"],
                                         order.index(r["source"]), r["element"]))
        best["primary"] = 1


def differs(a: float, b: float, metric: str = "") -> bool:
    if UNITS.get(metric) == "ratio":
        return abs(a - b) > 0.0005
    return abs(a - b) > TOLERANCE * max(abs(a), abs(b))


# -- all filings --------------------------------------------------------------
def vintage(r: Row) -> tuple[str, str, str, str]:
    """Later = knows more. The filing about the latest fiscal year, then the
    later submission, then an amendment (130) over an original (120)."""
    return (r["doc_fiscal_year_end"], r["filed_on"], r["doc_type"], r["doc_id"])


def align_year_ends(rows: list[Row]) -> None:
    """A prior column's year end is counted back from the filing's own, twelve
    months a column, which is wrong after a company moved its year end (a
    six-month year puts every older column half a year off). The company's
    filings state their own year ends, and those form a chain: the column k
    back is the k-th link before the filing's, as far as the chain goes
    without a hole, and twelve months a step from there."""
    stated: dict[str, list[str]] = {}
    for r in rows:
        stated.setdefault(r["code"], [])
        if r["doc_fiscal_year_end"] not in stated[r["code"]]:
            stated[r["code"]].append(r["doc_fiscal_year_end"])
    for chain in stated.values():
        chain.sort()
    cache: dict[tuple[str, str, int], str] = {}
    for r in rows:
        k = r["rel_year"]
        if k == 0:
            continue
        key = (r["code"], r["doc_fiscal_year_end"], k)
        if key not in cache:
            end = r["doc_fiscal_year_end"]
            for _ in range(k):
                earlier = [e for e in stated[r["code"]] if e < end
                           and (dt.date.fromisoformat(end) - dt.date.fromisoformat(e)).days <= 550]
                end = earlier[-1] if earlier else hi.years_back(end, 1)
            cache[key] = end
        if cache[key] != r["fiscal_year_end"]:
            r["fiscal_year_end"] = cache[key]
            r["flags"] = sorted({*r["flags"], "fye_aligned"})


def spread_period_lengths(rows: list[Row]) -> None:
    """EDINET's CSV dates this year and last year only. A short year's own
    report states its length, so every other row about that year takes it
    from there (no leak: that report is the first to speak of the year)."""
    known: dict[tuple[str, str], int] = {}
    for r in rows:
        if r["period_months"] is not None:
            known.setdefault((r["code"], r["fiscal_year_end"]), r["period_months"])
    for r in rows:
        months = known.get((r["code"], r["fiscal_year_end"]))
        if months is not None and r["period_months"] is None:
            r["period_months"] = months
        if months is not None and months != 12:
            r["flags"] = sorted({*r["flags"], "irregular_period"})


# The first year under a new revenue standard, by the date it had to be applied from.
# IFRS 15 (years starting on or after 1 January 2018) is marked for information only:
# on the real panel it doubled the reported revenue of two trading houses (principal
# or agent) and left most companies where they were. Whether such a pair is scored is
# the research protocol's decision, not this file's; nothing here drops it.
REVENUE_RULES = {"JGAAP": ("asbj29_first_year", hi.REVENUE_STANDARD), "IFRS": ("ifrs15_first_year", "2018-01-01")}


def mark_revenue_standard(rows: list[Row]) -> None:
    """ASBJ Statement No. 29: the first Japanese GAAP year that starts on or
    after 1 April 2021 is not comparable with the year before (see history.py).
    IFRS 15: see REVENUE_RULES."""
    for r in rows:
        if r["metric"] not in ("revenue", "operating_margin") or r["standard"] not in REVENUE_RULES:
            continue
        flag, since = REVENUE_RULES[r["standard"]]
        start = (dt.date.fromisoformat(hi.years_back(r["fiscal_year_end"], 1)) + dt.timedelta(days=1)).isoformat()
        before = hi.years_back(start, 1)
        if before < since <= start:
            r["flags"] = sorted({*r["flags"], flag})


def build_facts(filings: Iterable[tuple[str, list[ps.Fact], dict[str, Any]]], cfg: dict[str, Any] | None = None,
                problems: list[dict[str, str]] | None = None) -> list[Row]:
    """`filings` = (code, facts, meta) for every filing held. A filing that
    can't be read is left out and named in `problems`."""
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
            problems.append({"code": code, "doc_id": meta["doc_id"], "problem": "no panel rows in the filing"})
        for extra in meta.get("flags", []):
            for r in got:
                r["flags"] = sorted({*r["flags"], extra})
        rows += got
    align_year_ends(rows)
    spread_period_lengths(rows)
    mark_revenue_standard(rows)
    for r in rows:
        r.pop("_doc_standard", None)
    rows.sort(key=lambda r: (r["code"], r["fiscal_year_end"], r["metric"], r["scope"], *vintage(r),
                             r["source"], r["standard"], r["element"]))
    return rows


def as_of(rows: Iterable[Row], day: str | None = None,
          source: str | None = None) -> dict[tuple[str, str, str, str], Row]:
    """What was known on `day` (ISO date; None = everything held):
    {(code, fiscal_year_end, metric, scope): row}.

    Without `source` this is the figure the panel shows: of each filing the
    row that speaks for it (`primary`: the five-year table for sales, the
    statement for operating income). With source="statement" or "summary" it
    is the newest figure from that place only, under the filing's own
    standard where it states the year twice. The research protocol reads
    the statement's sales for one of its targets, which the default hides
    wherever the table speaks."""
    best: dict[tuple[str, str, str, str], Row] = {}
    for r in rows:
        if day is not None and r["filed_on"] > day:
            continue
        if source is None and not int(r["primary"]):
            continue
        if source is not None and (r["source"] != source or "other_standard" in r["flags"]):
            continue
        key = (r["code"], r["fiscal_year_end"], r["metric"], r["scope"])
        if key not in best or vintage(r) > vintage(best[key]):
            best[key] = r
    return best


def build_panel(rows: list[Row]) -> list[Row]:
    """The newest view, one row per company, year and metric, with what
    changed on the way and whether the step from the year before can be
    trusted. Not for backtests: it knows every later restatement."""
    reports: dict[tuple[str, str, str, str], list[Row]] = {}
    for r in rows:
        if int(r["primary"]):
            reports.setdefault((r["code"], r["fiscal_year_end"], r["metric"], r["scope"]), []).append(r)
    group_scope = {(c, m) for (c, _, m, s) in reports if s == "consolidated"}
    latest: dict[tuple[str, str], list[tuple[str, Row, list[Row]]]] = {}
    for (code, year, metric, scope), seen in sorted(reports.items()):
        if scope != "consolidated" and (code, metric) in group_scope:
            continue
        seen.sort(key=vintage)
        latest.setdefault((code, metric), []).append((year, seen[-1], seen))
    out: list[Row] = []
    for (code, metric), years in latest.items():
        before: tuple[str, Row, list[Row]] | None = None
        for year, now, seen in years:
            first = min(seen, key=lambda r: (r["filed_on"], r["doc_type"], r["doc_id"]))
            restated = any(differs(r["value"], now["value"], metric) for r in seen)
            breaks: list[str] = []
            if before is not None:
                last_year, was, was_seen = before
                if was["standard"] != now["standard"]:
                    breaks.append("standard_change")
                if hi.years_back(year, 1) != last_year:
                    breaks.append("missing_year")
                if any(r["period_months"] not in (None, "", 12, "12") for r in (was, now)):
                    breaks.append("irregular_period")
                if "asbj29_first_year" in now["flags"]:
                    breaks.append("revenue_standard_2021")
                if vintage(was) < vintage(now) and restated and not any(r["doc_id"] == now["doc_id"] for r in was_seen):
                    # the year before comes from an older filing, which showed this year differently
                    breaks.append("restated_boundary")
            out.append({
                "code": code, "fiscal_year_end": year, "metric": metric, "value": now["value"],
                "unit": now["unit"], "scope": now["scope"], "standard": now["standard"], "doc_id": now["doc_id"],
                "filed_on": now["filed_on"], "source": now["source"], "element": now["element"],
                "context": now["context"], "n_reports": len({r["doc_id"] for r in seen}),
                "first_value": first["value"], "first_filed_on": first["filed_on"], "restated": int(restated),
                "standard_change": int("standard_change" in breaks), "break_before": breaks, "flags": now["flags"],
            })
            before = (year, now, seen)
    out.sort(key=lambda r: (r["code"], r["fiscal_year_end"], r["metric"]))
    return out


def build_companies(rows: list[Row], universe: dict[str, Any], filers: dict[str, dict[str, Any]]) -> list[Row]:
    """`filers` = {code: {edinet_code, ...}} as EDINET's lists named them."""
    out = []
    for sector, sec in universe["sectors"].items():
        for code, meta in sec["companies"].items():
            mine = [r for r in rows if r["code"] == code]
            docs = sorted({(r["doc_fiscal_year_end"], r["filed_on"], r["doc_id"], r["doc_type"]) for r in mine})
            years = sorted({r["fiscal_year_end"] for r in mine if r["metric"] == "revenue"})
            newest = max(mine, key=vintage) if mine else None
            standards = {r["doc_id"]: r["standard"] for r in mine if r["rel_year"] == 0 and int(r["primary"])
                         and r["metric"] == "revenue"}
            out.append({
                "code": code, "edinet_code": (filers.get(code) or {}).get("edinet_code") or "",
                "name_en": meta["name_en"], "name_ja": meta["name_ja"], "sector": sector,
                "sector_en": sec["name_en"], "sector_ja": sec["name_ja"],
                "fye_month": int(newest["doc_fiscal_year_end"][5:7]) if newest else "",
                "standard_latest": standards.get(newest["doc_id"], "") if newest else "",
                "first_fye": years[0] if years else "", "last_fye": years[-1] if years else "",
                "listed_from": min((d[1] for d in docs), default=""), "n_docs": len(docs),
            })
    out.sort(key=lambda r: r["code"])
    return out


# -- files --------------------------------------------------------------------
def _cell(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, list):
        return ";".join(v)
    if isinstance(v, float):
        return str(int(v)) if v == int(v) and abs(v) < 1e17 else repr(v)
    return str(v)


def to_csv(rows: Iterable[Row], columns: list[str]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(columns)
    for r in rows:
        w.writerow([_cell(r.get(c)) for c in columns])
    return buf.getvalue()


def read_csv(path: Path) -> list[Row]:
    """A panel file back as rows: numbers as numbers, flags as lists."""
    out: list[Row] = []
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            row: Row = dict(r)
            for k in ("value", "first_value"):
                if k in row:
                    row[k] = float(row[k])
            for k in ("rel_year", "primary", "n_reports", "restated", "standard_change"):
                if k in row:
                    row[k] = int(row[k])
            if "period_months" in row:
                row["period_months"] = int(row["period_months"]) if row["period_months"] else None
            for k in ("flags", "break_before"):
                if k in row:
                    row[k] = row[k].split(";") if row[k] else []
            out.append(row)
    return out


def render(rows: list[Row], universe: dict[str, Any], filers: dict[str, dict[str, Any]], *, synthetic: bool,
           generated_at: str, extra: dict[str, str] | None = None,
           notes: dict[str, Any] | None = None) -> dict[str, str]:
    """Every file of the panel as text. `extra` = files made elsewhere (prices)
    that the manifest should vouch for too."""
    files = {
        "facts.csv": to_csv(rows, FACT_COLUMNS),
        "panel.csv": to_csv(build_panel(rows), PANEL_COLUMNS),
        "companies.csv": to_csv(build_companies(rows, universe, filers), COMPANY_COLUMNS),
        **(extra or {}),
    }
    docs = {r["doc_id"] for r in rows}
    manifest = {
        "schema": SCHEMA, "parser": PARSER, "synthetic": synthetic, "generated_at": generated_at,
        "source": ("SYNTHETIC: invented companies and numbers in the layout of the real files. Not data."
                   if synthetic else
                   "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan (PDL 1.0), "
                   "annual reports. Processed by pipeline/panel.py."),
        "counts": {"companies": len({r["code"] for r in rows}), "filings": len(docs), "facts": len(rows),
                   "fiscal_years": len({(r["code"], r["fiscal_year_end"]) for r in rows})},
        "files": {name: {"sha256": hashlib.sha256(text.encode()).hexdigest(), "rows": max(text.count("\n") - 1, 0)}
                  for name, text in sorted(files.items())},
        **(notes or {}),
    }
    files["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=1) + "\n"
    return files


def write(files: dict[str, str], out: Path) -> None:
    for name, text in files.items():  # the manifest is the last one written
        if name != "manifest.json":
            fs.write_atomic(out / name, text)
    fs.write_atomic(out / "manifest.json", files["manifest.json"])


def differences(files: dict[str, str], out: Path) -> list[str]:
    return sorted(n for n, text in files.items()
                  if not (out / n).exists() or (out / n).read_text(encoding="utf-8") != text)


def held_filings(store: fs.FactStore, archive: Any = None) -> Iterator[tuple[str, list[ps.Fact], dict[str, Any]]]:
    """Every filing we hold: the archive of older reports first, then the one
    per company that the comps are built from (if the archive lacks it)."""
    seen = set()
    if archive is not None:
        for code, facts, meta in archive.filings():
            seen.add(meta["doc_id"])
            yield code, facts, meta
    for code in sorted(store.manifest):
        filing = store.get(code)
        if filing and filing.meta["doc_id"] not in seen:
            flags = [] if filing.complete else ["partial_facts"]
            yield code, filing.facts, {**filing.meta, "flags": flags}


def main(argv: list[str] | None = None) -> int:
    from . import archive as ar  # late: archive imports this module's helpers

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--check", action="store_true", help="write nothing, exit 1 if the files would change")
    args = ap.parse_args(argv)
    out = Path(args.out)
    universe = ar.wide_universe(DATA)
    archive = ar.Archive(out)
    problems: list[dict[str, str]] = []
    rows = build_facts(held_filings(fs.FactStore(DATA / "facts"), archive), problems=problems)
    old = fs.read_json(out / "manifest.json", {})
    kept = {n: (out / n).read_text(encoding="utf-8") for n in ("prices.csv", "splits.csv") if (out / n).exists()}
    files = render(rows, universe, archive.filers(), synthetic=False, extra=kept,
                   generated_at=old.get("generated_at", ""), notes={"unreadable": problems})
    if differences({k: v for k, v in files.items() if k != "manifest.json"}, out) or not old:
        now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        files = render(rows, universe, archive.filers(), synthetic=False, extra=kept, generated_at=now,
                       notes={"unreadable": problems})
    changed = differences(files, out)
    if args.check:
        print("data/history matches a rebuild from the held filings" if not changed else
              f"a rebuild changes {', '.join(changed)}: run `python -m pipeline.panel`")
        return 1 if changed else 0
    write(files, out)
    counts = json.loads(files["manifest.json"])["counts"]
    print(f"panel: {counts['companies']} companies, {counts['filings']} filings, {counts['facts']} facts"
          + (f"; {len(problems)} filings unreadable" if problems else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
