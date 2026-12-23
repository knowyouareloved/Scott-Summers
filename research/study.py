"""Recompute every number of docs/METHODS.md, independently of src/*.js.

    python -m research.study            # print the tables
    python -m research.study --write    # also freeze inputs and results in research/out/

The JavaScript modules compute the same things for the site. Here they are
written again from the definitions, by different algorithms where one exists
(brute force over all resamples, itertools subsets, fractions from math.comb),
and tests/research.test.mjs checks that the two agree on the frozen inputs. The
inputs are frozen so that a monthly data refresh cannot break the check.
"""
from __future__ import annotations

import argparse
import itertools
import json
import math
import random
import statistics as st
from collections import Counter

from .bridge_items import OUT as BRIDGE
from .facts import ROOT, load_comps

FROZEN = ROOT / "research" / "out"
METHODS = ("ev_sales", "ev_ebitda", "pe", "pb")
METRIC = {"ev_sales": "revenue", "ev_ebitda": "ebitda", "pe": "net_income", "pb": "total_equity"}


# ---- inputs ----------------------------------------------------------------
def snapshot() -> dict:
    """The part of comps.json and bridge.json the study uses."""
    comps, extra = load_comps(), json.loads(BRIDGE.read_text(encoding="utf-8"))["companies"]
    out = {}
    for code, c in comps.items():
        if not (c.get("market") or {}).get("market_cap"):
            continue
        out[code] = {k: c.get(k) for k in ("code", "name_en", "sector", "doc_id", "accounting", "fiscal_year_end",
                                           "financials", "market", "multiples", "bridge")}
        out[code]["extra"] = {k: v for k, v in extra.get(code, {}).items() if k != "provenance"}
    return out


# ---- multiples and bridge ---------------------------------------------------
def item(c: dict, name: str):
    """A bridge item: the pipeline's tagged value first, then research's."""
    v = (c.get("bridge") or {}).get(name)
    return c["extra"].get(name) if v is None else v


def simple_ev(c: dict) -> float:
    f = c["financials"]
    return c["market"]["market_cap"] + f["total_debt"] + (f["non_controlling_interests"] or 0) - f["cash"]


def view(c: dict, name: str) -> dict:
    """EV and matching metrics in one of the three views."""
    f, fin = c["financials"], c["extra"].get("finance") or {}
    ev, revenue, ebitda = simple_ev(c), f["revenue"], f["ebitda"]
    out_fin = name == "industrial" and (fin.get("industrial_debt") is not None or fin.get("debt") is not None)
    if out_fin:
        debt = fin["industrial_debt"] if fin.get("industrial_debt") is not None else f["total_debt"] - fin["debt"]
        cash = fin["industrial_cash"] if fin.get("industrial_cash") is not None else f["cash"]
        ev = (c["market"]["market_cap"] + debt + (f["non_controlling_interests"] or 0) - cash - (fin.get("equity") or 0))
        revenue = revenue - fin["revenue"]
        if ebitda is not None and None not in (fin.get("operating_income"), fin.get("d_and_a")):
            ebitda = ebitda - fin["operating_income"] - fin["d_and_a"] - (fin.get("goodwill_amortization") or 0)
        else:
            ebitda = None
    if name != "simple":
        ev += (item(c, "preferred_equity") or 0) if "preferred_equity" in ADJUSTED_ITEMS else 0
        ev -= (item(c, "equity_method_investments") or 0) - ((fin.get("equity_method_investments") or 0) if out_fin else 0)
        pension = fin.get("industrial_pension") if out_fin else None
        pension = item(c, "pension_liability") if pension is None else pension
        ev += (pension or 0) - ((item(c, "pension_asset") or 0) if pension is not None else 0)
        ev -= item(c, "short_term_investments") or 0

    def over(metric, floor=0.0):
        return ev / metric if metric is not None and metric > 0 and metric >= floor and ev > 0 else None

    return {"ev": ev, "revenue": revenue, "ebitda": ebitda, "applies": name != "industrial" or out_fin,
            "ev_sales": over(revenue), "ev_ebitda": over(ebitda, 0.01 * revenue)}


ADJUSTED_ITEMS = ("equity_method_investments", "pension_liability", "short_term_investments")


def comparable_income(c: dict) -> float | None:
    ni = c["financials"]["net_income"]
    if ni is None:
        return None
    continuing = item(c, "net_income_continuing")
    goodwill = item(c, "goodwill_amortization") or 0
    return (ni if continuing is None else continuing) + (goodwill if c["accounting"] == "JGAAP" else 0)


def implied(c: dict, method: str, multiple: float, which: str = "simple") -> float | None:
    """Implied price, computed as price * (implied equity / market cap)."""
    price, mcap = c["market"]["price"], c["market"]["market_cap"]
    if method in ("pe", "pb"):
        metric = c["financials"][METRIC[method]]
        return None if metric is None else price * multiple * metric / mcap
    v = view(c, which)
    metric = v[METRIC[method]]
    return None if metric is None else price * (multiple * metric - (v["ev"] - mcap)) / mcap


# ---- small samples ----------------------------------------------------------
def harmonic(xs):
    return len(xs) / math.fsum(1 / x for x in xs)


def coverage(n: int, k: int = 1) -> float:
    return 1 - 2 * sum(math.comb(n, i) for i in range(k)) / 2 ** n


def bootstrap_brute(xs: list[float], level=0.95) -> dict:
    """All n^n resamples, literally."""
    count = Counter(st.median(s) for s in itertools.product(xs, repeat=len(xs)))
    total, acc, qs = len(xs) ** len(xs), 0, {}
    a = (1 - level) / 2
    for value in sorted(count):
        acc += count[value]
        for q in (a, 1 - a):
            if q not in qs and acc / total >= q - 1e-12:
                qs[q] = value
    return {"lo": qs[a], "hi": qs[1 - a], "distinct": len(count)}


def fragility(c: dict, peers: list[dict], method: str) -> dict:
    pairs = [(p["code"], p["multiples"][method]) for p in peers if p["multiples"].get(method) is not None]
    xs, price = [x for _, x in pairs], c["market"]["price"]
    if len(xs) < 3:
        return {"level": "too_few", "n": len(xs)}
    mid = implied(c, method, st.median(xs)) if c["financials"][METRIC[method]] is not None else None
    if mid is None or mid <= 0:
        return {"level": "not_usable", "n": len(xs)}

    def above(multiple):
        return price >= implied(c, method, multiple)

    base = above(st.median(xs))
    sets = [s for r in range(2, len(xs) + 1) for s in itertools.combinations(xs, r)]
    same = sum(above(st.median(s)) == base for s in sets)
    flippers = [code for i, (code, _) in enumerate(pairs) if above(st.median(xs[:i] + xs[i + 1:])) != base]
    if flippers:
        level = "flips"
    elif all(above(x) == base for x in xs):
        level = "unanimous"
    else:
        level = "steady" if same / len(sets) >= 0.9 else "fragile"
    return {"level": level, "n": len(xs), "side": "above" if base else "below", "premium": price / mid - 1,
            "same": same, "total": len(sets), "flippers": flippers}


def simulate(n: int, sigma: float, draws=40_000, seed=7) -> dict:
    """Lognormal peers with true median 1: bias and typical error of each average."""
    rng = random.Random(f"{seed}/{n}/{sigma}")
    got = {"median": [], "harmonic": [], "mean": []}
    for _ in range(draws):
        xs = [math.exp(rng.gauss(0, sigma)) for _ in range(n)]
        got["median"].append(st.median(xs))
        got["harmonic"].append(harmonic(xs))
        got["mean"].append(st.fmean(xs))
    return {k: {"bias": st.fmean(v) - 1, "rmse_log": math.sqrt(st.fmean(math.log(x) ** 2 for x in v))} for k, v in got.items()}


# ---- pricing errors ---------------------------------------------------------
def errors(cs: dict, own, imply, average=st.median) -> dict:
    out = {}
    for code, c in cs.items():
        peers = [own(p) for q, p in cs.items() if q != code and p["sector"] == c["sector"]]
        peers = [x for x in peers if x is not None]
        if own(c) is None or len(peers) < 2:
            continue
        value = imply(c, average(peers))
        out[code] = math.inf if value <= 0 else abs(math.log(value / c["market"]["price"]))
    return out


def summary(errs: dict) -> dict:
    v = sorted(errs.values())
    n = len(v)
    k = max([1] + [k for k in range(1, n // 2 + 1) if coverage(n, k) >= 0.95])
    return {"n": n, "failed": sum(math.isinf(x) for x in v), "median": st.median(v), "lo": v[k - 1], "hi": v[n - k],
            "coverage": coverage(n, k)}


def sign_p(w: int, l: int) -> float:
    return 1.0 if w + l == 0 else min(1.0, 2 * sum(math.comb(w + l, i) for i in range(min(w, l) + 1)) / 2 ** (w + l))


def holm(ps: list[float]) -> list[float]:
    """Straight from the definition: max over smaller p-values of (m - rank) p."""
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj = {i: max(min(1.0, ps[j] * (len(ps) - r)) for r, j in enumerate(order[:pos + 1])) for pos, i in enumerate(order)}
    return [adj[i] for i in range(len(ps))]


def compare(cs: dict, table: dict) -> list[dict]:
    rows = []
    for a, b in itertools.combinations(table, 2):
        both = [c for c in table[a] if c in table[b]]
        w = sum(table[a][c] < table[b][c] for c in both)
        l = sum(table[a][c] > table[b][c] for c in both)
        sw = sl = 0
        for s in {cs[c]["sector"] for c in both}:
            ma, mb = (st.median(table[m][c] for c in both if cs[c]["sector"] == s) for m in (a, b))
            sw, sl = sw + (ma < mb), sl + (ma > mb)
        rows.append({"a": a, "b": b, "n": len(both), "wins": w, "losses": l, "p": sign_p(w, l),
                     "sector_wins": sw, "sector_losses": sl, "sector_p": sign_p(sw, sl)})
    for r, p in zip(rows, holm([r["p"] for r in rows])):
        r["p_holm"] = p
    return rows


# ---- fundamentals -----------------------------------------------------------
def line(points) -> dict | None:
    if len(points) < 3:
        return None
    xs, ys = zip(*points)
    slope, intercept = st.linear_regression(xs, ys)
    return {"n": len(points), "slope": slope, "intercept": intercept, "r2": st.correlation(xs, ys) ** 2}


def ranks(vs):
    order = sorted(vs)
    return [(order.index(v) + 1 + len(order) - order[::-1].index(v)) / 2 for v in vs]


def fit(points: dict, cs: dict) -> dict:
    """points: code -> (x, y)."""
    out = line(list(points.values()))
    drop = {c: line([p for d, p in points.items() if d != c]) for c in points}
    sectors = {s: line([p for d, p in points.items() if cs[d]["sector"] != s]) for s in {cs[c]["sector"] for c in points}}
    lo, hi = min(drop, key=lambda c: drop[c]["slope"]), max(drop, key=lambda c: drop[c]["slope"])
    xs, ys = zip(*points.values())
    out.update(rank=st.correlation(ranks(xs), ranks(ys)),
               slope_lo=drop[lo]["slope"], without_lo=lo, slope_hi=drop[hi]["slope"], without_hi=hi,
               sector_lo=min(f["slope"] for f in sectors.values()), sector_hi=max(f["slope"] for f in sectors.values()))
    return out


def study(cs: dict) -> dict:
    def peers(c):
        return [p for p in cs.values() if p["sector"] == c["sector"] and p is not c]

    simple = {m: errors(cs, lambda c, m=m: c["multiples"].get(m), lambda c, x, m=m: implied(c, m, x)) for m in METHODS}
    harm = {m: errors(cs, lambda c, m=m: c["multiples"].get(m), lambda c, x, m=m: implied(c, m, x), harmonic) for m in METHODS}

    def ev_view(which, m):
        return errors(cs, lambda c: view(c, which)[m], lambda c, x: implied(c, m, x, which))

    def pe_comparable():
        def own(c):
            e = comparable_income(c)
            return c["market"]["market_cap"] / e if e and e > 0 else None
        return errors(cs, own, lambda c, x: c["market"]["price"] * x * comparable_income(c) / c["market"]["market_cap"])

    variants = {"ev_ebitda simple": ev_view("simple", "ev_ebitda"), "ev_ebitda adjusted": ev_view("adjusted", "ev_ebitda"),
                "ev_ebitda industrial": ev_view("industrial", "ev_ebitda"),
                "ev_sales simple": ev_view("simple", "ev_sales"), "ev_sales adjusted": ev_view("adjusted", "ev_sales"),
                "ev_sales industrial": ev_view("industrial", "ev_sales"),
                "pe reported": simple["pe"], "pe comparable": pe_comparable()}
    roe = {c: (d["financials"]["net_income"] / d["financials"]["total_equity"], d["multiples"]["pb"])
           for c, d in cs.items() if d["multiples"].get("pb") is not None and d["financials"]["net_income"] is not None}
    margin = {c: (d["financials"]["ebitda"] / d["financials"]["revenue"], d["multiples"]["ev_ebitda"])
              for c, d in cs.items() if d["multiples"].get("ev_ebitda") is not None}
    return {
        "views": {c: {v: {k: x for k, x in view(d, v).items() if k in ("ev", "ev_sales", "ev_ebitda", "applies")}
                      for v in ("simple", "adjusted", "industrial")} for c, d in cs.items()},
        "comparable_pe": {c: (lambda e: d["market"]["market_cap"] / e if e and e > 0 else None)(comparable_income(d))
                          for c, d in cs.items()},
        "fragility": {c: {m: fragility(d, peers(d), m) for m in METHODS} for c, d in cs.items()},
        "bootstrap": {c: bootstrap_brute(xs) for c, d in cs.items()
                      if 2 <= len(xs := [p["multiples"]["pb"] for p in peers(d) if p["multiples"]["pb"] is not None]) <= 5},
        "errors": {m: summary(e) for m, e in simple.items()},
        "errors_harmonic": {m: summary(e) for m, e in harm.items()},
        "errors_by_sector": {s: {m: st.median(v) if (v := [e for c, e in simple[m].items() if cs[c]["sector"] == s]) else None
                                 for m in METHODS} for s in sorted({d["sector"] for d in cs.values()})},
        "errors_variants": {k: summary(v) for k, v in variants.items()},
        "variant_pairs": {f"{a} vs {b}": compare(cs, {a: variants[a], b: variants[b]})[0] for a, b in
                          (("ev_ebitda adjusted", "ev_ebitda simple"), ("ev_ebitda industrial", "ev_ebitda simple"),
                           ("ev_sales adjusted", "ev_sales simple"), ("ev_sales industrial", "ev_sales simple"),
                           ("pe comparable", "pe reported"))},
        "pairs": compare(cs, simple),
        "pb_roe": fit(roe, cs), "pb_roe_without_9983": fit({c: p for c, p in roe.items() if c != "9983"}, cs),
        "ev_ebitda_margin": fit(margin, cs),
        "implied_r": {c: {str(g): (g + (x - g) / y if x > g else None) for g in (0, 0.01, 0.02)} for c, (x, y) in roe.items()},
    }


def jsonable(x):
    """inf has no JSON form: written as the string 'inf'."""
    if isinstance(x, dict):
        return {k: jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [jsonable(v) for v in x]
    return "inf" if isinstance(x, float) and math.isinf(x) else x


def f(x, spec=".2f"):
    return "n/m" if x is None else "fails" if isinstance(x, float) and math.isinf(x) else format(x, spec)


def show(cs: dict, r: dict) -> None:
    print("== EV views (JPY bn, EV/EBITDA) and P/E")
    for c, d in cs.items():
        v = r["views"][c]
        print(c, d["name_en"][:18].ljust(18), *[f"{v[k]['ev'] / 1e9:8.0f} {f(v[k]['ev_sales']):>5} {f(v[k]['ev_ebitda'], '.1f'):>5} |" for k in v],
              "P/E", f(d["multiples"]["pe"], ".1f"), "->", f(r["comparable_pe"][c], ".1f"))
    print("== fragility", {m: dict(Counter(x[m]["level"] for x in r["fragility"].values())) for m in METHODS})
    for name in ("errors", "errors_harmonic", "errors_variants"):
        print("==", name)
        for m, s in r[name].items():
            print(f"  {m:22s} n={s['n']:2d} failed={s['failed']} median={f(s['median'])} [{f(s['lo'])}, {f(s['hi'])}] {s['coverage']:.1%}")
    print("== by sector", json.dumps({s: {m: f(x) for m, x in v.items()} for s, v in r["errors_by_sector"].items()}))
    for p in r["pairs"]:
        print("  ", {k: round(v, 4) if isinstance(v, float) else v for k, v in p.items()})
    for k, p in r["variant_pairs"].items():
        print("  ", k, {k: round(v, 4) if isinstance(v, float) else v for k, v in p.items() if k not in "ab"})
    for k in ("pb_roe", "pb_roe_without_9983", "ev_ebitda_margin"):
        print("==", k, {a: round(b, 3) if isinstance(b, float) else b for a, b in r[k].items()})
    print("== implied r", {c: {g: f(x, ".1%") for g, x in v.items()} for c, v in r["implied_r"].items()})


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--simulate", action="store_true", help="also run the seeded simulations")
    args = ap.parse_args()
    cs = snapshot()
    result = study(cs)
    show(cs, result)
    if args.simulate:
        for n in (3, 5, 9):
            for sigma in (0.4, 0.8):
                s = simulate(n, sigma)
                print(n, sigma, {k: {a: round(b, 3) for a, b in v.items()} for k, v in s.items()})
    if args.write:
        FROZEN.mkdir(parents=True, exist_ok=True)
        (FROZEN / "inputs.json").write_text(json.dumps(cs, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        (FROZEN / "results.json").write_text(json.dumps(jsonable(result), indent=1) + "\n", encoding="utf-8")
        print("wrote", FROZEN.relative_to(ROOT))


if __name__ == "__main__":
    main()
