"""tide/: the total of all companies while their reports arrive. Exact answers on small cases, and nothing from after the day."""
import datetime as dt
import json
from dataclasses import replace

import numpy as np
import pytest

from guidance import together
from tide import config, flow, known, margins, study
from tide.basket import Basket, Row

D = dt.date


def test_a_margin_is_a_map_there_and_back_with_tails_no_thinner_than_normal():
    q = np.array([1.0, 1.2, 1.3, 1.4, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 1.95, 2.0, 2.2, 2.4, 2.6, 3.0])
    z = np.linspace(-5, 5, 101)
    x = margins.values(q, z)
    assert np.all(np.diff(x) > 0)
    assert np.allclose([margins.score(q, v) for v in x], z)
    assert np.allclose(margins.values(q, margins.KNOTS), q)
    normal = 3 + 2 * margins.KNOTS
    assert np.allclose(margins.values(normal, z), 3 + 2 * z)
    assert margins.values(q, np.array([-5.0]), floor=0.9)[0] == 0.9
    flat = np.where(np.arange(19) < 5, 1.0, q)
    assert margins.score(flat, 1.0) == pytest.approx(np.mean(margins.KNOTS[:5]))


def test_shared_parts_given_what_was_seen_are_the_exact_conditional_normal():
    rng = np.random.default_rng(1)
    industry = np.array([0, 0, 0, 1, 1, 2, 2, 2, 2, 3])
    z, seen = 1.3 * rng.normal(size=10), np.array([1, 1, 0, 1, 0, 0, 0, 0, 1, 0], dtype=bool)
    ry, rs, many = 0.23, 0.31, 200_000
    shared = flow.Shared(np.full(many, ry), np.full(many, rs), np.ones(many), 1, (ry, rs, 1.0))
    for stretch in (None, np.full(many, 1.7)):                      # a stretch of the scores is the same as smaller scores
        y, s = flow.given(shared, z, seen, industry, rng.normal(size=many), rng.normal(size=(many, 5)), stretch)
        x = np.sqrt(ry) * y[:, None] + np.sqrt(rs) * s[:, industry] + np.sqrt(1 - ry - rs) * rng.normal(size=(many, 10))
        cov = ry + rs * (industry[:, None] == industry) + (1 - ry - rs) * np.eye(10)
        gain = cov[np.ix_(~seen, seen)] @ np.linalg.inv(cov[np.ix_(seen, seen)])
        wanted = gain @ z[seen] / (1.0 if stretch is None else 1.7)
        assert np.allclose(x[:, ~seen].mean(axis=0), wanted, atol=0.012)
        assert np.allclose(np.cov(x[:, ~seen].T), cov[np.ix_(~seen, ~seen)] - gain @ cov[np.ix_(seen, ~seen)], atol=0.012)


def _season(baskets, draws=400):
    industries = sorted({r.sector for b in baskets for r in b.rows})
    now = baskets[-1]
    return flow.Season(now, flow.learn_all(baskets[:-1], now.opens, industries, draws, "test"), industries, draws)


@pytest.mark.parametrize("way", config.WAYS)
def test_nothing_filed_after_the_day_moves_the_total_of_the_day(way):
    baskets = known.market(known.World(), 3)
    now = baskets[-1]
    for day in (now.opens, D(now.year, 9, 1), D(now.year, 11, 6), D(now.year + 1, 6, 20)):
        def absurd(r):
            if r.half_day > day:
                r = replace(r, hier=r.hier + 5, plain=1e20, share=1e20, floor=40.0)
            return replace(r, truth=1e20) if r.truth_day > day else r
        planted = replace(now, rows=tuple(absurd(r) for r in now.rows))
        assert any(a is not b for a, b in zip(planted.rows, now.rows)) and planted.truth > 1e19
        assert np.array_equal(_season(baskets).total(day, way), _season([*baskets[:-1], planted]).total(day, way))
        assert flow.rules(planted, day) == flow.rules(now, day)


def test_an_earlier_year_teaches_only_what_had_been_filed_by_the_opening_day():
    baskets = known.market(known.World(), 4)
    late = baskets[-2]
    slow = replace(late, rows=tuple(replace(r, truth=r.truth * 3, truth_day=D(2099, 1, 1)) if k % 2 else r for k, r in enumerate(late.rows)))
    gone = replace(late, rows=tuple(replace(r, truth=float("nan"), truth_day=None) if k % 2 else r for k, r in enumerate(late.rows)))
    assert np.array_equal(_season([*baskets[:-2], slow, baskets[-1]]).total(baskets[-1].opens, "stretched"),
                          _season([*baskets[:-2], gone, baskets[-1]]).total(baskets[-1].opens, "stretched"))


def test_when_every_report_is_in_the_total_is_the_truth_and_before_that_each_way_does_what_it_says():
    baskets = known.market(known.World((0.4, 0.2), (0.3, 0.2)), 5)
    now, season = baskets[-1], _season(baskets, 4000)
    assert np.allclose(season.total(now.ends(), "hearing"), now.truth)
    wide = {way: np.ptp(np.quantile(season.total(now.opens, way), [0.1, 0.9])) for way in config.WAYS}
    assert wide["together"] > 1.3 * wide["apart"]
    assert np.array_equal(season.total(now.opens, "together"), season.total(now.opens, "hearing"))      # nothing to hear yet
    day = D(now.year, 11, 5)
    good = replace(now, rows=tuple(replace(r, hier=r.hier + 0.3) if r.half_day <= day else r for r in now.rows))        # everybody who reported did well
    heard = _season([*baskets[:-1], good], 4000)
    silent = heard.half[heard.scores(day, "apart")[0]] > day.toordinal()
    means = {way: float(np.mean(heard.scores(day, way)[1][:, silent])) for way in ("apart", "together", "hearing")}
    assert means["hearing"] > 0.5 and abs(means["apart"]) < 0.05 and abs(means["together"]) < 0.05


def _row(code, last, half=None, plain=0.0, share=0.0, truth=np.nan, done=None, scale=None):
    q = np.log(last) + 0.1 * margins.KNOTS
    return Row(code, "a", D(2024, 3, 31), D(2023, 6, 20), last, scale or last, q, half, None if half is None else q, 0.0, plain, share, truth, done)


def test_the_simple_rules_by_hand():
    rows = (_row("1", 100.0, D(2023, 8, 1), 110.0, 120.0, 121.0, D(2024, 3, 25)), _row("2", 200.0, D(2023, 11, 1), 190.0, 210.0, 180.0, D(2024, 6, 25)), _row("3", 50.0, truth=60.0, done=D(2024, 6, 28)))
    sales = Basket("R", 2023, rows, {}, D(2023, 7, 1))
    assert flow.rules(sales, D(2023, 7, 1)) == {"sums": 350.0, "shares": 350.0, "carried": 350.0}
    assert flow.rules(sales, D(2023, 8, 1)) == pytest.approx({"sums": 360.0, "shares": 370.0, "carried": 110 + 200 * 1.1 + 50 * 1.1})
    assert flow.rules(sales, D(2024, 4, 1)) == pytest.approx({"sums": 121 + 190 + 50, "shares": 121 + 210 + 50, "carried": 121 + 190 * 1.1 + 50 * 1.0 * 1.1})
    assert set(flow.rules(sales, D(2024, 6, 28)).values()) == {361.0}
    big = tuple(replace(r, scale=10 * r.scale) for r in rows)
    profit = flow.rules(Basket("O", 2023, big, {}, D(2023, 7, 1)), D(2024, 4, 1))
    assert profit["carried"] == pytest.approx(121 + (190 + 2000 * 11 / 1000) + (50 + 500 * (0 / 3000 + 11 / 1000)))


def test_the_rule_that_takes_a_further_way_is_the_registered_one():
    def years(interval, crps):
        return {str(y): {"named": {"d": {"ways": {w: {"interval": interval[w][k], "crps": crps[w]} for w in config.WAYS}}}} for k, y in enumerate(config.YEARS)}
    one = [1.0] * 7
    flat = {w: 1.0 for w in config.WAYS}
    good = years({"apart": one, "together": [0.5] * 4 + [1.2] * 3, "hearing": [0.6] * 3 + [0.5] * 4, "stretched": one}, flat)
    assert study.choose(good)["way"] == "together"
    dear = years({"apart": one, "together": [0.5] * 7, "hearing": [0.4] * 7, "stretched": [0.3] * 7}, {**flat, "together": 1.03, "stretched": 1.05})
    assert study.choose(dear)["way"] == "hearing"                    # a refused way is skipped, the next is compared with the last taken
    assert study.choose(years({w: one for w in config.WAYS}, flat))["way"] == "apart"


def test_the_first_day_from_which_the_range_stays_narrow():
    step = lambda day, low, high, held: {"day": day, "years": 1, "halves": 2, "years_of_sales": 0.1, "halves_of_sales": 0.5, "w": {"low": low, "high": high, "held": held}}
    path = [step("a", 0, 1, True), step("b", 0, 0.1, True), step("c", 0, 0.3, True), step("d", 0, 0.2, False), step("e", 0, 0.1, True)]
    found = study.narrow_from(path, "w", 0.2)
    assert (found["day"], found["days_it_held"]) == ("d", 0.5)
    assert study.narrow_from(path[:3], "w", 0.2) is None


def test_the_committed_simulation_is_what_the_program_gives():
    held = json.loads((known.OUT / "known.json").read_text(encoding="utf-8"))
    for title, first in held["first_markets"].items():
        again = known.one(known.WORLDS[title], 0, held["draws"])
        assert not study.differences(json.loads(json.dumps(known.plain(again))), first)
    from_table = known.markdown(held)
    assert from_table == (known.OUT / "known.md").read_text(encoding="utf-8")


def test_learning_without_a_past_is_the_prior():
    alone = flow.learn([], 20_000, np.random.default_rng(0))
    assert alone.years == 0 and abs(alone.mean[0] - 0.125) < 0.02 and np.median(alone.stretch) == pytest.approx(1.0, abs=0.03)
    assert together.learn([]).mean()[0] == pytest.approx(alone.mean[0])


def test_a_company_that_moved_its_year_end_is_not_counted_among_those_that_left():
    from nowcast import panel as inyear
    from tide import basket
    panel = inyear.read(basket.Path(__file__).resolve().parents[1] / "data" / "inyear")
    # Pigeon, Ryohin Keikaku, Nitori and Tsuruha closed a shorter or longer year and went on reporting; the other three were taken over
    moved = (("7956", D(2020, 1, 31)), ("7453", D(2021, 2, 28)), ("9843", D(2023, 2, 20)), ("3391", D(2025, 5, 15)))
    left = (("8028", D(2021, 2, 28)), ("2651", D(2025, 2, 28)), ("3141", D(2026, 2, 28)))
    assert [basket.without_report(panel, code, end) for code, end in moved] == ["not_comparable"] * 4
    assert [basket.without_report(panel, code, end) for code, end in left] == ["no_annual_report"] * 3
    years = json.loads((study.OUT / "real" / "results.json").read_text(encoding="utf-8"))["targets"]["R"]["years"]
    count = {year: tuple(int(y["left_out"].get(why, {"companies": 0})["companies"]) for why in ("not_comparable", "no_annual_report")) for year, y in years.items()}
    assert count == {"2019": (1, 0), "2020": (1, 1), "2021": (0, 0), "2022": (1, 0), "2023": (0, 0), "2024": (0, 1), "2025": (1, 1)}
