"""What in-year reports does EDINET hold for our companies? Counts only.

    python -m tools.probe_inyear [--budget-minutes 45] [--peek 2]

Reads the daily filing lists of the last ten years (the ones the annual fetch
already cached cost nothing; the rest are asked for at the client's usual pace,
within the time budget, and the next run goes on from the cache). It never
opens a figure: the answers are how many documents of which type exist, for
whom, about which period. For a handful of documents it also opens the CSV
download and writes down the NAMES of contexts, elements and units and the
cover-page entries (dates, period type, accounting standard), because the
parser for quarters must be written against what the files really say.

Nothing here is an outcome: no sales, no profit, no number from a statement.
The API key is read by the client from the environment and appears nowhere.

Writes data/inyear/probe.json and prints the same tables.
"""
from __future__ import annotations

import argparse
import calendar
import datetime as dt
import io
import re
import sys
import time
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from pipeline import archive as ar
from pipeline import edinet as ed
from pipeline import parse as ps
from pipeline.facts import read_json, write_json

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "inyear" / "probe.json"

# From memory, to be confirmed by the descriptions this probe prints beside each code:
# 120 annual, 130 its amendment, 140 quarterly, 150 its amendment, 160 half-year, 170 its amendment.
IN_YEAR_WORDS = re.compile(r"四半期報告書|半期報告書")
QUARTER = re.compile(r"第\s*([1-4])\s*四半期")
FIGURE_NAMES = re.compile(r"(NetSales|Revenue|OperatingIncome|OperatingProfit|OrdinaryIncome|ProfitLoss)")
PEEK_YEARS = (2017, 2019, 2022, 2024, 2025, 2026)


def nfkc(text: str | None) -> str:
    return unicodedata.normalize("NFKC", text or "")


def months_between(start: str | None, end: str | None) -> int | None:
    """Whole months from `start` to `end`, both inclusive days; None if either is missing."""
    try:
        a, b = dt.date.fromisoformat(start or ""), dt.date.fromisoformat(end or "")
    except ValueError:
        return None
    return round(((b - a).days + 1) / 30.44)


def period_of(doc: dict[str, Any]) -> str:
    """Q1, H1, Q3 from the document's own description; '?' when it does not say."""
    text = nfkc(doc.get("docDescription"))
    if "四半期報告書" in text:
        m = QUARTER.search(text)
        return {"1": "Q1", "2": "H1", "3": "Q3", "4": "Q4"}.get(m.group(1), "?") if m else "?"
    if "半期報告書" in text:
        return "H1"
    return "?"


def add_months(day: dt.date, n: int) -> dt.date:
    """`n` months later (or earlier); a month end stays a month end."""
    month_end = day.day == calendar.monthrange(day.year, day.month)[1]
    year, month = divmod(day.year * 12 + day.month - 1 + n, 12)
    last = calendar.monthrange(year, month + 1)[1]
    return dt.date(year, month + 1, last if month_end else min(day.day, last))


def fiscal_year_end(doc: dict[str, Any]) -> str:
    """The end of the fiscal year an in-year document belongs to, as far as the
    list can say. EDINET's list gives a quarterly report the three months of its
    own quarter and a half-year report the whole fiscal year (both counted in the
    output so this can be checked), so: a period of about a year is the fiscal
    year; a shorter one starts 0, 3 or 6 months into it, by the quarter's number."""
    start, end = doc.get("periodStart"), doc.get("periodEnd")
    n = months_between(start, end)
    if n is None:
        return "unknown"
    if n >= 11:
        return str(end)
    a = dt.date.fromisoformat(str(start))
    if kind(doc) == "quarterly":
        per = period_of(doc)
        if per not in ("Q1", "H1", "Q3"):
            return "unknown"
        if n <= 4:  # the quarter alone; a longer span already starts at the year's start
            a = add_months(a, {"Q1": 0, "H1": -3, "Q3": -6}[per])
    return (add_months(a, 12) - dt.timedelta(days=1)).isoformat()


def kind(doc: dict[str, Any]) -> str:
    text = nfkc(doc.get("docDescription"))
    if "四半期報告書" in text:
        return "quarterly"
    if "半期報告書" in text:
        return "half_year"
    return ""


def scan(client: ed.Edinet, wanted: dict[str, str], years: float, deadline: float,
         filers: dict[str, str] | None = None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Every list entry of our companies in the window, and what was covered. `filers` (EDINET code ->
    our code): entries of those filers that carry another securities code, or none, are kept too and
    marked `_by_filer`, so that they can be counted apart."""
    first = client.today - dt.timedelta(days=round(years * 365.25))
    days = [first + dt.timedelta(days=i) for i in range((client.today - first).days + 1)]
    cached = [d for d in days if (client.cache / "lists" / f"{d.isoformat()}.json").exists()]
    cached_set = set(cached)
    # In-year reports are due 45 days after the period: the first half of a month is where they are.
    rest = sorted((d for d in days if d not in cached_set), key=lambda d: (d.day > 15, -d.toordinal()))
    ours: list[dict[str, Any]] = []
    seen: list[dt.date] = []
    failed: list[str] = []
    for day in cached + rest:
        if day not in cached_set and time.monotonic() >= deadline:
            break
        try:
            docs = client.documents(day)
        except ed.EdinetError as e:
            failed.append(f"{day.isoformat()}: {str(e)[:80]}")
            if len(failed) > 20:
                break
            continue
        seen.append(day)
        for doc in docs:
            sec = (doc.get("secCode") or "").strip().upper()
            if sec in wanted:
                ours.append({**doc, "_code": wanted[sec], "_day": day.isoformat()})
            elif filers and doc.get("edinetCode") in filers:
                ours.append({**doc, "_code": filers[doc["edinetCode"]], "_day": day.isoformat(), "_by_filer": True})
    by_year = Counter(d.year for d in days)
    seen_by_year = Counter(d.year for d in seen)
    cover = {"first_day": first.isoformat(), "last_day": client.today.isoformat(), "days": len(days),
             "days_read": len(seen), "days_from_cache": len(cached), "days_failed": failed,
             "per_year": {str(y): {"days": by_year[y], "read": seen_by_year[y]} for y in sorted(by_year)}}
    return ours, cover


def peek(client: ed.Edinet, doc: dict[str, Any]) -> dict[str, Any]:
    """Names inside one CSV download: files, contexts, units, cover-page entries, and which
    contexts the headline elements come in. No statement value is kept."""
    out: dict[str, Any] = {"doc_id": doc["docID"], "code": doc["_code"], "doc_type": doc.get("docTypeCode"),
                           "description": doc.get("docDescription"), "submitted": doc.get("submitDateTime"),
                           "period_start": doc.get("periodStart"), "period_end": doc.get("periodEnd")}
    try:
        data = client.csv_zip(doc["docID"])
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            out["files"] = sorted(Path(n).name for n in zf.namelist())
        facts = ps.read_zip(data)
    except (ed.EdinetError, ValueError, zipfile.BadZipFile) as e:
        return {**out, "error": str(e)[:160]}
    out["facts"] = len(facts)
    out["contexts"] = dict(sorted(Counter(f.context for f in facts if "_" not in f.context).items()))
    out["contexts_with_members"] = len({f.context for f in facts if "_" in f.context})
    out["units"] = dict(sorted(Counter(f.unit for f in facts).items()))
    out["prefixes"] = dict(sorted(Counter(f.element.split(":", 1)[0] for f in facts).items()))
    out["cover"] = {f.local: f.raw.strip()[:60] for f in facts if f.element.startswith("jpdei")}
    figures: dict[str, set[str]] = defaultdict(set)
    for f in facts:
        if FIGURE_NAMES.search(f.local) and len(f.local) < 70:
            figures[f.local].add(f.context)
    out["headline_elements"] = {k: sorted(v) for k, v in sorted(figures.items())}
    return out


def warm(client: ed.Edinet, ours: list[dict[str, Any]], deadline: float) -> dict[str, Any]:
    """Download the CSV zip of every in-year document into the client's cache, newest first,
    until `deadline`. Nothing is opened: the fetch that follows finds the files already there."""
    docs = sorted((d for d in ours if kind(d) and str(d.get("csvFlag")) == "1"
                   and str(d.get("withdrawalStatus", "0")) == "0"), key=lambda d: d["_day"], reverse=True)
    held = asked = failed = size = 0
    for d in docs:
        path = client.cache / "docs" / f"{d['docID']}.zip"
        if not path.exists():
            if time.monotonic() >= deadline:
                continue
            asked += 1
            try:
                client.csv_zip(d["docID"])
            except (ed.EdinetError, ValueError):
                failed += 1
                continue
        held += 1
        size += path.stat().st_size
    return {"documents": len(docs), "held": held, "asked_now": asked, "failed_now": failed, "megabytes": round(size / 1e6, 1)}


def other_code(found: list[dict[str, Any]]) -> dict[str, Any]:
    """Documents of our filers that the lists carry under another securities code or none: a search by
    securities code cannot see them. All document types are counted; the in-year ones are listed."""
    by_type = Counter(str(d.get("docTypeCode")) for d in found)
    in_year = [{"doc_id": d.get("docID"), "code": d["_code"], "edinet_code": d.get("edinetCode"),
                "listed_sec_code": d.get("secCode"), "type": str(d.get("docTypeCode")), "day": d["_day"],
                "description": nfkc(d.get("docDescription"))[:60], "fund_code": bool(d.get("fundCode")),
                "form": d.get("formCode"), "ordinance": d.get("ordinanceCode"),
                "withdrawn": str(d.get("withdrawalStatus", "0")) != "0", "csv": str(d.get("csvFlag")) == "1"}
               for d in found if str(d.get("docTypeCode")) in ed.IN_YEAR_REPORTS or kind(d)]
    annual = [{"doc_id": d.get("docID"), "code": d["_code"], "type": str(d.get("docTypeCode")), "day": d["_day"],
               "period_end": d.get("periodEnd"), "description": nfkc(d.get("docDescription"))[:60],
               "withdrawn": str(d.get("withdrawalStatus", "0")) != "0", "csv": str(d.get("csvFlag")) == "1"}
              for d in found if str(d.get("docTypeCode")) in (ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED)]
    return {"entries_by_type": dict(sorted(by_type.items())), "in_year": sorted(in_year, key=lambda r: (r["code"], r["day"])),
            "in_year_per_company": dict(sorted(Counter(r["code"] for r in in_year).items())),
            "annual": sorted(annual, key=lambda r: (r["code"], r["day"]))}


def tables(ours: list[dict[str, Any]]) -> dict[str, Any]:
    types: dict[str, dict[str, Any]] = {}
    by_year_type: dict[str, Counter[str]] = defaultdict(Counter)
    for d in ours:
        code = str(d.get("docTypeCode"))
        year = d["_day"][:4]
        by_year_type[year][code] += 1
        t = types.setdefault(code, {"n": 0, "example": nfkc(d.get("docDescription"))[:60], "csv": 0, "xbrl": 0,
                                    "withdrawn": 0})
        t["n"] += 1
        t["csv"] += str(d.get("csvFlag")) == "1"
        t["xbrl"] += str(d.get("xbrlFlag")) == "1"
        t["withdrawn"] += str(d.get("withdrawalStatus", "0")) != "0"

    inyear = [d for d in ours if kind(d) and str(d.get("withdrawalStatus", "0")) == "0"]
    span: dict[str, Counter[str]] = defaultdict(Counter)
    samples: dict[str, list[dict[str, Any]]] = defaultdict(list)
    per_company: dict[str, Counter[str]] = defaultdict(Counter)
    held: dict[tuple[str, str], dict[str, str]] = defaultdict(dict)  # (code, fiscal year end) -> period -> kind
    lag: dict[str, Counter[str]] = defaultdict(Counter)  # days from the quarter's end to the filing
    first_filed: dict[tuple[str, str, str], str] = {}
    amendments: Counter[str] = Counter()
    submit_month: Counter[str] = Counter()
    for d in inyear:
        code, typ, per = d["_code"], str(d.get("docTypeCode")), period_of(d)
        amended = "訂正" in nfkc(d.get("docDescription"))
        key = f"{typ}:{per}"
        span[key][str(months_between(d.get("periodStart"), d.get("periodEnd")))] += 1
        if len(samples[key]) < 3:
            samples[key].append({"description": nfkc(d.get("docDescription"))[:60], "period_start": d.get("periodStart"),
                                 "period_end": d.get("periodEnd"), "submitted": (d.get("submitDateTime") or "")[:10],
                                 "csv": d.get("csvFlag"), "form": d.get("formCode"), "ordinance": d.get("ordinanceCode")})
        if amended:
            amendments[f"{d['_day'][:4]}:{typ}"] += 1
            continue
        per_company[code][d["_day"][:4]] += 1
        submit_month[d["_day"][:7]] += 1
        fy = fiscal_year_end(d)
        csv = "" if str(d.get("csvFlag")) == "1" else "(no csv)"
        held[(code, fy)][per] = kind(d) + csv
        first_filed[(code, fy, per)] = min(d["_day"], first_filed.get((code, fy, per), "9999"))
        if kind(d) == "quarterly" and d.get("periodEnd"):
            days = (dt.date.fromisoformat(d["_day"]) - dt.date.fromisoformat(d["periodEnd"])).days
            lag[fy[:4]]["by day 45" if days <= 45 else "day 46 to 60" if days <= 60 else "later"] += 1

    # company-years by the year their fiscal year ends, and what they hold
    cohorts: dict[str, Counter[str]] = defaultdict(Counter)
    for (code, fy), periods in held.items():
        c = cohorts[fy[:4]]
        c["company_years"] += 1
        for per in ("Q1", "H1", "Q3", "Q4", "?"):
            if per in periods:
                c[per] += 1
                c[f"{per}:{periods[per]}"] += 1
        c["all_three"] += all(p in periods for p in ("Q1", "H1", "Q3"))
        c["H1_only"] += set(periods) == {"H1"}
    # Is last year's annual report out before this year's first in-year report? (the order of the first two
    # information points)
    annual = {(d["_code"], str(d.get("periodEnd"))): d["_day"] for d in sorted(ours, key=lambda d: d["_day"], reverse=True)
              if str(d.get("docTypeCode")) == ed.ANNUAL_REPORT and str(d.get("withdrawalStatus", "0")) == "0"}
    order: dict[str, Counter[str]] = defaultdict(Counter)
    for (code, fy), periods in held.items():
        if fy == "unknown":
            continue
        first = min((first_filed[(code, fy, p)] for p in periods if p in ("Q1", "H1", "Q3")), default=None)
        prior = (add_months(dt.date.fromisoformat(fy) + dt.timedelta(days=1), -12) - dt.timedelta(days=1)).isoformat()
        if first is None:
            continue
        filed = annual.get((code, prior))
        order[fy[:4]]["no annual report for the year before in the window" if filed is None else
                      "annual report first" if filed < first else "same day" if filed == first else
                      "in-year report first"] += 1
    # One document can stand in the lists more than once. Counted, because every count above is of list
    # entries and the fetch keeps one file per document id.
    seen: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for d in ours:
        if kind(d) or str(d.get("docTypeCode")) in ed.IN_YEAR_REPORTS:
            seen[str(d.get("docID"))].append(d)
    repeated = [{"doc_id": k, "code": v[0]["_code"], "type": sorted({str(d.get("docTypeCode")) for d in v}),
                 "days": [d["_day"] for d in v], "edit_status": [str(d.get("docInfoEditStatus")) for d in v],
                 "disclosure_status": [str(d.get("disclosureStatus")) for d in v],
                 "weekday": [dt.date.fromisoformat(d["_day"]).weekday() for d in v]}
                for k, v in sorted(seen.items()) if len(v) > 1]
    weekend = sum(dt.date.fromisoformat(d["_day"]).weekday() >= 5 for v in seen.values() for d in v)
    year_ends = Counter(fy[5:7] for (_, fy) in held)
    oldest = min((d["_day"] for d in inyear), default=None)
    newest = max((d["_day"] for d in inyear), default=None)
    return {
        "document_types": dict(sorted(types.items())),
        "per_calendar_year_by_type": {y: dict(sorted(c.items())) for y, c in sorted(by_year_type.items())},
        "in_year": {
            "documents": len(inyear), "oldest_submitted": oldest, "newest_submitted": newest,
            "distinct_document_ids": len(seen), "listed_more_than_once": repeated, "listed_on_a_weekend": weekend,
            "months_in_list_period_by_type_and_period": {k: dict(sorted(v.items())) for k, v in sorted(span.items())},
            "samples": dict(sorted(samples.items())),
            "amendments_per_year_and_type": dict(sorted(amendments.items())),
            "originals_per_submit_month": dict(sorted(submit_month.items())),
            "companies_with_any": len(per_company),
            "per_company_per_calendar_year": {c: dict(sorted(v.items())) for c, v in sorted(per_company.items())},
            "company_years_by_fiscal_year_end_year": {y: dict(sorted(c.items())) for y, c in sorted(cohorts.items())},
            "fiscal_year_end_months": dict(sorted(year_ends.items())),
            "quarterly_filing_lag_by_fiscal_year_end_year": {y: dict(sorted(c.items())) for y, c in sorted(lag.items())},
            "last_annual_report_against_first_in_year_report": {y: dict(sorted(c.items())) for y, c in sorted(order.items())},
            "periods_held": {f"{code}|{fy}": ",".join(f"{p}={k}" for p, k in sorted(v.items()))
                             for (code, fy), v in sorted(held.items())},
        },
    }


def choose_peeks(ours: list[dict[str, Any]], per_cell: int) -> list[dict[str, Any]]:
    """For each (year, in-year type): `per_cell` documents with a CSV, from different companies."""
    picked: list[dict[str, Any]] = []
    cells: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for d in sorted(ours, key=lambda d: (d["_day"], d["_code"])):
        if kind(d) and str(d.get("csvFlag")) == "1" and int(d["_day"][:4]) in PEEK_YEARS:
            cells[(d["_day"][:4], str(d.get("docTypeCode")))].append(d)
    for _, docs in sorted(cells.items()):
        step = max(1, len(docs) // per_cell)
        codes: set[str] = set()
        for d in docs[::step]:
            if d["_code"] not in codes and len(codes) < per_cell:
                codes.add(d["_code"])
                picked.append(d)
    return picked


def show(result: dict[str, Any]) -> None:
    c = result["coverage"]
    print(f"days {c['first_day']} to {c['last_day']}: read {c['days_read']} of {c['days']} "
          f"({c['days_from_cache']} from the cache, {len(c['days_failed'])} failed)")
    print("document types among our companies (code: n, csv, withdrawn, example):")
    for code, t in result["document_types"].items():
        print(f"  {code}: {t['n']:5d} csv {t['csv']:5d} withdrawn {t['withdrawn']:3d}  {t['example']}")
    print("per calendar year by type:")
    for year, row in result["per_calendar_year_by_type"].items():
        print(f"  {year}: " + " ".join(f"{k}={v}" for k, v in row.items()))
    iy = result["in_year"]
    print(f"in-year documents: {iy['documents']}, submitted {iy['oldest_submitted']} to {iy['newest_submitted']}, "
          f"{iy['companies_with_any']} companies")
    print(f"distinct document ids: {iy['distinct_document_ids']}; listed more than once: "
          f"{len(iy['listed_more_than_once'])}; entries on a weekend: {iy['listed_on_a_weekend']}")
    print("months covered by the list's period, by type:period:")
    for k, v in iy["months_in_list_period_by_type_and_period"].items():
        print(f"  {k}: {v}")
    print("company-years by the year the fiscal year ends:")
    for y, row in iy["company_years_by_fiscal_year_end_year"].items():
        print(f"  {y}: {row}")
    oc = result["our_filers_under_another_securities_code"]
    print(f"entries of our {oc['filers_known']} filers under another securities code or none, by type: {oc['entries_by_type']}")
    for r in oc["in_year"]:
        print(f"  in-year: {r['code']} {r['doc_id']} type {r['type']} {r['day']} listed as {r['listed_sec_code']!r} {r['description']}")
    for p in result["peeks"]:
        print(f"peek {p['doc_id']} {p.get('doc_type')} {p.get('submitted', '')[:10]} {p.get('description', '')[:40]}: "
              f"{p.get('error') or sorted(p.get('contexts', {}))}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--budget-minutes", type=float, default=45)
    ap.add_argument("--years", type=float, default=10)
    ap.add_argument("--peek", type=int, default=2, help="documents opened per (year, type)")
    ap.add_argument("--warm-minutes", type=float, default=0,
                    help="then download in-year CSV zips into the cache for this long (nothing is opened)")
    args = ap.parse_args(argv)
    try:
        client = ed.Edinet(retries=3)
    except ed.EdinetError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    universe = ar.wide_universe(ROOT / "data")
    wanted = {ed.sec_code(c): c for sec in universe["sectors"].values() for c in sec["companies"]}
    known = (read_json(ROOT / "data" / "history" / "filings.json", {}) or {}).get("filers", {})
    filers = {v["edinet_code"]: code for code, v in known.items() if v.get("edinet_code")}
    found, cover = scan(client, wanted, args.years, time.monotonic() + args.budget_minutes * 60, filers)
    ours = [d for d in found if not d.get("_by_filer")]
    result: dict[str, Any] = {"asked_on": client.today.isoformat(), "companies_asked": len(wanted),
                              "note": "Counts and names only. No figure from any statement was read.",
                              "coverage": cover, **tables(ours),
                              "our_filers_under_another_securities_code": {
                                  "filers_known": len(filers), **other_code([d for d in found if d.get("_by_filer")])}}
    result["peeks"] = [peek(client, d) for d in choose_peeks(ours, args.peek)] if args.peek else []
    if args.warm_minutes:
        result["cache"] = warm(client, ours, time.monotonic() + args.warm_minutes * 60)
        print("in-year CSV downloads in the cache:", result["cache"])
    write_json(OUT, result)
    show(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
