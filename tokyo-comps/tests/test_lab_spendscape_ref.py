"""The Python reference of Spendscape's forecast (lab/spendscape_ref) against known answers.

The comparison with the shipped JavaScript is a test in Spendscape (tests/forecast-oracle.test.js),
fed by the file oracle.py writes; here the reference itself is held to hand-computed ledgers,
to scipy, to the standard library's calendar, and to the pinned hash both repositories share.
"""
import datetime as dt
import math

import pytest
from scipy import stats

from lab.spendscape_ref import forecast as fc
from lab.spendscape_ref import fuzz, oracle

# The same string is pinned in Spendscape's tests/forecast-oracle.test.js (ORACLE_SHA256).
ORACLE_SHA256 = "81d3b3c553b3bcff40234c9b6e0a6f65b79c6a3f1ed37cffca069f8d680a50d0"


def hand_ledger(everyday, rent=lambda k: 1000, start=(2026, 1), until=None):
    """Each month: RENT on the 1st, and MERCADONA on the 10th and the last day, half of `everyday` each."""
    rows = []
    for k, amount in enumerate(everyday):
        ordinal = start[0] * 12 + start[1] - 1 + k
        year, month = ordinal // 12, ordinal % 12 + 1
        rows.append((fc.days_from_civil(year, month, 1), -rent(k) * 100, 0))
        rows.append((fc.days_from_civil(year, month, 10), -amount * 50, 1))
        rows.append((fc.days_from_civil(year, month, fc.days_in_month(year, month)), -amount * 50, 1))
    if until is not None:
        rows = [row for row in rows if row[0] <= fc.days_from_civil(*until)]
    rows.sort()
    return fc.Ledger([r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows], ["RENT LANDLORD", "MERCADONA"])


SIX = [300, 500, 400, 600, 200, 450]      # median 425


def test_a_ledger_small_enough_to_forecast_by_hand():
    result = fc.forecast_spend(hand_ledger(SIX))
    assert result["status"] == "ok" and result["asOf"] == "2026-06-30" and result["currentMonth"] is None
    assert [m["month"] for m in result["months"]] == ["2026-07", "2026-08", "2026-09"]
    for month in result["months"]:
        assert (month["bills"], month["everyday"], month["point"]) == (1000.0, 425.0, 1425.0)
        assert 0 <= month["lo"] < 1425 < month["hi"]
    assert result["basis"]["bills"] == [{"merchant": "RENT LANDLORD", "cadence": "monthly", "amount": 1000.0, "usualDay": 1,
                                         "lastCharged": "2026-06", "due": ["2026-07", "2026-08", "2026-09"], "state": None}]
    assert result["backtest"]["firstLead"] == 1 and result["backtest"]["verdict"]["about"] == "months"


def test_the_month_in_progress_adds_what_is_spent_to_what_is_still_to_come():
    # Cut on 12 July: rent (1000) and the first half of the groceries are in. Still to come: the median over
    # six months of what each spent after its 12th with the rent left out, i.e. the median of the halves, 212.50.
    ledger = hand_ledger(SIX + [500], until=(2026, 7, 12))
    current = fc.forecast_spend(ledger)["currentMonth"]
    assert current == {"month": "2026-07", "spentSoFar": 1250.0, "point": 1462.5, "lo": current["lo"], "hi": current["hi"],
                       "billsDue": 0.0, "everydayRest": 212.5}
    assert 1250.0 <= current["lo"] < 1462.5 < current["hi"]


def test_the_day_of_the_statement_is_the_day_the_month_is_counted_from():
    # Seven complete months, then only July's rent on the 1st. Not told: it is the 1st, and a whole month of groceries
    # (median 425) is still to come. Told the 12th: the first half was due on the 10th and did not come, so 212.50 is.
    ledger = hand_ledger(SIX + [500], until=(2026, 7, 1))
    assert fc.forecast_spend(ledger)["currentMonth"]["point"] == 1425.0
    told = fc.forecast_spend(ledger, through=fc.days_from_civil(2026, 7, 12))
    assert told["asOf"] == "2026-07-12" and told["dayKnown"] is True and told["basis"]["currentMonth"] == {"day": 12}
    assert (told["currentMonth"]["spentSoFar"], told["currentMonth"]["point"]) == (1000.0, 1212.5)
    # Earlier months are replayed on the 12th itself; when the day is not known, on their last row by then, the 10th.
    assert {fold["day"] for fold in told["backtest"]["currentMonth"]["folds"]} == {12}
    untold = fc.forecast_spend(hand_ledger(SIX + [500], until=(2026, 7, 12)))
    assert {fold["day"] for fold in untold["backtest"]["currentMonth"]["folds"]} == {10}
    # Told a day of the next month, July is complete and August has begun with nothing in it.
    august = fc.forecast_spend(ledger, through=fc.days_from_civil(2026, 8, 2))
    assert august["currentMonth"]["month"] == "2026-08" and august["backtest"]["completeMonths"] == 7
    assert "not before its last row" in fc.forecast_spend(ledger, through=ledger.day[-1] - 1)["reason"]


def test_the_range_is_the_formula_of_the_design_document():
    # No misses measured: the spread is the prior alone, 0.1 on the square-root scale counted three times.
    lo, hi = fc.range_around(1_000_000.0, 1_000_000.0, [], 0.8)
    t = stats.t.ppf(0.9, 3)
    reach = t * math.sqrt(1_000_000.0 / 3) * math.sqrt(3 * 0.01)
    assert lo == pytest.approx((1000 - reach) ** 2, rel=1e-6) and hi == pytest.approx((1000 + reach) ** 2, rel=1e-6)
    # Misses below widen the lower side only, each counted twice (a side sees half of them).
    lo2, hi2 = fc.range_around(1_000_000.0, 1_000_000.0, [-0.2, -0.2], 0.8)
    t5 = stats.t.ppf(0.9, 5)
    assert hi2 == pytest.approx((1000 + t5 * math.sqrt(1e6 / 5) * math.sqrt(0.03)) ** 2, rel=1e-6)
    assert lo2 == pytest.approx((1000 - t5 * math.sqrt(1e6 / 5) * math.sqrt(0.03 + 4 * 0.04)) ** 2, rel=1e-6)
    assert fc.range_around(100.0, 1_000_000.0, [-3, -3, -3], 0.95)[0] == 0.0      # never below nothing


@pytest.mark.parametrize("dof", [3, 4, 5, 8, 15, 27, 51])
@pytest.mark.parametrize("p", [0.55, 0.75, 0.9, 0.975, 0.995])
def test_the_t_quantile_without_a_gamma_function_equals_scipys(p, dof):
    # Simpson's rule with 64 steps: measured error at most 5e-7 of the value up to the 99% range
    # (largest at 4 degrees of freedom), 3e-6 at 99.9%. On a range in money that is far below a cent.
    assert fc.t_quantile(p, dof) == pytest.approx(stats.t.ppf(p, dof), rel=1e-6)


def test_chance_of_at_most_is_the_binomial_distribution_function():
    for hits, n, level in [(0, 5, 0.8), (3, 5, 0.8), (17, 24, 0.8), (24, 24, 0.5), (10, 12, 0.95)]:
        assert fc.chance_of_at_most(hits, n, level) == pytest.approx(stats.binom.cdf(hits, n, level), rel=1e-10)


def test_calendar_agrees_with_the_standard_library():
    epoch = dt.date(1970, 1, 1)
    for number in list(range(-800, 800, 37)) + list(range(10_000, 30_000, 97)):
        date = epoch + dt.timedelta(days=number)
        assert fc.civil_from_day(number) == (date.year, date.month, date.day)
        assert fc.days_from_civil(date.year, date.month, date.day) == number
    assert fc.days_in_month(2024, 2) == 29 and fc.days_in_month(2100, 2) == 28 and fc.days_in_month(2000, 2) == 29


def test_rounding_is_javascripts_not_pythons():
    assert [fc.js_round(x) for x in (0.5, 1.5, 2.5, -0.5, -1.5, 2.4999, -2.5001)] == [1, 2, 3, 0, -1, 2, -3]
    assert fc.units(12345.5) == 123.46 and fc.round4(0.12345) == 0.1235


def test_bills_follow_the_rules_in_words():
    charges = fc.Charges(month=[10, 11, 12], day=[3, 5, 4], cents=[1000.0, 1100.0, 1250.0])
    bill = fc.bill_from(7, charges, 12)
    assert bill is not None and (bill.period, bill.amount, bill.usual_day, bill.stopped) == (1, 1250.0, 5, False)
    assert fc.bill_from(7, charges, 13).stopped                                   # due in 13, did not come
    assert fc.bill_from(7, fc.Charges([10, 11, 12], [3, 3, 3], [1000.0, 1100.0, 1251.0]), 12) is None   # spread above 1.25
    assert fc.bill_from(7, fc.Charges([11, 12], [3, 3], [1000.0, 1000.0]), 12) is None               # two charges a month apart
    assert fc.bill_from(7, fc.Charges([6, 9, 12], [3, 3, 3], [50.0, 50.0, 50.0]), 12).period == 3
    assert fc.bill_from(7, fc.Charges([0, 12], [3, 3], [500.0, 549.0]), 12).period == 12
    assert fc.bill_from(7, fc.Charges([0, 12], [3, 3], [500.0, 551.0]), 12) is None                  # yearly: within 10%
    assert fc.bill_from(7, fc.Charges([0, 5, 12, 24], [3, 3, 3, 3], [500.0] * 4), 24) is None        # a charge in the year before
    assert fc.bill_from(7, fc.Charges([10, 11, 12], [3, 3, 3], [10.0] * 3), 10 + 24).stopped
    assert fc.bill_from(7, fc.Charges([10, 11, 12], [3, 3, 3], [10.0] * 3), 10 + 25) is None         # older than the lookback


def test_refusals_say_why():
    assert fc.forecast_spend(fc.Ledger([], [], [], []))["reason"] == "There are no transactions to forecast from."
    short = fc.forecast_spend(hand_ledger(SIX[:3]))
    assert short["status"] == "insufficient" and "This ledger has 3." in short["reason"]
    assert short["backtest"]["completeMonths"] == 3
    assert "25 was asked for" in fc.forecast_spend(hand_ledger(SIX), horizon=25)["reason"]
    assert "1.5 was asked for" in fc.forecast_spend(hand_ledger(SIX), horizon=1.5)["reason"]
    assert "and 1 was asked for" in fc.forecast_spend(hand_ledger(SIX), level=1)["reason"]
    with pytest.raises(ValueError, match="sorted"):
        fc.Ledger([2, 1], [0, 0], [0, 0], ["A"])


def test_a_replayed_forecast_is_the_forecast_of_the_ledger_cut_there():
    """The replay has no method of its own: every fold equals a real forecast on the shorter ledger."""
    for seed in range(40):
        ledger, _ = fuzz.random_ledger(1_000_003 * 5 + seed)
        result = fc.forecast_spend(ledger, horizon=2)
        if result["status"] == "ok" and result["currentMonth"] is None and len(result["backtest"]["folds"]) > 12:
            break
    else:
        pytest.fail("no suitable ledger among the seeds")
    checked = 0
    for fold in result["backtest"]["folds"]:
        year, month = (int(part) for part in fold["madeAfter"].split("-"))
        end = fc.days_from_civil(year, month, fc.days_in_month(year, month))
        earlier = oracle.cut(ledger, end)
        if earlier.day[-1] < end - 2:
            continue                       # that month's rows stop early: the shorter ledger alone could not tell it was complete
        then = fc.forecast_spend(earlier, horizon=fold["lead"])
        if then["status"] != "ok":
            assert then["backtest"]["completeMonths"] < fc.MIN_MONTHS     # the page waits for four months; the replay scores three
            continue
        shown = then["months"][fold["lead"] - 1]
        assert (shown["month"], shown["point"], shown["lo"], shown["hi"]) == (fold["month"], fold["point"], fold["lo"], fold["hi"])
        checked += 1
    assert checked >= 8


def test_the_oracle_file_is_deterministic_and_pinned():
    text = oracle.dumps(oracle.build())
    assert text == oracle.dumps(oracle.build())
    assert oracle.sha256(text) == ORACLE_SHA256, "the oracle changed: regenerate Spendscape's fixture and update both pins"


def test_the_oracle_reaches_every_kind_of_result():
    seen = set()
    for case in oracle.build()["cases"]:
        for call in case["calls"]:
            expected = call["expected"]
            seen.add(expected["status"])
            if expected["status"] != "ok":
                continue
            seen.add("in progress" if expected["currentMonth"] else "complete")
            seen.update(bill["cadence"] for bill in expected["basis"]["bills"])
            seen.update(f"state {bill['state']}" for bill in expected["basis"]["bills"])
            seen.add(f"holds {expected['backtest']['verdict']['holds']}")
            if expected["basis"]["stopped"]:
                seen.add("stopped")
    assert seen >= {"ok", "insufficient", "in progress", "complete", "monthly", "quarterly", "yearly", "state arrived",
                    "state due", "state missed", "state None", "holds True", "holds None", "stopped"}
