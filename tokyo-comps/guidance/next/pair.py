"""`pair`: sales of the remaining months, then their profit given those sales (docs/NEXT.md, section 3).

The two halves share one density. Sales use it without the link; profit uses it with the growth of sales in the first half (g1) and in the
rest (g2). For one company-year, in units of config.UNIT:

    w ~ a + rho (w' - a) - c y + lambda (g2 - (1 - c) g1) + tau_u z_u + sd e
    log sd = lam + omega + h + kappa [half-year report] + d ln((1 + |y|) / 2) + delta [operating loss in the first half]
    e: Student-t(nu) whose spread is exp(alpha) above the middle and exp(-alpha) below, alpha = alpha0 + alpha1 tanh(y / 2)

p(sales, profit | data) is the product of the two posteriors, because p(sales, profit) = p(sales) p(profit | sales) and no parameter stands in both.
A forecast draws the sales first and hands each draw to the profit's line.

The density stands here in numpy, to be read, and in pair.c, to be used; a test holds them equal, and equal to the arena's where the new parts are off.
"""
from __future__ import annotations

import ctypes
import hashlib
import json
import math
import os
import subprocess
import tempfile
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Mapping, Sequence

import numpy as np
from scipy import special

from arena import config as arena_config, native, nuts
from arena.hier import Data

from . import config

SOURCE = Path(__file__).with_name("pair.c")
GLOBALS = ("logit_rho", "c0", "log_tau_c", "m0", "log_tau_m", "log_tau_a", "lam", "log_tau_omega", "kappa", "log_tau_u", "log_tau_h", "log_nu",
           "d0", "log_tau_d", "delta", "alpha0", "alpha1", "lambda0", "log_tau_lambda")
EFFECTS = ("z_c", "z_m", "z_u", "z_h", "z_a", "z_omega", "z_d", "z_lambda")
PARTS = ("state", "skew", "link")               # bit k switches part k on
SALES, PROFIT = 3, 7                            # the parts of the two halves
_G = {name: k for k, name in enumerate(GLOBALS)}


def without(flags: int, part: str) -> int:
    return flags & ~(1 << PARTS.index(part))


@dataclass(frozen=True)
class Rows:
    """Finished company-years: the arena's arrays (in units), and what is new per linked row. g1 and g2 are in the profit's unit too."""
    base: Data
    loss: np.ndarray
    g1: np.ndarray
    g2: np.ndarray

    @property
    def dimension(self) -> int:
        d = self.base
        return len(GLOBALS) + 4 * len(d.sectors) + 2 * len(d.years) + 2 * len(d.companies)

    def slices(self) -> dict[str, slice]:
        d, out, at = self.base, {}, len(GLOBALS)
        sizes = {"z_u": len(d.years), "z_h": len(d.years), "z_a": len(d.companies), "z_omega": len(d.companies)}
        for name in EFFECTS:
            size = sizes.get(name, len(d.sectors))
            out[name] = slice(at, at + size)
            at += size
        return out


def state_of(y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """ln((1 + |y|) / 2) and tanh(y / 2). From pair.c, so that every machine starts its chains from the same digits; numpy's where there is no compiler."""
    lib, flat = library(), np.ascontiguousarray(y, dtype=float).ravel()
    if lib is None:
        return np.log((1 + np.abs(y)) / 2), np.tanh(np.asarray(y) / 2)
    size, lean = np.empty(len(flat)), np.empty(len(flat))
    lib.pair_state(ctypes.c_int(len(flat)), *(ctypes.c_void_p(block.ctypes.data) for block in (flat, size, lean)))
    return size.reshape(np.shape(y)), lean.reshape(np.shape(y))


def size_of(y: np.ndarray) -> np.ndarray:
    return state_of(y)[0]


def lean_of(y: np.ndarray) -> np.ndarray:
    return state_of(y)[1]


def prior_vector() -> np.ndarray:
    shared, own = arena_config.PRIORS, config.PRIORS
    return np.array([*(shared[k] for k in ("logit_rho_sd", "c_mean", "c_sd", "c_sector", "m_sd", "m_sector", "a_company", "log_scale_mean", "log_scale_sd",
                                           "log_scale_company", "regime_sd", "year_level", "year_scale", "log_nu_mean", "log_nu_sd")),
                     *(own[k] for k in ("state_sd", "state_sector", "loss_sd", "skew_sd", "skew_slope_sd", "margin_mean", "margin_sd", "margin_sector"))])


def log_density(q: np.ndarray, rows: Rows, flags: int) -> tuple[float, np.ndarray]:
    """The density and its gradient in numpy: priors, effects, likelihood."""
    p, own, d, at = arena_config.PRIORS, config.PRIORS, rows.base, rows.slices()
    state, skew, link = (bool(flags >> k & 1) for k in range(3))
    g, lp = np.zeros(len(q)), 0.0

    def normal(name: str, mean: float, sd: float) -> float:
        nonlocal lp
        z = (q[_G[name]] - mean) / sd
        lp -= 0.5 * z * z
        g[_G[name]] -= z / sd
        return float(q[_G[name]])

    def spread(name: str, scale: float) -> float:
        nonlocal lp
        t = math.exp(min(float(q[_G[name]]), 700.0))
        lp += float(q[_G[name]]) - 0.5 * (t / scale) ** 2
        g[_G[name]] += 1 - (t / scale) ** 2
        return t

    rho = float(special.expit(normal("logit_rho", 0, p["logit_rho_sd"])))
    c0, m0, lam = normal("c0", p["c_mean"], p["c_sd"]), normal("m0", 0, p["m_sd"]), normal("lam", p["log_scale_mean"], p["log_scale_sd"])
    kappa, nu = normal("kappa", 0, p["regime_sd"]), 2 + math.exp(min(normal("log_nu", p["log_nu_mean"], p["log_nu_sd"]), 700.0))
    tc, tm, ta = spread("log_tau_c", p["c_sector"]), spread("log_tau_m", p["m_sector"]), spread("log_tau_a", p["a_company"])
    tw, tu, th = spread("log_tau_omega", p["log_scale_company"]), spread("log_tau_u", p["year_level"]), spread("log_tau_h", p["year_scale"])
    d0, delta = normal("d0", 0, own["state_sd"] if state else 1), normal("delta", 0, own["loss_sd"] if state else 1)
    a0, a1 = normal("alpha0", 0, own["skew_sd"] if skew else 1), normal("alpha1", 0, own["skew_slope_sd"] if skew else 1)
    l0 = normal("lambda0", own["margin_mean"] if link else 0, own["margin_sd"] if link else 1)
    td = spread("log_tau_d", own["state_sector"]) if state else 0 * normal("log_tau_d", 0, 1)
    tl = spread("log_tau_lambda", own["margin_sector"]) if link else 0 * normal("log_tau_lambda", 0, 1)
    z = {name: q[at[name]] for name in EFFECTS}
    for name in EFFECTS:
        lp -= 0.5 * float(np.sum(z[name] ** 2))
        g[at[name]] -= z[name]

    level = m0 + tm * z["z_m"][d.sector_of] + ta * z["z_a"]
    company, n = np.concatenate([d.company, d.loose_company]), len(d.company)
    linked, s, y = np.arange(len(company)) < n, d.sector_of[d.company], d.y
    size, lean = size_of(y), lean_of(y)
    c, by_state, slope_l = c0 + tc * z["z_c"][s], d0 + td * z["z_d"][s], l0 + tl * z["z_lambda"][s]
    reach = rows.g2 - (1 - c) * rows.g1
    mean = level[company].astype(float)
    mean[:n] += rho * (d.before - level[d.company]) - c * y + tu * z["z_u"][d.year] + (slope_l * reach if link else 0.0)
    log_sd = lam + tw * z["z_omega"][company] + np.where(linked, 0.0, -0.5 * math.log(1 - rho * rho))
    log_sd[:n] += th * z["z_h"][d.year] + kappa * d.half + (by_state * size + delta * rows.loss if state else 0.0)
    alpha = np.zeros(len(company))
    if skew:
        alpha[:n] = a0 + a1 * lean
    gap = np.concatenate([d.w, d.loose_w]) - mean
    side = np.where(gap > 0, 1.0, -1.0)
    sd = np.exp(log_sd + side * alpha)
    e = gap / sd
    v = 1 + e * e / nu
    f = (nu + 1) / (nu * v)
    square = f * e * e
    lp += float(np.sum(-0.5 * (nu + 1) * np.log(v) - log_sd - np.log(np.cosh(alpha))))
    lp += len(e) * float(special.gammaln((nu + 1) / 2) - special.gammaln(nu / 2) - 0.5 * math.log(nu * math.pi))
    g[_G["log_nu"]] += (nu - 2) * (0.5 * float(np.sum(square / nu - np.log(v)))
                                   + len(e) * 0.5 * float(special.digamma((nu + 1) / 2) - special.digamma(nu / 2) - 1 / nu))
    dm, ds = f * e / sd, square - 1

    def pooled(name: str, middle: str, tau: str, t: float, values: np.ndarray, index: np.ndarray) -> None:
        """An effect middle + t z[index] that enters the density with the slopes `values`."""
        by = np.bincount(index, weights=values, minlength=len(z[name]))
        g[at[name]] += t * by
        g[_G[tau]] += t * float(np.sum(z[name] * by))
        if middle:
            g[_G[middle]] += float(np.sum(values))

    by_level = dm * np.where(linked, 1 - rho, 1.0)
    pooled("z_a", "m0", "log_tau_a", ta, by_level, company)
    pooled("z_m", "", "log_tau_m", tm, by_level, d.sector_of[company])
    pooled("z_c", "c0", "log_tau_c", tc, dm[:n] * ((slope_l * rows.g1 if link else 0.0) - y), s)
    pooled("z_u", "", "log_tau_u", tu, dm[:n], d.year)
    pooled("z_h", "", "log_tau_h", th, ds[:n], d.year)
    pooled("z_omega", "lam", "log_tau_omega", tw, ds, company)
    g[_G["kappa"]] += float(np.sum(ds[:n] * d.half))
    g[_G["logit_rho"]] += rho * (1 - rho) * (float(np.sum(dm[:n] * (d.before - level[d.company]))) + float(np.sum(ds[n:])) * rho / (1 - rho * rho))
    if state:
        pooled("z_d", "d0", "log_tau_d", td, ds[:n] * size, s)
        g[_G["delta"]] += float(np.sum(ds[:n] * rows.loss))
    if skew:
        da = side[:n] * square[:n] - np.tanh(alpha[:n])
        g[_G["alpha0"]] += float(np.sum(da))
        g[_G["alpha1"]] += float(np.sum(da * lean))
    if link:
        pooled("z_lambda", "lambda0", "log_tau_lambda", tl, dm[:n] * reach, s)
    return lp, g


# ---------- the same in C ----------

class Model(ctypes.Structure):
    """The struct of the same name in pair.c."""
    _fields_ = [*((name, ctypes.c_void_p) for name in ("prior", "sector_of", "company", "year", "half", "w", "before", "y", "loose_company", "loose_w",
                                                       "size", "lean", "loss", "g1", "g2", "work")),
                *((name, ctypes.c_int32) for name in ("flags", "companies", "sectors", "years", "n", "loose"))]


@lru_cache(maxsize=1)
def library() -> ctypes.CDLL | None:
    """pair.c, built once into the arena's private cache; None where there is no gcc (or ARENA_NO_C is set)."""
    if os.environ.get("ARENA_NO_C"):
        return None
    name = hashlib.sha256(SOURCE.read_bytes() + " ".join(native.FLAGS).encode()).hexdigest()[:20]
    target = native.cache_directory() / f"pair-{name}.so"
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
            built = Path(scratch) / "pair.so"
            try:
                subprocess.run(["gcc", *native.FLAGS, str(SOURCE), "-o", str(built), "-lm"], check=True, capture_output=True, text=True)
            except FileNotFoundError:
                return None
            except subprocess.CalledProcessError as error:
                raise RuntimeError(f"gcc could not build {SOURCE.name}:\n{error.stderr}") from error
            os.replace(built, target)
    loaded = ctypes.CDLL(str(target))
    loaded.pair_logp.restype = ctypes.c_double
    loaded.pair_state.restype = None
    return loaded


def compiled(rows: Rows, flags: int) -> tuple[nuts.LogDensity, nuts.FastMove | None]:
    """The density in C and the sampler's move around it; (the numpy density, None) where there is no compiler."""
    lib, d = library(), rows.base
    if lib is None:
        return (lambda q: log_density(q, rows, flags)), None
    integer, real = np.dtype(np.int32), np.dtype(np.float64)
    held = {name: np.ascontiguousarray(values, dtype=kind) for name, values, kind in (
        ("prior", prior_vector(), real), ("sector_of", d.sector_of, integer), ("company", d.company, integer), ("year", d.year, integer),
        ("half", d.half, real), ("w", d.w, real), ("before", d.before, real), ("y", d.y, real), ("loose_company", d.loose_company, integer),
        ("loose_w", d.loose_w, real), ("size", size_of(d.y), real), ("lean", lean_of(d.y), real), ("loss", rows.loss, real), ("g1", rows.g1, real),
        ("g2", rows.g2, real), ("work", np.empty(5 * len(d.companies) + len(d.years)), real))}
    model = Model(**{name: block.ctypes.data for name, block in held.items()}, flags=flags, companies=len(d.companies), sectors=len(d.sectors),
                  years=len(d.years), n=len(d.w), loose=len(d.loose_w))
    at = ctypes.byref(model)
    address = lambda block: ctypes.c_void_p(block.ctypes.data)                                      # noqa: E731

    def density(q: np.ndarray, _held: dict[str, np.ndarray] = held) -> tuple[float, np.ndarray]:    # `held` must outlive the pointers
        q = np.ascontiguousarray(q, dtype=real)
        g = np.empty(len(q))
        value = lib.pair_logp(address(q), address(g), at)
        return (value if math.isfinite(value) else -math.inf), g

    def move(q: np.ndarray, grad: np.ndarray, lp: float, inverse: np.ndarray, step: float, deepest: int, normals: np.ndarray, coins: np.ndarray,
             _held: dict[str, np.ndarray] = held) -> tuple[np.ndarray, np.ndarray, float, float, int, bool]:
        q, grad, level, out = q.copy(), grad.copy(), ctypes.c_double(lp), np.empty(4)
        if lib.nuts_move(at, len(q), address(q), address(grad), ctypes.byref(level), address(inverse), ctypes.c_double(step), deepest,
                         address(normals), address(coins), address(out)):
            raise MemoryError("guidance/next/pair.c: nuts_move")
        return q, grad, level.value, float(out[0]), int(out[1]), bool(out[2])

    return density, move


# ---------- the fit and its forecast ----------

@dataclass(frozen=True)
class Fit:
    rows: Rows
    flags: int
    unit: float
    draws: np.ndarray                           # (draws of all chains, dimension)
    diagnostics: Mapping[str, float]
    _at: Mapping[str, slice] = field(repr=False, default_factory=dict)

    def of(self, name: str) -> np.ndarray:
        return self.draws[:, _G[name]] if name in _G else self.draws[:, self._at[name]]

    def summary(self) -> dict[str, list[float]]:
        """Posterior mean and central 80% range of the numbers a reader can hold on to. `below 0` is a probability."""
        made = {"rho": special.expit(self.of("logit_rho")), "c": self.of("c0"), "typical_sd": self.unit * np.exp(self.of("lam")),
                "sd_of_year_shock": self.unit * np.exp(self.of("log_tau_u")), "degrees_of_freedom": 2 + np.exp(self.of("log_nu"))}
        if self.flags & 1:
            made |= {"d": self.of("d0"), "delta": self.of("delta")}
        if self.flags & 2:
            made |= {"alpha0": self.of("alpha0"), "alpha1": self.of("alpha1")}
        if self.flags & 4:
            made |= {"lambda": self.of("lambda0")}
        return {name: [float(np.mean(v)), float(np.quantile(v, 0.1)), float(np.quantile(v, 0.9))] for name, v in made.items()}


@dataclass(frozen=True)
class Mixture:
    """One Student-t with two spreads per posterior draw, in w's own unit."""
    centre: np.ndarray
    scale: np.ndarray
    nu: np.ndarray
    alpha: np.ndarray
    share: np.ndarray | None = None             # lambda: how much of a change of sales in the rest of the year reaches the profit

    def given(self, g2: np.ndarray) -> "Mixture":
        """The profit's mixture once sales in the rest of the year grow by g2, one value per component."""
        assert self.share is not None
        return Mixture(self.centre + self.share * g2, self.scale, self.nu, self.alpha, self.share)

    def height(self, x: np.ndarray) -> np.ndarray:
        """The distribution function at the points x."""
        gap = x[None, :] - self.centre[:, None]
        upper = special.expit(2 * self.alpha)[:, None]                      # the share above the middle: e^a / (e^a + e^-a)
        side = np.exp(np.where(gap > 0, 1.0, -1.0) * self.alpha[:, None])
        below = special.stdtr(self.nu[:, None], -np.abs(gap) / (self.scale[:, None] * side))       # each side's own tail, up to 1/2
        return np.mean(np.where(gap > 0, 1 - 2 * upper * below, 2 * (1 - upper) * below), axis=0)

    def quantiles(self, levels: np.ndarray, knots: int = 160) -> np.ndarray:
        """As arena.hier.mixture_quantiles: a coarse grid, then the function taken near each level and read backwards."""
        middle = float(np.median(self.centre))
        reach = float(np.max(np.abs(self.centre - middle))) + 60 * float(np.max(self.scale * np.exp(np.abs(self.alpha))))
        x = middle + reach * np.sinh(np.linspace(-9, 9, knots)) / math.sinh(9)
        around = np.unique(np.concatenate([[levels[0] / 2], levels, (levels[1:] + levels[:-1]) / 2, [(1 + levels[-1]) / 2]]))
        x = np.interp(around, self.height(x), x)
        return np.interp(levels, self.height(x), x)

    def draw(self, rng: np.random.Generator) -> np.ndarray:
        """One value from each draw's own distribution."""
        size = np.abs(rng.standard_t(self.nu)) * self.scale
        up = rng.random(len(size)) < special.expit(2 * self.alpha)
        return self.centre + np.where(up, size * np.exp(self.alpha), -size * np.exp(-self.alpha))


@dataclass(frozen=True)
class Open:
    """What is known of an open company-year, in the target's own unit (not divided by config.UNIT)."""
    code: str
    sector: str
    year: int
    half: bool
    before: float
    y: float
    loss: bool = False
    g1: float = 0.0


def predictive(fit: Fit, case: Open, rng: np.random.Generator, use: int, g2: np.ndarray | None = None) -> Mixture:
    """w of an open company-year, one component per posterior draw used. `g2`: the growth of sales in the rest, one per component (else none).

    A company, industry or year the fit has not met is drawn from its population, once per posterior draw."""
    picked = np.linspace(0, len(fit.draws) - 1, use).astype(int)
    d, fresh = fit.rows.base, rng.normal(size=(8, use))

    def get(name: str) -> np.ndarray:
        return fit.draws[picked, _G[name]]

    def effect(name: str, known: Sequence[object], who: object) -> np.ndarray:
        return fit.draws[picked, fit._at[name].start + list(known).index(who)] if who in known else fresh[EFFECTS.index(name)]

    y, rho = case.y / fit.unit, special.expit(get("logit_rho"))
    c = get("c0") + np.exp(get("log_tau_c")) * effect("z_c", d.sectors, case.sector)
    level = (get("m0") + np.exp(get("log_tau_m")) * effect("z_m", d.sectors, case.sector)
             + np.exp(get("log_tau_a")) * effect("z_a", d.companies, case.code))
    log_sd = (get("lam") + np.exp(get("log_tau_omega")) * effect("z_omega", d.companies, case.code)
              + np.exp(get("log_tau_h")) * effect("z_h", d.years, case.year) + case.half * get("kappa"))
    centre = level + rho * (case.before / fit.unit - level) - c * y + np.exp(get("log_tau_u")) * effect("z_u", d.years, case.year)
    alpha, share = np.zeros(use), None
    if fit.flags & 1:
        log_sd = log_sd + (get("d0") + np.exp(get("log_tau_d")) * effect("z_d", d.sectors, case.sector)) * float(size_of(np.array(y))) + case.loss * get("delta")
    if fit.flags & 2:
        alpha = get("alpha0") + get("alpha1") * float(lean_of(np.array(y)))
    if fit.flags & 4:
        share = get("lambda0") + np.exp(get("log_tau_lambda")) * effect("z_lambda", d.sectors, case.sector)
        centre = centre - share * (1 - c) * case.g1 / fit.unit
    made = Mixture(centre * fit.unit, np.exp(log_sd) * fit.unit, 2 + np.exp(get("log_nu")), alpha, share)
    return made if g2 is None or share is None else made.given(g2)


def start_points(rows: Rows, chains: int, rng: np.random.Generator) -> list[np.ndarray]:
    """As the arena's: globals around the middle of their priors, effects near zero, the common level near the data's."""
    p, at, out = arena_config.PRIORS, rows.slices(), []
    for _ in range(chains):
        q = np.zeros(rows.dimension)
        for name in ("log_tau_c", "log_tau_u", "log_tau_h", "log_tau_omega", "log_tau_d", "log_tau_lambda"):
            q[_G[name]] = math.log(0.2)
        q[_G["c0"]], q[_G["lam"]], q[_G["log_nu"]], q[_G["lambda0"]] = p["c_mean"], p["log_scale_mean"], p["log_nu_mean"], config.PRIORS["margin_mean"]
        q[: len(GLOBALS)] += rng.normal(0, 0.5, len(GLOBALS)) * np.where(np.arange(len(GLOBALS)) >= _G["d0"], 0.4, 1.0)
        q[_G["m0"]] = float(np.median(np.concatenate([rows.base.w, rows.base.loose_w]))) + rng.normal(0, 0.3)
        for name in EFFECTS:
            q[at[name]] = rng.normal(0, 0.3, at[name].stop - at[name].start)
        out.append(q)
    return out


def fit(rows: Rows, unit: float, seed: Sequence[int], flags: int, chains: int = config.CHAINS, warmup: int = config.WARMUP,
        draws: int = config.DRAWS) -> Fit:
    density, move = compiled(rows, flags)
    streams = np.random.SeedSequence(list(seed)).spawn(chains + 1)
    starts = start_points(rows, chains, np.random.default_rng(streams[0]))
    made = [nuts.sample(density, q, warmup, draws, np.random.default_rng(stream), config.TARGET_ACCEPT, config.MAX_DEPTH, move)
            for q, stream in zip(starts, streams[1:])]
    cube = np.stack([chain.draws for chain in made])
    each = range(rows.dimension)
    rhats = np.array([nuts.rhat(cube[:, :, k]) for k in each]) if chains > 1 else np.array([np.nan])
    sizes = np.array([nuts.ess(cube[:, :, k]) for k in each])
    diagnostics = {"rhat_max": float(np.max(rhats)), "ess_min": float(np.min(sizes)), "ess_min_globals": float(np.min(sizes[: len(GLOBALS)])),
                   "divergences": float(sum(chain.divergences for chain in made)), "draws": float(chains * draws),
                   "mean_depth": float(np.mean([chain.depth.mean() for chain in made])), "step": float(np.mean([chain.step for chain in made])),
                   "accept": float(np.mean([chain.accept for chain in made]))}
    return Fit(rows, flags, unit, cube.reshape(-1, rows.dimension), diagnostics, rows.slices())


def believed(rows: Rows, unit: float, seed: Sequence[int], flags: int, chains: int = config.CHAINS, warmup: int = config.WARMUP,
             draws: int = config.DRAWS, insist: bool = True) -> Fit:
    """Sampled once more, twice as long, where the first run had not mixed. The rule looks at the sampler's own numbers only."""
    made = kept(rows, unit, seed, flags, chains, warmup, draws)
    if insist and (made.diagnostics["rhat_max"] > config.RHAT or made.diagnostics["ess_min"] < config.ESS):
        made = kept(rows, unit, seed, flags, chains, 2 * warmup, 2 * draws)
    return made


def kept(rows: Rows, unit: float, seed: Sequence[int], flags: int, chains: int, warmup: int, draws: int) -> Fit:
    """`fit`, from the private cache when the same data, code and settings have been sampled before (NEXT_CACHE names the directory)."""
    where = os.environ.get("NEXT_CACHE")
    if not where:
        return fit(rows, unit, seed, flags, chains, warmup, draws)
    key = hashlib.sha256()
    for source in (Path(__file__), SOURCE, Path(__file__).with_name("config.py"), Path(nuts.__file__)):
        key.update(source.read_bytes())
    for name, value in (*vars(rows.base).items(), ("loss", rows.loss), ("g1", rows.g1), ("g2", rows.g2)):
        key.update(name.encode() + (value.tobytes() if isinstance(value, np.ndarray) else repr(value).encode()))
    key.update(repr((unit, tuple(seed), flags, chains, warmup, draws)).encode())
    path = Path(where) / f"{key.hexdigest()[:32]}.npz"
    if path.exists():
        with np.load(path) as saved:
            return Fit(rows, flags, unit, saved["draws"], json.loads(str(saved["diagnostics"])), rows.slices())
    made = fit(rows, unit, seed, flags, chains, warmup, draws)
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(f".{os.getpid()}.partial.npz")
    np.savez(partial, draws=made.draws, diagnostics=np.array(json.dumps(dict(made.diagnostics))))
    partial.replace(path)
    return made
