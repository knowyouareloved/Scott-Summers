"""`pair` in the coordinates for thousands of companies is the same model."""
import json

import numpy as np
import pytest

from guidance.next import market, pair


@pytest.mark.parametrize("flags", (pair.SALES, pair.PROFIT))
def test_the_change_of_coordinates_adds_its_jacobian_and_nothing_else(flags):
    rows = market.invented(30, years=3, industries=5)[1]
    density = pair.compiled(rows, flags)[0]
    moved = market.direct(density, rows, flags)
    q = np.random.default_rng(1).normal(0, 0.5, rows.dimension)
    lp, g = moved(q)
    z = market.to_standard(q, rows, flags)
    d, G = rows.base, market._G
    sizes = {"log_tau_u": len(d.years), "log_tau_h": len(d.years), "log_tau_c": 5, "log_tau_m": 5, "log_tau_a": 30, "log_tau_d": 5, **({"log_tau_lambda": 5} if flags & 4 else {})}
    assert lp == pytest.approx(density(z)[0] - sum(n * q[G[name]] for name, n in sizes.items()), rel=1e-12)
    for k in range(rows.dimension):
        up, down = q.copy(), q.copy()
        up[k] += 1e-5
        down[k] -= 1e-5
        slope = (moved(up)[0] - moved(down)[0]) / 2e-5
        assert g[k] == pytest.approx(slope, abs=2e-4 * (1 + abs(slope))), k


def test_a_small_panel_is_refused():
    with pytest.raises(ValueError, match="need more data"):
        market.fit(market.invented(30, years=2, industries=5)[0], 1.0, [1], pair.SALES)


@pytest.mark.skipif(not (market.OUT / "cost.json").exists(), reason="not measured yet")
def test_the_table_is_what_was_measured():
    assert (market.OUT / "cost.md").read_text(encoding="utf-8") == market.markdown(json.loads((market.OUT / "cost.json").read_text(encoding="utf-8")))
