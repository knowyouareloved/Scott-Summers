"""The comparison of the companies' numbers with the others (guidance/compare.py): signs, limits, the clusters, and what it must not say."""
import json

import numpy as np
import pandas as pd
import pytest
from scipy import stats

from guidance import compare, config, power, unseen_power


def made_up(n=90, g=15, edge=0.0, seed=1):
    rng = np.random.default_rng(seed)
    a, b = np.abs(rng.normal(0, 1, n)) * np.exp(-edge), np.abs(rng.normal(0, 1, n))
    return a, b, [f"industry-{k % g}" for k in range(n)]


def test_z_is_above_zero_where_the_first_side_is_closer_and_zero_for_a_tie():
    assert compare.z(np.array([0.0, 1.0, 2.0, 0.0]), np.array([1.0, 1.0, 1.0, 0.0])).tolist() == [1.0, 0.0, pytest.approx(-1 / 3), 0.0]


def test_a_company_a_thousand_times_as_large_changes_nothing():
    a, b, industries = made_up()
    scale = np.where(np.arange(len(a)) == 0, 1000.0, 1.0)
    assert compare.one_year(a, b, industries).mean_z == pytest.approx(compare.one_year(a * scale, b * scale, industries).mean_z)


def test_changing_the_sides_changes_the_sign_and_nothing_else():
    a, b, industries = made_up(edge=0.4)
    one, other = compare.one_year(a, b, industries), compare.one_year(b, a, industries)
    assert (one.mean_z, one.low, one.high, one.a_closer) == (pytest.approx(-other.mean_z), pytest.approx(-other.high), pytest.approx(-other.low), other.b_closer)


def test_the_standard_error_is_the_text_book_one_when_every_company_is_its_own_industry():
    v = np.random.default_rng(2).normal(0.1, 1, 50)
    mean, error, g = compare.clustered(v, [str(k) for k in range(50)])
    assert g == 50 and mean == pytest.approx(v.mean()) and error == pytest.approx(v.std(ddof=1) / np.sqrt(50))


def test_companies_that_only_repeat_their_industry_count_once():
    v = np.random.default_rng(3).normal(0, 1, 12)
    once = compare.clustered(v, list("abcdefghijkl"))
    five = compare.clustered(np.repeat(v, 5), [c for c in "abcdefghijkl" for _ in range(5)])
    assert five[1] == pytest.approx(once[1])


@pytest.mark.parametrize("edge, said", [(1.2, compare.CLOSER), (-1.2, compare.OTHER), (0.0, compare.CANNOT_TELL)])
def test_the_three_verdicts(edge, said):
    assert compare.verdict(compare.one_year(*made_up(edge=edge))) == said


def test_no_verdict_from_too_few_companies_or_industries():
    assert compare.verdict(compare.one_year(*made_up(n=config.MIN_SCORED - 1, edge=3))) == compare.TOO_FEW
    assert compare.verdict(compare.one_year(*made_up(g=config.MIN_INDUSTRIES - 1, edge=3))) == compare.TOO_FEW


def test_z_alone_is_not_enough():
    """Closer for nearly everybody and far off for one: z says closer, the mean miss does not, and the verdict stays open."""
    a, b, industries = made_up(edge=1.5)
    a[0] = 500.0
    r = compare.one_year(a, b, industries)
    assert r.low > 0 and r.miss_a > r.miss_b and compare.verdict(r) == compare.CANNOT_TELL


def test_a_missing_number_stops_it():
    a, b, industries = made_up()
    a[3] = np.nan
    with pytest.raises(ValueError):
        compare.one_year(a, b, industries)


def test_the_weight_is_found_again():
    rng = np.random.default_rng(4)
    n = 4000
    company, model, width = rng.normal(0, 1, n), rng.normal(0, 1, n), np.exp(rng.normal(0, 0.3, n))
    truth = 0.2 + 0.7 * company + 0.3 * model + rng.normal(0, 0.1, n) * width
    w = compare.weight_of_model(truth, company, model, width, [str(k % 40) for k in range(n)])
    assert w.low < 0.3 < w.high and w.high - w.low < 0.05 and w.common == pytest.approx(0.2, abs=0.02)


def test_the_weight_is_refused_when_the_model_repeats_the_company():
    x = np.random.default_rng(5).normal(0, 1, 60)
    with pytest.raises(ValueError):
        compare.weight_of_model(x + 1, x, x, np.ones(60), [str(k % 12) for k in range(60)])


def test_the_borrowed_scatter_is_the_workshops():
    assert list(config.BORROWED) == power.past_means()


def test_one_year_cannot_reach_the_evidence_for_a_rule():
    assert compare.over_years([max(config.BORROWED)])[0] < 20


def test_the_fast_verdicts_of_the_simulation_are_those_of_the_score():
    rng = np.random.default_rng(6)
    n, industries = 100, np.array([f"i{k % 14}" for k in range(100)])
    a, b = np.abs(rng.normal(0, 0.8, (60, n))), np.abs(rng.normal(0, 1, (60, n)))
    used = rng.random((60, n)).argsort(1) < 75
    mean, closer, other = power.many_verdicts(a, b, used, industries)
    for k in range(60):
        r = compare.one_year(a[k][used[k]], b[k][used[k]], industries[used[k]])
        assert mean[k] == pytest.approx(r.mean_z)
        assert compare.verdict(r) == (compare.CLOSER if closer[k] else compare.OTHER if other[k] else compare.CANNOT_TELL)


def test_the_committed_power_is_what_the_program_gives():
    assert power.main(["--check"]) == 0


def test_the_odds_in_the_protocol_are_the_simulated_ones():
    result = json.loads((power.OUT / "power.json").read_text(encoding="utf-8"))
    page = (power.ROOT / "docs" / "GUIDANCE.md").read_text(encoding="utf-8")
    columns = [("company, plain sum: closer", 1.0, "fair"), ("company, plain sum: closer", 1.6, "fair"), ("company, plain sum: closer", 1.6, "cautious"),
               ("company, plain sum: closer", 1.6, "optimistic"), ("company, model: closer", 1.6, "fair"), ("company, model: closer", 1.6, "cautious")]
    for n, label, rows in ((102, "102", "rows"), (60, "60", "rows"), (45, "45", "rows"), (45, f"45, from {power.FEW} industries only", "rows_few_industries")):
        cells = [next(r[name] for r in result[rows] if (r.get("target", "R"), r["n"], r["ratio"], r["world"]) == ("R", n, ratio, world)) for name, ratio, world in columns]
        assert f"| {label} | " + " | ".join(f"{100 * v:.0f}%" for v in cells) + " |" in page


def test_the_false_alarm_is_near_its_level_only_for_the_claim_that_is_made():
    rows = json.loads((power.OUT / "power.json").read_text(encoding="utf-8"))["false_alarms"]
    assert rows[0]["luck"] == 0 and rows[0]["industries as clusters"] < 0.035
    assert rows[-1]["industries as clusters"] > 0.2


def test_the_committed_figures_on_unseen_companies_are_what_the_program_gives():
    assert unseen_power.main(["--check"]) == 0


def test_the_pieces_of_a_made_up_market_are_found_again():
    rng = np.random.default_rng(8)
    year, industry, company = 0.08, 0.10, 0.25
    rows = []
    shock = rng.normal(0, year, 60)
    for y in range(60):
        together = rng.normal(0, industry, 15)
        rows += [(y, f"i{k % 15}", str(k), 0.1 + shock[y] + together[k % 15] + rng.normal(0, company)) for k in range(120)]
    p = unseen_power.pieces(pd.DataFrame(rows, columns=["cohort", "sector", "code", "z"]))
    assert (p["year"], p["industry_year"], p["company"]) == (pytest.approx(float(shock.std(ddof=1)), abs=0.02), pytest.approx(industry, abs=0.015), pytest.approx(company, abs=0.01))
    assert p["industry_always"] < 0.03


def test_the_quantile_is_the_one_for_two_sides():
    a, b, industries = made_up()
    r = compare.one_year(a, b, industries)
    assert (r.high - r.mean_z) / (r.mean_z / r.t) == pytest.approx(stats.t.ppf(0.975, r.industries - 1))
