"""pipeline/history.py: the five-year table of an annual report.

Every filing in this file is SYNTHETIC. The rows have the layout of EDINET's
"XBRL to CSV" files (UTF-16, tab-separated, nine columns) and real element and
context names; the numbers are invented so that the right answer is obvious.
"""
import io
import json
from pathlib import Path

import pytest

from pipeline import facts as fs, history as hi, parse as ps

ROOT = Path(__file__).resolve().parents[1]
HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"]
INSTANT = {"Equity", "TotalAssets", "NetAssets", "Ratio"}


def context(element, back, member=""):
    kind = "Instant" if any(w in element for w in INSTANT) and "RateOfReturn" not in element else "Duration"
    return ("CurrentYear" if back == 0 else f"Prior{back}Year") + kind + member


def filing(table, end="2026-03-31", dei=(), member_rows=()):
    """SYNTHETIC filing from {element: [oldest, ..., this year]}; None = the
    cell is absent, '－' = printed as a dash. Goes through the real CSV reader."""
    rows = [("jpdei_cor:CurrentFiscalYearEndDateDEI", "FilingDateInstant", "", end)]
    rows += [(f"jpdei_cor:{k}", "FilingDateInstant", "", v) for k, v in dei]
    for element, values in table.items():
        name = element if ":" in element else f"jpcrp_cor:{element}SummaryOfBusinessResults"
        for back, v in enumerate(reversed(values)):
            if v is not None:
                unit = "" if any(w in element for w in ("Rate", "Ratio", "PerShare")) else "百万円"
                rows.append((name, context(element, back), unit, str(v)))
    rows += member_rows
    buf = io.StringIO()
    buf.write("\t".join(f'"{h}"' for h in HEADER) + "\n")
    for el, ctx, unit, v in rows:
        buf.write("\t".join(f'"{x}"' for x in (el, "SYNTHETIC", ctx, "", "", "", "JPY", unit, v)) + "\n")
    return ps.read_csv_bytes(buf.getvalue().encode("utf-16"))


def read(table, doc="S1", **kw):
    end = kw.get("end", "2026-03-31")
    return hi.read_filing(filing(table, **kw), {"doc_id": doc, "filing_date": end, "period_end": end})


IFRS = {
    "RevenueIFRS": [100, 110, 121, 133, 146],
    "ProfitLossAttributableToOwnersOfParentIFRS": [5, 10, 11, "△4", 12],
    "EquityAttributableToOwnersOfParentIFRS": [95, 105, 115, 105, 135],
    "RateOfReturnOnEquityIFRS": ["0.053", "0.100", "0.100", "-0.036", "0.100"],
    "EquityToAssetRatioIFRS": ["95.0", "105.0", "115.0", "105.0", "135.0"],
}
M = 1e6


def test_five_columns_land_in_the_right_years():
    s = hi.build_series([read(IFRS)])
    assert s["year_ends"] == ["2022-03-31", "2023-03-31", "2024-03-31", "2025-03-31", "2026-03-31"]
    assert s["sales"] == [100 * M, 110 * M, 121 * M, 133 * M, 146 * M]
    assert s["net_income"][3] == -4 * M                       # △ is a loss
    assert s["roe"] == pytest.approx([0.053, 0.1, 0.1, -4 / 110, 0.1])
    assert s["roe_source"] == ["reported"] + ["totals"] * 4   # no opening equity in the first year
    assert s["net_margin"][4] == pytest.approx(12 / 146)
    assert s["bps"][0] == 95                                  # IFRS "EquityToAssetRatio" is per share
    assert s["breaks"] == {} and s["notes"] == []
    # profit 5 / ROE 5.3% = average equity 94.3, so opening is about 93.7
    assert s["opening_equity"]["low"] < 93.7 * M < s["opening_equity"]["high"]


def test_parent_company_figures_are_not_mixed_in():
    parent = [("jpcrp_cor:RevenueIFRSSummaryOfBusinessResults", "CurrentYearDuration_NonConsolidatedMember", "百万円", "1")]
    s = hi.build_series([hi.read_filing(filing(IFRS, member_rows=parent),
                                        {"doc_id": "S1", "filing_date": "2026-06-20", "period_end": "2026-03-31"})])
    assert s["sales"][-1] == 146 * M


def test_company_specific_sales_names_are_found():
    for name in ("jpcrp030000-asr_E02144-000:OperatingRevenuesIFRSKeyFinancialData",
                 "jpcrp030000-asr_E01777-000:SalesAndFinancialServicesRevenueIFRSKeyFinancialData",
                 "jpcrp030000-asr_E04426-000:NetSalesIFRSSummaryOfBusinessResults"):
        table = {k: v for k, v in IFRS.items() if k != "RevenueIFRS"} | {name: [1, 2, 3, 4, 5]}
        assert hi.build_series([read(table)])["sales"] == [i * M for i in range(1, 6)]


def test_a_wrong_column_is_noticed():
    shifted = IFRS | {"ProfitLossAttributableToOwnersOfParentIFRS": [10, 11, "△4", 12, 5]}
    notes = hi.build_series([read(shifted)])["notes"]
    assert {n["kind"] for n in notes} == {"roe_mismatch"} and len(notes) >= 3


def test_japanese_gaap_equity_is_ratio_times_assets_with_its_rounding():
    s = hi.build_series([read({
        "NetSales": [100, 100, 100, 100, 100],
        "ProfitLossAttributableToOwnersOfParent": [10, 10, 10, 10, 10],
        "NetAssets": [90, 100, 110, 120, 130],            # includes 10 of minority interests
        "TotalAssets": [200, 200, 200, 200, 200],
        "EquityToAssetRatio": ["0.400", "0.450", "0.500", "0.550", "0.600"],
        "NetAssetsPerShare": ["80", "90", "100", "110", "120"],
        "RateOfReturnOnEquity": ["0.130", "0.118", "0.105", "0.095", "0.087"]})])
    assert s["standard"] == "JGAAP"
    assert s["equity"] == pytest.approx([80 * M, 90 * M, 100 * M, 110 * M, 120 * M])
    assert s["notes"] == []


def test_move_from_japanese_gaap_to_ifrs_keeps_the_runs_apart():
    f = read({
        "NetSales": [100, 110, 120, None, None],
        "ProfitLossAttributableToOwnersOfParent": [5, 5, 5, None, None],
        "RevenueIFRS": [None, None, 90, 95, 99],           # the transition year is there twice
        "ProfitLossAttributableToOwnersOfParentIFRS": [None, None, 7, 7, 7],
        "EquityAttributableToOwnersOfParentIFRS": [None, None, 50, 55, 60]})
    s = hi.build_series([f])
    assert s["standard"] == "IFRS" and s["sales"] == [90 * M, 95 * M, 99 * M]
    assert s["notes"] == [{"kind": "other_standard", "year_ends": ["2022-03-31", "2023-03-31"],
                           "series_standard": "IFRS"}]
    assert [r["standard"] for r in f["rows"]] == ["JGAAP", "JGAAP", "IFRS", "JGAAP", "IFRS", "IFRS"]


def test_split_without_restated_old_years():
    # 5-for-1 split in the year to March 2025: the company restated one year back only
    s = hi.build_series([read(IFRS | {"EquityToAssetRatioIFRS": ["475", "525", "115", "105", "135"],
                                      "BasicEarningsLossPerShareIFRS": ["25", "50", "11", "-4", "12"]})])
    assert [n for n in s["notes"] if n["kind"] == "split"] == [{"kind": "split", "year_end": "2024-03-31", "factor": 5}]
    assert s["bps"] == pytest.approx([95, 105, 115, 105, 135])
    assert s["eps"] == pytest.approx([5, 10, 11, -4, 12])
    assert s["breaks"] == {}                                # totals in yen don't care


def test_big_share_issue_is_not_mistaken_for_a_split():
    s = hi.build_series([read(IFRS | {"EquityToAssetRatioIFRS": ["95", "105", "115", "75", "96.4"]})])
    assert s["breaks"] == {"per_share": ["2025-03-31"]}
    assert [n["kind"] for n in s["notes"]] == ["share_count_jump"]


def test_2021_revenue_standard_breaks_sales_of_february_year_ends_only():
    jgaap = {"NetSales": [200, 100, 101, 102, 103], "ProfitLossAttributableToOwnersOfParent": [1, 1, 1, 1, 1]}
    feb = hi.build_series([read(jgaap, end="2026-02-28")])
    assert feb["year_ends"][:3] == ["2022-02-28", "2023-02-28", "2024-02-29"]    # leap year
    assert feb["breaks"] == {"sales": ["2023-02-28"]}
    assert hi.build_series([read(jgaap, end="2026-03-31")])["breaks"] == {}      # first column already new
    ifrs = {"RevenueIFRS": [200, 100, 101, 102, 103]}
    assert hi.build_series([read(ifrs, end="2026-02-28")])["breaks"] == {}


def test_gaps_and_short_years_are_breaks():
    s = hi.build_series([read({"RevenueIFRS": [100, None, 120, 130, 140]})])
    assert s["year_ends"] == ["2022-03-31", "2024-03-31", "2025-03-31", "2026-03-31"]
    assert s["breaks"]["sales"] == ["2024-03-31"] and s["notes"][0]["kind"] == "missing_year"
    nine = hi.build_series([read(IFRS, end="2025-12-31", dei=[("CurrentFiscalYearStartDateDEI", "2025-04-01")])])
    assert nine["breaks"]["sales"] == ["2025-12-31"] and nine["notes"][0]["kind"] == "not_twelve_months"


def test_next_years_filing_extends_the_run_and_shows_restatements():
    old = read(IFRS, doc="S1")
    new = read({"RevenueIFRS": [110, 121, 133, 140, 150]}, doc="S2", end="2027-03-31")     # 146 became 140
    s = hi.build_series([old, new])
    assert len(s["year_ends"]) == 6 and s["sales"] == [x * M for x in (100, 110, 121, 133, 140, 150)]
    note, = [n for n in s["notes"] if n["kind"] == "restated"]
    assert (note["year_end"], note["was"], note["now"]) == ("2026-03-31", 146 * M, 140 * M)
    assert s["breaks"] == {}          # the restated year sits inside the new table, next to new neighbours
    # restating the first year of the new table cuts the link to the year before it
    new = read({"RevenueIFRS": [100, 121, 133, 140, 150]}, doc="S2", end="2027-03-31")
    assert hi.build_series([old, new])["breaks"] == {"sales": ["2023-03-31"]}


def test_update_is_idempotent_and_keeps_old_filings(tmp_path):
    store = fs.FactStore(tmp_path)
    meta = {"doc_id": "S1", "filing_date": "2026-06-20", "period_end": "2026-03-31"}
    store.put("9999", filing(IFRS), meta, "2026-07-01T00:00:00Z")
    one = hi.update({}, store)
    assert hi.update(one, store) == one
    n = len(one["companies"]["9999"]["series"]["year_ends"])
    assert n == 5, "facts.keep() must let the five-year table through"
    store.put("9999", filing(IFRS, end="2027-03-31"), meta | {"doc_id": "S2", "period_end": "2027-03-31"}, "x")
    two = hi.update(json.loads(json.dumps(one)), store)
    assert [f["doc_id"] for f in two["companies"]["9999"]["filings"]] == ["S1", "S2"]


def test_committed_facts_hold_one_real_year_and_nothing_is_filled_in():
    """What the December 2026 run really left us: this year only, for 24 companies."""
    store = fs.FactStore(ROOT / "data" / "facts")
    dumps = [c for c, m in store.manifest.items() if m["scope"] == "keyword"]
    if not dumps:
        pytest.skip("every company has been refreshed with full facts")
    made = hi.update({}, store)["companies"]
    comps = json.loads((ROOT / "data" / "comps.json").read_text(encoding="utf-8"))["companies"]
    for code in dumps:
        s = made[code]["series"]
        assert s["year_ends"] == [comps[code]["fiscal_year_end"]]
        assert s["sales"] == [comps[code]["financials"]["revenue"]]
        assert s["net_income"] == [comps[code]["financials"]["net_income"]]
        o, e = s["opening_equity"], s["equity"][0]
        if o and e:       # implied by the printed ROE: a range, and a plausible one
            assert o["low"] < o["high"] and 0.75 < o["low"] / e < 1.15


def test_committed_history_is_up_to_date():
    if not hi.OUT.exists():
        pytest.skip("no history.json")
    old = json.loads(hi.OUT.read_text(encoding="utf-8"))
    assert hi.update(old, fs.FactStore(ROOT / "data" / "facts")) == old
