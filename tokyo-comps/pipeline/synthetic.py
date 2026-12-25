"""A SYNTHETIC world of annual reports, pushed through the real pipeline.

Nothing here is data. It exists because the forecasting lab and the pages
need a panel before the first real ten-year run, and because the pipeline
needs to meet, in tests, the things real filings do:

- restatements (the next report states last year differently) and amendments,
- a move from Japanese GAAP or US GAAP to IFRS, with the transition year
  stated under both,
- the 2021 revenue standard, which shrinks a retailer's sales without a restatement,
- year ends in February, March, August and December, and one company that moves its year end,
- companies listed for part of the window, one that leaves, reports without CSV,
- parent-only accounts, companies that state no operating income, old reports in 百万円.

The generator invents companies (codes start with 0, which no Tokyo code
does), writes their reports as EDINET would serve them (daily lists and
"XBRL to CSV" zips) and lets `archive.discover`, `archive.fetch` and
`panel.build_facts` do their normal work on them. It also returns the truth
it wrote, so a test can check that every stated number arrives in the panel
under the right year, standard and document.

    python -m pipeline.synthetic      # writes data/history_synthetic/ (seed 20261223)

The numbers follow a process with known parameters (sector mean growth,
company means shrunk around it, mean reversion, a shared shock in 2020), so
that a forecasting method can be checked against a world whose answer is known.
"""
from __future__ import annotations

import argparse
import calendar
import datetime as dt
import io
import json
import math
import random
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from . import archive as ar
from . import edinet as ed
from . import facts as fs
from . import history as hi
from . import monthly as mo
from . import panel as pn

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "history_synthetic"
IN_YEAR_OUT = ROOT / "data" / "inyear_synthetic"
SEED = 20261223
TODAY = dt.date(2026, 12, 1)
HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"]
M = 1_000_000

# sector: (name, n companies, mean log growth, spread of company means, growth noise,
#          mean margin, spread of company margins, margin noise, 2020 shock to growth, to margin, year-end months)
SECTORS: dict[str, tuple[str, int, float, float, float, float, float, float, float, float, tuple[int, ...]]] = {
    "retail": ("retail", 7, 0.030, 0.020, 0.040, 0.050, 0.020, 0.010, -0.04, -0.010, (2, 2, 8, 3)),
    "restaurants": ("restaurants", 6, 0.035, 0.025, 0.055, 0.045, 0.020, 0.015, -0.25, -0.060, (3, 12, 2, 8)),
    "telecom": ("telecom", 4, 0.020, 0.010, 0.020, 0.170, 0.030, 0.010, 0.01, 0.000, (3,)),
    "railways": ("railways", 5, 0.010, 0.008, 0.025, 0.130, 0.030, 0.012, -0.35, -0.150, (3,)),
    "utilities": ("utilities", 5, 0.015, 0.010, 0.080, 0.050, 0.020, 0.030, -0.03, 0.000, (3,)),
    "ecommerce": ("e-commerce", 6, 0.120, 0.050, 0.070, 0.090, 0.050, 0.030, 0.10, 0.020, (12, 3, 6)),
    "electronics": ("electronics", 6, 0.025, 0.015, 0.060, 0.070, 0.025, 0.020, -0.06, -0.010, (3,)),
    "food": ("food and drink", 5, 0.020, 0.010, 0.030, 0.090, 0.030, 0.010, -0.02, 0.000, (12, 3)),
}
PHI, RHO, LEVERAGE = 0.25, 0.60, 0.15  # growth persistence, margin persistence, margin per unit of surprise growth


def month_end(year: int, month: int) -> dt.date:
    return dt.date(year, month, calendar.monthrange(year, month)[1])


def working_day(day: dt.date) -> dt.date:
    while day.weekday() >= 5:
        day += dt.timedelta(days=1)
    return day


class Company:
    def __init__(self, code: str, sector: str, rng: random.Random):
        name, _, g, tau, sig, m, tau_m, sig_m, self.shock_g, self.shock_m, months = SECTORS[sector]
        self.code, self.sector = code, sector
        self.edinet = f"E9{code}"
        self.name_en = f"Synthetic {name} {code[2:]}"
        self.name_ja = f"シンセティック{code}株式会社"
        self.fye_month = months[(int(code[2:]) - 1) % len(months)]
        self.mu = rng.gauss(g, tau)
        self.sigma = sig * math.exp(rng.gauss(0, 0.25))
        self.mbar = max(0.005, rng.gauss(m, tau_m))
        self.sigma_m = sig_m * math.exp(rng.gauss(0, 0.25))
        self.size = math.exp(rng.uniform(math.log(4e10), math.log(4e12)))
        self.shares = round(rng.uniform(5e7, 2e9))
        self.standard = {y: "JGAAP" for y in range(2009, 2028)}
        self.traits: list[str] = []
        self.first_report = 2011   # label year of the first report filed
        self.last_report = 2026
        self.no_csv: set[int] = set()
        self.restated_at: dict[int, tuple[float, float, bool]] = {}
        self.amended: dict[int, float] = {}
        self.asbj29 = 0.0
        self.split: tuple[str, float] | None = None
        self.old_units = False
        self.move_year_end: int | None = None
        self.operating_revenue = sector in ("railways", "telecom")
        self.presents_operating_income = True
        self.parent_only = False
        self.us_summary_profit = False

    def year_end(self, year: int) -> dt.date:
        """Year end of the fiscal year labelled `year`: its calendar year,
        except after a move to December, where label n ends in December n-1
        (so that no label is skipped: the short year has one of its own)."""
        if self.move_year_end is not None and year >= self.move_year_end:
            return month_end(year - 1, 12)
        return month_end(year, self.fye_month)


def make_companies(rng: random.Random) -> list[Company]:
    out = []
    for s, (sector, spec) in enumerate(SECTORS.items(), start=1):
        for i in range(1, spec[1] + 1):
            out.append(Company(f"0{s}{i:02d}", sector, rng))
    by = {c.code: c for c in out}

    def trait(code: str, text: str) -> Company:
        by[code].traits.append(text)
        return by[code]

    # accounting standard changes
    for code, year in (("0101", 2019), ("0401", 2017), ("0602", 2021), ("0703", 2023), ("0801", 2018)):
        c = trait(code, f"IFRS from the year ending {year}")
        c.standard.update({y: "IFRS" for y in range(year, 2028)})
    for code, year, profit in (("0701", 2021, True), ("0702", 2018, False)):
        c = trait(code, f"US GAAP until {year - 1}, then IFRS; statements not tagged under US GAAP")
        c.standard.update({y: "USGAAP" for y in range(2009, year)} | {y: "IFRS" for y in range(year, 2028)})
        c.us_summary_profit = profit
    # the 2021 revenue standard bites retailers
    for code, cut in (("0102", 0.22), ("0103", 0.08), ("0104", 0.35), ("0201", 0.03), ("0502", 0.05)):
        trait(code, f"2021 revenue standard cuts sales by {cut:.0%}").asbj29 = cut
    # restatements: year -> (sales factor, profit factor, whole table restated?)
    for code, year, fs_, fp, whole in (("0102", 2018, 0.97, 1.00, False), ("0105", 2022, 0.94, 0.98, True),
                                       ("0202", 2020, 0.99, 0.90, False), ("0301", 2024, 0.96, 1.00, False),
                                       ("0403", 2019, 1.00, 1.05, False), ("0503", 2023, 0.92, 0.97, True),
                                       ("0603", 2025, 0.98, 0.95, False), ("0704", 2020, 0.95, 1.00, False),
                                       ("0802", 2021, 0.97, 1.02, False), ("0101", 2024, 0.98, 1.00, False)):
        trait(code, f"report for {year} restates {year - 1}" + (" and all older columns" if whole else "")
              ).restated_at[year] = (fs_, fp, whole)
    for code, year, f in (("0203", 2022, 0.985), ("0604", 2024, 1.012), ("0303", 2019, 0.97)):
        trait(code, f"amendment to the {year} report").amended[year] = f
    # listed late, gone early, reports without CSV
    for code, year in (("0106", 2019), ("0204", 2021), ("0605", 2020), ("0606", 2023)):
        trait(code, f"first report is for {year}").first_report = year
    trait("0206", "last report is for 2021 (taken private)").last_report = 2021
    trait("0705", "last report is for 2023 (merged)").last_report = 2023
    trait("0304", "no CSV for the 2018 report").no_csv = {2018}
    trait("0504", "no CSV for the 2019 and 2020 reports: two years of operating income are lost").no_csv = {2019, 2020}
    trait("0805", "no CSV for the 2022 report").no_csv = {2022}
    # other shapes
    trait("0205", "moves its year end from March to December in 2022 (a nine-month year)").move_year_end = 2023
    by["0205"].fye_month = 3
    for code in ("0107", "0706"):
        trait(code, "parent-only accounts").parent_only = True
    for code in ("0803", "0404"):
        c = trait(code, "states no operating income (IFRS)")
        c.presents_operating_income = False
        c.standard.update({y: "IFRS" for y in range(2009, 2028)})
    trait("0505", "reports before 2019 are in 百万円").old_units = True
    for code, when, ratio in (("0103", "2021-09-29", 5.0), ("0601", "2023-03-30", 3.0), ("0402", "2020-06-29", 2.0)):
        trait(code, f"{ratio:g}-for-1 split on {when}").split = (when, ratio)
    return out


# -- the numbers --------------------------------------------------------------
def simulate(c: Company, rng: random.Random, sector_shock: dict[int, float]) -> dict[int, dict[str, float]]:
    """True figures per label year 2011..2026 (JGAAP basis, before any event)."""
    out: dict[int, dict[str, float]] = {}
    sales, g, m = c.size, c.mu, c.mbar
    assets_per_sale = rng.uniform(0.6, 1.8)
    equity_ratio = rng.uniform(0.25, 0.6)
    for year in range(2011, 2027):
        end = c.year_end(year)
        hit = 1.0 if dt.date(2020, 4, 30) <= end <= dt.date(2021, 3, 31) else \
            -0.6 if dt.date(2021, 4, 30) <= end <= dt.date(2022, 3, 31) else 0.0  # the shock, then most of it back
        g = c.mu + PHI * (g - c.mu) + sector_shock[year] + hit * c.shock_g + rng.gauss(0, c.sigma)
        m = c.mbar + RHO * (m - c.mbar) + LEVERAGE * (g - c.mu) + (hit if hit > 0 else 0) * c.shock_m \
            + rng.gauss(0, c.sigma_m)
        months = 9 if c.move_year_end == year else 12
        sales *= math.exp(g)
        equity_ratio = min(0.8, max(0.15, equity_ratio + rng.gauss(0, 0.01)))
        assets = sales * assets_per_sale
        out[year] = {"sales": sales * months / 12, "profit": sales * m * months / 12, "months": months,
                     "ordinary": sales * (m + rng.gauss(0.003, 0.004)) * months / 12,
                     "net": sales * (m * 0.66 + rng.gauss(0, 0.006)) * months / 12,
                     "assets": assets, "equity": assets * equity_ratio, "cash_flow": sales * (m + 0.04) * months / 12,
                     "employees": round(sales / 4e7), "g": g, "m": m}
    return out


def to_standard(v: dict[str, float], std: str, c: Company, year: int) -> dict[str, float]:
    """The same year as stated under a standard. IFRS: no goodwill
    amortisation (profit up), some sales netted (sales down)."""
    out = dict(v)
    starts = c.year_end(year - 1) + dt.timedelta(days=1)
    if std == "JGAAP" and c.asbj29 and starts.isoformat() >= hi.REVENUE_STANDARD:
        out["sales"] = v["sales"] * (1 - c.asbj29)
    if std in ("IFRS", "USGAAP"):
        out["sales"] = v["sales"] * 0.985
        out["profit"] = v["profit"] * 1.06 + v["sales"] * 0.002
        out["net"] = v["net"] * 1.05
        out["equity"] = v["equity"] * 1.04
    return out


def mil(x: float) -> int:
    return round(x / M) * M


class Report:
    """One annual report (or amendment) as rows of EDINET's CSV."""

    def __init__(self, c: Company, year: int, doc_id: str, doc_type: str, filed: dt.date):
        self.c, self.year, self.doc_id, self.doc_type, self.filed = c, year, doc_id, doc_type, filed
        self.rows: list[tuple[str, str, str, str]] = []
        self.truth: list[dict[str, Any]] = []
        self.unit = "百万円" if c.old_units and year < 2019 else "円"
        self.form = "jpcrp030000-asr-001"
        self.period: dict[str, Any] = {}  # in-year reports: what every truth row of this report is about

    def add(self, element: str, context: str, value: float | str, unit: str | None = None, *,
            metric: str | None = None, back: int = 0, std: str = "", source: str = "") -> None:
        unit = self.unit if unit is None else unit
        if isinstance(value, float) and unit in ("円", "百万円"):
            value = mil(value)
        shown = value
        if unit == "百万円" and not isinstance(value, str):
            shown = round(value / M)
        if isinstance(shown, int) and shown < 0 and self.year % 2:  # both ways of writing a loss occur
            text = f"△{-shown}"
        else:
            text = str(shown)
        self.rows.append((element, context, unit, text))
        if metric:
            scope = "nonconsolidated" if self.c.parent_only else "consolidated"
            self.truth.append({"code": self.c.code, "doc_id": self.doc_id, "metric": metric, "source": source,
                               "fiscal_year_end": self.c.year_end(self.year - back).isoformat(),
                               "standard": std, "scope": scope, "value": float(value), **self.period})

    def csv(self) -> bytes:
        buf = io.StringIO()
        buf.write("\t".join(f'"{h}"' for h in HEADER) + "\n")
        for el, ctx, unit, v in self.rows:
            buf.write("\t".join(f'"{x}"' for x in (el, "SYNTHETIC", ctx, "", "", "", "JPY" if unit else "", unit, v))
                      + "\n")
        return buf.getvalue().encode("utf-16")

    def zip(self) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(zipfile.ZipInfo(f"XBRL_TO_CSV/{self.form}_{self.c.edinet}-000_SYNTHETIC.csv"), self.csv())
            zf.writestr(zipfile.ZipInfo("XBRL_TO_CSV/jpaud-aar-cn-001_SYNTHETIC.csv"),
                        ('"要素ID"\t"項目名"\t"コンテキストID"\t"相対年度"\t"連結・個別"\t"期間・時点"\t"ユニットID"\t"単位"\t"値"\n'
                         '"jppfs_cor:NetSales"\t"SYNTHETIC"\t"CurrentYearDuration"\t""\t""\t""\t"JPY"\t"円"\t"1"\n'
                         ).encode("utf-16"))
        return buf.getvalue()


def context(back: int, kind: str, member: str = "") -> str:
    return ("CurrentYear" if back == 0 else f"Prior{back}Year") + kind + member


def write_report(r: Report, stated: dict[tuple[int, str], dict[str, float]], first_year: int) -> None:
    """Fill a report from `stated[(year, standard)]`, the figures as the
    company states them at this moment."""
    c, year = r.c, r.year
    std = c.standard[year]
    member = "_NonConsolidatedMember" if c.parent_only else ""
    end = c.year_end(year)
    start = c.year_end(year - 1) + dt.timedelta(days=1)
    names = {"JGAAP": "Japan GAAP", "IFRS": "IFRS", "USGAAP": "US GAAP"}
    for k, text in (("AccountingStandardsDEI", names[std]), ("CurrentFiscalYearEndDateDEI", end.isoformat()),
                 ("CurrentFiscalYearStartDateDEI", start.isoformat()), ("EDINETCodeDEI", c.edinet),
                 ("SecurityCodeDEI", c.code + "0"),
                 ("WhetherConsolidatedFinancialStatementsArePreparedDEI", "false" if c.parent_only else "true")):
        r.add(f"jpdei_cor:{k}", "FilingDateInstant", text, "")
    if year - 1 >= first_year:
        r.add("jpdei_cor:PreviousFiscalYearStartDateDEI", "FilingDateInstant",
              (c.year_end(year - 2) + dt.timedelta(days=1)).isoformat(), "")
        r.add("jpdei_cor:PreviousFiscalYearEndDateDEI", "FilingDateInstant", c.year_end(year - 1).isoformat(), "")

    def summary(name: str, back: int, kind: str, value: float | str, s: str, unit: str | None = None,
                metric: str | None = None, prefix: str = "jpcrp_cor") -> None:
        tag = {"JGAAP": "", "IFRS": "IFRS", "USGAAP": "USGAAP"}[s]
        r.add(f"{prefix}:{name}{tag}SummaryOfBusinessResults", context(back, kind, member), value, unit,
              metric=metric, back=back, std=s, source="summary")

    # the five-year table: each year under every standard the company states it in
    for back in range(4, -1, -1):
        y = year - back
        if y < first_year:
            continue
        # a year is shown under its own standard, and the year before a move
        # also under the new one
        for s in dict.fromkeys((c.standard[y], std)):
            v = stated.get((y, s))
            if v is None:
                continue
            prev = stated.get((y - 1, s))
            # after a split, per-share figures are restated one year back only
            when, ratio = c.split or ("9999-12-31", 1.0)
            split = end.isoformat() >= when and (back <= 1 or c.year_end(y).isoformat() >= when)
            shares = c.shares * (ratio if split else 1.0)
            sales = ("OperatingRevenue1" if c.operating_revenue else "NetSales") if s == "JGAAP" else \
                "Revenue" if s == "IFRS" else "Revenues"
            summary(sales, back, "Duration", v["sales"], s, metric="revenue")
            if s == "JGAAP":
                summary("OrdinaryIncomeLoss", back, "Duration", v["ordinary"], s, metric="ordinary_income")
                net = "NetIncomeLoss" if c.parent_only else "ProfitLossAttributableToOwnersOfParent"
                summary(net, back, "Duration", v["net"], s, metric="net_income")
                summary("NetAssets", back, "Instant", v["equity"] * 1.03, s, metric="net_assets")
                summary("TotalAssets", back, "Instant", v["assets"], s, metric="total_assets")
                summary("NetAssetsPerShare", back, "Instant", f"{v['equity'] / shares:.2f}", s, "")
                summary("EquityToAssetRatio", back, "Instant", f"{mil(v['equity']) / mil(v['assets']):.3f}", s, "")
                summary("NetCashProvidedByUsedInOperatingActivities", back, "Duration", v["cash_flow"], s,
                        metric="op_cash_flow")
            else:
                pretax = "ProfitLossBeforeTax" if s == "IFRS" else "IncomeBeforeIncomeTaxes"
                summary(pretax, back, "Duration", v["ordinary"], s, metric="pretax_income")
                net = "ProfitLossAttributableToOwnersOfParent" if s == "IFRS" else "NetIncomeLossAttributableToOwnersOfParent"
                summary(net, back, "Duration", v["net"], s, metric="net_income")
                summary("EquityAttributableToOwnersOfParent", back, "Instant", v["equity"], s, metric="equity")
                summary("TotalAssets", back, "Instant", v["assets"], s, metric="total_assets")
                if s == "IFRS":  # the taxonomy's trap: this element is book value per share
                    summary("EquityToAssetRatio", back, "Instant", f"{v['equity'] / shares:.2f}", s, "")
                summary("RatioOfOwnersEquityToGrossAssets", back, "Instant",
                        f"{mil(v['equity']) / mil(v['assets']):.3f}", s, "")
                summary("CashFlowsFromUsedInOperatingActivities", back, "Duration", v["cash_flow"], s,
                        metric="op_cash_flow")
                if s == "USGAAP" and c.us_summary_profit:
                    summary("OperatingIncomeLoss", back, "Duration", v["profit"], s, metric="operating_income")
            summary("BasicEarningsLossPerShare", back, "Duration", f"{v['net'] / shares:.2f}", s, "")
            if prev and prev["equity"] > 0:
                roe = mil(v["net"]) / ((mil(v["equity"]) + mil(prev["equity"])) / 2)
                summary("RateOfReturnOnEquity", back, "Duration", f"{roe:.3f}", s, "")
        v0 = stated.get((y, c.standard[y])) or stated.get((y, std))
        if v0:
            r.add("jpcrp_cor:NumberOfEmployees", context(back, "Instant", member), int(v0["employees"]), "",
                  metric="employees", back=back, std=std, source="summary")
        if not c.parent_only:  # the parent's own table must never leak into the group's
            vv = stated.get((y, "JGAAP")) or stated.get((y, std))
            if vv:
                r.add("jpcrp_cor:NetSalesSummaryOfBusinessResults", context(back, "Duration", "_NonConsolidatedMember"),
                      vv["sales"] * 0.4)

    # the statements: this year and last year under this report's standard
    if std != "USGAAP":
        for back in (1, 0):
            v = stated.get((year - back, std))
            if v is None:
                continue
            if std == "IFRS":
                r.add("jpigp_cor:RevenueIFRS", context(back, "Duration"), v["sales"],
                      metric="revenue", back=back, std=std, source="statement")
                if c.presents_operating_income:
                    r.add("jpigp_cor:OperatingProfitLossIFRS", context(back, "Duration"), v["profit"],
                          metric="operating_income", back=back, std=std, source="statement")
                r.add("jpigp_cor:ProfitLossAttributableToOwnersOfParentIFRS", context(back, "Duration"), v["net"],
                      metric="net_income", back=back, std=std, source="statement")
                r.add("jpigp_cor:AssetsIFRS", context(back, "Instant"), v["assets"])
                # a segment's share of sales: same element, another context
                r.add("jpigp_cor:RevenueIFRS", context(back, "Duration") + "_ReportableSegmentsMember", v["sales"] * 0.7)
            else:
                sales = "OperatingRevenue1" if c.operating_revenue else "NetSales"
                r.add(f"jppfs_cor:{sales}", context(back, "Duration", member), v["sales"],
                      metric="revenue", back=back, std=std, source="statement")
                r.add("jppfs_cor:OperatingIncome", context(back, "Duration", member), v["profit"],
                      metric="operating_income", back=back, std=std, source="statement")
                r.add("jppfs_cor:OrdinaryIncome", context(back, "Duration", member), v["ordinary"])
                if not c.parent_only:
                    r.add("jppfs_cor:ProfitLossAttributableToOwnersOfParent", context(back, "Duration"), v["net"],
                          metric="net_income", back=back, std=std, source="statement")
                    r.add("jppfs_cor:NetSales", context(back, "Duration", "_NonConsolidatedMember"), v["sales"] * 0.4)
                r.add("jppfs_cor:Assets", context(back, "Instant", member), v["assets"])
    r.add("jpcrp_cor:BusinessResultsOfGroupTextBlock", "FilingDateInstant", "<p>SYNTHETIC text</p>", "")
    r.add("jpcrp_cor:NumberOfSharesHeldNumberOfUnitsFinancialInstitutions", "CurrentYearInstant_Row1Member", 12345, "")


# -- in-year reports ----------------------------------------------------------
# Share of a year's sales in each of its four quarters, by sector. Retail is
# strongly back-loaded (the year-end season falls in the last quarter).
SEASONS: dict[str, tuple[float, float, float, float]] = {
    "retail": (0.215, 0.225, 0.230, 0.330), "restaurants": (0.240, 0.265, 0.235, 0.260),
    "telecom": (0.245, 0.250, 0.250, 0.255), "railways": (0.250, 0.262, 0.250, 0.238),
    "utilities": (0.220, 0.270, 0.215, 0.295), "ecommerce": (0.220, 0.232, 0.240, 0.308),
    "electronics": (0.212, 0.250, 0.238, 0.300), "food": (0.228, 0.272, 0.250, 0.250),
}
# How far each quarter's operating margin sits from the year's, as a share of that quarter's sales.
MARGIN_SEASONS: dict[str, tuple[float, float, float, float]] = {
    "retail": (-0.012, -0.006, -0.008, 0.018), "restaurants": (-0.020, 0.015, -0.010, 0.012),
    "telecom": (0.006, 0.004, 0.000, -0.010), "railways": (0.010, 0.015, 0.005, -0.030),
    "utilities": (0.035, -0.020, 0.030, -0.040), "ecommerce": (-0.010, 0.000, 0.000, 0.008),
    "electronics": (-0.015, 0.005, 0.000, 0.008), "food": (-0.005, 0.015, 0.000, -0.010),
}
NO_QUARTERLY_FROM = dt.date(2024, 4, 1)  # as pipeline.inyear.NO_QUARTERLY_FROM
SHOCK_TILT = (1.7, 1.0, 0.8, 0.5)  # the 2020 shock fell on the first quarter of the year it hit
# (code, label year, quarter): what goes wrong with one in-year report
IN_YEAR_TRAPS: dict[tuple[str, int, int], str] = {
    ("0103", 2022, 3): "missing",     # the third-quarter report is in no list
    ("0302", 2020, 1): "no_csv",      # listed, but without a CSV
    ("0501", 2019, 3): "missing",
    ("0202", 2023, 2): "amended",     # an amendment to the half-year figures, four months later
    ("0601", 2021, 3): "amended",
    ("0401", 2025, 2): "amended",     # an amendment to a half-year report (new regime)
}


def add_months(day: dt.date, n: int) -> dt.date:
    """The last day of the n-th month from a period's first day."""
    m = day.month - 1 + n
    return dt.date(day.year + m // 12, m % 12 + 1, 1) - dt.timedelta(days=1)


def quarter_shares(c: Company, year: int, months: int, rng: random.Random, own: tuple[list[float], list[float]],
                   end: dt.date) -> tuple[list[float], list[float]]:
    """(share of the year's sales, margin deviation) per quarter of one year:
    the sector's season, the company's own lasting tilt, a little noise each
    year, and the 2020 shock front-loaded. A nine-month year has three."""
    n = months // 3
    hit = 1.0 if dt.date(2020, 4, 30) <= end <= dt.date(2021, 3, 31) else 0.0
    w = [SEASONS[c.sector][q] * math.exp(own[0][q] + rng.gauss(0, 0.012) + hit * c.shock_g * (SHOCK_TILT[q] - 1.0))
         for q in range(n)]
    total = sum(w)
    dev = [MARGIN_SEASONS[c.sector][q] + own[1][q] + rng.gauss(0, 0.006) for q in range(n)]
    return [x / total for x in w], dev


def quarters(v: dict[str, float], shares: list[float], dev: list[float]) -> list[dict[str, float]]:
    """One year's stated figures cut into quarters that add up to it exactly."""
    sales = [v["sales"] * s for s in shares]
    extra = [sales[q] * dev[q] for q in range(len(shares))]
    mean = sum(extra)
    profit = [v["profit"] * shares[q] + extra[q] - mean * shares[q] for q in range(len(shares))]
    return [{"sales": sales[q], "profit": profit[q],
             "ordinary": profit[q] + (v["ordinary"] - v["profit"]) * shares[q],
             "net": v["net"] * shares[q] + (profit[q] - v["profit"] * shares[q]) * 0.66} for q in range(len(shares))]


def write_in_year(r: Report, kind: str, q: int, cur: list[dict[str, float]], prev: list[dict[str, float]] | None,
                  last_full: dict[str, float] | None, modern: bool, quarter_columns: bool, interim_names: bool) -> None:
    """Fill a quarterly or half-year report: the summary table and the income
    statement, year to date for this year and last, and the three months as
    a column of their own where the company prints one."""
    c, year = r.c, r.year
    std = c.standard[year]
    member = "_NonConsolidatedMember" if c.parent_only else ""
    start = c.year_end(year - 1) + dt.timedelta(days=1)
    end = add_months(start, 3 * q)
    names = {"JGAAP": "Japan GAAP", "IFRS": "IFRS", "USGAAP": "US GAAP"}
    dei = [("AccountingStandardsDEI", names[std]), ("CurrentFiscalYearStartDateDEI", start.isoformat()),
           ("CurrentFiscalYearEndDateDEI", c.year_end(year).isoformat()), ("CurrentPeriodEndDateDEI", end.isoformat()),
           ("EDINETCodeDEI", c.edinet), ("SecurityCodeDEI", c.code + "0"),
           ("WhetherConsolidatedFinancialStatementsArePreparedDEI", "false" if c.parent_only else "true")]
    if modern:  # every real report looked at has these; the reader's fallbacks are tested by hand-written reports
        dei.append(("TypeOfCurrentPeriodDEI", "HY" if interim_names else f"Q{q}"))
        if prev is not None:
            prev_start = c.year_end(year - 2) + dt.timedelta(days=1)
            dei += [("ComparativePeriodEndDateDEI", add_months(prev_start, 3 * q).isoformat()),
                    ("PreviousFiscalYearStartDateDEI", prev_start.isoformat()),
                    ("PreviousFiscalYearEndDateDEI", c.year_end(year - 1).isoformat())]
    for k, text in dei:
        r.add(f"jpdei_cor:{k}", "FilingDateInstant", text, "")
    ytd_names = ("Interim", "Prior1Interim") if interim_names else ("CurrentYTD", "Prior1YTD")
    columns: list[tuple[str, int, str, dict[str, float]]] = []  # context name, years back, basis, figures
    for back, series in ((1, prev), (0, cur)):
        if series is None or len(series) < q:
            continue
        ytd = {k: sum(x[k] for x in series[:q]) for k in series[0]}
        columns.append((ytd_names[back], back, "ytd", ytd))
        if quarter_columns and q > 1:
            columns.append((("CurrentQuarter", "Prior1Quarter")[back], back, "single", series[q - 1]))
    tag = {"JGAAP": "", "IFRS": "IFRS", "USGAAP": "USGAAP"}[std]
    sales = ("OperatingRevenue1" if c.operating_revenue else "NetSales") if std == "JGAAP" else \
        "Revenue" if std == "IFRS" else "Revenues"
    pretax = {"JGAAP": "OrdinaryIncomeLoss", "IFRS": "ProfitLossBeforeTax", "USGAAP": "IncomeBeforeIncomeTaxes"}[std]
    net = "NetIncomeLoss" if c.parent_only and std == "JGAAP" else \
        "NetIncomeLossAttributableToOwnersOfParent" if std == "USGAAP" else "ProfitLossAttributableToOwnersOfParent"
    for name, back, basis, v in columns:
        ctx = name + "Duration" + member
        r.period = {"period": {1: "Q1", 2: "H1", 3: "Q3"}[q], "basis": basis}

        def summary(element: str, value: float, metric: str) -> None:
            r.add(f"jpcrp_cor:{element}{tag}SummaryOfBusinessResults", ctx, value, metric=metric, back=back,
                  std=std, source="summary")
        if basis == "ytd":  # the table shows the year to date only
            summary(sales, v["sales"], "revenue")
            summary(pretax, v["ordinary"], "ordinary_income" if std == "JGAAP" else "pretax_income")
            summary(net, v["net"], "net_income")
            if std == "USGAAP" and c.us_summary_profit:
                summary("OperatingIncomeLoss", v["profit"], "operating_income")
        if std == "IFRS":
            r.add("jpigp_cor:RevenueIFRS", ctx, v["sales"], metric="revenue", back=back, std=std, source="statement")
            if c.presents_operating_income:
                r.add("jpigp_cor:OperatingProfitLossIFRS", ctx, v["profit"], metric="operating_income", back=back,
                      std=std, source="statement")
            r.add("jpigp_cor:ProfitLossAttributableToOwnersOfParentIFRS", ctx, v["net"], metric="net_income",
                  back=back, std=std, source="statement")
            r.add("jpigp_cor:RevenueIFRS", name + "Duration_ReportableSegmentsMember", v["sales"] * 0.7)
        elif std == "JGAAP":
            r.add(f"jppfs_cor:{'OperatingRevenue1' if c.operating_revenue else 'NetSales'}", ctx, v["sales"],
                  metric="revenue", back=back, std=std, source="statement")
            r.add("jppfs_cor:OperatingIncome", ctx, v["profit"], metric="operating_income", back=back, std=std,
                  source="statement")
            r.add("jppfs_cor:OrdinaryIncome", ctx, v["ordinary"])
            if not c.parent_only:
                r.add("jppfs_cor:ProfitLossAttributableToOwnersOfParent", ctx, v["net"], metric="net_income",
                      back=back, std=std, source="statement")
    r.period = {}
    if last_full is not None and kind == "quarterly":  # the table's column for the last full year: not an in-year figure
        r.add(f"jpcrp_cor:{sales}{tag}SummaryOfBusinessResults", "Prior1YearDuration" + member, last_full["sales"])
    r.add("jpcrp_cor:BusinessResultsOfGroupTextBlock", "FilingDateInstant", "<p>SYNTHETIC text</p>", "")


def in_year_reports(c: Company, true: dict[int, dict[str, float]],
                    after: dict[int, dict[tuple[int, str], dict[str, float]]], seed: int, world: dict[str, Any]) -> None:
    """The quarterly and half-year reports of one company, into `world`
    (lists, zips, truth). Drawn from a generator of its own, so the annual
    world is the same with or without them. The quarters of a year add up to
    the year the annual report states; last year's quarters are stated again
    as comparatives, and carry a restatement from the first quarter of the
    year whose annual report restates."""
    rng = random.Random(f"{seed}/in-year/{c.code}")
    own = ([rng.gauss(0, 0.035) for _ in range(4)], [rng.gauss(0, 0.004) for _ in range(4)])
    years = dict(true)
    last = max(true)
    nxt = last + 1  # a year in progress beyond the simulated ones (February year ends)
    growth = math.exp(c.mu + rng.gauss(0, c.sigma))
    years[nxt] = {**true[last], "sales": true[last]["sales"] * growth, "profit": true[last]["profit"] * growth,
                  "ordinary": true[last]["ordinary"] * growth, "net": true[last]["net"] * growth, "months": 12}
    shares = {y: quarter_shares(c, y, int(v["months"]), rng, own, c.year_end(y)) for y, v in sorted(years.items())}
    world["shares"][c.code] = {c.year_end(y).isoformat(): [round(x, 5) for x in sh[0]] for y, sh in shares.items()}
    start_quarter = 1 + int(c.code) % 3 if c.first_report > 2011 else 1  # listed part-way through its first year
    for year in range(max(c.first_report, min(true) + 1), min(c.last_report + 1, nxt) + 1):
        if year not in years:
            continue
        std = c.standard[year]
        cur = quarters(to_standard(years[year], std, c, year), *shares[year])
        base = (after.get(year - 1) or {}).get((year - 1, std)) or to_standard(years[year - 1], std, c, year - 1)
        if year in c.restated_at:  # the restatement is first seen in this year's first-quarter comparatives
            f_sales, f_profit, _ = c.restated_at[year]
            base = {**base, "sales": base["sales"] * f_sales, "profit": base["profit"] * f_profit}
        prev = quarters(base, *shares[year - 1])
        fy_start = c.year_end(year - 1) + dt.timedelta(days=1)
        for q in range(1, int(years[year]["months"]) // 3):
            if year == c.first_report and q < start_quarter:
                continue
            if c.last_report < 2026 and year == c.last_report + 1 and (q > 1 or c.code != "0206"):
                continue  # taken private after its first quarter; merged before it
            end = add_months(fy_start, 3 * q)
            quarter_start = add_months(fy_start, 3 * (q - 1)) + dt.timedelta(days=1)
            new_regime = quarter_start >= NO_QUARTERLY_FROM
            if new_regime and q != 2:
                continue  # no report for a first or third quarter any more
            filed = working_day(end + dt.timedelta(days=rng.randint(36, 45)))
            if filed > TODAY - dt.timedelta(days=3) or filed < TODAY - dt.timedelta(days=3650):
                continue
            kind = "half_year" if new_regime else "quarterly"
            trap = IN_YEAR_TRAPS.get((c.code, year, q))
            if trap == "missing":
                continue
            this, before = cur, prev if len(prev) > q or len(prev) == 4 else None

            def put(doc_type: str, day: dt.date, figures: list[dict[str, float]], csv: bool = True) -> None:
                world["n"] += 1
                r = Report(c, year, f"SYQ{world['n']:05d}", doc_type, day)
                # as in the real files: the first half-year reports came on the quarterly form (period "Q2",
                # year-to-date names), those of years from April 2025 on a form of their own ("HY", Interim)
                own_form = kind == "half_year" and fy_start >= dt.date(2025, 4, 1)
                r.form = "jpcrp040300-ssr-001" if own_form else "jpcrp040300-q%dr-001" % q
                write_in_year(r, kind, q, figures, before, after.get(year - 1, {}).get((year - 1, std)),
                              modern=True, quarter_columns=std == "IFRS" or int(c.code) % 4 == 0,
                              interim_names=own_form)
                world["lists"].setdefault(day.isoformat(), []).append({
                    "docID": r.doc_id, "secCode": c.code + "0", "edinetCode": c.edinet, "filerName": c.name_ja,
                    "docTypeCode": doc_type, "submitDateTime": f"{day.isoformat()} 15:00",
                    # the list's period: the quarter for a quarterly report, the fiscal year for a half-year one
                    "periodStart": {"140": quarter_start.isoformat(), "160": fy_start.isoformat()}.get(doc_type),
                    "periodEnd": {"140": end.isoformat(), "160": c.year_end(year).isoformat()}.get(doc_type),
                    "docDescription": "SYNTHETIC " + ("四半期報告書" if kind == "quarterly" else "半期報告書"),
                    "withdrawalStatus": "0", "csvFlag": "1" if csv else "0", "parentDocID": None})
                if csv:
                    world["zips"][r.doc_id] = r.zip()
                    world["truth"] += r.truth
            put("140" if kind == "quarterly" else "160", filed, this, csv=trap != "no_csv")
            if trap == "amended":  # the latest quarter's sales were overstated; profit falls by half of it
                fixed = [dict(x) for x in this]
                cut = fixed[q - 1]["sales"] * 0.03
                fixed[q - 1].update(sales=fixed[q - 1]["sales"] - cut, profit=fixed[q - 1]["profit"] - cut * 0.5,
                                    ordinary=fixed[q - 1]["ordinary"] - cut * 0.5, net=fixed[q - 1]["net"] - cut * 0.33)
                put("150" if kind == "quarterly" else "170", working_day(filed + dt.timedelta(days=rng.randint(60, 130))),
                    fixed)


def generate(seed: int = SEED) -> dict[str, Any]:
    """The whole world: {"companies", "lists": {day: [docs]}, "zips": {doc_id: bytes},
    "truth": [...], "prices", "splits", "universe", "today"}."""
    rng = random.Random(seed)
    companies = make_companies(rng)
    shocks = {s: {y: rng.gauss(0, 0.012) for y in range(2011, 2027)} for s in SECTORS}
    lists: dict[str, list[dict[str, Any]]] = {}
    zips: dict[str, bytes] = {}
    truth: list[dict[str, Any]] = []
    params: dict[str, Any] = {}
    in_year: dict[str, Any] = {"lists": {}, "zips": {}, "truth": [], "shares": {}, "n": 0}
    n = 0

    def file(c: Company, r: Report, csv: bool) -> None:
        lists.setdefault(r.filed.isoformat(), []).append({
            "docID": r.doc_id, "secCode": c.code + "0", "edinetCode": c.edinet, "filerName": c.name_ja,
            "docTypeCode": r.doc_type, "submitDateTime": f"{r.filed.isoformat()} 15:00",
            "periodEnd": c.year_end(r.year).isoformat() if r.doc_type == "120" else None,
            "docDescription": "SYNTHETIC 有価証券報告書", "withdrawalStatus": "0", "csvFlag": "1" if csv else "0",
            "parentDocID": None})
        if csv:
            zips[r.doc_id] = r.zip()
            truth.extend(r.truth)

    for c in companies:
        true = simulate(c, rng, shocks[c.sector])
        params[c.code] = {"sector": c.sector, "mu": round(c.mu, 5), "sigma": round(c.sigma, 5),
                          "mbar": round(c.mbar, 5), "sigma_m": round(c.sigma_m, 5), "traits": c.traits,
                          "true_growth": {str(c.year_end(y)): round(v["g"], 5) for y, v in true.items()},
                          "true_margin": {str(c.year_end(y)): round(v["m"], 5) for y, v in true.items()}}
        first_year = min(true)
        stated: dict[tuple[int, str], dict[str, float]] = {}
        after: dict[int, dict[tuple[int, str], dict[str, float]]] = {}  # the stated figures once year's report is out
        for year in range(first_year, c.last_report + 1):
            std = c.standard[year]
            end = c.year_end(year)
            if end > TODAY - dt.timedelta(days=80):
                break
            stated[(year, std)] = to_standard(true[year], std, c, year)
            if c.standard[year - 1] != std and (year - 1, c.standard[year - 1]) in stated:
                # the year of the move: last year is stated again under the new standard
                stated[(year - 1, std)] = to_standard(true[year - 1], std, c, year - 1)
            if year in c.restated_at:
                f_sales, f_profit, whole = c.restated_at[year]
                for y in range(year - (4 if whole else 1), year):
                    for s in ("JGAAP", "IFRS", "USGAAP"):
                        if (y, s) in stated:
                            old = stated[(y, s)]
                            stated[(y, s)] = {**old, "sales": old["sales"] * f_sales, "profit": old["profit"] * f_profit}
            after[year] = dict(stated)
            filed = working_day(end + dt.timedelta(days=rng.randint(78, 91)))
            if year < c.first_report or filed < TODAY - dt.timedelta(days=3650):
                continue  # before listing, or older than EDINET serves
            n += 1
            r = Report(c, year, f"SYN{n:05d}", "120", filed)
            write_report(r, stated, first_year)
            file(c, r, year not in c.no_csv)
            if year in c.amended:
                old = stated[(year, std)]
                stated[(year, std)] = {**old, "sales": old["sales"] * c.amended[year],
                                       "profit": old["profit"] - old["sales"] * (1 - c.amended[year]) * 0.5}
                n += 1
                a = Report(c, year, f"SYN{n:05d}", "130", working_day(filed + dt.timedelta(days=rng.randint(40, 150))))
                write_report(a, stated, first_year)
                file(c, a, True)
                after[year] = dict(stated)
        in_year_reports(c, true, after, seed, in_year)

    # share prices: a sector factor and the company's own noise, daily, as a feed serves them
    prices: list[dict[str, Any]] = []
    splits: list[dict[str, Any]] = []
    days = [d for d in (dt.date(2015, 12, 1) + dt.timedelta(days=i) for i in range((TODAY - dt.date(2015, 12, 1)).days))
            if d.weekday() < 5]
    factor = {s: [rng.gauss(0.0003, 0.008) for _ in days] for s in SECTORS}
    for c in companies:
        p = rng.uniform(600, 9000)
        daily = []
        listed = working_day(c.year_end(c.first_report - 1)) if c.first_report > 2011 else days[0]
        gone = c.year_end(c.last_report) + dt.timedelta(days=200) if c.last_report < 2026 else TODAY
        for i, d in enumerate(days):
            p *= math.exp(factor[c.sector][i] + rng.gauss(0, 0.012))
            if listed <= d < gone:
                daily.append((d, round(p, 1)))
        sp = [c.split] if c.split else []
        prices += mo.monthly_rows(c.code, daily, sp, "SYNTHETIC", TODAY)
        splits += mo.split_rows(c.code, sp)

    universe = {"note": "SYNTHETIC companies. Not data.", "sectors": {
        s: {"name_en": f"Synthetic {spec[0]}", "name_ja": f"シンセティック（{s}）",
            "companies": {c.code: {"name_en": c.name_en, "name_ja": c.name_ja} for c in companies if c.sector == s}}
        for s, spec in SECTORS.items()}}
    return {"companies": companies, "lists": lists, "zips": zips, "truth": truth, "prices": prices,
            "splits": splits, "universe": universe, "today": TODAY, "seed": seed, "in_year": in_year,
            "process": {"phi": PHI, "rho": RHO, "leverage": LEVERAGE,
                        "sectors": {s: {"growth": v[2], "tau": v[3], "margin": v[5], "tau_margin": v[6],
                                        "shock_2020_growth": v[8], "shock_2020_margin": v[9]}
                                    for s, v in SECTORS.items()},
                        "companies": params}}


class FakeEdinet:
    """EDINET for the synthetic world: the two calls the archive makes."""
    key = "SYNTHETIC"

    def __init__(self, world: dict[str, Any], cache: Path):
        self.world, self.cache, self.today = world, cache, world["today"]
        self.asked: list[str] = []

    def documents(self, day: dt.date) -> list[dict[str, Any]]:
        self.asked.append(day.isoformat())
        return list(self.world["lists"].get(day.isoformat(), []))

    def csv_zip(self, doc_id: str) -> bytes:
        self.asked.append(doc_id)
        return self.world["zips"][doc_id]


def run(world: dict[str, Any], out: Path, work: Path | None = None) -> dict[str, str]:
    """The synthetic world through the real archive and panel code. The panel
    is written to `out`; the archive's own files (index, kept facts of each
    report) go to `work`, a throwaway directory unless one is given."""
    if work is None:
        with tempfile.TemporaryDirectory(prefix="synthetic-archive-") as tmp:
            return run(world, out, Path(tmp))
    archive = ar.Archive(work)
    client = FakeEdinet(world, work / ".cache")
    codes = [c.code for c in world["companies"]]
    months: dict[int, int] = {}
    for c in world["companies"]:
        months[c.fye_month] = months.get(c.fye_month, 0) + 1
    quiet = lambda *a, **k: None  # noqa: E731
    ar.collect(client, archive, codes, 10.0, months, world["universe"], log=quiet)
    problems: list[dict[str, str]] = []
    rows = pn.build_facts(archive.filings(), problems=problems)
    fs.write_json(out / ar.REPORT, ar.run_report(archive, world["universe"], world["today"], 10.0, rows))
    extra = {"prices.csv": pn.to_csv(world["prices"], mo.PRICE_COLUMNS),
             "splits.csv": pn.to_csv(world["splits"], mo.SPLIT_COLUMNS),
             "truth.json": json.dumps({"note": "SYNTHETIC: the process the numbers were drawn from, and what "
                                               "was done to each company. For known-answer tests.",
                                       "seed": world["seed"], **world["process"]}, ensure_ascii=False, indent=1) + "\n",
             "universe.json": json.dumps(world["universe"], ensure_ascii=False, indent=1) + "\n"}
    files = pn.render(rows, world["universe"], archive.filers(), synthetic=True,
                      generated_at=f"{world['today'].isoformat()}T00:00:00Z", extra=extra,
                      notes={"unreadable": problems, "seed": world["seed"]})
    pn.write(files, out)
    return files


def run_in_year(world: dict[str, Any], out: Path, annual_files: dict[str, str], work: Path | None = None) -> dict[str, str]:
    """The synthetic in-year reports through the real archive and the in-year
    panel code; the full-year rows come from the synthetic annual panel
    (`annual_files`, as `run` returned them)."""
    from . import inyear as iy

    if work is None:
        with tempfile.TemporaryDirectory(prefix="synthetic-inyear-") as tmp:
            return run_in_year(world, out, annual_files, Path(tmp))
    both = {**world, "lists": {day: world["lists"].get(day, []) + world["in_year"]["lists"].get(day, [])
                               for day in {*world["lists"], *world["in_year"]["lists"]}},
            "zips": {**world["zips"], **world["in_year"]["zips"]}}
    archive = ar.Archive(work, keep=iy.keep)
    client = FakeEdinet(both, work / ".cache")
    months: dict[int, int] = {}
    for c in world["companies"]:
        months[c.fye_month] = months.get(c.fye_month, 0) + 1
    quiet = lambda *a, **k: None  # noqa: E731
    ar.collect(client, archive, [c.code for c in world["companies"]], 10.0, months, world["universe"], log=quiet,
               doc_types=ed.IN_YEAR_REPORTS, weight=ar.in_year_weight)
    (work / "annual").mkdir(exist_ok=True)
    (work / "annual" / "facts.csv").write_text(annual_files["facts.csv"], encoding="utf-8")
    problems: list[dict[str, str]] = []
    rows = iy.build_facts(archive.filings(), pn.read_csv(work / "annual" / "facts.csv"), problems=problems)
    report = iy.coverage(rows, archive.index, world["universe"], world["today"], 10.0)
    extra = {"truth.json": json.dumps({
        "note": "SYNTHETIC: each company's share of a year's sales per quarter, and the reports that were made to "
                "go wrong. For known-answer tests.",
        "seed": world["seed"], "seasons": SEASONS, "margin_seasons": MARGIN_SEASONS,
        "traps": [{"code": c, "fiscal_year_label": y, "quarter": q, "what": what}
                  for (c, y, q), what in sorted(IN_YEAR_TRAPS.items())],
        "shares": world["in_year"]["shares"]}, ensure_ascii=False, indent=1) + "\n",
        "universe.json": json.dumps(world["universe"], ensure_ascii=False, indent=1) + "\n"}
    files = iy.render(rows, world["universe"], report, synthetic=True,
                      generated_at=f"{world['today'].isoformat()}T00:00:00Z",
                      annual_manifest=json.loads(annual_files["manifest.json"]), extra=extra,
                      notes={"unreadable": problems, "seed": world["seed"]})
    pn.write(files, out)
    return files


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--in-year-out", default=str(IN_YEAR_OUT))
    ap.add_argument("--seed", type=int, default=SEED)
    args = ap.parse_args(argv)
    world = generate(args.seed)
    files = run(world, Path(args.out))
    counts = json.loads(files["manifest.json"])["counts"]
    print(f"SYNTHETIC panel in {args.out}: {counts}")
    counts = json.loads(run_in_year(world, Path(args.in_year_out), files)["manifest.json"])["counts"]
    print(f"SYNTHETIC in-year panel in {args.in_year_out}: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
