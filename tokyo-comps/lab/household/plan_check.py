"""Counts the study of Spendscape's "Plan ahead" again, from its row files. ALL OF IT IS SIMULATION.

    python -m lab.household.plan_check lab/out/household/plan/<seed>-rows.jsonl.gz [...] [--json]

The study (spendscape/bench/plan-study.mjs) cuts made-up households, plans, scores and applies the bar written down in
spendscape/docs/PLAN-AHEAD.md. This program shares no code with it: it reads one line per household and horizon and works
out every share and every verdict of the bar from that document's words, in another language. It does not
check the simulators or the planner, only the counting.
"""
from __future__ import annotations

import argparse
import gzip
import json
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable, Iterable

LEADS = (0, 1, 3, 6, 11)
EVERYDAY = ("steady", "trend", "seasonal", "shift", "lumpy", "mixed")
HARD = ("big shift", "strong trend", "strong season")
Row = dict[str, Any]


def read(path: Path) -> list[Row]:
    opener: Callable[..., Any] = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as handle:
        return [json.loads(line) for line in handle]


def share(flags: Iterable[bool]) -> float:
    counted = list(flags)
    return sum(counted) / len(counted) if counted else float("nan")


def held(row: Row) -> bool:
    return bool(row["lo"] <= row["truth"] <= row["hi"])


def miss(rows: list[Row], point: Callable[[Row], float]) -> float:
    return sum(abs(point(r) - r["truth"]) / r["typical"] for r in rows) / len(rows)


def interval_score(rows: list[Row], low: Callable[[Row], float], high: Callable[[Row], float]) -> float:
    """Gneiting and Raftery's score of an 80% range: its width, and ten times what the truth lies outside it."""
    total = 0.0
    for r in rows:
        lo, hi, truth = low(r), high(r), r["truth"]
        outside = lo - truth if truth < lo else truth - hi if truth > hi else 0.0
        total += (hi - lo + 10 * outside) / r["typical"] / max(1.0, r["months"])
    return total / len(rows)


def fifths(rows: list[Row]) -> list[tuple[int, float, float]]:
    """(cases, mean chance stated, share that happened) for chances under 20%, 20 to 40%, and so on."""
    parts: dict[int, list[Row]] = defaultdict(list)
    for r in rows:
        parts[min(4, int(r["chance"] * 5 + 1e-12))].append(r)
    return [(len(p), sum(r["chance"] for r in p) / len(p), share(r["truth"] <= r["asked"] for r in p)) for _, p in sorted(parts.items())]


def verdicts(rows: list[Row]) -> dict[int, dict[str, Any]]:
    out = {}
    for lead in LEADS:
        at = [r for r in rows if r["lead"] == lead]
        everyday = [r for r in at if r["kind"] in EVERYDAY]
        hard = [r for r in at if r["kind"] in HARD and r["group"] != "unseen"]
        second = [r for r in at if r["sim"] == "second" and r["group"] == "second"]
        before = [r for r in at if r["group"] == "broken before"]
        after = [r for r in at if r["group"] in ("broken after", "unseen")]
        pools = {"everyday": share(map(held, everyday)), "hard": share(map(held, hard)), "second": share(map(held, second))}
        kinds = {kind: share(held(r) for r in everyday + hard if r["kind"] == kind) for kind in EVERYDAY + HARD}
        parts = {} if lead else {f"{a} to {b}": share(held(r) for r in everyday if a <= r["day"] <= b) for a, b in ((1, 10), (11, 20), (21, 31))}
        chance = fifths(everyday)
        apart = sum(n * abs(happened - stated) for n, stated, happened in chance) / len(everyday)
        ours = miss(everyday, lambda r: r["mid"]), interval_score(everyday, lambda r: r["lo"], lambda r: r["hi"])
        theirs = [(miss(everyday, lambda r: r[name][1]), interval_score(everyday, lambda r: r[name][0], lambda r: r[name][2])) for name in ("shipped", "plain")]
        bills = [r["bill"] for r in everyday + hard + second if r["bill"]]
        bill = share(b["lo"] - 0.005 <= b["truth"] <= b["hi"] + 0.005 for b in bills)
        bar = {
            "a": all(0.75 <= p <= 0.90 for p in pools.values()) and all(k >= 0.65 for k in kinds.values()) and all(p >= 0.70 for p in parts.values()),
            "b": apart <= 0.05 and all(n < 100 or abs(happened - stated) <= 0.08 for n, stated, happened in chance),
            "c": ours[0] <= 1.02 * min(t[0] for t in theirs),
            "d": ours[1] <= min(t[1] for t in theirs),
            "e": share(map(held, before)) >= 0.65,
            "f": bill >= 0.75,
        }
        out[lead] = {"n": {"everyday": len(everyday), "hard": len(hard), "second": len(second)}, "held": pools, "kinds": kinds, "parts": parts, "chances_apart": apart,
                     "miss": [ours[0], *(t[0] for t in theirs)], "score": [ours[1], *(t[1] for t in theirs)], "after_a_break": share(map(held, before)),
                     "nobody_could_know": {"n": len(after), "held": share(map(held, after))}, "bill": bill, "bar": bar, "passes": all(bar.values())}
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("rows", type=Path, nargs="+")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    for path in args.rows:
        found = verdicts(read(path))
        if args.json:
            print(json.dumps(found, indent=1))
            continue
        print(path.name)
        for lead, f in found.items():
            print(f"  {lead:>2} ahead  held " + "  ".join(f"{k} {100 * v:.1f}%" for k, v in f["held"].items()) + f"  worst kind {100 * min(f['kinds'].values()):.1f}%"
                  f"  chances apart {100 * f['chances_apart']:.1f}  after a break {100 * f['after_a_break']:.1f}%  unforeseeable {100 * f['nobody_could_know']['held']:.1f}% of {f['nobody_could_know']['n']}"
                  f"  bill {100 * f['bill']:.1f}%  bar " + "".join(k if v else k.upper() + "!" for k, v in f["bar"].items()) + f"  {'passes' if f['passes'] else 'FAILS'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
