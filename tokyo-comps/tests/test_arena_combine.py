"""The combinations: the quadratic programme, the mixture, and the online pool's bound on sequences built to hurt."""
import numpy as np
import pytest

from arena import combine, config
from lab import scores

LEVELS = np.array(config.QUANTILES)


def normal_quantiles(rng, n, centres, sds):
    from scipy import stats
    z = stats.norm.ppf(LEVELS)
    base = rng.normal(0, 1, n)
    return base, np.stack([base[:, None] + c + s * z for c, s in zip(centres, sds)], axis=1)


def test_the_quadratic_programme_against_a_fine_grid():
    rng = np.random.default_rng(1)
    for _ in range(20):
        x = rng.normal(size=(3, 6))
        square, linear = x @ x.T, rng.normal(size=3)
        w = combine.simplex_minimum(linear, square)
        value = linear @ w + 0.5 * w @ square @ w
        assert w.min() >= 0 and w.sum() == pytest.approx(1)
        side = np.linspace(0, 1, 101)
        grid = min(linear @ v + 0.5 * v @ square @ v for a in side for b in side if a + b <= 1 for v in [np.array([a, b, 1 - a - b])])
        assert value <= grid + 1e-12


def test_the_energy_form_is_the_crps_of_the_mixture():
    rng = np.random.default_rng(2)
    q = np.sort(rng.normal(size=(1, 3, 19)), axis=2)
    truth, w = np.array([0.4]), np.array([0.5, 0.2, 0.3])
    to_truth, between = combine.distances(q, truth)
    atoms, mass = q[0].ravel(), np.repeat(w / 19, 19)
    direct = np.sum(mass * np.abs(atoms - 0.4)) - 0.5 * np.sum(mass[:, None] * mass[None, :] * np.abs(atoms[:, None] - atoms[None, :]))
    assert to_truth @ w - 0.5 * w @ between @ w == pytest.approx(direct)


def test_the_pool_gives_its_weight_to_the_expert_that_knows():
    rng = np.random.default_rng(3)
    base, q = normal_quantiles(rng, 600, (0.0, 0.0, 3.0), (1.0, 4.0, 1.0))
    truth = base + rng.normal(size=600)
    assert combine.pool_weights(q, truth, 50)[0] > 0.9
    np.testing.assert_allclose(combine.pool_weights(q[:0], truth[:0], 0), 1 / 3)
    early = combine.pool_weights(q[:30], truth[:30], 1)
    assert early.max() < combine.pool_weights(q, truth, 50).max(), "few years: closer to equal weights"


def test_a_mixture_of_one_is_itself_and_of_two_lies_between():
    rng = np.random.default_rng(4)
    q = np.sort(rng.normal(size=(2, 19)), axis=1)
    np.testing.assert_allclose(combine.mix(q, np.array([1.0, 0.0])), q[0], atol=1e-6)
    m = combine.mix(q, np.array([0.5, 0.5]))
    assert (np.diff(m) >= 0).all() and (m >= q.min(axis=0) - 1e-6).all() and (m <= q.max(axis=0) + 1e-6).all()
    flat = np.array([np.zeros(19), np.ones(19)])                             # two point masses
    m = combine.mix(flat, np.array([0.3, 0.7]))
    assert m[4] == pytest.approx(0, abs=1e-6) and m[6] == pytest.approx(1, abs=1e-6)


def play(kind: str, seed: int, delay: int, rate: float, cap: float = 1.0, n: int = 400):
    """Forecasts of three experts and outcomes chosen to hurt: random, an expert that turns bad, or the worst answer to the weights in force."""
    rng = np.random.default_rng(seed)
    q = np.sort(rng.normal(0, 0.15, (n, 3, 19)), axis=2) + rng.normal(0, 0.2, (n, 3, 1))
    truth = rng.normal(0, 0.3, n)
    if kind == "turns":
        truth = np.where(np.arange(n) < n // 2, q[:, 0, 9], q[:, 1, 9])
    made, arrives = np.arange(n), np.arange(n) + delay
    if kind == "adversary":                     # an outcome is far on the side of the forecast that the heavier experts got wrong
        for k in range(n):
            weights, _ = combine.run_online(q[:k + 1], np.append(truth[:k], 0.0), made[:k + 1], arrives[:k + 1], rate, cap)
            middle = weights[k] @ q[k, :, 9]
            truth[k] = -2.0 if weights[k] @ (q[k, :, 9] > middle) > 0.5 else 2.0
    return q, truth, made, arrives


@pytest.mark.parametrize("kind,delay,n", [("random", 1, 400), ("random", 60, 400), ("turns", 1, 400), ("turns", 60, 400), ("adversary", 1, 60),
                                          ("adversary", 15, 60)])
@pytest.mark.parametrize("rate", [0.05, 0.5, 3.0])
def test_the_regret_stays_under_its_bound(kind, delay, n, rate):
    q, truth, made, arrives = play(kind, 5, delay, rate, n=n)
    weights, facts = combine.run_online(q, truth, made, arrives, rate, 1.0)
    assert facts["rounds"] == n - delay and facts["regret"] <= facts["bound"] + 1e-12
    assert np.allclose(weights.sum(axis=1), 1) and (weights >= 0).all()
    done = int(facts["rounds"])
    if facts["clipped"] == 0:                   # then the bound holds for the CRPS itself, against any fixed weights
        pooled = scores.crps(np.einsum("nk,nkl->nl", weights[:done], q[:done]), truth[:done]).sum()
        for v in (*np.eye(3), np.full(3, 1 / 3), np.array([0.5, 0.5, 0.0])):
            assert pooled - scores.crps(np.einsum("k,nkl->nl", v, q[:done]), truth[:done]).sum() <= facts["bound"]


def test_the_delay_is_counted_and_respected():
    q, truth, made, arrives = play("random", 6, 10, 0.5, n=50)
    weights, facts = combine.run_online(q, truth, made, arrives, 0.5, 1.0)
    np.testing.assert_allclose(weights[:10], 1 / 3)                          # nothing has arrived
    assert facts["missing"] == sum(min(k, 9) for k in range(40))             # the outcome of round k - 10 arrives just in time for round k
    late = truth.copy()
    late[30:] = 99.0
    again, _ = combine.run_online(q, late, made, arrives, 0.5, 1.0)
    np.testing.assert_array_equal(weights[:40], again[:40])
    assert not np.array_equal(weights[41:], again[41:])


def test_it_finds_the_better_expert_and_leaves_one_that_turns():
    rng = np.random.default_rng(7)
    base, q = normal_quantiles(rng, 800, (0.0, 1.0), (1.0, 1.0))
    truth = base + rng.normal(size=800)
    weights, _ = combine.run_online(q, truth, range(800), range(1, 801), 0.1, 2.0)
    assert weights[-1][0] > 0.95
    truth[400:] += 1.0
    weights, _ = combine.run_online(q, truth, range(800), range(1, 801), 0.1, 2.0)
    assert weights[399][0] > 0.95 and weights[-1][1] > 0.4
