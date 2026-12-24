"""lab/household: the pieces of the household studies against answers known by hand. The studies themselves
are simulation and their results are in lab/out/household; nothing here is a finding about a real household."""
import numpy as np
import pytest

from lab import config
from lab.household import study
from lab.spendscape_ref import forecast as fc


def test_tsb_by_hand():
    assert study.tsb([]) == 0.0 and study.tsb([0, 0, 0]) == 0.0
    assert study.tsb([100]) == 100.0
    assert study.tsb([100, 100, 100]) == pytest.approx(100.0)
    # one empty month: the chance falls by beta, the size stays
    assert study.tsb([100, 0]) == pytest.approx((1 - config.TSB_BETA) * 100)
    # then a month of 200: chance back up by beta of the gap, size moves alpha of the way
    chance = (1 - config.TSB_BETA) + config.TSB_BETA * config.TSB_BETA
    assert study.tsb([100, 0, 200]) == pytest.approx(chance * (100 + config.TSB_ALPHA * 100))
    assert study.tsb([0, 0, 50]) == pytest.approx(config.TSB_BETA * 50)
    # a merchant that stopped fades towards nothing, which a mean over all months does not
    assert study.tsb([100] * 6 + [0] * 12) < 100 * (1 - config.TSB_BETA) ** 11


def test_reconciliation_makes_the_parts_add_up_and_trusts_the_steadier_forecast():
    rng = np.random.default_rng(0)
    # The total's own forecast is exact in the past; the two parts' forecasts are noisy.
    errors = np.column_stack([rng.normal(0, 0.01, 200), rng.normal(0, 5, 200), rng.normal(0, 5, 200)])
    assert study.mint(np.array([100.0, 70.0, 50.0]), errors) == pytest.approx(100.0, abs=0.1)
    # The other way round: the parts are exact, the total is noisy.
    errors = np.column_stack([rng.normal(0, 5, 200), rng.normal(0, 0.01, 200), rng.normal(0, 0.01, 200)])
    assert study.mint(np.array([100.0, 70.0, 50.0]), errors) == pytest.approx(120.0, abs=0.1)
    # Forecasts that already add up are left alone.
    errors = rng.normal(0, 1, (50, 3))
    assert study.mint(np.array([120.0, 70.0, 50.0]), errors) == pytest.approx(120.0)


def test_the_shrunk_covariance_keeps_variances_and_is_positive_definite_with_few_rows():
    rng = np.random.default_rng(1)
    errors = rng.normal(0, [1.0, 2.0, 3.0, 4.0, 5.0], (4, 5))            # fewer rows than columns
    shrunk = study.shrunk_covariance(errors)
    assert np.diag(shrunk) == pytest.approx(errors.var(axis=0, ddof=1))
    assert np.all(np.linalg.eigvalsh(shrunk) > 0)
    many = rng.multivariate_normal([0, 0], [[1, 0.8], [0.8, 1]], 5000)
    assert study.shrunk_covariance(many)[0, 1] == pytest.approx(0.8, abs=0.05)      # with much data it hardly shrinks


def household(months=14):
    """Rent on the 1st, a supermarket twice a week, a bookshop in every third month; cut at the end of a month."""
    day0 = fc.days_from_civil(2024, 1, 1)
    rows = []
    for m in range(months):
        year, month = 2024 + m // 12, m % 12 + 1
        first = fc.days_from_civil(year, month, 1)
        rows.append((first, -90000, 0, 1))
        rows += [(first + d, -2500 - 100 * (d % 5), 1, 3) for d in range(1, fc.days_in_month(year, month), 3)]
        if m % 3 == 0:
            rows.append((first + 14, -4000, 2, 7))
        rows.append((first + fc.days_in_month(year, month) - 1, 250000, 3, 0))
    rows.sort()
    cut = fc.days_from_civil(2024 + (months - 2) // 12, (months - 2) % 12 + 1, 28)
    cut = fc.days_from_civil(2025, 1, 31)
    assert day0 < cut
    return {"k": 0, "shape": "steady", "cut": cut, "merchants": ["RENT", "MARKET", "BOOKS", "PAYROLL"],
            "categories": [str(k) for k in range(12)], "day": [r[0] for r in rows], "cents": [r[1] for r in rows],
            "merchant": [r[2] for r in rows], "category": [r[3] for r in rows]}


def test_one_household_sees_only_the_rows_up_to_its_cut_and_scores_the_month_after():
    h = household()
    row = study.one_household(h)
    assert row is not None and row["months"] == 13
    truth = -sum(c for d, c in zip(h["day"], h["cents"]) if c < 0 and fc.civil_from_day(d)[:2] == (2025, 2)) / 100
    assert row["truth"] == pytest.approx(truth) and row["truth"] > 900
    later = dict(h, cents=[c if d <= h["cut"] else c * 50 for d, c in zip(h["day"], h["cents"])])
    again = study.one_household(later)
    assert {k: v for k, v in again.items() if k != "truth"} == {k: v for k, v in row.items() if k != "truth"}
    assert again["truth"] == pytest.approx(50 * truth)
    # the parts of this household are steady, so every method lands near the truth
    for name in ("shipped", "bottom_up", "mint", "tsb"):
        assert row[name] == pytest.approx(truth, rel=0.08), name


def test_one_companys_rows_are_grouped_by_how_many_of_the_last_six_months_had_a_charge():
    rows = {r["active"]: r for r in study.sparse_rows(household())}
    # rent and the supermarket are there every month, the bookshop in 2 of the last 6 (it has too few charges to be studied
    # at SPARSE_MIN_ROWS = 6, so it is left out)
    assert set(rows) == {6}
    h = household(months=20)
    h["cut"] = fc.days_from_civil(2025, 7, 31)
    by_merchant = study.sparse_rows(h)
    assert sorted(r["active"] for r in by_merchant) == [2, 6, 6]
    books = next(r for r in by_merchant if r["active"] == 2)
    assert books["truth"] == 0.0 and books["last"] == 40.0 and books["scale"] == pytest.approx(80 / 6)


def test_the_judgement_applies_the_registered_bar():
    rows = []
    for k in range(400):
        kind = study.EVERYDAY[k % 6] if k % 3 else "big shift"
        rows.append({"shape": kind, "truth": 1000.0, "typical": 1000.0, "lo": 800.0, "hi": 1300.0, "shipped": 1100.0, "last": 1300.0,
                     "bottom_up": 1094.0, "mint": 1110.0, "tsb": 1050.0 if kind != "big shift" else 1150.0})
    judged = study.judge_hq1(rows)
    assert judged["shipped"]["miss_everyday"] == pytest.approx(0.1) and judged["shipped"]["range80_everyday"] == 1.0
    bottom_up, tsb = judged["candidates"]["bottom_up"], judged["candidates"]["tsb"]
    assert bottom_up["relative_gain_everyday"] == pytest.approx(0.06) and bottom_up["clears_the_bar_on_points"]
    assert tsb["relative_gain_everyday"] == pytest.approx(0.5) and tsb["worst_kind"] == "big shift"
    assert tsb["relative_gain_by_kind"]["big shift"] == pytest.approx(-0.5) and not tsb["clears_the_bar_on_points"]   # much worse on one kind
    assert not judged["candidates"]["mint"]["clears_the_bar_on_points"] and not judged["candidates"]["last"]["clears_the_bar_on_points"]
