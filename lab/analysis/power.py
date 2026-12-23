"""Pre-data power analysis for docs/RESEARCH.md (run BEFORE any real result exists).

Question: on a panel of N companies and E evaluation years, how large a true
improvement over "no change" can a paired comparison detect, and which way of
computing the interval keeps its promise when all companies share the year?

World:  x[i,t+1] - a[i] = phi (x[i,t] - a[i]) + lam[t+1] + eps[i,t+1]
        a[i] ~ N(sector, tau^2), lam ~ N(0, kappa^2), eps ~ N(0, sigma^2)
Forecasters (point forecasts, scored by absolute error = CRPS of a point):
  nochange : x[i,t]
  oracle   : a[i] + phi (x[i,t] - a[i])       (knows a and phi: an upper bound)
  "oracle vs sector mean": the same oracle, but the baseline is the as-of
             sector mean instead of no change (the stronger baseline for growth)
  feasible : s + phi_hat (x[i,t] - s), s = as-of sector mean, phi_hat pooled OLS
             on sector-demeaned pairs known at the origin (expanding window)
Inference on mean loss difference d = AE(nochange) - AE(method), > 0 is better:
  company : percentile bootstrap resampling whole companies (2.5%..97.5%)
  year    : t interval on the E yearly means (df = E-1)
  both    : "company interval above zero AND better in every year" (v2 rule)

Usage: python lab/analysis/power.py [--reps 400] > lab/analysis/power.out
The parameter values are assumptions made before seeing data; they are printed.
"""
import argparse
import numpy as np
from scipy import stats

WORLDS = {
    # name: (phi, tau, kappa, sigma)   units: log points / margin points
    "growth, weak persistence": (0.2, 0.02, 0.05, 0.07),
    "growth, none (iid around own mean)": (0.0, 0.02, 0.05, 0.07),
    "margin, slow fade": (0.8, 0.04, 0.008, 0.015),
    "margin, random walk": (1.0, 0.04, 0.008, 0.015),
}
SECTORS = 8
BURN = 4            # years seen before the first origin
BOOT = 300


def simulate(rng, n, e, phi, tau, kappa, sigma):
    t_total = BURN + e + 1
    sector = rng.integers(0, SECTORS, n)
    level = rng.normal(0.0, tau, SECTORS)[sector]
    a = level + rng.normal(0.0, tau, n)
    x = np.empty((n, t_total))
    sd0 = sigma / np.sqrt(max(1e-9, 1 - phi**2)) if phi < 1 else sigma * 2
    x[:, 0] = a + rng.normal(0.0, sd0, n)
    lam = rng.normal(0.0, kappa, t_total)
    for t in range(1, t_total):
        x[:, t] = a + phi * (x[:, t - 1] - a) + lam[t] + rng.normal(0.0, sigma, n)
    return x, a, sector


def differences(x, a, sector, e, phi):
    n = x.shape[0]
    d_or = np.empty((n, e))
    d_fe = np.empty((n, e))
    d_os = np.empty((n, e))                               # oracle against the as-of sector mean
    onehot = np.eye(SECTORS)[sector]                      # n x S
    counts = np.maximum(onehot.sum(0), 1)
    for k in range(e):
        t = BURN + k                                      # origin: x[:, :t+1] known
        past = x[:, : t + 1]
        smean_t = (onehot.T @ past) / counts[:, None]     # S x (t+1): sector mean per year
        dem = past - smean_t[sector]
        num = (dem[:, 1:] * dem[:, :-1]).sum()
        den = (dem[:, :-1] ** 2).sum()
        phi_hat = float(np.clip(num / den, -0.5, 1.0))
        s = smean_t.mean(1)[sector]
        actual = x[:, t + 1]
        ae0 = np.abs(actual - x[:, t])
        d_or[:, k] = ae0 - np.abs(actual - (a + phi * (x[:, t] - a)))
        d_fe[:, k] = ae0 - np.abs(actual - (s + phi_hat * (x[:, t] - s)))
        d_os[:, k] = np.abs(actual - s) - np.abs(actual - (a + phi * (x[:, t] - a)))
    return d_or, d_fe, d_os


def verdicts(d, rng):
    n, e = d.shape
    per_company = d.mean(1)
    idx = rng.integers(0, n, (BOOT, n))
    boots = per_company[idx].mean(1)
    lo, hi = np.quantile(boots, [0.025, 0.975])
    yearly = d.mean(0)
    if e > 1:
        half = stats.t.ppf(0.975, e - 1) * yearly.std(ddof=1) / np.sqrt(e)
        ylo, yhi = yearly.mean() - half, yearly.mean() + half
    else:
        ylo, yhi = -np.inf, np.inf
    return (lo, hi), (ylo, yhi), bool((yearly > 0).all())


def run(reps, seed=20261223):
    rng = np.random.default_rng(seed)
    print("assumed worlds (phi, tau, kappa, sigma):")
    for k, v in WORLDS.items():
        print(f"  {k}: {v}")
    print()
    hdr = ("world | N | E | method | true gain (share of no-change MAE) | "
           "company CI holds truth | year CI holds truth | "
           "says better: company / year / company+every-year | says worse: company / year")
    print(hdr)
    for wname, (phi, tau, kappa, sigma) in WORLDS.items():
        for n in (24, 58):
            for e in (2, 4, 7, 9):
                out = {"oracle": [], "feasible": [], "oracle vs sector mean": []}
                mae0 = []
                for _ in range(reps):
                    x, a, sector = simulate(rng, n, e, phi, tau, kappa, sigma)
                    d_or, d_fe, d_os = differences(x, a, sector, e, phi)
                    mae0.append(np.abs(np.diff(x[:, BURN:], axis=1)).mean())
                    for name, d in (("oracle", d_or), ("feasible", d_fe), ("oracle vs sector mean", d_os)):
                        out[name].append((d.mean(),) + verdicts(d, rng))
                m0 = float(np.mean(mae0))
                for name, rows in out.items():
                    truth = float(np.mean([r[0] for r in rows]))
                    c_cov = np.mean([r[1][0] <= truth <= r[1][1] for r in rows])
                    y_cov = np.mean([r[2][0] <= truth <= r[2][1] for r in rows])
                    c_pos = np.mean([r[1][0] > 0 for r in rows])
                    y_pos = np.mean([r[2][0] > 0 for r in rows])
                    b_pos = np.mean([r[1][0] > 0 and r[3] for r in rows])
                    c_neg = np.mean([r[1][1] < 0 for r in rows])
                    y_neg = np.mean([r[2][1] < 0 for r in rows])
                    print(f"{wname} | {n} | {e} | {name} | {truth / m0:+.1%} | {c_cov:.0%} | {y_cov:.0%} | "
                          f"{c_pos:.0%} / {y_pos:.0%} / {b_pos:.0%} | {c_neg:.0%} / {y_neg:.0%}")
        print()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--reps", type=int, default=400)
    run(ap.parse_args().reps)
