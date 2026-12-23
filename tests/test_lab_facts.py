"""lab/facts.py: what a forecaster may see on a given day, on documents small enough to read."""
import datetime as dt
import math

import pytest

from lab import facts as fx
from lab.facts import AMENDMENT, ANNUAL, OPERATING_INCOME, REVENUE, Document, Facts, add_value

D = dt.date


def report(doc_id, code, year, filed, revenue, income=None, standard="JGAAP", doc_type=ANNUAL, month=3, scope="consolidated"):
    """An annual report for the year ending in `month` of `year`: `revenue` lists that year first, then earlier ones."""
    end = lambda y: D(y, month, 31 if month in (3, 12, 8) else 28)      # noqa: E731
    document = Document(doc_id, code, doc_type, filed, end(year))
    for back, value in enumerate(revenue):
        if value is not None:
            add_value(document, REVENUE, end(year - back), standard, scope, value, from_statement=back <= 1)
    for back, value in enumerate(income or []):
        if value is not None:
            add_value(document, OPERATING_INCOME, end(year - back), standard, scope, value)
    return document


def panel(*documents, sector=None):
    return Facts(documents, sector or {d.code: "s" for d in documents})


def test_cohort_is_the_japanese_fiscal_year():
    assert fx.cohort_of(D(2026, 3, 31)) == 2025 and fx.cohort_of(D(2026, 2, 28)) == 2025
    assert fx.cohort_of(D(2025, 12, 31)) == 2025 and fx.cohort_of(D(2025, 4, 30)) == 2025 and fx.cohort_of(D(2025, 8, 31)) == 2025


def test_growth_is_measured_inside_one_document_and_a_restatement_stays_in_its_time():
    first = report("A", "0001", 2018, D(2018, 6, 20), [110, 100, 90], [11, 9])
    # The 2019 report restates 2018 from 110 to 88 (a business was sold) and reports 96.8 for 2019: growth 10%.
    second = report("B", "0001", 2019, D(2019, 6, 21), [96.8, 88, 80, 72], [9.68, 8.8])
    facts = panel(first, second)
    before = facts.as_of(D(2019, 6, 20))
    assert [round(o.value, 6) for o in before.growth_history("0001")] == [round(math.log(100 / 90), 6), round(math.log(1.1), 6)]
    assert before.revenue_known("0001", D(2018, 3, 31)) == (110, "A")
    after = facts.as_of(D(2019, 6, 21))
    # Every year now comes from the newest document that holds it and the year before: one basis, no fake fall of 20%.
    assert [round(math.exp(o.value), 6) for o in after.growth_history("0001")] == [round(80 / 72, 6), 1.1, 1.1]
    assert [o.doc_id for o in after.growth_history("0001")] == ["B", "B", "B"]
    assert after.revenue_known("0001", D(2018, 3, 31)) == (88, "B")
    assert [round(o.value, 6) for o in after.margin_history("0001")] == [0.09, 0.1, 0.1]      # 2017 is only in the old report
    assert [round(o.value, 6) for o in before.margin_history("0001")] == [0.09, 0.1]


def test_the_truth_is_the_first_report_and_an_amendment_is_not():
    first = report("A", "0001", 2018, D(2018, 6, 20), [110, 100, 90], [11, 9])
    second = report("B", "0001", 2019, D(2019, 6, 21), [121, 110, 100, 90], [12.1, 11])
    amended = report("C", "0001", 2019, D(2019, 6, 21), [500, 110, 100, 90], [12.1, 11], doc_type=AMENDMENT)
    third = report("E", "0001", 2020, D(2020, 6, 19), [133.1, 121, 100, 100], [14.641, 12.1])
    facts = panel(first, second, amended, third)
    value, document = fx.truth(facts, "0001", D(2018, 3, 31), "G", 1)
    assert document.doc_id == "B" and value == pytest.approx(math.log(1.1))
    # ... while a forecaster on that day already sees the amendment filed with it.
    assert facts.as_of(D(2019, 6, 21)).revenue_known("0001", D(2019, 3, 31)) == (500, "C")
    assert facts.as_of(D(2019, 6, 20)).revenue_known("0001", D(2019, 3, 31)) is None
    # Two years ahead: both ends from the 2020 report (133.1 / 100), not from what 2018 looked like at the origin.
    value, document = fx.truth(facts, "0001", D(2018, 3, 31), "G", 2)
    assert document.doc_id == "E" and value == pytest.approx(math.log(1.331))
    assert fx.truth(facts, "0001", D(2018, 3, 31), "M", 2)[0] == pytest.approx(0.11)
    assert fx.truth(facts, "0001", D(2018, 3, 31), "P", 1, revenue_at_origin=110)[0] == pytest.approx(0.11)
    assert fx.truth(facts, "0001", D(2020, 3, 31), "G", 1) == fx.NO_REPORT
    assert fx.truth(facts, "0001", D(2019, 3, 31), "G", 2) == fx.NO_REPORT


def test_pairs_that_cannot_be_compared_are_no_observation():
    # Japanese GAAP across the first year that starts on or after 1 April 2021: not growth, under IFRS it is.
    jgaap = report("A", "0001", 2023, D(2023, 6, 20), [130, 120, 100, 95, 90])
    ifrs = report("B", "0002", 2023, D(2023, 6, 20), [130, 120, 100, 95, 90], standard="IFRS")
    facts = panel(jgaap, ifrs)
    assert [o.year_end.year for o in facts.growth_history("0001")] == [2020, 2021, 2023]
    assert [o.year_end.year for o in facts.growth_history("0002")] == [2020, 2021, 2022, 2023]
    # A December year end meets the rule a year later than a March one: its first year from April 2021 is calendar 2022.
    december = report("C", "0003", 2023, D(2024, 3, 20), [130, 120, 100, 95, 90], month=12)
    assert [o.year_end.year for o in panel(december).growth_history("0003")] == [2020, 2021, 2023]
    assert fx.truth(Facts([report("X", "0001", 2021, D(2021, 6, 1), [100, 95]), report("Y", "0001", 2022, D(2022, 6, 1), [120, 100])],
                          {"0001": "s"}), "0001", D(2021, 3, 31), "G", 1) == fx.NOT_COMPARABLE
    # A year that is not twelve months, a missing year, and revenue that is not positive.
    short = report("S", "0004", 2019, D(2019, 6, 20), [100, 90, 80])
    short.values[(REVENUE, D(2018, 3, 31), "JGAAP", "consolidated")] = fx.Value(90, 9, True)
    assert panel(short).growth_history("0004") == []
    gap = report("G", "0005", 2019, D(2019, 6, 20), [100, None, 80, 70])
    assert [o.year_end.year for o in panel(gap).growth_history("0005")] == [2017]
    assert panel(report("N", "0006", 2019, D(2019, 6, 20), [100, 0, 80])).growth_history("0006") == []
    assert panel(report("M", "0007", 2019, D(2019, 6, 20), [100, 90])).margin_history("0007") == []     # no operating income: no margin


def test_a_move_to_ifrs_never_pairs_two_standards():
    old = report("A", "0001", 2018, D(2018, 6, 20), [100, 90, 80])
    new = report("B", "0001", 2019, D(2019, 6, 20), [150, 140], standard="IFRS")
    add_value(new, REVENUE, D(2017, 3, 31), "JGAAP", "consolidated", 90, from_statement=False)
    history = panel(old, new).growth_history("0001")
    assert [(o.year_end.year, o.standard, round(math.exp(o.value), 4)) for o in history] == [
        (2017, "JGAAP", 1.125), (2018, "JGAAP", round(100 / 90, 4)), (2019, "IFRS", round(150 / 140, 4))]


def test_consolidated_figures_win_and_statements_win_over_the_summary():
    document = report("A", "0001", 2019, D(2019, 6, 20), [100, 90])
    add_value(document, REVENUE, D(2019, 3, 31), "JGAAP", "nonconsolidated", 40)
    add_value(document, REVENUE, D(2018, 3, 31), "JGAAP", "nonconsolidated", 20)
    assert math.exp(panel(document).growth_history("0001")[0].value) == pytest.approx(100 / 90)
    add_value(document, REVENUE, D(2019, 3, 31), "JGAAP", "consolidated", 999, from_statement=False)      # the summary does not overwrite
    assert document.get(REVENUE, D(2019, 3, 31), "JGAAP", "consolidated").value == 100


def test_reading_the_pipelines_files(tmp_path):
    (tmp_path / "companies.csv").write_text("code,sector,name_en\n0001,retail,Synthetic One\n", encoding="utf-8")
    header = ("code,fiscal_year_end,metric,value,unit,scope,standard,doc_id,doc_type,filed_on,doc_fiscal_year_end,rel_year,"
              "source,element,context,period_months,flags\n")
    rows = [
        "0001,2019-03-31,revenue,100,JPY,consolidated,JGAAP,S1,120,2019-06-20,2019-03-31,0,summary,e,c,12,",
        "0001,2019-03-31,revenue,101,JPY,consolidated,JGAAP,S1,120,2019-06-20,2019-03-31,0,statement,e,c,12,",
        "0001,2018-03-31,revenue,90,JPY,consolidated,JGAAP,S1,120,2019-06-20,2019-03-31,1,summary,e,c,12,",
        "0001,2019-03-31,operating_income,10.1,JPY,consolidated,JGAAP,S1,120,2019-06-20,2019-03-31,0,statement,e,c,12,",
        "0001,2019-03-31,employees,7,persons,consolidated,JGAAP,S1,120,2019-06-20,2019-03-31,0,summary,e,c,,",
    ]
    (tmp_path / "facts.csv").write_text(header + "\n".join(rows) + "\n", encoding="utf-8")
    (tmp_path / "manifest.json").write_text('{"synthetic": true}', encoding="utf-8")
    facts = fx.read(tmp_path)
    assert facts.synthetic and facts.codes == ["0001"] and facts.sector_of("0001") == "retail"
    assert math.exp(facts.growth_history("0001")[0].value) == pytest.approx(101 / 90)
    assert facts.margin_history("0001")[0].value == pytest.approx(0.1)
    assert facts.first_report("0001", D(2019, 3, 31)).doc_id == "S1"
