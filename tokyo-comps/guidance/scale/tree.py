"""`tree`: the locked model for a whole market, with a shock for every industry in every year.

For company i of industry s in fiscal year t, in the terms of arena/hier.py (w the rest of the year relative to the part reported, w' last year's, y the change so far):

    w = a[i] + rho (w' - a[i]) - c[s] y + v[s,t] + sd e,                       e ~ Student-t(nu)
    log sd = lam + omega[i] + h[t] + kappa [half-year report] + d ln((1 + |y|) / 2)

    a[i] ~ N(m[s], tau_a),   m[s] ~ N(m0, tau_m),   c[s] ~ N(c0, tau_c),   v[s,t] ~ N(u[t], tau_v),   u[t] ~ N(0, tau_u)

With tau_v = 0 and d = 0 it is arena/hier.py with the same priors. What is new is how it is sampled (tree.c): not by following a gradient, but by drawing all linear
effects at once in one pass up the tree and one down, and the spreads and rho with those effects integrated out.

A company may ride along without teaching: its own level and scale are learned from its own years, while the numbers that companies share never see it. That is
the newcomer of guidance/newcomer.py, asked in the same run.

Every draw holds all companies of a fiscal year with the same year and the same industry shocks, so sums over companies are draws of the sums.
"""
from __future__ import annotations

import ctypes
import hashlib
import math
import os
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Sequence

import numpy as np

from arena import config as arena_config, hier, native, nuts
from arena.cases import Case, Finished

HERE = Path(__file__).resolve().parent
SOURCES = (HERE / "tree.c", HERE.parents[1] / "arena" / "hier.c")
SHARED = ("logit_rho", "log_tau_a", "log_tau_m", "log_tau_c", "log_tau_v", "log_tau_u", "lam", "kappa", "d", "log_tau_omega", "log_tau_h", "log_nu", "m0", "c0")
_S = {name: k for k, name in enumerate(SHARED)}
PRIORS = {"industry_year": 0.5, "state_sd": 0.5}        # the two new parts: the size allowed to a year's shock, and guidance/next's prior of d
CHAINS, WARMUP, DRAWS, THIN = 2, 300, 500, 2


@dataclass(frozen=True)
class Parts:
    industry_year: bool = True
    state: bool = True


OLD = Parts(False, False)


@dataclass(frozen=True)
class Panel:
    """Company-years in units (arena.config.UNIT), sorted by company. year -1: known without the year before it. `ask` are the open years to forecast."""
    companies: tuple[str, ...]
    industries: tuple[str, ...]
    years: tuple[int, ...]
    industry_of: np.ndarray
    teaches: np.ndarray
    first: np.ndarray
    year: np.ndarray
    half: np.ndarray
    w: np.ndarray
    before: np.ndarray
    y: np.ndarray
    ask_company: np.ndarray
    ask_year: np.ndarray
    ask_half: np.ndarray
    ask_before: np.ndarray
    ask_y: np.ndarray


def state_of(y: np.ndarray) -> np.ndarray:
    return np.log((1 + np.abs(y)) / 2)


def panel(rows: Sequence[Finished], ask: Sequence[Case], unit: float, teachers: set[str] | None = None) -> Panel:
    """`teachers` None: every company with a finished year teaches."""
    industry = {**{c.code: c.sector for c in ask}, **{r.code: r.sector for r in rows}}
    companies = tuple(sorted(industry))
    industries, at = tuple(sorted(set(industry.values()))), {code: k for k, code in enumerate(companies)}
    years = tuple(sorted({r.cohort for r in rows if r.y is not None} | {c.cohort for c in ask}))
    order = sorted(rows, key=lambda r: (at[r.code], r.fy_end))
    number = lambda values: np.array(list(values), dtype=float)                                      # noqa: E731
    count = np.bincount([at[r.code] for r in order], minlength=len(companies)) if order else np.zeros(len(companies), dtype=int)
    return Panel(companies, industries, years, np.array([industries.index(industry[c]) for c in companies]),
                 np.array([teachers is None or c in teachers for c in companies]) & (count > 0), np.concatenate([[0], np.cumsum(count)]),
                 np.array([-1 if r.y is None else years.index(r.cohort) for r in order], dtype=int), number(r.half and r.y is not None for r in order),
                 number(r.w for r in order) / unit, number(r.before or 0.0 for r in order) / unit, number(r.y or 0.0 for r in order) / unit,
                 np.array([at[c.code] for c in ask], dtype=int), np.array([years.index(c.cohort) for c in ask], dtype=int),
                 number(c.half for c in ask), number(c.before for c in ask) / unit, number(c.y for c in ask) / unit)


class Problem(ctypes.Structure):
    """The struct of the same name in tree.c."""
    _fields_ = [(name, ctypes.c_void_p) for name in ("prior", "sector_of", "teaches", "first", "year", "half", "w", "before", "y", "state", "case_company",
                                                     "case_year", "case_half", "case_before", "case_y", "case_state", "shared", "effects", "centre", "scale", "levels")]
    _fields_ += [(name, ctypes.c_int32) for name in ("companies", "sectors", "years", "rows", "cases", "warmup", "draws", "thin", "with_state", "with_industry_year")]
    _fields_ += [("seed", ctypes.c_uint64)]


@lru_cache(maxsize=1)
def library() -> ctypes.CDLL:
    """tree.c, built like arena/hier.c and kept under the hash of its sources. There is no second version in Python: without a compiler there is no `tree`."""
    name = hashlib.sha256(b"".join(path.read_bytes() for path in SOURCES) + " ".join(native.FLAGS).encode()).hexdigest()[:20]
    target = native.cache_directory() / f"tree-{name}.so"
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
            built = Path(scratch) / "tree.so"
            subprocess.run(["gcc", *native.FLAGS, str(SOURCES[0]), "-o", str(built), "-lm"], check=True, capture_output=True, text=True)
            os.replace(built, target)
    loaded = ctypes.CDLL(str(target))
    loaded.tree_marginal.restype = ctypes.c_double
    return loaded


def prior_vector() -> np.ndarray:
    return np.concatenate([hier.prior_vector(), [PRIORS["industry_year"], PRIORS["state_sd"]]])


def _problem(data: Panel, parts: Parts, seed: int, warmup: int, draws: int, thin: int, levels: bool) -> tuple[Problem, dict[str, np.ndarray]]:
    integer, real = np.int32, np.float64
    width = 2 + len(data.years)
    held = {"prior": prior_vector(), "sector_of": data.industry_of.astype(integer), "teaches": data.teaches.astype(integer), "first": data.first.astype(integer),
            "year": data.year.astype(integer), "half": data.half, "w": data.w, "before": data.before, "y": data.y, "state": state_of(data.y),
            "case_company": data.ask_company.astype(integer), "case_year": data.ask_year.astype(integer), "case_half": data.ask_half,
            "case_before": data.ask_before, "case_y": data.ask_y, "case_state": state_of(data.ask_y),
            "shared": np.empty((draws, len(SHARED))), "effects": np.empty((draws, width + len(data.years) + len(data.industries) * width)),
            "centre": np.empty((draws, len(data.ask_y))), "scale": np.empty((draws, len(data.ask_y)))}
    if levels:
        held["levels"] = np.empty((draws, 2, len(data.companies)))
    held = {name: np.ascontiguousarray(block, dtype=integer if block.dtype == integer else real) for name, block in held.items()}
    return Problem(**{name: block.ctypes.data for name, block in held.items()}, companies=len(data.companies), sectors=len(data.industries), years=len(data.years),
                   rows=len(data.w), cases=len(data.ask_y), warmup=warmup, draws=draws, thin=thin, with_state=parts.state, with_industry_year=parts.industry_year,
                   seed=seed), held


@dataclass(frozen=True)
class Fit:
    data: Panel
    unit: float
    shared: np.ndarray                          # (draws, SHARED)
    years: np.ndarray                           # (draws, years): u
    year_scales: np.ndarray                     # (draws, years): h
    industries: np.ndarray                      # (draws, industries, 2 + years): m, c, v
    centre: np.ndarray                          # (draws, asked): the open years, in w's own unit
    scale: np.ndarray
    levels: np.ndarray | None                   # (draws, 2, companies): a and omega
    rhat: float
    ess: float

    def of(self, name: str) -> np.ndarray:
        return self.shared[:, _S[name]]

    @property
    def mixed(self) -> bool:
        return self.rhat <= 1.05 and self.ess >= 100

    @property
    def nu(self) -> np.ndarray:
        return 2 + np.exp(self.of("log_nu"))

    def quantiles(self, k: int, levels: np.ndarray) -> np.ndarray:
        """Of w of the k-th open year."""
        return hier.mixture_quantiles(self.centre[:, k], self.scale[:, k], self.nu, levels)

    def together(self, rng: np.random.Generator, each: int = 1) -> np.ndarray:
        """(draws * each, asked): w of all open years drawn together."""
        nu, centre, scale = (np.repeat(block, each, axis=0) for block in (self.nu, self.centre, self.scale))
        return centre + scale * rng.standard_t(nu[:, None], centre.shape)


def fit(data: Panel, unit: float, seed: Sequence[int], parts: Parts = Parts(), chains: int = CHAINS, warmup: int = WARMUP, draws: int = DRAWS, thin: int = THIN,
        levels: bool = False) -> Fit:
    if not all(np.isfinite(block).all() for block in (data.w, data.before, data.y, data.half, data.ask_before, data.ask_y, data.ask_half)):
        raise ValueError("a company-year holds a number that is not finite")
    ready = [_problem(data, parts, int(one), warmup, draws, thin, levels) for one in np.random.SeedSequence(list(seed)).generate_state(chains, np.uint64)]
    sample = library().tree_sample
    with ThreadPoolExecutor(min(chains, os.cpu_count() or 1)) as threads:                            # ctypes lets go of the interpreter: one core a chain
        codes = list(threads.map(lambda one: sample(ctypes.byref(one[0])), ready))
    if any(codes):
        raise RuntimeError(f"tree.c: {({1: 'no memory', 2: 'a matrix that is not positive', 3: 'too many years'})[max(codes)]}")
    made = [held for _, held in ready]
    get = lambda name: np.concatenate([held[name] for held in made])                                 # noqa: E731
    T, S = len(data.years), len(data.industries)
    effects, on = get("effects"), [k for k, name in enumerate(SHARED) if not (name == "log_tau_v" and not parts.industry_year or name == "d" and not parts.state)]
    cube = np.stack([np.concatenate([held["shared"][:, on], held["effects"][:, 2: 2 + 2 * T], held["centre"]], axis=1) for held in made])
    watched = range(cube.shape[2])
    rhat = max(nuts.rhat(cube[:, :, k]) for k in watched) if chains > 1 else math.nan
    return Fit(data, unit, get("shared"), effects[:, 2: 2 + T], effects[:, 2 + T: 2 + 2 * T], effects[:, 2 + 2 * T:].reshape(-1, S, 2 + T), get("centre") * unit,
               get("scale") * unit, get("levels") if levels else None, float(rhat), float(min(nuts.ess(cube[:, :, k]) for k in watched)))


def settled(data: Panel, unit: float, seed: Sequence[int], parts: Parts = Parts()) -> Fit:
    """A fit, made once more and twice as long where the first had not mixed (docs/SCALE.md, section 3). Looks at the sampler's own numbers only."""
    first = fit(data, unit, seed, parts)
    return first if first.mixed else fit(data, unit, [*seed, 1], parts, warmup=2 * WARMUP, draws=2 * DRAWS)


def marginal(data: Panel, shared: np.ndarray, precision: np.ndarray, parts: Parts = Parts()) -> float:
    """The log density tree.c works with, all linear effects integrated out, up to a constant that depends on the precisions alone."""
    problem, held = _problem(data, parts, 1, 0, 1, 1, False)
    q, prec = np.ascontiguousarray(shared, dtype=float), np.ascontiguousarray(precision, dtype=float)
    return float(library().tree_marginal(ctypes.byref(problem), ctypes.c_void_p(q.ctypes.data), ctypes.c_void_p(prec.ctypes.data)))


UNIT = arena_config.UNIT
