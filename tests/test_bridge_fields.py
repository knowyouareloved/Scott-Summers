"""The fields around the core numbers. All filings here are SYNTHETIC."""
import pytest

from pipeline import build
from pipeline import parse as ps

F = ps.Fact
NOW, FLOW = "CurrentYearInstant", "CurrentYearDuration"
EXT = "jpcrp030000-asr_E99999-000:"
ISSUED = "jpcrp_cor:NumberOfIssuedSharesAsOfFiscalYearEndIssuedSharesTotalNumberOfSharesEtc"


def parse(rows, **kw):
    return ps.parse_facts([F(e, c, "円", str(v)) for e, c, v in rows], **kw)


@pytest.mark.parametrize("text,value", [("1,234", 1234), ("△5", -5), ("-7", -7), ("0.25", 0.25), (" 12 ", 12)])
def test_numbers_as_filings_write_them(text, value):
    assert F("x:A", NOW, "円", text).number() == value


@pytest.mark.parametrize("text", ["", "－", "―", "NAN", "nan", "INF", "Infinity", "1_000", "1e5", "0x10", "１２", "IFRS"])
def test_text_that_python_would_take_for_a_number(text):
    assert F("x:A", NOW, "円", text).number() is None


def test_losses_are_negative_whatever_statement_they_come_from():
    jgaap = parse([("jppfs_cor:ImpairmentLossEL", FLOW, 30), ("jppfs_cor:GainOnSalesOfNoncurrentAssetsEI", FLOW, 5),
                   ("jppfs_cor:EquityInEarningsLossesOfAffiliatesOpeCF", FLOW, -8)])
    assert jgaap.one_offs["impairment"] == -30 and jgaap.one_offs["gain_on_sale_of_fixed_assets"] == 5
    assert jgaap.bridge["equity_method_income"] == 8       # the cash-flow statement shows profit as a minus
    ifrs = parse([("jpigp_cor:ImpairmentLossOpeCFIFRS", FLOW, 30),
                  (EXT + "ImpairmentLossOnEquityMethodInvestmentsOpeCFIFRS", FLOW, 99),   # below operating profit
                  (EXT + "GainOnSalesOfSubsidiariesStocksOpeCFIFRS", FLOW, -40)])
    assert ifrs.one_offs["impairment"] == -30 and ifrs.one_offs["gain_on_sale_of_businesses"] == 40


def test_a_null_says_whether_the_filing_or_our_copy_lacks_it():
    rows = [("jppfs_cor:NetSales", FLOW, 1)]
    assert "goodwill_not_tagged" in parse(rows).flags
    assert "goodwill_not_in_committed_facts" in parse(rows, complete=False).flags


def test_short_term_investments_do_not_count_cash_equivalents_twice():
    # 100 in the bank, 50 of securities, and 120 of all that counts as cash
    p = parse([("jppfs_cor:CashAndDeposits", NOW, 100), ("jppfs_cor:ShortTermInvestmentSecurities", NOW, 50),
               ("jppfs_cor:CashAndCashEquivalents", NOW, 120)])
    assert p.bridge["short_term_investments"] == 30


def test_prior_year_never_borrows_a_number_from_this_year():
    p = parse([("jppfs_cor:NetSales", FLOW, 100), ("jppfs_cor:NetSales", "Prior1YearDuration", 90),
               ("jppfs_cor:CashAndCashEquivalents", NOW, 7), (ISSUED, "FilingDateInstant", 10)])
    assert p.prior_year["revenue"] == 90
    assert p.prior_year["cash"] is None and p.prior_year["shares_outstanding"] is None
    assert parse([("jppfs_cor:NetSales", FLOW, 100)]).prior_year is None


def test_a_company_without_subsidiaries_is_read_from_its_own_accounts():
    rows = [("jppfs_cor:NetSales", FLOW + "_NonConsolidatedMember", 5)]
    dei = ("jpdei_cor:WhetherConsolidatedFinancialStatementsArePreparedDEI", "FilingDateInstant")
    alone, group = parse([*rows, (*dei, "false")]), parse([*rows, (*dei, "true")])
    assert alone.financials["revenue"] == 5 and "parent_only_accounts" in alone.flags
    assert group.financials["revenue"] is None          # a group's parent is not the group


def test_us_operating_leases_stay_out_of_debt():
    schedule = ("【借入金等明細表】区分当期首残高（百万円）当期末残高（百万円）平均利率（％）"
                "1年以内に返済予定のリース債務2,0001,0003.1－リース債務（1年以内に返済予定のものを除く。）5,0004,000－")
    p = parse([("jppfs_cor:LongTermLoansPayable", NOW, 9 * 10**9),
               ("jppfs_cor:LeaseObligationsCL", NOW, 3 * 10**9), ("jppfs_cor:LeaseObligationsNCL", NOW, 17 * 10**9),
               ("jpcrp_cor:AnnexedConsolidatedDetailedScheduleOfBorrowingsTextBlock", FLOW, schedule)])
    assert p.financials["total_debt"] == (9 + 5) * 10**9
    assert p.bridge["lease_liabilities"] == 5 * 10**9 and p.bridge["operating_lease_liabilities"] == 15 * 10**9
    assert "operating_leases_excluded" in p.flags


def test_a_note_that_does_not_tie_to_the_balance_sheet_is_refused():
    note = "(単位：百万円) 前連結会計年度 当連結会計年度 デリバティブ1,0001,000リース負債2,0003,000合計3,0004,000"
    rows = [("jpigp_cor:BorrowingsNCLIFRS", NOW, 10 * 10**9),
            ("jpigp_cor:NotesOtherFinancialLiabilitiesConsolidatedFinancialStatementsIFRSTextBlock", FLOW, note),
            ("jpigp_cor:OtherFinancialLiabilitiesNCLIFRS", NOW, 4 * 10**9)]
    assert parse(rows).financials["total_debt"] == 13 * 10**9
    rows[-1] = ("jpigp_cor:OtherFinancialLiabilitiesNCLIFRS", NOW, 6 * 10**9)
    p = parse(rows)
    assert p.financials["total_debt"] == 10 * 10**9
    assert {"leases_from_note_rejected", "leases_not_found"} <= set(p.flags)


def test_a_subtotal_next_to_its_parts_is_reported():
    p = parse([("jpigp_cor:BondsAndBorrowingsCLIFRS", NOW, 30), ("jpigp_cor:BondsPayableCLIFRS", NOW, 10),
               (EXT + "CommercialPapersCLIFRS", NOW, 20)])
    assert "debt_possible_double_count" in p.flags


def test_two_values_for_one_line_are_reported():
    assert "facts_conflict" in parse([("jppfs_cor:NetSales", FLOW, 5), ("jppfs_cor:NetSales", FLOW, 6)]).flags


def test_class_shares_are_in_ev_and_not_in_ordinary_equity():
    text = ("(注１)2023年11月１日を払込期日とする第１回社債型種類株式の発行による増加です。"
            "発行形態　有償一般募集発行価格　　１株当たり4,000円")
    p = parse([("jpigp_cor:EquityAttributableToOwnersOfParentIFRS", NOW, 500_000),
               ("jpigp_cor:BorrowingsNCLIFRS", NOW, 70), ("jpigp_cor:CashAndCashEquivalentsIFRS", NOW, 20),
               (EXT + "TotalNumberOfIssuedSharesSeries1NonConvertiblePreferredStockSummaryOfBusinessResults",
                FLOW + "_NonConsolidatedMember", 50),
               ("jpcrp_cor:ChangesInNumberOfIssuedSharesStatedCapitalEtcTextBlock", "FilingDateInstant", text),
               (ISSUED, "FilingDateInstant_OrdinaryShareMember", 1000), (ISSUED, "FilingDateInstant", 1050)])
    assert p.bridge["preferred_equity"] == 200_000 and p.financials["total_equity"] == 300_000
    assert p.financials["shares_outstanding"] == 1000
    m, mult, _ = build.compute_market(p.financials, {"price": 600.0}, None, p.bridge["preferred_equity"])
    assert m["enterprise_value"] == 600_000 + 70 + 200_000 - 20 and mult["pb"] == 2.0
