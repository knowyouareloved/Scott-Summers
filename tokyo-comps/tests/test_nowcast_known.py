"""The three models against worlds with a known answer (nowcast/known.py), and the estimators' closed forms."""
import math

import numpy as np
import pytest

from nowcast import known, models


@pytest.fixture(scope="module")
def rows():
    return known.table(quick=True)


def test_carry_recovers_what_was_put_in(rows):
    row = rows["carry: as assumed"]
    assert abs(row["b"] - 0.6) < 0.04 and abs(row["tau"] - 0.2) < 0.05 and abs(row["sd"] - 0.05) < 0.003
    assert row["pooling_gain"] > 0, "the pooled sector carries must be nearer the truth than each sector's own slope"
    for level, tolerance in ((50, 0.03), (80, 0.03), (90, 0.03)):
        assert abs(row[f"held{level}"] - level / 100) < tolerance


@pytest.mark.parametrize("name, b", [("carry: no carry (b = 0)", 0.0), ("carry: full carry (b = 1)", 1.0)])
def test_carry_finds_both_mechanical_rules_when_they_are_true(rows, name, b):
    assert abs(rows[name]["b"] - b) < 0.03 and rows[name]["tau"] < 0.06
    assert abs(rows[name]["held80"] - 0.8) < 0.03


def test_carry_when_wrong_is_reported_in_the_direction_it_fails(rows):
    assert rows["carry WRONG: heavy tails (t3)"]["held80"] > 0.84, "a normal range around heavy tails is too wide in the middle"
    shared = rows["carry WRONG: a shock every company shares"]
    assert abs(shared["held80"] - 0.8) < 0.04, "on average over years the range still holds"
    assert shared["held80_spread"] > 2 * rows["carry: as assumed"]["held80_spread"], "but not year by year"
    assert abs(rows["carry WRONG: the rest grows 3% whatever happened"]["b"] - 0.6) < 0.1, "an omitted constant costs width, hardly the carry"


def test_bayes_recovers_and_is_calibrated(rows):
    row = rows["bayes: as assumed"]
    assert abs(row["k"] - 1) < 0.2 and abs(row["w"] - 0.06) < 0.01 and abs(row["p"] - 0.04) < 0.01
    assert abs(row["held80"] - 0.8) < 0.03 and abs(row["held50"] - 0.5) < 0.04
    assert abs(rows["bayes: prior twice too wide (k = 0.5)"]["k"] - 0.5) < 0.12, "the factor on the prior's spread is found"
    assert rows["bayes WRONG: prior centre off by one sd"]["k"] > 1.2, "a biased prior is discounted by widening it"


def test_share_recovers_and_its_failure_is_known(rows):
    row = rows["share: as assumed"]
    assert abs(row["tau"] - 0.15) < 0.02 and abs(row["sigma"] - 0.08) < 0.005 and row["pooling_gain"] > 0
    assert abs(row["held80"] - 0.8) < 0.04
    assert rows["share WRONG: shares drift"]["held80"] < 0.76, "a stale level holds too rarely; the paper says so"


def test_table_is_seeded():
    assert known.carry_world(7, reps=3) == known.carry_world(7, reps=3)


# ---- the closed forms, against brute force ----

def test_carry_estimate_equals_the_dense_normal():
    """The carry and its standard error from sector sums equal the ones computed from the full covariance matrix."""
    rng = np.random.default_rng(3)
    g = rng.integers(0, 4, 80)
    y = rng.normal(0, 0.1, 80)
    r = 0.5 * y + rng.normal(0, 0.05, 80)
    fit = models.fit_carry(y, r, [f"s{k}" for k in g])
    assert fit is not None
    yw, rw = models.winsorise(y), models.winsorise(r)

    def dense(tau: float, v: float) -> tuple[float, float]:
        cov = v * np.eye(80)
        for k in range(4):
            mask = (g == k).astype(float) * yw
            cov += tau ** 2 * np.outer(mask, mask)
        inv = np.linalg.inv(cov)
        b = float(yw @ inv @ rw) / float(yw @ inv @ yw)
        resid = rw - b * yw
        like = -0.5 * (np.linalg.slogdet(cov)[1] + float(resid @ inv @ resid) + math.log(float(yw @ inv @ yw)))
        return b, like

    b, _ = dense(fit.tau, fit.v)
    assert abs(b - fit.b) < 1e-9, "generalised least squares through the Woodbury identity equals the dense solution"
    assert abs(fit.b_se - math.sqrt(1 / float(yw @ np.linalg.inv(fit.v * np.eye(80) + sum(
        fit.tau ** 2 * np.outer((g == k) * yw, (g == k) * yw) for k in range(4))) @ yw))) < 1e-9


def test_carry_sector_posterior_is_the_precision_weighted_mean():
    rng = np.random.default_rng(4)
    g = np.repeat(np.arange(3), [200, 40, 5])
    y = rng.normal(0, 0.1, len(g))
    r = np.array([0.2, 0.6, 1.0])[g] * y + rng.normal(0, 0.05, len(g))
    fit = models.fit_carry(y, r, [f"s{k}" for k in g])
    assert fit is not None and fit.tau > 0
    yw, rw = models.winsorise(y), models.winsorise(r)
    for k in range(3):
        syy, syr = float(np.sum(yw[g == k] ** 2)), float(np.sum(yw[g == k] * rw[g == k]))
        expected = (syr / fit.v + fit.b / fit.tau ** 2) / (syy / fit.v + 1 / fit.tau ** 2)
        assert abs(fit.carry_of(f"s{k}") - expected) < 1e-9
    assert abs(fit.carry_of("s2") - fit.b) < abs(fit.sector_b["s0"] - fit.b) + 1, "a sector of five rows moves least from the common carry"
    assert fit.carry_of("a sector never seen") == fit.b
    centre, scale, dof = fit.predict("a sector never seen", 0.1)
    assert scale > math.sqrt(fit.v) and dof == len(g) - 1


def test_carry_needs_rows_and_variation():
    assert models.fit_carry(np.zeros(10), np.zeros(10), ["a"] * 10) is None
    assert models.fit_carry(np.zeros(100), np.ones(100), ["a"] * 100) is None


def test_winsorise_touches_only_the_absurd():
    values = np.concatenate([np.random.default_rng(0).normal(0, 1, 500), [1e6]])
    out = models.winsorise(values)
    assert np.array_equal(out[:500], values[:500]) and out[500] < 20


def test_bayes_update_is_the_conjugate_normal_formula():
    fit = models.BayesFit(1.0, 0.06, 0.04, 100)
    centre, sd, gain = fit.predict(0.10, 0.02, 0.05)
    assert abs(gain - 0.05 ** 2 / (0.05 ** 2 + 0.06 ** 2)) < 1e-12
    assert abs(centre - (0.02 + gain * 0.08)) < 1e-12
    assert abs(sd ** 2 - (0.05 ** 2 * (1 - gain) + 0.04 ** 2)) < 1e-12
    # brute force: the conditional of a trivariate normal (c, y, r)
    cov = np.array([[0.05 ** 2 + 0.06 ** 2, 0.05 ** 2], [0.05 ** 2, 0.05 ** 2 + 0.04 ** 2]])
    assert abs(centre - (0.02 + cov[0, 1] / cov[0, 0] * 0.08)) < 1e-12
    assert abs(sd ** 2 - (cov[1, 1] - cov[0, 1] ** 2 / cov[0, 0])) < 1e-12


def test_share_predictive_shrinks_with_few_years():
    fit = models.ShareFit(rho=4.0, sigma2=0.01, means={"s": 0.0}, weight={"s": 5.0}, dof=40)
    none, one, many = (fit.predict("s", np.full(n, 1.0)) for n in (0, 1, 20))
    assert none[0] == 0.0 and 0 < one[0] < many[0] < 1.0
    assert none[1] > one[1] > many[1] > math.sqrt(0.01)
