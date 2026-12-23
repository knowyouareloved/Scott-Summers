"""From data/history.json to the four panels that are forecast.

    roe             profit / average owners' equity
    net_margin      profit / sales
    sales_growth    log(sales this year / sales last year)
    equity_growth   log(equity this year / equity last year)

A panel is a table with one row per company and one column per annual report,
the latest report in the last column. Columns are "years back", not calendar
years: most year ends are in March, but Fast Retailing's is in August, so the
year everybody shares is shared only roughly.

Only the unbroken run of comparable years that ends at the latest report is
used (see the breaks in pipeline/history.py).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from .model import Prior

# Chosen on 23 December 2026, before any five-year history had been downloaded.
# They only say which orders of magnitude are sensible; __main__ refits with
# the scales halved and doubled and reports what changes.
PRIORS = {
    "roe": Prior(centre=0.08, centre_sd=0.05, tau=0.05, omega=0.03, kappa=0.02, sigma=0.04),
    "net_margin": Prior(centre=0.06, centre_sd=0.04, tau=0.05, omega=0.04, kappa=0.01, sigma=0.02),
    "sales_growth": Prior(centre=0.04, centre_sd=0.05, tau=0.04, omega=0.03, kappa=0.05, sigma=0.08),
    "equity_growth": Prior(centre=0.05, centre_sd=0.04, tau=0.03, omega=0.02, kappa=0.03, sigma=0.05),
}
VARIABLES = list(PRIORS)
GROWTH = {"sales_growth": "sales", "equity_growth": "equity"}
BREAKS = {"roe": ("net_income", "equity"), "net_margin": ("net_income", "sales"),
          "sales_growth": ("sales",), "equity_growth": ("equity",)}


@dataclass
class Panel:
    variable: str
    codes: list[str]
    sector: np.ndarray        # (N,) index into sectors
    sectors: list[str]
    x: np.ndarray             # (N, T), NaN before a company's run starts
    year_ends: list[str]      # (N,) latest year end of each company


def run(series: dict[str, Any], variable: str) -> list[float]:
    """The comparable values of one company, oldest first, ending this year."""
    ends = series["year_ends"]
    broken = {y for b in BREAKS[variable] for y in series["breaks"].get(b, [])}
    if variable in GROWTH:
        level = series[GROWTH[variable]]
        values = [None] + [math.log(b / a) if a and b and a > 0 and b > 0 and y not in broken else None
                           for a, b, y in zip(level, level[1:], ends[1:])]
        broken = set()                      # a growth rate across a break is already gone
    else:
        values = series[variable]
    out: list[float] = []
    for value, year in zip(reversed(values), reversed(ends)):
        if value is None:
            break
        out.append(value)
        if year in broken:                  # this year is fine, the one before isn't comparable
            break
    return out[::-1]


def make_panel(history: dict[str, Any], sector_of: dict[str, str], variable: str, min_run: int = 2) -> Panel:
    runs = {c: run(v["series"], variable) for c, v in sorted(history["companies"].items()) if c in sector_of}
    runs = {c: r for c, r in runs.items() if len(r) >= min_run}
    codes = sorted(runs, key=lambda c: (sector_of[c], c))
    sectors = sorted({sector_of[c] for c in codes})
    width = max((len(r) for r in runs.values()), default=0)
    x = np.full((len(codes), width), np.nan)
    for i, c in enumerate(codes):
        x[i, width - len(runs[c]):] = runs[c]
    return Panel(variable, codes, np.array([sectors.index(sector_of[c]) for c in codes], dtype=int), sectors, x,
                 [history["companies"][c]["series"]["year_ends"][-1] for c in codes])


def changes(x: np.ndarray) -> np.ndarray:
    """Year-on-year differences, one column fewer; the last column stays last."""
    return np.diff(x, axis=-1)
