"""The locked hierarchical model for a whole market: the same density, sampled in other coordinates.

arena/hier.py samples every effect as a standard normal times its spread. With two to eight years a company and few
companies an industry that is right: the data say little, and the direct form is a funnel. With hundreds of companies in every
year and industry the data say a lot, and the same form becomes the slow one (3,000 invented companies: smallest effective size
11 after 1,200 draws). Here the effects with many rows are sampled as they are:

    U = tau_u z_u,   H = tau_h z_h,   C = tau_c z_c,   M[s] = m0 + tau_m z_m[s],   A[i] = M[s] + tau_a z_a[i]

and only the companies' own scales stay standard normals. The model, its priors and its compiled density are untouched: the
change of variables adds its Jacobian and nothing else, and the draws are handed back in the old coordinates as a hier.Fit.

On a small panel these coordinates are the wrong ones: with 60 companies in 5 industries they gave 235 divergences and an R-hat of 1.16 where the
arena's gave 1 and 1.01. With 250 companies in 10 industries both mix. `fit` therefore refuses anything smaller.
"""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np

from arena import config, hier, nuts

_G = {name: k for k, name in enumerate(hier.GLOBALS)}
PAIRS = (("z_u", "log_tau_u"), ("z_h", "log_tau_h"), ("z_c", "log_tau_c"), ("z_m", "log_tau_m"), ("z_a", "log_tau_a"))
SMALLEST = (200, 10)                            # companies, industries


def to_standard(q: np.ndarray, data: hier.Data) -> np.ndarray:
    """Direct coordinates -> the ones of arena/hier.py. Works on one point or on rows of draws."""
    at, out = data.slices(), q.copy()
    tau = {name: np.exp(q[..., _G[name]])[..., None] for _, name in PAIRS}
    for effect in ("z_u", "z_h", "z_c"):
        out[..., at[effect]] = q[..., at[effect]] / tau["log_tau_" + effect[2:]]
    industry = q[..., at["z_m"]]
    out[..., at["z_m"]] = (industry - q[..., _G["m0"]][..., None]) / tau["log_tau_m"]
    out[..., at["z_a"]] = (q[..., at["z_a"]] - industry[..., data.sector_of]) / tau["log_tau_a"]
    return out


def direct(density: nuts.LogDensity, data: hier.Data) -> nuts.LogDensity:
    at, sectors = data.slices(), len(data.sectors)

    def moved(q: np.ndarray) -> tuple[float, np.ndarray]:
        z = to_standard(q, data)
        lp, g = density(z)
        g = g.copy()
        raw = {effect: g[at[effect]].copy() for effect, _ in PAIRS}
        for effect, name in PAIRS:
            size = at[effect].stop - at[effect].start
            lp -= size * q[_G[name]]
            g[_G[name]] -= float(raw[effect] @ z[at[effect]]) + size
            g[at[effect]] = raw[effect] * math.exp(-q[_G[name]])
        g[_G["m0"]] -= float(np.sum(g[at["z_m"]]))
        g[at["z_m"]] -= np.bincount(data.sector_of, weights=g[at["z_a"]], minlength=sectors)
        return lp, g

    return moved


def start(data: hier.Data, rng: np.random.Generator) -> np.ndarray:
    """A dispersed start near the data: company levels at the companies' own means."""
    p, at, q = config.PRIORS, data.slices(), np.zeros(data.dimension)
    company, w = np.concatenate([data.company, data.loose_company]), np.concatenate([data.w, data.loose_w])
    count = np.bincount(company, minlength=len(data.companies))
    level = np.where(count > 0, np.bincount(company, weights=w, minlength=len(data.companies)) / np.maximum(count, 1), float(np.median(w)))
    size = np.bincount(data.sector_of, minlength=len(data.sectors))
    industry = np.bincount(data.sector_of, weights=level, minlength=len(data.sectors)) / np.maximum(size, 1)
    for name in ("log_tau_c", "log_tau_u", "log_tau_h", "log_tau_omega"):
        q[_G[name]] = math.log(0.2)
    q[_G["log_tau_m"]], q[_G["log_tau_a"]] = math.log(0.5), 0.0
    q[_G["c0"]], q[_G["lam"]], q[_G["log_nu"]] = p["c_mean"], p["log_scale_mean"], p["log_nu_mean"]
    q[: len(hier.GLOBALS)] += rng.normal(0, 0.3, len(hier.GLOBALS))
    q[_G["m0"]] = float(np.mean(industry)) + rng.normal(0, 0.2)
    q[at["z_m"]] = industry + rng.normal(0, 0.1, len(industry))
    q[at["z_a"]] = level + rng.normal(0, 0.1, len(level))
    q[at["z_omega"]] = rng.normal(0, 0.1, len(level))
    return q


def fit(data: hier.Data, unit: float, seed: Sequence[int], chains: int = 4, warmup: int = 400, draws: int = 400) -> hier.Fit:
    if len(data.companies) < SMALLEST[0] or len(data.sectors) < SMALLEST[1]:
        raise ValueError(f"{len(data.companies)} companies in {len(data.sectors)} industries: use arena.hier.fit, these coordinates need more data")
    density = direct(hier.compiled(data)[0], data)
    streams = np.random.SeedSequence(list(seed)).spawn(chains + 1)
    starts = np.random.default_rng(streams[0])
    made = [nuts.sample(density, start(data, starts), warmup, draws, np.random.default_rng(stream), config.TARGET_ACCEPT, config.MAX_DEPTH, None)
            for stream in streams[1:]]
    cube = np.stack([chain.draws for chain in made])
    sizes = np.array([nuts.ess(cube[:, :, k]) for k in range(data.dimension)])
    rhats = np.array([nuts.rhat(cube[:, :, k]) for k in range(data.dimension)]) if chains > 1 else np.array([np.nan])
    diagnostics = {"rhat_max": float(np.max(rhats)), "ess_min": float(np.min(sizes)), "ess_min_globals": float(np.min(sizes[: len(hier.GLOBALS)])),
                   "divergences": float(sum(chain.divergences for chain in made)), "draws": float(chains * draws),
                   "mean_depth": float(np.mean([chain.depth.mean() for chain in made])), "accept": float(np.mean([chain.accept for chain in made]))}
    return hier.Fit(data, unit, hier.FULL, to_standard(cube.reshape(-1, data.dimension), data), diagnostics, data.slices())
