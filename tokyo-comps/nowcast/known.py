"""Each model against worlds with a known answer: when the model is right, and when it is wrong.

    python -m nowcast.known          # prints the table the paper quotes (seeded; the same on any machine)

For every world: draw training rows from stated parameters, fit, then ask the model's OWN
predictive range (not the shared range layer) about fresh rows from the same world. Reported:
the estimate against the value put in, how often the 50%, 80% and 90% ranges held, and how
much the 80% figure moves from one repetition (one fresh year of 200 forecasts) to the next. A model
whose assumptions hold must recover its parameters and hold its ranges; the other rows say what
happens when an assumption fails, so that nobody has to guess. tests/test_nowcast_known.py pins
the first kind with tolerances and the second kind by direction.

carry    right world: r = b_g y + e, b_g ~ N(b, tau^2), e ~ N(0, v)
         wrong: heavy tails (Student-t, 3 degrees of freedom, same variance); a year effect shared by
         every company (rows are not independent); a constant the model does not have (r has mean 0.03);
         noise that grows with |y|
bayes    right world: c ~ N(m0, (k s0)^2), y = c + N(0, w^2), r = c + N(0, p^2)
         wrong: the prior's centre is off by one prior sd; heavy tails; the rest of the year shares a
         shock with the year to date beyond c
share    right world: logit share = mu_g + a_i + e, a ~ N(0, tau^2), e ~ N(0, sigma^2)
         wrong: a company's share drifts (a random walk in time): the level it is shrunk to is stale
"""
from __future__ import annotations

from typing import Any, Callable

import numpy as np
from scipy import stats

from . import config, models

LEVELS = models.LEVELS
_RANGES = {50: (4, 14), 80: (1, 17), 90: (0, 18)}       # positions of q25/q75, q10/q90, q05/q95 among the 19


def _held(quantiles: np.ndarray, truth: np.ndarray) -> dict[str, float]:
    return {f"held{level}": float(np.mean((truth >= quantiles[:, lo]) & (truth <= quantiles[:, hi])))
            for level, (lo, hi) in _RANGES.items()}


def _t(rng: np.random.Generator, size: int, tails: float) -> np.ndarray:
    """Unit-variance noise: normal, or Student-t with `tails` degrees of freedom rescaled to variance one."""
    if not tails:
        return rng.normal(0, 1, size)
    return rng.standard_t(tails, size) / np.sqrt(tails / (tails - 2))


def carry_world(seed: int, b: float = 0.6, tau: float = 0.2, v: float = 0.05 ** 2, rows: int = 600, sectors: int = 8,
                tails: float = 0.0, year_sd: float = 0.0, constant: float = 0.0, fan: float = 0.0, reps: int = 60) -> dict[str, float]:
    rng = np.random.default_rng(seed)
    found: list[tuple[float, float, float]] = []
    held: list[dict[str, float]] = []
    gain: list[float] = []
    for _ in range(reps):
        slopes = rng.normal(b, tau, sectors)

        def draw(n: int, years: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
            g = rng.integers(0, sectors, n)
            year = rng.integers(0, years, n)
            y = rng.normal(0, 0.08, n)
            noise = np.sqrt(v) * _t(rng, n, tails) * (1 + fan * np.abs(y) / 0.08)
            return g, y, constant + slopes[g] * y + noise + rng.normal(0, year_sd, years)[year]

        g, y, r = draw(rows, 8)
        fit = models.fit_carry(y, r, [f"s{k}" for k in g])
        assert fit is not None
        found.append((fit.b, fit.tau, float(np.sqrt(fit.v))))
        ols = np.array([np.sum(y[g == k] * r[g == k]) / np.sum(y[g == k] ** 2) for k in range(sectors)])
        pooled = np.array([fit.carry_of(f"s{k}") for k in range(sectors)])
        gain.append(float(np.mean((ols - slopes) ** 2) - np.mean((pooled - slopes) ** 2)))
        g2, y2, r2 = draw(200, 1)
        held.append(_held(np.array([fit.quantiles(f"s{k}", value) for k, value in zip(g2, y2)]), r2))
    mean = np.mean(found, axis=0)
    return {"b_true": b, "b": float(mean[0]), "b_sd": float(np.std([f[0] for f in found])), "tau_true": tau, "tau": float(mean[1]),
            "sd_true": float(np.sqrt(v)), "sd": float(mean[2]), "pooling_gain": float(np.mean(gain)),
            **{key: float(np.mean([h[key] for h in held])) for key in held[0]},
            "held80_spread": float(np.std([h["held80"] for h in held]))}


def bayes_world(seed: int, k: float = 1.0, w: float = 0.06, p: float = 0.04, rows: int = 600, bias: float = 0.0,
                tails: float = 0.0, shared: float = 0.0, reps: int = 30) -> dict[str, float]:
    rng = np.random.default_rng(seed)
    found, held = [], []
    for _ in range(reps):
        def draw(n: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
            s0 = rng.uniform(0.03, 0.09, n)
            m0 = rng.normal(0.03, 0.03, n)
            c = m0 + bias * s0 + k * s0 * rng.normal(0, 1, n)
            extra = shared * rng.normal(0, 1, n)
            return c + w * _t(rng, n, tails) + extra, c + p * _t(rng, n, tails) + extra, m0, s0

        y, r, m0, s0 = draw(rows)
        fit = models.fit_bayes(y, r, m0, s0)
        assert fit is not None
        found.append((fit.k, fit.w, fit.p))
        y2, r2, m2, s2 = draw(200)
        held.append(_held(np.array([fit.quantiles(a, b_, c_) for a, b_, c_ in zip(y2, m2, s2)]), r2))
    mean = np.mean(found, axis=0)
    return {"k_true": k, "k": float(mean[0]), "w_true": w, "w": float(mean[1]), "p_true": p, "p": float(mean[2]),
            **{key: float(np.mean([h[key] for h in held])) for key in held[0]},
            "held80_spread": float(np.std([h["held80"] for h in held]))}


def share_world(seed: int, tau: float = 0.15, sigma: float = 0.08, companies: int = 60, years: int = 5, sectors: int = 4,
                drift: float = 0.0, reps: int = 60) -> dict[str, float]:
    rng = np.random.default_rng(seed)
    found, held, gain = [], [], []
    for _ in range(reps):
        level = rng.normal(0.0, 0.3, sectors)
        group = {f"c{i}": f"s{i % sectors}" for i in range(companies)}
        own = level[np.arange(companies) % sectors] + rng.normal(0, tau, companies)
        walk = np.cumsum(rng.normal(0, drift, (companies, years + 1)), axis=1)
        z = own[:, None] + walk + rng.normal(0, sigma, (companies, years + 1))
        fit = models.fit_share({f"c{i}": z[i, :years] for i in range(companies)}, group)
        assert fit is not None
        found.append((float(np.sqrt(fit.rho * fit.sigma2)), float(np.sqrt(fit.sigma2))))
        rows = [fit.predict(group[f"c{i}"], z[i, :years]) for i in range(companies)]
        quantiles = np.array([centre + scale * stats.t.ppf(LEVELS, dof) for centre, scale, dof in rows])
        held.append(_held(quantiles, z[:, years]))
        gain.append(float(np.mean((z[:, :years].mean(axis=1) - z[:, years]) ** 2) - np.mean((quantiles[:, 9] - z[:, years]) ** 2)))
    mean = np.mean(found, axis=0)
    return {"tau_true": tau, "tau": float(mean[0]), "sigma_true": sigma, "sigma": float(mean[1]), "pooling_gain": float(np.mean(gain)),
            **{key: float(np.mean([h[key] for h in held])) for key in held[0]},
            "held80_spread": float(np.std([h["held80"] for h in held]))}


WORLDS: dict[str, tuple[str, Callable[..., dict[str, float]], dict[str, Any]]] = {
    "carry: as assumed": ("carry", carry_world, {}),
    "carry: no carry (b = 0)": ("carry", carry_world, {"b": 0.0, "tau": 0.0}),
    "carry: full carry (b = 1)": ("carry", carry_world, {"b": 1.0, "tau": 0.0}),
    "carry: few rows (60)": ("carry", carry_world, {"rows": 60}),
    "carry WRONG: heavy tails (t3)": ("carry", carry_world, {"tails": 3.0}),
    "carry WRONG: a shock every company shares": ("carry", carry_world, {"year_sd": 0.04}),
    "carry WRONG: the rest grows 3% whatever happened": ("carry", carry_world, {"constant": 0.03}),
    "carry WRONG: noise grows with the change so far": ("carry", carry_world, {"fan": 1.0}),
    "bayes: as assumed": ("bayes", bayes_world, {}),
    "bayes: prior twice too wide (k = 0.5)": ("bayes", bayes_world, {"k": 0.5}),
    "bayes WRONG: prior centre off by one sd": ("bayes", bayes_world, {"bias": 1.0}),
    "bayes WRONG: heavy tails (t3)": ("bayes", bayes_world, {"tails": 3.0}),
    "bayes WRONG: a shock in both parts of the year": ("bayes", bayes_world, {"shared": 0.04}),
    "share: as assumed": ("share", share_world, {}),
    "share: one sector level only (tau = 0)": ("share", share_world, {"tau": 0.0}),
    "share WRONG: shares drift": ("share", share_world, {"drift": 0.08}),
}


def table(seed: int = config.SEED, quick: bool = False) -> dict[str, dict[str, float]]:
    """Every world -> its row. `quick` (the smoke run) uses a third of the repetitions."""
    out = {}
    for k, (name, (_, world, arguments)) in enumerate(WORLDS.items()):
        arguments = dict(arguments)
        if quick:
            arguments["reps"] = 20 if world is not bayes_world else 10
        out[name] = world(seed + k, **arguments)
    return out


def markdown(rows: dict[str, dict[str, float]]) -> str:
    lines = ["| world | put in | found | own 50 / 80 / 90% range held | spread of the 80% figure between repetitions |", "|---|---|---|---:|---:|"]
    for name, row in rows.items():
        truths = [key[:-5] for key in row if key.endswith("_true")]
        put = ", ".join(f"{key} {row[key + '_true']:.3g}" for key in truths)
        got = ", ".join(f"{key} {row[key]:.3g}" for key in truths)
        lines.append(f"| {name} | {put} | {got} | {100 * row['held50']:.0f} / {100 * row['held80']:.0f} / {100 * row['held90']:.0f}% | {100 * row['held80_spread']:.0f} points |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    print(markdown(table()))
