"""A second program that recomputes the household "month in progress" study (docs/NOWCAST.md, Part H).

ALL OF IT IS SIMULATION: the households come from Spendscape's own simulator. This script reads the
study's row file (one row per simulated household and day of the month: what each rule said, and what
the month came to) and judges the registered bar with its own code (json, numpy only; nothing shared
with `nowcast/` or `lab/`).

    python nowcast/analysis/household_check.py nowcast/out/household/dev-rows.json.gz [confirm-rows.json.gz]

H5 (may a by-day view of the month in progress be shown?) is judged for the entry `shipped`, and
again for the nominee; H6 (should the nominee replace the shipped numbers?) for the nominee against
`shipped`. A household for which the engine gives no figure at a day is left out for every entry at
that day and counted (Part I-B, B8); more than one in ten without a figure fails the bar at that day.
"""
from __future__ import annotations

import gzip
import json
import sys

import numpy as np

DAYS = (5, 10, 15, 20, 25)
EVERYDAY = ("steady", "trend", "seasonal", "shift", "lumpy", "mixed")
BOOT, SEED = 2000, 7


def read(path: str) -> list[dict]:
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        text = handle.read()
    try:
        found = json.loads(text)
        return found["rows"] if isinstance(found, dict) else found
    except json.JSONDecodeError:
        return [json.loads(line) for line in text.splitlines() if line.strip()]


def relative_gain(miss_rule: np.ndarray, miss_base: np.ndarray, rng: np.random.Generator) -> tuple[float, float, float]:
    """1 - mean miss of the rule / mean miss of the base, with a 95% interval over resampled households."""
    gain = 1 - miss_rule.mean() / miss_base.mean()
    draws = rng.integers(0, len(miss_rule), size=(BOOT, len(miss_rule)))
    gains = 1 - miss_rule[draws].mean(axis=1) / miss_base[draws].mean(axis=1)
    return float(gain), float(np.quantile(gains, 0.025)), float(np.quantile(gains, 0.975))


def judge(rows: list[dict], entry: str, against: str | None = None) -> dict:
    rng = np.random.default_rng(SEED)
    out: dict = {"entry": entry, "days": {}}
    widths = []
    for d in DAYS:
        day = [r for r in rows if r["d"] == d]
        have = [r for r in day if r.get(entry) is not None and r.get("shipped") is not None]
        cell: dict = {"households": len(day), "without_a_figure": len(day) - len(have)}
        if not have:
            out["days"][d] = cell
            continue
        kind = np.array([r["shape"] for r in have])
        typical = np.array([r["typical"] for r in have], dtype=float)
        truth = np.array([r["truth"] for r in have], dtype=float)
        miss = {name: np.abs(np.array([r[name] for r in have], dtype=float) - truth) / typical
                for name in ("last", "pace", "start", "sofar_rest", "shipped", entry)}
        lo = np.array([r[f"{entry}_lo"] for r in have], dtype=float)
        hi = np.array([r[f"{entry}_hi"] for r in have], dtype=float)
        so_far = np.array([r["so_far"] for r in have], dtype=float)
        everyday = np.isin(kind, EVERYDAY)
        # `start` (the forecast made at the end of the month before, held) does not exist for a household whose
        # history was too short a month earlier; it is reported beside the others on the households that have it.
        cell["mean_miss_everyday"] = {name: float(np.nanmean(m[everyday])) for name, m in miss.items()}
        cell["mean_miss_hard"] = {name: float(np.nanmean(m[~everyday])) for name, m in miss.items()}
        cell["without_a_start_figure"] = int(np.isnan(miss["start"]).sum())
        # H5.1
        gains = {base: relative_gain(miss[entry][everyday], miss[base][everyday], rng) for base in ("last", "pace")}
        worst_kinds = [k for k in sorted(set(kind)) if miss[entry][kind == k].mean() > min(miss["last"][kind == k].mean(), miss["pace"][kind == k].mean())]
        cell["h5_1"] = {"gain_over": gains, "kinds_worse_than_the_better_obvious_rule": worst_kinds,
                        "holds": all(g[0] >= 0.05 and g[1] > 0 for g in gains.values()) and not worst_kinds}
        # H5.2
        worse = miss[entry][everyday].mean() / miss["sofar_rest"][everyday].mean() - 1
        cell["h5_2"] = {"worse_than_arithmetic_by": float(worse), "hard_kinds": float(miss[entry][~everyday].mean() / miss["sofar_rest"][~everyday].mean() - 1),
                        "holds": bool(worse <= 0.02)}
        # H5.3
        inside = (truth >= lo) & (truth <= hi)
        groups = {}
        for name, mask in (("everyday", everyday), ("hard", ~everyday)):
            groups[name] = {"n": int(mask.sum()), "held": float(inside[mask].mean()), "below": float((truth < lo)[mask].mean()),
                            "above": float((truth > hi)[mask].mean())}
        cell["h5_3"] = {**groups, "holds": all(0.75 <= g["held"] <= 0.90 for g in groups.values())}
        # H5.4 (the narrowing is judged over the days, below)
        width = float(np.median((hi - lo) / typical))
        widths.append(width)
        cell["median_width"] = width
        cell["lower_end_below_spent"] = int((lo < so_far - 1e-6).sum())
        cell["b8_holds"] = cell["without_a_figure"] <= 0.1 * len(day)
        # H6
        if against is not None:
            gain = relative_gain(miss[entry][everyday], miss[against][everyday], rng)
            a_lo = np.array([r[f"{against}_lo"] for r in have], dtype=float)
            a_hi = np.array([r[f"{against}_hi"] for r in have], dtype=float)
            score = lambda l, h: ((h - l) + 10 * (np.maximum(l - truth, 0) + np.maximum(truth - h, 0))) / typical     # noqa: E731
            kinds_worse = [k for k in sorted(set(kind)) if miss[entry][kind == k].mean() > 1.02 * miss[against][kind == k].mean()]
            cell["h6"] = {"gain": gain, "kinds_more_than_2pc_worse": kinds_worse,
                          "interval_score": [float(score(lo, hi).mean()), float(score(a_lo, a_hi).mean())]}
        out["days"][d] = cell
    days = [out["days"][d] for d in DAYS if "h5_1" in out["days"][d]]
    narrows = all(a > b for a, b in zip(widths, widths[1:]))
    coherent = all(c["lower_end_below_spent"] == 0 for c in days)
    out["h5_4_holds"] = bool(narrows and coherent)
    out["h5"] = {"1": all(c["h5_1"]["holds"] for c in days), "2": all(c["h5_2"]["holds"] for c in days), "3": all(c["h5_3"]["holds"] for c in days),
                 "4": out["h5_4_holds"], "b8": all(c["b8_holds"] for c in days)}
    out["h5_holds"] = len(days) == len(DAYS) and all(out["h5"].values())
    if against is not None:
        better = sum(c["h6"]["gain"][0] >= 0.05 and c["h6"]["gain"][1] > 0 for c in days)
        out["h6_holds"] = bool(out["h5_holds"] and better >= 3 and all(c["h6"]["gain"][0] >= -0.02 for c in days)
                               and not any(c["h6"]["kinds_more_than_2pc_worse"] for c in days)
                               and all(c["h6"]["interval_score"][0] <= c["h6"]["interval_score"][1] for c in days))
        out["h6_days_at_least_5pc_better"] = int(better)
    return out


def show(label: str, found: dict) -> None:
    print(f"\n{label}: entry `{found['entry']}` (simulated households)")
    print("  day | households (no figure) | miss, everyday: last / pace / start / arithmetic / shipped / entry | vs arithmetic (hard) | 80% held everyday / hard | median width")
    for d, c in found["days"].items():
        if "h5_1" not in c:
            print(f"  {d:3d} | {c['households']} ({c['without_a_figure']}) | no figure")
            continue
        m = c["mean_miss_everyday"]
        print(f"  {d:3d} | {c['households']} ({c['without_a_figure']}) | {m['last']:.3f} / {m['pace']:.3f} / {m['start']:.3f} / {m['sofar_rest']:.3f} / "
              f"{m['shipped']:.3f} / {m[found['entry']]:.3f} | {c['h5_2']['worse_than_arithmetic_by']:+.1%} ({c['h5_2']['hard_kinds']:+.1%}) | "
              f"{c['h5_3']['everyday']['held']:.1%} / {c['h5_3']['hard']['held']:.1%} | {c['median_width']:.3f}"
              + (f" | vs shipped {c['h6']['gain'][0]:+.1%} ({c['h6']['gain'][1]:+.1%} to {c['h6']['gain'][2]:+.1%})" if "h6" in c else ""))
    print(f"  H5: 1 beats last and pace: {found['h5']['1']}; 2 not worse than arithmetic by more than 2%: {found['h5']['2']}; "
          f"3 range honest at every day: {found['h5']['3']}; 4 narrows and coherent: {found['h5']['4']}; figures for 9 in 10: {found['h5']['b8']}"
          f"  => H5 {'HOLDS' if found['h5_holds'] else 'FAILS'}")
    if "h6_holds" in found:
        print(f"  H6 (replace the shipped numbers): at least 5% better on {found['h6_days_at_least_5pc_better']} of 5 days => {'HOLDS' if found['h6_holds'] else 'FAILS'}")


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    results = {}
    for path in sys.argv[1:]:
        rows = read(path)
        nominee = next((name for name in ("told",) if any(r.get(name) is not None for r in rows)), None)
        results[path] = {"shipped": judge(rows, "shipped")}
        show(path, results[path]["shipped"])
        if nominee:
            results[path][nominee] = judge(rows, nominee, against="shipped")
            show(path, results[path][nominee])
    ships = all(found["shipped"]["h5_holds"] for found in results.values()) and len(results) == 2
    print(f"\nThe by-day view {'MAY ship' if ships else 'does NOT ship'} (H5 for `shipped` on {'both seeds' if len(results) == 2 else 'the file(s) given'}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
