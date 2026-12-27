"""How well does the locked model forecast a company it never met? Tried on our own: a fifth of the companies is hidden from each fit.

For each fiscal year one fit is made on 20 October, before most March companies report, from what had been filed by then.
Every company is hidden once (five parts by a seeded shuffle of the codes). A hidden company is forecast twice: with its own
filed years (guidance/newcomer.py), once knowing which of our industries it is in and once only the exchange's, as it will be for a
company nobody has sorted; and from its industry alone.

What are more companies worth? The fits are repeated with fewer of them, twice with other companies, and once with the same
companies and another seed. The last says how much of a difference is the sampler's own noise. Every arm forecasts
the same hidden company-years, so arms are compared pair by pair; the interval treats the fiscal year as the unit.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
from scipy import stats

from arena import cases, config, entrants, hier, native
from arena.cases import Case, Known
from nowcast.panel import Panel

from . import newcomer

LEVELS = np.array(config.QUANTILES)
MONTH, DAY = 10, 20
WAYS = ("own", "exchange", "industry")


@dataclass(frozen=True)
class Plan:
    years: tuple[int, ...]
    parts: int                                  # how many of the five parts are hidden in turn
    arms: tuple["Arm", ...]
    settings: entrants.Settings


@dataclass(frozen=True)
class Arm:
    """One way to choose the companies of a fit."""
    name: str
    size: int | None = None                     # None: all that are not hidden
    draw: int = 0                               # which random choice of that many
    shift: int = 0                              # another seed for the sampler


ALL = Arm("four fifths")
REAL = Plan(config.WORKSHOP, 5, (ALL, Arm("four fifths, another seed", shift=1), Arm("55", 55), Arm("55", 55, 1), Arm("27", 27), Arm("27", 27, 1),
                                 Arm("14", 14), Arm("14", 14, 1)), entrants.Settings(chains=2, warmup=500, draws=500, use=300, cache=True))
SMOKE = Plan((2023, 2024), 1, (ALL, Arm("14", 14)), entrants.Settings(chains=2, warmup=150, draws=100, use=100, insist=False))


def crps(case: Case, parts: tuple[np.ndarray, np.ndarray, np.ndarray]) -> tuple[float, bool]:
    assert case.truth is not None
    q = case.year(hier.mixture_quantiles(*parts, LEVELS))
    q = np.maximum(q, np.log(case.ytd)) if case.target == "R" else q
    return _pinball(q, case.truth), bool(q[1] <= case.truth <= q[17])


def _pinball(q: np.ndarray, truth: float) -> float:
    gap = truth - q
    return float(2 * np.mean(np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap)))


def only(known: Known, codes: set[str]) -> Known:
    return Known(known.day, tuple(row for row in known.rows if row.code in codes))


def table(panel: Panel, own: Sequence[Case], target: str, plan: Plan, say: Callable[[str], None]) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    worst, exchange = 1.0, newcomer.exchange_of()
    for year in plan.years:
        day = dt.date(year, MONTH, DAY)
        path = _kept(target, year, plan) if plan.settings.cache else None
        if path is not None and path.exists():                              # a run that was stopped goes on where it was
            some, high = json.loads(path.read_text(encoding="utf-8"))
            rows, worst = rows + some, max(worst, high)
            continue
        before, high = len(rows), 1.0
        known = cases.known(panel.as_of(day), day, target)
        test = [c for c in own if c.cohort == year and c.scored and c.day > day]
        if len(known.linked()) < config.MIN_ROWS or not test:
            continue
        codes = sorted({c.code for c in test} | {row.code for row in known.rows})
        part = dict(zip(codes, np.random.default_rng([config.SEED, year]).permutation(len(codes)) % 5))
        fit = entrants.believed(known, target, hier.FULL, plan.settings)
        met = {c.code: crps(c, fit.predictive(c.code, c.sector, c.cohort, c.half, c.before, c.y, _rng(c, 0), plan.settings.use)) for c in test}
        for hidden in range(plan.parts):
            others = [code for code in codes if part[code] != hidden]
            for arm in plan.arms:
                order = np.random.default_rng([config.SEED, year, hidden, arm.draw]).permutation(len(others))
                chosen = others if arm.size is None else [others[k] for k in order[: arm.size]]
                fit = entrants.believed(only(known, set(chosen)), target, hier.FULL, replace(plan.settings, shift=arm.shift))
                high = max(high, fit.diagnostics["rhat_max"])
                general = newcomer.shared(fit, target, day, plan.settings.use)
                for case in test:
                    if part[case.code] != hidden:
                        continue
                    with_own = crps(case, newcomer.forecast(general, known.by_code().get(case.code, []), case, _rng(case, 1)))
                    without = crps(case, newcomer.forecast(general, [], case, _rng(case, 2)))
                    listed = newcomer.industries_of(*exchange.get(case.code, ("", None)))
                    unsorted = crps(case, newcomer.forecast(general, known.by_code().get(case.code, []), case, _rng(case, 3), listed))
                    rows.append({"year": year, "arm": arm.name, "met": met[case.code], "own": with_own, "exchange": unsorted, "industry": without,
                                 **{rule: _pinball(case.baselines[rule], case.truth or 0.0) for rule in ("rest", "share") if rule in case.baselines}})
        worst = max(worst, high)
        if path is not None:
            path.with_suffix(".part").write_text(json.dumps([rows[before:], high]), encoding="utf-8")
            path.with_suffix(".part").replace(path)
        say(f"{target} left out, fiscal {year}")
    names = list(dict.fromkeys(arm.name for arm in plan.arms))
    by_arm = {name: [r for r in rows if r["arm"] == name] for name in names}
    return {"rows": len(by_arm[ALL.name]), "worst_rhat": worst, "arms": {name: _summary(some) for name, some in by_arm.items()},
            "against_four_fifths": {name: {way: _against(by_arm[name], by_arm[ALL.name], way) for way in WAYS} for name in names if name != ALL.name}}


def _kept(target: str, year: int, plan: Plan) -> Path:
    """Where a finished year is kept in the private cache, named by everything it depends on: code, plan and the frozen panel."""
    key = hashlib.sha256(repr((target, year, plan)).encode())
    here = Path(__file__).resolve().parent
    for path in (here / "leftout.py", here / "newcomer.py", *(here.parent / "arena" / name for name in ("hier.py", "hier.c", "nuts.py", "config.py", "cases.py", "entrants.py")),
                 here.parent / "data" / "inyear" / "facts.csv", here.parent / "data" / "market" / "sectors.csv"):
        key.update(path.read_bytes())
    return native.cache_directory() / f"leftout-{key.hexdigest()[:24]}.json"


def _against(some: Sequence[dict[str, Any]], full: Sequence[dict[str, Any]], way: str) -> dict[str, Any]:
    """CRPS of an arm over that of the full arm: each fiscal year once, with a 95% t interval over years."""
    ratios = {}
    for year in sorted({r["year"] for r in full}):
        ratios[str(year)] = float(np.mean([r[way][0] for r in some if r["year"] == year]) / np.mean([r[way][0] for r in full if r["year"] == year]))
    values = np.array(list(ratios.values()))
    half = float(stats.t.ppf(0.975, len(values) - 1) * np.std(values, ddof=1) / np.sqrt(len(values))) if len(values) > 1 else None
    mean = float(np.mean(values))
    return {"ratio": mean, "interval": None if half is None else [mean - half, mean + half], "worse_years": int(np.sum(values > 1)), "by_year": ratios}


def _summary(rows: Sequence[dict[str, Any]]) -> dict[str, Any]:
    met = float(np.mean([r["met"][0] for r in rows]))
    out: dict[str, Any] = {"n": len(rows), "met": {"crps": met, "held80": float(np.mean([r["met"][1] for r in rows]))}}
    for way in WAYS:
        by_year = {str(year): float(np.mean([r[way][0] for r in rows if r["year"] == year]) / np.mean([r["met"][0] for r in rows if r["year"] == year]))
                   for year in sorted({r["year"] for r in rows})}
        out[way] = {"crps": float(np.mean([r[way][0] for r in rows])), "of_met": float(np.mean([r[way][0] for r in rows])) / met,
                    "held80": float(np.mean([r[way][1] for r in rows])), "of_met_by_year": by_year}
        for rule in ("rest", "share"):
            both = [r for r in rows if rule in r]
            out[way][f"of_{rule}"] = float(np.mean([r[way][0] for r in both]) / np.mean([r[rule] for r in both])) if both else None
    return out


def _rng(case: Case, stream: int) -> np.random.Generator:
    return np.random.default_rng(entrants.seed_of(config.SEED, "left out", stream, case.target, case.code, case.fy_end))
