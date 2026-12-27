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

import datetime as dt
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import numpy as np
from scipy import special

from arena import hier
from arena.cases import Case, Finished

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


def forecast(known: Shared, own: Sequence[Finished], case: Case, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """w of the open year -> (centres, scales, degrees of freedom), one Student-t per draw, as hier.Fit.predictive gives them.

    `own`: the company's finished years as known on the day (arena.cases.known). A year or an industry the fit has not met is
    drawn from its population, the same draw wherever it appears.
    """
    unit, n = known.unit, len(known.globals)
    met = known.sectors.index(case.sector) if case.sector in known.sectors else -1
    spread = {name: np.exp(known.of(f"log_tau_{name}")) for name in ("c", "m", "a", "omega", "u", "h")}
    new = {name: rng.normal(size=n) for name in ("c", "m")}
    rho, lam, kappa, nu = special.expit(known.of("logit_rho")), known.of("lam"), known.of("kappa"), 2 + np.exp(known.of("log_nu"))
    c = known.of("c0") + spread["c"] * (known.effects["z_c"][:, met] if met >= 0 else new["c"])
    middle = known.of("m0") + spread["m"] * (known.effects["z_m"][:, met] if met >= 0 else new["m"])
    fresh: dict[int, tuple[np.ndarray, np.ndarray]] = {}

    def of_year(cohort: int) -> tuple[np.ndarray, np.ndarray]:
        if cohort in known.years:
            k = known.years.index(cohort)
            return spread["u"] * known.effects["z_u"][:, k], spread["h"] * known.effects["z_h"][:, k]
        if cohort not in fresh:
            fresh[cohort] = spread["u"] * rng.normal(size=n), spread["h"] * rng.normal(size=n)
        return fresh[cohort]

    a = middle[:, None, None] + spread["a"][:, None, None] * LEVELS[None, :, None]
    omega = spread["omega"][:, None, None] * SCALES[None, None, :]
    log = np.broadcast_to(-0.5 * LEVELS[None, :, None] ** 2 - 0.5 * SCALES[None, None, :] ** 2, (n, len(LEVELS), len(SCALES))).copy()
    wide = lambda v: np.asarray(v)[:, None, None]                                                   # noqa: E731
    for row in own:
        if row.y is not None and row.before is not None:
            u, h = of_year(row.cohort)
            mean = a + wide(rho) * (row.before / unit - a) - wide(c * row.y / unit - u)
            log_sd = omega + wide(lam + h + kappa * row.half)
        else:
            mean, log_sd = a, omega + wide(lam - 0.5 * np.log1p(-rho ** 2))
        e = (row.w / unit - mean) * np.exp(-log_sd)
        log -= log_sd + 0.5 * (wide(nu) + 1) * np.log1p(e * e / wide(nu))
    weight = log.reshape(n, -1)
    weight = np.cumsum(np.exp(weight - np.max(weight, axis=1, keepdims=True)), axis=1)
    picked = np.sum(weight < (rng.random(n) * weight[:, -1])[:, None], axis=1)
    i, j = np.unravel_index(picked, (len(LEVELS), len(SCALES)))
    step = LEVELS[1] - LEVELS[0], SCALES[1] - SCALES[0]                         # anywhere in the cell, not on its middle
    level = middle + spread["a"] * (LEVELS[i] + step[0] * (rng.random(n) - 0.5))
    scale = lam + spread["omega"] * (SCALES[j] + step[1] * (rng.random(n) - 0.5))
    u, h = of_year(case.cohort)
    mean_new = level + rho * (case.before / unit - level) - c * case.y / unit + u
    return mean_new * unit, np.exp(scale + h + kappa * case.half) * unit, nu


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
