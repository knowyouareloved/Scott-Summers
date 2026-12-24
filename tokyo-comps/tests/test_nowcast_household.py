"""The household month in progress (docs/NOWCAST.md, Part H): every entry's arithmetic on a ledger written by hand,
what "told the day" changes, and the registered bar on rows whose answer is known. Simulation only."""
import copy

import numpy as np
import pytest

from lab.spendscape_ref import forecast as fc
from nowcast import config, household


def ledger(months=9, skip_after=None, groceries=10):
    """Rent 1,000 on the 1st and groceries every day, from January 2025. In the last month, with `skip_after`, the
    daily rows stop after that day and resume on the 12th (a statement with a gap)."""
    day, cents, merchant = [], [], []
    for m in range(1, months + 1):
        for d in range(1, fc.days_in_month(2025, m) + 1):
            last = m == months
            if d == 1:
                day.append(fc.days_from_civil(2025, m, d)), cents.append(-100000), merchant.append(0)
            if not (last and skip_after is not None and skip_after < d < 12):
                day.append(fc.days_from_civil(2025, m, d)), cents.append(-groceries * 100), merchant.append(1)
    return {"k": 0, "shape": "steady", "cut": fc.days_from_civil(2025, months, 15), "day": day, "cents": cents, "merchant": merchant,
            "merchants": ["RENT", "GROCER"]}


def at(rows, d):
    return next(r for r in rows if r["d"] == d)


def test_every_entry_is_the_arithmetic_it_is_named_for():
    rows = household.one_household(ledger())                # target: September 2025 (30 days); August had 31
    assert [r["d"] for r in rows] == list(config.HOUSEHOLD_DAYS)
    r = at(rows, 10)
    assert r["truth"] == pytest.approx(1000 + 30 * 10) and r["so_far"] == pytest.approx(1000 + 10 * 10)
    assert r["last"] == pytest.approx(1000 + 31 * 10), "August"
    assert r["pace"] == pytest.approx(1100 * 30 / 10), "the rent paid on the 1st, extrapolated: why pace is a poor rule"
    assert r["typical"] == r["median6"] == pytest.approx(np.median([1000 + n * 10 for n in (31, 30, 31, 30, 31, 31)]))
    assert r["sofar_rest"] == pytest.approx(1100 + np.median([n * 10 - 100 for n in (31, 30, 31, 30, 31, 31)]))
    assert r["start"] == pytest.approx(1000 + 310), "the engine's next-month forecast at the end of August: the bill plus the usual rest"
    assert r["shipped"] == pytest.approx(1100 + np.median([n * 10 - 100 for n in (31, 30, 31, 30, 31, 31)])), "spent so far + usual rest; the bill has arrived"
    assert r["last_row"] == 10 and r["told"] == r["shipped"], "a row on day d: the engine already stands on d"
    assert r["shipped_lo"] >= r["so_far"] - 0.005


def test_told_the_day_counts_from_d_and_the_shipped_figure_from_the_last_row():
    rows = household.one_household(ledger(skip_after=3))    # in September nothing between the 4th and the 11th
    r = at(rows, 10)
    assert r["last_row"] == 3 and r["so_far"] == pytest.approx(1000 + 3 * 10)
    usual_after = lambda d: np.median([n * 10 - d * 10 for n in (31, 30, 31, 30, 31, 31)])          # noqa: E731
    assert r["shipped"] == pytest.approx(1030 + usual_after(3)), "the engine thinks it is the 3rd"
    assert r["told"] == pytest.approx(1030 + usual_after(10)), "told that it is the 10th, it expects a week less of groceries"
    assert r["sofar_rest"] == pytest.approx(r["told"]), "the arithmetic rule knew the day all along"
    assert at(rows, 5)["last_row"] == 3 and at(rows, 15)["last_row"] == 15 and at(rows, 15)["told"] == at(rows, 15)["shipped"]


def test_a_household_without_a_typical_month_is_not_measured():
    h = ledger(months=3)
    h["cents"] = [0] * len(h["cents"])
    assert household.one_household(h) is None


# ---- the bar, on rows whose answer is known ----

def made_up(shipped_bias=0.0, late=0.0, told_gain=0.0, n=180, seed=3):
    """Rows in which the truth is 1,000 for everyone; each entry misses by a known size (as a share of 1,000)."""
    rng = np.random.default_rng(seed)
    kinds = [*household.EVERYDAY, "big shift", "strong trend", "strong season"]
    rows = []
    for k in range(n):
        sign = rng.choice([-1.0, 1.0])
        noise = abs(rng.normal(1.0, 0.2))
        for d in config.HOUSEHOLD_DAYS:
            size = 0.10 * (30 - d) / 25 * noise                      # the arithmetic rule's miss shrinks through the month
            worse = 1 + shipped_bias + (late if d >= 20 else 0.0)
            half = 1.2 * 0.10 * (30 - d) / 25                        # holds for a household whose miss is under 1.2 typical misses: about 84%
            shipped = 1000 + sign * 1000 * size * worse
            told = 1000 + sign * 1000 * size * worse * (1 - told_gain)
            rows.append({"k": k, "shape": kinds[k % 9], "d": d, "length": 30, "last_row": d, "typical": 1000.0, "truth": 1000.0, "so_far": 30.0 * d,
                         "last": 1000 + sign * 200 * noise, "pace": 1000 + 3000 * noise / d, "start": 1000 + sign * 120 * noise,
                         "median6": 1000 + sign * 125 * noise, "sofar_rest": 1000 + sign * 1000 * size,
                         "shipped": shipped, "shipped_lo": shipped - 1000 * half, "shipped_hi": shipped + 1000 * half,
                         "told": told, "told_lo": told - 1000 * half * (1 - told_gain), "told_hi": told + 1000 * half * (1 - told_gain)})
    return rows


def test_the_bar_passes_a_figure_that_is_level_with_arithmetic_and_honest():
    found = household.judge(made_up(), resamples=200)
    assert found["bar"]["shipped"]["passes"] and found["bar"]["told"]["passes"]
    assert not found["bar"]["told_replaces_shipped"]["passes"], "level with the shipped figure is not 5% better"
    day = found["days"]["15"]["groups"]["everyday"]
    assert day["n"] == 120 and day["against"]["shipped"]["sofar_rest"]["gain"] == pytest.approx(0.0, abs=1e-12)


def test_condition_two_fails_when_the_figure_is_worse_than_arithmetic_late_in_the_month():
    found = household.judge(made_up(late=0.03), resamples=200)
    bar = found["bar"]["shipped"]
    assert bar["2_not_worse_than_arithmetic"] == {"5": True, "10": True, "15": True, "20": False, "25": False} and not bar["passes"]
    assert all(bar["1_beats_last_and_pace"].values()) and all(bar["3_range_honest"].values()) and bar["4_narrows_and_coherent"]


def test_condition_three_fails_on_a_range_that_is_too_narrow_or_too_wide():
    rows = made_up()
    for r in rows:
        r["shipped_lo"], r["shipped_hi"] = r["shipped"] - 1.0, r["shipped"] + 1.0
    assert not any(household.judge(rows, resamples=100)["bar"]["shipped"]["3_range_honest"].values())
    for r in rows:
        r["shipped_lo"], r["shipped_hi"] = 0.0, 5000.0
    found = household.judge(rows, resamples=100)["bar"]["shipped"]
    assert not any(found["3_range_honest"].values()), "a range that always holds is not an 80% range"
    assert not found["4_narrows_and_coherent"], "and it does not narrow, and starts below what is already spent"


def test_the_nominee_replaces_only_when_it_is_five_percent_better_on_three_days():
    assert household.judge(made_up(told_gain=0.08), resamples=300)["bar"]["told_replaces_shipped"]["passes"]
    rows = made_up(told_gain=0.08)
    for r in rows:
        if r["d"] <= 15:
            r["told"] = r["shipped"]
    h6 = household.judge(rows, resamples=300)["bar"]["told_replaces_shipped"]
    assert h6["days_better"] == 2 and not h6["passes"]


def test_more_than_one_household_in_ten_without_a_figure_fails_the_day():
    rows = made_up()
    for r in rows:
        if r["d"] == 5 and r["k"] % 5 == 0:
            r["shipped"] = r["shipped_lo"] = r["shipped_hi"] = None
    found = household.judge(rows, resamples=100)
    assert found["days"]["5"]["without_a_figure"] == 36 and not found["bar"]["shipped"]["enough_households_with_a_figure"]["5"]
    assert found["days"]["5"]["groups"]["everyday"]["n"] < 120, "every entry is judged on the households that have a figure"


def test_the_judgement_is_seeded():
    rows = made_up()
    assert household.judge(copy.deepcopy(rows), resamples=100) == household.judge(rows, resamples=100)
    assert "SIMULATED" in household.markdown(household.judge(rows, resamples=50), "made up").splitlines()[0]
