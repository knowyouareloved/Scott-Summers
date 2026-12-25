"""The hierarchical model: one regression that holds every simple rule of study 2 as a special case.

For company i and fiscal year t let w be the rest of the year relative to the part reported:

    revenue             w = log(rest / year to date)
    operating profit    w = rest / rest of last year's revenue - year to date / last year's revenue to date

and y the change of the year to date on a year before (study 2's y). With r the change of the rest,
w = w' + r - y holds exactly (w' = last year's w on this report's basis). The model is

    w[i,t] = a[i] + rho (w'[i,t] - a[i]) - c[s] y[i,t] + u[t] + sd[i,t] e,        e ~ Student-t(nu)
    log sd[i,t] = lam + omega[i] + h[t] + kappa [the report is a half-year report]

    rho = 1, c = 1   `rest`       reported so far + last year's remaining months
    rho = 1, c = 0   `carried`    the change so far carries
    rho = 0, c = 0   `share`      the company's own usual share of the year
    rho = 1, c in (0, 1)  `carry` study 2's candidate, with carry b = 1 - c

so the posterior says how much of each rule to use, and its predictive distribution is a range that
differs by company. Companies are pooled within sectors, sectors with each other. Priors, reasons and
limits: arena/README.md. The density and its gradient exist twice, here in numpy (to be read) and in
hier.c (to be used); a test holds them equal.
"""
from __future__ import annotations

import ctypes
import math
from dataclasses import dataclass, field
from typing import Mapping, Sequence

import numpy as np
from scipy import special

from . import config, native, nuts

GLOBALS = ("logit_rho", "c0", "log_tau_c", "m0", "log_tau_m", "log_tau_a", "lam", "log_tau_omega", "kappa", "log_tau_u", "log_tau_h", "log_nu")
PARTS = ("year_level", "year_scale", "regime", "company_scale", "tails", "sectors", "company_level")     # bit k switches part k on
FULL = (1 << len(PARTS)) - 1
_G = {name: k for k, name in enumerate(GLOBALS)}


def without(*parts: str) -> int:
    """The flags of the model with these parts switched off."""
    flags = FULL
    for part in parts:
        flags &= ~(1 << PARTS.index(part))
    return flags


@dataclass(frozen=True)
class Data:
    """Finished company-years as arrays, w and y in units (config.UNIT). `loose`: years known without the year before."""
    companies: tuple[str, ...]
    sectors: tuple[str, ...]
    years: tuple[int, ...]
    sector_of: np.ndarray
    company: np.ndarray
    year: np.ndarray
    half: np.ndarray
    w: np.ndarray
    before: np.ndarray
    y: np.ndarray
    loose_company: np.ndarray
    loose_w: np.ndarray

    @property
    def dimension(self) -> int:
        return len(GLOBALS) + 2 * (len(self.sectors) + len(self.years) + len(self.companies))

    def slices(self) -> dict[str, slice]:
        out, at = {}, len(GLOBALS)
        for name, size in (("z_c", len(self.sectors)), ("z_m", len(self.sectors)), ("z_u", len(self.years)), ("z_h", len(self.years)),
                           ("a", len(self.companies)), ("z_omega", len(self.companies))):
            out[name] = slice(at, at + size)
            at += size
        return out


def prior_vector() -> np.ndarray:
    p = config.PRIORS
    return np.array([p[k] for k in ("logit_rho_sd", "c_mean", "c_sd", "c_sector", "m_sd", "m_sector", "a_company", "log_scale_mean",
                                    "log_scale_sd", "log_scale_company", "regime_sd", "year_level", "year_scale", "log_nu_mean", "log_nu_sd")])


def log_density(q: np.ndarray, data: Data, flags: int = FULL) -> tuple[float, np.ndarray]:
    """The density in numpy, a sum of three readable blocks: priors of the globals, the effects, the likelihood."""
    p, on = config.PRIORS, {part: bool(flags >> k & 1) for k, part in enumerate(PARTS)}
    g = np.zeros(len(q))
    at = data.slices()
    lp = 0.0

    def normal(name: str, mean: float, sd: float) -> float:
        nonlocal lp
        z = (q[_G[name]] - mean) / sd
        lp -= 0.5 * z * z
        g[_G[name]] -= z / sd
        return float(q[_G[name]])

    def spread(name: str, scale: float) -> float:
        """t = exp(x) with a half-normal prior: log density of x is -t^2 / (2 scale^2) + x."""
        nonlocal lp
        x = float(q[_G[name]])
        t = math.exp(min(x, 700.0))
        lp += x - 0.5 * (t / scale) ** 2
        g[_G[name]] += 1 - (t / scale) ** 2
        return t

    rho = float(special.expit(normal("logit_rho", 0, p["logit_rho_sd"])))
    c0, m0, lam = normal("c0", p["c_mean"], p["c_sd"]), normal("m0", 0, p["m_sd"]), normal("lam", p["log_scale_mean"], p["log_scale_sd"])
    tc, tm = spread("log_tau_c", p["c_sector"]), spread("log_tau_m", p["m_sector"])
    ta, tw = spread("log_tau_a", p["a_company"]), spread("log_tau_omega", p["log_scale_company"])
    # a part that is switched off keeps its parameters, as independent standard normals the likelihood never sees
    kappa = normal("kappa", 0, p["regime_sd"]) if on["regime"] else 0.0 * normal("kappa", 0, 1)
    tu = spread("log_tau_u", p["year_level"]) if on["year_level"] else 1.0 + 0.0 * normal("log_tau_u", 0, 1)
    th = spread("log_tau_h", p["year_scale"]) if on["year_scale"] else 1.0 + 0.0 * normal("log_tau_h", 0, 1)
    nu = 2 + math.exp(min(normal("log_nu", p["log_nu_mean"], p["log_nu_sd"]), 700.0)) if on["tails"] else 0.0 * normal("log_nu", 0, 1)

    z_c, z_m, z_u, z_h, a, z_w = (q[at[name]] for name in ("z_c", "z_m", "z_u", "z_h", "a", "z_omega"))
    for name in ("z_c", "z_m", "z_u", "z_h", "z_omega"):
        lp -= 0.5 * float(np.sum(q[at[name]] ** 2))
        g[at[name]] -= q[at[name]]
    centre = m0 + (tm * z_m if on["sectors"] else 0.0 * z_m)
    pull = np.zeros(len(data.companies))                                    # d log density / d centre of company i
    if on["company_level"]:
        gap = (a - centre[data.sector_of]) / ta
        lp -= 0.5 * float(np.sum(gap * gap)) + len(gap) * math.log(ta)
        g[at["a"]] -= gap / ta
        g[_G["log_tau_a"]] += float(np.sum(gap * gap - 1))
        pull += gap / ta
        level = a
    else:
        lp -= 0.5 * float(np.sum(a * a))
        g[at["a"]] -= a
        level = centre[data.sector_of]

    company = np.concatenate([data.company, data.loose_company])
    n = len(data.company)
    linked = np.arange(len(company)) < n
    row_sector = data.sector_of[data.company]
    c = c0 + (tc * z_c if on["sectors"] else 0.0 * z_c)
    mean = level[company].astype(float)
    mean[:n] += rho * (data.before - level[data.company]) - c[row_sector] * data.y + (tu * z_u[data.year] if on["year_level"] else 0.0)
    log_sd = lam + (tw * z_w[company] if on["company_scale"] else 0.0) + np.where(linked, 0.0, -0.5 * math.log(1 - rho * rho))
    log_sd[:n] += (th * z_h[data.year] if on["year_scale"] else 0.0) + kappa * data.half
    sd = np.exp(log_sd)
    e = (np.concatenate([data.w, data.loose_w]) - mean) / sd
    if on["tails"]:
        v = 1 + e * e / nu
        slope = (nu + 1) / (nu * v) * e
        lp += float(np.sum(-0.5 * (nu + 1) * np.log(v))) + len(e) * float(
            special.gammaln((nu + 1) / 2) - special.gammaln(nu / 2) - 0.5 * math.log(nu * math.pi))
        by_nu = 0.5 * float(np.sum(slope * e / nu - np.log(v)))
        by_nu += len(e) * 0.5 * float(special.digamma((nu + 1) / 2) - special.digamma(nu / 2) - 1 / nu)
        g[_G["log_nu"]] += (nu - 2) * by_nu
    else:
        slope = e
        lp += -0.5 * float(np.sum(e * e)) - len(e) * 0.5 * math.log(2 * math.pi)
    lp -= float(np.sum(log_sd))
    dm, ds = slope / sd, slope * e - 1                                      # by the mean and by the log scale of each row
    dl = np.bincount(company, weights=dm * np.where(linked, 1 - rho, 1.0), minlength=len(data.companies))
    if on["company_level"]:
        g[at["a"]] += dl
    else:
        pull += dl
    by_sector = np.bincount(data.sector_of, weights=pull, minlength=len(data.sectors))
    g[_G["m0"]] += float(np.sum(pull))
    if on["sectors"]:
        g[at["z_m"]] += tm * by_sector
        g[_G["log_tau_m"]] += tm * float(np.sum(z_m * by_sector))
        by_c = -np.bincount(row_sector, weights=dm[:n] * data.y, minlength=len(data.sectors))
        g[at["z_c"]] += tc * by_c
        g[_G["log_tau_c"]] += tc * float(np.sum(z_c * by_c))
    g[_G["c0"]] -= float(np.sum(dm[:n] * data.y))
    g[_G["logit_rho"]] += rho * (1 - rho) * (float(np.sum(dm[:n] * (data.before - level[data.company])))
                                              + float(np.sum(ds[n:])) * rho / (1 - rho * rho))
    if on["year_level"]:
        by_year = np.bincount(data.year, weights=dm[:n], minlength=len(data.years))
        g[at["z_u"]] += tu * by_year
        g[_G["log_tau_u"]] += tu * float(np.sum(z_u * by_year))
    if on["year_scale"]:
        by_year = np.bincount(data.year, weights=ds[:n], minlength=len(data.years))
        g[at["z_h"]] += th * by_year
        g[_G["log_tau_h"]] += th * float(np.sum(z_h * by_year))
    if on["regime"]:
        g[_G["kappa"]] += float(np.sum(ds[:n] * data.half))
    g[_G["lam"]] += float(np.sum(ds))
    if on["company_scale"]:
        by_company = np.bincount(company, weights=ds, minlength=len(data.companies))
        g[at["z_omega"]] += tw * by_company
        g[_G["log_tau_omega"]] += tw * float(np.sum(z_w * by_company))
    return lp, g


class Model(ctypes.Structure):
    """The struct of the same name in hier.c."""
    _fields_ = [(name, ctypes.c_void_p) for name in ("prior", "sector_of", "company", "year", "half", "w", "before", "y", "loose_company",
                                                     "loose_w", "work")]
    _fields_ += [(name, ctypes.c_int32) for name in ("flags", "companies", "sectors", "years", "n", "loose")]


def compiled(data: Data, flags: int = FULL) -> tuple[nuts.LogDensity, nuts.FastMove | None]:
    """The same density in C, and the sampler's move around it; (the numpy density, None) where there is no compiler."""
    lib = native.library()
    if lib is None:
        return (lambda q: log_density(q, data, flags)), None
    integer, real = np.dtype(np.int32), np.dtype(np.float64)
    held = {name: np.ascontiguousarray(values, dtype=kind) for name, values, kind in (
        ("prior", prior_vector(), real), ("sector_of", data.sector_of, integer), ("company", data.company, integer), ("year", data.year, integer),
        ("half", data.half, real), ("w", data.w, real), ("before", data.before, real), ("y", data.y, real),
        ("loose_company", data.loose_company, integer), ("loose_w", data.loose_w, real),
        ("work", np.empty(3 * len(data.companies) + len(data.years)), real))}
    model = Model(**{name: block.ctypes.data for name, block in held.items()}, flags=flags, companies=len(data.companies),
                  sectors=len(data.sectors), years=len(data.years), n=len(data.w), loose=len(data.loose_w))
    at = ctypes.byref(model)
    address = lambda block: ctypes.c_void_p(block.ctypes.data)                                      # noqa: E731
    finite = lambda value: value if math.isfinite(value) else -math.inf                             # noqa: E731

    def density(q: np.ndarray, _held: dict[str, np.ndarray] = held) -> tuple[float, np.ndarray]:    # `held` must outlive the pointers
        q = np.ascontiguousarray(q, dtype=real)
        g = np.empty(len(q))
        return finite(lib.hier_logp(address(q), address(g), at)), g

    def move(q: np.ndarray, grad: np.ndarray, lp: float, inverse: np.ndarray, step: float, deepest: int, normals: np.ndarray, coins: np.ndarray,
             _held: dict[str, np.ndarray] = held) -> tuple[np.ndarray, np.ndarray, float, float, int, bool]:
        q, grad, level, out = q.copy(), grad.copy(), ctypes.c_double(lp), np.empty(4)
        if lib.nuts_move(at, len(q), address(q), address(grad), ctypes.byref(level), address(inverse), ctypes.c_double(step), deepest,
                         address(normals), address(coins), address(out)):
            raise MemoryError("arena/hier.c: nuts_move")
        return q, grad, level.value, float(out[0]), int(out[1]), bool(out[2])

    return density, move


# ---------- the fit ----------

@dataclass(frozen=True)
class Fit:
    data: Data
    unit: float
    flags: int
    draws: np.ndarray                           # (draws of all chains, dimension)
    diagnostics: Mapping[str, float]
    _at: Mapping[str, slice] = field(repr=False, default_factory=dict)

    def of(self, name: str) -> np.ndarray:
        return self.draws[:, _G[name]] if name in _G else self.draws[:, self._at[name]]

    def summary(self) -> dict[str, list[float]]:
        """Posterior mean and central 80% range of the numbers a reader can hold on to."""
        made = {"rho": special.expit(self.of("logit_rho")), "c": self.of("c0"), "sd_between_sectors_of_c": np.exp(self.of("log_tau_c")),
                "typical_sd": self.unit * np.exp(self.of("lam")), "sd_of_company_levels": self.unit * np.exp(self.of("log_tau_a")),
                "sd_of_log_scale_between_companies": np.exp(self.of("log_tau_omega")),
                "scale_factor_half_year_report": np.exp(self.of("kappa")), "sd_of_year_shock": self.unit * np.exp(self.of("log_tau_u")),
                "sd_of_log_scale_between_years": np.exp(self.of("log_tau_h")), "degrees_of_freedom": 2 + np.exp(self.of("log_nu"))}
        off = {"scale_factor_half_year_report": "regime", "sd_of_year_shock": "year_level", "sd_of_log_scale_between_years": "year_scale",
               "degrees_of_freedom": "tails", "sd_of_log_scale_between_companies": "company_scale", "sd_between_sectors_of_c": "sectors",
               "sd_of_company_levels": "company_level"}
        return {name: [float(np.mean(v)), float(np.quantile(v, 0.1)), float(np.quantile(v, 0.9))] for name, v in made.items()
                if name not in off or self.flags >> PARTS.index(off[name]) & 1}

    def predictive(self, code: str, sector: str, year: int, half: bool, before: float, y: float, rng: np.random.Generator,
                   use: int = 400) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """w of a new company-year: one Student-t per posterior draw -> (centres, scales, degrees of freedom), in w's own unit.

        A company, sector or year the fit has not met is drawn from its population, once per posterior draw: its
        effect is unknown, and that is part of the range. The year being forecast is usually such a year.
        """
        rows = np.linspace(0, len(self.draws) - 1, min(use, len(self.draws))).astype(int)
        d, on = self.data, {part: bool(self.flags >> k & 1) for k, part in enumerate(PARTS)}
        fresh = rng.normal(size=(6, len(rows)))
        get = lambda name: self.draws[rows, _G[name]]                                               # noqa: E731
        effect = lambda name, k: self.draws[rows, self._at[name].start + k]                         # noqa: E731
        rho = special.expit(get("logit_rho"))
        c, level = get("c0"), get("m0")
        if on["sectors"]:
            known = sector in d.sectors
            s = d.sectors.index(sector) if known else -1
            c = c + np.exp(get("log_tau_c")) * (effect("z_c", s) if known else fresh[0])
            level = level + np.exp(get("log_tau_m")) * (effect("z_m", s) if known else fresh[1])
        met = code in d.companies
        i = d.companies.index(code) if met else -1
        if on["company_level"]:
            level = effect("a", i) if met else level + np.exp(get("log_tau_a")) * fresh[2]
        log_sd = get("lam")
        if on["company_scale"]:
            log_sd = log_sd + np.exp(get("log_tau_omega")) * (effect("z_omega", i) if met else fresh[3])
        mean = level + rho * (before / self.unit - level) - c * y / self.unit
        seen = year in d.years
        t = d.years.index(year) if seen else -1
        if on["year_level"]:
            mean = mean + np.exp(get("log_tau_u")) * (effect("z_u", t) if seen else fresh[4])
        if on["year_scale"]:
            log_sd = log_sd + np.exp(get("log_tau_h")) * (effect("z_h", t) if seen else fresh[5])
        if on["regime"] and half:
            log_sd = log_sd + get("kappa")
        nu = 2 + np.exp(get("log_nu")) if on["tails"] else np.full(len(rows), 1e6)
        return mean * self.unit, np.exp(log_sd) * self.unit, nu


def mixture_quantiles(centre: np.ndarray, scale: np.ndarray, nu: np.ndarray, levels: np.ndarray, knots: int = 160) -> np.ndarray:
    """Quantiles of an equal mixture of Student-t's: its distribution function on a grid, read backwards.

    A coarse grid finds roughly where each level lies; the function is then taken there and halfway between, and read again.
    """
    def height(x: np.ndarray) -> np.ndarray:
        return np.mean(special.stdtr(nu[:, None], (x[None, :] - centre[:, None]) / scale[:, None]), axis=0)

    middle = float(np.median(centre))
    reach = float(np.max(np.abs(centre - middle))) + 60 * float(np.max(scale))
    x = middle + reach * np.sinh(np.linspace(-9, 9, knots)) / math.sinh(9)
    around = np.unique(np.concatenate([[levels[0] / 2], levels, (levels[1:] + levels[:-1]) / 2, [(1 + levels[-1]) / 2]]))
    x = np.interp(around, height(x), x)
    return np.interp(levels, height(x), x)


def start_points(data: Data, chains: int, rng: np.random.Generator) -> list[np.ndarray]:
    """Dispersed starts: globals from the middle of their priors with noise, company levels at their own means."""
    at, p = data.slices(), config.PRIORS
    company, values = np.concatenate([data.company, data.loose_company]), np.concatenate([data.w, data.loose_w])
    count = np.bincount(company, minlength=len(data.companies))
    mean = np.bincount(company, weights=values, minlength=len(data.companies)) / np.maximum(count, 1)
    out = []
    for _ in range(chains):
        q = np.zeros(data.dimension)
        for name in ("log_tau_c", "log_tau_u", "log_tau_h", "log_tau_omega"):
            q[_G[name]] = math.log(0.2)
        q[_G["c0"]], q[_G["lam"]], q[_G["log_nu"]] = p["c_mean"], p["log_scale_mean"], p["log_nu_mean"]
        q[: len(GLOBALS)] += rng.normal(0, 0.5, len(GLOBALS))
        q[at["a"]] = mean + rng.normal(0, 0.3, len(mean))
        for name in ("z_c", "z_m", "z_u", "z_h", "z_omega"):
            q[at[name]] = rng.normal(0, 0.3, at[name].stop - at[name].start)
        out.append(q)
    return out


def fit(data: Data, unit: float, seed: Sequence[int], flags: int = FULL, chains: int = config.CHAINS, warmup: int = config.WARMUP,
        draws: int = config.DRAWS) -> Fit:
    density, move = compiled(data, flags)
    streams = np.random.SeedSequence(list(seed)).spawn(chains + 1)
    starts = start_points(data, chains, np.random.default_rng(streams[0]))
    made = [nuts.sample(density, q, warmup, draws, np.random.default_rng(stream), config.TARGET_ACCEPT, config.MAX_DEPTH, move)
            for q, stream in zip(starts, streams[1:])]
    cube = np.stack([chain.draws for chain in made])                        # chains x draws x dimension
    used = [k for k in range(data.dimension)]
    if chains > 1:
        rhats = np.array([nuts.rhat(cube[:, :, k]) for k in used])
        sizes = np.array([nuts.ess(cube[:, :, k]) for k in used])
    else:
        rhats, sizes = np.array([np.nan]), np.array([nuts.ess(cube[:, :, k]) for k in used])
    diagnostics = {"rhat_max": float(np.max(rhats)), "ess_min": float(np.min(sizes)), "ess_min_globals": float(np.min(sizes[: len(GLOBALS)])),
                   "divergences": float(sum(chain.divergences for chain in made)), "draws": float(chains * draws),
                   "mean_depth": float(np.mean([chain.depth.mean() for chain in made])),
                   "at_max_depth": float(sum(int(np.sum(chain.depth >= config.MAX_DEPTH)) for chain in made)),
                   "step": float(np.mean([chain.step for chain in made])), "accept": float(np.mean([chain.accept for chain in made]))}
    return Fit(data, unit, flags, cube.reshape(-1, data.dimension), diagnostics, data.slices())
