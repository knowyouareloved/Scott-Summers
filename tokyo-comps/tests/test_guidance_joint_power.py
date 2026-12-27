"""The simulation that chooses the score for dependence (guidance/joint_power.py). The full run is a step of its own in CI."""
import json

import numpy as np
import pytest

from guidance import joint_power as jp


def test_the_page_says_what_the_file_says():
    result = json.loads((jp.OUT / "joint.json").read_text(encoding="utf-8"))
    assert jp.markdown(result) == (jp.OUT / "joint.md").read_text(encoding="utf-8")
    first = result["rows"][0]
    page = (jp.OUT.parents[1] / "docs" / "UNSEEN.md").read_text(encoding="utf-8")
    one, seven = (100 * first[k]["energy"] for k in ("one_year", "seven_years"))
    assert f"{one:.0f}% of simulated single years and {seven:.0f}% of seven-year means" in page
    assert f"does so in {100 * first['one_year']['variogram, same industry']:.0f}%" in page


def test_the_scores_are_the_text_book_ones():
    rng = np.random.default_rng(1)
    x = rng.normal(size=200_000)
    assert jp.crps(x, 0.0) == pytest.approx(2 / np.sqrt(2 * np.pi) - 1 / np.sqrt(np.pi), abs=0.004)
    assert jp.energy(x[:, None], np.array([0.0])) == pytest.approx(jp.crps(x, 0.0), abs=0.004)


def test_where_nothing_is_shared_no_score_prefers_either():
    gains = jp.one_year(np.arange(60) % 6, 0.0, 0.0, np.random.default_rng(2))
    assert gains == pytest.approx([0, 0, 0, 0], abs=1e-9)


def test_dependence_is_seen_by_the_variogram_within_industries():
    rng = np.random.default_rng(3)
    gains = np.array([jp.one_year(np.arange(119) % 17, 0.1, 0.3, rng) for _ in range(30)])
    assert (gains[:, 2] > 0).mean() > 0.8
