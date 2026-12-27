"""`pair` for thousands of companies: the same density in the coordinates of guidance/market.py, and what it costs.

    python -m guidance.next.market            # invented companies -> guidance/next/record (cost.json, cost.md); about 40 minutes on one core

With hundreds of companies in every year and industry the effects are sampled as they are and no longer as a standard normal times a spread. The model, its
priors and its compiled density are untouched; the change of variables adds its Jacobian. On a small panel these coordinates are the wrong ones and are refused.
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path
from typing import Any, Sequence

import numpy as np

from arena import config as arena_config, nuts
from guidance.market import SMALLEST
from lab.study import dump

from . import config, known, pair
from .pair import PROFIT, SALES, Fit, Rows

OUT = Path(__file__).resolve().parent / "record"
PLAIN = (("z_u", "log_tau_u"), ("z_h", "log_tau_h"), ("z_c", "log_tau_c"), ("z_d", "log_tau_d"), ("z_lambda", "log_tau_lambda"))
_G = {name: k for k, name in enumerate(pair.GLOBALS)}


def _plain(flags: int) -> tuple[tuple[str, str], ...]:
    """A part that is switched off keeps its standard normals: the data say nothing about them."""
    return tuple(p for p in PLAIN if (p[0] != "z_d" or flags & 1) and (p[0] != "z_lambda" or flags & 4))


def to_standard(q: np.ndarray, rows: Rows, flags: int) -> np.ndarray:
    """Direct coordinates -> the ones of pair.py. One point, or rows of draws."""
    at, out = rows.slices(), q.copy()
    for effect, tau in _plain(flags):
        out[..., at[effect]] = q[..., at[effect]] / np.exp(q[..., _G[tau]])[..., None]
    industry = q[..., at["z_m"]]
    out[..., at["z_m"]] = (industry - q[..., _G["m0"]][..., None]) / np.exp(q[..., _G["log_tau_m"]])[..., None]
    out[..., at["z_a"]] = (q[..., at["z_a"]] - industry[..., rows.base.sector_of]) / np.exp(q[..., _G["log_tau_a"]])[..., None]
    return out


def direct(density: nuts.LogDensity, rows: Rows, flags: int) -> nuts.LogDensity:
    at, sectors = rows.slices(), len(rows.base.sectors)
    pairs = (*_plain(flags), ("z_m", "log_tau_m"), ("z_a", "log_tau_a"))

    def moved(q: np.ndarray) -> tuple[float, np.ndarray]:
        z = to_standard(q, rows, flags)
        lp, g = density(z)
        g = g.copy()
        for effect, tau in pairs:
            raw, size = g[at[effect]].copy(), at[effect].stop - at[effect].start
            lp -= size * float(q[_G[tau]])
            g[_G[tau]] -= float(np.sum(raw * z[at[effect]])) + size
            g[at[effect]] = raw * math.exp(-q[_G[tau]])
        g[_G["m0"]] -= float(np.sum(g[at["z_m"]]))
        g[at["z_m"]] -= np.bincount(rows.base.sector_of, weights=g[at["z_a"]], minlength=sectors)
        return lp, g

    return moved


def start(rows: Rows, rng: np.random.Generator) -> np.ndarray:
    d, at, q, p = rows.base, rows.slices(), np.zeros(rows.dimension), arena_config.PRIORS
    company, w = np.concatenate([d.company, d.loose_company]), np.concatenate([d.w, d.loose_w])
    count = np.bincount(company, minlength=len(d.companies))
    level = np.where(count > 0, np.bincount(company, weights=w, minlength=len(d.companies)) / np.maximum(count, 1), float(np.median(w)))
    industry = np.bincount(d.sector_of, weights=level, minlength=len(d.sectors)) / np.maximum(np.bincount(d.sector_of, minlength=len(d.sectors)), 1)
    for name in ("log_tau_c", "log_tau_u", "log_tau_h", "log_tau_omega", "log_tau_d", "log_tau_lambda"):
        q[_G[name]] = math.log(0.2)
    q[_G["log_tau_m"]], q[_G["c0"]], q[_G["lam"]], q[_G["log_nu"]] = math.log(0.5), p["c_mean"], p["log_scale_mean"], p["log_nu_mean"]
    q[: len(pair.GLOBALS)] += rng.normal(0, 0.2, len(pair.GLOBALS))
    q[_G["lambda0"]] = config.PRIORS["margin_mean"] + rng.normal(0, 0.05)
    q[_G["m0"]] = float(np.mean(industry)) + rng.normal(0, 0.2)
    q[at["z_m"]], q[at["z_a"]] = industry + rng.normal(0, 0.1, len(industry)), level + rng.normal(0, 0.1, len(level))
    q[at["z_omega"]] = rng.normal(0, 0.1, len(level))
    return q


def fit(rows: Rows, unit: float, seed: Sequence[int], flags: int, chains: int = 4, warmup: int = 400, draws: int = 400) -> Fit:
    if len(rows.base.companies) < SMALLEST[0] or len(rows.base.sectors) < SMALLEST[1]:
        raise ValueError(f"{len(rows.base.companies)} companies in {len(rows.base.sectors)} industries: use pair.fit, these coordinates need more data")
    density = direct(pair.compiled(rows, flags)[0], rows, flags)
    streams = np.random.SeedSequence(list(seed)).spawn(chains + 1)
    starts = np.random.default_rng(streams[0])
    made = [nuts.sample(density, start(rows, starts), warmup, draws, np.random.default_rng(s), config.TARGET_ACCEPT, config.MAX_DEPTH, None) for s in streams[1:]]
    cube = np.stack([chain.draws for chain in made])
    each = range(rows.dimension)
    diagnostics = {"rhat_max": float(np.max([nuts.rhat(cube[:, :, k]) for k in each])) if chains > 1 else float("nan"),
                   "ess_min": float(np.min([nuts.ess(cube[:, :, k]) for k in each])), "divergences": float(sum(chain.divergences for chain in made)),
                   "draws": float(chains * draws), "mean_depth": float(np.mean([chain.depth.mean() for chain in made]))}
    return Fit(rows, flags, unit, to_standard(cube.reshape(-1, rows.dimension), rows, flags), diagnostics, rows.slices())


def invented(companies: int, years: int = 8, industries: int = 33, seed: int = 0) -> tuple[Rows, Rows]:
    rng = np.random.default_rng([config.SEED, 6, companies, seed])
    t = {**known.CENTRE, **known.NEW}
    y, zero = rng.standard_t(4, (years + 1, companies)) * 0.8, np.zeros((years + 1, companies))
    sales, w = known.simulate({**t, "delta": 0.0, "lambda0": 0.0, "tau_lambda": 0.0}, known.effects({**t, "tau_lambda": 0.0}, rng, industries, years, companies),
                              y, zero, zero, zero, years - 1, rng)
    scale = config.UNIT["O"]
    g1, g2 = np.expm1(0.1 * y) / scale, np.expm1(0.1 * (w[1:] - w[:-1] + y)) / scale
    change = 0.25 * g1 + rng.standard_t(4, y.shape) * 0.7
    loss = rng.gamma(1.5, 2.0, companies) + change < 0
    return sales, known.simulate(t, known.effects(t, rng, industries, years, companies), change, loss, g1, g2, years - 1, rng)[0]


def cost(companies: int) -> dict[str, Any]:
    out: dict[str, Any] = {"companies": companies}
    for name, rows, flags in zip(("sales", "profit"), invented(companies), (SALES, PROFIT)):
        began = time.process_time()
        made = fit(rows, 1.0, [config.SEED, 7, companies], flags)
        out[name] = {"rows": len(rows.base.w), "numbers": rows.dimension, "minutes": (time.process_time() - began) / 60, **made.diagnostics,
                     "found": {k: v for k, v in made.summary().items() if k in ("d", "delta", "lambda", "alpha1")}}
    return out


def markdown(found: list[dict[str, Any]]) -> str:
    put = known.NEW
    lines = ["# What `pair` costs for a whole market", "", "Invented companies, eight finished years each, 33 industries, one world a row. Four chains of 400 + 400 draws, one after another; "
             "minutes of one processor core. Written by `python -m guidance.next.market`.", "",
             f"Put in: d {put['d0']}, delta {put['delta']}, lambda {put['lambda0']}, alpha1 {put['alpha1']}.", "",
             "| companies | half | company-years | numbers sampled | minutes | worst R-hat | smallest effective size | divergences | found: d, delta, lambda, alpha1 |",
             "|---:|---|---:|---:|---:|---:|---:|---:|---|"]
    for row in found:
        for half in ("sales", "profit"):
            c = row[half]
            shown = ", ".join(f"{c['found'][k][0]:.2f}" if k in c["found"] and not (half == "sales" and k == "delta") else "none" for k in ("d", "delta", "lambda", "alpha1"))
            lines.append(f"| {row['companies']:,} | {half} | {c['rows']:,} | {c['numbers']:,} | {c['minutes']:.0f} | {c['rhat_max']:.3f} | {c['ess_min']:.0f} | {c['divergences']:.0f} | {shown} |")
    return "\n".join(lines) + "\n"


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    found = json.loads((OUT / "cost.json").read_text(encoding="utf-8")) if (OUT / "cost.json").exists() else []
    for companies in (300, 1000):
        if companies not in {row["companies"] for row in found}:
            found.append(cost(companies))
            dump(OUT / "cost.json", found)                                      # a stopped run goes on with the next size
            print(companies, found[-1], file=sys.stderr, flush=True)
    (OUT / "cost.md").write_text(markdown(json.loads((OUT / "cost.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
