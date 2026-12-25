"""pipeline/inyear.py: the in-year panel, and the in-year reports of the
synthetic world.

Every report here is SYNTHETIC: rows in the layout of EDINET's "XBRL to CSV"
files with invented numbers. The context and DEI names of quarterly and
half-year reports are those seen in real reports (pipeline/inyear.py says
where); tests/test_inyear_real.py checks the real extracts themselves once
they are held.
"""
import datetime as dt
import io
import json
from pathlib import Path

import pytest

from pipeline import archive as ar, edinet as ed, inyear as iy, panel as pn, parse as ps, synthetic as sy

ROOT = Path(__file__).resolve().parents[1]
HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"]
M = 1e6
CFG = ps.load_elements()


def report(rows, dei, standard="Japan GAAP"):
    """SYNTHETIC facts from (element, context, value[, unit]) through the real CSV reader."""
    head = [("jpdei_cor:AccountingStandardsDEI", "FilingDateInstant", standard, "")]
    head += [(f"jpdei_cor:{k}", "FilingDateInstant", v, "") for k, v in dei.items()]
    buf = io.StringIO()
    buf.write("\t".join(f'"{h}"' for h in HEADER) + "\n")
    for el, ctx, v, *unit in [*head, *rows]:
        u = unit[0] if unit else "百万円"
        buf.write("\t".join(f'"{x}"' for x in (el, "SYNTHETIC", ctx, "", "", "", "JPY", u, v)) + "\n")
    return ps.read_csv_bytes(buf.getvalue().encode("utf-16"))


def dei(start="2022-04-01", end="2023-03-31", period_end="2022-09-30", label="Q2", **more):
    out = {"CurrentFiscalYearStartDateDEI": start, "CurrentFiscalYearEndDateDEI": end,
           "CurrentPeriodEndDateDEI": period_end, **more}
    if label:
        out["TypeOfCurrentPeriodDEI"] = label
    return out


def meta(doc_id, filed, doc_type="140", period_end=None):
    return {"doc_id": doc_id, "doc_type": doc_type, "filing_date": filed, "period_end": period_end}


def quarterly(sales, profit, prior=None, quarter=None, ytd="CurrentYTD"):
    """Statement and summary rows of a Japanese GAAP report, in millions."""
    rows = [("jppfs_cor:NetSales", f"{ytd}Duration", str(sales)), ("jppfs_cor:OperatingIncome", f"{ytd}Duration", str(profit)),
            ("jpcrp_cor:NetSalesSummaryOfBusinessResults", f"{ytd}Duration", str(sales))]
    if prior:
        before = "Prior1Interim" if ytd == "Interim" else "Prior1YTD"
        rows += [("jppfs_cor:NetSales", f"{before}Duration", str(prior[0])),
                 ("jppfs_cor:OperatingIncome", f"{before}Duration", str(prior[1])),
                 ("jpcrp_cor:NetSalesSummaryOfBusinessResults", f"{before}Duration", str(prior[0]))]
    if quarter:
        rows += [("jppfs_cor:NetSales", "CurrentQuarterDuration", str(quarter[0])),
                 ("jppfs_cor:OperatingIncome", "CurrentQuarterDuration", str(quarter[1]))]
    return rows


def annual_row(code, end, metric, value, doc, filed, rel=0, doc_end=None, doc_type="120", months=None, flags=()):
    return {"code": code, "fiscal_year_end": end, "metric": metric, "value": value, "unit": "JPY",
            "scope": "consolidated", "standard": "JGAAP", "doc_id": doc, "doc_type": doc_type, "filed_on": filed,
            "doc_fiscal_year_end": doc_end or end, "rel_year": rel, "source": "summary", "primary": 1,
            "element": "jpcrp_cor:NetSalesSummaryOfBusinessResults", "context": "CurrentYearDuration",
            "period_months": months, "flags": list(flags)}


def one(rows, **want):
    got = [r for r in rows if all(r[k] == v for k, v in want.items())]
    assert len(got) == 1, f"{len(got)} rows for {want}"
    return got[0]


# -- one report ---------------------------------------------------------------
def test_a_second_quarter_report_gives_year_to_date_this_year_and_last_with_where_it_came_from():
    facts = report(quarterly(600, 60, prior=(500, 40), quarter=(320, 35)), dei())
    rows = iy.filing_rows("9999", facts, meta("Q2DOC", "2022-11-10"), CFG)
    now = one(rows, metric="revenue", basis="ytd", rel_year=0, source="statement")
    assert (now["fiscal_year_end"], now["period"], now["period_start"], now["period_end"], now["months"]) == \
        ("2023-03-31", "H1", "2022-04-01", "2022-09-30", 6)
    assert now["value"] == 600 * M and now["element"] == "jppfs_cor:NetSales" and now["context"] == "CurrentYTDDuration"
    assert (now["doc_id"], now["doc_type"], now["doc_kind"], now["amendment"], now["filed_on"]) == \
        ("Q2DOC", "140", "quarterly", 0, "2022-11-10")
    assert now["doc_period_end"] == "2022-09-30" and now["doc_fiscal_year_end"] == "2023-03-31"
    assert {r["doc_period"] for r in rows} == {"H1"}  # the period the DOCUMENT is about, on its comparatives too
    before = one(rows, metric="revenue", basis="ytd", rel_year=1, source="statement")
    assert (before["fiscal_year_end"], before["period"], before["period_end"], before["value"]) == \
        ("2022-03-31", "H1", "2021-09-30", 500 * M)
    three = one(rows, metric="revenue", basis="single", rel_year=0)
    assert (three["value"], three["single_months"], three["period"]) == (320 * M, 3, "H1")
    margin = one(rows, metric="operating_margin", basis="ytd", rel_year=0)
    assert margin["value"] == pytest.approx(0.1) and margin["unit"] == "ratio"


def test_one_row_per_period_metric_and_basis_speaks_for_the_report():
    rows = iy.filing_rows("9999", report(quarterly(600, 60, prior=(500, 40), quarter=(320, 35)), dei()),
                          meta("Q2DOC", "2022-11-10"), CFG)
    keys = [iy.key_of(r) for r in rows if r["primary"]]
    assert len(keys) == len(set(keys)) == len({iy.key_of(r) for r in rows})
    # sales: the table first (one definition across its columns); operating income: the statement
    assert one(rows, metric="revenue", basis="ytd", rel_year=0, primary=1)["source"] == "summary"
    assert one(rows, metric="operating_income", basis="ytd", rel_year=0, primary=1)["source"] == "statement"


def test_the_period_follows_the_dates_the_report_states_not_its_label():
    for end, label, period, months in (("2022-06-30", "Q1", "Q1", 3), ("2022-09-30", "Q2", "H1", 6),
                                       ("2022-12-31", "Q3", "Q3", 9), ("2022-09-30", "HY", "H1", 6)):
        span = iy.period_of(report([], dei(period_end=end, label=label)), meta("D", "2023-01-01"))
        assert (span["period"], span["months"], span["flags"]) == (period, months, [])
    wrong = iy.period_of(report([], dei(period_end="2022-12-31", label="Q2")), meta("D", "2023-02-10"))
    assert wrong["period"] == "Q3" and "period_type_differs" in wrong["flags"]


def test_a_report_without_the_period_label_or_comparative_dates_is_read_from_its_own_dates():
    facts = report(quarterly(300, 20, prior=(280, 18)), dei(period_end="2017-06-30", start="2017-04-01", end="2018-03-31", label=""))
    rows = iy.filing_rows("9999", facts, meta("OLD", "2017-08-10"), CFG)
    assert {r["period"] for r in rows} == {"Q1"}
    assert one(rows, metric="revenue", rel_year=1, source="statement")["fiscal_year_end"] == "2017-03-31"
    # no start of the fiscal year either: the label and the period's end give it; the list gives the end
    bare = report(quarterly(300, 20), {"TypeOfCurrentPeriodDEI": "Q3"})
    span = iy.period_of(bare, meta("BARE", "2023-02-10", period_end="2022-12-31"))
    assert (span["fy_start"], span["fy_end"], span["period"]) == ("2022-04-01", "2023-03-31", "Q3")
    assert {"fy_start_inferred", "fye_inferred"} <= set(span["flags"])
    with pytest.raises(ValueError):
        iy.period_of(report([], {}), meta("NOTHING", "2023-02-10", period_end="2022-12-31"))


def test_a_year_end_on_the_twentieth_has_quarters_that_end_on_the_twentieth():
    span = iy.period_of(report([], dei(start="2023-02-21", end="2024-02-20", period_end="2023-08-20", label="Q2")),
                        meta("D", "2023-10-01"))
    assert (span["period"], span["months"], span["flags"]) == ("H1", 6, [])
    assert iy.expected_periods("2023-02-21", "2024-02-20")[:2] == [("Q1", "2023-05-20", "2023-02-21"),
                                                                    ("H1", "2023-08-20", "2023-05-21")]


def test_a_half_year_report_is_read_under_either_set_of_context_names():
    for ytd in ("Interim", "CurrentYTD"):
        facts = report(quarterly(700, 50, prior=(650, 45), ytd=ytd), dei(start="2025-04-01", end="2026-03-31",
                                                                       period_end="2025-09-30", label="HY"))
        rows = iy.filing_rows("9999", facts, meta("HY", "2025-11-12", doc_type="160"), CFG)
        now = one(rows, metric="revenue", rel_year=0, source="statement")
        assert (now["period"], now["basis"], now["doc_kind"], now["value"]) == ("H1", "ytd", "half_year", 700 * M)
        assert one(rows, metric="revenue", rel_year=1, source="statement")["value"] == 650 * M


def test_edinets_list_period_is_not_trusted_for_a_half_year_report():
    # the list gives a half-year report its whole fiscal year (2025-04-01 to 2026-03-31), an amendment nothing
    bare = {"CurrentFiscalYearStartDateDEI": "2025-04-01", "CurrentFiscalYearEndDateDEI": "2026-03-31",
            "TypeOfCurrentPeriodDEI": "HY"}
    span = iy.period_of(report([], bare), meta("HY", "2025-11-10", doc_type="160", period_end="2026-03-31"))
    assert (span["period"], span["end"], span["months"]) == ("H1", "2025-09-30", 6)
    span = iy.period_of(report([], bare), meta("HYX", "2026-01-10", doc_type="170"))
    assert (span["period"], span["end"]) == ("H1", "2025-09-30")
    # for a quarterly report the list's end is the quarter's end and may stand in
    quarter = {"CurrentFiscalYearStartDateDEI": "2022-04-01", "CurrentFiscalYearEndDateDEI": "2023-03-31"}
    span = iy.period_of(report([], quarter), meta("Q3", "2023-02-10", period_end="2022-12-31"))
    assert (span["period"], span["end"]) == ("Q3", "2022-12-31")
    # and a listed half-year report that is not held is matched to the half year it is about
    universe = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {"9999": {"name_en": "N", "name_ja": "N"}}}}}
    rows = iy.build_facts([("9999", report(quarterly(1, 1), dei(start="2024-04-01", end="2025-03-31",
                                                                period_end="2024-09-30", label="Q2")),
                            meta("H24", "2024-11-10", doc_type="160"))], [])
    index = {"filings": {"X": {"code": "9999", "status": "no_csv", "doc_type": "160", "period_start": "2025-04-01",
                               "period_end": "2026-03-31", "filing_date": "2025-11-12"}}}
    got = iy.coverage(rows, index, universe, dt.date(2026, 1, 15), 3.0)
    assert got["companies"]["9999"]["years"]["2026-03-31"]["H1"] == "no_csv"


def test_a_nine_month_year_is_marked_and_its_whole_year_is_never_taken_for_a_third_quarter():
    # a year from April to December: its first half is in-year, nine months are the year itself
    half = report(quarterly(400, 30), dei(start="2022-04-01", end="2022-12-31", period_end="2022-09-30"))
    rows = iy.filing_rows("9999", half, meta("SHORT", "2022-11-10"), CFG)
    assert all("irregular_period" in r["flags"] for r in rows) and {r["period"] for r in rows} == {"H1"}
    with pytest.raises(ValueError, match="whole fiscal year"):
        iy.filing_rows("9999", report(quarterly(600, 40), dei(start="2022-04-01", end="2022-12-31", period_end="2022-12-31")),
                       meta("NOT", "2023-02-10"), CFG)
    # the third-quarter report of the next year: its comparative column would be the whole short year
    after = report(quarterly(900, 70, prior=(600, 40)),
                   dei(start="2023-01-01", end="2023-12-31", period_end="2023-09-30", label="Q3",
                       PreviousFiscalYearStartDateDEI="2022-04-01", PreviousFiscalYearEndDateDEI="2022-12-31",
                       ComparativePeriodEndDateDEI="2022-12-31"))
    rows = iy.filing_rows("9999", after, meta("NEXT", "2023-11-10"), CFG)
    assert {r["rel_year"] for r in rows} == {0}


def test_a_first_quarter_tagged_only_as_a_quarter_is_the_year_to_date():
    rows = [("jppfs_cor:NetSales", "CurrentQuarterDuration", "250"), ("jppfs_cor:OperatingIncome", "CurrentQuarterDuration", "20")]
    got = iy.filing_rows("9999", report(rows, dei(period_end="2022-06-30", label="Q1")), meta("Q1", "2022-08-10"), CFG)
    sales = one(got, metric="revenue")
    assert (sales["basis"], sales["single_months"], sales["value"]) == ("ytd", None, 250 * M)
    assert "ytd_from_quarter_column" in sales["flags"]


def test_an_annual_report_or_an_unknown_type_is_not_an_in_year_report():
    for doc_type in ("120", "999", ""):
        with pytest.raises(ValueError, match="not an in-year report"):
            iy.filing_rows("9999", report(quarterly(1, 1), dei()), meta("X", "2022-11-10", doc_type=doc_type), CFG)


def test_what_is_kept_of_a_report_does_not_depend_on_the_context_names_being_remembered_right():
    f = lambda el, ctx, v="1": ps.Fact(el, ctx, "円", v)  # noqa: E731
    assert iy.keep(f("jppfs_cor:NetSales", "SomeNameNobodyRememberedDuration"))
    assert iy.keep(f("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentQuarterInstant"))
    assert iy.keep(f("jppfs_cor:NetSales", "CurrentYTDDuration_NonConsolidatedMember"))
    assert iy.keep(f("jpcrp040300-q2r_E00000-000:OwnLine", "CurrentYTDDuration"))
    assert iy.keep(ps.Fact("jpdei_cor:TypeOfCurrentPeriodDEI", "FilingDateInstant", "", "Q2"))
    assert not iy.keep(f("jppfs_cor:NetSales", "CurrentYTDDuration_ReportableSegmentsMember"))
    assert not iy.keep(f("jppfs_cor:Assets", "CurrentQuarterInstant"))        # no balance sheet
    assert not iy.keep(f("jppfs_cor:NetSales", "CurrentYTDDuration", "text"))
    assert not iy.keep(f("jpcrp_cor:NumberOfEmployees", "CurrentQuarterInstant"))


# -- known on a day -----------------------------------------------------------
@pytest.fixture(scope="module")
def small():
    """One company, two fiscal years (to March 2023 and March 2024): three
    in-year reports each, an amendment to the first half-year figures filed
    after the third quarter, and next year's comparatives restating last
    year's first quarter."""
    d23, d24 = dict(start="2022-04-01", end="2023-03-31"), dict(start="2023-04-01", end="2024-03-31")
    filings = [
        ("9999", report(quarterly(250, 20), dei(period_end="2022-06-30", label="Q1", **d23)), meta("A1", "2022-08-10")),
        ("9999", report(quarterly(600, 60, quarter=(350, 40)), dei(period_end="2022-09-30", **d23)), meta("A2", "2022-11-10")),
        ("9999", report(quarterly(900, 85), dei(period_end="2022-12-31", label="Q3", **d23)), meta("A3", "2023-02-10")),
        ("9999", report(quarterly(590, 55, quarter=(340, 35)), dei(period_end="2022-09-30", **d23)),
         meta("A2X", "2023-03-01", doc_type="150")),
        ("9999", report(quarterly(270, 22, prior=(240, 20)), dei(period_end="2023-06-30", label="Q1", **d24)),
         meta("B1", "2023-08-09")),
        ("9999", report(quarterly(650, 66, prior=(590, 55)), dei(period_end="2023-09-30", **d24)), meta("B2", "2023-11-09")),
        # filed late, long after next year's first quarter: an amendment to LAST year's first quarter
        ("9999", report(quarterly(999, 99), dei(period_end="2022-06-30", label="Q1", **d23)),
         meta("A1X", "2023-10-02", doc_type="150")),
    ]
    annual = [annual_row("9999", "2023-03-31", "revenue", 1250 * M, "AR23", "2023-06-28"),
              annual_row("9999", "2023-03-31", "revenue", 1240 * M, "AR24", "2024-06-27", rel=1, doc_end="2024-03-31"),
              annual_row("9999", "2024-03-31", "revenue", 1400 * M, "AR24", "2024-06-27"),
              annual_row("9999", "2024-03-31", "employees", 10, "AR24", "2024-06-27")]
    return iy.build_facts(filings, annual)


def ytd(rows, day, period, year="2023-03-31", metric="revenue"):
    r = iy.as_of(rows, day).get(("9999", year, period, metric, "ytd", "consolidated"))
    return (r["value"] / M, r["doc_id"]) if r else None


def test_a_figure_is_known_from_the_day_its_report_was_filed_and_not_before(small):
    assert ytd(small, "2022-08-09", "Q1") is None
    assert ytd(small, "2022-08-10", "Q1") == (250, "A1")
    assert ytd(small, "2022-11-09", "H1") is None and ytd(small, "2022-11-10", "H1") == (600, "A2")
    assert ytd(small, "2023-06-27", "FY") is None and ytd(small, "2023-06-28", "FY") == (1250, "AR23")
    for day in ("2022-08-10", "2022-12-31", "2023-03-01", "2023-08-09", "2030-01-01"):
        assert all(r["filed_on"] <= day for r in iy.as_of(small, day).values())


def test_an_amendment_replaces_its_original_from_its_own_day(small):
    assert ytd(small, "2023-02-28", "H1") == (600, "A2")
    assert ytd(small, "2023-03-01", "H1") == (590, "A2X")
    assert "restates_earlier" in one(small, doc_id="A2X", metric="revenue", basis="ytd", primary=1)["flags"]
    assert "restates_earlier" not in one(small, doc_id="A2", metric="revenue", basis="ytd", primary=1)["flags"]


def test_next_years_report_restates_last_years_quarter_and_a_late_amendment_does_not_undo_it(small):
    assert ytd(small, "2023-08-08", "Q1") == (250, "A1")
    assert ytd(small, "2023-08-09", "Q1") == (240, "B1")     # the comparative in the next first-quarter report
    assert ytd(small, "2030-01-01", "Q1") == (240, "B1")     # A1X (999) was filed later but is about an older period
    assert ytd(small, "2030-01-01", "FY") == (1240, "AR24")  # the same for the full year, as in the annual panel


def test_asked_for_a_years_own_documents_only_the_later_comparatives_are_ignored(small):
    own = iy.as_of(small, "2030-01-01", own=True)
    q1 = own[("9999", "2023-03-31", "Q1", "revenue", "ytd", "consolidated")]
    assert (q1["value"], q1["doc_id"]) == (999 * M, "A1X")       # the year's own report, as amended
    fy = own[("9999", "2023-03-31", "FY", "revenue", "ytd", "consolidated")]
    assert (fy["value"], fy["doc_id"]) == (1250 * M, "AR23")     # not next year's restated column
    assert all(r["rel_year"] == 0 for r in own.values())
    before = iy.as_of(small, "2023-09-30", own=True)             # and still nothing from the future
    assert before[("9999", "2023-03-31", "Q1", "revenue", "ytd", "consolidated")]["doc_id"] == "A1"
    s = iy.single(small, "2023-09-30", own=True)[("9999", "2023-03-31", "FY", "revenue", "consolidated")]
    assert (s["value"], s["flags"]) == (350 * M, [])


def test_late_and_missing_reports_are_counted_per_cohort(small):
    universe = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {"9999": {"name_en": "N", "name_ja": "N"}}}}}
    late = small + [dict(r, doc_id="LATE", filed_on="2023-12-20", fiscal_year_end="2024-03-31", period="H1",
                         period_end="2023-09-30", doc_period_end="2023-09-30", doc_fiscal_year_end="2024-03-31")
                    for r in small if r["doc_id"] == "B2" and r["rel_year"] == 0]
    late = [r for r in late if r["doc_id"] != "B2"]
    got = iy.coverage(late, {"filings": {}}, universe, dt.date(2024, 12, 1), 3.0)
    assert {p: c["held"] for p, c in got["cohorts"]["2022"].items()} == {"Q1": 1, "H1": 1, "Q3": 1, "FY": 1}
    assert got["cohorts"]["2023"]["H1"] == {"held": 1, "held_late": 1}
    # the first year held has no annual report of the year before: its in-year reports cannot speak of a change
    assert iy.coverage(small, {"filings": {}}, universe, dt.date(2024, 12, 1), 3.0)["cohorts"]["2022"]["Q1"] == {
        "held": 1, "held_no_base_year": 1}
    assert "held_no_base_year" not in got["cohorts"]["2023"]["Q1"]
    assert got["cohorts"]["2023"]["Q3"] == {"not_found": 1}
    assert got["companies"]["9999"]["years"]["2025-03-31"] == {
        "Q1": "not_filed_regime", "H1": "not_found", "Q3": "not_filed_regime", "FY": "not_due"}
    assert iy.due_day("2023-09-30", "H1") == "2023-11-14" and iy.due_day("2024-03-31", "FY") == "2024-07-01"
    assert iy.due_day("2023-06-30", "Q1") == "2023-08-14"


def test_first_reported_is_the_original_report_and_never_a_later_word(small):
    first = iy.first_reported(small)
    get = lambda p, y="2023-03-31": first[("9999", y, p, "revenue", "ytd", "consolidated")]  # noqa: E731
    assert (get("Q1")["doc_id"], get("H1")["doc_id"], get("FY")["doc_id"]) == ("A1", "A2", "AR23")
    assert get("FY")["value"] == 1250 * M
    assert iy.cohort("2023-03-31") == 2022 and iy.cohort("2023-04-30") == 2023 and iy.cohort("2023-12-31") == 2023


def checks_of(rows):
    got = iy.consistency(rows)
    return {(f["check"], f["period"], f["explained_by"]) for f in got["findings"]}, got


def test_a_clean_panel_has_no_findings_and_the_checks_did_compare_something(small):
    findings, got = checks_of(small)
    assert findings == set()
    assert got["counts"]["compared"] == {"ytd_order": 5, "printed_quarter": 2, "share": 5, "comparative": 4}
    assert got["counts"]["comparatives_differing_from_the_original"] == {"over_0.1%": 3, "over_1%": 3}
    assert got["operating_income"]["by_cohort"]["2022"]["H1"] == {"reports": 1, "with_operating_income": 1}
    assert got["operating_income"]["companies"]["9999"] == {"2022": "+++", "2023": "++."}


def planted(small, doc_id, metric="revenue", basis="ytd", **change):
    return [dict(r, **change) if r["doc_id"] == doc_id and r["metric"] == metric and r["basis"] == basis else r
            for r in small]


def test_the_checks_find_what_is_planted_and_say_which_rule_explains_it(small):
    # a year to date that falls: the third quarter below the first half
    low = planted(small, "A3", value=500 * M)
    assert ("ytd_order", "Q3", None) in checks_of(low)[0] and ("share", "Q3", None) in checks_of(low)[0]
    # the same in a year that is not twelve months long is the documented rule, not a fault
    odd = [dict(r, flags=[*r["flags"], "irregular_period"]) if r["fiscal_year_end"] == "2023-03-31" else r for r in low]
    assert {f for f in checks_of(odd)[0] if f[0] in ("ytd_order", "share")} == {
        ("ytd_order", "Q3", "irregular_period"), ("share", "Q3", "irregular_period")}
    # a printed quarter that is not the difference of the two years to date
    off = planted(small, "A2", basis="single", value=300 * M)
    assert ("printed_quarter", "H1", None) in checks_of(off)[0]
    # unless next year's report confirms the first quarter the half-year report implies (600 - 300 = 300)
    revised = [dict(r, value=300 * M) if (r["doc_id"], r["rel_year"], r["metric"], r["period"]) == ("B1", 1, "revenue", "Q1")
               else r for r in off]
    assert ("printed_quarter", "H1", "revised_within_year") in checks_of(revised)[0]
    # or the report before it was amended in between: then the later report stands on the amended figure
    amended = off + [dict(r, doc_id="A1Y", amendment=1, doc_type="150", filed_on="2022-10-01", value=300 * M)
                     for r in small if r["doc_id"] == "A1" and r["metric"] == "revenue"]
    assert ("printed_quarter", "H1", "amended_between") in checks_of(amended)[0]
    # a first quarter in thousands where the rest is in yen: its share of the year gives it away
    unit = planted(small, "A1", value=0.25 * M)
    assert ("share", "Q1", "restated_by_next_year") in checks_of(unit)[0]  # next year's report says 240: in ITS figures the share is sound
    alone = [r for r in unit if r["doc_id"] not in ("B1", "A1X")]
    assert ("share", "Q1", None) in checks_of(alone)[0]
    # a fall that next year's figures do not mend stays a finding, however much was restated
    assert ("ytd_order", "Q3", None) in checks_of(low)[0]
    mended = low + [dict(r, doc_id="B3", rel_year=1, value=880 * M, doc_period_end="2023-12-31",
                         doc_fiscal_year_end="2024-03-31", filed_on="2024-02-09")
                    for r in small if r["doc_id"] == "A3" and r["metric"] == "revenue"]
    assert ("ytd_order", "Q3", "restated_by_next_year") in checks_of(mended)[0]
    # two originals for one period, an amendment without its original, a document dated on a Sunday
    twice = small + [dict(r, doc_id="A3B") for r in small if r["doc_id"] == "A3"]
    assert ("two_originals", "Q3", None) in checks_of(twice)[0]
    orphan = [r for r in small if r["doc_id"] != "A2"]
    assert ("original_missing", "H1", None) in checks_of(orphan)[0]
    sunday = [dict(r, filed_on="2023-02-12") if r["doc_id"] == "A3" else r for r in small]
    assert ("weekend", "Q3", None) in checks_of(sunday)[0]


def test_where_a_report_gives_sales_but_no_operating_income_is_counted(small):
    without = [r for r in small if not (r["doc_id"] == "B1" and r["metric"] in ("operating_income", "operating_margin"))]
    got = iy.operating_income_matrix(without)
    assert got["by_cohort"]["2023"]["Q1"] == {"reports": 1, "with_operating_income": 0}
    assert got["by_standard"]["JGAAP 2023"] == {"reports": 2, "with_operating_income": 1}
    assert got["companies"]["9999"]["2023"] == "-+."


def test_the_full_year_rows_are_the_annual_panels_rows(small):
    fy = [r for r in small if r["period"] == "FY"]
    assert {r["doc_period"] for r in fy} == {"FY"}
    assert {(r["doc_id"], r["fiscal_year_end"], r["value"], r["rel_year"]) for r in fy} == {
        ("AR23", "2023-03-31", 1250 * M, 0), ("AR24", "2023-03-31", 1240 * M, 1), ("AR24", "2024-03-31", 1400 * M, 0)}
    r = one(fy, doc_id="AR23")
    assert (r["period_start"], r["period_end"], r["months"], r["doc_kind"], r["basis"]) == \
        ("2022-04-01", "2023-03-31", 12, "annual", "ytd")
    assert not any(r["metric"] == "employees" for r in small)


def test_information_points_are_the_days_the_reports_about_a_period_were_first_filed(small):
    points = iy.information_points(small)
    assert points[("9999", "2023-03-31")] == {"Q1": "2022-08-10", "H1": "2022-11-10", "Q3": "2023-02-10", "FY": "2023-06-28"}
    assert points[("9999", "2024-03-31")] == {"Q1": "2023-08-09", "H1": "2023-11-09", "FY": "2024-06-27"}
    assert iy.latest_period(small, "9999", "2023-03-31", "2022-08-09") is None
    assert iy.latest_period(small, "9999", "2023-03-31", "2022-12-01") == ("H1", "2022-11-10")
    assert iy.latest_period(small, "9999", "2023-03-31", "2023-03-15") == ("Q3", "2023-02-10")
    assert iy.latest_period(small, "9999", "2024-03-31", "2024-03-15") == ("H1", "2023-11-09")


def test_the_latest_stretch_on_its_own_is_reported_or_a_difference_of_what_was_known_that_day(small):
    key = lambda p, y="2023-03-31": ("9999", y, p, "revenue", "consolidated")  # noqa: E731
    s = iy.single(small, "2022-11-10")
    assert (s[key("Q1")]["value"], s[key("Q1")]["how"], s[key("Q1")]["single_months"]) == (250 * M, "same_as_ytd", 3)
    assert (s[key("H1")]["value"], s[key("H1")]["how"]) == (350 * M, "reported")
    s = iy.single(small, "2023-02-10")
    assert (s[key("Q3")]["value"], s[key("Q3")]["how"], s[key("Q3")]["minus_doc_id"]) == (300 * M, "difference", "A2")
    s = iy.single(small, "2023-03-01")  # the amendment moved the first half: the third quarter's three months move with it
    assert (s[key("Q3")]["value"], s[key("H1")]["value"]) == (310 * M, 340 * M)
    s = iy.single(small, "2023-07-01")
    assert (s[key("FY")]["value"], s[key("FY")]["single_months"], s[key("FY")]["how"]) == (350 * M, 3, "difference")
    # from 9 August the first quarter is next year's comparative, the first half still the old report's
    s = iy.single(small, "2023-08-09")
    assert s[key("H1")]["value"] == 340 * M and s[key("H1")]["how"] == "reported"
    # the second year has no third quarter held: the year's last stretch is six months
    s = iy.single(small, "2030-01-01")
    assert (s[key("FY", "2024-03-31")]["value"], s[key("FY", "2024-03-31")]["single_months"]) == (750 * M, 6)
    assert s[key("H1", "2024-03-31")] == {"value": 380 * M, "single_months": 3, "how": "difference", "doc_id": "B2",
                                          "filed_on": "2023-11-09", "minus_doc_id": "B1", "flags": []}
    assert not any(k[3] == "operating_margin" for k in s)


def test_a_difference_across_a_restated_and_an_unrestated_figure_says_so(small):
    # on 9 Aug 2023 last year's Q1 is the restated 240 (from B1); its Q3 is still the old report's 900, minus the amended H1
    known = iy.as_of(small, "2023-11-08")
    assert known[("9999", "2023-03-31", "Q1", "revenue", "ytd", "consolidated")]["doc_id"] == "B1"
    rows = [r for r in small if not (r["doc_id"] in ("A2", "A2X") and r["basis"] == "single")]
    s = iy.single(rows, "2023-11-08")
    h1 = s[("9999", "2023-03-31", "H1", "revenue", "consolidated")]
    assert (h1["value"], h1["how"], h1["flags"]) == (350 * M, "difference", ["mixed_vintage"])


def test_the_newest_view_says_what_changed_and_under_which_regime(small):
    panel = iy.build_panel(small)
    h1 = one(panel, fiscal_year_end="2023-03-31", period="H1", metric="revenue")
    assert (h1["ytd"], h1["first_ytd"], h1["first_filed_on"], h1["restated"], h1["n_reports"], h1["doc_id"]) == \
        (590 * M, 600 * M, "2022-11-10", 1, 3, "B2")
    assert h1["regime"] == "quarterly" and h1["single_how"] == "difference"
    q1 = one(panel, fiscal_year_end="2023-03-31", period="Q1", metric="revenue")
    assert (q1["ytd"], q1["doc_id"], q1["restated"]) == (240 * M, "B1", 1)


# -- the synthetic world, through the whole pipeline ----------------------------
@pytest.fixture(scope="module")
def made(tmp_path_factory):
    world = sy.generate()
    annual = sy.run(world, tmp_path_factory.mktemp("annual"))
    out = tmp_path_factory.mktemp("inyear")
    files = sy.run_in_year(world, out, annual)
    return world, annual, files, iy.read_csv(out / "facts.csv"), iy.read_csv(out / "panel.csv")


def test_synthetic_files_are_committed_as_generated_and_cannot_pass_for_data(made):
    _, annual, files, rows, _ = made
    out = ROOT / "data" / "inyear_synthetic"
    for name, text in files.items():
        assert (out / name).read_text(encoding="utf-8") == text, f"{name}: run `python -m pipeline.synthetic`"
    manifest = json.loads(files["manifest.json"])
    assert manifest["synthetic"] is True and "SYNTHETIC" in manifest["source"] and manifest["schema"] == iy.SCHEMA
    assert manifest["annual_panel"]["facts_sha256"] == json.loads(annual["manifest.json"])["files"]["facts.csv"]["sha256"]
    assert all(r["code"].startswith("0") and r["doc_id"].startswith("SY") for r in rows)
    assert manifest["unreadable"] == []


def test_the_in_year_reports_leave_the_annual_synthetic_world_as_it_was(made):
    _, annual, _, _, _ = made
    out = ROOT / "data" / "history_synthetic"
    for name in ("facts.csv", "panel.csv", "companies.csv"):
        assert (out / name).read_text(encoding="utf-8") == annual[name]


def test_every_number_the_synthetic_reports_state_arrives_under_its_period_basis_and_document(made):
    world, _, _, rows, _ = made
    got = {}
    for r in rows:
        got.setdefault((r["doc_id"], r["fiscal_year_end"], r["period"], r["metric"], r["basis"], r["source"],
                        r["standard"], r["scope"]), []).append(r["value"])
    truth = world["in_year"]["truth"]
    assert len(truth) > 10_000
    for t in truth:
        values = got.get((t["doc_id"], t["fiscal_year_end"], t["period"], t["metric"], t["basis"], t["source"],
                          t["standard"], t["scope"]))
        assert values and any(abs(v - round(t["value"] / M) * M) < 1 for v in values), t


def test_full_year_rows_equal_the_annual_panel_cell_for_cell(made):
    _, annual, _, rows, _ = made
    import csv
    theirs = {(r["doc_id"], r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"], r["element"],
               r["context"]): r for r in csv.DictReader(io.StringIO(annual["facts.csv"])) if r["metric"] in iy.METRICS}
    ours = [r for r in rows if r["period"] == "FY"]
    assert len(ours) == len(theirs) > 5_000
    for r in ours:
        t = theirs[(r["doc_id"], r["fiscal_year_end"], r["metric"], r["scope"], r["standard"], r["source"],
                    r["element"], r["context"])]
        assert float(t["value"]) == r["value"] and t["filed_on"] == r["filed_on"] and int(t["primary"]) == r["primary"]
    # and so "known on a day" for a full year is the annual panel's answer, on any day
    annual_rows = [dict(r, value=float(r["value"]), primary=int(r["primary"]), flags=r["flags"].split(";"))
                   for r in csv.DictReader(io.StringIO(annual["facts.csv"]))]
    for day in ("2019-07-01", "2022-12-31", "2026-12-01"):
        a = {k: v["value"] for k, v in pn.as_of(annual_rows, day).items() if k[2] in iy.METRICS}
        b = {(k[0], k[1], k[3], k[5]): v["value"] for k, v in iy.as_of(rows, day).items() if k[2] == "FY"}
        assert a == b


def test_the_year_to_date_grows_through_a_year_and_printed_quarters_equal_the_differences(made):
    _, _, _, rows, panel = made
    by = {(r["code"], r["fiscal_year_end"], r["period"], r["metric"]): r for r in panel}
    checked = 0
    for (code, fye, period, metric), r in by.items():
        before = by.get((code, fye, {"H1": "Q1", "Q3": "H1"}.get(period, ""), metric))
        if metric == "revenue" and before:
            assert before["ytd"] < r["ytd"], (code, fye, period)
            checked += 1
    assert checked > 500
    # a quarter the report prints itself against the difference of the two years to date as first filed
    first = {}
    for r in sorted((r for r in rows if r["rel_year"] == 0 and r["amendment"] == 0 and r["source"] == "statement"),
                    key=lambda r: r["filed_on"]):
        first.setdefault((r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["basis"]), r)
    compared = 0
    for (code, fye, period, metric, basis), r in first.items():
        earlier = first.get((code, fye, {"H1": "Q1", "Q3": "H1"}.get(period, ""), metric, "ytd"))
        now = first.get((code, fye, period, metric, "ytd"))
        if basis == "single" and earlier and now and metric != "operating_margin" and \
                (code, int(fye[:4]) + (fye[5:7] != "12" and 0), 0) is not None:
            if "unit_scaled" in r["flags"]:
                continue
            # rounded to millions three times over: two units is the most they can differ by
            assert abs(r["value"] - (now["value"] - earlier["value"])) <= 2 * M or \
                any((code, y, q) in sy.IN_YEAR_TRAPS for y in range(2015, 2028) for q in (1, 2, 3)), (code, fye, period, metric)
            compared += 1
    assert compared > 300


def test_synthetic_world_has_the_in_year_shapes_it_promises(made):
    world, _, files, rows, panel = made
    report = json.loads(files["run_report.json"])
    state = lambda code, fye: report["companies"][code]["years"][fye]  # noqa: E731
    # a third-quarter report that is in no list, and one listed without a CSV
    assert state("0103", "2022-08-31") == {"Q1": "held", "H1": "held", "Q3": "not_found", "FY": "held"}
    assert state("0302", "2020-03-31")["Q1"] == "no_csv"
    # the change of regime: no first or third quarter that begins on or after 1 April 2024
    assert state("0202", "2024-12-31") == {"Q1": "held", "H1": "held", "Q3": "not_filed_regime", "FY": "held"}
    assert state("0202", "2025-12-31") == {"Q1": "not_filed_regime", "H1": "held", "Q3": "not_filed_regime", "FY": "held"}
    kinds = {(r["doc_kind"], r["doc_type"]) for r in rows}
    assert kinds == {("quarterly", "140"), ("quarterly", "150"), ("half_year", "160"), ("half_year", "170"),
                     ("annual", "120"), ("annual", "130")}
    assert not any(r["doc_kind"] == "quarterly" and r["rel_year"] == 0 and r["period"] in ("Q1", "Q3")
                   and r["period_start"] >= "2024-10-01" for r in rows)
    regimes = {(r["code"], r["fiscal_year_end"]): r["regime"] for r in panel}
    assert regimes[("0202", "2023-12-31")] == "quarterly" and regimes[("0202", "2024-12-31")] == "half_year"
    # a moved year end: a nine-month year with a first quarter and a first half, no third quarter, all marked
    assert state("0205", "2022-12-31") == {"Q1": "held", "H1": "held", "FY": "held"}
    short = [r for r in rows if r["code"] == "0205" and r["fiscal_year_end"] == "2022-12-31"]
    assert short and all("irregular_period" in r["flags"] for r in short)
    before = [r for r in rows if r["code"] == "0205" and r["fiscal_year_end"] == "2022-03-31"]
    assert before and not any("irregular_period" in r["flags"] for r in before)  # the last regular year stays regular
    # listed part-way through a year: its first in-year report is not a first quarter
    assert state("0106", "2019-02-28")["Q1"] == "before_listing" and state("0106", "2019-02-28")["H1"] == "held"
    assert state("0605", "2020-03-31") == {"Q1": "before_listing", "H1": "before_listing", "Q3": "held", "FY": "held"}
    # amendments to a quarterly and to a half-year report, each changing the figure from its own day
    for code, fye, period in (("0202", "2023-12-31", "H1"), ("0401", "2025-03-31", "H1")):
        seen = sorted((r for r in rows if (r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["basis"],
                                           r["rel_year"], r["primary"]) == (code, fye, period, "revenue", "ytd", 0, 1)),
                      key=iy.vintage)
        assert [r["amendment"] for r in seen] == [0, 1] and seen[1]["value"] < seen[0]["value"]
        assert "restates_earlier" in seen[1]["flags"]
    # retail is strongly back-loaded: the last quarter carries about a third of the year
    shares = [r["single"] / by_fy for r in panel
              if r["code"].startswith("01") and r["period"] == "FY" and r["metric"] == "revenue" and r["single_months"] == 3
              and "irregular_period" not in r["flags"] and (by_fy := r["ytd"])]
    assert len(shares) > 30 and 0.29 < sum(shares) / len(shares) < 0.37
    # profit is not a floor: somewhere a year's operating income to date is above the full year's
    by = {(r["code"], r["fiscal_year_end"], r["period"]): r["ytd"] for r in panel if r["metric"] == "operating_income"}
    assert any(by.get((c, f, "FY"), 9e99) < v for (c, f, p), v in by.items() if p == "Q3")
    # the first-quarter comparatives carry a restatement before the annual report that restates
    q1 = sorted((r for r in rows if (r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["basis"], r["primary"])
                 == ("0301", "2023-03-31", "Q1", "revenue", "ytd", 1)), key=iy.vintage)
    assert [r["rel_year"] for r in q1] == [0, 1] and q1[1]["value"] == pytest.approx(q1[0]["value"] * 0.96, rel=1e-3)
    fy = [r for r in rows if (r["code"], r["fiscal_year_end"], r["period"], r["metric"], r["rel_year"], r["primary"])
          == ("0301", "2023-03-31", "FY", "revenue", 1, 1)]
    assert q1[1]["filed_on"] < min(r["filed_on"] for r in fy)


def test_the_in_year_archive_holds_in_year_reports_only_and_a_second_run_asks_for_nothing(made, tmp_path):
    world = made[0]
    both = {**world, "lists": {d: world["lists"].get(d, []) + world["in_year"]["lists"].get(d, [])
                               for d in {*world["lists"], *world["in_year"]["lists"]}},
            "zips": {**world["zips"], **world["in_year"]["zips"]}}
    archive = ar.Archive(tmp_path, keep=iy.keep)
    client = sy.FakeEdinet(both, tmp_path / ".cache")
    codes = [c.code for c in world["companies"]]
    quiet = lambda *a, **k: None  # noqa: E731
    ar.collect(client, archive, codes, 10.0, {3: 1}, world["universe"], log=quiet, doc_types=ed.IN_YEAR_REPORTS,
               weight=ar.in_year_weight)
    assert {r["doc_type"] for r in archive.index["filings"].values()} == set(ed.IN_YEAR_REPORTS)
    assert all(r["doc_id"].startswith("SYQ") for r in archive.index["filings"].values())
    asked = len(client.asked)
    ar.collect(client, archive, codes, 10.0, {3: 1}, world["universe"], log=quiet, doc_types=ed.IN_YEAR_REPORTS,
               weight=ar.in_year_weight)
    assert len(client.asked) - asked <= 3  # the last days of the window only: their lists can still grow
    census = iy.context_census(archive.filings())
    used = census["140"]["contexts"]
    assert used["CurrentYTDDuration"] + used["CurrentYTDDuration_NonConsolidatedMember"] == census["140"]["documents"]
    assert set(census["140"]["period_types"]) == {"Q1", "Q2", "Q3"}
    assert set(census["160"]["period_types"]) == {"Q2", "HY"}  # the quarterly form first, then its own
    assert {"CurrentYTDDuration", "InterimDuration"} <= set(census["160"]["contexts"])


def test_quarterly_filing_days_come_first_in_the_search(tmp_path):
    archive = ar.Archive(tmp_path)
    days = ar.days_to_scan(archive, dt.date(2026, 12, 1), 1.0, {3: 10}, ar.in_year_weight)
    first = {d.strftime("%m") for d in days[:30]}
    assert first <= {"08", "11", "02"}  # 35 to 46 days after June, September and December


def test_the_archive_command_for_in_year_reports_says_what_is_held_without_the_network(tmp_path, capsys):
    archive = ar.Archive(tmp_path, keep=iy.keep)
    archive.index["filings"] = {
        "A": {"code": "7203", "doc_id": "A", "doc_type": "140", "filing_date": "2023-08-04", "status": "held",
              "filer_name": "トヨタ自動車株式会社", "edinet_code": "E02144", "period_end": "2023-06-30"},
        "B": {"code": "7203", "doc_id": "B", "doc_type": "160", "filing_date": "2024-11-13", "status": "no_csv",
              "filer_name": "トヨタ自動車株式会社", "edinet_code": "E02144", "period_end": "2025-03-31"}}
    archive.save()
    assert ar.main(["--inyear", "--report", "--out", str(tmp_path)]) == 0
    out = capsys.readouterr().out
    assert "type 140 filed 2023: 1 held" in out and "type 160 filed 2024: 1 no_csv" in out
    assert "- 7203 B (2024-11-13, type 160): no_csv" in out


def test_reading_the_held_reports_again_keeps_the_index_and_asks_for_no_list(made, tmp_path):
    world = made[0]
    both = {**world, "lists": world["in_year"]["lists"], "zips": world["in_year"]["zips"]}
    codes = [c.code for c in world["companies"]][:3]
    archive = ar.Archive(tmp_path, keep=iy.keep)
    client = sy.FakeEdinet(both, tmp_path / ".cache")
    quiet = lambda *a, **k: None  # noqa: E731
    args = dict(log=quiet, doc_types=ed.IN_YEAR_REPORTS, weight=ar.in_year_weight)
    ar.collect(client, archive, codes, 10.0, {3: 1}, world["universe"], **args)
    held = {d for d, r in archive.index["filings"].items() if r["status"] == "held"}
    before = {d: archive.path(d).read_bytes() for d in held}
    assert len(held) > 50
    # a narrower filter: what is kept of a report changes, so every report has to be read again
    again = ar.Archive(tmp_path, keep=lambda f: iy.keep(f) and "Prior1" not in f.context)
    assert ar.mark_for_reparse(again) == len(held)
    asked = len(client.asked)
    ar.collect(client, again, codes, 10.0, {3: 1}, world["universe"], **args)
    new = client.asked[asked:]
    assert {d for d in new if d.startswith("SYQ")} == held             # each report once
    assert len([d for d in new if not d.startswith("SYQ")]) <= 3       # and no day of lists but the newest
    assert {d for d, r in again.index["filings"].items() if r["status"] == "held"} == held
    assert all(len(again.path(d).read_bytes()) < len(before[d]) for d in held)


def test_a_frozen_panel_changes_only_through_a_listed_deviation(made, tmp_path):
    out, code = tmp_path / "panel", tmp_path / "code"
    out.mkdir()
    code.mkdir()
    for name, text in made[2].items():
        (out / name).write_text(text, encoding="utf-8")
    for name in iy.PARSER_FILES:
        (code / name).write_text((ROOT / "pipeline" / name).read_text(encoding="utf-8"), encoding="utf-8")
    assert iy.frozen_problems(out, code) is None
    record = iy.freeze(out, "2026-12-24T18:00:00Z", "complete", code)
    assert set(record["parser"]) == set(iy.PARSER_FILES) and "facts.csv" in record["panel"]
    assert record["counts"]["companies"] == 44 and iy.frozen_problems(out, code) == []
    with pytest.raises(ValueError, match="listed deviation"):
        iy.freeze(out, "2026-12-25T00:00:00Z", "again", code)
    # a parser edit, even one that leaves today's panel as it is, shows
    (code / "inyear.py").write_text((code / "inyear.py").read_text(encoding="utf-8") + "# a fix\n", encoding="utf-8")
    assert iy.frozen_problems(out, code) == ["parser/inyear.py differs from the frozen state"]
    with pytest.raises(ValueError, match="full sentence"):
        iy.deviate(out, "2026-12-26T00:00:00Z", "fix", "THINKER", code)
    with pytest.raises(ValueError, match="who agreed"):
        iy.deviate(out, "2026-12-26T00:00:00Z", "The reader took a parent-only column for the group's.", "", code)
    done = iy.deviate(out, "2026-12-26T00:00:00Z", "The reader took a parent-only column for the group's.", "THINKER", code)
    assert done["deviations"][0]["changed"] == ["parser/inyear.py"] and done["deviations"][0]["n"] == 1
    assert iy.frozen_problems(out, code) == [] and done["parser"] != done["deviations"][0]["parser"]
    with pytest.raises(ValueError, match="nothing differs"):
        iy.deviate(out, "2026-12-27T00:00:00Z", "Nothing changed at all, but somebody asked for an entry.", "THINKER", code)
    # and a changed panel file shows as well
    (out / "facts.csv").write_text((out / "facts.csv").read_text(encoding="utf-8") + "x\n", encoding="utf-8")
    assert iy.frozen_problems(out, code) == ["panel/facts.csv differs from the frozen state"]


# -- shapes first met in the real files (each a fault of the first reader, kept as a fixture) -------
def test_a_moved_year_end_does_not_make_the_year_before_it_irregular():
    # the first quarter of a short year (April to December 2022) states last year's first quarter beside it;
    # last year ran its twelve months
    facts = report(quarterly(260, 20, prior=(250, 18)),
                   dei(start="2022-04-01", end="2022-12-31", period_end="2022-06-30", label="Q1",
                       PreviousFiscalYearStartDateDEI="2021-04-01", PreviousFiscalYearEndDateDEI="2022-03-31",
                       ComparativePeriodEndDateDEI="2021-06-30"))
    rows = iy.filing_rows("9999", facts, meta("SHORT1", "2022-08-10"), CFG)
    now, before = one(rows, metric="revenue", rel_year=0, source="statement"), one(rows, metric="revenue", rel_year=1, source="statement")
    assert "irregular_period" in now["flags"] and "irregular_period" not in before["flags"]
    assert (before["fiscal_year_end"], before["period"], before["months"]) == ("2022-03-31", "Q1", 3)
    # and through the whole panel: the regular year keeps its in-year reports usable
    earlier = ("9999", report(quarterly(250, 18), dei(start="2021-04-01", end="2022-03-31", period_end="2021-06-30", label="Q1")),
               meta("REG1", "2021-08-10"))
    built = iy.build_facts([earlier, ("9999", facts, meta("SHORT1", "2022-08-10"))], [])
    assert not any("irregular_period" in r["flags"] for r in built if r["fiscal_year_end"] == "2022-03-31")
    assert all("irregular_period" in r["flags"] for r in built if r["fiscal_year_end"] == "2022-12-31")
    # a comparative that covers another span than the report's own says so on its row
    odd = report(quarterly(260, 20, prior=(500, 40)),
                 dei(start="2022-04-01", end="2022-12-31", period_end="2022-06-30", label="Q1",
                     PreviousFiscalYearStartDateDEI="2021-04-01", PreviousFiscalYearEndDateDEI="2022-03-31",
                     ComparativePeriodEndDateDEI="2021-09-30"))
    before = one(iy.filing_rows("9999", odd, meta("SHORT1", "2022-08-10"), CFG), metric="revenue", rel_year=1, source="statement")
    assert (before["period"], before["doc_period"]) == ("H1", "Q1") and "comparative_span_differs" in before["flags"]


def test_a_quarter_column_that_repeats_the_nine_months_is_a_wrong_context_name_not_a_quarter():
    # as one electric utility's third quarter of the year to March 2023: nine-month sales tagged as the quarter's
    rows = [("jppfs_cor:OperatingRevenueELE", "CurrentYTDDuration", "2100"),
            ("jpcrp_cor:NetSalesSummaryOfBusinessResults", "CurrentYTDDuration", "2100"),
            ("jppfs_cor:NetSales", "CurrentQuarterDuration", "2100"),
            ("jppfs_cor:OperatingIncome", "CurrentYTDDuration", "90"),
            ("jppfs_cor:OperatingIncome", "CurrentQuarterDuration", "25")]
    got = iy.filing_rows("9999", report(rows, dei(period_end="2022-12-31", label="Q3")), meta("ELE", "2023-02-08"), CFG)
    assert not [r for r in got if r["basis"] == "single" and r["metric"] in ("revenue", "operating_margin")]
    assert one(got, metric="operating_income", basis="single")["value"] == 25 * M   # a real quarter column stays
    assert one(got, metric="revenue", basis="ytd", source="summary")["value"] == 2100 * M
    # a first quarter is its own year to date: nothing to drop there
    q1 = [("jppfs_cor:NetSales", "CurrentYTDDuration", "700"), ("jppfs_cor:NetSales", "CurrentQuarterDuration", "700")]
    got = iy.filing_rows("9999", report(q1, dei(period_end="2022-06-30", label="Q1")), meta("Q1", "2022-08-08"), CFG)
    assert {r["basis"] for r in got if r["metric"] == "revenue"} == {"ytd", "single"}


def test_statement_sales_shown_in_parts_do_not_pass_for_the_companys_sales():
    # as one drug maker's year to March 2024: product sales on one line, a licence transfer on a line of its
    # own, their sum in the summary table (and, at year end, in the annual statement's sales line)
    rows = [("jpcrp_cor:RevenueIFRSSummaryOfBusinessResults", "CurrentYTDDuration", "109"),
            ("jpigp_cor:RevenueIFRS", "CurrentYTDDuration", "84"),
            ("jpcrp040300-q1r_E00000-000:LicenseTransferProfitProfitIFRS", "CurrentYTDDuration", "25"),
            ("jpigp_cor:OperatingProfitLossIFRS", "CurrentYTDDuration", "46")]
    got = iy.filing_rows("9999", report(rows, dei(period_end="2023-06-30", start="2023-04-01", end="2024-03-31", label="Q1"),
                                        standard="IFRS"), meta("PARTS", "2023-08-09"), CFG)
    sales = [r for r in got if r["metric"] == "revenue"]
    assert [(r["source"], r["value"], r["primary"]) for r in sales] == [("summary", 109 * M, 1)]
    assert "statement_sales_in_parts" in sales[0]["flags"]
    margin = one(got, metric="operating_margin")
    assert margin["value"] == pytest.approx(46 / 109) and "margin_on_table_revenue" in margin["flags"]
    assert not any("statement_summary_differ" in r["flags"] for r in got)
    # where a statement line does give the table's total, that line is the statement's sales (round 1's rule)
    rows[2] = ("jpcrp040300-q1r_E00000-000:TotalRevenueIFRS", "CurrentYTDDuration", "109")
    got = iy.filing_rows("9999", report(rows, dei(period_end="2023-06-30", start="2023-04-01", end="2024-03-31", label="Q1"),
                                        standard="IFRS"), meta("TOTAL", "2023-08-09"), CFG)
    assert one(got, metric="revenue", source="statement")["value"] == 109 * M


def test_a_small_revision_inside_the_year_is_explained_when_next_years_report_confirms_it(small):
    # the half-year report prints a quarter of 352.4 where 600 - 250 = 350: it stands on a first quarter of
    # 247.6, and next year's first-quarter report states exactly that (a change of under 1%)
    rows = planted(small, "A2", basis="single", value=352.4 * M)
    rows = [dict(r, value=247.6 * M) if (r["doc_id"], r["rel_year"], r["metric"], r["period"]) == ("B1", 1, "revenue", "Q1")
            else r for r in rows]
    assert ("printed_quarter", "H1", "revised_within_year") in checks_of(rows)[0]
    other = [dict(r, value=249.9 * M) if (r["doc_id"], r["rel_year"], r["metric"], r["period"]) == ("B1", 1, "revenue", "Q1")
             else r for r in planted(small, "A2", basis="single", value=357 * M)]
    assert ("printed_quarter", "H1", None) in checks_of(other)[0]


def test_reports_of_one_year_that_name_two_year_ends_are_one_year_under_the_later_name():
    # as a furniture chain in 2022: the first quarter still names 20 February 2023, the half-year report 31 March 2023
    q1 = report(quarterly(200, 30), dei(start="2022-02-21", end="2023-02-20", period_end="2022-05-20", label="Q1"))
    h1 = report(quarterly(420, 60), dei(start="2022-02-21", end="2023-03-31", period_end="2022-08-20", label="Q2"))
    nxt = report(quarterly(210, 30, prior=(200, 30)),
                 dei(start="2023-04-01", end="2024-03-31", period_end="2023-06-30", label="Q1",
                     PreviousFiscalYearStartDateDEI="2022-02-21", PreviousFiscalYearEndDateDEI="2023-03-31",
                     ComparativePeriodEndDateDEI="2022-05-20"))
    annual = [annual_row("9999", "2023-03-31", "revenue", 950 * M, "AR", "2023-06-23", months=13, flags=["irregular_period"])]
    rows = iy.build_facts([("9999", q1, meta("N1", "2022-07-01")), ("9999", h1, meta("N2", "2022-09-30")),
                           ("9999", nxt, meta("N3", "2023-08-08"))], annual)
    year = [r for r in rows if r["fiscal_year_end"] == "2023-03-31"]
    assert {r["period"] for r in year} == {"Q1", "H1", "FY"} and not [r for r in rows if r["fiscal_year_end"] == "2023-02-20"]
    assert all("irregular_period" in r["flags"] for r in year)
    first = one(rows, doc_id="N1", metric="revenue", source="statement")
    assert "fye_moved_during_year" in first["flags"] and first["doc_fiscal_year_end"] == "2023-03-31"
    assert first["value"] == 200 * M and first["filed_on"] == "2022-07-01"          # no value and no day moved
    universe = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {"9999": {"name_en": "N", "name_ja": "N"}}}}}
    got = iy.coverage(rows, {"filings": {}}, universe, dt.date(2023, 9, 1), 3.0)["companies"]["9999"]["years"]
    assert set(got) == {"2023-03-31", "2024-03-31"} and got["2023-03-31"]["Q1"] == got["2023-03-31"]["H1"] == "held"
    # the year after it is regular, and its comparative says which year it is about
    assert not any("irregular_period" in r["flags"] for r in rows if r["fiscal_year_end"] == "2024-03-31")


def test_a_company_that_stopped_filing_is_not_said_to_have_reports_missing(small):
    universe = {"sectors": {"s": {"name_en": "S", "name_ja": "S", "companies": {"9999": {"name_en": "N", "name_ja": "N"}}}}}
    # the last document is of June 2024; by December 2025 that is a company that has left
    got = iy.coverage(small, {"filings": {}}, universe, dt.date(2025, 12, 1), 5.0)
    assert got["companies"]["9999"]["years"]["2024-03-31"] == {"Q1": "held", "H1": "held", "Q3": "not_found", "FY": "held"}
    assert "2025-03-31" not in got["companies"]["9999"]["years"]          # and no later year is made up for it
    # in September 2024 the same silence is three months old: a report that should be there and is not
    soon = iy.coverage(small, {"filings": {}}, universe, dt.date(2024, 12, 1), 5.0)["companies"]["9999"]["years"]
    assert soon["2025-03-31"] == {"Q1": "not_filed_regime", "H1": "not_found", "Q3": "not_filed_regime", "FY": "not_due"}
    gone = [r for r in small if r["doc_id"] not in ("AR24",)]
    left = iy.coverage(gone, {"filings": {}}, universe, dt.date(2025, 12, 1), 5.0)["companies"]["9999"]["years"]
    assert left["2024-03-31"]["FY"] == "after_last_filing" and left["2024-03-31"]["Q3"] == "after_last_filing"


def test_a_list_entry_without_a_securities_code_is_taken_by_its_filer_and_nobody_elses_ever(tmp_path):
    day = dt.date(2019, 1, 11)
    entry = lambda doc, sec, filer: {"docID": doc, "secCode": sec, "edinetCode": filer, "filerName": "SYNTHETIC",  # noqa: E731
                                     "docTypeCode": "140", "submitDateTime": f"{day} 15:00", "periodStart": "2018-09-01",
                                     "periodEnd": "2018-11-30", "csvFlag": "1", "withdrawalStatus": "0"}

    class Lists:
        today, cache, key = dt.date(2019, 1, 20), tmp_path / "c", "SYNTHETIC"

        def documents(self, d):
            return [entry("A", "99990", "E00001"), entry("B", None, "E00001"), entry("C", "", "E00002"),
                    entry("D", "12340", "E00001"), entry("E", None, "E77777")] if d == day else []

    quiet = lambda *a, **k: None  # noqa: E731
    plain = ar.Archive(tmp_path / "plain", keep=iy.keep)
    ar.discover(Lists(), plain, ["9999"], 0.1, {3: 1}, log=quiet, doc_types=ed.IN_YEAR_REPORTS)
    assert set(plain.index["filings"]) == {"A"}
    both = ar.Archive(tmp_path / "both", keep=iy.keep)
    ar.discover(Lists(), both, ["9999"], 0.1, {3: 1}, log=quiet, doc_types=ed.IN_YEAR_REPORTS,
                filers={"E00001": "9999", "E00002": "9999"})
    assert set(both.index["filings"]) == {"A", "B", "C"}                 # D carries another company's code, E another filer
    assert both.index["filings"]["B"]["matched_by"] == "edinet_code" and "matched_by" not in both.index["filings"]["A"]
    # switching it on later walks the days again, once
    ar.discover(Lists(), plain, ["9999"], 0.1, {3: 1}, log=quiet, doc_types=ed.IN_YEAR_REPORTS, filers={"E00001": "9999"})
    assert set(plain.index["filings"]) == {"A", "B"}
