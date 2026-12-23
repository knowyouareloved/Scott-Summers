"""How many mapping mistakes would the checks catch?

    python -m pipeline.checks_experiment     # writes data/checks_measured.json

A check that never fires looks exactly like data that is always right. So this
takes the real, hand-verified numbers, plants one realistic mistake at a time,
recomputes everything downstream the way the pipeline would, and asks whether
any check got worse. Software testers do the same with code and call it mutation
testing: change the program on purpose and see whether a test notices.

Wherever the filing itself contains the wrong figure (the parent company's
revenue, one segment's depreciation, equity including minorities), that real
figure is planted, because that is what a wrong mapping would pick up. Two kinds
are made up and say so: "last year's column" (7% lower) and "thousands read as
yen" (1,000 times too small).
"""
from __future__ import annotations

import copy
import json
import re
from collections.abc import Iterator
from pathlib import Path

from .checks import DATA, DURATION, INSTANT, Filing, check_company, load_facts, parts

KINDS = {
    "debt_line": ("One borrowing or lease line is not mapped", "有利子負債の1行が未対応"),
    "lease_twice": ("Lease liabilities counted twice", "リース負債の二重計上"),
    "revenue_part": ("A partial sales line used as revenue", "売上高の一部の行を使用"),
    "parent_only": ("Parent-company figure instead of the group's", "連結ではなく単体の数値を使用"),
    "segment": ("One segment's figure instead of the group's", "連結ではなく1セグメントの数値を使用"),
    "last_year": ("Last year's column (made up: 7% lower)", "前期の列を使用（仮定：7%減）"),
    "unit": ("Thousands read as yen (made up)", "千円単位を円と誤読（仮定）"),
    "sign": ("Profit and loss mixed up", "損益の符号の取り違え"),
    "equity_with_nci": ("Equity including minority shareholders", "非支配株主持分を含む純資産を使用"),
    "nci_zero": ("Minority interests missed", "非支配株主持分の欠落"),
    "ni_with_nci": ("Net income including minority shareholders", "非支配株主分を含む純利益を使用"),
    "da_sga": ("Depreciation in overheads only", "販管費の減価償却費のみを使用"),
    "da_goodwill": ("Goodwill amortisation not added back", "のれん償却額の足し戻し漏れ"),
    "treasury": ("Treasury shares not deducted", "自己株式の控除漏れ"),
    "cash_deposits": ("Bank deposits instead of cash and equivalents", "現金同等物ではなく現預金を使用"),
    "gross_profit": ("Gross profit instead of operating income", "営業利益ではなく売上総利益を使用"),
    "split": ("Share split after year end missed", "期末後の株式分割の反映漏れ"),
}


def recompute(rec: dict) -> dict:
    """EBITDA, market value, EV and multiples from the (planted) financials."""
    f, m = rec["financials"], rec["market"]
    f["ebitda"] = (f["operating_income"] + f["d_and_a"]
                   if f.get("operating_income") is not None and f.get("d_and_a") is not None else None)
    mc = m["price"] * f["shares_outstanding"] * (m.get("split_adjustment") or 1)
    ev = mc + f["total_debt"] + (f["non_controlling_interests"] or 0) - f["cash"]
    ev += (rec.get("bridge") or {}).get("preferred_equity") or 0
    m["market_cap"], m["enterprise_value"] = mc, ev
    rec["multiples"] = {k: (n / f[d] if f.get(d) and f[d] > 0 else None) for k, n, d in
                        [("ev_sales", ev, "revenue"), ("ev_ebitda", ev, "ebitda"),
                         ("pe", mc, "net_income"), ("pb", mc, "total_equity")]}
    return rec


def mistakes(rec: dict, facts: list) -> Iterator[tuple[str, str, dict]]:
    """(kind, what exactly, the record with that one mistake in it)"""
    f, fin = Filing(facts), rec["financials"]

    def plant(metric: str, value: float, element: str | None = None) -> dict:
        r = copy.deepcopy(rec)
        r["financials"][metric] = value
        if element:
            r["provenance"][metric] = element
        return recompute(r)

    def differs(metric: str, v: float | None) -> bool:
        return v is not None and fin.get(metric) is not None and abs(v - fin[metric]) > 1e-6 * abs(fin[metric])

    # debt: drop each line in turn, or count the leases again
    prov = (rec["provenance"].get("total_debt") or "").split(" + ")
    for p in prov:
        name = p.strip().split(":", 1)[-1]
        v = f.cur.get(name, (None, 0))[1]
        if v and len(prov) > 1:
            yield "debt_line", f"{name} left out", plant(
                "total_debt", fin["total_debt"] - v, " + ".join(x for x in prov if x != p))
    note_leases = (rec.get("bridge") or {}).get("lease_liabilities") or 0
    if note_leases and any("TextBlock [" in p and "リース" in p for p in prov):
        yield "debt_line", "leases printed only in a note left out", plant(
            "total_debt", fin["total_debt"] - note_leases, " + ".join(p for p in prov if "TextBlock [" not in p))
    leases = sum(f.cur[n][1] for n in parts(rec["provenance"].get("total_debt"))
                 if n in f.cur and re.match(r"Lease", n))
    if leases:
        yield "lease_twice", "leases added again", plant("total_debt", fin["total_debt"] + leases)

    # revenue: every other sales line of the income statement
    for name, (el, v) in f.cur.items():
        if re.search(r"^(NetSales|OperatingRevenue\d?|Sales(Of|From|Revenue)\w*|\w*Revenues?\w*IFRS)$", name) \
                and not re.search(r"Cost|Intersegment|External|SummaryOf|Finance(In|Co)|Deferred", name) \
                and v and v > 0 and differs("revenue", v):
            yield "revenue_part", f"revenue from {name}", plant("revenue", v, el)

    # the same element, but for the parent company or for one segment
    for metric in ("revenue", "operating_income", "d_and_a", "net_income", "cash", "total_equity"):
        own = parts(rec["provenance"].get(metric))
        jgaap = {"revenue": ["NetSales", "OperatingRevenue1"], "operating_income": ["OperatingIncome"],
                 "cash": ["CashAndDeposits"], "net_income": ["NetIncomeLossSummaryOfBusinessResults"],
                 "total_equity": ["NetAssetsSummaryOfBusinessResults", "ShareholdersEquity"]}.get(metric, [])
        done = set()
        for x in facts:
            base, _, member = x.context.partition("_")
            if base not in (DURATION, INSTANT) or not member:
                continue
            n = x.number()
            if n is None:
                continue
            if member == "NonConsolidatedMember" and x.local in own + jgaap and "parent" not in done \
                    and differs(metric, n):
                done.add("parent")
                yield "parent_only", f"{metric} of the parent company", plant(metric, n)
            elif "Segment" in member and not re.search("ReportableSegmentsMember|NotIncluded|Total", member) \
                    and x.local in own + ["DepreciationAndAmortizationOperatingExpensesIFRS",
                                          "DepreciationSegmentInformation", "RevenuesFromExternalCustomers",
                                          "RevenueFromExternalCustomersIFRS"] \
                    and "segment" not in done and n and differs(metric, n) \
                    and (("Depreciation" in x.local) == (metric == "d_and_a")) and metric in ("revenue", "d_and_a"):
                done.add("segment")
                yield "segment", f"{metric} of one segment", plant(metric, n)

    for metric in ("revenue", "operating_income", "d_and_a", "net_income", "cash", "total_equity", "total_debt"):
        if fin.get(metric):
            yield "last_year", f"{metric} of last year", plant(metric, fin[metric] * 0.93)
            yield "unit", f"{metric} in thousands", plant(metric, fin[metric] / 1000)
    for metric in ("net_income", "operating_income"):
        if fin.get(metric):
            yield "sign", f"{metric} sign flipped", plant(metric, -fin[metric])

    nci = fin.get("non_controlling_interests") or 0
    if nci:
        if fin.get("total_equity") is not None:
            yield "equity_with_nci", "equity includes minorities", plant("total_equity", fin["total_equity"] + nci)
        yield "nci_zero", "minorities missed", plant("non_controlling_interests", 0.0)
    minority = f.first(r"^ProfitLossAttributableToNonControllingInterests(IFRS)?$")[1]
    if minority and fin.get("net_income") is not None:
        yield "ni_with_nci", "profit includes minorities", plant("net_income", fin["net_income"] + minority)
    sga_el, sga = f.first(r"^Depreciation(AndAmortization)?SGA(IFRS)?$")
    if sga and differs("d_and_a", sga):
        yield "da_sga", "depreciation in overheads only", plant("d_and_a", sga, sga_el)
    goodwill = f.first(r"^AmortizationOfGoodwillOpeCF$")[1]
    if goodwill and any("Goodwill" in p for p in parts(rec["provenance"].get("d_and_a"))):
        yield "da_goodwill", "no goodwill amortisation", plant(
            "d_and_a", fin["d_and_a"] - goodwill,
            " + ".join(p for p in rec["provenance"]["d_and_a"].split(" + ") if "Goodwill" not in p))
    deposits = f.first(r"^CashAndDeposits$")[1]
    if deposits is not None and differs("cash", deposits):
        yield "cash_deposits", "cash and deposits", plant("cash", deposits, "jppfs_cor:CashAndDeposits")
    gross = f.first(r"^GrossProfit(IFRS)?$")[1]
    if gross and fin.get("operating_income") is not None:
        yield "gross_profit", "gross profit", plant("operating_income", gross)
    for x in facts:
        if x.local == "TotalNumberOfSharesHeldTreasurySharesEtc" and x.context == INSTANT and x.number():
            yield "treasury", "treasury shares kept in", plant(
                "shares_outstanding", fin["shares_outstanding"] + x.number())
            break
    if (rec["market"].get("split_adjustment") or 1) != 1:
        r = copy.deepcopy(rec)
        r["market"].pop("split_adjustment")
        yield "split", "split missed", recompute(r)


# Last year's figure is printed right next to this year's, so a check that looks
# for the number in the text would pass on a REAL last-year mistake. The planted
# value is made up and not printed: counting those checks would flatter us.
NOT_EVIDENCE = {"last_year": {"operating_income_text", "net_income_text", "debt_schedule"}}
RANK = {"skip": 0, "pass": 0, "warn": 1, "error": 2}


def measure(comps: dict, data: Path = DATA) -> dict:
    by = {k: {"planted": 0, "caught": 0, "material": 0, "material_caught": 0} for k in KINDS}
    missed = []
    as_of = comps["generated_at"][:10]
    for code, rec in comps["companies"].items():
        facts = load_facts(code, data) if rec.get("doc_id") else None
        if not facts:
            continue
        rec = recompute(copy.deepcopy(rec))
        before = {c.id: RANK[c.status] for c in check_company(rec, facts, as_of)}
        for kind, what, bad in mistakes(rec, facts):
            after = check_company(bad, facts, as_of)
            ignore = NOT_EVIDENCE.get(kind, set())
            caught = any(RANK[c.status] > before.get(c.id, 0) for c in after if c.id not in ignore)
            moved = []
            for k, old in rec["multiples"].items():
                new = bad["multiples"][k]
                if (old is None) != (new is None) or old and abs(new / old - 1) >= 0.05:
                    moved.append(k)
            t = by[kind]
            t["planted"] += 1
            t["caught"] += caught
            t["material"] += bool(moved)
            t["material_caught"] += bool(moved) and caught
            if moved and not caught:
                missed.append(f"{code} {rec['name_en']}: {what} ({', '.join(moved)})")
    tot = {k: sum(t[k] for t in by.values()) for k in ("planted", "caught", "material", "material_caught")}
    by_type = {k: {"en": en, "ja": ja, **by[k]} for k, (en, ja) in KINDS.items()}
    return {**tot, "by_type": by_type, "missed_material": missed}


HOW = ("`python -m pipeline.checks_experiment` plants one mistake at a time in the real, hand-verified "
       "numbers and asks whether any check gets worse. The wrong figures are mostly real ones from the same "
       "filing (the parent company's revenue, one segment's depreciation); two kinds are made up and say so.",
       "実際の数値に誤りを1つずつ混入させ、チェックが反応するかを測定しています。誤りの多くは同じ有価証券報告書に"
       "実在する別の数値（単体の売上高、1セグメントの減価償却費など）で、2種類だけは仮定の値です。")


# The same 724 mistakes against the first version of the checks (23 December 2026),
# before the misses were read and six checks were added for them.
FIRST_VERSION = {"planted": 724, "caught": 554, "material": 477, "material_caught": 380}


def main() -> None:
    comps = json.loads((DATA / "comps.json").read_text(encoding="utf-8"))
    m = measure(comps)
    notes = json.loads((DATA / "quality_notes.json").read_text(encoding="utf-8"))
    alarms = [n for c in notes["companies"].values() for n in c["checks"].values()]
    false = sum(n["kind"] == "false_alarm" for n in alarms)
    real = len(alarms) - false
    m["how_en"], m["how_ja"] = HOW
    m["first_version"] = FIRST_VERSION
    m["false_alarms"] = {
        "alarms": len(alarms), "false": false,
        "en": f"On the real data the checks raise {len(alarms)} alarms. Each was read against the filing: "
              f"{real} point at something a reader should know, {false} are false.",
        "ja": f"実データでは{len(alarms)}件の警告が出ます。原典と照合した結果、{real}件は読者が知るべき内容、{false}件は誤検知でした。"}
    (DATA / "checks_measured.json").write_text(json.dumps(m, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k, t in m["by_type"].items():
        print(f"{k:16s} planted {t['planted']:4d} caught {t['caught']:4d}  "
              f"material {t['material']:4d} caught {t['material_caught']:4d}")
    print("TOTAL", {k: m[k] for k in ("planted", "caught", "material", "material_caught")})
    print("\n".join(m["missed_material"]))


if __name__ == "__main__":
    main()
