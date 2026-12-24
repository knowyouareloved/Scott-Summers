"""The last check before a refresh is published: is this plausible at all?

The site is served straight from the repo and the refresh runs unattended, so
a bad month at EDINET or at the price feed must not end up on the page. Two
questions, both answered without knowing any mapping:

validate()   does the file hold together by itself? (right shape, finite
             numbers, market cap = price x shares, EV adds up)
compare()    set against what is published now, did something vanish or jump?

Findings are "stop" or "note". One stop and the build writes nothing and exits
with an error, which leaves last month's data online and sends the owner a
mail. If the jump is real (a merger, a spin-off), a person says so:

    python -m pipeline.build --accept "7203: spun off its finance arm"

The reason is kept in data/run.json.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

CORE = ("revenue", "net_income", "total_equity", "cash", "total_debt", "shares_outstanding")
STATUSES = ("ok", "partial", "not_fetched")

# How far a number may move from one annual report to the next before we want a
# person to look. Profits have no limit: they swing and change sign for real.
# Share counts are compared after splits.
MAX_RATIO = {"revenue": 2.0, "total_equity": 3.0, "total_debt": 4.0, "cash": 5.0, "shares": 1.5}
MAX_CAP_RATIO = 2.0        # market cap from one refresh to the next
SAME_FILING_NOTE = 0.01    # the same report read twice: over 1% is worth a line...
SAME_FILING_STOP = 0.5     # ...and over 50% means the reading changed, not the company
MAX_WITHOUT_PRICE = 0.2    # share of companies


@dataclass(frozen=True)
class Finding:
    level: str  # "stop" or "note"
    code: str   # company, or "" for the whole file
    text: str

    def __str__(self) -> str:
        return f"{self.level}: {self.code + ': ' if self.code else ''}{self.text}"


def _close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1.0)


def validate(comps: dict[str, Any], codes: list[str]) -> list[Finding]:
    """Errors a single file can show on its own."""
    companies = comps.get("companies", {})
    out = []
    missing = [c for c in codes if c not in companies]
    if missing:
        out.append(Finding("stop", "", f"companies of universe.json are missing: {', '.join(missing)}"))
    for code, rec in companies.items():
        out += [Finding("stop", code, text) for text in _broken(rec)]
    fetched = [r for r in companies.values() if r.get("status") != "not_fetched"]
    no_price = [r["code"] for r in fetched if r["market"].get("price") is None]
    if fetched and len(no_price) > MAX_WITHOUT_PRICE * len(fetched):
        out.append(Finding("stop", "", f"no price for {len(no_price)} of {len(fetched)} companies"))
    return out


def _broken(rec: dict[str, Any]) -> list[str]:
    out = []
    if rec.get("status") not in STATUSES:
        out.append(f"unknown status {rec.get('status')!r}")
    for block in ("financials", "market", "multiples", "bridge", "one_offs", "per_share", "prior_year"):
        out += [f"{block}.{key} is {value}" for key, value in (rec.get(block) or {}).items()
                if isinstance(value, float) and not math.isfinite(value)]
    fin, m, bridge = rec["financials"], rec["market"], rec.get("bridge") or {}
    out += [f"{k} is not positive" for k in ("revenue", "shares_outstanding") if fin[k] is not None and fin[k] <= 0]
    if fin["total_debt"] is not None and fin["total_debt"] < 0:
        out.append("total_debt is negative")
    if fin["ebitda"] is not None and not _close(fin["ebitda"], fin["operating_income"] + fin["d_and_a"]):
        out.append("ebitda is not operating income + D&A")
    if m.get("market_cap") is not None and not _close(
            m["market_cap"], m["price"] * fin["shares_outstanding"] * m.get("split_adjustment", 1)):
        out.append("market cap is not price x shares")
    if m.get("enterprise_value") is not None and not _close(
            m["enterprise_value"], m["market_cap"] + fin["total_debt"] + (fin["non_controlling_interests"] or 0)
            + (bridge.get("preferred_equity") or 0) - fin["cash"]):
        out.append("enterprise value does not add up")
    price, low, high = m.get("price"), m.get("low_52w"), m.get("high_52w")
    if price is not None and low and high and not 0.98 * low <= price <= 1.02 * high:
        out.append(f"price {price} is outside its own 52-week range {low} to {high}")
    return out


def _ratio(a: float, b: float) -> float:
    """How many times larger the larger one is; infinite across a sign change."""
    if a <= 0 or b <= 0:
        return 1.0 if a == b else math.inf
    return max(a, b) / min(a, b)


def _shares_today(rec: dict[str, Any]) -> float | None:
    n = rec["financials"].get("shares_outstanding")
    return n * rec["market"].get("split_adjustment", 1) if n else None


def compare(old: dict[str, Any], new: dict[str, Any], codes: list[str]) -> list[Finding]:
    """What a reader of the site would see change."""
    out = []
    for code, was in old.get("companies", {}).items():
        now = new["companies"].get(code)
        if now is not None:
            out += [Finding(level, code, text) for level, text in _moved(was, now)]
        elif code in codes:  # otherwise it was taken out of universe.json on purpose
            out.append(Finding("stop", code, "was published and is gone"))
    return out


def _moved(was: dict[str, Any], now: dict[str, Any]) -> list[tuple[str, str]]:
    out = []
    a, b = was["financials"], now["financials"]
    lost = [k for k in (*CORE, "operating_income", "d_and_a") if a.get(k) is not None and b.get(k) is None]
    if was["market"].get("price") is not None and now["market"].get("price") is None:
        lost.append("price")
    if lost:
        out.append(("stop", f"lost {', '.join(lost)}"))

    new_report = bool(was.get("doc_id")) and was["doc_id"] != now.get("doc_id")
    if new_report:
        out.append(("note", f"new annual report {now.get('doc_id')} (year to {now.get('fiscal_year_end')})"))
        if (now.get("fiscal_year_end") or "") < (was.get("fiscal_year_end") or ""):
            out.append(("stop", f"went back from the year to {was['fiscal_year_end']} to an older one"))
        shares = _shares_today(was), _shares_today(now)
        if shares[0] and shares[1] and _ratio(shares[0], shares[1]) > MAX_RATIO["shares"]:
            out.append(("stop", f"shares after splits {shares[0]:,.0f} to {shares[1]:,.0f}: a split not accounted for?"))
    for key, x in a.items():
        y = b.get(key)
        if x is None or y is None or x == y:
            continue
        if new_report:
            if key in MAX_RATIO and _ratio(x, y) > MAX_RATIO[key]:
                out.append(("stop", f"{key} {x:,.0f} to {y:,.0f}"))
        elif (change := abs(y - x) / max(abs(x), 1)) > SAME_FILING_NOTE:
            level = "stop" if change > SAME_FILING_STOP else "note"
            out.append((level, f"{key} {x:,.0f} to {y:,.0f}, read from the same report"))
    caps = was["market"].get("market_cap"), now["market"].get("market_cap")
    if caps[0] and caps[1] and _ratio(caps[0], caps[1]) > MAX_CAP_RATIO:
        out.append(("stop", f"market cap {caps[0]:,.0f} to {caps[1]:,.0f}"))
    return out


def parse_accept(items: list[str]) -> dict[str, str]:
    """"7203: reason; 9432: reason" -> {"7203": "reason", "9432": "reason"}. The
    form on GitHub has one box, so ";" separates companies. The reason is not optional."""
    out = {}
    for item in (part for text in items for part in text.split(";") if part.strip()):
        code, _, reason = item.partition(":")
        if not code.strip() or not reason.strip():
            raise ValueError(f'write it as "CODE: reason", with ";" between companies, not {item.strip()!r}')
        out[code.strip().upper()] = reason.strip()
    return out


def stops(findings: list[Finding], accepted: dict[str, str]) -> list[Finding]:
    """The findings that still block, after what a person has explained. A
    finding about the whole file can't be explained away."""
    return [f for f in findings if f.level == "stop" and f.code not in accepted]
