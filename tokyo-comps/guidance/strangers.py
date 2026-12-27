"""The locked models asked about a panel of companies they never met: the missing piece between market/panel.py and guidance/unseen.py.

    table(panel, exchange) -> one row per company-year, figure and entrant: 19 quantiles and the outcome, as docs/UNSEEN.md, section 3 scores them

For every half-year report, on the day it was filed and from what had been filed by then:

    hier          the newest frozen posterior made by that day (guidance/frozen), and the company's own finished years (newcomer.py)
    rest, share   study 2's rules and study 2's ranges: the errors these rules had made ON THE 136 with outcomes filed by that day, read from study 2's
                  frozen table. The strangers' own errors never enter: a range that learns from them would be a new model.

The points, the reasons for leaving a year out and the outcome are study 2's own functions (nowcast/backtest.py, engine.py). Nothing here opens
a sealed file; it is given a panel. Run on the 136 themselves it gives study 2's quantiles for rest and share, to the digits study 2 printed.
"""
from __future__ import annotations

import datetime as dt
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np
import pandas as pd

from arena import cases, config, hier
from arena.cases import QCOLS, Case
from arena.entrants import seed_of
from lab import ranges
from market.industries import FINANCE
from nowcast import backtest, engine
from nowcast.panel import Panel, cohort
from nowcast.study import read_folds

from . import newcomer

ROOT = Path(__file__).resolve().parents[1]
STUDY2 = ROOT / "nowcast" / "out" / "real" / "folds.csv.gz"
FROZEN = ROOT / "guidance" / "frozen"
RULES = ("rest", "share")
LEVELS = np.array(config.QUANTILES)
SEED = 20261227


@dataclass(frozen=True)
class Pool:
    """Errors of one rule on the 136, in the order in which their outcomes were filed."""
    filed: np.ndarray
    errors: np.ndarray

    def by(self, day: dt.date) -> np.ndarray:
        return np.sort(self.errors[: int(np.searchsorted(self.filed, np.datetime64(day), side="right"))])


@dataclass(frozen=True)
class Old:
    """Everything the locked models had learned from the 136."""
    posteriors: Mapping[str, Sequence[newcomer.Shared]]
    pools: Mapping[tuple[str, str], Pool]


def pools(folds: Path = STUDY2) -> dict[tuple[str, str], Pool]:
    table = read_folds(folds)
    table = table[(table.point == config.POINT) & (table.status == "ok") & table.truth.notna()]
    out = {}
    for target in config.TARGETS:
        for rule in RULES:
            own = table[(table.target == target) & (table.entry == rule)].sort_values(["truth_filed_on", "origin", "code", "fy_end"], kind="stable")
            out[(target, rule)] = Pool(own.truth_filed_on.to_numpy(dtype="datetime64[D]"), (own.truth - own.value).to_numpy(dtype=float))
    return out


def old() -> Old:
    return Old({target: newcomer.read(FROZEN / f"shared-{target}.npz") for target in config.TARGETS}, pools())


def case_of(task: engine.Task, target: str) -> Case | None:
    """The pair (last year's shape, change so far) of arena/hier.py for a year still open, as arena.cases.build makes it."""
    e = task.evidence
    assert e is not None and task.rev0 is not None and task.scale is not None
    ytd_prev = e.fy_prev - e.rest_prev
    if target == "R":
        before, y, ytd, margin, scale = float(np.log(e.rest_prev / ytd_prev)), e.y, e.ytd, 0.0, task.rev0
    else:
        if e.op_ytd is None or e.op_ytd_prev is None or e.op_rest_prev is None or e.y_op is None:
            return None
        before, y = e.op_rest_prev / e.rest_prev - e.op_ytd_prev / ytd_prev, e.y_op
        ytd, margin, scale = e.op_ytd, e.op_ytd / ytd_prev, task.scale
    return Case(target, task.code, task.sector, task.fy_end, cohort(task.fy_end), task.day, e.kind == "half_year", before, y, ytd, e.rest_prev, margin, scale, e.doc_id)


def table(panel: Panel, exchange: Mapping[str, str], learned: Old | None = None, use: Mapping[str, Mapping[str | None, float]] | None = None,
          years: Sequence[int] = config.WORKSHOP, still_open: bool = False) -> tuple[pd.DataFrame, dict[str, int]]:
    """-> (rows, why company-years are missing). `exchange`: company -> the exchange's industry. `use`: company -> weights of our
    industries, where they are known better than by the exchange's. `still_open`: only the years without an annual report, with no outcome:
    what a lock of a year in progress puts on record (docs/UNSEEN.md, section 7)."""
    learned = learned or old()
    nothing = engine.Training([], [], [])
    rows: list[dict[str, Any]] = []
    why: Counter[str] = Counter()
    for document in panel.reports(config.POINT):
        day, code, fy_end = document.filed_on, document.code, document.fiscal_year_end
        if cohort(fy_end) not in years:
            continue
        if exchange.get(code) in FINANCE:
            why["finance"] += 1
            continue
        cut = panel.as_of(day)
        task, reason = backtest.task_of(panel, cut, day, code, fy_end, config.POINT, {})
        for target in config.TARGETS:
            cell = backtest.Cell(task, target)
            said = reason or engine.forecastable(task, target)
            case = None if said else case_of(task, target)
            general = newcomer.as_of(learned.posteriors[target], day)
            if said or case is None or general is None:
                why[f"{target}: {said or ('no_operating_income' if case is None else 'before_the_first_posterior')}"] += 1
                continue
            made = engine.forecast(task, target, nothing)
            backtest.truth_of(panel, cell)
            quantiles: dict[str, np.ndarray | None] = {}
            for rule in RULES:
                layered = ranges.from_errors(made[rule].point, learned.pools[(target, rule)].by(day))
                quantiles[rule] = None if layered is None else backtest.coherent(rule, layered, cell.floor)
            own = cases.known(_only(cut, code), day, target).by_code().get(code, [])
            among = use[code] if use is not None and code in use else newcomer.industries_of(exchange.get(code, ""))
            parts = newcomer.forecast(general, own, case, np.random.default_rng(seed_of(SEED, target, code, fy_end)), among)
            q = case.year(hier.mixture_quantiles(*parts, LEVELS))
            quantiles["hier"] = np.maximum(q, np.log(case.ytd)) if target == "R" else q
            missing = "no_range_yet" if any(q is None for q in quantiles.values()) else ""
            if not missing and still_open:
                missing = "" if cell.truth_status == "no_report" else "closed"
            elif not missing and cell.truth is None:
                missing = cell.truth_status
            if missing:
                why[f"{target}: {missing}"] += 1
                continue
            common = {"year": case.cohort, "code": code, "industry": exchange.get(code, ""), "target": target, "fy_end": fy_end.isoformat(), "day": day.isoformat(),
                      "last_sales": case.scale, "own_years": len(own), "first_half_loss": target == "O" and case.ytd < 0,
                      "industry_we_have": len(among) > 1 or None not in among, "truth": np.nan if cell.truth is None else cell.truth}
            rows += [{**common, "entrant": name, **dict(zip(QCOLS, map(float, values)))} for name, values in quantiles.items() if values is not None]
    return pd.DataFrame(rows), dict(sorted(why.items()))


def _only(cut: Panel, code: str) -> Panel:
    """The panel with one company in it: its own years are all that is asked for."""
    one = cut.as_of(dt.date.max)
    one._visible = {code: cut._visible.get(code, 0)}
    return one
