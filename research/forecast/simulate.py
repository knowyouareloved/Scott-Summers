"""Does the method work at all? Test it where the truth is known.

    python -m research.forecast.simulate            # everything, about half an hour on a shared core
    python -m research.forecast.simulate --quick    # a taste, about a minute

Fake panels of exactly the size the real one will have (58 companies in 8
sectors, 5 years) are drawn from the model with known parameters. Then:

1. recovery      does the fit find phi, and do its 90% ranges hold the truth
                 90% of the time? Compared with the two usual regressions.
2. coverage      do the 50/80/95% forecast ranges hold 50/80/95% of outcomes?
3. backtest      if fading is real, how often would our own backtest notice?
                 If ROE is really a random walk, how often would it be fooled?
                 This needs no real data, and it says beforehand how much the
                 real backtest can possibly mean.
4. misfit        same questions when the world breaks the model's assumptions
5. calibration   parameters drawn from the prior; the rank of the truth among
                 the posterior draws must be uniform. Catches coding errors in
                 the sampler (simulation-based calibration, Talts et al. 2018).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np

from . import backtest as bt
from . import score
from .model import NU, PHI_RANGE, PSI_SD, Prior, fit, paths
from .panel import PRIORS

OUT = Path(__file__).with_name("out") / "simulation.json"
SECTOR_SIZES = (9, 7, 8, 5, 9, 7, 7, 6)          # data/universe.json, December 2026
SECTOR = np.repeat(np.arange(len(SECTOR_SIZES)), SECTOR_SIZES)
N = len(SECTOR)
YEARS = 5
SEED = 20261223

# Plausible sizes for ROE: a sector and company spread of 2 and 4 points, a
# common shock of 1.5 points, own news of about 3 points a year.
ROE_WORLD: dict[str, Any] = dict(centre=0.08, tau=0.04, omega=0.02, kappa=0.015, scale=0.03, nu=5.0)
GROWTH_WORLD: dict[str, Any] = dict(centre=0.04, tau=0.03, omega=0.02, kappa=0.04, scale=0.07, nu=5.0)


def world(rng: np.random.Generator, R: int, phi: float, T: int, *, centre: float, tau: float, omega: float,
          kappa: float, scale: float, nu: float, first_year: float = 1.0, yearly_tails: bool = False,
          phi_spread: float = 0.0, last_shock: float | None = None) -> np.ndarray:
    """(R, N, T) panels. The keyword arguments after nu break the model on purpose."""
    level = centre + omega * rng.standard_normal((R, len(SECTOR_SIZES)))[:, SECTOR] + tau * rng.standard_normal((R, N))
    size = (R, N, T) if yearly_tails else (R, N, 1)
    sigma = np.sqrt(nu * scale**2 / (2 * rng.standard_gamma(nu / 2, size)))
    eps = sigma * rng.standard_normal((R, N, T))
    lam = kappa * rng.standard_normal((R, 1, T))
    if last_shock is not None:
        lam[:, :, -1] = last_shock
    p = np.clip(phi + phi_spread * rng.standard_normal((R, N)), -0.5, 0.97) if phi_spread else phi
    start_width = 1.0 if phi >= 1 else 1 / np.sqrt(1 - np.square(p))
    x = np.empty((R, N, T))
    gap = (eps[..., 0] + lam[..., 0]) * start_width * first_year
    if phi >= 1:                       # a random walk has no long run; let it start from the spread of levels
        gap = eps[..., 0]
    x[..., 0] = level + gap
    for t in range(1, T):
        gap = p * gap + lam[..., t] + eps[..., t]
        x[..., t] = level + gap
    return x


def pooled_ols(x: np.ndarray) -> np.ndarray:
    """phi from one regression line for everybody, (R,)."""
    a, b = x[..., :-1].reshape(len(x), -1), x[..., 1:].reshape(len(x), -1)
    a, b = a - a.mean(1, keepdims=True), b - b.mean(1, keepdims=True)
    return (a * b).sum(1) / (a * a).sum(1)


def within_ols(x: np.ndarray) -> np.ndarray:
    """phi with a separate average per company (fixed effects) and per year."""
    a, b = x[..., :-1], x[..., 1:]
    a, b = a - a.mean(2, keepdims=True), b - b.mean(2, keepdims=True)
    a, b = a - a.mean(1, keepdims=True), b - b.mean(1, keepdims=True)
    return (a * b).sum((1, 2)) / (a * a).sum((1, 2))


def recovery(R: int, kw: dict[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for T, phis in ((YEARS, (0.0, 0.3, 0.6, 0.8, 0.95)), (3, (0.6,))):
        for phi in phis:
            rng = np.random.default_rng([SEED, 1, T, int(100 * phi)])
            x = world(rng, R, phi, T + 3, **ROE_WORLD)
            past, future = x[..., :T], x[..., T:]
            f = fit(past, SECTOR, [PRIORS["roe"]] * R, rng, **kw)
            row: dict[str, Any] = {"true_phi": phi, "years": T, "panels": R}
            for name, true in (("phi", phi), *((k, ROE_WORLD[k]) for k in ("tau", "omega", "kappa", "scale"))):
                d = getattr(f, name)
                lo, hi = np.quantile(d, [0.05, 0.95], axis=0)
                est = d.mean(0)
                row[name] = {"true": true, "mean_estimate": est.mean(), "typical_error": np.sqrt(((est - true) ** 2).mean()),
                             "range90_width": (hi - lo).mean(), "range90_holds_truth": ((lo <= true) & (true <= hi)).mean()}
            for name, est in (("pooled_regression", pooled_ols(past)), ("own_average_regression", within_ols(past))):
                row[name] = {"mean_estimate": est.mean(), "typical_error": np.sqrt(((est - phi) ** 2).mean())}
            draws = paths(f, 3, rng)
            row["forecast_coverage"] = {
                f"{h + 1}_ahead": dict(zip(("50", "80", "95"),
                                           score.covered(draws[..., h], future[..., h]).mean(axis=(1, 2))))
                for h in range(3)}
            # the coverage of one single panel swings, because all its companies share the year
            one = score.covered(draws[..., 0], future[..., 0])[1].mean(axis=1)
            row["forecast_coverage"]["80_in_one_panel_p5_p95"] = list(np.quantile(one, [0.05, 0.95]))
            rows.append(row)
    return rows


def backtests(R: int, kw: dict[str, Any]) -> list[dict[str, Any]]:
    """Run the real evaluation, verdict included, on panels whose truth we know."""
    rows = []
    cases = [("roe", "roe", phi, ROE_WORLD, YEARS) for phi in (1.0, 0.9, 0.6, 0.3)]
    cases += [("sales_growth", "sales_growth", 0.2, GROWTH_WORLD, YEARS - 1), ("roe, 10 years", "roe", 0.6, ROE_WORLD, 10)]
    for label, variable, phi, params, T in cases:
        growth = variable == "sales_growth"
        r_ = R if T <= YEARS else max(R // 4, 10)
        rng = np.random.default_rng([SEED, 2, T, int(100 * phi)])
        x = world(rng, r_, phi, T, **params)
        res = bt.run(x, SECTOR, [PRIORS[variable]] * r_, growth, SEED, methods=("no_change", "sector_mean", "fade"), **kw)
        bench = res["methods"]["no_change"]["crps"]
        row: dict[str, Any] = {"case": label, "true_phi": phi, "panels": r_, "forecast_years": len(res["cuts"])}
        for m in ("fade", "sector_mean"):
            c = res["methods"][m]["crps"]
            truth = 1 - c.sum() / bench.sum()          # all panels together: the skill the method really has
            each = 1 - c.sum((1, 2)) / bench.sum((1, 2))
            ranges = np.array([score.skill_interval(c[k], bench[k], np.random.default_rng([SEED, k]), n=400) for k in range(r_)])
            verdicts = [bt.verdict(c[k], bench[k], tuple(ranges[k])) for k in range(r_)]
            row[m] = {"true_skill": truth, "one_backtest_p5_p95": list(np.quantile(each, [0.05, 0.95])),
                      "company_clustered_95_range_holds_true_skill": ((ranges[:, 0] <= truth) & (truth <= ranges[:, 1])).mean(),
                      "range_excludes_zero": ((ranges[:, 0] > 0) | (ranges[:, 1] < 0)).mean(),
                      **{f"verdict_{v}": verdicts.count(v) / r_ for v in ("better", "worse", "no_clear_difference")}}
        rows.append(row)
    return rows


def misfits(R: int, kw: dict[str, Any]) -> list[dict[str, Any]]:
    cases: list[tuple[str, dict[str, Any]]] = [
        ("none", {}),
        ("first year twice as spread out as normal", {"first_year": 2.0}),
        ("first year half as spread out as normal", {"first_year": 0.5}),
        ("fat tails per year instead of per company", {"yearly_tails": True, "nu": 3.0}),
        ("every company has its own phi (sd 0.2)", {"phi_spread": 0.2}),
        ("forecast year brings a crisis (common shock of -4 points)", {"last_shock": -0.04}),
    ]
    rows = []
    for k, (label, change) in enumerate(cases):
        rng = np.random.default_rng([SEED, 3, k])
        x = world(rng, R, 0.6, YEARS + 1, **{**ROE_WORLD, **change})
        f = fit(x[..., :YEARS], SECTOR, [PRIORS["roe"]] * R, rng, **kw)
        lo, hi = np.quantile(f.phi, [0.05, 0.95], axis=0)
        cover = score.covered(paths(f, 1, rng)[..., 0], x[..., YEARS]).mean(axis=(1, 2))
        rows.append({"broken_assumption": label, "true_phi": 0.6, "mean_estimate": f.phi.mean(),
                     "range90_holds_truth": ((lo <= 0.6) & (0.6 <= hi)).mean(),
                     "forecast_coverage": dict(zip(("50", "80", "95"), cover)), "panels": R})
    return rows


def calibration(R: int, kw: dict[str, Any], bins: int = 10) -> dict[str, Any]:
    rng = np.random.default_rng([SEED, 4])
    p: Prior = PRIORS["roe"]
    truth = {"phi": rng.uniform(*PHI_RANGE, R), "centre": rng.normal(p.centre, p.centre_sd, R),
             "tau": np.abs(rng.normal(0, p.tau, R)), "omega": np.abs(rng.normal(0, p.omega, R)),
             "kappa": np.abs(rng.normal(0, p.kappa, R)), "scale": np.abs(rng.normal(0, p.sigma, R)),
             "nu": rng.choice(NU, R), "psi": np.exp(rng.normal(0, PSI_SD, R))}
    x = np.concatenate([world(rng, 1, float(truth["phi"][k]), YEARS, centre=truth["centre"][k], tau=truth["tau"][k],
                              omega=truth["omega"][k], kappa=truth["kappa"][k], scale=truth["scale"][k],
                              nu=truth["nu"][k], first_year=truth["psi"][k]) for k in range(R)])
    f = fit(x, SECTOR, [p] * R, rng, **kw)
    out: dict[str, Any] = {"panels": R, "bins": bins, "chi_square_99_percent_limit": 21.67}   # 9 degrees of freedom
    for name in ("phi", "centre", "tau", "omega", "kappa", "scale", "psi"):
        d = getattr(f, name)
        rank = (d < truth[name]).mean(axis=0)
        counts = np.histogram(rank, bins=bins, range=(0, 1))[0]
        out[name] = {"counts": counts.tolist(), "chi_square": ((counts - R / bins) ** 2 / (R / bins)).sum()}
    return out


def rounded(obj: Any, digits: int = 4) -> Any:
    if isinstance(obj, dict):
        return {k: rounded(v, digits) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [rounded(v, digits) for v in obj]
    if isinstance(obj, (float, np.floating)):
        return round(float(obj), digits)
    return int(obj) if isinstance(obj, np.integer) else obj


def main(argv: list[str]) -> int:
    quick = "--quick" in argv
    R = 20 if quick else 200
    kw = dict(draws=300, burn=200) if quick else dict(draws=800, burn=300)
    out: dict[str, Any] = {
        "what": "SYNTHETIC panels with known truth, same size as the real one. Written by research/forecast/simulate.py.",
        "seed": SEED, "companies": N, "sectors": len(SECTOR_SIZES), "years": YEARS}
    out["calibration"] = calibration(100 if quick else 500, dict(kw, thin=1 if quick else 3))
    print("calibration", json.dumps(rounded(out["calibration"])), flush=True)
    for name, job in (("recovery", recovery), ("backtest", backtests), ("misfit", misfits)):
        out[name] = job(R, kw)
        print(name, json.dumps(rounded(out[name]), indent=1), flush=True)
    if not quick:
        OUT.parent.mkdir(exist_ok=True)
        OUT.write_text(json.dumps(rounded(out), indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
