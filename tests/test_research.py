"""The research package: extraction from the filings' text, and the small maths."""
import itertools
import json
import math

import pytest

from research import bridge_items as bi
from research import facts, study


def test_glued_table_cells_are_split():
    assert facts.table_numbers("6,090,9579,885,097") == [6090957, 9885097]
    assert facts.table_numbers("△1,465,650△1,618,136") == [-1465650, -1618136]


def test_yen_in_words():
    assert facts.yen_words("12兆2,527億円") == 12_252_700_000_000
    assert facts.yen_words("9,175億円") == 917_500_000_000
    assert facts.yen_words("円") is None


# A synthetic report in Toyota's layout. The numbers are invented.
SHEET = ("自動車等セグメントと金融セグメントを区分した連結財政状態計算書 資産    (自動車等)    "
         "現金及び現金同等物1,0002,000その他の金融資産1,1002,100流動資産合計9,0009,100資産合計20,00021,000"
         "     (金融)    現金及び現金同等物1,2002,200流動資産合計8,0008,100資産合計30,00031,000     (消去)    "
         "負債    (自動車等)    流動負債  有利子負債1,3002,300流動負債合計3,0003,100非流動負債  "
         "有利子負債1,4002,400退職給付に係る負債1,5002,500非流動負債合計4,0004,100  負債合計7,0007,200"
         "     (金融)    流動負債  有利子負債5,0006,000流動負債合計6,0006,100非流動負債  "
         "有利子負債7,0008,000退職給付に係る負債1,0101,020非流動負債合計9,0009,100  負債合計15,00025,000     (消去)")


class Fake:
    def __init__(self, text, code="7203"):
        self.code, self._text = code, text

    def text(self, _):
        return self._text


def test_split_balance_sheet_takes_this_year_and_grand_totals():
    out, prov = bi.toyota_split(Fake(SHEET))
    m = 1e6
    assert out["industrial_cash"] == 2000 * m and out["cash"] == 2200 * m
    assert out["industrial_debt"] == (2300 + 2400) * m and out["debt"] == 14000 * m
    # 資産合計 must not match 流動資産合計
    assert out["assets"] == 31000 * m and out["liabilities"] == 25000 * m
    assert out["equity"] == 6000 * m
    assert "MD&A" in prov["debt"]


def test_reworded_report_gives_no_split_instead_of_a_wrong_one(monkeypatch, capsys):
    monkeypatch.setattr(bi, "SPLITS", {"7203": bi.toyota_split})
    filing = facts.Filing("7203")
    monkeypatch.setattr(filing, "text", lambda _: "rewritten")
    out, _ = bi.finance_arm(filing)
    assert out["equity"] is None and out["industrial_debt"] is None
    assert "finance split not found" in capsys.readouterr().err


def committed():
    return json.loads(bi.OUT.read_text(encoding="utf-8"))["companies"]


def test_every_value_has_a_source():
    for code, c in committed().items():
        for scope, block in (("", c), ("finance.", c.get("finance") or {})):
            for key, value in block.items():
                if isinstance(value, float):
                    assert c["provenance"].get(scope + key), f"{code} {scope}{key} has no source"


def test_toyota_split_reconciles_with_the_consolidated_accounts():
    comps, c = facts.load_comps().get("7203"), committed().get("7203")
    if not comps or not c or comps["doc_id"] != c["doc_id"] or c["finance"]["equity"] is None:
        pytest.skip("no split for the current filing")
    f, fin = comps["financials"], c["finance"]
    assert fin["cash"] + fin["industrial_cash"] == pytest.approx(f["cash"], rel=1e-6)
    # The two halves lend to each other, so their debts add to a bit more.
    assert 1 <= (fin["debt"] + fin["industrial_debt"]) / f["total_debt"] < 1.03


def test_five_or_fewer_peers_bootstrap_to_the_full_range():
    """The claim in docs/METHODS.md: for n <= 5 the 95% bootstrap interval of the
    median IS the smallest and largest value, so its true coverage is 1 - 2^(1-n)."""
    for n in (2, 3, 4, 5):
        xs = [float(2 ** i) for i in range(n)]
        b = study.bootstrap_brute(xs)
        assert (b["lo"], b["hi"]) == (xs[0], xs[-1])
        assert study.coverage(n) == pytest.approx(1 - 2 ** (1 - n))
    six = [float(2 ** i) for i in range(6)]
    assert study.bootstrap_brute(six)["lo"] > six[0]


def test_holm_and_sign_test():
    assert study.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])
    assert study.sign_p(5, 0) == pytest.approx(0.0625)
    # Exhaustive check against the definition: all 2^6 coin sequences.
    seqs = list(itertools.product((0, 1), repeat=6))
    extreme = sum(min(sum(s), 6 - sum(s)) <= 1 for s in seqs) / len(seqs)
    assert study.sign_p(1, 5) == pytest.approx(extreme)


def test_harmonic_mean():
    assert study.harmonic([10, 20, 45]) == pytest.approx(3 / (0.1 + 0.05 + 1 / 45))
    assert math.isclose(study.harmonic([4.0, 4.0]), 4.0)
