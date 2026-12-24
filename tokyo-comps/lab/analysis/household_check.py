"""An independent recomputation of the household study (SIMULATED ledgers) from its per-row output.

  python lab/analysis/household_check.py lab/out/household/confirm-rows.json.gz

HQ1: mean |miss| / typical month of each method on the six everyday kinds, relative gain over the shipped
method with a paired bootstrap over households. HQ2: how often the shipped 80% range held on one merchant's
rows, by months with a charge among the last six, with an interval that resamples whole HOUSEHOLDS (merchant
series of one household are not independent, so a binomial interval would be too narrow).
"""
import gzip
import json
import sys

import numpy as np

HARD = {"big shift", "strong trend", "strong season"}
rows = json.load(gzip.open(sys.argv[1]))
assert rows["simulation"] is True
rng = np.random.default_rng(5)

h = rows["hq1"]
every = [r for r in h if r["shape"] not in HARD]
miss = {m: np.array([abs(r[m] - r["truth"]) / r["typical"] for r in every]) for m in ("shipped", "bottom_up", "mint", "tsb", "last")}
inside = np.mean([r["lo"] <= r["truth"] <= r["hi"] for r in every])
print(f"HQ1 (simulated): {len(every)} everyday households; shipped miss {miss['shipped'].mean():.1%} of a typical month, "
      f"80% range held {inside:.1%}")
for m in ("bottom_up", "mint", "tsb", "last"):
    draws = rng.integers(0, len(every), (2000, len(every)))
    gain = 1 - miss[m][draws].mean(1) / miss["shipped"][draws].mean(1)
    print(f"  {m:10s} relative gain {1 - miss[m].mean() / miss['shipped'].mean():+.1%} "
          f"[{np.quantile(gain, 0.025):+.1%}, {np.quantile(gain, 0.975):+.1%}]")

q = [r for r in rows["hq2"] if r["status"] == "ok"]
print(f"HQ2 (simulated): {len(rows['hq2'])} merchant series, {len(q)} with a forecast")
for lo, hi in ((0, 1), (2, 3), (4, 5), (6, 6)):
    g = [r for r in q if lo <= r["active"] <= hi]
    if not g:
        print(f"  active {lo}-{hi}: no forecast shown")
        continue
    held = np.array([r["lo"] <= r["truth"] <= r["hi"] for r in g], dtype=float)
    below = sum(r["truth"] < r["lo"] for r in g)
    above = sum(r["truth"] > r["hi"] for r in g)
    house = np.array([r["k"] for r in g])
    ids, index = np.unique(house, return_inverse=True)
    total, count = np.bincount(index, weights=held), np.bincount(index).astype(float)
    draws = rng.integers(0, len(ids), (2000, len(ids)))
    boot = total[draws].sum(1) / count[draws].sum(1)
    zero = np.mean([r["truth"] == 0 for r in g])
    m_ship = np.mean([abs(r["point"] - r["truth"]) / r["scale"] for r in g if r["scale"] > 0])
    m_last = np.mean([abs(r["last"] - r["truth"]) / r["scale"] for r in g if r["scale"] > 0])
    m_tsb = np.mean([abs(r["tsb"] - r["truth"]) / r["scale"] for r in g if r["scale"] > 0])
    print(f"  active {lo}-{hi}: {len(g)} series from {len(ids)} households; 80% range held {held.mean():.1%} "
          f"[{np.quantile(boot, 0.025):.1%}, {np.quantile(boot, 0.975):.1%}] ({below} below, {above} above); "
          f"truth zero {zero:.0%}; miss shipped {m_ship:.2f}, last month {m_last:.2f}, TSB {m_tsb:.2f} (of its scale)")
