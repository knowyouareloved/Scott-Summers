"""Rules that must hold for ANY filing, tried on many made-up ones
(hypothesis). Every filing here is SYNTHETIC."""
import random

from hypothesis import example, given, settings
from hypothesis import strategies as st

from pipeline import build, notes
from pipeline import facts as fs
from pipeline import parse as ps

settings.register_profile("ci", deadline=None)
settings.load_profile("ci")

CFG = ps.load_elements()
F = ps.Fact
NOW, FLOW = "CurrentYearInstant", "CurrentYearDuration"
yen = st.integers(min_value=1, max_value=10**8).map(lambda n: n * 1_000_000)
big = st.integers(min_value=1_000, max_value=10**8)      # printed with a comma

# lines of a plain Japanese GAAP balance sheet: do they belong in debt?
DEBT = ["ShortTermLoansPayable", "CommercialPapersLiabilities", "CurrentPortionOfBonds",
        "CurrentPortionOfLongTermLoansPayable", "LongTermLoansPayable", "BondsPayable",
        "LeaseObligationsCL", "LeaseObligationsNCL"]
NOT_DEBT = ["NotesAndAccountsPayableTrade", "NetDefinedBenefitLiability", "AssetRetirementObligationsNCL",
            "ContractLiabilities", "DeferredTaxLiabilities", "OtherCL", "Liabilities", "NetAssets",
            "BondIssuanceCostDA", "OperatingLoansCA", "ShortTermLoansReceivable", "LongTermLoansReceivable"]


def fact(element, context, value, unit="円"):
    return F("jppfs_cor:" + element, context, unit, str(value))


@st.composite
def balance_sheet(draw):
    debt = draw(st.dictionaries(st.sampled_from(DEBT), yen))
    other = draw(st.dictionaries(st.sampled_from(NOT_DEBT), yen))
    return debt, other


@given(balance_sheet())
def test_debt_is_every_debt_line_once_and_nothing_else(sheet):
    debt, other = sheet
    p = ps.parse_facts([fact(e, NOW, v) for e, v in {**debt, **other}.items()], CFG)
    assert p.financials["total_debt"] == (sum(debt.values()) if debt else None)
    assert not {"debt_unmapped_line", "debt_incomplete"} & set(p.flags)


@settings(max_examples=60)
@given(balance_sheet(), st.randoms(use_true_random=False), st.lists(st.tuples(
    st.sampled_from([*DEBT, *NOT_DEBT, "NetSales", "OperatingIncome", "CashAndCashEquivalents"]),
    st.sampled_from([NOW + "_NonConsolidatedMember", FLOW + "_NonConsolidatedMember", "Prior2YearInstant",
                     "Prior2YearDuration", NOW + "_jpcrp030000-asr_E9-000RetailReportableSegmentMember",
                     FLOW + "_ReconcilingItemsMember", "InterimInstant"]), yen)))
def test_other_years_other_scopes_and_the_order_of_lines_change_nothing(sheet, rnd: random.Random, noise):
    """The wrong context is the easiest mistake to make in XBRL."""
    core = [fact(e, NOW, v) for e, v in {**sheet[0], **sheet[1]}.items()]
    core += [fact("NetSales", FLOW, 7_000_000), fact("CashAndCashEquivalents", NOW, 3_000_000)]
    before = ps.parse_facts(core, CFG)
    mixed = core + [fact(*n) for n in noise]
    rnd.shuffle(mixed)
    after = ps.parse_facts(mixed, CFG)
    assert after.financials == before.financials and after.provenance == before.provenance


@given(balance_sheet())
def test_units_do_not_matter(sheet):
    lines = {**sheet[0], **sheet[1]}
    in_yen = ps.parse_facts([fact(e, NOW, v) for e, v in lines.items()], CFG)
    for unit, scale in (("千円", 1_000), ("百万円", 1_000_000)):
        scaled = ps.parse_facts([fact(e, NOW, f"{v // scale:,}", unit) for e, v in lines.items()], CFG)
        assert scaled.financials == in_yen.financials


@given(yen, st.sampled_from(["NonRecourseLongTermLoansPayable", "SubordinatedBondsPayableNCL",
                             "PerpetualInterestBearingLiabilitiesNCLIFRS", "HybridLongTermDebtNCLIFRS"]), yen)
def test_a_debt_line_nobody_mapped_is_never_silent(known, name, unknown):
    """The NTT mistake: a line under a name of its own must be counted, or
    flagged, or stop us from giving a number. It may never pass quietly."""
    p = ps.parse_facts([fact("LongTermLoansPayable", NOW, known),
                        F("jpcrp030000-asr_E9-000:" + name, NOW, "円", str(unknown))], CFG)
    total = p.financials["total_debt"]
    if total != known + unknown:
        assert "debt_unmapped_line" in p.flags
        assert total is None or unknown <= 0.0101 * (known + unknown)


# -- numbers glued together in notes --------------------------------------------
def table(rows, unit="単位：百万円"):
    return (f"({unit}) 前連結会計年度(2025年３月31日)当連結会計年度(2026年３月31日)" +
            "".join(f"{label}{a:,}{b:,}" for label, a, b in rows))


@given(big, big, big, big)
def test_glued_numbers_come_apart_again(a, b, c, d):
    text = table([("リース負債（流動）", a, b), ("リース負債（非流動）", c, d), ("合計", a + c, b + d)])
    rows = ["リース負債（流動）", "リース負債（非流動）"]
    assert [v for _, v in notes.table_rows(text, rows)] == [b * 10**6, d * 10**6]
    assert [v for _, v in notes.table_rows(text, rows, column=0)] == [a * 10**6, c * 10**6]
    assert notes.has_total(text, (b + d) * 10**6)
    assert not notes.has_total(text, (b + d + 3) * 10**6)


@given(st.integers(0, 10**8), st.integers(0, 10**8), st.sampled_from(["", "－", "1.25－", "2027年９月", "合計"]))
def test_a_row_is_read_right_or_refused(a, b, after):
    """Below 1,000 there is no comma to split at. Then: no answer."""
    got = notes.table_rows(table([("リース負債", a, b)]) + after, ["リース負債"])
    assert got == (None if a < 1_000 or b < 1_000 else [("リース負債", b * 10**6)])


def test_a_table_is_refused_when_its_layout_is_not_the_expected_one():
    good = table([("リース負債", 1_000, 2_000)])
    assert notes.table_rows(good, ["リース負債"]) == [("リース負債", 2_000 * 10**6)]
    swapped = good.replace("前連結", "X").replace("当連結", "前連結").replace("X", "当連結")
    assert notes.table_rows(swapped, ["リース負債"]) is None                       # this year comes first
    assert notes.table_rows(good.replace("百万円", "千円"), ["リース負債"]) is None  # another unit
    assert notes.table_rows(good + "リース負債3,0004,000", ["リース負債"]) is None    # which of the two?
    assert notes.table_rows(good, ["リース負債", "社債"]) is None                    # half an answer


# -- storage and splits -----------------------------------------------------------
@given(st.lists(st.tuples(st.sampled_from(["jppfs_cor:NetSales", "x:Y"]), st.sampled_from([NOW, FLOW]),
                          st.text(st.characters(exclude_categories=["Cs"]), max_size=12))))
@example([("x:Y", NOW, "NAN"), ("x:Y", FLOW, "1_000")])
def test_facts_survive_being_written_down(rows):
    facts = [F(e, c, "円", v) for e, c, v in rows]
    back = fs.from_tsv(fs.to_tsv(facts))
    assert fs.to_tsv(back) == fs.to_tsv(facts)
    assert {(f.element, f.context, f.number()) for f in back} == {(f.element, f.context, f.number()) for f in facts}


@given(st.lists(st.tuples(st.dates(), st.sampled_from([0.1, 0.5, 2.0, 3.0, 4.0])), max_size=5), st.dates())
def test_splits_count_once_and_only_after_the_year_end(splits, year_end):
    quote = {"splits": [[d.isoformat(), r] for d, r in splits]}
    want = 1.0
    for d, r in splits:
        want *= r if d > year_end else 1
    assert abs(build.split_factor(quote, year_end.isoformat()) - want) < 1e-9 * want
