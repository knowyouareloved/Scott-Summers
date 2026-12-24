"""Five years of history per company, from the one table that carries them.

Every Japanese annual report opens with 主要な経営指標等の推移, a table of the
last five fiscal years: sales, profit, equity, total assets, per-share figures,
ROE and cash flows. In EDINET's data each cell is a fact whose context says how
far back it is:

    jpcrp_cor:RevenueIFRSSummaryOfBusinessResults   CurrentYearDuration   this year
    jpcrp_cor:RevenueIFRSSummaryOfBusinessResults   Prior4YearDuration    four years ago

So one filing gives a company a five-year history, and 58 filings give the
panel that research/forecast works on.

    python -m pipeline.history     # data/facts/ -> data/history.json

Four things can make two neighbouring columns incomparable. Each one is written
down as a break, and nothing downstream computes a change across a break:

- accounting standard. A company that moved from Japanese GAAP to IFRS shows
  the old years under names without "IFRS" and the new ones with it. The two
  runs are kept apart; the transition year may appear in both.
- the revenue standard of 2021 (ASBJ Statement No. 29): for Japanese GAAP years
  starting on or after 1 April 2021, a department store books only its margin
  on goods sold on consignment. Sales fall, business doesn't.
- stock splits. Companies restate per-share figures for the previous year, not
  always for older ones. Splits show as a jump by a round factor in the share
  count implied by equity / book value per share. Only per-share figures are
  touched; the forecasts use totals in yen, which a split leaves alone.
- a year that isn't twelve months long.

Restatements: the newest filing wins. Older filings stay in the file, so when
the same year is later reported differently the change is visible, and after
the next annual report the panel is six years long instead of five.
"""
from __future__ import annotations

import calendar
import datetime as dt
import re
import sys
from pathlib import Path
from typing import Any, Iterable

from . import facts as fs
from .parse import Fact

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "history.json"
SCHEMA = 1

SUFFIX = re.compile(r"(SummaryOfBusinessResults|KeyFinancialData)$")
# Consolidated figures only: the same table repeats for the parent company
# alone, in contexts ending in _NonConsolidatedMember.
CONTEXT = re.compile(r"^(?:CurrentYear|Prior(\d)Year)(?:Duration|Instant)$")

# Base names after taking off the suffix and the standard. Toyota and Sony use
# names of their own for sales, hence the pattern instead of a list.
NAMES: dict[str, str] = {
    # GrossOperating: 営業総収入, what a franchise chain (Lawson) calls its sales in the table
    "sales": r"(Total)?(Net|Operating|Sales|SalesAndFinancialServices|GrossOperating)?(Revenues?\d?|Sales)",
    "operating_income": r"Operating(Profit|Income)(Loss)?",
    "net_income": r"(ProfitLoss|NetIncomeLoss|ProfitLossAttributable|NetIncomeLossAttributable)"
                  r"(AttributableToOwnersOfParent|ToOwnersOfParent)",
    "equity": r"EquityAttributableToOwnersOfParent",
    "net_assets": r"NetAssets",
    "total_assets": r"TotalAssets",
    "roe": r"RateOfReturnOnEquity",
    "eps": r"BasicEarningsLossPerShare",
    "operating_cash_flow": r"(NetCashProvidedByUsedInOperatingActivities|CashFlowsFromUsedInOperatingActivities)",
}
# A trap in the taxonomy: under IFRS the element called EquityToAssetRatio is
# book value per SHARE (its label says so), and the ratio has another name.
BY_STANDARD: dict[str, dict[str, str]] = {
    "IFRS": {"equity_ratio": r"RatioOfOwnersEquityToGrossAssets", "bps": r"EquityToAssetRatio"},
    "JGAAP": {"equity_ratio": r"EquityToAssetRatio", "bps": r"NetAssetsPerShare"},
    "USGAAP": {"equity_ratio": r"RatioOfOwnersEquityToGrossAssets"},
}
METRICS = [*NAMES, "equity_ratio", "bps"]
PATTERNS = {std: {m: re.compile(rf"^(?:{p})$", re.I) for m, p in {**NAMES, **extra}.items()}
            for std, extra in BY_STANDARD.items()}

REVENUE_STANDARD = "2021-04-01"
SPLIT_FACTORS = (1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 50, 100)


def standard_of(base: str) -> tuple[str, str]:
    """'RevenueIFRS' -> ('Revenue', 'IFRS'); a bare name is Japanese GAAP."""
    for std in ("IFRS", "USGAAP"):
        if base.endswith(std):
            return base[: -len(std)], std
    return base, "JGAAP"


def years_back(iso: str, k: int) -> str:
    """The same year end k years earlier. The end of February stays the end of
    February: 2026-02-28 minus two years is 2024-02-29."""
    d = dt.date.fromisoformat(iso)
    last = d.day == calendar.monthrange(d.year, d.month)[1]
    y = d.year - k
    return dt.date(y, d.month, calendar.monthrange(y, d.month)[1] if last else d.day).isoformat()


def months_between(start: str, end: str) -> int:
    a, b = dt.date.fromisoformat(start), dt.date.fromisoformat(end) + dt.timedelta(days=1)
    return (b.year - a.year) * 12 + b.month - a.month


def decimals(raw: str) -> int:
    return len(raw.strip().split(".")[1]) if "." in raw else 0


# -- one filing ---------------------------------------------------------------
def read_filing(facts: Iterable[Fact], meta: dict[str, Any]) -> dict[str, Any]:
    """The five-year table of one filing: one row per (years back, standard)."""
    facts = list(facts)
    rows: dict[tuple[int, str], dict[str, Any]] = {}
    elements: dict[str, dict[str, str]] = {}
    dei = {f.local: f.raw.strip() for f in facts if f.element.startswith("jpdei_cor:")}
    end = dei.get("CurrentFiscalYearEndDateDEI") or meta["period_end"]
    for f in facts:
        ctx, suffix = CONTEXT.match(f.context), SUFFIX.search(f.local)
        value = f.number()
        if not ctx or not suffix or value is None:
            continue
        base, std = standard_of(f.local[: suffix.start()])
        metric = next((m for m, rx in PATTERNS[std].items() if rx.match(base)), None)
        if metric is None:
            continue
        k = int(ctx[1] or 0)
        row = rows.setdefault((k, std), {"year_end": years_back(end, k), "back": k, "standard": std})
        # Two names for one metric (rare): the first in the filing's own order
        # wins, and it has to win in every column or the row would be a mix.
        chosen = elements.setdefault(std, {}).setdefault(metric, f.element)
        if chosen != f.element or metric in row:
            continue
        row[metric] = value
        if metric in ("roe", "equity_ratio"):
            row[f"{metric}_decimals"] = decimals(f.raw)
    for std in {std for k, std in rows if k == 0}:
        profit_from_income_statement(facts, rows[0, std], elements[std])
    for (k, _), row in rows.items():
        start = dei.get("CurrentFiscalYearStartDateDEI" if k == 0 else "PreviousFiscalYearStartDateDEI")
        stop = end if k == 0 else dei.get("PreviousFiscalYearEndDateDEI")
        if k <= 1 and start and stop:
            row["months"] = months_between(start, stop)
        owners_equity(row)
    return {
        "doc_id": meta["doc_id"], "filing_date": meta["filing_date"], "period_end": end,
        "elements": elements,
        "rows": [rows[key] for key in sorted(rows, key=lambda key: (-key[0], key[1]))],
    }


def profit_from_income_statement(facts: list[Fact], row: dict[str, Any], elements: dict[str, str]) -> None:
    """The dumps of December 2026 lost the profit row of the table (their
    keyword filter didn't match it), but this year's profit is also in the
    income statement. Only for this year, and under its real element name."""
    if "net_income" in row:
        return
    for f in facts:
        base, std = standard_of(f.local)
        if f.context == "CurrentYearDuration" and std == row["standard"] and f.number() is not None \
                and PATTERNS[std]["net_income"].match(base):
            row["net_income"] = f.number()
            elements["net_income"] = f.element
            return


def owners_equity(row: dict[str, Any]) -> None:
    """Japanese GAAP tables give net assets, which include minority holders, so
    the owners' part is equity ratio x total assets. The ratio is rounded:
    keep how far off that can be."""
    if "equity" in row or "equity_ratio" not in row or "total_assets" not in row:
        return
    half = 0.5 * 10 ** -row["equity_ratio_decimals"]
    row["equity"] = row["equity_ratio"] * row["total_assets"]
    row["equity_error"] = half * row["total_assets"]


# -- one company --------------------------------------------------------------
def find_split(shares_before: float, shares_after: float, tolerance: float = 0.06) -> float | None:
    """The split factor behind a jump in the implied share count, or None.
    Buybacks and equity rounding move the count by a few percent; splits
    multiply it by 1.5 or more. 0.5 stands for a 1-for-2 reverse split."""
    jump = shares_after / shares_before
    for factor in SPLIT_FACTORS:
        for f in (factor, 1 / factor):
            if abs(jump / f - 1) < tolerance:
                return f
    return None


def merge_filings(filings: list[dict[str, Any]], std: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """One row per year for one standard. The newest filing wins; an older one
    only adds years that dropped off the table. Also returns what changed for
    years reported twice."""
    merged: dict[str, dict[str, Any]] = {}
    changes: list[dict[str, Any]] = []
    for filing in sorted(filings, key=lambda f: (f["period_end"], f["filing_date"]), reverse=True):
        for row in filing["rows"]:
            if row["standard"] != std:
                continue
            newer = merged.get(row["year_end"])
            if newer is None:
                merged[row["year_end"]] = {**row, "doc_id": filing["doc_id"]}
                continue
            for m in ("sales", "net_income", "equity"):
                a, b = row.get(m), newer.get(m)
                slack = row.get("equity_error", 0) + newer.get("equity_error", 0) if m == "equity" else 0
                if a and b is not None and abs(b - a) > max(0.001 * abs(a), slack):
                    changes.append({"year_end": row["year_end"], "metric": m, "was": a, "now": b,
                                    "was_doc": filing["doc_id"], "now_doc": newer["doc_id"]})
    return [merged[y] for y in sorted(merged)], changes


def build_series(filings: list[dict[str, Any]]) -> dict[str, Any]:
    """The comparable run of years under the company's current standard, with
    breaks marked. `breaks[metric]` lists year ends whose change from the year
    before must not be computed."""
    newest = max(filings, key=lambda f: (f["period_end"], f["filing_date"]))
    current = [r["standard"] for r in newest["rows"] if r["back"] == 0]
    # a transition filing can show the current year under both standards
    std = "IFRS" if "IFRS" in current else current[0] if current else "JGAAP"
    rows, changes = merge_filings(filings, std)
    notes: list[dict[str, Any]] = [{"kind": "restated", **c} for c in changes]
    dropped = sorted({r["year_end"] for f in filings for r in f["rows"] if r["standard"] != std}
                     - {r["year_end"] for r in rows})
    if dropped:
        notes.append({"kind": "other_standard", "year_ends": dropped, "series_standard": std})

    breaks: dict[str, list[str]] = {"sales": [], "net_income": [], "equity": [], "per_share": []}
    out: dict[str, Any] = {"standard": std, "year_ends": [r["year_end"] for r in rows]}
    restated = {(c["year_end"], c["metric"]) for c in changes}
    factors: list[float] = []  # split factor between each year and the next
    for before, row in zip([None, *rows], rows):
        if before is None:
            continue
        year = row["year_end"]
        gap = years_back(year, 1) != before["year_end"]
        odd = any(r.get("months", 12) != 12 for r in (before, row))
        if gap or odd:
            for b in ("sales", "net_income", "equity"):
                breaks[b].append(year)
            notes.append({"kind": "missing_year" if gap else "not_twelve_months", "year_end": year})
        elif std == "JGAAP" and years_back(before["year_end"], 1) < years_back(REVENUE_STANDARD, 0) \
                and _start(before) < REVENUE_STANDARD <= _start(row):
            breaks["sales"].append(year)
            notes.append({"kind": "revenue_standard_2021", "year_end": year})
        if before["doc_id"] != row["doc_id"]:
            # The older column comes from an older filing. If the first year of
            # the newer table was restated, the year before it wasn't.
            for m in ("sales", "net_income", "equity"):
                if (year, m) in restated and year not in breaks[m]:
                    breaks[m].append(year)
        factor = None
        if all(r.get("equity") and r.get("bps") for r in (before, row)):
            s0, s1 = (r["equity"] / r["bps"] for r in (before, row))
            if s0 > 0 and s1 > 0 and not 0.75 < s1 / s0 < 1.35:
                factor = find_split(s0, s1)
                if factor:
                    notes.append({"kind": "split", "year_end": year, "factor": round(factor, 4)})
                else:
                    breaks["per_share"].append(year)
                    notes.append({"kind": "share_count_jump", "year_end": year, "ratio": round(s1 / s0, 3)})
        factors.append(factor or 1.0)

    for m in ("sales", "operating_income", "net_income", "equity", "total_assets", "operating_cash_flow"):
        out[m] = [r.get(m) for r in rows]
    out["net_margin"] = [_div(r.get("net_income"), r.get("sales")) for r in rows]
    out["roe"], out["roe_source"] = [], []
    for i, r in enumerate(rows):
        value, source = roe(rows, i, breaks["equity"], breaks["net_income"])
        out["roe"].append(value)
        out["roe_source"].append(source)
        check = roe_agrees(rows, i, breaks["equity"], breaks["net_income"])
        if check is False:
            notes.append({"kind": "roe_mismatch", "year_end": r["year_end"], "reported": r["roe"],
                          "recomputed": round(value_from_totals(rows, i), 4)})
    # bring old per-share figures onto today's share count
    scale = 1.0
    eps, bps = [], []
    for i in range(len(rows) - 1, -1, -1):
        eps.append(_div(rows[i].get("eps"), scale))
        bps.append(_div(rows[i].get("bps"), scale))
        if i:
            scale *= factors[i - 1]
    out["eps"], out["bps"] = eps[::-1], bps[::-1]
    out["opening_equity"] = implied_opening_equity(rows[0]) if rows else None
    out["breaks"] = {k: v for k, v in breaks.items() if v}
    out["notes"] = notes
    return out


def _start(row: dict[str, Any]) -> str:
    """First day of a twelve-month year, from its last day."""
    d = dt.date.fromisoformat(years_back(row["year_end"], 1)) + dt.timedelta(days=1)
    return d.isoformat()


def _div(a: float | None, b: float | None) -> float | None:
    return None if a is None or not b else a / b


def value_from_totals(rows: list[dict[str, Any]], i: int) -> float:
    return rows[i]["net_income"] / ((rows[i]["equity"] + rows[i - 1]["equity"]) / 2)


def _has_totals(rows: list[dict[str, Any]], i: int, *broken: list[str]) -> bool:
    return (i > 0 and rows[i].get("net_income") is not None
            and all((rows[j].get("equity") or 0) > 0 for j in (i, i - 1))
            and not any(rows[i]["year_end"] in b for b in broken))


def roe(rows: list[dict[str, Any]], i: int, *broken: list[str]) -> tuple[float | None, str | None]:
    """Profit over average owners' equity. Recomputed from the totals where two
    years of equity exist (more digits), else the figure the company printed."""
    if _has_totals(rows, i, *broken):
        return value_from_totals(rows, i), "totals"
    if rows[i].get("roe") is not None:
        return rows[i]["roe"], "reported"
    return None, None


def roe_agrees(rows: list[dict[str, Any]], i: int, *broken: list[str]) -> bool | None:
    """Does the printed ROE match the totals? A cheap test that every column
    was read from the right year: shift one row by a year and it fails."""
    if not _has_totals(rows, i, *broken) or rows[i].get("roe") is None:
        return None
    slack = 0.5 * 10 ** -rows[i]["roe_decimals"]
    average = (rows[i]["equity"] + rows[i - 1]["equity"]) / 2
    error = (rows[i].get("equity_error", 0) + rows[i - 1].get("equity_error", 0)) / 2 / average
    ours = value_from_totals(rows, i)
    return abs(ours - rows[i]["roe"]) <= 1.1 * slack + abs(ours) * error + 0.001


def implied_opening_equity(row: dict[str, Any]) -> dict[str, Any] | None:
    """Owners' equity one year before the first column. The printed ROE divides
    profit by the average of opening and closing equity, so

        opening = 2 x profit / ROE - closing

    ROE is printed to three or four digits, which leaves a range, and a wide
    one when ROE is near zero. Shown for information; the models don't use it."""
    if not row.get("roe") or row.get("net_income") is None or not row.get("equity"):
        return None
    half = 0.5 * 10 ** -row["roe_decimals"]
    if abs(row["roe"]) <= 2 * half or row["roe"] * row["net_income"] < 0:
        return None
    ends = sorted(2 * row["net_income"] / (row["roe"] + e) - row["equity"] for e in (-half, half))
    return {"year_end": years_back(row["year_end"], 1), "low": round(ends[0]), "high": round(ends[1])}


# -- all companies ------------------------------------------------------------
def update(old: dict[str, Any], store: fs.FactStore) -> dict[str, Any]:
    """history.json from the committed facts plus the filings it already holds.
    Running it twice changes nothing."""
    companies: dict[str, Any] = {}
    for code in sorted({*old.get("companies", {}), *store.manifest}):
        filings = {f["doc_id"]: f for f in old.get("companies", {}).get(code, {}).get("filings", [])}
        filing = store.get(code)
        if filing:
            read = read_filing(filing.facts, filing.meta)
            read["scope"] = filing.meta.get("scope")
            filings[read["doc_id"]] = read
        ordered = sorted(filings.values(), key=lambda f: (f["period_end"], f["filing_date"]))
        if any(f["rows"] for f in ordered):
            companies[code] = {"series": build_series([f for f in ordered if f["rows"]]), "filings": ordered}
    return {
        "schema": SCHEMA,
        "source": "EDINET annual reports, five-year summary (主要な経営指標等の推移). Written by pipeline/history.py.",
        "companies": companies,
    }


def summary(history: dict[str, Any]) -> str:
    series = [c["series"] for c in history["companies"].values()]
    by_length: dict[int, int] = {}
    for s in series:
        n = len(s["year_ends"])
        by_length[n] = by_length.get(n, 0) + 1
    lines = [f"history: {len(series)} companies; years per company: "
             + ", ".join(f"{n} years x {by_length[n]}" for n in sorted(by_length, reverse=True))]
    kinds: dict[str, int] = {}
    for s in series:
        for n in s["notes"]:
            kinds[n["kind"]] = kinds.get(n["kind"], 0) + 1
    lines += [f"  {k}: {v}" for k, v in sorted(kinds.items())]
    if series and max(by_length) == 1:
        lines.append("  only the current year is in the committed facts: the next refresh brings the other four")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    old = fs.read_json(OUT, {})
    history = update(old, fs.FactStore(DATA / "facts"))
    fs.write_json(OUT, history)
    print(summary(history))
    return 0


if __name__ == "__main__":
    sys.exit(main())
