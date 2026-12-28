"""Invented companies drawn from the model of tree.py itself, so that the right answer is known: for the sampler's checks and for sizes nobody has data for yet."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import special

from .tree import PRIORS, SHARED, Panel, Parts, state_of
from arena import config as arena_config

_S = {name: k for k, name in enumerate(SHARED)}
CHANGE = {"df": 3.0, "size": 1.0, "year": 0.5}          # y, the change of the first half, in units: fat tails and a part common to the year. Not modelled, only given.


@dataclass(frozen=True)
class World:
    panel: Panel                                # finished years, and one open year a company in `ask`
    shared: np.ndarray
    level: np.ndarray                           # a, by company
    industry: np.ndarray                        # (industries, 2 + years): m, c, v
    year: np.ndarray                            # u
    truth: np.ndarray                           # w of the open years


def from_prior(rng: np.random.Generator, parts: Parts = Parts()) -> np.ndarray:
    p, q = arena_config.PRIORS, np.zeros(len(SHARED))
    for name, mean, sd in (("logit_rho", 0, p["logit_rho_sd"]), ("lam", p["log_scale_mean"], p["log_scale_sd"]), ("kappa", 0, p["regime_sd"]),
                           ("log_nu", p["log_nu_mean"], p["log_nu_sd"]), ("m0", 0, p["m_sd"]), ("c0", p["c_mean"], p["c_sd"])):
        q[_S[name]] = rng.normal(mean, sd)
    for name, size in (("a", p["a_company"]), ("m", p["m_sector"]), ("c", p["c_sector"]), ("v", PRIORS["industry_year"]), ("u", p["year_level"]),
                       ("omega", p["log_scale_company"]), ("h", p["year_scale"])):
        q[_S["log_tau_" + name]] = np.log(size * abs(rng.normal()))
    q[_S["d"]] = PRIORS["state_sd"] * rng.normal() if parts.state else 0.0
    if not parts.industry_year:
        q[_S["log_tau_v"]] = -8.0
    return q


def make(rng: np.random.Generator, companies: int, industries: int, years: int, shared: np.ndarray, hidden: float = 0.0, entering: float = 0.3) -> World:
    """`years` finished fiscal years and one open. A share `entering` of the companies starts late; a share `hidden` does not teach."""
    q = dict(zip(SHARED, shared))
    tau = {name[8:]: float(np.exp(value)) for name, value in q.items() if name.startswith("log_tau_")}
    rho, nu, T = float(special.expit(q["logit_rho"])), 2 + float(np.exp(q["log_nu"])), years + 1
    industry_of = np.sort(rng.choice(industries, companies, p=rng.dirichlet(np.full(industries, 2.0)))) if companies > industries else np.arange(companies) % industries
    u, h = tau["u"] * rng.normal(size=T), tau["h"] * rng.normal(size=T)
    m, c = q["m0"] + tau["m"] * rng.normal(size=industries), q["c0"] + tau["c"] * rng.normal(size=industries)
    v = u + tau["v"] * rng.normal(size=(industries, T))
    a, omega = m[industry_of] + tau["a"] * rng.normal(size=companies), tau["omega"] * rng.normal(size=companies)
    begins = np.where(rng.random(companies) < entering, rng.integers(0, max(years - 1, 1), companies), 0)
    y = CHANGE["size"] * rng.standard_t(CHANGE["df"], (companies, T)) / np.sqrt(3) + CHANGE["year"] * rng.normal(size=T)
    scale = np.exp(q["lam"] + omega)
    before = a + scale / np.sqrt(1 - rho ** 2) * rng.standard_t(nu, companies)
    columns: dict[str, list[np.ndarray]] = {name: [] for name in ("company", "year", "w", "before", "y")}
    columns["company"].append(np.arange(companies))
    for name, value in (("year", np.full(companies, -1)), ("w", before), ("before", np.zeros(companies)), ("y", np.zeros(companies))):
        columns[name].append(value)
    half = np.array([float(t >= T // 2) for t in range(T)])
    truth = ask_before = before
    for t in range(T):
        sd = scale * np.exp(h[t] + q["kappa"] * half[t] + q["d"] * state_of(y[:, t]))
        w = a + rho * (before - a) - c[industry_of] * y[:, t] + v[industry_of, t] + sd * rng.standard_t(nu, companies)
        if t == years:
            truth, ask_before = w, before
            break
        there = np.flatnonzero(begins <= t)
        for name, value in (("company", there), ("year", np.full(len(there), t)), ("w", w[there]), ("before", before[there]), ("y", y[there, t])):
            columns[name].append(value)
        before = np.where(begins <= t, w, before)
    flat = {name: np.concatenate(blocks) for name, blocks in columns.items()}
    order = np.lexsort((flat["year"], flat["company"]))
    flat = {name: value[order] for name, value in flat.items()}
    everybody = np.arange(companies)
    data = Panel(tuple(f"{k:05d}" for k in everybody), tuple(f"industry {k:02d}" for k in range(industries)), tuple(range(T)), industry_of,
                 rng.random(companies) >= hidden, np.concatenate([[0], np.cumsum(np.bincount(flat["company"], minlength=companies))]), flat["year"],
                 np.where(flat["year"] >= 0, half[flat["year"]], 0.0), flat["w"], flat["before"], flat["y"], everybody, np.full(companies, years), np.full(companies, half[years]),
                 ask_before, y[:, years])
    return World(data, shared, a, np.column_stack([m, c, v]), u, truth)


def part(world: World, keep: np.ndarray, teaches: np.ndarray, asked: np.ndarray) -> Panel:
    """Only the companies `keep`, with other teachers, and the open years of `asked` alone."""
    p = world.panel
    rows = np.concatenate([np.arange(p.first[i], p.first[i + 1]) for i in keep])
    at = np.searchsorted(keep, asked)
    return Panel(tuple(p.companies[i] for i in keep), p.industries, p.years, p.industry_of[keep], teaches[keep], np.concatenate([[0], np.cumsum(np.diff(p.first)[keep])]), p.year[rows], p.half[rows],
                 p.w[rows], p.before[rows], p.y[rows], at, p.ask_year[asked], p.ask_half[asked], p.ask_before[asked], p.ask_y[asked])
