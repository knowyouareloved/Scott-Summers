"""The reconciliation checks, the peer facts and the universe file.

The filing below is SYNTHETIC: a made-up company with round numbers in which
every figure agrees with its second route. Each test breaks one thing.
"""
import copy
import json
from pathlib import Path

import pytest

from pipeline import checks, checks_experiment, peers
from pipeline.parse import Fact

ROOT = Path(__file__).resolve().parents[1]
D, I = "CurrentYearDuration", "CurrentYearInstant"
NOTE = "x" * 120 + "【借入金等明細表】合計1,900,0002,000,000 (注)"     # last year, then this year, in millions


def facts(**changed):
    """SYNTHETIC Japanese GAAP filing, in yen. changed: element=value overrides, None removes."""
    rows = {
        "jppfs_cor:NetSales": (D, 9e12),
        "jpcrp_cor:NetSalesSummaryOfBusinessResults": (D, 9e12),
        "jpcrp_cor:RevenuesFromExternalCustomers": (D, 9e12),
        "jppfs_cor:LiabilitiesAndNetAssets": (I, 10e12),
        "jppfs_cor:Liabilities": (I, 5.8e12),
        "jpcrp_cor:EquityToAssetRatioSummaryOfBusinessResults": (I, 0.4),
        "jpcrp_cor:NetAssetsPerShareSummaryOfBusinessResults": (I, 4000),
        "jpcrp_cor:BasicEarningsLossPerShareSummaryOfBusinessResults": (D, 400),
        "jpcrp_cor:RateOfReturnOnEquitySummaryOfBusinessResults": (D, 0.103),
        "jpcrp_cor:CashAndCashEquivalentsSummaryOfBusinessResults": (I, 1e12),
        "jpcrp_cor:DepreciationSegmentInformation": (D, 3e11),
        "jppfs_cor:DepreciationAndAmortizationOpeCF": (D, 3e11),
        "jppfs_cor:ShortTermLoansPayable": (I, 5e11),
        "jppfs_cor:LongTermLoansPayable": (I, 1.4e12),
        "jppfs_cor:LeaseObligationsNCL": (I, 1e11),
        "jppfs_cor:BondsPayable": (I, 1e12),
        "jppfs_cor:RepaymentOfLongTermLoansPayableFinCF": (D, -1e11),
    }
    for k, v in changed.items():
        name = next((r for r in rows if r.endswith(":" + k)), "jppfs_cor:" + k)
        if v is None:
            rows.pop(name)
        else:
            rows[name] = v if isinstance(v, tuple) else (rows.get(name, (I,))[0], v)
    out = [Fact(e, c, "円", repr(v)) for e, (c, v) in rows.items()]
    return out + [Fact("jpcrp_cor:AnnexedConsolidatedDetailedScheduleOfBorrowingsTextBlock", D, "", NOTE)]


def record():
    """The comps.json entry that a correct parser would write for facts()."""
    r = {
        "code": "0000", "name_en": "SYNTHETIC Co", "name_ja": "合成工業", "fiscal_year_end": "2026-03-31",
        "financials": {"revenue": 9e12, "operating_income": 5e11, "d_and_a": 3e11, "ebitda": 8e11,
                       "net_income": 4e11, "total_equity": 4e12, "cash": 1e12, "total_debt": 3e12,
                       "non_controlling_interests": 2e11, "shares_outstanding": 1e9},
        "market": {"price": 5000.0, "price_date": "2026-12-01", "low_52w": 4000.0, "high_52w": 6000.0},
        "multiples": {}, "flags": [],
        "provenance": {"revenue": "jppfs_cor:NetSales", "d_and_a": "jppfs_cor:DepreciationAndAmortizationOpeCF",
                       "total_debt": "jppfs_cor:ShortTermLoansPayable + jppfs_cor:LongTermLoansPayable + "
                                     "jppfs_cor:LeaseObligationsNCL + jppfs_cor:BondsPayable"},
    }
    return checks_experiment.recompute(r)


def status(rec, fs):
    return {c.id: c.status for c in checks.check_company(rec, fs)}


def test_a_consistent_filing_raises_no_alarm():
    st = status(record(), facts())
    assert set(st.values()) <= {"pass", "skip"}, st
    assert {"revenue_summary", "equity_ratio", "nci_balance", "shares_bps", "net_income_eps", "da_note",
            "debt_unmapped", "debt_schedule", "arithmetic"} <= {k for k, v in st.items() if v == "pass"}


@pytest.mark.parametrize("metric,value,check", [
    ("revenue", 7e12, "revenue_summary"),
    ("cash", 5e11, "cash_summary"),
    ("total_equity", 4.2e12, "equity_ratio"),          # equity including minorities
    ("non_controlling_interests", 0.0, "nci_balance"),
    ("shares_outstanding", 2e9, "shares_bps"),
    ("net_income", -4e11, "net_income_eps"),
    ("d_and_a", 1e11, "da_note"),
    ("total_debt", 1.5e12, "debt_schedule"),
])
def test_a_wrong_number_is_an_error(metric, value, check):
    r = record()
    r["financials"][metric] = value
    assert status(checks_experiment.recompute(r), facts())[check] == "error"


def test_a_borrowing_line_nobody_mapped_is_an_error():
    """The NTT case: a company-specific element name the parser does not know."""
    fs = facts() + [Fact("jpcrp030000-asr_E00000-000:LongTermDebt9NCLIFRS", I, "円", "2000000000000")]
    c = next(c for c in checks.check_company(record(), fs) if c.id == "debt_unmapped")
    assert c.status == "error" and c.evidence == ["jpcrp030000-asr_E00000-000:LongTermDebt9NCLIFRS"]
    assert "2.00tn" in c.en and "2.00兆円" in c.ja


def test_goodwill_amortisation_must_be_added_back():
    fs = facts(AmortizationOfGoodwillOpeCF=(D, 1e11))
    assert status(record(), fs)["goodwill_amortisation"] == "error"
    r = record()
    r["financials"]["d_and_a"] = 4e11
    r["provenance"]["d_and_a"] += " + jppfs_cor:AmortizationOfGoodwillOpeCF"
    st = status(checks_experiment.recompute(r), fs)
    assert st["goodwill_amortisation"] == "pass" and st["da_note"] == "pass"


def test_leases_that_only_a_note_mentions():
    note = "その他の金融負債 リース負債400,000 500,000合計" + "x" * 100
    fs = [f for f in facts(LeaseObligationsNCL=None) if "TextBlock" not in f.element]
    fs.append(Fact("jpigp_cor:NotesOtherFinancialLiabilitiesConsolidatedFinancialStatementsIFRSTextBlock", D, "", note))
    r = record()
    r["provenance"]["total_debt"] = "jppfs_cor:LongTermLoansPayable + jppfs_cor:BondsPayable"
    c = next(c for c in checks.check_company(r, fs) if c.id == "debt_leases")
    assert c.status == "error" and c.expected == 3e12 + 5e11


def test_numbers_printed_without_a_space_are_split():
    assert checks.amounts("合計1,316,3081,088,980－", "合計") == [1_088_980e6]
    assert checks.amounts("リース負債（流動）32,72754,509リース負債（非流動）98,117111,473",
                          r"リース負債\s*[（(]非流動[)）]") == [111_473e6]


def test_arithmetic_check_sees_a_hand_edited_multiple():
    r = record()
    r["multiples"]["pb"] *= 1.1
    assert status(r, facts())["arithmetic"] == "error"


def test_wrong_company_behind_a_code():
    r = record()
    assert checks.identity(r, "株式会社合成工業").status == "pass"
    assert checks.identity(r, "別会社株式会社").status == "error"
    assert checks.plain("株式会社ＳＵＢＡＲＵ") == checks.plain("SUBARU")


def test_not_fetched_is_not_a_problem(tmp_path):
    u = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {"0000": {"name_en": "A", "name_ja": "A"}}}}}
    q = checks.run({"generated_at": "2026-12-05T00:00:00Z", "companies": {}}, u, tmp_path)
    assert q["companies"]["0000"] == {"verdict": "not_fetched", "checks": []}
    assert q["summary"]["checked"] == 0 and q["summary"]["problem"] == 0


def test_planted_mistakes_change_only_a_copy():
    r, before = record(), None
    before = copy.deepcopy(r)
    kinds = {k for k, _, _ in checks_experiment.mistakes(r, facts())}
    assert r == before
    assert {"debt_line", "lease_twice", "last_year", "unit", "sign", "nci_zero"} <= kinds


# -- peers ----------------------------------------------------------------------
def test_peer_distance_and_notes():
    u = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {
        c: {"name_en": c, "name_ja": c} for c in ("A", "B", "C", "D")}}}}
    comps = {"generated_at": "x", "companies": {}}
    for c, scale, end in (("A", 1.0, "2026-03-31"), ("B", 1.1, "2026-03-31"), ("C", 0.05, "2026-02-28")):
        r = record()
        r["financials"]["revenue"] *= scale
        r["fiscal_year_end"], r["accounting"] = end, "JGAAP"
        comps["companies"][c] = r
    p = peers.build(comps, u)
    assert p["sectors"]["s"]["not_fetched"] == ["D"]
    assert p["companies"]["A"]["closest"][0]["code"] == "B"
    assert p["companies"]["A"]["months_from"] == {"B": 0, "C": 1}
    assert {n["id"] for n in p["sectors"]["s"]["notes"]} >= {"size", "year_end"}
    assert peers.month_gap("2026-12-31", "2026-02-28") == 2


# -- the committed files -----------------------------------------------------------
def test_universe_is_consistent():
    u = json.loads((ROOT / "data" / "universe.json").read_text(encoding="utf-8"))
    codes = [c for s in u["sectors"].values() for c in s["companies"]]
    assert len(codes) == len(set(codes)), "a company sits in two sectors"
    for s in u["sectors"].values():
        assert s["name_en"] and s["name_ja"] and len(s["companies"]) >= 5
        for m in s["companies"].values():
            assert m["name_en"].strip() and m["name_ja"].strip()
            if "added" in m:
                assert m["added"] in u["sources"]


def test_committed_quality_file_covers_the_universe():
    load = lambda n: json.loads((ROOT / "data" / n).read_text(encoding="utf-8"))
    u, q, notes = load("universe.json"), load("quality.json"), load("quality_notes.json")
    codes = {c for s in u["sectors"].values() for c in s["companies"]}
    assert set(q["companies"]) == codes and set(notes["companies"]) <= codes
    for c in q["companies"].values():
        assert c["verdict"] in ("ok", "review", "problem", "not_fetched")
        for x in c["checks"]:
            assert x["id"] in q["definitions"] and x["en"] and x["ja"]


@pytest.mark.parametrize("value,text,expected", [
    (1_706_221e6, "営業利益は、前期比3.4％増加し、1兆7,062億円となり", True),
    (3_848_098e6, "営業利益３兆8,480億円", True),                  # full-width digits
    (701_900e6, "営業利益6,8397,019＋180", True),                 # last year and this year run together
    (3_800e6, "営業利益8,538億円", False),                         # 38 is only the tail of 8,538
    (3_766e6, "営業利益3,766,216", False),                         # thousands read as yen
    (-414_346e6, "営業利益△414,346", True),
    (414_346e6, "営業利益△414,346", False),                       # the sign is lost
    (1e12, "売上高1兆0億円", None),
])
def test_finding_a_number_in_the_text(value, text, expected):
    assert checks.printed(value, "営業利益", {"ManagementAnalysis": text}) is expected
