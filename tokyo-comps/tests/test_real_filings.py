"""The 24 real filings, checked against what the companies themselves say.

The XBRL lines we add up and the sentence in the management commentary are two
independent statements of the same number. Each row below quotes that sentence
or table; the test finds the quote in the committed filing (so nobody can type
in a convenient number) and compares it with ours."""
from pathlib import Path

import pytest

from pipeline import facts as fs
from pipeline import parse as ps
from tests.reviewed import DOCS, LEFT_OUT, alarms, reviewed

ROOT = Path(__file__).resolve().parents[1]
STORE = fs.FactStore(ROOT / "data" / "facts")
CFG = ps.load_elements()
BN, MN = 1e9, 1e6


@pytest.fixture(scope="module")
def parsed():
    return {code: ps.parse_facts(STORE.get(code).facts, CFG, code, STORE.get(code).complete)
            for code in STORE.manifest}


# code, field, yen the company states, tolerance, words of the filing that say so
STATED = [
    ("3382", "total_debt", 2_274_466 * MN, 2 * MN, "借入金、社債及びリース債務を含む有利子負債の残高は2,274,466百万円"),
    ("6752", "total_debt", 1603.2 * BN, .1 * BN, "有利子負債は1兆6,032億円となり"),
    ("9433", "total_debt", 5_375_351 * MN, 2 * MN, "借入金等を含む有利子負債の残高は5,375,351百万円"),
    ("6503", "total_debt", 363.2 * BN, .1 * BN, "社債、借入金及びリース負債残高は3,632億円"),
    ("8031", "total_debt", 5707.7 * BN, .1 * BN, "長短債務合計48,41357,077"),
    # ours leaves out ¥0.3bn of other interest-bearing payables that Mazda counts
    ("7261", "total_debt", 850.1 * BN, .3 * BN, "8,501億円"),
    ("9434", "total_debt", (1_956_418 + 4_528_164) * MN, 2 * MN, "合計4,315,628 4,528,164"),
    ("7270", "lease_liabilities", (54_509 + 111_473) * MN, 0, "リース負債（非流動）98,117111,473"),
    ("8002", "lease_liabilities", 246_374 * MN, 0, "合計241,744246,374"),
    ("7269", "lease_liabilities", 39_424 * MN, 0, "帳簿価額32,53939,424"),   # a different note from the one we read
]


@pytest.mark.parametrize("code,field,stated,tolerance,words", STATED, ids=[f"{r[0]}-{r[1]}" for r in STATED])
def test_our_number_is_the_one_the_company_states(parsed, code, field, stated, tolerance, words):
    if STORE.manifest[code]["scope"] == "keyword":
        assert any(words in f.raw for f in STORE.get(code).facts), "the filing doesn't say this"
    elif not any(words in f.raw for f in STORE.get(code).facts):
        pytest.skip("a newer filing: this sentence belongs to the December 2026 one")
    ours = {**parsed[code].financials, **parsed[code].bridge}[field]
    assert ours == pytest.approx(stated, abs=max(tolerance, 1))


def test_depreciation_equals_the_segment_note_for_japanese_gaap(parsed):
    """Two places in a Japanese GAAP filing give group depreciation: the
    cash-flow statement and the segment note."""
    checked = 0
    for code in reviewed(STORE):
        p = parsed[code]
        note = ps.FactIndex(STORE.get(code).facts).get("jpcrp_cor:DepreciationSegmentInformation", ["CurrentYearDuration"])
        if p.accounting != "JGAAP" or note is None:
            continue
        added = p.bridge["goodwill_amortization"] if "goodwill_amortization_added" in p.flags else 0
        assert p.financials["d_and_a"] - added == note, code
        checked += 1
    assert checked == 6 or len(reviewed(STORE)) < len(DOCS)


def test_every_number_is_the_sum_of_its_sources(parsed):
    for code, p in parsed.items():
        blocks = {"financials": p.financials, "bridge": p.bridge, "one_offs": p.one_offs, "per_share": p.per_share,
                  "captive_finance": {k: v for k, v in (p.captive_finance or {}).items() if k not in ("segment", "member")}}
        for block, values in blocks.items():
            for key, value in values.items():
                if value is None or key == "dilution":
                    continue
                src = p.sources.get(f"{block}.{key}")
                if key == "non_controlling_interests" and src is None:
                    assert "nci_assumed_zero" in p.flags
                    continue
                assert src, (code, block, key)
                assert sum(s["sign"] * s["value"] for s in src) == value, (code, block, key)


def test_sources_exist_in_the_filing_with_that_value(parsed):
    for code, p in parsed.items():
        facts = {}
        for f in STORE.get(code).facts:
            facts.setdefault((f.element, f.context), []).append(f)
        for key, src in p.sources.items():
            for s in src:
                held = facts[s["element"], s["context"]]
                if "row" not in s:
                    assert s["value"] in [f.number() for f in held], (code, key)


def test_only_group_figures_reach_the_core(parsed):
    """No parent-only and no single-segment figure among the core numbers."""
    for code, p in parsed.items():
        for key, src in p.sources.items():
            if not key.startswith("financials.") or key == "financials.shares_outstanding":
                continue
            for s in src if "parent_only_accounts" not in p.flags else []:
                assert s["context"] in ("CurrentYearDuration", "CurrentYearInstant") or "shares x" in s.get("row", ""), \
                    (code, key, s)


def test_nothing_that_looks_like_debt_is_left_over(parsed):
    for code in reviewed(STORE):
        assert not {"debt_unmapped_line", "debt_incomplete", "debt_possible_double_count", "debt_alias_skipped",
                    "facts_conflict"} & alarms(code, parsed[code].flags), code


def test_the_line_left_out_on_purpose_is_the_only_one(monkeypatch):
    real, seen = ps.unmapped_debt, set()

    def watched(*args, **kwargs):
        lines = real(*args, **kwargs)
        seen.update(line.element.split(":", 1)[-1] for line in lines)
        return lines

    monkeypatch.setattr(ps, "unmapped_debt", watched)
    for code in set(LEFT_OUT) & set(reviewed(STORE)):
        seen.clear()
        ps.parse_facts(STORE.get(code).facts, CFG, code, STORE.get(code).complete)
        assert seen <= {LEFT_OUT[code]}, code


def only_for(code):
    if code not in reviewed(STORE):
        pytest.skip("a newer filing: these amounts belong to the one of December 2026")


def test_seven_and_i_ebitda_is_its_own_ebitda(parsed):
    only_for("3382")
    # 422,993 + 382,009 + 137,890: operating income + depreciation + goodwill
    p = parsed["3382"]
    assert p.financials["ebitda"] == 942_892 * MN
    assert p.bridge["operating_lease_liabilities"] == 1_519_314 * MN     # US rent, still above EBITDA
    assert p.financials["revenue"] == 10_430_269 * MN                    # 営業収益, not 売上高


def test_softbank_class_shares_are_neither_ordinary_shares_nor_ordinary_equity(parsed):
    only_for("9434")
    p = parsed["9434"]
    assert p.bridge["preferred_equity"] == 30e6 * 4_000 + 25e6 * 8_000
    assert p.financials["total_equity"] == 2_957_859 * MN - 320 * BN
    assert p.financials["shares_outstanding"] == 47_971_989_700 - 170_724_800
