"""The file Spendscape copies: right figures, stable bytes, honest gaps."""
import csv
import json

import pytest

from tools import snapshot as sn

Q = {q: 1_234_567.0 * k for k, q in enumerate(sn.QUANTILES, 1)}
PAST = {"n": 40, "companies": 9, "years": 4, "inside": 31, "miss": 0.05, "method": "simple"}
PANEL = [
    ("0101", "2025-03-31", "revenue", "900", "D1", "2025-06-20"),
    ("0101", "2026-03-31", "revenue", "1000", "D2", "2026-06-20"),
    ("0101", "2026-03-31", "operating_income", "50", "D2", "2026-06-20"),
    ("0101", "2026-03-31", "operating_margin", "0.05", "D2", "2026-06-20"),
    ("0102", "2026-02-28", "revenue", "500", "D3", "2026-05-20"),
    ("0102", "2025-02-28", "operating_income", "40", "D0", "2025-05-20"),
]
COMPANIES = [{"code": c, "name_en": f"Synthetic {c}", "name_ja": f"架空{c}", "sector": "retail",
              "sector_en": "Retail", "sector_ja": "小売"} for c in ("0102", "0101", "0103")]


def panel():
    keys = ("code", "fiscal_year_end", "metric", "value", "doc_id", "filed_on")
    return [dict(zip(keys, r)) | {"standard": "JGAAP"} for r in PANEL]


def forecasts(base="2026-03-31"):
    ok = {"status": "ok", "method": "rw", "horizons": [{"h": 1, "fy_end": "2027-03-31", **Q}]}
    return {"synthetic": True, "record": {"all": {"revenue": {"1": PAST}}}, "companies": {
        "0101": {"base_fy": base, "forecasts": {
            "revenue": ok, "operating_margin": {"status": "none", "reason": "short_history"}}}}}


def build(**kw):
    args = {"panel": panel(), "companies": COMPANIES, "forecasts": forecasts(), "synthetic": True, "inputs": {}}
    return sn.build(**{**args, **kw})


def test_newest_year_with_its_own_document():
    s = build()
    a, b = s["companies"]
    assert (a["code"], a["fy_end"], a["doc_id"], a["facts"]) == (
        "0101", "2026-03-31", "D2", {"revenue": 1000, "operating_income": 50, "operating_margin": 0.05})
    assert s["as_of"] == "2026-06-20"
    # last year's profit is not passed off as this year's, and a company without figures is left out
    assert b["facts"] == {"revenue": 500, "operating_income": None, "operating_margin": None}
    assert len(s["companies"]) == 2


def test_a_company_that_stopped_filing_is_left_out():
    old = {**panel()[0], "code": "0103", "fiscal_year_end": "2025-02-28", "filed_on": "2025-05-20"}
    assert [c["code"] for c in build(panel=[*panel(), old])["companies"]] == ["0101", "0102"]
    assert sn.still_filing("2025-03-31", "2026-06-30") and not sn.still_filing("2025-03-31", "2026-07-01")


def test_the_margin_is_the_statement_s_own():
    rows = [r | {"value": "0.048"} if r["metric"] == "operating_margin" else r for r in panel()]
    assert build(panel=rows)["companies"][0]["facts"]["operating_margin"] == 0.048
    without = [r for r in panel() if r["metric"] != "operating_margin"]
    assert build(panel=without)["companies"][0]["facts"]["operating_income"] is None


def test_every_target_has_a_forecast_or_a_reason():
    a, b = build()["companies"]
    assert a["forecast"]["revenue"]["horizons"][0]["q"] == {
        "q10": 1_235_000, "q50": 2_469_000, "q90": 3_704_000}
    assert a["forecast"]["operating_margin"] == {"status": "none", "reason": "short_history"}
    assert a["forecast"]["operating_income"] == {"status": "none", "reason": "not_forecast"}
    assert {f["reason"] for f in b["forecast"].values()} == {"not_forecast"}


def test_profit_from_another_report_is_dropped():
    rows = [r | {"doc_id": "D9"} if r["metric"] == "operating_income" else r for r in panel()]
    assert build(panel=rows)["companies"][0]["facts"] == {
        "revenue": 1000, "operating_income": None, "operating_margin": None}


def test_figures_without_forecasts(tmp_path):
    write_inputs(tmp_path)
    (tmp_path / "data" / "forecasts.json").unlink()
    assert sn.main([], tmp_path) == 0
    s = json.loads((tmp_path / "data" / "snapshot" / "companies.json").read_text())
    assert set(s["inputs"]) == {"panel", "companies"} and s["record"] == {}
    assert {f["reason"] for c in s["companies"] for f in c["forecast"].values()} == {"not_forecast"}


def test_the_record_keeps_its_counts_only():
    assert build()["record"] == {"all": {"revenue": {"1": {"n": 40, "companies": 9, "years": 4, "inside": 31}}}}


def test_a_forecast_from_an_older_year_is_dropped():
    s = build(forecasts=forecasts(base="2025-03-31"))
    assert s["companies"][0]["forecast"]["revenue"] == {"status": "none", "reason": "stale"}


def test_synthetic_and_real_are_never_mixed():
    with pytest.raises(ValueError, match="synthetic"):
        build(synthetic=False)


@pytest.mark.parametrize("x, y", [(0, 0), (123456, 123500), (-98765.4, -98770), (0.0512345, 0.05123), (999.96, 1000)])
def test_four_significant_digits(x, y):
    assert sn.significant(x) == y


def write_inputs(root):
    d = root / "data" / "history"
    d.mkdir(parents=True)
    for name, table in (("panel.csv", panel()), ("companies.csv", COMPANIES)):
        with open(d / name, "w", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, table[0])
            w.writeheader()
            w.writerows(table)
    (d / "manifest.json").write_text('{"synthetic": true}')
    (root / "data" / "forecasts.json").write_text(json.dumps(forecasts()))


def test_command_is_repeatable_and_check_notices_a_change(tmp_path):
    assert sn.main(["--check"], tmp_path) == 0  # nothing to check yet
    assert sn.main([], tmp_path) == 1
    write_inputs(tmp_path)
    assert sn.main(["--check"], tmp_path) == 1  # inputs without a snapshot
    assert sn.main([], tmp_path) == 0
    out = tmp_path / "data" / "snapshot" / "companies.json"
    first = out.read_bytes()
    assert sn.main([], tmp_path) == 0 and out.read_bytes() == first
    assert sn.main(["--check"], tmp_path) == 0
    assert json.loads(first)["companies"][0]["code"] == "0101"
    out.write_text(first.decode().replace("1000", "1001"))
    assert sn.main(["--check"], tmp_path) == 1


def test_no_price_ever():
    text = sn.render(build())
    assert not any(word in text for word in ("price", "market_cap", "multiple"))
