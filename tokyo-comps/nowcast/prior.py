"""Round 1's start-of-year forecasts, as the nowcast uses them: read from round 1's own fold table.

Two uses (docs/NOWCAST.md): the baseline `start` ("the start-of-year forecast, held": the point of
round 1's shipped rule, the nested choice among its simple rules), and the prior of the
exploratory `bayes` entry (round 1's `pool` with its own Student-t range).

Nothing is recomputed for a registered run: `lab/out/real/folds.csv.gz` is round 1's frozen
output and is read as it is. Every row there was made on the day its company filed, from that
day's panel (round 1's leak tests), so a forecast for year T taken from the row whose origin is
the filing of the report for T - 1 is known on that day. Only forecast columns are read here;
the table's truth columns are never touched.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from typing import Mapping

import numpy as np
import pandas as pd

from lab import backtest as round1_backtest
from lab import facts as annual_facts
from lab import methods as round1_methods

_IQR = 1.3489795                # a normal's interquartile range in units of its sd


@dataclass(frozen=True)
class Prior:
    """What round 1 said on the day the report for the year before was filed (one year ahead)."""
    made: dt.date
    growth: float | None = None             # round 1's shipped rule: log growth of revenue
    growth_rule: str = ""
    growth_pool: float | None = None        # `pool`, and the sd its own range implies
    growth_sd: float | None = None
    profit: float | None = None             # shipped rule: operating profit / the revenue just reported
    profit_rule: str = ""
    profit_pool: float | None = None
    margin_sd: float | None = None          # sd of `pool`'s own range for next year's operating margin


def from_table(table: pd.DataFrame) -> dict[tuple[str, dt.date], Prior]:
    """(company, fiscal year end of the report just filed) -> round 1's forecasts for the year after."""
    rows = table[(table["h"] == 1) & (table["status"] == "ok")]
    found: dict[tuple[str, dt.date], dict[str, object]] = {}
    for row in rows.itertuples(index=False):
        key = (str(row.code), dt.date.fromisoformat(str(row.base_year_end)))
        slot = found.setdefault(key, {"made": dt.date.fromisoformat(str(row.origin))})
        target, method = row.target, row.method
        if method == "simple" and target in ("G", "P"):
            name = "growth" if target == "G" else "profit"
            slot[name], slot[name + "_rule"] = float(row.point), str(row.chosen)
        elif method == "pool" and target in ("G", "P"):
            slot["growth_pool" if target == "G" else "profit_pool"] = float(row.point)
        elif method == "pool+native" and target in ("G", "M"):
            spread = (float(row.q75) - float(row.q25)) / _IQR
            if np.isfinite(spread) and spread > 0:
                slot["growth_sd" if target == "G" else "margin_sd"] = spread
    return {key: Prior(**slot) for key, slot in found.items()}          # type: ignore[arg-type]


def compute(facts: annual_facts.Facts, with_pool: bool = True) -> pd.DataFrame:
    """Round 1's backtest on an annual panel held in memory (the package's own tests; a registered run reads the file).
    Without `pool` only the simple rules are replayed: `start` exists, the exploratory `bayes` does not."""
    if not with_pool:
        return round1_backtest.run(facts, round1_methods.BASELINES)
    points: Mapping[str, round1_methods.Method] = {**round1_methods.BASELINES, "pool": round1_methods.pool}
    return round1_backtest.run(facts, points, {"pool": round1_methods.pool_native})
