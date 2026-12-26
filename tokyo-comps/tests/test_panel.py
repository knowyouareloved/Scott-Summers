"""pipeline/panel.py, archive.py, monthly.py and synthetic.py.

Every filing here is SYNTHETIC: rows in the layout of EDINET's "XBRL to CSV"
files (UTF-16, tab-separated, nine columns) with real element and context
names and invented numbers. The small ones are written by hand so the right
answer is obvious; the large world comes from pipeline/synthetic.py, which
also says what it wrote, so the panel can be checked cell by cell.
"""
import datetime as dt
import gzip
import io
import json
from pathlib import Path

import pytest

from pipeline import archive as ar, facts as fs, monthly as mo, panel as pn, parse as ps, synthetic as sy

ROOT = Path(__file__).resolve().parents[1]
HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"]
M = 1e6


def filing(rows, end="2026-03-31", standard="Japan GAAP", dei=()):
    """SYNTHETIC facts from (element, context, value[, unit]) through the real CSV reader."""
    head = [("jpdei_cor:CurrentFiscalYearEndDateDEI", "FilingDateInstant", end, ""),
            ("jpdei_cor:AccountingStandardsDEI", "FilingDateInstant", standard, "")]
    head += [(f"jpdei_cor:{k}", "FilingDateInstant", v, "") for k, v in dei]
    buf = io.StringIO()
    buf.write("\t".join(f'"{h}"' for h in HEADER) + "\n")
    for el, ctx, v, *unit in [*head, *rows]:
        u = unit[0] if unit else "百万円"
        buf.write("\t".join(f'"{x}"' for x in (el, "SYNTHETIC", ctx, "", "", "", "JPY", u, v)) + "\n")
    return ps.read_csv_bytes(buf.getvalue().encode("utf-16"))


def table(element, values, kind="Duration", member=""):
    """[oldest, ..., this year] as rows of the five-year table."""
    name = element if ":" in element else f"jpcrp_cor:{element}SummaryOfBusinessResults"
    return [(name, ("CurrentYear" if k == 0 else f"Prior{k}Year") + kind + member, str(v))
            for k, v in enumerate(reversed(values)) if v is not None]


def meta(doc="S1", filed="2026-06-20", end="2026-03-31", kind="120"):
    return {"doc_id": doc, "doc_type": kind, "filing_date": filed, "period_end": end}


def rows_of(*filings):
    return pn.build_facts(("9999", f, m) for f, m in filings)


def pick(rows, **want):
    return [r for r in rows if all(r[k] == v for k, v in want.items())]


JGAAP = (table("NetSales", [100, 110, 121, 133, 146])
         + [("jppfs_cor:NetSales", "CurrentYearDuration", "146"), ("jppfs_cor:NetSales", "Prior1YearDuration", "133"),
            ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "14.6"),
            ("jppfs_cor:OperatingIncome", "Prior1YearDuration", "△6.65"),
            ("jppfs_cor:NetSales", "CurrentYearDuration_NonConsolidatedMember", "60"),
            ("jppfs_cor:NetSales", "CurrentYearDuration_SomeSegmentMember", "70")])


# -- one filing ---------------------------------------------------------------
def test_one_filing_gives_five_years_of_sales_and_two_of_margin():
    rows = rows_of((filing(JGAAP), meta()))
    sales = pick(rows, metric="revenue", source="summary")
    assert [(r["fiscal_year_end"], r["value"], r["rel_year"]) for r in sales] == [
        ("2022-03-31", 100 * M, 4), ("2023-03-31", 110 * M, 3), ("2024-03-31", 121 * M, 2),
        ("2025-03-31", 133 * M, 1), ("2026-03-31", 146 * M, 0)]
    margin = pick(rows, metric="operating_margin")
    assert [(r["fiscal_year_end"], round(r["value"], 4), r["unit"]) for r in margin] == [
        ("2025-03-31", -0.05, "ratio"), ("2026-03-31", 0.1, "ratio")]
    assert all(r["scope"] == "consolidated" for r in rows), "parent-only and segment figures stay out"


def test_every_row_says_where_it_came_from():
    rows = rows_of((filing(JGAAP), meta(doc="S100ABCD", filed="2026-06-19")))
    r, = pick(rows, metric="revenue", source="summary", rel_year=2)
    assert (r["doc_id"], r["doc_type"], r["filed_on"], r["doc_fiscal_year_end"]) == \
        ("S100ABCD", "120", "2026-06-19", "2026-03-31")
    assert (r["element"], r["context"]) == ("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior2YearDuration")
    r, = pick(rows, metric="operating_income", rel_year=1)
    assert (r["element"], r["context"], r["source"]) == ("jppfs_cor:OperatingIncome", "Prior1YearDuration", "statement")


def test_one_row_per_year_and_metric_speaks_for_the_filing():
    rows = rows_of((filing(JGAAP), meta()))
    keys = [(r["fiscal_year_end"], r["metric"], r["scope"]) for r in rows if r["primary"]]
    assert len(keys) == len(set(keys))
    assert {(r["fiscal_year_end"], r["metric"], r["scope"]) for r in rows} == set(keys)
    # sales: the five-year table speaks (one definition for five years); operating income: the statement
    assert pick(rows, metric="revenue", rel_year=0, primary=1)[0]["source"] == "summary"
    assert pick(rows, metric="operating_income", rel_year=0, primary=1)[0]["source"] == "statement"


def test_statement_sales_that_are_only_a_part_give_way_to_the_line_with_the_tables_total():
    # the mapping prefers OperatingRevenue1 (200); the company's own five-year table says 146, and NetSales has it
    facts = filing(JGAAP + [("jppfs_cor:OperatingRevenue1", "CurrentYearDuration", "200")])
    rows = rows_of((facts, meta()))
    sales, = pick(rows, metric="revenue", fiscal_year_end="2026-03-31", source="statement")
    assert (sales["value"], sales["element"], sales["flags"]) == (146 * M, "jppfs_cor:NetSales", ["revenue_matched_to_table"])
    margin, = pick(rows, metric="operating_margin", rel_year=0)
    assert margin["value"] == pytest.approx(0.1) and margin["element"] == "operating_income / revenue"
    assert not any("statement_summary_differ" in r["flags"] for r in rows)


def test_a_franchise_chain_states_its_sales_as_gross_operating_revenue_not_as_goods_sold_or_chain_sales():
    # the shape of a convenience-store chain's report: goods sold by its own shops are a part, the
    # sales of every shop of the chain are not its revenue at all, 営業総収入 is
    facts = filing(table("GrossOperatingRevenue", [500, 520, 560, 583, 631])
                   + table("jpcrp030000-asr_E00000-000:WholeChainStoreSalesSummaryOfBusinessResults", [1900, 1950, 2000, 2050, 2158])
                   + [("jppfs_cor:NetSales", "CurrentYearDuration", "254"), ("jppfs_cor:GrossOperatingRevenue", "CurrentYearDuration", "631"),
                      ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "73.8")])
    rows = rows_of((facts, meta()))
    assert [r["value"] for r in pick(rows, metric="revenue", source="summary")] == [x * M for x in (500, 520, 560, 583, 631)]
    assert {r["scope"] for r in rows} == {"consolidated"}
    sales, = pick(rows, metric="revenue", source="statement")
    assert (sales["value"], sales["element"]) == (631 * M, "jppfs_cor:GrossOperatingRevenue")
    assert pick(rows, metric="operating_margin")[0]["value"] == pytest.approx(73.8 / 631)


def test_statement_and_table_that_cannot_be_reconciled_are_flagged_and_the_margin_says_what_it_is_over():
    facts = filing(table("NetSales", [100, 110, 121, 133, 146]) + [
        ("jppfs_cor:OperatingRevenue1", "CurrentYearDuration", "200"),        # no line has the table's 146
        ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "14.6"),
        ("jppfs_cor:OperatingIncome", "Prior1YearDuration", "13.3")])          # and last year has no sales line at all
    rows = rows_of((facts, meta()))
    both = pick(rows, metric="revenue", fiscal_year_end="2026-03-31")
    assert sorted(r["value"] for r in both) == [146 * M, 200 * M]
    assert all("statement_summary_differ" in r["flags"] for r in both)
    for year in (0, 1):
        margin, = pick(rows, metric="operating_margin", rel_year=year)
        assert margin["value"] == pytest.approx(0.1)
        assert margin["element"] == "operating_income / revenue (five-year table)"
        assert "margin_on_table_revenue" in margin["flags"] and margin["source"] == "statement"


def test_first_year_under_ifrs_15_is_marked_for_information():
    rows = rows_of((filing(table("RevenueIFRS", [100, 100, 210, 220, 230]), end="2021-03-31", standard="IFRS"),
                    meta(end="2021-03-31", filed="2021-06-20")))
    assert [r["fiscal_year_end"] for r in pick(rows, metric="revenue") if "ifrs15_first_year" in r["flags"]] == ["2019-03-31"]
    assert pick(pn.build_panel(rows), metric="revenue", fiscal_year_end="2019-03-31")[0]["break_before"] == []


def test_units_are_scaled_and_said_so():
    rows = rows_of((filing(table("NetSales", [1, 2, 3, 4, 5])), meta()))
    assert pick(rows, metric="revenue", rel_year=0)[0]["value"] == 5 * M
    assert "unit_scaled" in pick(rows, metric="revenue", rel_year=0)[0]["flags"]
    yen = [(e, c, str(int(float(v) * M)), "円") for e, c, v in table("NetSales", [1, 2, 3, 4, 5])]
    rows = rows_of((filing(yen), meta()))
    assert pick(rows, metric="revenue", rel_year=0)[0]["value"] == 5 * M
    assert pick(rows, metric="revenue", rel_year=0)[0]["flags"] == []


def test_move_to_ifrs_keeps_both_statements_of_the_transition_year():
    facts = filing(table("NetSales", [100, 110, 120, None, None]) + table("RevenueIFRS", [None, None, 90, 95, 99])
                   + [("jpigp_cor:RevenueIFRS", "CurrentYearDuration", "99"),
                      ("jpigp_cor:OperatingProfitLossIFRS", "CurrentYearDuration", "9.9")], standard="IFRS")
    rows = rows_of((facts, meta()))
    year = pick(rows, metric="revenue", fiscal_year_end="2024-03-31")
    assert {(r["standard"], r["value"], r["primary"]) for r in year} == {("JGAAP", 120 * M, 0), ("IFRS", 90 * M, 1)}
    assert pick(rows, metric="revenue", fiscal_year_end="2023-03-31")[0]["standard"] == "JGAAP"
    panel = pick(pn.build_panel(rows), metric="revenue")
    assert [(r["fiscal_year_end"], r["standard"], r["break_before"]) for r in panel][1:3] == [
        ("2023-03-31", "JGAAP", []), ("2024-03-31", "IFRS", ["standard_change"])]
    assert pick(rows, metric="operating_margin")[0]["standard"] == "IFRS"


def test_parent_only_company_gets_its_own_scope():
    facts = filing(table("NetSales", [10, 11, 12, 13, 14], member="_NonConsolidatedMember")
                   + table("NetIncomeLoss", [1, 1, 1, 1, 2], member="_NonConsolidatedMember")
                   + [("jppfs_cor:NetSales", "CurrentYearDuration_NonConsolidatedMember", "14"),
                      ("jppfs_cor:OperatingIncome", "CurrentYearDuration_NonConsolidatedMember", "1.4")],
                   dei=[("WhetherConsolidatedFinancialStatementsArePreparedDEI", "false")])
    rows = rows_of((facts, meta()))
    assert {r["scope"] for r in rows} == {"nonconsolidated"}
    assert pick(rows, metric="revenue", rel_year=4)[0]["context"] == "Prior4YearDuration_NonConsolidatedMember"
    assert pick(rows, metric="net_income", rel_year=0)[0]["value"] == 2 * M
    assert pick(rows, metric="operating_margin")[0]["value"] == pytest.approx(0.1)
    assert pick(pn.build_panel(rows), metric="revenue")[0]["scope"] == "nonconsolidated"


def test_no_operating_income_means_no_row_never_a_guess():
    facts = filing(table("RevenueIFRS", [1, 2, 3, 4, 5]) + [("jpigp_cor:RevenueIFRS", "CurrentYearDuration", "5")],
                   standard="IFRS")
    rows = rows_of((facts, meta()))
    assert not pick(rows, metric="operating_income") and not pick(rows, metric="operating_margin")


def test_a_filing_without_a_year_end_is_named_not_guessed():
    facts = [f for f in filing(JGAAP) if "FiscalYearEnd" not in f.element]
    problems = []
    assert pn.build_facts([("9999", facts, meta(end=None))], problems=problems) == []
    assert problems[0]["doc_id"] == "S1" and "fiscal year end" in problems[0]["problem"]


def test_2021_revenue_standard_is_marked_on_the_first_year_under_it():
    rows = rows_of((filing(table("NetSales", [200, 100, 101, 102, 103]), end="2026-02-28"),
                    meta(end="2026-02-28")))
    flagged = [r["fiscal_year_end"] for r in pick(rows, metric="revenue") if "asbj29_first_year" in r["flags"]]
    assert flagged == ["2023-02-28"]
    panel = pick(pn.build_panel(rows), metric="revenue", fiscal_year_end="2023-02-28")
    assert panel[0]["break_before"] == ["revenue_standard_2021"]
    ifrs = rows_of((filing(table("RevenueIFRS", [200, 100, 101, 102, 103]), end="2026-02-28", standard="IFRS"),
                    meta(end="2026-02-28")))
    assert not any("asbj29_first_year" in r["flags"] for r in ifrs)


# -- several filings: what was known when -------------------------------------
OLD = (filing(table("NetSales", [100, 110, 121, 133, 146]) + [
    ("jppfs_cor:NetSales", "CurrentYearDuration", "146"), ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "14.6")]),
    meta("S1", "2026-06-20"))
NEW = (filing(table("NetSales", [110, 121, 133, 140, 150]) + [   # 146 became 140
    ("jppfs_cor:NetSales", "CurrentYearDuration", "150"), ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "15"),
    ("jppfs_cor:NetSales", "Prior1YearDuration", "140"), ("jppfs_cor:OperatingIncome", "Prior1YearDuration", "7")],
    end="2027-03-31"), meta("S2", "2027-06-18", "2027-03-31"))


def test_a_restatement_is_invisible_until_the_day_it_is_filed():
    rows = rows_of(OLD, NEW)
    key = ("9999", "2026-03-31", "revenue", "consolidated")
    assert pn.as_of(rows, "2026-06-19") == {}
    assert pn.as_of(rows, "2026-06-20")[key]["value"] == 146 * M
    assert pn.as_of(rows, "2027-06-17")[key]["value"] == 146 * M
    assert pn.as_of(rows, "2027-06-18")[key]["value"] == 140 * M
    assert pn.as_of(rows)[key]["doc_id"] == "S2"
    margin = ("9999", "2026-03-31", "operating_margin", "consolidated")
    assert pn.as_of(rows, "2027-01-01")[margin]["value"] == pytest.approx(0.1)
    assert pn.as_of(rows)[margin]["value"] == pytest.approx(0.05), "new profit over new sales, never over old"
    # the oldest year dropped off the new table and is still known
    assert pn.as_of(rows)[("9999", "2022-03-31", "revenue", "consolidated")]["doc_id"] == "S1"


def test_as_of_can_be_asked_for_one_source_which_the_default_view_hides():
    # a retailer: the table says 146 (goods), the statement's total is 200 and no line reconciles them
    old = (filing(table("NetSales", [100, 110, 121, 133, 146]) + [
        ("jppfs_cor:OperatingRevenue1", "CurrentYearDuration", "200"),
        ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "14.6")]), meta("S1", "2026-06-20"))
    new = (filing(table("NetSales", [110, 121, 133, 140, 150]) + [
        ("jppfs_cor:OperatingRevenue1", "CurrentYearDuration", "210"), ("jppfs_cor:OperatingRevenue1", "Prior1YearDuration", "190"),
        ("jppfs_cor:OperatingIncome", "CurrentYearDuration", "15")], end="2027-03-31"), meta("S2", "2027-06-18", "2027-03-31"))
    rows = rows_of(old, new)
    key = ("9999", "2026-03-31", "revenue", "consolidated")
    assert pn.as_of(rows, "2026-12-31")[key]["value"] == 146 * M                       # what the panel shows
    assert pn.as_of(rows, "2026-12-31", source="statement")[key]["value"] == 200 * M
    assert pn.as_of(rows, source="statement")[key]["value"] == 190 * M                 # restated in the next report
    assert pn.as_of(rows, source="summary")[key]["value"] == 140 * M
    assert ("9999", "2025-03-31", "revenue", "consolidated") not in pn.as_of(rows, "2026-12-31", source="statement")


def test_one_source_never_returns_the_old_standard_of_a_year_stated_twice():
    facts = filing(table("NetSales", [100, 110, 120, None, None]) + table("RevenueIFRS", [None, None, 90, 95, 99]),
                   standard="IFRS")
    rows = rows_of((facts, meta()))
    year = ("9999", "2024-03-31", "revenue", "consolidated")
    assert pn.as_of(rows, source="summary")[year]["standard"] == "IFRS"
    assert ["other_standard"] == [f for r in pick(rows, fiscal_year_end="2024-03-31", standard="JGAAP") for f in r["flags"]
                                  if f == "other_standard"]
    assert pn.as_of(rows, source="summary")[("9999", "2023-03-31", "revenue", "consolidated")]["standard"] == "JGAAP"


def test_an_undated_column_far_from_both_neighbours_is_marked_suspect_and_kept():
    rows = rows_of((filing(table("RevenueIFRS", [126, 68, 178, 245, 246]), standard="IFRS",
                           dei=[("CurrentFiscalYearStartDateDEI", "2025-04-01"), ("PreviousFiscalYearStartDateDEI", "2024-04-01"),
                                ("PreviousFiscalYearEndDateDEI", "2025-03-31")]), meta()))
    marked = {r["fiscal_year_end"] for r in rows if "suspect_period" in r["flags"]}
    assert marked == {"2023-03-31"} and len(pick(rows, metric="revenue")) == 5
    # a fall like a pandemic year, followed by a normal year, is not marked: only one neighbour is far
    calm = rows_of((filing(table("RevenueIFRS", [100, 45, 51, 90, 100]), standard="IFRS"), meta()))
    assert not any("suspect_period" in r["flags"] for r in calm)
    # and a year whose length the filing states is never marked, whatever its size
    dated = rows_of((filing(table("RevenueIFRS", [100, 100, 100, 30, 100]), standard="IFRS",
                            dei=[("PreviousFiscalYearStartDateDEI", "2024-04-01"), ("PreviousFiscalYearEndDateDEI", "2025-03-31")]),
                     meta()))
    assert not any("suspect_period" in r["flags"] for r in dated)


def test_panel_view_keeps_what_was_first_said():
    r, = pick(pn.build_panel(rows_of(OLD, NEW)), metric="revenue", fiscal_year_end="2026-03-31")
    assert (r["value"], r["first_value"], r["first_filed_on"], r["n_reports"], r["restated"]) == \
        (140 * M, 146 * M, "2026-06-20", 2, 1)
    untouched, = pick(pn.build_panel(rows_of(OLD, NEW)), metric="revenue", fiscal_year_end="2025-03-31")
    assert (untouched["restated"], untouched["n_reports"]) == (0, 2)


def test_an_amendment_wins_over_its_original_even_on_the_same_day():
    fixed = (filing(table("NetSales", [100, 110, 121, 133, 141])), meta("S0", "2026-06-20", kind="130"))
    rows = rows_of(OLD, fixed)                       # "S0" sorts before "S1": the document type decides
    assert pn.as_of(rows)[("9999", "2026-03-31", "revenue", "consolidated")]["value"] == 141 * M


def test_a_late_amendment_of_an_old_report_does_not_undo_a_newer_report():
    late = (filing(table("NetSales", [100, 110, 121, 133, 146])), meta("S3", "2027-09-01", kind="130"))
    rows = rows_of(OLD, NEW, late)
    assert pn.as_of(rows)[("9999", "2026-03-31", "revenue", "consolidated")]["value"] == 140 * M


def test_a_moved_year_end_lands_on_the_stated_dates():
    march = (filing(table("NetSales", [1, 2, 3, 4, 5]), end="2022-03-31"), meta("S1", "2022-06-20", "2022-03-31"))
    december = (filing(table("NetSales", [2, 3, 4, 5, 4]), end="2022-12-31",
                       dei=[("CurrentFiscalYearStartDateDEI", "2022-04-01")]), meta("S2", "2023-03-20", "2022-12-31"))
    rows = rows_of(march, december)
    assert sorted({r["fiscal_year_end"] for r in rows})[-2:] == ["2022-03-31", "2022-12-31"]
    moved = pick(rows, doc_id="S2", rel_year=1)[0]
    assert moved["fiscal_year_end"] == "2022-03-31" and "fye_aligned" in moved["flags"]
    short = pick(rows, doc_id="S2", rel_year=0)[0]
    assert short["period_months"] == 9 and "irregular_period" in short["flags"]
    assert "irregular_period" in pick(pn.build_panel(rows), fiscal_year_end="2022-12-31")[0]["break_before"]
    later = (filing(table("NetSales", [3, 4, 5, 4, 6]), end="2024-12-31"), meta("S4", "2025-03-20", "2024-12-31"))
    old_column, = pick(rows_of(march, december, later), doc_id="S4", fiscal_year_end="2022-12-31")
    assert old_column["rel_year"] == 2 and old_column["period_months"] == 9 and "irregular_period" in old_column["flags"]


def test_build_is_independent_of_the_order_of_filings_and_survives_a_round_trip(tmp_path):
    a, b = rows_of(OLD, NEW), rows_of(NEW, OLD, OLD)
    assert a == b
    (tmp_path / "facts.csv").write_text(pn.to_csv(a, pn.FACT_COLUMNS), encoding="utf-8")
    back = pn.read_csv(tmp_path / "facts.csv")
    assert pn.to_csv(back, pn.FACT_COLUMNS) == pn.to_csv(a, pn.FACT_COLUMNS)
    assert pn.as_of(back, "2027-01-01").keys() == pn.as_of(a, "2027-01-01").keys()


# -- the synthetic world, through the whole pipeline ----------------------------
@pytest.fixture(scope="module")
def world():
    return sy.generate()


@pytest.fixture(scope="module")
def made(world, tmp_path_factory):
    out, work = tmp_path_factory.mktemp("panel"), tmp_path_factory.mktemp("archive")
    files = sy.run(world, out, work)
    return {"files": files, "out": out, "work": work, "rows": pn.read_csv(out / "facts.csv")}


def test_every_number_a_report_states_arrives_under_the_right_year_standard_and_document(world, made):
    got = {(r["doc_id"], r["metric"], r["fiscal_year_end"], r["standard"], r["scope"], r["source"]): r["value"]
           for r in made["rows"]}
    assert len(world["truth"]) > 15000
    wrong = [t for t in world["truth"]
             if got.get((t["doc_id"], t["metric"], t["fiscal_year_end"], t["standard"], t["scope"], t["source"])) != t["value"]]
    assert wrong == []
    stated = {(t["doc_id"], t["metric"], t["fiscal_year_end"], t["standard"], t["scope"], t["source"]) for t in world["truth"]}
    invented = [k for k in got if k not in stated and k[1] in
                ("revenue", "operating_income", "net_income", "ordinary_income", "pretax_income", "total_assets")]
    assert invented == []


def test_synthetic_world_has_the_shapes_it_promises(made):
    rows, panel = made["rows"], pn.read_csv(made["out"] / "panel.csv")
    flags = {f for r in rows for f in r["flags"]}
    assert {"asbj29_first_year", "fye_aligned", "unit_scaled", "irregular_period", "derived_from_ratio"} <= flags
    breaks = {b for r in panel for b in r["break_before"]}
    assert {"standard_change", "restated_boundary", "revenue_standard_2021", "missing_year"} <= breaks
    assert {r["doc_type"] for r in rows} == {"120", "130"}
    assert {r["scope"] for r in pick(rows, code="0107")} == {"nonconsolidated"}
    assert not pick(rows, code="0803", metric="operating_margin")
    assert {r["standard"] for r in pick(rows, code="0701", metric="revenue")} == {"USGAAP", "IFRS"}
    assert {r["source"] for r in pick(rows, code="0701", standard="USGAAP")} == {"summary"}
    assert any(r["restated"] for r in pick(panel, metric="revenue"))
    months = {r["doc_fiscal_year_end"][5:7] for r in rows}
    assert {"02", "03", "08", "12"} <= months
    report = json.loads((made["out"] / "run_report.json").read_text())
    assert report["reports"]["no_csv"] == 4 and report["companies"]["0504"]["missing"]
    assert report["companies"]["0504"]["years"]["operating_income"] < report["companies"]["0501"]["years"]["operating_income"]


def test_synthetic_margin_gap_is_real_when_two_reports_in_a_row_are_lost(made):
    panel = pn.read_csv(made["out"] / "panel.csv")
    gaps = [r["fiscal_year_end"] for r in pick(panel, code="0504", metric="operating_margin")
            if "missing_year" in r["break_before"]]
    assert len(gaps) == 1


def test_synthetic_files_are_committed_as_generated_and_cannot_pass_for_data(made):
    out = ROOT / "data" / "history_synthetic"
    for name, text in made["files"].items():
        assert (out / name).read_text(encoding="utf-8") == text, f"{name}: run `python -m pipeline.synthetic`"
    manifest = json.loads(made["files"]["manifest.json"])
    assert manifest["synthetic"] is True and "SYNTHETIC" in manifest["source"]
    real = {c for s in json.loads((ROOT / "data" / "universe.json").read_text())["sectors"].values() for c in s["companies"]}
    codes = {r["code"] for r in made["rows"]}
    assert all(c.startswith("0") for c in codes) and not codes & real
    assert all(r["doc_id"].startswith("SYN") for r in made["rows"])
    assert manifest["files"]["facts.csv"]["rows"] == len(made["rows"])


def test_generation_is_deterministic(world, made, tmp_path):
    again = sy.run(sy.generate(), tmp_path / "out", tmp_path / "work")
    assert again == made["files"]
    assert sy.run(sy.generate(seed=1), tmp_path / "o2", tmp_path / "w2")["facts.csv"] != made["files"]["facts.csv"]


# -- the archive: finding and fetching ------------------------------------------
def small_world(world, codes=("0101", "0205", "0504")):
    keep = {c + "0" for c in codes}
    lists = {d: [x for x in docs if x["secCode"] in keep] for d, docs in world["lists"].items()}
    return {**world, "lists": {d: v for d, v in lists.items() if v},
            "companies": [c for c in world["companies"] if c.code in codes]}


def test_second_run_asks_edinet_for_nothing(world, tmp_path):
    w = small_world(world)
    files = sy.run(w, tmp_path / "out", tmp_path / "work")
    index = (tmp_path / "work" / "filings.json").read_bytes()
    archive, client = ar.Archive(tmp_path / "work"), sy.FakeEdinet(w, tmp_path / "cache")
    left = ar.discover(client, archive, [c.code for c in w["companies"]], 10.0, {3: 1}, log=lambda *a: None)
    wanted = ar.fetch(client, archive, log=lambda *a: None)
    recent = {(w["today"] - dt.timedelta(days=i)).isoformat() for i in range(3)}
    assert (left, wanted) == (0, 0) and set(client.asked) == recent, "only the last days are looked at again"
    assert (tmp_path / "work" / "filings.json").read_bytes() == index
    assert sy.run(w, tmp_path / "out2", tmp_path / "work") == files


def test_a_run_that_runs_out_of_time_is_continued_not_repeated(world, tmp_path):
    w = small_world(world)
    codes = [c.code for c in w["companies"]]
    whole = ar.Archive(tmp_path / "whole")
    ar.discover(sy.FakeEdinet(w, tmp_path), whole, codes, 10.0, {3: 3}, log=lambda *a: None)
    ar.fetch(sy.FakeEdinet(w, tmp_path), whole, log=lambda *a: None)

    asked, runs = [], 0
    while True:
        runs += 1
        ticks = iter(range(10**6))
        clock = lambda: next(ticks)  # noqa: E731  one tick per look at the clock
        archive, client = ar.Archive(tmp_path / "parts"), sy.FakeEdinet(w, tmp_path)
        left = ar.discover(client, archive, codes, 10.0, {3: 3}, deadline=900, clock=clock, log=lambda *a: None)
        wanted = ar.fetch(client, archive, deadline=910, clock=clock, log=lambda *a: None) if not left else 1
        asked += client.asked
        if not left and not wanted:
            break
        assert runs < 20
    assert runs > 3
    docs = [a for a in asked if a.startswith("SYN")]
    old_days = [a for a in asked if not a.startswith("SYN") and a < (w["today"] - dt.timedelta(days=2)).isoformat()]
    assert len(docs) == len(set(docs)) and len(old_days) == len(set(old_days)), "nothing is asked for twice"
    final = ar.Archive(tmp_path / "parts")
    assert final.index == whole.index
    assert all(final.path(d).read_bytes() == whole.path(d).read_bytes()
               for d, r in final.index["filings"].items() if r["status"] == "held")


def test_filing_weeks_are_scanned_first(tmp_path):
    days = ar.days_to_scan(ar.Archive(tmp_path), dt.date(2026, 12, 1), 2.0, {3: 40, 2: 5})
    assert all((d.month, d.day) >= (6, 9) and (d.month, d.day) <= (7, 2) for d in days[:40]), \
        "March year ends are filed in the second half of June"
    assert days[0].year == 2026, "newest first"
    assert len(days) == len(set(days)) == 731
    assert ar._expand(ar._ranges({d.isoformat() for d in days[:200]})) == {d.isoformat() for d in days[:200]}


def test_a_code_that_belongs_to_somebody_else_is_left_out_and_said(world, tmp_path):
    w = small_world(world, ("0101", "0102"))
    universe = json.loads(json.dumps(w["universe"]))
    universe["sectors"]["retail"]["companies"]["0102"].update(name_ja="まったく別の会社", from_memory=True)
    universe["sectors"]["retail"]["companies"]["0101"].update(name_ja="まったく別の会社")   # checked by hand before
    archive, client = ar.Archive(tmp_path), sy.FakeEdinet(w, tmp_path)
    ar.discover(client, archive, ["0101", "0102"], 10.0, {3: 1}, log=lambda *a: None)
    ar.check_names(archive, universe)
    ar.fetch(client, archive, log=lambda *a: None)
    assert {code for code, _, _ in archive.filings()} == {"0101"}
    assert not any(a.startswith("SYN") and archive.index["filings"][a]["code"] == "0102" for a in client.asked), \
        "a report of the wrong company is not even downloaded"
    assert archive.filers()["0102"]["name_ok"] is False and archive.filers()["0101"]["name_ok"] is False
    report = ar.run_report(archive, universe, w["today"], 10.0)
    assert "left out" in " ".join(report["companies"]["0102"]["missing"])
    assert "kept, but check the name" in " ".join(report["companies"]["0101"]["missing"])


def test_a_company_added_later_sends_the_search_through_the_window_again(world, tmp_path):
    w = small_world(world, ("0101", "0102"))
    archive, client = ar.Archive(tmp_path), sy.FakeEdinet(w, tmp_path)
    ar.discover(client, archive, ["0101"], 10.0, {3: 1}, log=lambda *a: None)
    assert {r["code"] for r in archive.index["filings"].values()} == {"0101"}
    held = dict(archive.index["filings"])
    ar.discover(client, archive, ["0101", "0102"], 10.0, {3: 1}, log=lambda *a: None)
    assert {r["code"] for r in archive.index["filings"].values()} == {"0101", "0102"}
    assert all(archive.index["filings"][d] == r for d, r in held.items()), "what was found before is untouched"


def test_an_index_from_before_the_list_of_searched_codes_has_searched_for_nobody(world, tmp_path):
    w = small_world(world, ("0101", "0102"))
    archive, client = ar.Archive(tmp_path), sy.FakeEdinet(w, tmp_path)
    ar.discover(client, archive, ["0101"], 10.0, {3: 1}, log=lambda *a: None)
    del archive.index["searched"]                       # as the first real run left it
    archive.save()
    archive, said = ar.Archive(tmp_path), []
    ar.discover(client, archive, ["0101", "0102"], 10.0, {3: 1}, log=lambda *a: said.append(a[0]))
    assert {r["code"] for r in archive.index["filings"].values()} == {"0101", "0102"}
    assert "walking the whole window again" in said[0] and archive.index["searched"] == ["0101", "0102"]


def test_a_short_run_brings_reports_home_not_only_a_list_of_them(world, tmp_path):
    w = small_world(world)
    ticks = iter(range(10**6))
    archive, client = ar.Archive(tmp_path), sy.FakeEdinet(w, tmp_path)
    left, wanted = ar.collect(client, archive, [c.code for c in w["companies"]], 10.0, {3: 3}, w["universe"],
                              deadline=400, clock=lambda: next(ticks), log=lambda *a: None, step=100)
    held = sum(r["status"] == "held" for r in archive.index["filings"].values())
    assert left > 3000 and held >= 10, "a tenth of the days, and already reports in hand"
    left, wanted = ar.collect(client, archive, [c.code for c in w["companies"]], 10.0, {3: 3}, w["universe"],
                              log=lambda *a: None)
    assert (left, wanted) == (0, 0)


def test_wide_universe_adds_the_consumer_companies_without_touching_the_comps_universe():
    comps = json.loads((ROOT / "data" / "universe.json").read_text(encoding="utf-8"))
    wide = ar.wide_universe(ROOT / "data")
    for name, sec in comps["sectors"].items():
        assert list(wide["sectors"][name]["companies"])[: len(sec["companies"])] == list(sec["companies"])
    codes = [c for sec in wide["sectors"].values() for c in sec["companies"]]
    assert len(codes) == len(set(codes)) > 120
    added = [m for sec in wide["sectors"].values() for m in sec["companies"].values() if m.get("from_memory")]
    assert len(added) >= 70 and all(m["name_ja"] and m["name_en"] for m in added)
    assert {"2651", "8028"} <= set(codes), "companies that left the exchange stay in"
    assert not any(m.get("from_memory") for sec in comps["sectors"].values() for m in sec["companies"].values())


@pytest.mark.parametrize("ours, theirs, same", [
    ("セブン＆アイ・ホールディングス", "株式会社セブン＆アイ・ホールディングス", True),
    ("NTT", "日本電信電話株式会社", False),                 # an abbreviation is not proof: needs an `also` name
    ("SUBARU", "株式会社ＳＵＢＡＲＵ", True),
    ("パン・パシフィック・インターナショナルホールディングス", "株式会社パン・パシフィック・インターナショナルホールディングス", True),
    ("トヨタ自動車", "本田技研工業株式会社", False),
    ("", "株式会社", False),
])
def test_name_matching_is_about_spelling_not_about_guessing(ours, theirs, same):
    assert ar.same_company(ours, theirs) is same


def test_a_failed_download_is_recorded_retried_and_then_given_up(world, tmp_path):
    w = small_world(world, ("0101",))
    archive, client = ar.Archive(tmp_path), sy.FakeEdinet(w, tmp_path)
    ar.discover(client, archive, ["0101"], 10.0, {3: 1}, log=lambda *a: None)
    victim = sorted(archive.index["filings"])[0]
    good = client.csv_zip

    def flaky(doc_id):
        if doc_id == victim:
            raise ar.ed.EdinetError("EDINET request failed (HTTP 500): …?Subscription-Key=SECRET123")
        return good(doc_id)
    client.csv_zip = flaky
    for _ in range(5):
        ar.fetch(client, archive, log=lambda *a: None)
    rec = archive.index["filings"][victim]
    assert (rec["status"], rec["attempts"]) == ("failed", ar.MAX_ATTEMPTS)
    assert "SECRET123" not in json.dumps(archive.index)
    assert sum(r["status"] == "held" for r in archive.index["filings"].values()) == len(archive.index["filings"]) - 1
    report = ar.run_report(archive, w["universe"], w["today"], 10.0)
    assert any(victim in line for line in report["companies"]["0101"]["missing"])


def test_only_what_the_panel_reads_is_kept_and_a_changed_file_is_noticed(world, made):
    archive = ar.Archive(made["work"])
    doc_id = sorted(d for d, r in archive.index["filings"].items() if r["status"] == "held")[0]
    kept = archive.facts(doc_id)
    full = ps.read_zip(world["zips"][doc_id])
    assert 0 < len(kept) < len(full)
    assert not any("Segment" in f.context or "Row1" in f.context or f.local.endswith("TextBlock") for f in kept)
    assert archive.index["filings"][doc_id]["rows"] == len(kept)
    path = archive.path(doc_id)
    original = path.read_bytes()
    try:
        path.write_bytes(gzip.compress(gzip.decompress(original).replace(b"1", b"2", 1), mtime=0))
        with pytest.raises(ValueError, match="checksum"):
            archive.facts(doc_id)
    finally:
        path.write_bytes(original)


# -- month-end prices -----------------------------------------------------------
def test_month_ends_and_both_prices_around_a_split():
    days = [dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(120)]
    daily = [(d, 100.0 + i) for i, d in enumerate(days) if d.weekday() < 5]      # already on today's share count
    rows = mo.monthly_rows("9999", daily, [("2026-03-16", 5.0)], "TEST", dt.date(2026, 4, 30))
    assert [r["month"] for r in rows] == ["2026-01", "2026-02", "2026-03"], "the running month is left out"
    assert [r["date"] for r in rows] == ["2026-01-30", "2026-02-27", "2026-03-31"]
    assert [r["adj_factor"] for r in rows] == [5.0, 5.0, 1.0]
    assert rows[0]["close_raw"] == pytest.approx(5 * rows[0]["close"]) and rows[2]["close_raw"] == rows[2]["close"]
    assert all(r["flags"] == [] for r in rows)
    assert mo.split_rows("9999", [("2026-03-16", 5.0), ("2026-01-01", 1.0)]) == [
        {"code": "9999", "date": "2026-03-16", "ratio": 5.0}]


def test_a_split_the_feed_reported_but_did_not_apply_is_flagged():
    days = [d for d in (dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(100)) if d.weekday() < 5]
    daily = [(d, 5000.0 if d < dt.date(2026, 3, 16) else 1000.0) for d in days]
    rows = mo.monthly_rows("9999", daily, [("2026-03-16", 5.0)], "TEST", dt.date(2026, 4, 30))
    assert rows[0]["flags"] == ["split_not_applied_by_feed"] and rows[0]["close_raw"] == rows[0]["close"]
    assert rows[-1]["flags"] == []


def test_prices_fail_soft_per_company():
    def feed(codes, start):
        return {"1111": ([(dt.date(2026, 1, 30), 10.0), (dt.date(2026, 2, 27), float("nan"))], [])}
    prices, splits, missing = mo.build(["1111", "2222"], "2026-01-01", dt.date(2026, 4, 1), history=feed, provider="T")
    assert [(r["code"], r["month"]) for r in prices] == [("1111", "2026-01")] and missing == ["2222"]


# -- the real files -------------------------------------------------------------
def test_committed_panel_follows_from_the_held_filings():
    # from the kept reports alone: data/facts holds the newest ones, which a refresh renews (pipeline/extend.py)
    rows = pn.build_facts(ar.Archive(pn.OUT).filings())
    assert pn.to_csv(rows, pn.FACT_COLUMNS) == (ROOT / "data" / "history" / "facts.csv").read_text(encoding="utf-8")
    manifest = json.loads((ROOT / "data" / "history" / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["synthetic"] is False and "EDINET" in manifest["source"]
    for name, info in manifest["files"].items():
        text = (ROOT / "data" / "history" / name).read_text(encoding="utf-8")
        assert fs.hashlib.sha256(text.encode()).hexdigest() == info["sha256"], name


def test_real_panel_agrees_with_the_published_comps():
    """The newest year of every company is the number the site shows."""
    comps = json.loads((ROOT / "data" / "comps.json").read_text(encoding="utf-8"))["companies"]
    rows = pn.read_csv(ROOT / "data" / "history" / "facts.csv")
    checked = 0
    for code, c in comps.items():
        for metric in ("revenue", "operating_income"):
            ours = pick(rows, code=code, metric=metric, doc_id=c.get("doc_id"), source="statement",
                        fiscal_year_end=c.get("fiscal_year_end"))
            if ours and c["financials"][metric] is not None:
                assert ours[0]["value"] == pytest.approx(c["financials"][metric]), (code, metric)
                checked += 1
    assert checked >= 20
