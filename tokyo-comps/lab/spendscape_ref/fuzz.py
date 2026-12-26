"""Random ledgers for a differential test of the two forecast implementations.

    python -m lab.spendscape_ref.fuzz --seed 1 --count 300 --write /tmp/fuzz.json
    node lab/spendscape_ref/replay.mjs /path/to/spendscape /tmp/fuzz.json

The oracle's cases are chosen; these are not. Each ledger is a handful of merchants with a
random rhythm (monthly, every other month, quarterly, half-yearly, yearly, or none), prices
that hold, drift or jump, skipped and doubled charges, refunds, zero amounts, months without
rows, a random last day, and for half of them the day the statement was made. The file has the oracle's format, so the same replay reads it.
"""
from __future__ import annotations

import argparse
import random
from typing import Any

from .forecast import Ledger, days_from_civil, days_in_month, forecast_spend
from .oracle import FORMAT, dumps


def random_ledger(seed: int) -> tuple[Ledger, dict[str, Any]]:
    rand = random.Random(seed).random
    pick = lambda items: items[int(rand() * len(items))]  # noqa: E731
    months = 1 + int(rand() ** 1.5 * 90)
    start = 2015 * 12 + int(rand() * 60)
    rows: list[tuple[int, int, int]] = []
    names = [f"M{k}" for k in range(2 + int(rand() * 14))]
    plans = []
    for code in range(len(names)):
        plans.append({
            "code": code, "period": pick([0, 0, 1, 1, 1, 2, 3, 3, 6, 12, 12]), "phase": int(rand() * 12),
            "day": 1 + int(rand() * 31), "wobble": pick([0, 0, 1, 3, 6]),
            "amount": round(10 ** (1 + rand() * 3)), "jitter": pick([0, 0, 0.05, 0.2, 0.5]),
            "skip": pick([0, 0, 0.05, 0.2]), "double": pick([0, 0, 0.05]), "jump_at": int(rand() * months * 2),
            "jump": pick([1.05, 1.2, 1.3, 2.0, 0.5]), "from": int(rand() * months * pick([0, 0, 0.7])),
            "to": months if rand() < 0.7 else int(rand() * months), "per_day": pick([0.02, 0.1, 0.4]),
        })
    hole_chance = pick([0, 0, 0.03, 0.15])
    for k in range(months):
        if rand() < hole_chance:
            continue
        ordinal = start + k
        year, month = ordinal // 12, ordinal % 12 + 1
        length = days_in_month(year, month)
        first = days_from_civil(year, month, 1)
        if rand() < 0.8:
            rows.append((first + min(length, 25) - 1, 250000, 0))
        for plan in plans:
            if not plan["from"] <= k < plan["to"]:
                continue
            price = plan["amount"] * (plan["jump"] if k >= plan["jump_at"] else 1)
            if plan["period"]:
                if (k + plan["phase"]) % plan["period"] or rand() < plan["skip"]:
                    continue
                for _ in range(2 if rand() < plan["double"] else 1):
                    day = min(length, max(1, plan["day"] + int((rand() * 2 - 1) * plan["wobble"])))
                    cents = round(price * (1 + (rand() * 2 - 1) * plan["jitter"]) * 100)
                    if rand() < 0.01:
                        cents = pick([0, -cents])
                    rows.append((first + day - 1, -cents, plan["code"]))
            else:
                for day in range(1, length + 1):
                    if rand() < plan["per_day"]:
                        rows.append((first + day - 1, -round(price * rand() * 10), plan["code"]))
    rows.sort()
    if rows and rand() < 0.8:
        last = rows[-1][0] - int(rand() * 40)
        rows = [row for row in rows if row[0] <= last]
    ledger = Ledger([row[0] for row in rows], [row[1] for row in rows], [row[2] for row in rows], names)
    opts: dict[str, Any] = {}
    if rand() < 0.5:
        opts["horizon"] = 1 + int(rand() * 24)
    if rand() < 0.5:
        opts["level"] = pick([0.5, 0.8, 0.9, 0.95, 0.99])
    if rows and rand() < 0.5:
        opts["through"] = rows[-1][0] + int(rand() ** 3 * 45)
    return ledger, opts


def build(seed: int, count: int) -> dict[str, Any]:
    ledgers, cases = {}, []
    for k in range(count):
        ledger, opts = random_ledger(seed * 1_000_003 + k)
        key = f"fuzz{seed}-{k}"
        ledgers[key] = {"merchants": list(ledger.merchants), "day": list(ledger.day), "cents": list(ledger.cents),
                        "merchant": list(ledger.merchant)}
        cases.append({"name": key, "why": "random", "ledger": key, "upTo": None, "drop": [],
                      "calls": [{"opts": opts, "expected": forecast_spend(ledger, **opts)}]})
    return {"format": FORMAT, "generator": "tokyo-comps lab/spendscape_ref/fuzz.py", "ledgers": ledgers, "cases": cases}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--count", type=int, default=200)
    parser.add_argument("--write", metavar="PATH", required=True)
    args = parser.parse_args(argv)
    oracle = build(args.seed, args.count)
    with open(args.write, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(dumps(oracle))
    kinds: dict[str, int] = {}
    for case in oracle["cases"]:
        status = case["calls"][0]["expected"]["status"]
        kinds[status] = kinds.get(status, 0) + 1
    print(f"{args.count} ledgers written to {args.write}: {kinds}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
