"""The committed raw material: what is kept, how it is stored, and the promise
that comps.json is exactly what the committed files produce."""
import json
from pathlib import Path

import pytest

from pipeline import build, facts as fs, parse as ps

ROOT = Path(__file__).resolve().parents[1]
F = ps.Fact


def test_committed_comps_json_is_a_rebuild_of_the_committed_facts():
    assert build.main(["--from-facts", "--check"]) == 0


def test_keep_takes_two_years_of_numbers_and_drops_the_rest():
    kept = [
        F("jpigp_cor:BorrowingsCLIFRS", "CurrentYearInstant", "円", "40"),
        F("jpigp_cor:BorrowingsCLIFRS", "Prior1YearInstant", "円", "30"),
        F("jpigp_cor:IncomeTaxExpenseIFRS", "CurrentYearDuration", "円", "9"),        # not just keywords
        F("jppfs_cor:LeaseObligationsCL", "CurrentYearInstant", "円", "－"),          # "the line is empty"
        F("jpigp_cor:RevenueIFRS", "CurrentYearDuration_X-000FinanceReportableSegmentMember", "円", "7"),
        F("jpdei_cor:AccountingStandardsDEI", "FilingDateInstant", "", "IFRS"),
        F("jpcrp_cor:NetSalesSummaryOfBusinessResults", "Prior4YearDuration", "円", "5"),   # five-year history
        F("x-000:OperatingRevenuesIFRSKeyFinancialData", "Prior3YearDuration", "円", "4"),
        F("jpcrp_cor:TotalNumberOfSharesHeldTreasurySharesEtc", "CurrentYearInstant_Row1Member", "", "5"),
        F("jpigp_cor:NotesLeasesConsolidatedFinancialStatementsIFRSTextBlock", "CurrentYearDuration", "", "リース負債"),
    ]
    dropped = [
        F("jpigp_cor:BorrowingsCLIFRS", "Prior2YearInstant", "円", "20"),
        F("jpcrp_cor:NotesLeasesTextBlock", "Prior1YearDuration", "", "last year's text"),
        F("jpcrp_cor:NotesInventoriesTextBlock", "CurrentYearDuration", "", "a note nobody reads"),
        F("jpcrp_cor:NameMajorShareholders", "CurrentYearInstant_No1MajorShareholdersMember", "", "someone"),
        F("jpcrp_cor:TotalNumberOfSharesHeldTreasurySharesEtc", "CurrentYearInstant_Row2Member", "", "5"),
        F("jpcrp_cor:Address", "FilingDateInstant", "", "東京都"),
    ]
    assert [f for f in kept + dropped if fs.keep(f)] == kept


def test_tsv_round_trip_survives_quotes_tabs_and_repeats():
    a = F("x:A", "CurrentYearInstant", "円", "1", 'label "quoted"')
    b = F("x:B", "CurrentYearInstant", "円", "△2", "tab\there\nand newline")
    back = fs.from_tsv(fs.to_tsv([a, b, a]))
    assert [(f.element, f.raw) for f in back] == [("x:A", "1"), ("x:B", "△2")]
    assert back[0].label == 'label "quoted"' and back[1].label == "tab here and newline"


def test_store_writes_only_on_save_and_checks_what_it_reads(tmp_path):
    store = fs.FactStore(tmp_path)
    store.put("9999", [F("x:A", "CurrentYearInstant", "円", "1")], {"doc_id": "S1"}, "2027-01-03T00:00:00Z")
    assert list(tmp_path.iterdir()) == []          # nothing on disk yet...
    assert store.get("9999").complete              # ...but the build can already read it
    store.save()
    again = fs.FactStore(tmp_path)
    assert again.get("9999").facts[0].number() == 1
    assert again.get("0000") is None
    (tmp_path / "9999.tsv").write_text("element_id\tlabel\tcontext\tunit\tvalue\nx:A\t\tCurrentYearInstant\t円\t2\n")
    with pytest.raises(ValueError, match="checksum"):
        again.get("9999")


def test_write_atomic_leaves_the_old_file_when_it_fails(tmp_path, monkeypatch):
    p = tmp_path / "a.json"
    fs.write_json(p, {"v": 1})
    monkeypatch.setattr(fs.os, "replace", lambda *a: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(OSError):
        fs.write_json(p, {"v": 2})
    assert json.loads(p.read_text()) == {"v": 1}
    assert [x.name for x in tmp_path.iterdir()] == ["a.json"]   # no half-written leftovers


def test_recovered_net_assets_agree_with_the_balance_sheet():
    """Net assets of the Japanese GAAP filers were taken back from comps.json;
    the dumps hold another route to the same number."""
    store = fs.FactStore(ROOT / "data" / "facts")
    checked = 0
    for code, meta in store.manifest.items():
        if not meta.get("recovered"):
            continue
        idx = ps.FactIndex(store.get(code).facts)
        now = ["CurrentYearInstant"]
        net_assets = idx.get("jppfs_cor:NetAssets", now)
        if net_assets is None:
            continue
        other = idx.get("jppfs_cor:LiabilitiesAndNetAssets", now) - idx.get("jppfs_cor:Liabilities", now)
        assert abs(net_assets - other) <= 2_000_000, code     # lines are cut off at whole millions
        checked += 1
    assert checked in (0, 6)


def test_full_facts_replace_the_keyword_dump_and_its_recovered_rows(tmp_path):
    root = tmp_path / "facts"
    (tmp_path / "debug").mkdir()
    dump = tmp_path / "debug" / "9999.tsv"
    fs.write_atomic(dump, fs.to_tsv([F("x:A", "CurrentYearInstant", "円", "1")]))
    fs.write_atomic(root / fs.RECOVERED, "# note\ncode\telement_id\tcontext\tunit\tvalue\thow\n"
                                         "9999\tx:B\tCurrentYearInstant\t円\t2\tSYNTHETIC\n")
    digest = fs.hashlib.sha256(dump.read_bytes()).hexdigest()
    fs.write_json(root / fs.MANIFEST, {"9999": {"file": "../debug/9999.tsv", "sha256": digest,
                                                "scope": "keyword", "recovered": True, "doc_id": "S1"}})
    store = fs.FactStore(root)
    assert [f.element for f in store.get("9999").facts] == ["x:A", "x:B"]
    assert not store.get("9999").complete
    store.put("9999", [F("x:C", "CurrentYearInstant", "円", "3")], {"doc_id": "S1"}, "2027-01-03T00:00:00Z")
    assert dump.exists()
    store.save()
    assert not dump.exists()
    assert [f.element for f in fs.FactStore(root).get("9999").facts] == ["x:C"]


def test_keep_loses_nothing_the_parser_needs():
    """Push every committed filing through keep(), as a refresh would, and
    parse it again: the numbers must not move."""
    store, cfg = fs.FactStore(ROOT / "data" / "facts"), ps.load_elements()
    for code in store.manifest:
        facts = store.get(code).facts
        before = ps.parse_facts(facts, cfg, code)
        after = ps.parse_facts(fs.from_tsv(fs.to_tsv(f for f in facts if fs.keep(f))), cfg, code)
        assert after == before, code
