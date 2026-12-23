"""lab/fade.py: the earlier study's sampler gets the right rectangle and gives the same draws for the same panel."""
import numpy as np
import pytest

from lab import config, fade, methods
from lab.methods import Series, Snapshot

# The company study's constants were frozen under this hash before the real panel was read (docs/RESEARCH.md,
# section 3). A change to any of them fails here on purpose: it is a deviation and belongs in Part II of the paper.
FROZEN = "317387aa381a18da1aaf981b69615ed09fd9b2bb9cb9a16c67cfc327b5d4a09b"


def test_the_constants_of_the_company_study_are_the_frozen_ones():
    assert config.config_hash() == FROZEN
    assert config.config_hash(households=True) != FROZEN and "HOUSEHOLDS" in config.as_dict(households=True)
    assert "HOUSEHOLDS" not in config.as_dict() and config.as_dict()["MIN_ERRORS"] == 20


def snapshot(seed=0, companies=40, target="M"):
    rng = np.random.default_rng(seed)
    series = {}
    for i in range(companies):
        level = 0.05 + 0.03 * (i % 4) + rng.normal(0, 0.02)
        x = [level + rng.normal(0, 0.03)]
        for _ in range(6 + i % 3):
            x.append(level + 0.7 * (x[-1] - level) + rng.normal(0, 0.012))
        series[f"c{i:02d}"] = Series(np.arange(2019 - len(x), 2019), np.array(x), f"s{i % 4}")
    return Snapshot(target, series, {code: 2018 for code in series})


def test_the_rectangle_is_each_companys_latest_unbroken_run_right_aligned():
    series = {
        "a": Series(np.array([2012, 2013, 2015, 2016, 2017]), np.array([1.0, 2.0, 3.0, 4.0, 5.0]), "s"),      # a year missing
        "b": Series(np.arange(2005, 2018), np.arange(13.0), "s"),                                               # longer than FADE_YEARS
        "c": Series(np.array([2015, 2017]), np.array([7.0, 8.0]), "t"),                                         # a run of one: left out
    }
    codes, x, sector = fade._matrix(Snapshot("M", series, {}))
    assert codes == ["a", "b"] and x.shape == (2, config.FADE_YEARS) and list(sector) == [0, 0]
    assert np.isnan(x[0, :-3]).all() and list(x[0, -3:]) == [3.0, 4.0, 5.0]
    assert list(x[1]) == list(np.arange(13.0)[-config.FADE_YEARS:])


def test_the_same_panel_gives_the_same_draws_and_a_plausible_forecast():
    one, two = snapshot(), snapshot()
    first = fade.native(one, ["c00", "c05"])
    assert all(np.array_equal(first[key], fade.native(two, ["c00", "c05"])[key]) for key in first)
    point = fade.median(one, ["c00", "c05"])
    pooled = methods.pool(one, ["c00", "c05"])
    for key in point:
        quantiles = first[key]
        assert list(quantiles) == sorted(quantiles) and quantiles[1] < point[key] < quantiles[17]
        assert point[key] == pytest.approx(pooled[key], abs=0.012)          # two estimates of one idea land close together
        assert 0.01 < quantiles[17] - quantiles[1] < 0.12


def test_a_company_that_has_not_reported_its_base_year_gets_no_number():
    snap = snapshot()
    late = Snapshot(snap.target, snap.series, {**snap.base, "c03": 2019})
    assert ("c03", 1) not in fade.median(late, ["c03"]) and ("c00", 1) in fade.median(late, ["c00"])
