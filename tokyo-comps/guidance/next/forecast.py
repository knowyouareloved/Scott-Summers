"""The three candidates walk through the half-year reports in the order they were filed (docs/NEXT.md, section 4).

A forecast uses what `both.known` cuts from the panel at the day of the newest fit made on or before its own day, by the arena's calendar; `stack` also sees the
outcomes filed by the day of the forecast. The old forecasts come from the arena's published tables and are never made again here.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import numpy as np
import pandas as pd
from scipy import special

from arena import cases, combine
from arena.cases import QCOLS, Case
from arena.entrants import seed_of
from arena.trees import Season
from nowcast.panel import Panel

from . import both, config, forest, pair
from .both import Key

LEVELS = np.array(config.QUANTILES)
KNOTS = np.concatenate([[0.0], LEVELS, [1.0]])
Say = Callable[[str], None]


@dataclass(frozen=True)
class Settings:
    """How much computing a run may use; the smoke run differs from the real one here and nowhere else."""
    chains: int = config.CHAINS
    warmup: int = config.WARMUP
    draws: int = config.DRAWS
    use: int = config.USE
    refit_after: int = 10
    trees: int = config.TREES
    insist: bool = True
    shift: int = 0                              # another seed, for the comparison of two runs
    off: str = ""                               # a part of `pair` that is switched off, to explain the result; never a candidate


SMOKE = Settings(chains=2, warmup=150, draws=100, use=100, refit_after=60, trees=40, insist=False)


@dataclass
class Run:
    """Every forecast of the three candidates, by target and then by company-year; joint levels by company-year."""
    cases: dict[str, dict[Key, Case]]
    quantiles: dict[str, dict[str, dict[Key, np.ndarray]]]
    levels: dict[str, dict[Key, np.ndarray]] = field(default_factory=lambda: {"pair": {}, "forest": {}})
    fits: list[dict[str, Any]] = field(default_factory=list)
    weights: dict[str, dict[Key, np.ndarray]] = field(default_factory=lambda: {"R": {}, "O": {}})


def published(folds: Path, entries: Path) -> dict[str, dict[str, dict[Key, np.ndarray]]]:
    """target -> entrant -> company-year -> 19 quantiles: the arena's own forecasts, for finished and for open years."""
    out: dict[str, dict[str, dict[Key, np.ndarray]]] = {t: {} for t in config.TARGETS}
    for path in (folds, entries):
        table = pd.read_csv(path, dtype={"code": str}, keep_default_na=False, na_values=[""])
        for row in table.to_dict("records"):
            q = np.array([row[name] for name in QCOLS], dtype=float)
            if np.all(np.isfinite(q)):
                key = (str(row["code"]), dt.date.fromisoformat(str(row["fy_end"])))
                out[str(row["target"])].setdefault(str(row["entrant"]), {}).setdefault(key, q)
    return out


def ranks(values: np.ndarray) -> np.ndarray:
    """The level of each draw among the draws."""
    return (np.argsort(np.argsort(values, kind="stable"), kind="stable") + 0.5) / len(values)


def growth(sales: Case, w: np.ndarray) -> np.ndarray:
    """A drawn shape of the year -> growth of sales in the rest of it, less one."""
    return np.expm1(np.clip(w - sales.before + sales.y, *config.GROWTH))


def one_pair(fits: Mapping[str, pair.Fit], sales: Case | None, profit: Case | None, settings: Settings) -> tuple[dict[str, np.ndarray], np.ndarray | None]:
    """-> (target -> quantiles of the year, levels of sales and profit drawn together)."""
    some = sales or profit
    assert some is not None
    rng = np.random.default_rng(seed_of(config.SEED + settings.shift, "pair", some.code, some.fy_end))
    out: dict[str, np.ndarray] = {}
    made = {case.target: pair.predictive(fits[case.target], both.open_case(case, sales), rng, settings.use) for case in (sales, profit) if case is not None}
    if sales is not None:
        out["R"] = sales.year(made["R"].quantiles(LEVELS))
    if profit is None:
        return out, None
    if sales is None or made["O"].share is None:
        out["O"] = profit.year(made["O"].quantiles(LEVELS))
        if sales is None:
            return out, None
        drawn = [(made["R"].draw(rng), made["O"].draw(rng)) for _ in range(config.PER_DRAW)]
    else:
        out["O"] = profit.year(made["O"].given(growth(sales, made["R"].draw(rng))).quantiles(LEVELS))
        drawn = []
        for _ in range(config.PER_DRAW):
            w = made["R"].draw(rng)
            drawn.append((w, made["O"].given(growth(sales, w)).draw(rng)))
    return out, np.stack([ranks(np.concatenate(column)) for column in zip(*drawn)], axis=1)


def walk(panel: Panel, everything: Sequence[Case], old: Mapping[str, Mapping[str, Mapping[Key, np.ndarray]]], settings: Settings, say: Say,
         who: Sequence[str] = config.CANDIDATES, only_open_from: int | None = None,
         earlier: Mapping[str, Mapping[str, Mapping[Key, np.ndarray]]] | None = None) -> Run:
    """`only_open_from`: only the open years from this fiscal year on (the command for a lock); nothing before them is forecast again, and `earlier` holds
    what was said of them, for the weights of `stack`."""
    by = {t: {(c.code, c.fy_end): c for c in everything if c.target == t} for t in config.TARGETS}
    run = Run(by, {t: {name: {} for name in who} for t in config.TARGETS})
    seasons = {t: Season(everything, t) for t in config.TARGETS}
    calendar = {t: cases.refits(list(by[t].values()), panel, t, settings.refit_after) for t in config.TARGETS}
    use = {t: calendar[t][1] for t in config.TARGETS}
    wanted = [key for key in {**by["R"], **by["O"]} if key in use["R"] or key in use["O"]]
    if only_open_from is not None:
        wanted = [key for key in wanted if _still_open(by["R"].get(key) or by["O"][key], only_open_from)]
    needed = {t: sorted({use[t][key] for key in wanted if key in use[t]}) for t in config.TARGETS}
    fits: dict[tuple[str, int], pair.Fit] = {}
    forests: dict[tuple[str, int], forest.Forest] = {}
    for target in config.TARGETS:
        for slot in needed[target]:
            day = calendar[target][0][slot].day
            now = both.known(panel, day)
            rests = [own for key in wanted if use[target].get(key) == slot and (own := by[target].get(key)) is not None]
            if "pair" in who:
                flags = pair.SALES if target == "R" else pair.PROFIT
                rows, flags = both.rows(now, target), pair.without(flags, settings.off) if settings.off else flags
                seed = (config.SEED + settings.shift, config.TARGETS.index(target), day.toordinal())
                fit = pair.believed(rows, config.UNIT[target], seed, flags, settings.chains, settings.warmup, settings.draws, settings.insist)
                fits[(target, slot)] = fit
                run.fits.append({"target": target, "day": day.isoformat(), "rows": len(rows.base.w), "first_halves_with_a_loss": int(rows.loss.sum()),
                                 "forecasts": len(rests), "judged": sum(c.scored or (c.truth is None and c.cohort > max(config.WORKSHOP)) for c in rests),
                                 **fit.diagnostics, "summary": fit.summary()})
            if "forest" in who:
                forests[(target, slot)] = forest.fit(now, seasons, (target,), settings.trees)
            say(f"{target} {day}: {len(needed[target])} fits, slot {slot}")
    for key in wanted:
        case: dict[str, Case | None] = {t: by[t].get(key) if key in use[t] else None for t in config.TARGETS}
        some = case["R"] or case["O"]
        assert some is not None
        if "pair" in who:
            quantiles, levels = one_pair({t: fits[(t, use[t][key])] for t in config.TARGETS if case[t] is not None}, case["R"], case["O"], settings)
            for t, q in quantiles.items():
                run.quantiles[t]["pair"][key] = q
            if levels is not None:
                run.levels["pair"][key] = levels
        if "forest" in who:
            for t, own in case.items():
                if own is not None:
                    grown = forests[(t, use[t][key])]
                    x = grown.features(own, case["R"], case["O"])
                    run.quantiles[t]["forest"][key] = own.year(grown.quantiles(own, x))
                    if t == "O" and case["R"] is not None:
                        rng = np.random.default_rng(seed_of(config.SEED + settings.shift, "forest", some.code, some.fy_end))
                        run.levels["forest"][key] = grown.levels(x, config.PER_DRAW * settings.use, rng)
    for name in run.quantiles["R"]:             # a year's sales are not below what has been reported
        for key, q in run.quantiles["R"][name].items():
            run.quantiles["R"][name][key] = np.maximum(q, np.log(by["R"][key].ytd))
    for t in config.TARGETS if "stack" in who else ():
        for name, said in (earlier[t].items() if earlier else ()):
            for key, q in said.items():
                run.quantiles[t][name].setdefault(key, q)
        _stack(run, t, old[t])
    return run


def _still_open(case: Case, first: int) -> bool:
    return case.cohort >= first and case.truth is None


def _known_by(case: Case, day: dt.date) -> bool:
    return case.truth is not None and case.truth_filed_on is not None and case.truth_filed_on <= day


def _stack(run: Run, target: str, old: Mapping[str, Mapping[Key, np.ndarray]]) -> None:
    """arena.entrants' pool, word for word, over eight forecasts instead of six."""
    columns = {**old, **run.quantiles[target]}
    usable = [(key, case) for key, case in run.cases[target].items() if all(key in columns[name] for name in config.EXPERTS)]
    cube = np.array([[columns[name][key] for name in config.EXPERTS] for key, _ in usable])
    truth = np.array([np.nan if case.truth is None else case.truth for _, case in usable])
    seen: dict[int, np.ndarray] = {}
    for slot, (key, case) in enumerate(usable):
        past = [k for k in range(slot) if _known_by(usable[k][1], case.day)]
        if len(past) not in seen:
            seen[len(past)] = combine.pool_weights(cube[past], truth[past], len({usable[k][1].cohort for k in past}))
        run.weights[target][key] = seen[len(past)]
        run.quantiles[target]["stack"][key] = combine.mix(cube[slot], seen[len(past)])


# ---------- sales and profit of one company-year together ----------

def ends(quantiles: np.ndarray) -> np.ndarray:
    """19 quantiles with an end one last step beyond the outer ones, as arena.combine.mix reads them: the same tail for every method."""
    return np.concatenate([[2 * quantiles[0] - quantiles[1]], quantiles, [2 * quantiles[-1] - quantiles[-2]]])


def through(quantiles: Mapping[str, np.ndarray], levels: np.ndarray) -> np.ndarray:
    """Levels drawn together -> (draws, 2) of sales and profit, through each figure's own quantiles."""
    return np.stack([np.interp(levels[:, k], KNOTS, ends(quantiles[t])) for k, t in enumerate(config.TARGETS)], axis=1)


def level_of(quantiles: np.ndarray, value: float) -> float:
    return float(np.clip(np.interp(value, ends(quantiles) + 1e-12 * np.arange(len(KNOTS)), KNOTS), 0.01, 0.99))


class Correlation:
    """`hier` with the dependence its own finished forecasts showed: one correlation of the normal scores, from outcomes filed by the day."""

    def __init__(self, run: Run, hier: Mapping[str, Mapping[Key, np.ndarray]]) -> None:
        found = []
        for key, case in run.cases["O"].items():
            sales = run.cases["R"].get(key)
            if sales is None or case.truth is None or sales.truth is None or not all(key in hier[t] for t in config.TARGETS):
                continue
            assert case.truth_filed_on is not None
            found.append((case.truth_filed_on, special.ndtri(level_of(hier["R"][key], sales.truth)), special.ndtri(level_of(hier["O"][key], case.truth))))
        self.found = found

    def at(self, day: dt.date) -> float:
        z = np.array([[a, b] for filed, a, b in self.found if filed <= day]).reshape(-1, 2)
        return float(np.sum(z[:, 0] * z[:, 1]) / (np.sqrt(np.sum(z[:, 0] ** 2) * np.sum(z[:, 1] ** 2)) + config.CORRELATION_PRIOR))

    @staticmethod
    def levels(rho: float, count: int, rng: np.random.Generator) -> np.ndarray:
        z = rng.normal(size=(count, 2))
        return special.ndtr(np.stack([z[:, 0], rho * z[:, 0] + np.sqrt(1 - rho * rho) * z[:, 1]], axis=1))
