"""Pipeline tests. All inputs are SYNTHETIC fixtures (tests/fixtures/); no network."""
import datetime as dt
import io
import json
import zipfile
from pathlib import Path

import pytest

from pipeline import build, edinet as ed, facts as fs, parse as ps, prices as px

FX = Path(__file__).parent / "fixtures"


def zip_of(*names):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for n in names:
            zf.writestr(f"XBRL_TO_CSV/{n.replace('SYNTHETIC_', '')}", (FX / n).read_bytes())
        zf.writestr("XBRL_TO_CSV/jpaud-aar-cn-001_SYNTHETIC.csv",
                    "要素ID\tコンテキストID\t単位\t値\njppfs_cor:NetSales\tCurrentYearDuration\t円\t1\n".encode("utf-16"))
    return buf.getvalue()


@pytest.fixture(scope="module")
def jgaap():
    return ps.parse_zip(zip_of("SYNTHETIC_jgaap_jpcrp.csv"))


@pytest.fixture(scope="module")
def ifrs():
    return ps.parse_zip(zip_of("SYNTHETIC_ifrs_jpcrp.csv"))


# -- parsing -----------------------------------------------------------------
def test_jgaap_current_year_consolidated_values(jgaap):
    f = jgaap.financials
    assert jgaap.accounting == "JGAAP"
    assert jgaap.fiscal_year_end == "2026-03-31"
    assert f["revenue"] == 1_000_000_000          # not prior year, not parent-only, not the audit CSV
    assert f["operating_income"] == 100_000_000
    assert f["d_and_a"] == 50_000_000
    assert f["ebitda"] == 150_000_000
    assert f["net_income"] == 60_000_000
    assert f["cash"] == 200_000_000
    assert jgaap.provenance["revenue"] == "jppfs_cor:NetSales"


def test_jgaap_equity_is_derived(jgaap):
    assert jgaap.financials["total_equity"] == 800_000_000 - 30_000_000 - 10_000_000
    assert "NetAssets" in jgaap.provenance["total_equity"]


def test_debt_sum_takes_first_alias_and_skips_dashes(jgaap):
    # ShortTermBorrowings (40m) wins over the old ShortTermLoansPayable alias;
    # current bonds 10m + bonds 100m + long-term borrowings 50m; lease is "－"
    assert jgaap.financials["total_debt"] == 200_000_000
    assert "ShortTermLoansPayable" not in jgaap.provenance["total_debt"]


def test_shares_outstanding_uses_member_fallback(jgaap):
    assert jgaap.financials["shares_outstanding"] == 1_000_000 - 50_000
    assert jgaap.financials["non_controlling_interests"] == 30_000_000


def test_ifrs_units_negatives_and_missing(ifrs):
    f = ifrs.financials
    assert ifrs.accounting == "IFRS"
    assert f["revenue"] == 5_000_000_000           # 百万円 scaled to yen
    assert f["net_income"] == -100_000_000         # △ means negative
    assert f["total_debt"] == 1_100_000_000        # CL + NCL borrowings + lease
    assert f["d_and_a"] is None and f["ebitda"] is None
    assert "d_and_a_missing" in ifrs.flags
    assert "treasury_shares_missing" in ifrs.flags
    assert f["shares_outstanding"] == 2_000_000


def test_missing_everything_degrades():
    p = ps.parse_facts([])
    assert all(v is None for k, v in p.financials.items() if k != "non_controlling_interests")
    assert {"debt_missing", "shares_missing", "nci_assumed_zero", "revenue_missing"} <= set(p.flags)


def test_accounting_detected_from_prefix_without_dei():
    facts = [ps.Fact("jpigp_cor:RevenueIFRS", "CurrentYearDuration", "円", "1")]
    assert ps.detect_accounting(ps.FactIndex(facts), ps.load_elements()) == "IFRS"


# -- market maths ---------------------------------------------------------------
def test_ev_and_multiples(jgaap):
    m, mult, flags = build.compute_market(jgaap.financials, {"price": 1000.0, "price_date": "2026-12-01",
                                                             "high_52w": 1200.0, "low_52w": 800.0})
    assert m["market_cap"] == 950_000_000
    assert m["enterprise_value"] == 950_000_000 + 200_000_000 + 30_000_000 - 200_000_000
    assert mult["ev_sales"] == pytest.approx(0.98)
    assert mult["ev_ebitda"] == pytest.approx(980 / 150, rel=1e-4)
    assert mult["pe"] == pytest.approx(950 / 60, rel=1e-4)
    assert mult["pb"] == pytest.approx(950 / 760, rel=1e-4)
    assert flags == []


def test_null_rules(ifrs):
    m, mult, _ = build.compute_market(ifrs.financials, {"price": 1000.0})
    assert mult["ev_ebitda"] is None      # EBITDA missing
    assert mult["pe"] is None             # negative earnings
    assert mult["pb"] == pytest.approx(2e9 / 3e9, rel=1e-4)


def test_no_price():
    m, mult, flags = build.compute_market({"shares_outstanding": 10, "total_debt": 1, "cash": 1}, None)
    assert "price_missing" in flags and m["market_cap"] is None
    assert all(v is None for v in mult.values())


def test_build_company_shape():
    filing = fs.Filing(ps.read_zip(zip_of("SYNTHETIC_jgaap_jpcrp.csv")),
                       {"doc_id": "S1", "edinet_code": "E1", "filing_date": "2026-06-18",
                        "period_end": "2026-03-31", "scope": "full"})
    rec = build.build_company("7203", {"name_en": "X", "name_ja": "X"}, "autos", filing,
                              {"price": 1000.0, "provider": "Test"}, ps.load_elements())
    assert set(rec) >= {"code", "name_en", "name_ja", "sector", "edinet_code", "doc_id", "filing_date",
                        "fiscal_year_end", "accounting", "units", "financials", "market", "multiples",
                        "flags", "provenance"}
    assert list(rec["financials"]) == build.FIN_KEYS
    assert rec["multiples"]["ev_ebitda"] is not None


# -- prices ---------------------------------------------------------------------
def test_yahoo_parse():
    q = px.from_yahoo_json(json.loads((FX / "SYNTHETIC_yahoo_chart.json").read_text()))
    assert q["price"] == 110.0 and q["high_52w"] == 120.0 and q["low_52w"] == 90.0
    assert q["price_date"] == "2025-12-03"   # 15:00 JST close


def test_stooq_parse():
    text = "Date,Open,High,Low,Close,Volume\n2026-11-30,1,12,8,10,5\n2026-12-01,1,15,9,11,5\n"
    q = px.from_stooq_csv(text, today=dt.date(2026, 12, 2))
    assert q == {"price": 11.0, "price_date": "2026-12-01", "high_52w": 15.0, "low_52w": 8.0,
                 "provider": "Stooq"}


# -- EDINET client ----------------------------------------------------------------
def test_key_required(monkeypatch):
    monkeypatch.delenv("EDINET_API_KEY", raising=False)
    with pytest.raises(ed.EdinetError, match="EDINET_API_KEY"):
        ed.Edinet()


def test_key_redacted_in_errors(monkeypatch, tmp_path):
    class Resp:
        status_code = 500
    class Sess:
        def get(self, url, params=None, timeout=None):
            return Resp()
    monkeypatch.setattr(ed.time, "sleep", lambda s: None)
    c = ed.Edinet(key="TOPSECRET123", cache_dir=tmp_path, session=Sess(), retries=2, min_interval=0)
    with pytest.raises(ed.EdinetError) as e:
        c.documents(dt.date(2026, 6, 18))
    assert "TOPSECRET123" not in str(e.value)
    assert ed.redact("https://x?a=1&Subscription-Key=abc&b=2") == "https://x?a=1&Subscription-Key=***&b=2"


class ScanClient(ed.Edinet):
    def __init__(self, today, tmp):
        super().__init__(key="k", cache_dir=tmp, today=today)
        self.calls = []
        self.page = json.loads((FX / "SYNTHETIC_documents.json").read_text())["results"]

    def documents(self, date):
        self.calls.append(date)
        return self.page if date == dt.date(2026, 6, 18) else []


def test_scan_finds_annual_report_and_is_incremental(tmp_path):
    c = ScanClient(dt.date(2026, 7, 1), tmp_path)
    state = ed.scan_filings(c, ["7203", "6758"], {}, max_days=20, log=lambda *a: None)
    f = state["filings"]["7203"]
    assert f["doc_id"] == "S100SYN1" and f["doc_type"] == "120" and f["filing_date"] == "2026-06-18"
    assert "6758" not in state["filings"]
    assert len(c.calls) == 21 and state["scanned_through"] == "2026-07-01"

    c2 = ScanClient(dt.date(2026, 7, 5), tmp_path)
    ed.scan_filings(c2, ["7203"], state, max_days=20, log=lambda *a: None)
    assert c2.calls[0] == dt.date(2026, 6, 30)   # re-checks 1 day back, not the whole window
    assert len(c2.calls) == 6
    assert state["filings"]["7203"]["doc_id"] == "S100SYN1"


def _doc(doc_id, typ, submitted, period_end):
    return {"docID": doc_id, "secCode": "72610", "docTypeCode": typ, "edinetCode": "E99992",
            "filerName": "SYNTHETIC Mazda-like", "submitDateTime": submitted,
            "periodEnd": period_end, "csvFlag": "1", "withdrawalStatus": "0"}


class DaysClient(ed.Edinet):
    """SYNTHETIC filing lists keyed by date."""
    def __init__(self, today, tmp, pages):
        super().__init__(key="k", cache_dir=tmp, today=today)
        self.pages = pages

    def documents(self, date):
        return self.pages.get(date, [])


def test_amendment_never_replaces_original(tmp_path):
    # reproduces the real Mazda/Subaru bug: the original FY2026 report (120) is
    # filed in June, then a later 130 amendment for an OLD fiscal year with no
    # periodEnd arrives in December. The original must still be the one used.
    pages = {
        dt.date(2026, 6, 25): [_doc("S100ORIG", "120", "2026-06-25 15:00", "2026-03-31")],
        dt.date(2026, 12, 4): [_doc("S100AMND", "130", "2026-12-04 10:00", None)],
    }
    c = DaysClient(dt.date(2026, 12, 5), tmp_path, pages)
    state = ed.scan_filings(c, ["7261"], {}, max_days=400, log=lambda *a: None)
    assert state["filings"]["7261"]["doc_id"] == "S100ORIG"
    assert state["originals"]["7261"]["doc_id"] == "S100ORIG"
    assert state["amendments"]["7261"]["doc_id"] == "S100AMND"
    # an incremental run that sees only the amendment day must not clobber it
    state = ed.scan_filings(DaysClient(dt.date(2026, 12, 6), tmp_path, pages), ["7261"], state,
                            max_days=400, log=lambda *a: None)
    assert state["filings"]["7261"]["doc_id"] == "S100ORIG"


def test_amendment_used_only_without_original(tmp_path):
    pages = {dt.date(2026, 7, 1): [_doc("S100AMND", "130", "2026-07-01 10:00", "2026-03-31")]}
    state = ed.scan_filings(DaysClient(dt.date(2026, 7, 2), tmp_path, pages), ["7261"], {},
                            max_days=30, log=lambda *a: None)
    assert state["filings"]["7261"]["doc_id"] == "S100AMND"


def test_latest_original_wins_and_old_state_is_migrated(tmp_path):
    pages = {
        dt.date(2025, 6, 20): [_doc("S100FY25", "120", "2025-06-20 15:00", "2025-03-31")],
        dt.date(2026, 6, 20): [_doc("S100FY26", "120", "2026-06-20 15:00", "2026-03-31")],
    }
    old_state = {"filings": {"7261": {"doc_id": "S100AMND", "doc_type": "130"}},
                 "scanned_through": "2026-12-04"}       # schema 1: forces a full rescan
    state = ed.scan_filings(DaysClient(dt.date(2026, 12, 5), tmp_path, pages), ["7261"], old_state,
                            max_days=600, log=lambda *a: None)
    assert state["schema"] == 2
    assert state["filings"]["7261"]["doc_id"] == "S100FY26"


def test_documents_cache(tmp_path):
    class Resp:
        status_code = 200
        content = b'{"metadata": {"status": "200"}, "results": [{"docID": "A"}]}'
        def json(self):
            return json.loads(self.content)
    class Sess:
        n = 0
        def get(self, url, params=None, timeout=None):
            Sess.n += 1
            assert params["Subscription-Key"] == "k"
            return Resp()
    c = ed.Edinet(key="k", cache_dir=tmp_path, session=Sess(), min_interval=0, today=dt.date(2026, 7, 1))
    c.documents(dt.date(2026, 6, 1)); c.documents(dt.date(2026, 6, 1))
    assert Sess.n == 1                      # old day served from cache
    c.documents(dt.date(2026, 7, 1)); c.documents(dt.date(2026, 7, 1))
    assert Sess.n == 3                      # today's list is never cached


# -- round 2: fixes after the first real EDINET run (all SYNTHETIC) -----------
HEADER = "要素ID\t項目名\tコンテキストID\t相対年度\t連結・個別\t期間・時点\tユニットID\t単位\t値\n"


def synthetic_zip(rows):
    """rows = [(element, label, context, unit, value)] -> a type=5-like zip."""
    body = HEADER + "".join(f"{e}\t{l}\t{c}\t当期\t連結\t期間\tJPY\t{u}\t{v}\n" for e, l, c, u, v in rows)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("XBRL_TO_CSV/jpcrp030000-asr-001_SYNTHETIC.csv", body.encode("utf-16"))
    return buf.getvalue()


BASE_IFRS = [
    ("jpdei_cor:AccountingStandardsDEI", "会計基準", "FilingDateInstant", "", "IFRS"),
    ("jpigp_cor:ProfitLossAttributableToOwnersOfParentIFRS", "親会社の所有者に帰属する当期利益", "CurrentYearDuration", "円", "100"),
    ("jpigp_cor:EquityAttributableToOwnersOfParentIFRS", "親会社の所有者に帰属する持分", "CurrentYearInstant", "円", "1000"),
    ("jpigp_cor:CashAndCashEquivalentsIFRS", "現金及び現金同等物", "CurrentYearInstant", "円", "50"),
]


def test_extension_revenue_and_british_da_and_pattern_debt():
    z = synthetic_zip(BASE_IFRS + [
        # company extension element, like Toyota's "Sales revenues"
        ("jpcrp030000-asr_E99999-000:SalesRevenuesIFRS", "営業収益合計", "CurrentYearDuration", "円", "3000"),
        ("jpigp_cor:OperatingProfitLossIFRS", "営業利益", "CurrentYearDuration", "円", "300"),
        ("jpigp_cor:DepreciationAndAmortisationOpeCFIFRS", "減価償却費及び償却費", "CurrentYearDuration", "円", "120"),
        ("jpigp_cor:ShortTermDebtCLIFRS", "短期有利子負債", "CurrentYearInstant", "円", "40"),
        ("jpcrp030000-asr_E99999-000:LongTermDebtNCLIFRS", "長期有利子負債", "CurrentYearInstant", "円", "60"),
        ("jpigp_cor:TradeAndOtherPayablesCLIFRS", "営業債務", "CurrentYearInstant", "円", "999"),  # not debt
        ("jpigp_cor:LeaseLiabilitiesNCLIFRS", "リース負債", "CurrentYearInstant", "円", "5"),
    ])
    p = ps.parse_zip(z)
    f = p.financials
    assert f["revenue"] == 3000 and "revenue_via_pattern" in p.flags
    assert p.provenance["revenue"].endswith(":SalesRevenuesIFRS")
    assert f["d_and_a"] == 120 and f["ebitda"] == 420
    assert f["total_debt"] == 105                   # 40 + 60 + 5, trade payables excluded
    assert "debt_leases_only" not in p.flags


def test_leases_only_and_operating_income_not_presented_flags():
    z = synthetic_zip(BASE_IFRS + [
        ("jpigp_cor:RevenueIFRS", "収益", "CurrentYearDuration", "円", "3000"),
        ("jpigp_cor:LeaseLiabilitiesCLIFRS", "リース負債", "CurrentYearInstant", "円", "5"),
        ("jpigp_cor:LeaseLiabilitiesNCLIFRS", "リース負債", "CurrentYearInstant", "円", "7"),
    ])
    p = ps.parse_zip(z)
    assert p.financials["total_debt"] == 12
    assert "debt_leases_only" in p.flags
    assert "operating_income_not_presented" in p.flags   # trading-house style P&L
    assert p.financials["ebitda"] is None


def test_impairment_inclusive_da_is_flagged():
    z = synthetic_zip(BASE_IFRS + [
        ("jpigp_cor:RevenueIFRS", "収益", "CurrentYearDuration", "円", "3000"),
        ("jpigp_cor:OperatingProfitLossIFRS", "営業利益", "CurrentYearDuration", "円", "300"),
        ("jpigp_cor:DepreciationAmortizationAndImpairmentLossOpeCFIFRS", "減価償却費、償却費及び減損損失",
         "CurrentYearDuration", "円", "150"),
    ])
    p = ps.parse_zip(z)
    assert p.financials["d_and_a"] == 150 and "d_and_a_includes_impairment" in p.flags


SYNTHETIC_GOOGLE = """<html><body>
<div class="YMlKec fxKbKc">¥3,123.00</div>
<div jsname="ip75Cb" data-last-price="3123" data-last-normal-market-timestamp="1764914400"></div>
<div class="gyFHrc"><span><div class="mfs7Fc">Year range</div></span><div class="P6K39c">¥2,226.50 - ¥3,891.00</div></div>
</body></html>"""


def test_google_finance_parser():
    q = px.from_google_html(SYNTHETIC_GOOGLE)
    assert q["price"] == 3123.0 and q["provider"] == "Google Finance"
    assert q["low_52w"] == 2226.5 and q["high_52w"] == 3891.0
    assert q["price_date"] == "2025-12-05"
    assert px.from_google_html("<html>nothing</html>") is None


def test_history_rows_52w_window():
    d = dt.date(2026, 12, 4)
    rows = [(d - dt.timedelta(days=400), 9999.0, 1.0, 5.0),        # outside the 52w window
            (d - dt.timedelta(days=100), 120.0, 80.0, 100.0),
            (d, 110.0, 90.0, float("nan")),                         # NaN close dropped
            (d - dt.timedelta(days=1), 105.0, 95.0, 101.0)]
    rows.sort()
    q = px.from_history_rows(rows, "X")
    assert q["price"] == 101.0 and q["price_date"] == "2026-12-03"
    assert q["high_52w"] == 120.0 and q["low_52w"] == 80.0


def test_fetch_all_falls_back_per_code(monkeypatch):
    monkeypatch.setattr(px.time, "sleep", lambda s: None)
    monkeypatch.setattr(px, "google", lambda c, s: {"price": 2.0, "provider": "Google Finance"} if c == "B" else None)
    monkeypatch.setattr(px, "stooq", lambda c, s: {"price": 3.0, "provider": "Stooq"} if c == "C" else None)
    q = px.fetch_all(["A", "B", "C", "D"], session=object(),
                     batch=lambda codes: {"A": {"price": 1.0, "provider": "Yahoo Finance (yfinance)"}})
    assert {k: v["provider"] for k, v in q.items()} == {
        "A": "Yahoo Finance (yfinance)", "B": "Google Finance", "C": "Stooq"}


def test_market_sanity_flags():
    fin = {"revenue": 10.0, "ebitda": 1.0, "net_income": 1.0, "total_equity": 1.0,
           "shares_outstanding": 100, "total_debt": 0.0, "cash": 0.0, "non_controlling_interests": 0}
    m, mult, flags = build.compute_market(fin, {"price": 1.0, "provider": "T"})
    assert m["provider"] == "T" and mult["ev_ebitda"] == 100
    assert "ev_ebitda_outlier" in flags and "ev_sales_outlier" not in flags


# --- split adjustment and combined debt (SYNTHETIC) ---------------------------
def test_split_adjusts_shares_after_fy_end():
    from pipeline.build import compute_market
    fin = {"shares_outstanding": 1_000, "total_debt": 0, "cash": 0, "revenue": 100,
           "ebitda": 10, "net_income": 5, "total_equity": 50}
    q = {"price": 10.0, "price_date": "2026-12-04", "high_52w": 12, "low_52w": 8,
         "splits": [("2025-10-01", 2.0), ("2026-10-01", 4.0)]}
    m, mult, flags = compute_market(fin, q, "2026-03-31")
    assert m["market_cap"] == 10.0 * 4_000      # only the post-FY split counts
    assert "shares_split_adjusted" in flags
    m2, _, f2 = compute_market(fin, {**q, "splits": []}, "2026-03-31")
    assert m2["market_cap"] == 10_000 and "shares_split_adjusted" not in f2


def test_combined_borrowings_and_leases_not_double_counted():
    from pipeline.parse import Fact, parse_facts
    import pipeline.parse as ps
    E = "jpcrp030000-asr_E99999-000:"
    def fact(el, v, ctx="CurrentYearInstant"):
        return Fact(element=el, context=ctx, unit="JPY", raw=str(v))
    facts = [
        fact("jpigp_cor:RevenueIFRS", 1000, "CurrentYearDuration"),
        fact(E + "BondsBorrowingsAndLeaseLiabilitiesCLIFRS", 100),
        fact(E + "BondsBorrowingsAndLeaseLiabilitiesNCLIFRS", 200),
        fact("jpigp_cor:LeaseLiabilitiesCLIFRS", 30),
        fact("jpigp_cor:LeaseLiabilitiesNCLIFRS", 40),
    ]
    p = parse_facts(facts)
    assert p.financials["total_debt"] == 300


@pytest.mark.parametrize("code,want", [("7203", "72030"), ("509A", "509A0"), ("509a", "509A0"),
                                       (" 7203 ", "72030"), ("72030", "72030")])
def test_sec_code_handles_alphanumeric_tse_codes(code, want):
    assert ed.sec_code(code) == want


@pytest.mark.parametrize("bad", ["", "720", "720300", "72-3", "7 03"])
def test_sec_code_rejects_garbage(bad):
    with pytest.raises(ValueError):
        ed.sec_code(bad)


def test_scan_matches_alphanumeric_code(tmp_path):
    # SYNTHETIC: a 2024-style alphanumeric code, with secCode in lower case
    doc = dict(_doc("S100ALNM", "120", "2026-06-25 15:00", "2026-03-31"), secCode="509a0")
    pages = {dt.date(2026, 6, 25): [doc]}
    state = ed.scan_filings(DaysClient(dt.date(2026, 6, 30), tmp_path, pages), ["509A"], {},
                            max_days=10, log=lambda *a: None)
    assert state["filings"]["509A"]["doc_id"] == "S100ALNM"


def test_universe_codes_are_valid_tse_codes():
    uni = json.loads((Path(__file__).parent.parent / "data" / "universe.json").read_text())
    for sector in uni["sectors"].values():
        for code in sector["companies"]:
            assert ed.sec_code(code) == code + "0", code
