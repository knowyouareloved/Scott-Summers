"""Collect the items the enterprise-value bridge needs beyond comps.json.

    python -m research.bridge_items        # writes data/research/bridge.json

Every value is read from the committed filing facts, never typed by hand, and carries the element or the sentence it came from. An item the
filing facts don't contain is null: the site then says "not available".

Two sources:
  tagged facts   associates, their profit, pensions, minority profit, goodwill
                 amortisation, and the finance segment's revenue, profit, D&A
  MD&A tables    the finance arm's debt, cash and equity. Toyota prints a full
                 split balance sheet; Honda and Nissan give single figures.
"""
from __future__ import annotations

import json
import re
import sys

from .facts import END, ROOT, YEAR, Filing, load_comps, source, table_numbers, yen_words

OUT = ROOT / "data" / "research" / "bridge.json"
MDA = "ManagementAnalysisOfFinancialPositionOperatingResultsAndCashFlowsTextBlock"

IFRS, JP, CRP = "jpigp_cor:", "jppfs_cor:", "jpcrp_cor:"

# (element, context) in order of preference.
ITEMS = {
    "equity_method_investments": [
        (IFRS + "InvestmentsAccountedForUsingEquityMethodIFRS", END),
        # J-GAAP: the segment note's total. EDINET files this balance under a
        # duration context, odd but correct.
        (CRP + "InvestmentsInEntitiesAccountedForUsingEquityMethod", YEAR),
    ],
    "equity_method_income": [(IFRS + "ShareOfProfitLossOfInvestmentsAccountedForUsingEquityMethodIFRS", YEAR)],
    "pension_liability": [
        (IFRS + "RetirementBenefitLiabilityNCLIFRS", END),
        (IFRS + "DefinedBenefitLiabilityNCLIFRS", END),
        (JP + "NetDefinedBenefitLiability", END),
    ],
    "nci_income": [
        (IFRS + "ProfitLossAttributableToNonControllingInterestsIFRS", YEAR),
        (JP + "ProfitLossAttributableToNonControllingInterests", YEAR),
    ],
    # J-GAAP only: IFRS does not amortise goodwill. Used to compare earnings, not
    # to rebuild EBITDA (the pipeline already does that where it is needed).
    "goodwill_amortization": [
        (JP + "AmortizationOfGoodwillOpeCF", YEAR),
        (JP + "AmortizationOfGoodwillSGA", YEAR),
    ],
}
# In J-GAAP cash flows the share of associates' profit is a deduction.
ASSOCIATES_INCOME_CF = JP + "EquityInEarningsLossesOfAffiliatesOpeCF"

FINANCE_MEMBER = r"(FinancialServices|SalesFinancing)\w*ReportableSegments?Member"
FINANCE_CODES = ("7203", "7267", "7201", "8267", "3382")

SEGMENT_REVENUE = [
    "jpcrp030000-asr_E02144-000:OperatingRevenueFromExternalCustomersIFRS",
    IFRS + "RevenueFromExternalCustomersIFRS",
    CRP + "RevenuesFromExternalCustomers",
]
SEGMENT_PROFIT = [IFRS + "OperatingProfitLossIFRS", JP + "OperatingIncome"]
SEGMENT_DA = [IFRS + "DepreciationAndAmortizationOperatingExpensesIFRS", CRP + "DepreciationSegmentInformation"]
SEGMENT_GOODWILL = [
    JP + "AmortizationOfGoodwillSGA",
    "jpcrp030000-asr_E03061-000:AmortizationOfGoodwillAmortizationAndUnamortizedBalanceOfGoodwillForEachReportableSegment",
]
SEGMENT_DEBT = [
    "jpcrp030000-asr_E03061-000:SegmentInterestBearingLiabilities",
    "jpcrp030000-asr_E03462-000:SegmentLiabilitiesSegmentInformation",
]


def between(text: str, start: str, end: str, after: int = 0) -> str:
    i = text.index(start, after) + len(start)
    return text[i:text.index(end, i)]


def current(text: str, label: str, last: bool = False) -> float:
    """This year's figure (yen) of a two-year table row given in ¥ million.
    `last` takes the final match: 流動資産合計 also contains 資産合計."""
    i = (text.rindex(label) if last else text.index(label)) + len(label)
    prior_and_current = table_numbers(text[i:i + 40])
    return prior_and_current[1] * 1e6


def toyota_split(filing: Filing) -> tuple[dict, dict]:
    """自動車等セグメントと金融セグメントを区分した連結財政状態計算書."""
    text = filing.text(MDA)
    sheet = text[text.index("金融セグメントを区分した連結財政状態計算書"):]
    auto_a = between(sheet, "(自動車等)", "(金融)")
    fin_a = between(sheet, "(金融)", "(消去)")
    rest = sheet[sheet.index("負債    (自動車等)"):]
    auto_l = between(rest, "(自動車等)", "(金融)")
    fin_l = between(rest, "(金融)", "(消去)")

    def debt(block: str) -> float:
        short, long = block.split("非流動負債  ", 1)
        return current(short, "有利子負債") + current(long, "有利子負債")

    assets, liabilities = current(fin_a, "資産合計", last=True), current(fin_l, "負債合計", last=True)
    where = "MD&A, 自動車等セグメントと金融セグメントを区分した連結財政状態計算書"
    out = {
        "industrial_debt": debt(auto_l), "industrial_cash": current(auto_a, "現金及び現金同等物"),
        "industrial_securities": current(auto_a, "その他の金融資産"),
        "industrial_pension": current(auto_l, "退職給付に係る負債"),
        "debt": debt(fin_l), "cash": current(fin_a, "現金及び現金同等物"),
        "assets": assets, "liabilities": liabilities,
        "equity": assets - liabilities, "equity_basis": "reported",
    }
    return out, {k: where for k in out if k != "equity_basis"}


def sentence(text: str, pattern: str) -> tuple[float, str]:
    m = re.search(pattern, text)
    if not m:
        raise ValueError(f"sentence not found: {pattern}")
    return yen_words(m[0]), "MD&A: " + m[0]


def honda_split(filing: Filing) -> tuple[dict, dict]:
    text = filing.text(MDA)
    amount = r"[\d,兆億]+円"
    debt, q_debt = sentence(text, r"金融子会社の資金調達に伴う当連結会計年度末の債務残高は" + amount)
    book, q_book = sentence(text, r"金融サービスに係る債権およびオペレーティング・リース資産残高の合計は、" + amount)
    # The report also gives the manufacturing side's debt (1兆2,388億円), but without
    # leases. Leaving it null makes the bridge use group debt less finance debt,
    # which includes them.
    out = {"industrial_debt": None, "industrial_cash": None, "debt": debt, "cash": None,
           # Receivables and leased cars less the debt that funds them. Leaves out
           # the arm's cash, deferred tax and other liabilities: a rough proxy.
           "equity": book - debt, "equity_basis": "proxy"}
    return out, {"debt": q_debt, "equity": f"{q_book} − {q_debt}"}


def nissan_split(filing: Filing) -> tuple[dict, dict]:
    text = filing.text(MDA)
    amount = r"[\d,兆億]+円"
    net, q_net = sentence(text, r"自動車事業のネットキャッシュは" + amount)
    liquid, q_liquid = sentence(text, r"自動車事業における手元資金は" + amount)
    out = {"industrial_debt": liquid - net, "industrial_cash": liquid, "debt": None, "cash": None,
           "equity": None, "equity_basis": None}
    return out, {"industrial_cash": q_liquid, "industrial_debt": f"{q_liquid} − {q_net}"}


def continuing_income(filing: Filing, net_income: float | None) -> tuple[float | None, str | None]:
    """Owners' profit from continuing operations, for filers that sold or spun off
    a large business during the year. Their market cap no longer includes it."""
    text = filing.text(MDA)
    amount = r"[\d,兆億]+円"
    if filing.code == "6758":
        try:
            return sentence(text, r"継続事業からの当社株主に帰属する当期純利益:" + amount)
        except ValueError:
            return None, None
    if filing.code == "6702" and net_income is not None:
        # Table in ¥100 million: prior year 225, this year 1,463.
        m = re.search(r"非継続事業からの当期利益(\d{1,3})(\d,\d{3})", text)
        if not m:
            return None, None
        gain = float(m[2].replace(",", "")) * 1e8
        return net_income - gain, ("net income less MD&A 非継続事業からの当期利益 "
                                   f"{m[2]}億円 (assumes no minority share of it)")
    return None, None


SPLIT_KEYS = ("industrial_debt", "industrial_cash", "debt", "cash", "equity", "equity_basis")
SPLITS = {"7203": toyota_split, "7267": honda_split, "7201": nissan_split}


def finance_arm(filing: Filing) -> tuple[dict, dict]:
    def seg(elements: list[str], base: str):
        for el in elements:
            v = filing.segment(el, FINANCE_MEMBER, base)
            if v is not None:
                return v, f"{el} [finance segment]"
        return None, None

    out, prov = {}, {}
    for key, elements, base in (("revenue", SEGMENT_REVENUE, YEAR), ("operating_income", SEGMENT_PROFIT, YEAR),
                                ("d_and_a", SEGMENT_DA, YEAR), ("goodwill_amortization", SEGMENT_GOODWILL, YEAR),
                                ("equity_method_investments", [ITEMS["equity_method_investments"][0][0]], END)):
        out[key], src = seg(elements, base)
        if src:
            prov[key] = src
    # All-segment D&A: the only total that includes leased cars for every filer.
    out["group_d_and_a"], src = filing.first([(e, YEAR) for e in SEGMENT_DA])
    prov["group_d_and_a"] = src
    if filing.code in SPLITS:
        try:
            more, src_more = SPLITS[filing.code](filing)
        except (ValueError, IndexError) as e:
            # Next year's report may word it differently. Better no split than a
            # wrong one: the site then shows only the whole-group view.
            print(f"  ! {filing.code}: finance split not found ({e})", file=sys.stderr)
            more, src_more = dict.fromkeys(SPLIT_KEYS), {}
    else:
        debt, src = seg(SEGMENT_DEBT, END)
        more = {**dict.fromkeys(SPLIT_KEYS), "debt": debt}
        src_more = {"debt": src}
    out.update(more)
    prov.update(src_more)
    return out, prov


def company_items(code: str, net_income: float | None = None) -> dict:
    filing = Filing(code)
    out: dict = {}
    prov: dict = {}
    for key, options in ITEMS.items():
        out[key], src = filing.first(options)
        if src:
            prov[key] = src
    if out["equity_method_income"] is None:
        v = filing.number(ASSOCIATES_INCOME_CF, YEAR)
        if v is not None:
            out["equity_method_income"], prov["equity_method_income"] = -v, ASSOCIATES_INCOME_CF + " (sign reversed)"
    # Current marketable securities are not among the committed facts.
    out["short_term_investments"] = None
    out["net_income_continuing"], src = continuing_income(filing, net_income)
    if src:
        prov["net_income_continuing"] = src
    if code in FINANCE_CODES:
        out["finance"], fprov = finance_arm(filing)
        prov.update({f"finance.{k}": v for k, v in fprov.items() if v})
    out["provenance"] = prov
    return out


def build() -> dict:
    comps = load_comps()
    companies = {}
    for code, c in comps.items():
        path, doc_id = source(code)
        if not path.exists():
            continue
        # The site drops an entry whose doc_id is no longer the filing in
        # comps.json, so stale items never mix with a newer year.
        companies[code] = {"doc_id": doc_id or c.get("doc_id"), **company_items(code, net_income=c["financials"].get("net_income"))}
    return {"note": "Items for the enterprise-value bridge, read from the committed filing facts by research/bridge_items.py. "
                    "Yen. null = not in the committed facts.", "companies": companies}


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")
