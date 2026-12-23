"""Does every number in comps.json agree with the rest of the same filing?

    python -m pipeline.checks            # writes data/quality.json and data/QUALITY.md
    python -m pipeline.checks --strict   # exit code 1 if any check ends in "error"

The parser picks ONE tagged line per number. If the mapping is wrong, the number
still looks fine: NTT's debt was 11 trillion yen short for weeks and nothing
complained. An annual report states most figures more than once, though, in places
that are tagged separately:

    revenue          income statement      <->  five-year summary table
    owners' equity   balance sheet         <->  equity ratio x total assets
    share count      share register        <->  equity / book value per share
    net income       income statement      <->  EPS x shares, ROE x equity
    D&A              cash-flow statement   <->  segment note
    debt             balance sheet         <->  the borrowings schedule, in prose

Each check compares two such routes. It never changes a number: it says pass,
warn (explain it) or error (probably wrong), and names the elements it used.

What the checks cannot see is written down too: `experiment` in
pipeline/checks_experiment.py plants known mapping mistakes and counts how many
get past (the result is in data/QUALITY.md).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from .parse import Fact

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

DURATION, INSTANT = "CurrentYearDuration", "CurrentYearInstant"

# id -> what it compares, in both languages. The site shows these texts as is.
DEFINITIONS = {
    "identity": (
        "The filing was made by the company it is filed under here",
        "提出会社の名称が一致する"),
    "revenue_summary": (
        "Revenue agrees with the five-year summary table",
        "売上高が「主要な経営指標等の推移」と一致する"),
    "revenue_segments": (
        "Revenue agrees with sales to outside customers in the segment note",
        "売上高がセグメント注記の外部顧客への売上高と一致する"),
    "operating_income_summary": (
        "Operating income agrees with the summary table",
        "営業利益が「主要な経営指標等の推移」と一致する"),
    "operating_income_gross": (
        "Operating income is smaller than gross profit",
        "営業利益が売上総利益より小さい"),
    "operating_income_text": (
        "The operating income is the one management discusses in the report's text",
        "営業利益が、経営者による分析の本文に記載された金額と一致する"),
    "net_income_text": (
        "The net income is the one management discusses in the report's text",
        "純利益が、経営者による分析の本文に記載された金額と一致する"),
    "net_income_split": (
        "Net income plus the minority share gives the total profit",
        "親会社の純利益と非支配株主の利益の合計が、当期利益と一致する"),
    "cash_summary": (
        "Cash agrees with the summary table",
        "現金及び現金同等物が「主要な経営指標等の推移」と一致する"),
    "equity_ratio": (
        "Owners' equity agrees with the stated equity ratio times total assets",
        "親会社所有者の持分が、自己資本比率×総資産と一致する"),
    "nci_balance": (
        "Total assets minus liabilities minus owners' equity leaves the non-controlling interests",
        "総資産から負債と親会社の持分を引くと、非支配株主持分になる"),
    "shares_bps": (
        "Share count agrees with equity divided by the stated book value per share",
        "株式数が、自己資本÷1株当たり純資産と一致する"),
    "net_income_eps": (
        "Net income agrees with earnings per share times shares",
        "純利益が、1株当たり利益×株式数と一致する"),
    "net_income_roe": (
        "Net income agrees with the stated return on equity",
        "純利益が、開示された自己資本利益率（ROE）と整合する"),
    "discontinued": (
        "Net income contains no large result from businesses that were sold or spun off",
        "純利益に非継続事業の大きな損益が含まれていない"),
    "da_note": (
        "Depreciation agrees with the segment or expense note",
        "減価償却費がセグメント注記・費用注記と一致する"),
    "da_scope": (
        "The depreciation line covers all assets and no impairment",
        "減価償却費の範囲が正しい（除外資産や減損を含まない）"),
    "goodwill_amortisation": (
        "Goodwill amortisation (Japanese GAAP) is added back in EBITDA",
        "日本基準ののれん償却額がEBITDAに足し戻されている"),
    "debt_unmapped": (
        "No borrowing line on the balance sheet is left out of debt",
        "貸借対照表の有利子負債の行に漏れがない"),
    "debt_schedule": (
        "Debt agrees with the company's own borrowings table",
        "有利子負債が会社の借入金等明細表・注記と一致する"),
    "debt_leases": (
        "Lease liabilities are part of debt",
        "リース負債が有利子負債に含まれている"),
    "debt_cash_flows": (
        "If bonds or loans were repaid or raised, debt contains more than leases",
        "社債・借入金の返済や調達がある場合、リース以外の負債も計上されている"),
    "debt_scale": (
        "The loans repaid in the year are not many times larger than the debt",
        "1年間の借入返済額が有利子負債を大きく超えていない"),
    "debt_limit": (
        "Debt is smaller than total liabilities",
        "有利子負債が負債合計を超えていない"),
    "arithmetic": (
        "Market value, enterprise value and multiples recompute from their parts",
        "時価総額・企業価値・各倍率が構成要素から再計算できる"),
    "splits": (
        "Every share split since the fiscal year end is reflected in the share count",
        "決算期末後の株式分割が株式数に反映されている"),
    "price_range": (
        "The price lies inside its 52-week range",
        "株価が52週の高値・安値の範囲内にある"),
    "freshness": (
        "The annual report is less than 15 months old",
        "有価証券報告書の決算期末から15か月以内である"),
}

# A balance-sheet line whose name says it is borrowed money. Applied to
# liabilities only, so "ShortTermLoansReceivable" never gets here.
DEBT_NAME = re.compile(
    r"Borrowing|Bond|(?<!Contributed)Debt|LoansPayable|CommercialPaper|InterestBearing|"
    r"Lease(Liabilit|Obligation)|^FinancingLiabilit|^FinancialLiabilit", re.I)
NOT_DEBT = re.compile(
    r"SummaryOf|KeyFinancial|FinCF|OpeCF|InvCF|IssuanceCost|Expense|Interest(On|Expenses)|"
    r"FairValue|DebtInstrument|Provision|Measured|NumberOf|BadDebt|Guarantee|Current(Assets)|"
    r"SegmentInformation|Receivable|TotalCurrent|Reportable", re.I)
IFRS_LIABILITY = re.compile(r"(CL|NCL|Liabilities|Obligations)(CL|NCL)?IFRS$")
PAIR = r"\s*([△▲]?\d{1,3}(?:,\d{3})+)[\s　]*([△▲]?\d{1,3}(?:,\d{3})+)"  # last year, this year


@dataclass
class Check:
    id: str
    metric: str
    status: str                       # pass | warn | error | skip
    en: str = ""
    ja: str = ""
    expected: float | None = None     # what the second route says
    actual: float | None = None       # what comps.json says
    diff: float | None = None         # actual / expected - 1
    evidence: list = field(default_factory=list)

    def as_dict(self) -> dict:
        d = {k: getattr(self, k) for k in
             ("id", "metric", "status", "expected", "actual", "diff", "evidence", "en", "ja")}
        if d["diff"] is not None:
            d["diff"] = round(d["diff"], 4)
        return d


class Filing:
    """The raw facts of one filing, with the few lookups the checks need."""

    def __init__(self, facts: list[Fact]):
        self.facts = facts
        self.cur: dict[str, tuple[str, float]] = {}   # local name -> (element, value)
        self.balance: set[str] = set()                # the names that are year-end balances
        self.texts: dict[str, str] = {}
        for f in facts:
            if f.context not in (DURATION, INSTANT, "FilingDateInstant"):
                continue
            n = f.number()
            if n is not None and f.context != "FilingDateInstant":
                self.cur.setdefault(f.local, (f.element, n))
                if f.context == INSTANT:
                    self.balance.add(f.local)
            elif n is None and len(f.raw) > 100:
                self.texts.setdefault(f.local, f.raw)

    def first(self, *patterns: str) -> tuple[str | None, float | None]:
        for p in patterns:
            rx = re.compile(p)
            for name, hit in self.cur.items():
                if rx.search(name):
                    return hit
        return None, None

    def text(self, pattern: str) -> tuple[str | None, str]:
        rx = re.compile(pattern)
        for name, t in self.texts.items():
            if rx.search(name):
                return name, t
        return None, ""

    def total_assets(self) -> tuple[str | None, float | None]:
        return self.first(r"^LiabilitiesAndEquityIFRS$", r"^LiabilitiesAndNetAssets$")


def read_tsv(path: Path) -> list[Fact]:
    """data/debug/<code>.tsv as written by `pipeline.build --dump-elements`."""
    facts = []
    with open(path, encoding="utf-8") as fh:
        next(fh, None)
        for line in fh:
            r = line.rstrip("\n").split("\t")
            if len(r) >= 5:
                facts.append(Fact(r[0], r[2], r[3], r[4], r[1]))
    return facts


# -- helpers ------------------------------------------------------------------
def yen(v: float) -> str:
    return f"¥{v / 1e12:,.2f}tn" if abs(v) >= 1e12 else f"¥{v / 1e9:,.1f}bn"


def yen_ja(v: float) -> str:
    return f"{v / 1e12:,.2f}兆円" if abs(v) >= 1e12 else f"{v / 1e8:,.0f}億円"


def compare(cid: str, metric: str, actual: float | None, expected: float | None, evidence: list,
            warn: float, error: float, en: str = "", ja: str = "") -> Check:
    """Pass within `warn`, warn within `error`, error beyond. Both are fractions."""
    if actual is None or expected is None:
        return Check(cid, metric, "skip", "The filing facts we hold do not contain the second route.",
                     "照合に必要な開示値が手元のデータにありません。")
    diff: float | None = (actual / expected - 1) if expected else (0.0 if not actual else None)
    # None: the second route says zero and we do not, so there is no percentage to give
    status = ("error" if diff is None else
              "pass" if abs(diff) <= warn else "warn" if abs(diff) <= error else "error")
    if status == "pass":
        en, ja = f"{yen(actual)} agrees with {yen(expected)}.", f"{yen_ja(actual)}は{yen_ja(expected)}と一致します。"
        if metric == "shares_outstanding":
            en, ja = f"{actual / 1e6:,.0f}m shares agree.", f"{actual / 1e8:,.2f}億株で一致します。"
    else:
        pct = "" if diff is None else f" ({diff:+.1%})"
        shares = metric == "shares_outstanding"
        a, e = (f"{actual / 1e6:,.0f}m", f"{expected / 1e6:,.0f}m") if shares else (yen(actual), yen(expected))
        aj, ej = ((f"{actual / 1e8:,.2f}億株", f"{expected / 1e8:,.2f}億株") if shares
                  else (yen_ja(actual), yen_ja(expected)))
        en = f"We use {a}; the second route gives {e}{pct}. {en}".strip()
        ja = f"使用値は{aj}、別の開示では{ej}です{pct}。{ja}"
    return Check(cid, metric, status, en, ja, expected, actual, diff, [e for e in evidence if e])


def amounts(text: str, label: str) -> list[float]:
    """This-year amounts (in yen) after `label` in a note printed in millions.
    Notes print last year first: 'リース負債322,923 326,944' -> [326944e6]."""
    out = []
    for m in re.finditer(label + PAIR, text):
        v = m.group(2)
        out.append(float(v.lstrip("△▲").replace(",", "")) * 1e6 * (-1 if v[0] in "△▲" else 1))
    return out


def printed(value: float, label: str, texts: dict[str, str]) -> bool | None:
    """Is `value` printed within 150 characters after `label` anywhere in the text?
    None if the label never appears. Looks for millions (1,706,221), hundreds of
    millions (17,062) and 1兆7,062億. A loss must carry △ or the word 損失.

    Last year's figure stands right beside this year's in most tables, so this
    cannot tell the two apart. It is evidence on unit, sign and line, not on year."""
    a = abs(value)
    m, forms = round(a / 1e6), []
    for oku in {int(a / 1e8), round(a / 1e8)}:
        forms += [f"{oku // 10000}兆{oku % 10000:,}億"] if oku >= 10000 else [f"{oku:,}億"]
        if oku >= 1000:
            forms.append(f"{oku:,}")
    if m >= 1000:
        forms.append(f"{m:,}")
    seen = False
    for t in texts.values():
        for hit in re.finditer(label, t):
            seen = True
            window = unicodedata.normalize("NFKC", t[hit.end():hit.end() + 150]).replace(" ", "")
            for form in forms:
                i = window.find(form)
                while i >= 0:
                    before, after = window[max(0, i - 1):i], window[i + len(form):i + len(form) + 2]
                    # "38億" inside "8,538億", or "3,766" inside "3,766,216", is another number.
                    # Longer forms may touch a digit: tables run "6,839" and "7,019" together.
                    if re.match(r",\d", after) or len(form) <= 4 and re.match(r"[\d,]", before):
                        i = window.find(form, i + 1)
                        continue
                    loss = window[max(0, i - 1):i] in ("△", "▲") or "損失" in hit.group() + window[:i + 40]
                    if value < 0 and loss or value > 0 and window[max(0, i - 1):i] not in ("△", "▲"):
                        return True
                    i = window.find(form, i + 1)
    return False if seen else None


def text_check(cid: str, metric: str, value: float | None, label: str, texts: dict) -> Check:
    hit = printed(value, label, texts) if value else None
    if not value or hit is None:
        return Check(cid, metric, "skip", "The text we hold does not discuss it.", "手元の本文に記載がありません。")
    if hit:
        return Check(cid, metric, "pass", f"{yen(value)} is printed in the report's text.",
                     f"{yen_ja(value)}は報告書の本文に記載されています。", None, value)
    return Check(cid, metric, "warn", f"The text discusses this figure, but never as {yen(value)}.",
                 f"本文に記載はありますが、{yen_ja(value)}という金額は見当たりません。", None, value)


def parts(prov: str | None) -> list[str]:
    """'a:B + c:D [row]' -> ['B', 'D'] (local names in a provenance string)."""
    prov = re.sub(r"\s\[[^\]]*\]", "", prov or "")
    return [p.strip().split(":", 1)[-1] for p in re.split(r"\s[+-]\s", prov) if p.strip()]


# -- the checks ----------------------------------------------------------------
def check_company(rec: dict, facts: list[Fact], as_of: str | None = None,
                  quote: dict | None = None) -> list[Check]:
    """All checks for one company of comps.json against the raw facts of its filing
    and, if given, its entry in quotes.json."""
    f, fin, prov = Filing(facts), rec["financials"], rec.get("provenance") or {}
    # comps.json counts common equity only; the filing's own totals include class shares
    preferred = (rec.get("bridge") or {}).get("preferred_equity") or 0
    owners = fin["total_equity"] + preferred if fin.get("total_equity") is not None else None
    out: list[Check] = []
    add = out.append
    assets_el, assets = f.total_assets()
    liab_el, liab = f.first(r"^LiabilitiesIFRS$", r"^Liabilities$")

    # revenue ---------------------------------------------------------------
    el, v = f.first(r"^OperatingRevenues?1?(IFRS|USGAAP)?(SummaryOfBusinessResults|KeyFinancialData)$",
                    r"^(Net)?(Sales|Revenues?|SalesRevenues?|SalesAnd\w*Revenues?)(IFRS|USGAAP)?"
                    r"(SummaryOfBusinessResults|KeyFinancialData)$")
    add(compare("revenue_summary", "revenue", fin.get("revenue"), v, [el], 0.001, 0.005,
                "The summary table shows the company's own headline figure.",
                "「主要な経営指標等の推移」は会社自身の代表値です。"))
    el, v = f.first(r"^RevenueFromExternalCustomers2?IFRS$", r"^RevenuesFromExternalCustomers$")
    add(compare("revenue_segments", "revenue", fin.get("revenue"), v, [el], 0.001, 0.02))

    # operating income --------------------------------------------------------
    el, v = f.first(r"^Operating(Profit|Income)(Loss)?(IFRS|USGAAP)?(SummaryOfBusinessResults|KeyFinancialData)$")
    add(compare("operating_income_summary", "operating_income", fin.get("operating_income"), v, [el], 0.001, 0.005))

    el, gross = f.first(r"^OperatingGrossProfit$", r"^GrossProfit(IFRS)?$")
    oi = fin.get("operating_income")
    if oi is not None and gross:
        ok = oi < 0.999 * gross
        add(Check("operating_income_gross", "operating_income", "pass" if ok else "error",
                  f"{yen(oi)} against a gross profit of {yen(gross)}.",
                  f"営業利益{yen_ja(oi)}、売上総利益{yen_ja(gross)}。", gross, oi, None, [el]))
    else:
        add(compare("operating_income_gross", "operating_income", None, None, [], 0, 0))
    mdna = {n: t for n, t in f.texts.items() if n.startswith("ManagementAnalysis")}
    add(text_check("operating_income_text", "operating_income", oi, r"営業(利益|損失)", mdna))

    # cash ----------------------------------------------------------------------
    el, v = f.first(r"^CashAndCashEquivalents(IFRS|USGAAP)?SummaryOfBusinessResults$")
    add(compare("cash_summary", "cash", fin.get("cash"), v, [el], 0.001, 0.02,
                "Cash held by a business that is up for sale can explain a small gap.",
                "売却目的で保有する事業の現金が差の理由になることがあります。"))

    # equity ----------------------------------------------------------------------
    el, ratio = f.first(r"^RatioOfOwnersEquityToGrossAssets\w*SummaryOfBusinessResults$",
                        r"^EquityToAssetRatioSummaryOfBusinessResults$")
    if ratio and assets:
        # the ratio is printed to 0.1%: 0.396 can be anything from 0.3955 to 0.3965
        slack = 0.00051 / ratio
        add(compare("equity_ratio", "total_equity", owners, ratio * assets,
                    [el, assets_el], slack, max(0.02, 2 * slack)))
    else:
        add(compare("equity_ratio", "total_equity", None, None, [], 0, 0))
    if assets and liab and owners is not None:
        rest = assets - liab - owners
        nci = fin.get("non_controlling_interests") or 0
        rights = f.first(r"^SubscriptionRightsToShares$")[1] or 0
        gap = nci - (rest - rights)
        # measured against total equity: NCI itself can be tiny
        rel = abs(gap) / max(assets - liab, 1)
        st = "pass" if rel <= 0.001 else "warn" if rel <= 0.01 else "error"
        en, ja = ((f"{yen(nci)} agrees with the balance sheet.", f"{yen_ja(nci)}は貸借対照表と一致します。")
                  if st == "pass" else
                  (f"We use {yen(nci)}; assets minus liabilities minus owners' equity leaves {yen(rest - rights)}.",
                   f"使用値は{yen_ja(nci)}ですが、総資産－負債－親会社の持分は{yen_ja(rest - rights)}です。"))
        add(Check("nci_balance", "non_controlling_interests", st, en, ja, rest - rights, nci,
                  None, [assets_el, liab_el]))
    else:
        add(compare("nci_balance", "non_controlling_interests", None, None, [], 0, 0))

    # shares (fiscal year end, before any later split) -------------------------------
    sh = fin.get("shares_outstanding")
    el, bps = f.first(r"^NetAssetsPerShareSummaryOfBusinessResults$",
                      r"^EquityToAssetRatioIFRSSummaryOfBusinessResults$")   # the IFRS tag's name is
    # misleading: its Japanese label, and its value, are book value PER SHARE
    eq = fin.get("total_equity")
    add(compare("shares_bps", "shares_outstanding", sh, eq / bps if eq and bps and bps > 1 else None,
                [el], 0.01, 0.10,
                "Shares held by affiliates or a staff share trust explain a small gap; "
                "preferred shares inside equity explain a large one.",
                "小さな差は関連会社や株式給付信託の保有株式、大きな差は純資産に含まれる種類株式で説明できることがあります。"))

    # net income -----------------------------------------------------------------------
    ni = fin.get("net_income")
    el, eps = f.first(r"^BasicEarningsLossPerShare\w*SummaryOfBusinessResults$")
    add(compare("net_income_eps", "net_income", ni, eps * sh if eps is not None and sh else None, [el], 0.08, 0.20,
                "EPS uses the average share count of the year, so buybacks move this check.",
                "1株当たり利益は期中平均株式数で計算されるため、自社株買いで差が出ます。"))
    el, roe = f.first(r"^RateOfReturnOnEquity\w*SummaryOfBusinessResults$")
    if ni is not None and eq and roe:
        # ROE divides by AVERAGE equity. With E1 = year end and ROE = NI / ((E0+E1)/2),
        # the opening equity it implies is E0 = 2 NI/ROE - E1. It should be plausible:
        # between half and one and a half times the year-end figure.
        e0 = 2 * ni / roe - owners
        r = e0 / owners
        st = "pass" if 0.70 <= r <= 1.30 else "warn" if 0.5 <= r <= 1.6 else "error"
        add(Check("net_income_roe", "net_income", st,
                  f"Stated ROE {roe:.1%} implies equity a year earlier of {yen(e0)}, "
                  f"{r:.0%} of today's: {'plausible' if st == 'pass' else 'a large move, look closer'}.",
                  f"開示ROE {roe:.1%}から逆算した前期末の自己資本は{yen_ja(e0)}（当期末の{r:.0%}）で、"
                  f"{'妥当な水準です' if st == 'pass' else '変動が大きいため確認が必要です'}。",
                  roe, ni / owners, None, [el]))
    else:
        add(compare("net_income_roe", "net_income", None, None, [], 0, 0))

    label = r"(親会社(の所有者|株主)|当社株主|当社)に帰属する当期(純)?(利益|損失)"
    add(text_check("net_income_text", "net_income", ni, label, mdna))
    minority = f.first(r"^ProfitLossAttributableToNonControllingInterests(IFRS)?$")[1]
    el, whole = f.first(r"^ProfitLoss(IFRS)?$")          # not in the 2026 keyword dump
    add(compare("net_income_split", "net_income", ni,
                whole - minority if whole is not None and minority is not None else None, [el], 0.001, 0.005))

    # discontinued operations ------------------------------------------------------------
    disc = [(e, v) for n, (e, v) in f.cur.items()
            if re.search(r"Discontinued", n) and v and not re.search(r"SummaryOf|CashAnd", n)]
    said = [n for n, t in f.texts.items() if t.count("非継続事業") >= 3]
    uses_continuing = "ontinuing" in (prov.get("net_income") or "")
    if (disc or said) and not uses_continuing:
        add(Check("discontinued", "net_income", "warn",
                  "Net income includes a business the company has sold or spun off, "
                  "so P/E is not about the business that remains.",
                  "純利益に売却・分離した事業の損益が含まれるため、PERは継続事業の収益力を表しません。",
                  None, ni, None, [e for e, _ in disc[:3]] + said[:2]))
    else:
        add(Check("discontinued", "net_income", "pass", "No discontinued operations found.",
                  "非継続事業の記載は見つかりません。"))

    # depreciation -------------------------------------------------------------------------
    da = fin.get("d_and_a")
    gw_el, gw = f.first(r"^AmortizationOfGoodwillOpeCF$")
    da_parts = parts(prov.get("d_and_a"))
    has_gw = any("Goodwill" in p for p in da_parts)
    el, note = f.first(r"^DepreciationSegmentInformation$", r"^DepreciationAndAmortizationOperatingExpensesIFRS$",
                       r"^DepreciationOperatingExpensesIFRS$")
    net = da - gw if da is not None and gw and has_gw else da
    add(compare("da_note", "d_and_a", net, note, [el], 0.02, 0.08,
                "The two notes may cover different assets.", "対象資産の範囲が異なる可能性があります。"))
    if da is None:
        add(compare("da_scope", "d_and_a", None, None, [], 0, 0))
    else:
        bad = [p for p in da_parts if re.search(r"Impairment|SGA|SellingGeneral", p)]
        others = {n: e for n, (e, v) in f.cur.items() if v and re.search(r"^(Depreciation|Amorti[sz]ation).*OpeCF", n)
                  and "Goodwill" not in n and n not in da_parts}
        if len(da_parts) == 1 and "Excluding" in da_parts[0]:
            bad += da_parts
        left = sum(f.cur[n][1] for n in others) if any("OpeCF" in p for p in da_parts) else 0
        if left > 0.02 * abs(da):
            bad += list(others)
        st = "pass" if not bad else "error" if left > 0.10 * abs(da) else "warn"
        add(Check("da_scope", "d_and_a", st,
                  "The line covers all depreciation and nothing else." if not bad else
                  "The line is partial or mixed with impairment: " + ", ".join(bad) + ".",
                  "減価償却費の範囲に問題はありません。" if not bad else
                  "一部のみ、または減損を含む項目です：" + "、".join(bad) + "。",
                  None, da, None, [prov.get("d_and_a")] + list(others.values())))
    ebitda = fin.get("ebitda")
    if gw and ebitda and da is not None:
        share = gw / ebitda
        st = "pass" if has_gw else "error" if share > 0.02 else "warn"
        add(Check("goodwill_amortisation", "ebitda", st,
                  f"{yen(gw)} of goodwill amortisation is {'included' if has_gw else 'missing from EBITDA'}.",
                  f"のれん償却額{yen_ja(gw)}は{'EBITDAに足し戻されています' if has_gw else 'EBITDAに含まれていません'}。",
                  None, None, None, [gw_el]))
    else:
        add(Check("goodwill_amortisation", "ebitda", "skip", "No separate goodwill amortisation line.",
                  "のれん償却額の独立した開示はありません。"))

    out += debt_checks(f, fin, prov, liab, liab_el)
    out += market_checks(rec, as_of, quote)
    return out


def debt_checks(f: Filing, fin: dict, prov: dict, liab: float | None, liab_el: str | None) -> list[Check]:
    out: list[Check] = []
    debt = fin.get("total_debt")
    if debt is None:
        return [Check("debt_unmapped", "total_debt", "error", "No debt line was found at all.",
                      "有利子負債の項目が1つも見つかりませんでした。")]
    source = prov.get("total_debt") or ""
    used = parts(source)
    # Read from a note instead of a tag: "...:NotesLeases...TextBlock [リース負債]".
    from_note = " ".join(re.findall(r"TextBlock \[(.*?)\]", source))
    lease_note = "リース" in from_note
    # a line that already contains leases, e.g. BondsBorrowingsAndLeaseLiabilitiesCLIFRS
    has_lease = lease_note or any("Lease" in u and "TextBlock" not in u for u in used)

    # 1. every liability line whose name says "borrowed money" must be used
    loose = []
    for name, (el, v) in f.cur.items():
        if name not in f.balance or el.startswith("jpcrp_cor:"):
            continue                              # a flow, or the summary table
        if not v or v <= 0 or name in used:
            continue
        if lease_note and "Lease" in name or "有利子負債" in from_note and name.startswith("FinancialLiab"):
            continue                              # the note's figure replaces this line; check 2 tests it
        if NOT_DEBT.search(name) or not DEBT_NAME.search(name):
            continue
        ifrs = name.endswith("IFRS")
        if (ifrs and not IFRS_LIABILITY.search(name)) or (not ifrs and "LeaseAssets" in name):
            continue
        if ifrs or el.startswith("jppfs_cor:"):
            loose.append((el, v))
    missing = sum(v for _, v in loose)
    share = missing / (debt + missing) if loose else 0
    st = "pass" if not loose else "error" if share > 0.05 else "warn"
    out.append(Check(
        "debt_unmapped", "total_debt", st,
        "Every line that looks like borrowing is counted." if not loose else
        f"{yen(missing)} on lines that look like borrowing is not counted ({share:.0%} of the total with it).",
        "有利子負債と思われる行はすべて計上されています。" if not loose else
        f"有利子負債と思われる{yen_ja(missing)}が計上されていません（加算後の{share:.0%}）。",
        debt + missing if loose else None, debt, None, [e for e, _ in loose]))

    # 2. the company's own borrowings table (Japanese GAAP) or debt note (IFRS)
    schedule, table = f.text(r"DetailedScheduleOfBorrowings")
    total = amounts(table, "合計")
    if total:
        bonds = sum(f.cur[n][1] for n in ("CurrentPortionOfBonds", "BondsPayable") if n in f.cur)
        out.append(compare("debt_schedule", "total_debt", debt, total[0] + bonds,
                           [schedule, "CurrentPortionOfBonds", "BondsPayable"], 0.01, 0.05,
                           "Overseas operating leases or instalment payables are the usual reason.",
                           "海外のオペレーティング・リースや割賦未払金が主な理由です。"))
    else:
        # IFRS notes print the total in millions; finding that exact figure in the note proves it
        note = " ".join(t for n, t in f.texts.items()
                        if re.search(r"InterestBearing|Borrow|Debt|Bonds|CashFlowInfo|FinancialAndOtherTrade|"
                                     r"FinancialPosition", n))
        cand = [debt] + [f.cur[u][1] for u in used if u in f.cur and len(used) > 1]
        hits = [v for v in cand if f"{round(v / 1e6):,}" in note]
        if hits and (hits[0] == debt or len(hits) == len(cand) - 1):
            out.append(Check("debt_schedule", "total_debt", "pass",
                             "The same figures are printed in the company's own debt note.",
                             "会社の注記に同じ金額が記載されています。", None, debt))
        else:
            out.append(compare("debt_schedule", "total_debt", None, None, [], 0, 0))

    # 3. leases: tagged, or printed in a note?
    lease_name, printed = None, 0.0
    for n, t in f.texts.items():
        if not re.search(r"OtherFinancialLiab|OtherFinancialAssetsAnd|NotesLeases|InterestBearing|Borrow", n):
            continue
        split = (amounts(t, r"リース負債\s*[（(]流動[)）]")[:1] +
                 amounts(t, r"リース負債\s*[（(]非流動[)）]")[:1])
        single = amounts(t, r"リース負債(?:\s*[（(]注\d*[)）])?")[:1]
        v = sum(split) if len(split) == 2 else (single[0] if single else 0)
        if v > printed:
            lease_name, printed = n, v
    lines = [f.cur[u][1] for u in used if u in f.cur]
    proven = any(  # one note lists leases AND adds up to our figures, so they are inside
        "リース負債" in t and re.search("InterestBearing|Borrow|CashFlowInfo|FinancialAndOtherTrade", n)
        and (f"{round(debt / 1e6):,}" in t or lines and all(f"{round(v / 1e6):,}" in t for v in lines))
        for n, t in f.texts.items())
    if has_lease or proven:
        out.append(Check("debt_leases", "total_debt", "pass", "Lease liabilities are included.",
                         "リース負債を含んでいます。"))
    elif printed:
        share = printed / (debt + printed)
        lines_have = [u for u in used if re.search(r"^InterestBearingLiabilities|LongTermDebt", u)]
        if lines_have:   # the debt line may already contain leases: say so instead of guessing
            out.append(Check("debt_leases", "total_debt", "warn" if share > 0.02 else "pass",
                             f"The debt line may already contain the {yen(printed)} of leases; no split is tagged.",
                             f"リース負債{yen_ja(printed)}が既に含まれている可能性があります（内訳のタグなし）。",
                             printed, None, None, [lease_name]))
        else:
            out.append(Check("debt_leases", "total_debt", "error" if share > 0.05 else "warn",
                             f"{yen(printed)} of lease liabilities is only printed in a note and is not counted.",
                             f"注記にのみ記載されたリース負債{yen_ja(printed)}が計上されていません。",
                             debt + printed, debt, debt / (debt + printed) - 1, [lease_name]))
    else:
        out.append(Check("debt_leases", "total_debt", "skip", "No lease figure found to compare.",
                         "比較できるリース負債の開示が見つかりません。"))

    # 4. borrowing or repaying in the cash-flow statement, but only leases in debt
    flows = [(e, v) for n, (e, v) in f.cur.items()
             if v and re.search(r"(Bond|Borrowing|Debt|LoansPayable).*FinCF", n) and "Lease" not in n]
    only_leases = bool(used) and all("Lease" in u and not re.search("Borrow|Debt|Bond", u) for u in used)
    st = "warn" if flows and only_leases else "pass" if flows else "skip"
    out.append(Check("debt_cash_flows", "total_debt", st,
                     {"warn": "Bonds or loans moved during the year, yet debt holds leases only.",
                      "pass": "Debt holds more than leases.", "skip": "No borrowing in the cash-flow statement."}[st],
                     {"warn": "期中に社債・借入金の増減がありますが、計上はリース負債のみです。",
                      "pass": "リース以外の有利子負債も計上されています。",
                      "skip": "キャッシュ・フロー計算書に借入の増減がありません。"}[st],
                     None, debt, None, [e for e, _ in flows[:3]] if st == "warn" else []))

    repaid = [(e, -v) for n, (e, v) in f.cur.items()
              if v and v < 0 and re.search(r"^(Repayment|Payment|Redemption).*(Debt|Loan|Borrowing|Bond).*FinCF", n)]
    if repaid:
        repaid_total = sum(v for _, v in repaid)
        ok = repaid_total <= 5 * debt
        out.append(Check("debt_scale", "total_debt", "pass" if ok else "error",
                         f"{yen(repaid_total)} was repaid in the year; debt is {yen(debt)}.",
                         f"当期の返済額は{yen_ja(repaid_total)}、有利子負債は{yen_ja(debt)}です。", None, debt, None,
                         [e for e, _ in repaid[:3]]))
    else:
        out.append(Check("debt_scale", "total_debt", "skip", "No repayment line.", "返済の項目がありません。"))
    if liab:
        ok = debt <= liab
        out.append(Check("debt_limit", "total_debt", "pass" if ok else "error",
                         f"Debt is {debt / liab:.0%} of total liabilities.",
                         f"有利子負債は負債合計の{debt / liab:.0%}です。", liab, debt, None, [liab_el]))
    return out


def market_checks(rec: dict, as_of: str | None, quote: dict | None) -> list[Check]:
    fin, m, mult = rec["financials"], rec.get("market") or {}, rec.get("multiples") or {}
    out = []
    price, sh = m.get("price"), fin.get("shares_outstanding")
    if price and sh and m.get("market_cap"):
        bad = []
        mc = price * sh * (m.get("split_adjustment") or 1)
        ev = None
        if fin.get("total_debt") is not None and fin.get("cash") is not None:
            ev = mc + fin["total_debt"] + (fin.get("non_controlling_interests") or 0) - fin["cash"]
            ev += (rec.get("bridge") or {}).get("preferred_equity") or 0
        eb = (fin["operating_income"] + fin["d_and_a"]
              if fin.get("operating_income") is not None and fin.get("d_and_a") is not None else None)
        for key, want, got in [("market_cap", mc, m["market_cap"]), ("enterprise_value", ev, m.get("enterprise_value")),
                               ("ebitda", eb, fin.get("ebitda"))]:
            if want is not None and got is not None and abs(got - want) > 1e-6 * abs(want):
                bad.append(key)
        for key, num, den in [("ev_sales", ev, "revenue"), ("ev_ebitda", ev, "ebitda"),
                              ("pe", mc, "net_income"), ("pb", mc, "total_equity")]:
            d = fin.get(den)
            want = num / d if num is not None and d and d > 0 else None
            got = mult.get(key)
            if want is None and got is not None and key != "pe" or \
                    want is not None and got is not None and abs(got - want) > 1e-3 * abs(want) + 1e-4:
                bad.append(key)
        out.append(Check("arithmetic", "market", "error" if bad else "pass",
                         "Does not recompute: " + ", ".join(bad) if bad else "Everything recomputes.",
                         "再計算と一致しません：" + "、".join(bad) if bad else "すべて再計算と一致します。"))
    else:
        out.append(Check("arithmetic", "market", "skip", "No price or share count.", "株価または株式数がありません。"))
    lo, hi = m.get("low_52w"), m.get("high_52w")
    if price and lo and hi:
        ok = lo * 0.999 <= price <= hi * 1.001 and hi / lo < 6
        out.append(Check("price_range", "price", "pass" if ok else "error",
                         f"{price:,.1f} against a range of {lo:,.1f} to {hi:,.1f}.",
                         f"株価{price:,.1f}円、52週レンジ{lo:,.1f}～{hi:,.1f}円。"))
    fy = rec.get("fiscal_year_end")
    if quote and "splits" in quote and fy:       # the 2026 quotes were saved without split dates
        want = 1.0
        for day, factor in quote["splits"] or []:
            if day > fy and factor > 0:
                want *= factor
        got = m.get("split_adjustment") or 1
        ok = abs(got / want - 1) < 1e-6
        out.append(Check("splits", "shares_outstanding", "pass" if ok else "error",
                         f"The price feed lists splits of {want:g} to 1 since the year end; we applied {got:g}.",
                         f"決算期末後の分割は1株→{want:g}株、適用した調整は{got:g}倍です。", want, got))
    else:
        out.append(Check("splits", "shares_outstanding", "skip", "No split data.", "分割データがありません。"))
    ref = as_of or m.get("price_date")
    if fy and ref:
        days = (dt.date.fromisoformat(ref[:10]) - dt.date.fromisoformat(fy)).days
        out.append(Check("freshness", "fiscal_year_end", "pass" if days <= 457 else "warn",
                         f"The fiscal year ended {days} days before the price date.",
                         f"決算期末は株価日の{days}日前です。"))
    return out


def plain(name: str) -> str:
    """'株式会社ＳＵＢＡＲＵ' and 'SUBARU' are the same company."""
    name = unicodedata.normalize("NFKC", name)
    return re.sub(r"株式会社|\(株\)|[\s・.]", "", name).upper()


def identity(rec: dict, filer_name: str | None) -> Check:
    """Guards against a wrong code in universe.json: right numbers, wrong company."""
    if not filer_name:
        return Check("identity", "code", "skip", "No filer name.", "提出者名がありません。")
    ok = plain(filer_name) == plain(rec["name_ja"])
    return Check("identity", "code", "pass" if ok else "error",
                 f"Filed by {filer_name}." if ok else f"Filed by {filer_name}, listed here as {rec['name_ja']}.",
                 f"提出者は{filer_name}です。" if ok else f"提出者は{filer_name}ですが、ここでは{rec['name_ja']}です。")


def verdict(checks: list[Check]) -> str:
    st = {c.status for c in checks}
    return "problem" if "error" in st else "review" if "warn" in st else "ok"


# -- the run over the whole universe ----------------------------------------------
def load_facts(code: str, data: Path = DATA) -> list[Fact] | None:
    """Full facts if the pipeline has saved them, else the keyword dump of the first run."""
    if (data / "facts" / "manifest.json").exists():
        from .facts import FactStore
        filing = FactStore(data / "facts").get(code)
        return filing.facts if filing else None
    p = data / "debug" / f"{code}.tsv"
    return read_tsv(p) if p.exists() else None


def explained(code: str, doc_id: str, checks: list[Check], notes: dict) -> list[dict]:
    """Attach the written explanation of a warning, if it was written for this very filing."""
    mine = notes.get("companies", {}).get(code, {})
    mine = mine.get("checks", {}) if mine.get("doc_id") == doc_id else {}
    out = []
    for c in checks:
        d = c.as_dict()
        if c.status in ("warn", "error") and c.id in mine:
            d["note"] = mine[c.id]
        out.append(d)
    return out


def run(comps: dict, universe: dict, data: Path = DATA) -> dict:
    p = data / "quality_notes.json"
    notes = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    p = data / "filings.json"
    filings = json.loads(p.read_text(encoding="utf-8")).get("filings", {}) if p.exists() else {}
    p = data / "quotes.json"
    quotes = json.loads(p.read_text(encoding="utf-8")).get("quotes", {}) if p.exists() else {}
    companies: dict[str, dict] = {}
    tally = {"pass": 0, "warn": 0, "error": 0, "skip": 0}
    for sec in universe["sectors"].values():
        for code in sec["companies"]:
            rec = comps.get("companies", {}).get(code)
            facts = load_facts(code, data) if rec and rec.get("doc_id") else None
            if not facts:
                companies[code] = {"verdict": "not_fetched", "checks": []}
                continue
            cs = [identity(rec, (filings.get(code) or {}).get("filer_name"))]
            cs += check_company(rec, facts, (comps.get("generated_at") or "")[:10] or None, quotes.get(code))
            for c in cs:
                tally[c.status] += 1
            companies[code] = {"verdict": verdict(cs), "checks": explained(code, rec["doc_id"], cs, notes)}
    checked = [c for c in companies.values() if c["verdict"] != "not_fetched"]
    return {
        "schema": 1, "comps_generated_at": comps.get("generated_at"),
        "summary": {"companies": len(companies), "checked": len(checked),
                    "not_fetched": len(companies) - len(checked),
                    "ok": sum(c["verdict"] == "ok" for c in checked),
                    "review": sum(c["verdict"] == "review" for c in checked),
                    "problem": sum(c["verdict"] == "problem" for c in checked),
                    "passed": tally["pass"], "warnings": tally["warn"],
                    "errors": tally["error"], "skipped": tally["skip"]},
        "definitions": {k: {"en": en, "ja": ja} for k, (en, ja) in DEFINITIONS.items()},
        "companies": companies,
    }


def main(argv: list[str] | None = None) -> int:
    from .quality_report import markdown   # only the report needs it
    ap = argparse.ArgumentParser(description="Reconcile data/comps.json with the filings behind it.")
    ap.add_argument("--strict", action="store_true", help="exit 1 if any check ends in error")
    ap.add_argument("--data", type=Path, default=DATA)
    args = ap.parse_args(argv)
    comps, universe = (json.loads((args.data / n).read_text(encoding="utf-8")) for n in ("comps.json", "universe.json"))
    q = run(comps, universe, args.data)
    measured = args.data / "checks_measured.json"      # written by pipeline.checks_experiment
    q["measurement"] = json.loads(measured.read_text(encoding="utf-8")) if measured.exists() else None
    (args.data / "quality.json").write_text(json.dumps(q, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (args.data / "QUALITY.md").write_text(markdown(q, comps, universe), encoding="utf-8")
    s = q["summary"]
    print(f"checked {s['checked']} of {s['companies']} companies: {s['ok']} ok, {s['review']} to review, "
          f"{s['problem']} with a problem ({s['passed']} checks passed, {s['warnings']} warnings, "
          f"{s['errors']} errors, {s['skipped']} not possible)")
    return 1 if args.strict and s["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
