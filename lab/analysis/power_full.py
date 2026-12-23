"""Power of the FULL verdict rule, for the real panel's shape (an addition to power.py, still before any real score).

power.py judged one baseline at a time. The registered rule (docs/RESEARCH.md section 6) is harder:
"better" needs the year interval AND the company interval above zero against ALL FOUR baselines, and the
year test is Holm-corrected over two targets. This script simulates exactly that, for the feasible method
(a pooled fade estimated from the data known at each origin), and answers three review questions:

  1. How often is a real edge called "better" under the full rule?  (plain 5% and the Holm-first 2.5% level)
  2. Does it matter that there are 136 companies now and not 58?
  3. What if years are not independent (the shared shock of one year carries into the next, rho = 0.5)?
     Then: does the year interval still hold the truth, and how often is "better" said where there is no edge?

Same world and assumed parameters as power.py; baselines as registered:
  rw      no change in the level  (growth 0 / margin stays)
  last    last change repeats     (growth: last growth / margin: last change again)
  own     own mean                (growth: own mean growth / margin: own mean level)
  sector  sector mean             (growth: sector mean growth / margin: last margin + sector mean change)
Point forecasts scored by absolute error. Usage: python lab/analysis/power_full.py [--reps 300]
"""
import argparse
import numpy as np
from scipy import stats

WORLDS = {
    # name: (kind, phi, tau, kappa, sigma)
    "growth, persistence 0.2": ("G", 0.2, 0.02, 0.05, 0.07),
    "growth, no persistence": ("G", 0.0, 0.02, 0.05, 0.07),
    "margin, persistence 0.8": ("M", 0.8, 0.04, 0.008, 0.015),
    "margin, persistence 0.5": ("M", 0.5, 0.04, 0.008, 0.015),
    "margin, random walk (no edge over rw)": ("M", 1.0, 0.04, 0.008, 0.015),
}
SECTORS, BURN, BOOT = 10, 4, 300


def simulate(rng, n, e, phi, tau, kappa, sigma, rho):
    t_total = BURN + e + 1
    sector = rng.integers(0, SECTORS, n)
    a = rng.normal(0.0, tau, SECTORS)[sector] + rng.normal(0.0, tau, n)
    lam = np.empty(t_total)
    lam[0] = rng.normal(0.0, kappa)
    for t in range(1, t_total):                      # shared year shock, AR(1) with the same variance
        lam[t] = rho * lam[t - 1] + rng.normal(0.0, kappa * np.sqrt(1 - rho**2))
    x = np.empty((n, t_total))
    x[:, 0] = a + rng.normal(0.0, sigma / np.sqrt(1 - phi**2) if phi < 1 else 2 * sigma, n)
    for t in range(1, t_total):
        x[:, t] = a + phi * (x[:, t - 1] - a) + lam[t] + rng.normal(0.0, sigma, n)
    return x, sector


def differences(kind, x, sector, e):
    """-> {baseline: (n, e) array of AE(baseline) - AE(pool)}"""
    n = x.shape[0]
    onehot = np.eye(SECTORS)[sector]
    counts = np.maximum(onehot.sum(0), 1)
    out = {b: np.empty((n, e)) for b in ("rw", "last", "own", "sector")}
    pool_error = np.empty(e)
    for k in range(e):
        t = BURN + k
        past, actual = x[:, : t + 1], x[:, t + 1]
        smean = ((onehot.T @ past) / counts[:, None])
        level = smean.mean(1)[sector]                 # as-of sector mean of the variable
        dem = past - smean[sector]
        phi_hat = float(np.clip((dem[:, 1:] * dem[:, :-1]).sum() / (dem[:, :-1] ** 2).sum(), -0.5, 1.0))
        own_mean = past.mean(1)
        shrink = 0.5                                  # company level halfway between own mean and sector: a plain stand-in
        centre = level + shrink * (own_mean - level)
        pool = centre + phi_hat * (past[:, -1] - centre)
        if kind == "G":                               # x is growth; the level's "no change" is growth 0
            f = {"rw": np.zeros(n), "last": past[:, -1], "own": own_mean, "sector": level}
        else:                                         # x is the margin
            change = np.diff(past, axis=1)
            sector_change = ((onehot.T @ change) / counts[:, None]).mean(1)[sector]
            f = {"rw": past[:, -1], "last": 2 * past[:, -1] - past[:, -2], "own": own_mean, "sector": past[:, -1] + sector_change}
        ae_pool = np.abs(actual - pool)
        for b in f:
            out[b][:, k] = np.abs(actual - f[b]) - ae_pool
        pool_error[k] = ae_pool.mean()
    return out, float(pool_error.mean())


def judge(d, rng, level):
    n, e = d.shape
    yearly = d.mean(0)
    half = stats.t.ppf(1 - level / 2, e - 1) * yearly.std(ddof=1) / np.sqrt(e)
    per_company = d.mean(1)
    boots = per_company[rng.integers(0, n, (BOOT, n))].mean(1)
    return yearly.mean() - half, yearly.mean() + half, np.quantile(boots, 0.025)


def run(reps, seed=20261223):
    rng = np.random.default_rng(seed)
    print("world | rho | N | E | true edge of pool over rw / last / own / sector (share of that baseline's error) | "
          "year interval holds the truth (vs the hardest baseline) | 'better' by the full rule at 5% / at 2.5% (Holm's first step) | "
          "'better' against the hardest baseline alone at 5%")
    for wname, (kind, phi, tau, kappa, sigma) in WORLDS.items():
        for rho in (0.0, 0.5):
            for n in (58, 115, 136):
                for e in (6, 7, 9):
                    if (n, e) not in ((58, 7), (115, 6), (115, 7), (136, 7), (136, 9)):
                        continue
                    rows, pool_errors = [], []
                    for _ in range(reps):
                        x, sector = simulate(rng, n, e, phi, tau, kappa, sigma, rho)
                        d, ae_pool = differences(kind, x, sector, e)
                        pool_errors.append(ae_pool)
                        rows.append({b: (d[b].mean(),) + judge(d[b], rng, 0.05) + judge(d[b], rng, 0.025)[:1] for b in d})
                    truth = {b: float(np.mean([r[b][0] for r in rows])) for b in d}
                    hardest = min(truth, key=truth.get)
                    holds = np.mean([r[hardest][1] <= truth[hardest] <= r[hardest][2] for r in rows])
                    full5 = np.mean([all(r[b][1] > 0 and r[b][3] > 0 for b in r) for r in rows])
                    full25 = np.mean([all(r[b][4] > 0 and r[b][3] > 0 for b in r) for r in rows])
                    alone = np.mean([r[hardest][1] > 0 and r[hardest][3] > 0 for r in rows])
                    ae_pool_ref = float(np.mean(pool_errors))          # averaged over all panels, like the edges
                    shares = [truth[b] / (truth[b] + ae_pool_ref) for b in ("rw", "last", "own", "sector")]
                    print(f"{wname} | {rho} | {n} | {e} | " + " / ".join(f"{s:+.0%}" for s in shares)
                          + f" | {holds:.0%} | {full5:.0%} / {full25:.0%} | {alone:.0%} (hardest: {hardest})")
        print()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--reps", type=int, default=300)
    run(ap.parse_args().reps)
