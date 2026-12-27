"""A company's own number beside the model: rules, refusals and known answers. Every company here is invented."""
import numpy as np
import pytest

from guidance import company, known

MARGIN = np.linspace(-1, 1, 199)


def test_half_and_half_moves_the_middle_half_of_the_way_and_keeps_the_width():
    moved = company.half_and_half(MARGIN, 0.6)
    assert moved[99] == pytest.approx(0.3) and moved[-1] - moved[0] == pytest.approx(2.0)
    assert company.half_and_half(MARGIN, None) is MARGIN


def test_only_a_point_or_a_range_is_a_number():
    assert company.Said("point", value=3.0).number() == 3.0
    assert company.Said("range", low=2.0, high=5.0).number() == 3.5
    for kind in ("words", "none", "other_period", "withdrawn"):
        assert company.Said(kind).number() is None
    for wrong in (company.Said("point"), company.Said("range", low=1.0), company.Said("range", low=2.0, high=1.0)):
        with pytest.raises(ValueError):
            wrong.number()


def test_without_a_finished_year_nothing_is_fitted():
    nothing = np.array([])
    with pytest.raises(company.NothingToLearn):
        company.fit(company.History(nothing, nothing, nothing.astype(int), nothing.astype(int), nothing.astype(bool)), np.random.default_rng(1))


def test_it_finds_the_weights_the_bias_and_a_company_s_habit():
    rng = np.random.default_rng(2)
    who, when, new = np.repeat(np.arange(300), 8), np.tile(np.arange(8), 300), rng.random(2400) < 0.5
    habit = rng.normal(-0.3, 0.4, 300)
    x = rng.normal(0, 1.2, 2400)
    y = np.where(new, 0.8, 0.3) * x + habit[who] + 0.5 * rng.standard_t(5, 2400)
    got = company.fit(company.History(y, x, who, when, new), rng, 600, 300)
    np.testing.assert_allclose(got.weights.mean(axis=0), [0.3, 0.8], atol=0.05)
    assert got.ta.mean() == pytest.approx(0.4, abs=0.06) and got.sigma.mean() == pytest.approx(0.5, abs=0.04)
    assert np.corrcoef(got.a.mean(axis=0), habit)[0, 1] > 0.85
    y_new = got.predictive(np.zeros(2), np.array([0, -1]), np.array([True, True]), rng)
    assert y_new.shape == (600, 2) and y_new[:, 1].std() > y_new[:, 0].std()


def test_the_sampler_s_ranks_are_flat():
    found = known.calibration(60)
    assert min(row["p"] for row in found["quantities"].values()) > 0.0005


def test_the_invented_worlds_have_the_numbers_they_claim():
    y, x = known.invented(np.random.default_rng(3), 4000, 60, 1.0)
    w = known.WORLD
    assert np.mean(x - y) == pytest.approx(w["bias"], abs=0.15)
    assert np.std(np.mean(x - y, axis=1)) == pytest.approx(w["habit"], abs=0.05)
    surprises = np.corrcoef((y - y.mean(axis=0)).ravel(), ((x - y) - (x - y).mean(axis=0)).ravel())[0, 1]
    assert surprises == pytest.approx(-w["shared_surprise"] / np.sqrt(1 + w["habit"] ** 2), abs=0.03)


def test_learning_helps_where_the_company_is_good_and_does_little_harm_where_it_is_poor():
    good = [known.company_world(119, 5, 0.6, k, 300) for k in range(6)]
    poor = [known.company_world(119, 5, 1.6, k, 300) for k in range(6)]
    mean = lambda runs, way: np.mean([run[way][0] for run in runs])                                  # noqa: E731
    assert mean(good, "learned") < 0.85 * mean(good, "model alone")
    assert mean(poor, "learned") < 1.08 * mean(poor, "model alone") < mean(poor, "company, own past errors")


def test_eight_shocks_seen_without_error_hold_their_spread_as_often_as_they_say():
    rng = np.random.default_rng(4)
    ranges = np.array([known.spread_if_seen(0.15 * rng.normal(size=8)) for _ in range(500)])
    held = np.mean((ranges[:, 1] <= 0.15) & (ranges[:, 2] >= 0.15))
    assert 0.72 < held < 0.87 and 0.15 < ranges[:, 0].mean() < 0.2, "a little too large on average: a few draws leave room above, not below zero"


def test_the_published_known_answers_are_written_from_their_numbers():
    import json
    found = json.loads((known.OUT / "known.json").read_text(encoding="utf-8"))
    assert known.markdown(found) == (known.OUT / "known.md").read_text(encoding="utf-8")
    for kept, again in zip(found["came"], known.came_table(), strict=True):
        assert kept["spread_that_came"] == pytest.approx(again["spread_that_came"], rel=1e-6)
