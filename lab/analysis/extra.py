"""Further recomputations for Part II of docs/RESEARCH.md, from the folds table alone (numpy, pandas, scipy).

  python lab/analysis/extra.py lab/out/real/folds.csv.gz

1. Exploratory paired comparisons the main check does not print (any entry against any other), with the
   year interval and the company interval.
2. Coverage of the 80% range by cohort, for the entries that matter.
3. How much a company-bootstrap bound moves between random streams (to judge a difference between two
   implementations' bounds).
4. Counts for B1 and B2 (pairs across a first IFRS 15 year, forecasts touching a suspect period).
"""
import math
import sys

import numpy as np
import pandas as pd
from scipy import stats

Q = [round(0.05 * k, 2) for k in range(1, 20)]
QCOLS = [f"q{int(round(q * 100)):02d}" for q in Q]


def crps(q, y):
    gap = y[:, None] - q
    lv = np.array(Q)
    return 2 * np.where(gap >= 0, lv * gap, (lv - 1) * gap).mean(1)


def compare(a, b, company, cohort, seed=7, boot=2000):
    """d = loss(a) - loss(b): above zero when b is better."""
    d = a - b
    means = np.array([d[cohort == c].mean() for c in np.unique(cohort)])
    e = len(means)
    se = means.std(ddof=1) / math.sqrt(e)
    t = stats.t.ppf(0.975, e - 1)
    names, index = np.unique(company, return_inverse=True)
    total, count = np.bincount(index, weights=d), np.bincount(index).astype(float)
    draw = np.random.default_rng(seed).integers(0, len(names), (boot, len(names)))
    bm = total[draw].sum(1) / count[draw].sum(1)
    return (d.mean(), d.mean() / a.mean(), means.mean() - t * se, means.mean() + t * se, float(2 * stats.t.sf(abs(means.mean()) / se, e - 1)),
            float(np.quantile(bm, 0.025)), float(np.quantile(bm, 0.975)), int((means > 0).sum()), e)


folds = pd.read_csv(sys.argv[1], dtype={"code": str}, low_memory=False)
scored = folds[folds.scored.astype(str).str.lower().eq("true") & folds.method.notna()]
PAIRS = [("pool", "pool+native"), ("rw", "pool+native"), ("rw", "simple"), ("rw", "fade"), ("rw", "qreg"), ("pool", "fade"),
         ("pool", "qreg"), ("pool", "pool+sector"), ("pool", "pool+adapt"), ("rw", "own"), ("rw", "sector"), ("own", "pool")]
for (target, h), rows in scored.groupby(["target", "h"]):
    wide = {m: g.sort_values(["origin", "code"]) for m, g in rows.groupby("method")}
    ref = wide["rw"]
    y, company, cohort = ref.truth.to_numpy(float), ref.code.to_numpy(), ref.target_cohort.to_numpy()
    loss = {m: crps(g[QCOLS].to_numpy(float), g.truth.to_numpy(float)) for m, g in wide.items() if len(g) == len(ref)}
    print(f"\n{target}({h})  n={len(ref)}")
    for a, b in PAIRS:
        if a in loss and b in loss:
            m, share, ylo, yhi, p, clo, chi, wins, e = compare(loss[a], loss[b], company, cohort)
            print(f"  {b:12s} against {a:6s}: saves {m:+.5f} ({share:+.1%}); years [{ylo:+.5f}, {yhi:+.5f}] p={p:.3f}; "
                  f"companies [{clo:+.5f}, {chi:+.5f}]; ahead in {wins} of {e}")
    print("  80% range held, by cohort (n): " + "; ".join(f"FY{c} ({(cohort == c).sum()})" for c in np.unique(cohort)))
    for m in ("rw", "simple", "pool", "pool+native", "fade"):
        if m in loss:
            q = wide[m][QCOLS].to_numpy(float)
            inside = (y >= q[:, 1]) & (y <= q[:, 17])
            print(f"    {m:12s} " + "  ".join(f"{inside[cohort == c].mean():4.0%}" for c in np.unique(cohort))
                  + f"   all {inside.mean():.1%} ({inside.sum()} of {len(y)}); below {int((y < q[:, 1]).sum())}, above {int((y > q[:, 17]).sum())}")
    if "simple" in wide:
        chosen = wide["simple"].chosen.value_counts().to_dict()
        print(f"  simple chose: {chosen}")
    if (target, h) == ("M", 2) and "last" in loss:
        highs = [compare(loss["last"], loss["pool"], company, cohort, seed=s)[6] for s in range(20)]
        print(f"  M(2) pool vs last, company upper bound over 20 random streams: {min(highs):.5f} to {max(highs):.5f}")
    for column in ("ifrs15", "suspect"):
        if column in ref:
            flag = ref[column].astype(str).str.lower().isin(("true", "1", "1.0"))
            print(f"  scored forecasts flagged {column}: {int(flag.sum())}")
