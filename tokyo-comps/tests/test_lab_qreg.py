"""lab/qreg.py: the quantile lines against a second way of computing them and a world with a known answer."""
import numpy as np
import pytest
from scipy.optimize import linprog

from lab import config, qreg
from lab.methods import Series, Snapshot


def primal(design, response, level):
    """The textbook programme: coefficients plus the positive and negative part of every residual."""
    n, p = design.shape
    solved = linprog(np.concatenate([np.zeros(p), np.full(n, level), np.full(n, 1 - level)]),
                     A_eq=np.hstack([design, np.eye(n), -np.eye(n)]), b_eq=response,
                     bounds=[(None, None)] * p + [(0, None)] * (2 * n), method="highs-ds")
    return solved.x[:p]


def loss(design, response, coefficients, level):
    gap = response - design @ coefficients
    return float(np.sum(np.where(gap >= 0, level * gap, (level - 1) * gap)))


def test_the_dual_programme_gives_the_line_of_the_primal():
    rng = np.random.default_rng(0)
    design = np.column_stack([np.ones(300), rng.normal(size=300), rng.normal(size=300)])
    response = design @ np.array([1.0, 2.0, -1.0]) + rng.standard_t(3, 300)
    for level in (0.05, 0.5, 0.9):
        line = qreg.quantile_line(design, response, level)
        assert line == pytest.approx(primal(design, response, level), abs=1e-7)
        # and no nearby line has a lower pinball loss
        for step in np.eye(3) * 1e-3:
            assert loss(design, response, line, level) <= min(loss(design, response, line + step, level),
                                                              loss(design, response, line - step, level)) + 1e-12
        assert np.mean(response < design @ line) == pytest.approx(level, abs=0.02)      # the share below the line is the level


def test_a_median_line_is_not_moved_by_an_outlier_and_a_constant_gives_the_sample_quantile():
    x = np.arange(21.0)
    design = np.column_stack([np.ones(21), x])
    response = 3 + 0.5 * x
    response[20] = 1e6
    assert qreg.quantile_line(design, response, 0.5) == pytest.approx([3, 0.5], abs=1e-8)
    values = np.array([5.0, 1.0, 4.0, 2.0, 3.0])
    assert qreg.quantile_line(np.ones((5, 1)), values, 0.5)[0] == pytest.approx(3.0)
    assert 4.0 <= qreg.quantile_line(np.ones((5, 1)), values, 0.9)[0] <= 5.0


def world(companies=80, years=10, seed=1):
    """Margins that fade towards 0.1 with noise whose size depends on nothing: the lines must be parallel."""
    rng = np.random.default_rng(seed)
    series = {}
    for i in range(companies):
        x = [0.1 + rng.normal(0, 0.05)]
        for _ in range(years - 1):
            x.append(0.1 + 0.7 * (x[-1] - 0.1) + rng.normal(0, 0.02))
        series[f"c{i}"] = Series(np.arange(2010, 2010 + years), np.array(x), "s")
    return Snapshot("M", series, {code: 2009 + years for code in series})


def test_the_lines_recover_a_known_fade_and_do_not_cross():
    snapshot = world()
    native = qreg.native(snapshot, ["c0", "c1"])
    point = qreg.median(snapshot, ["c0", "c1"])
    for code in ("c0", "c1"):
        last = snapshot.series[code].values[-1]
        assert point[(code, 1)] == pytest.approx(0.1 + 0.7 * (last - 0.1), abs=0.006)
        assert point[(code, 2)] == pytest.approx(0.1 + 0.49 * (last - 0.1), abs=0.01)
        quantiles = native[(code, 1)]
        assert list(quantiles) == sorted(quantiles) and len(quantiles) == len(config.QUANTILES)
        assert quantiles[17] - quantiles[1] == pytest.approx(2 * 1.2816 * 0.02, rel=0.25)     # q90 - q10 of the news
        assert point[(code, 1)] == quantiles[9]


def test_too_few_rows_give_no_number():
    snapshot = world(companies=5, years=4)
    assert qreg.median(snapshot, ["c0"]) == {} and qreg.native(snapshot, ["c0"]) == {}
