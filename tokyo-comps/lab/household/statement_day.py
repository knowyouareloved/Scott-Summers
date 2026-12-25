"""What telling the forecast the day of the statement changes. ALL OF IT IS SIMULATION, and none of it is a new test.

    node lab/household/export.mjs ../spendscape 11 1800 dev.jsonl --households=1
    python -m lab.household.statement_day dev.jsonl

Study 2 (docs/NOWCAST.md, Part H and section 7a) found that Spendscape counted a month in progress from the last row of
the file, lost to plain addition late in the month because of it, and that telling it the day removed the loss. The owner
then approved the change. This script measures the method AS IT NOW SHIPS (`through`), which differs from study 2's nominee
in one way: the earlier months of the replay stand on the same calendar day too, not on their last row by then. The two
seeds were both looked at in study 2, so this is a description of a decision already taken, not evidence for it.

Printed per day of the month and group of households: the mean absolute miss of the month's total as a share of a typical
month (last row; told the day; spent so far plus the usual rest), and how often the 80% range held for the first two.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np

from lab.spendscape_ref import forecast as fc

from .study import households, month_of, monthly

DAYS = (5, 10, 15, 20, 25)
HARD = ("big shift", "strong trend", "strong season")
WINDOW = 6


def _current(result: dict[str, Any], key: str) -> tuple[float, float, float] | None:
    now = result["currentMonth"] if result["status"] == "ok" else None
    return (now["point"], now["lo"], now["hi"]) if now and now["month"] == key else None


def one_household(h: dict[str, Any]) -> list[dict[str, Any]]:
    year, month, _ = fc.civil_from_day(h["cut"])
    ordinal, key, zero = year * 12 + month - 1, f"{year:04d}-{month:02d}", fc.days_from_civil(year, month, 1) - 1
    totals = monthly(h)
    typical = float(np.median([totals.get(m, 0.0) for m in range(ordinal - WINDOW, ordinal)]))
    if not typical > 0:
        return []
    spent = [(day, -cents / 100) for day, cents in zip(h["day"], h["cents"]) if cents < 0]

    def so_far(m: int, d: int) -> float:
        start = fc.days_from_civil(m // 12, m % 12 + 1, 1) - 1
        return sum(amount for day, amount in spent if start < day <= start + d and month_of(day) == m)

    out = []
    for d in DAYS:
        rows = sum(1 for day in h["day"] if day <= zero + d)
        ledger = fc.Ledger(h["day"][:rows], h["cents"][:rows], h["merchant"][:rows], h["merchants"])
        plain, told = _current(fc.forecast_spend(ledger), key), _current(fc.forecast_spend(ledger, through=zero + d), key)
        rest = float(np.median([totals.get(m, 0.0) - so_far(m, d) for m in range(ordinal - WINDOW, ordinal)]))
        if plain is None or told is None:
            continue
        out.append({"d": d, "hard": h["shape"] in HARD, "typical": typical, "truth": totals.get(ordinal, 0.0), "row": plain, "told": told,
                    "sum": so_far(ordinal, d) + rest, "quiet": h["day"][rows - 1] < zero + d})
    return out


def table(rows: list[dict[str, Any]]) -> str:
    lines = ["| households | day | n | last row before the day | miss: last row | miss: told the day | miss: plain sum | held: last row | held: told |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for hard in (False, True):
        for d in DAYS:
            at = [r for r in rows if r["d"] == d and r["hard"] == hard]
            miss = {name: np.mean([abs((r[name] if name == "sum" else r[name][0]) - r["truth"]) / r["typical"] for r in at]) for name in ("row", "told", "sum")}
            held = {name: np.mean([r[name][1] <= r["truth"] <= r[name][2] for r in at]) for name in ("row", "told")}
            lines.append(f"| {'hard' if hard else 'everyday'} | {d} | {len(at)} | {100 * np.mean([r['quiet'] for r in at]):.0f}% | {miss['row']:.4f} | "
                         f"{miss['told']:.4f} | {miss['sum']:.4f} | {100 * held['row']:.1f}% | {100 * held['told']:.1f}% |")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("ledgers", type=Path)
    args = parser.parse_args(argv)
    print(table([row for h in households(args.ledgers) for row in one_household(h)]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
