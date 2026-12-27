"""The locked model asked about a company it never met, without fitting anything again.

A posterior draw of arena/hier.py holds two kinds of numbers. The shared ones (rho, c, the industries, the years, the
spreads) say how companies behave. Two belong to one company only: its usual level a and its own scale omega. Given
the shared numbers, those two depend on nothing but the company's own filed years:

    p(a, omega | shared, own years)  ~  N(a | industry) N(omega | 0, tau) x product of the Student-t densities of its own years

which has two dimensions and is therefore summed on a grid, once per draw. Nothing shared moves, so the forecast of a
new company is the old model's forecast, to the grid's error (tests/test_guidance_newcomer.py). This is a cut: what
the new company's years might have said about the shared numbers is left unsaid on purpose.

`Shared` keeps only the shared numbers, thinned. It can be written to a file and named by a hash before anybody
has read a figure of an unseen company.
"""
from __future__ import annotations

import csv
import datetime as dt
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Sequence

import numpy as np
from scipy import special

from arena import hier
from arena.cases import Case, Finished
from market import industries

EFFECTS = ("z_c", "z_m", "z_u", "z_h")
LEVELS = np.linspace(-4.5, 4.5, 73)             # the grid, in standard deviations of the population
SCALES = np.linspace(-4.0, 4.0, 33)


@dataclass(frozen=True)
class Shared:
    """What a fit says about companies in general: `use` draws, evenly taken."""
    target: str
    day: dt.date                                # nothing filed after this day is in it
    unit: float
    sectors: tuple[str, ...]
    years: tuple[int, ...]
    globals: np.ndarray                         # (draws, 12), in the order of hier.GLOBALS
    effects: dict[str, np.ndarray]              # name -> (draws, sectors or years)

    def of(self, name: str) -> np.ndarray:
        return self.globals[:, hier.GLOBALS.index(name)]


def shared(fit: hier.Fit, target: str, day: dt.date, use: int = 400) -> Shared:
    if fit.flags != hier.FULL:
        raise ValueError("only the full model was locked")
    rows = np.linspace(0, len(fit.draws) - 1, min(use, len(fit.draws))).astype(int)
    at = fit.data.slices()
    return Shared(target, day, fit.unit, fit.data.sectors, fit.data.years, fit.draws[rows, : len(hier.GLOBALS)],
                  {name: fit.draws[rows, at[name]] for name in EFFECTS})


def forecast(known: Shared, own: Sequence[Finished], case: Case, rng: np.random.Generator,
             among: Mapping[str | None, float] | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """w of the open year -> (centres, scales, degrees of freedom), one Student-t per draw, as hier.Fit.predictive gives them.

    `own`: the company's finished years as known on the day (arena.cases.known). A year the fit has not met is drawn from its
    population, the same draw wherever it appears. `among`: which of the fit's industries the company may belong to, with weights before
    its own years are read (None as a key: an industry of its own, drawn from the population). The company's own years then
    shift these weights. Left out: the case's own industry, or a new one where the fit has not met it.
    """
    unit, n = known.unit, len(known.globals)
    rho, lam, kappa, nu = special.expit(known.of("logit_rho")), known.of("lam"), known.of("kappa"), 2 + np.exp(known.of("log_nu"))
    spread = {name: np.exp(known.of(f"log_tau_{name}")) for name in ("c", "m", "a", "omega", "u", "h")}
    wide = lambda v: np.asarray(v)[:, None, None]                                                   # noqa: E731
    fresh: dict[int, tuple[np.ndarray, np.ndarray]] = {}

    def of_year(cohort: int) -> tuple[np.ndarray, np.ndarray]:
        if cohort in known.years:
            k = known.years.index(cohort)
            return spread["u"] * known.effects["z_u"][:, k], spread["h"] * known.effects["z_h"][:, k]
        if cohort not in fresh:
            fresh[cohort] = spread["u"] * rng.normal(size=n), spread["h"] * rng.normal(size=n)
        return fresh[cohort]

    wanted: dict[str | None, float] = {}                                    # industries the fit has not met are one: a new one
    for name, weight in (among or {case.sector: 1.0}).items():
        key = name if name in known.sectors else None
        wanted[key] = wanted.get(key, 0.0) + weight
    if not wanted or min(wanted.values()) <= 0:
        raise ValueError("industries need weights above zero")
    omega = wide(spread["omega"]) * SCALES[None, None, :]
    prior = -0.5 * LEVELS[None, :, None] ** 2 - 0.5 * SCALES[None, None, :] ** 2
    grids, middles, changes = [], [], []
    for name, weight in wanted.items():
        met = known.sectors.index(name) if name is not None else -1
        c = known.of("c0") + spread["c"] * (known.effects["z_c"][:, met] if met >= 0 else rng.normal(size=n))
        middle = known.of("m0") + spread["m"] * (known.effects["z_m"][:, met] if met >= 0 else rng.normal(size=n))
        a = wide(middle) + wide(spread["a"]) * LEVELS[None, :, None]
        log = np.broadcast_to(prior + np.log(weight), (n, len(LEVELS), len(SCALES))).copy()
        for row in own:
            if row.y is not None and row.before is not None:
                u, h = of_year(row.cohort)
                mean = a + wide(rho) * (row.before / unit - a) - wide(c * row.y / unit - u)
                log_sd = omega + wide(lam + h + kappa * row.half)
            else:
                mean, log_sd = a, omega + wide(lam - 0.5 * np.log1p(-rho ** 2))
            e = (row.w / unit - mean) * np.exp(-log_sd)
            log -= log_sd + 0.5 * (wide(nu) + 1) * np.log1p(e * e / wide(nu))
        grids.append(log)
        middles.append(middle)
        changes.append(c)
    mass = np.stack(grids, axis=1).reshape(n, -1)                           # industry x level x scale, side by side
    mass = np.cumsum(np.exp(mass - np.max(mass, axis=1, keepdims=True)), axis=1)
    picked = np.sum(mass < (rng.random(n) * mass[:, -1])[:, None], axis=1)
    which, i, j = np.unravel_index(picked, (len(grids), len(LEVELS), len(SCALES)))
    rows = np.arange(n)
    middle, c = np.stack(middles, axis=1)[rows, which], np.stack(changes, axis=1)[rows, which]
    step = LEVELS[1] - LEVELS[0], SCALES[1] - SCALES[0]                     # anywhere in the cell, not on its middle
    level = middle + spread["a"] * (LEVELS[i] + step[0] * (rng.random(n) - 0.5))
    scale = lam + spread["omega"] * (SCALES[j] + step[1] * (rng.random(n) - 0.5))
    u, h = of_year(case.cohort)
    mean_new = level + rho * (case.before / unit - level) - c * case.y / unit + u
    return mean_new * unit, np.exp(scale + h + kappa * case.half) * unit, nu


# ---------- the exchange's 33 industries and our 17 ----------

NEW_INDUSTRY = 5.0                              # weight of "none of ours", in companies: a choice, not tuned on anything


def exchange_of(ours: Path = industries.OURS) -> dict[str, tuple[str, str]]:
    """The 136: securities code -> (the exchange's industry, ours)."""
    listed = industries.read()
    with open(ours, encoding="utf-8", newline="") as handle:
        return {row["code"]: (listed[row["edinet_code"]]["industry"], row["sector"]) for row in csv.DictReader(handle)}


def industries_of(exchange: str, without: str | None = None) -> dict[str | None, float]:
    """What the exchange's industry says about ours: a weight for each known company of it, where it stands with us (data/market/sectors.csv), and
    `NEW_INDUSTRY` for none of ours. `without`: one company fewer in this industry of ours, for a company that must not speak for itself."""
    out: dict[str | None, float] = {None: NEW_INDUSTRY}
    with open(industries.INTO / "sectors.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            count = int(row["ours"]) - (row["sector"] == without)
            if row["industry"] == exchange and row["sector"] and count > 0:
                out[row["sector"]] = float(count)
    return out


# ---------- on file ----------

KEPT = 300                                      # draws of each posterior that are kept


def write(path: Path, held: Sequence[Shared]) -> None:
    """All days of one target in one file; the same content gives the same bytes."""
    blocks: dict[str, np.ndarray] = {"target": np.array(held[0].target), "unit": np.array(held[0].unit), "days": np.array([one.day.isoformat() for one in held])}
    for k, one in enumerate(held):
        blocks |= {f"{k}/sectors": np.array(one.sectors), f"{k}/years": np.array(one.years, dtype=np.int32), f"{k}/globals": one.globals.astype(np.float32)}
        blocks |= {f"{k}/{name}": values.astype(np.float32) for name, values in one.effects.items()}
    np.savez_compressed(path, **blocks)                                                             # type: ignore[arg-type]


def read(path: Path) -> list[Shared]:
    with np.load(path) as file:
        return [Shared(str(file["target"]), dt.date.fromisoformat(str(day)), float(file["unit"]), tuple(map(str, file[f"{k}/sectors"])),
                       tuple(map(int, file[f"{k}/years"])), file[f"{k}/globals"].astype(float), {name: file[f"{k}/{name}"].astype(float) for name in EFFECTS})
                for k, day in enumerate(file["days"])]


def as_of(held: Sequence[Shared], day: dt.date) -> Shared | None:
    """The newest posterior made on or before the day; None before the first."""
    made = [one for one in held if one.day <= day]
    return max(made, key=lambda one: one.day) if made else None
