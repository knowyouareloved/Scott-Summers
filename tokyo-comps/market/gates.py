"""Is a report read right? Checks that need no reader of filings, one report at a time.

Each check compares two places of the same report that must agree by the rules of bookkeeping or by the report's
own word. The answer is `pass`, `fail` or `none` (the report does not hold both places) and never a figure, so the
checks can run on a sealed report and their counts can be published before anybody may see what the report says.

    identity    the report names the filer that EDINET's list names
    sales       the sales read from the statement are those of the table of key figures (0.1%)
    profit      operating income + other income - other expenses = ordinary income (Japanese GAAP)
    gross       sales - cost of sales = gross profit (Japanese GAAP)
    size        operating income is not larger than sales
    last_year   last year's sales in the statement are last year's sales in the table

A report can pass all and still be read wrong in a way that no check sees; `docs/MARKET.md` says how that is counted."""
from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from pipeline import parse as ps

Row = dict[str, Any]
CHECKS = ("identity", "sales", "profit", "gross", "size", "last_year")
CLOSE = 0.001


def close(a: float, b: float, unit: float = 1e6) -> bool:
    """Equal but for rounding: each term of a sum may be cut to whole millions (or thousands) of yen."""
    return abs(a - b) <= max(CLOSE * max(abs(a), abs(b)), 3 * unit)


def _value(idx: dict[tuple[str, str], float], context: str, *names: str) -> float | None:
    return next((idx[n, context] for n in names if (n, context) in idx), None)


def _stated(rows: Iterable[Row], metric: str, source: str, back: int) -> Row | None:
    """The report's own figure under its own standard; group accounts before the parent company's."""
    got = [r for r in rows if r["metric"] == metric and r["source"] == source and int(r["rel_year"]) == back
           and r.get("basis", "ytd") == "ytd" and "other_standard" not in r["flags"]]
    got.sort(key=lambda r: r["scope"] != "consolidated")
    return got[0] if got else None


def _said(ok: bool) -> str:
    return "pass" if ok else "fail"


def check(rows: list[Row], facts: list[ps.Fact], meta: dict[str, Any]) -> dict[str, str]:
    """`rows`: what the reader made of the report; `facts`: its kept lines; `meta`: its entry in EDINET's list."""
    out = dict.fromkeys(CHECKS, "none")
    dei = {f.local: f.raw.strip() for f in facts if f.element.startswith("jpdei_cor:")}
    if dei.get("EDINETCodeDEI") and meta.get("edinet_code"):
        out["identity"] = _said(dei["EDINETCodeDEI"] == meta["edinet_code"])
    for name, back in (("sales", 0), ("last_year", 1)):
        a, b = _stated(rows, "revenue", "statement", back), _stated(rows, "revenue", "summary", back)
        if a and b and a["scope"] == b["scope"] and a["standard"] == b["standard"]:
            out[name] = _said(close(a["value"], b["value"]))
    profit, sales = _stated(rows, "operating_income", "statement", 0), _stated(rows, "revenue", "statement", 0) or _stated(rows, "revenue", "summary", 0)
    if profit and sales and sales["value"] > 0:
        out["size"] = _said(profit["value"] <= sales["value"])
    if profit and profit["standard"] == "JGAAP":
        at = {(f.element, f.context): v for f in facts if (v := f.number()) is not None}
        ctx = profit["context"]
        more, less = (_value(at, ctx, f"jppfs_cor:NonOperating{x}") for x in ("Income", "Expenses"))
        ordinary = _value(at, ctx, "jppfs_cor:OrdinaryIncome")
        if ordinary is not None and more is not None and less is not None:
            out["profit"] = _said(close(profit["value"] + more - less, ordinary))
        net, cost, gross = (_value(at, ctx, f"jppfs_cor:{x}") for x in ("NetSales", "CostOfSales", "GrossProfit"))
        if net is not None and cost is not None and gross is not None:
            out["gross"] = _said(close(net - cost, gross))
    return out


def has(rows: list[Row], metric: str) -> bool:
    """Does the report give this figure for its own period at all?"""
    return any(_stated(rows, metric, source, 0) for source in ("statement", "summary"))


# What a whole group has to hold, for market/quality.py before a load and for guidance/opening.py before the seal comes off.
SHARE = 0.005       # docs/MARKET.md, "Before a group is used": less than this


def within(bad: int, of: int, most: float = SHARE) -> bool:
    """Nothing to look at is no pass."""
    return of > 0 and (bad == 0 or bad < most * of)


def faults(got: dict[str, Row], wanted: Iterable[str]) -> dict[str, set[str]]:
    """{what is wrong or missing: the reports}. `got`: the last word of the ledgers on each report; `wanted`: what the census names."""
    asked = set(wanted)
    mine = {d: got[d] for d in asked if d in got}
    held = {d: r for d, r in mine.items() if r["status"] == "held"}
    return {"missing": asked - mine.keys(), "held": set(held),
            **{s: {d for d, r in mine.items() if r["status"] == s} for s in ("empty", "gone")},
            "not_got_or_read": {d for d, r in mine.items() if r["status"] == "failed" or r.get("read") == "no"},
            "wrong": {d for d, r in held.items() if "fail" in r.get("checks", {}).values()},
            "other_filer": {d for d, r in held.items() if r.get("checks", {}).get("identity") == "fail"}}
