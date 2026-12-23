"""How alike are the companies in each peer group? Writes data/peers.json.

    python -m pipeline.peers

A multiple only carries over from one company to another if the two are alike:
similar size, margins, growth and debt, and a year that ends at about the same
time. The site applies peer multiples to a target, so it owes the reader the
facts about how alike the peers really are. This module states them; it does
not drop anybody. Choosing the peers stays the reader's judgement.

Closeness between two companies is the plain average, over the measures both
have, of |difference| / (largest minus smallest in the whole universe). Size and
debt are compared on a log scale, because 10 against 20 is as far apart as
100 against 200. 0 = identical, 1 = as far apart as any two companies here.
"""
from __future__ import annotations

import json
import math
import statistics
from calendar import month_name
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"

MEASURES = {
    "revenue": ("Revenue (yen)", "売上高（円）"),
    "ebitda_margin": ("EBITDA margin", "EBITDAマージン"),
    "net_margin": ("Net margin", "純利益率"),
    "roe": ("Return on year-end equity", "ROE（期末自己資本）"),
    "growth": ("Revenue growth", "売上高成長率"),
    "debt_to_equity": ("Debt / owners' equity", "有利子負債÷自己資本"),
}
LOG = {"revenue", "debt_to_equity"}


def ratio(a: float | None, b: float | None) -> float | None:
    return a / b if a is not None and b else None


def measures(rec: dict) -> dict:
    f, prior = rec["financials"], rec.get("prior_year") or {}
    g = ratio(f.get("revenue"), prior.get("revenue"))
    return {
        "revenue": f.get("revenue"),
        "ebitda_margin": ratio(f.get("ebitda"), f.get("revenue")),
        "net_margin": ratio(f.get("net_income"), f.get("revenue")),
        "roe": ratio(f.get("net_income"), f.get("total_equity")),
        "growth": g - 1 if g else None,
        "debt_to_equity": ratio(f.get("total_debt"), f.get("total_equity")),
    }


def scaled(name: str, v: float | None) -> float | None:
    if v is None or name in LOG and v <= 0:
        return None
    return math.log(v) if name in LOG else v


def month_gap(a: str, b: str) -> int:
    """Months between two year ends, whatever the year: March and February are 1 apart."""
    d = abs(int(a[5:7]) - int(b[5:7]))
    return min(d, 12 - d)


def build(comps: dict, universe: dict) -> dict:
    got = {c: r for c, r in comps["companies"].items() if (r.get("financials") or {}).get("revenue")}
    m = {c: measures(r) for c, r in got.items()}
    span = {}
    for k in MEASURES:
        xs = [x for x in (scaled(k, m[c][k]) for c in m) if x is not None]
        span[k] = max(xs) - min(xs) if len(xs) > 1 else 0

    def distance(a: str, b: str) -> float | None:
        d = []
        for k in MEASURES:
            x, y = scaled(k, m[a][k]), scaled(k, m[b][k])
            if span[k] and x is not None and y is not None:
                d.append(abs(x - y) / span[k])
        return round(sum(d) / len(d), 3) if d else None

    sectors: dict[str, dict] = {}
    companies: dict[str, dict] = {}
    for sid, sec in universe["sectors"].items():
        codes = [c for c in sec["companies"] if c in got]
        stats = {}
        for k in MEASURES:
            by_code = {c: m[c][k] for c in codes if m[c][k] is not None}
            if by_code:
                lo, hi = min(by_code, key=lambda c: by_code[c]), max(by_code, key=lambda c: by_code[c])
                stats[k] = {"n": len(by_code), "min": by_code[lo], "median": statistics.median(by_code.values()),
                            "max": by_code[hi], "min_code": lo, "max_code": hi}
        ends = {c: got[c]["fiscal_year_end"] for c in codes if got[c].get("fiscal_year_end")}
        gaap: dict[str, list] = {}
        for c in codes:
            gaap.setdefault(got[c].get("accounting") or "?", []).append(c)
        sectors[sid] = {
            "n": len(codes), "not_fetched": [c for c in sec["companies"] if c not in got],
            "metrics": stats, "year_end_months": {c: int(e[5:7]) for c, e in ends.items()},
            "accounting": gaap, "notes": notes(sec, stats, ends, gaap),
        }
        for c in codes:
            near = sorted((distance(c, o), o) for o in codes if o != c and distance(c, o) is not None)
            companies[c] = {**{k: (round(v, 4) if v is not None and k != "revenue" else v)
                               for k, v in m[c].items()},
                            "closest": [{"code": o, "distance": d} for d, o in near],
                            "months_from": {o: month_gap(ends[c], ends[o]) for o in codes
                                            if o != c and c in ends and o in ends}}
    return {"schema": 1, "comps_generated_at": comps.get("generated_at"),
            "measures": {k: {"en": e, "ja": j} for k, (e, j) in MEASURES.items()},
            "sectors": sectors, "companies": companies}


def notes(sec: dict, stats: dict, ends: dict, gaap: dict) -> list[dict]:
    """The facts a reader should have before trusting the group, as sentences."""
    out = []

    def name(c: str, lang: str) -> str:
        x = sec["companies"][c]
        return x.get(f"short_{lang}") or x[f"name_{lang}"]

    r = stats.get("revenue")
    if r and r["n"] > 1 and r["max"] / r["min"] >= 3:
        x = r["max"] / r["min"]
        out.append({"id": "size", "en": f"{name(r['max_code'], 'en')} sells {x:.0f} times as much as {name(r['min_code'], 'en')}.",
                    "ja": f"{name(r['max_code'], 'ja')}の売上高は{name(r['min_code'], 'ja')}の{x:.0f}倍です。"})
    e = stats.get("ebitda_margin")
    if e and e["n"] > 1 and e["max"] - e["min"] >= 0.05:
        out.append({"id": "margin",
                    "en": f"EBITDA margins run from {e['min']:.0%} ({name(e['min_code'], 'en')}) to {e['max']:.0%} ({name(e['max_code'], 'en')}).",
                    "ja": f"EBITDAマージンは{e['min']:.0%}（{name(e['min_code'], 'ja')}）から{e['max']:.0%}（{name(e['max_code'], 'ja')}）まで開きがあります。"})
    d = stats.get("debt_to_equity")
    if d and d["n"] > 1 and d["max"] >= 1 and d["max"] / max(d["min"], 0.01) >= 4:
        out.append({"id": "debt",
                    "en": f"Debt is {d['max']:.1f} times equity at {name(d['max_code'], 'en')} and {d['min']:.1f} times at {name(d['min_code'], 'en')}.",
                    "ja": f"有利子負債は{name(d['max_code'], 'ja')}で自己資本の{d['max']:.1f}倍、{name(d['min_code'], 'ja')}で{d['min']:.1f}倍です。"})
    months = {c: int(x[5:7]) for c, x in ends.items()}
    if len(set(months.values())) > 1:
        common = statistics.mode(months.values())
        odd = [c for c in months if months[c] != common]
        out.append({"id": "year_end",
                    "en": "Fiscal years end in different months: " + ", ".join(
                        f"{name(c, 'en')} in {month_name[months[c]]}" for c in odd) + f"; the others in {month_name[common]}.",
                    "ja": "決算月が異なります：" + "、".join(f"{name(c, 'ja')}は{months[c]}月" for c in odd)
                          + f"、その他は{common}月です。"})
    if len(gaap) > 1:
        out.append({"id": "accounting",
                    "en": "Two or more accounting standards: " + "; ".join(
                        f"{ {'JGAAP': 'Japanese GAAP', 'USGAAP': 'US GAAP'}.get(g, g)} for {', '.join(name(c, 'en') for c in cs)}"
                        for g, cs in gaap.items()) + ".",
                    "ja": "会計基準が混在しています：" + "、".join(
                        f"{ {'JGAAP': '日本基準', 'USGAAP': '米国基準'}.get(g, g)}は{'・'.join(name(c, 'ja') for c in cs)}"
                        for g, cs in gaap.items()) + "。"})
    return out


def main() -> None:
    comps, universe = (json.loads((DATA / n).read_text(encoding="utf-8")) for n in ("comps.json", "universe.json"))
    p = build(comps, universe)
    (DATA / "peers.json").write_text(json.dumps(p, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for sid, s in p["sectors"].items():
        print(f"{sid}: {s['n']} companies, {len(s['not_fetched'])} not fetched yet")
        for n in s["notes"]:
            print("   ", n["en"], "\n    ", n["ja"])


if __name__ == "__main__":
    main()
