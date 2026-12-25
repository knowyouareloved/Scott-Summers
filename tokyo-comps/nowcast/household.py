"""The household parallel of docs/NOWCAST.md, Part H: a month in progress. ALL OF IT IS SIMULATION.

    node lab/household/export.mjs ../spendscape 11 1800 dev.jsonl --households=1        # development seed
    python -m nowcast.household dev.jsonl --out nowcast/out/household/dev.json
    (the same with the confirmation seed of nowcast/config.py, ONCE, after the nominee is named)

There is no real bank statement in the repository. The households come from Spendscape's own
simulator (bench/forecast.mjs), written by the project that wrote the method under test. For
each household the month after its last complete month is the target, and the ledger is cut at
the end of day d for d = 5, 10, 15, 20, 25: the same households and the same month at every d.
Truth: that month's total spending. Unit of every miss: a share of the household's typical month
(the median of its last six complete months).

Entries (Part H, H2, with A10):

    last        last complete month's total
    pace        spent so far x days in the month / d
    start       the shipped next-month forecast made at the end of the month before, held
    median6     the median of the last six complete months (reported beside `start`)
    sofar_rest  spent so far + the median of what the last six months spent after day d   (arithmetic)
    shipped     the engine's month in progress (`currentMonth`), numbers unchanged, through the
                Python reference that is proven equal to the JavaScript (lab/spendscape_ref)
    told        THE NOMINEE: the shipped method, unchanged, told the day. The engine counts a
                month from the day of its LAST ROW; a statement downloaded on day d with no row
                on that day therefore looks like an earlier day. Here the ledger gets one
                zero-amount row dated d. No constant is added and nothing is fitted.

Judged by the registered bar (`judge`): H5 for the entry shown, H6 for the nominee against the
shipped numbers. Simulated households are independent, so intervals resample whole households;
each day is judged on its own.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from pathlib import Path
from typing import Any, Sequence

import numpy as np

from lab.household.study import households, month_of, monthly
from lab.spendscape_ref import forecast as fc

from . import config

EVERYDAY = ("steady", "trend", "seasonal", "shift", "lumpy", "mixed")
POINTS = ("last", "pace", "start", "median6", "sofar_rest", "shipped", "told")
WINDOW = 6
BEAT_BY = 0.05                  # H5.1, H6: at least this much lower (relative) mean absolute miss
NOT_WORSE_BY = 0.02             # H5.2, H6: at no day more than this much worse (relative)
RANGE_BETWEEN = (0.75, 0.90)    # H5.3: the 80% range holds this often at each day, everyday and hard kinds each
NO_FIGURE_AT_MOST = 0.10        # Part I-B, B8: more households than this without a figure at a day = bar not met there
NOMINEE_DAYS = 3                # H6: the nominee beats the shipped figure at this many of the five days


def _spent(h: dict[str, Any], ordinal: int, up_to_day: int) -> float:
    """Spending in one calendar month on its days 1..up_to_day, in currency units."""
    year, month = divmod(ordinal, 12)
    zero = fc.days_from_civil(year, month + 1, 1) - 1
    return sum(-cents / 100 for day, cents in zip(h["day"], h["cents"]) if cents < 0 and zero < day <= zero + up_to_day
               and month_of(day) == ordinal)


def _in_progress(result: dict[str, Any], key: str) -> tuple[float, float, float] | None:
    current = result.get("currentMonth") if result.get("status") == "ok" else None
    return (current["point"], current["lo"], current["hi"]) if current and current["month"] == key else None


def one_household(h: dict[str, Any], days: Sequence[int] = config.HOUSEHOLD_DAYS) -> list[dict[str, Any]] | None:
    """One row per day d with every entry's forecast of the target month. None: no typical month to measure against."""
    year, month, _ = fc.civil_from_day(h["cut"])
    ordinal, key, length = year * 12 + month - 1, f"{year:04d}-{month:02d}", fc.days_in_month(year, month)
    zero = fc.days_from_civil(year, month, 1) - 1
    totals = monthly(h)
    before = [totals.get(m, 0.0) for m in range(ordinal - WINDOW, ordinal)]
    typical = float(np.median(before))
    if not typical > 0:
        return None

    def ledger(rows: int, extra_day: int | None = None) -> fc.Ledger:
        tail = [] if extra_day is None else [extra_day]
        return fc.Ledger(list(h["day"][:rows]) + tail, list(h["cents"][:rows]) + [0] * len(tail),
                         list(h["merchant"][:rows]) + [0] * len(tail), h["merchants"])

    earlier = sum(1 for day in h["day"] if day <= zero)
    held = fc.forecast_spend(ledger(earlier))
    start = held["months"][0]["point"] if held["status"] == "ok" and held["months"][0]["month"] == key else None
    out = []
    for d in days:
        rows = sum(1 for day in h["day"] if day <= zero + d)
        last_row = h["day"][rows - 1] - zero if rows and h["day"][rows - 1] > zero else 0
        shipped = _in_progress(fc.forecast_spend(ledger(rows)), key)
        told = shipped if last_row == d else _in_progress(fc.forecast_spend(ledger(rows, zero + d)), key)
        so_far = _spent(h, ordinal, d)
        rest = float(np.median([total - _spent(h, m, d) for m, total in zip(range(ordinal - WINDOW, ordinal), before)]))
        row: dict[str, Any] = {"k": h["k"], "shape": h["shape"], "d": d, "length": length, "last_row": last_row, "typical": typical,
                               "truth": totals.get(ordinal, 0.0), "so_far": so_far, "last": before[-1], "pace": so_far * length / d,
                               "start": start, "median6": typical, "sofar_rest": so_far + rest}
        for name, found in (("shipped", shipped), ("told", told)):
            row[name], row[name + "_lo"], row[name + "_hi"] = found if found is not None else (None, None, None)
        out.append(row)
    return out


# ---------- the registered bar ----------

def _relative(a: np.ndarray, b: np.ndarray, draws: np.ndarray) -> dict[str, Any]:
    """How much lower the mean of `b` is than the mean of `a`, as a share of a's, with a 95% interval over households."""
    gain = 1 - b.mean() / a.mean()
    resampled = 1 - b[draws].mean(axis=1) / a[draws].mean(axis=1)
    lo, hi = np.quantile(resampled, [0.025, 0.975])
    return {"gain": float(gain), "interval": [float(lo), float(hi)]}


def judge(rows: list[dict[str, Any]], seed: int = config.SEED, resamples: int = config.BOOTSTRAP) -> dict[str, Any]:
    """Every number of Part H for one seed, and the bar's verdicts for `shipped` (H5) and for the nominee (H5, H6)."""
    out: dict[str, Any] = {"days": {}, "kinds": sorted({r["shape"] for r in rows})}
    rng = np.random.default_rng(seed)
    for d in sorted({r["d"] for r in rows}):
        at = [r for r in rows if r["d"] == d]
        have = [r for r in at if r["shipped"] is not None and r["told"] is not None and r["start"] is not None]
        day: dict[str, Any] = {"households": len(at), "without_a_figure": len(at) - len(have), "last_row_before_d": int(sum(r["last_row"] < d for r in have)),
                               "groups": {}, "by_kind": {}}
        for group in ("everyday", "hard"):
            part = [r for r in have if (r["shape"] in EVERYDAY) == (group == "everyday")]
            typical, truth = np.array([r["typical"] for r in part]), np.array([r["truth"] for r in part])
            miss = {name: np.abs(np.array([r[name] for r in part], dtype=float) - truth) / typical for name in POINTS}
            draws = rng.integers(0, len(part), size=(resamples, len(part)))
            block: dict[str, Any] = {"n": len(part), "miss": {name: float(values.mean()) for name, values in miss.items()}, "against": {}, "range": {}}
            for name in ("shipped", "told"):
                block["against"][name] = {other: _relative(miss[other], miss[name], draws) for other in ("last", "pace", "start", "sofar_rest")}
                lo, hi = (np.array([r[name + side] for r in part], dtype=float) for side in ("_lo", "_hi"))
                inside = (truth >= lo) & (truth <= hi)
                width = (hi - lo) / typical
                score = width + (2 / 0.2) * (np.maximum(lo - truth, 0) + np.maximum(truth - hi, 0)) / typical
                block["range"][name] = {"inside": int(inside.sum()), "n": len(part), "held": float(inside.mean()), "below": int((truth < lo).sum()),
                                        "above": int((truth > hi).sum()), "median_width": float(np.median(width)),
                                        "interval_score": float(score.mean()),
                                        "lower_end_below_spent": int(sum(l < r["so_far"] - 0.005 for l, r in zip(lo, part)))}
            block["against"]["told"]["shipped"] = _relative(miss["shipped"], miss["told"], draws)
            day["groups"][group] = block
        for kind in out["kinds"]:
            part = [r for r in have if r["shape"] == kind]
            typical, truth = np.array([r["typical"] for r in part]), np.array([r["truth"] for r in part])
            day["by_kind"][kind] = {"n": len(part), **{name: float((np.abs(np.array([r[name] for r in part], dtype=float) - truth) / typical).mean())
                                                        for name in POINTS}}
        out["days"][str(d)] = day
    out["bar"] = {name: _h5(out, name) for name in ("shipped", "told")}
    out["bar"]["told_replaces_shipped"] = _h6(out)
    return out


def _h5(found: dict[str, Any], name: str) -> dict[str, Any]:
    """Part H, H5, for one entry: four conditions, each at every day."""
    lo, hi = RANGE_BETWEEN
    days = found["days"]
    one, two, three, figure = {}, {}, {}, {}
    for d, day in days.items():
        everyday = day["groups"]["everyday"]
        ahead = all(everyday["against"][name][other]["gain"] >= BEAT_BY and everyday["against"][name][other]["interval"][0] > 0
                    for other in ("last", "pace"))
        kinds = all(kind[name] <= min(kind["last"], kind["pace"]) for kind in day["by_kind"].values())
        one[d] = bool(ahead and kinds)
        two[d] = bool(everyday["against"][name]["sofar_rest"]["gain"] >= -NOT_WORSE_BY)
        three[d] = bool(all(lo <= day["groups"][group]["range"][name]["held"] <= hi for group in ("everyday", "hard")))
        figure[d] = bool(day["without_a_figure"] <= NO_FIGURE_AT_MOST * day["households"])
    order = sorted(days, key=int)
    widths = [days[d]["groups"]["everyday"]["range"][name]["median_width"] for d in order]
    four = bool(all(b < a for a, b in zip(widths, widths[1:]))
                and all(days[d]["groups"][group]["range"][name]["lower_end_below_spent"] == 0 for d in order for group in ("everyday", "hard")))
    passed = bool(all(one.values()) and all(two.values()) and all(three.values()) and four and all(figure.values()))
    return {"1_beats_last_and_pace": one, "2_not_worse_than_arithmetic": two, "3_range_honest": three, "4_narrows_and_coherent": four,
            "enough_households_with_a_figure": figure, "passes": passed}


def _h6(found: dict[str, Any]) -> dict[str, Any]:
    """Part H, H6: the nominee against the shipped numbers (in addition to H5 for the nominee itself)."""
    days = found["days"]
    better, not_worse, kinds, score = {}, {}, {}, {}
    for d, day in days.items():
        against = day["groups"]["everyday"]["against"]["told"]["shipped"]
        better[d] = bool(against["gain"] >= BEAT_BY and against["interval"][0] > 0)
        not_worse[d] = bool(against["gain"] >= -NOT_WORSE_BY)
        kinds[d] = bool(all(kind["told"] <= kind["shipped"] * (1 + NOT_WORSE_BY) for kind in day["by_kind"].values()))
        score[d] = bool(all(day["groups"][group]["range"]["told"]["interval_score"] <= day["groups"][group]["range"]["shipped"]["interval_score"]
                            for group in ("everyday", "hard")))
    passed = bool(sum(better.values()) >= NOMINEE_DAYS and all(not_worse.values()) and all(kinds.values()) and all(score.values())
                  and found["bar"]["told"]["passes"])
    return {"better_by_5pct_with_interval": better, "days_better": int(sum(better.values())), "not_more_than_2pct_worse": not_worse,
            "no_kind_more_than_2pct_worse": kinds, "interval_score_not_worse": score, "passes": passed}


def markdown(found: dict[str, Any], label: str) -> str:
    pct = lambda v: f"{100 * v:+.1f}%"                                                           # noqa: E731
    lines = [f"# A month in progress: {label} (SIMULATED households; not a finding about a real statement)", ""]
    for group in ("everyday", "hard"):
        lines += [f"## Mean absolute miss as a share of a typical month, {group} kinds", "",
                  "| day | households | last month | pace | start-of-month forecast, held | median of six | so far + usual rest | shipped | told the day | "
                  "shipped is better than so far + usual rest by (minus: worse) | told is better than shipped by (95% interval) |", "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
        for d, day in found["days"].items():
            b = day["groups"][group]
            ts = b["against"]["told"]["shipped"]
            lines.append(f"| {d} | {b['n']} | " + " | ".join(f"{b['miss'][name]:.4f}" for name in POINTS) + " | "
                         f"{pct(b['against']['shipped']['sofar_rest']['gain'])} | {pct(ts['gain'])} ({pct(ts['interval'][0])} to {pct(ts['interval'][1])}) |")
        lines += ["", f"## The 80% range, {group} kinds", "", "| day | entry | held | below / above | median width (share of a typical month) | interval score |",
                  "|---:|---|---:|---:|---:|---:|"]
        for d, day in found["days"].items():
            for name in ("shipped", "told"):
                r = day["groups"][group]["range"][name]
                lines.append(f"| {d} | {name} | {r['inside']} of {r['n']} ({100 * r['held']:.1f}%) | {r['below']} / {r['above']} | "
                             f"{r['median_width']:.3f} | {r['interval_score']:.4f} |")
        lines.append("")
    lines += ["## The registered bar", "", "| | " + " | ".join(f"day {d}" for d in found["days"]) + " | all |", "|---|" + "---|" * (len(found["days"]) + 1)]
    for name in ("shipped", "told"):
        bar = found["bar"][name]
        for key in ("1_beats_last_and_pace", "2_not_worse_than_arithmetic", "3_range_honest", "enough_households_with_a_figure"):
            lines.append(f"| H5 {name}: {key.replace('_', ' ')} | " + " | ".join("yes" if v else "NO" for v in bar[key].values())
                         + f" | {'yes' if all(bar[key].values()) else 'NO'} |")
        lines.append(f"| H5 {name}: 4 narrows and coherent | " + " | " * len(found["days"]) + f"{'yes' if bar['4_narrows_and_coherent'] else 'NO'} |")
        lines.append(f"| **H5 {name}: passes** | " + " | " * len(found["days"]) + f"**{'yes' if bar['passes'] else 'NO'}** |")
    h6 = found["bar"]["told_replaces_shipped"]
    for key in ("better_by_5pct_with_interval", "not_more_than_2pct_worse", "no_kind_more_than_2pct_worse", "interval_score_not_worse"):
        lines.append(f"| H6 told vs shipped: {key.replace('_', ' ')} | " + " | ".join("yes" if v else "NO" for v in h6[key].values()) + " | |")
    lines.append(f"| **H6: the nominee may replace the shipped numbers** (needs {NOMINEE_DAYS} days better) | " + " | " * len(found["days"])
                 + f"**{'yes' if h6['passes'] else 'NO'}** |")
    lines += ["", "Households whose last row is before day d (the engine then stands on an earlier day): "
              + ", ".join(f"day {d}: {day['last_row_before_d']} of {day['households'] - day['without_a_figure']}" for d, day in found["days"].items())
              + ". Without a figure from the engine: " + ", ".join(f"day {d}: {day['without_a_figure']}" for d, day in found["days"].items()) + "."]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("ledgers", type=Path, help="the exporter's file (lab/household/export.mjs)")
    parser.add_argument("--out", type=Path, required=True, help="where the summary goes (.json); the rows and the tables go beside it")
    parser.add_argument("--label", default="")
    args = parser.parse_args(argv)
    rows: list[dict[str, Any]] = []
    dropped = 0
    for h in households(args.ledgers):
        made = one_household(h)
        if made is None:
            dropped += 1
        else:
            rows += made
    found = judge(rows)
    summary = {"schema": "tokyo-comps/nowcast-household@1", "simulated": True, "input_sha256": hashlib.sha256(args.ledgers.read_bytes()).hexdigest(),
               "config_sha256": config.config_hash(households=True), "households_without_a_typical_month": dropped, **found}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(summary, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    args.out.with_suffix(".md").write_text(markdown(found, args.label or args.out.stem), encoding="utf-8", newline="\n")
    with open(args.out.with_name(args.out.stem + "-rows.json.gz"), "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(json.dumps(rows, sort_keys=True, separators=(",", ":")).encode("utf-8"))
    for name in ("shipped", "told"):
        print(f"H5 {name}: {'passes' if found['bar'][name]['passes'] else 'fails'}")
    print(f"H6 told replaces shipped: {'passes' if found['bar']['told_replaces_shipped']['passes'] else 'fails'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
