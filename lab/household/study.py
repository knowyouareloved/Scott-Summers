"""The household studies of docs/RESEARCH.md, section 10. ALL OF IT IS SIMULATION.

    node lab/household/export.mjs <spendscape> 11 1800 dev.jsonl --households=1       # development seed
    python -m lab.household.study dev.jsonl --out lab/out/household/dev.json
    (the same with the confirmation seed of lab/config.py, once)

There is no real bank statement in either repository. The households come from Spendscape's
own simulator (bench/forecast.mjs), written by the project that wrote the method under test;
each ledger is cut where that study cuts it, and the month after the cut is the truth.

HQ1. Should anything replace the shipped forecast of next month's total? Baseline: the shipped
method (lab/spendscape_ref, proven equal to the JavaScript). Candidates:

    bottom-up   the shipped method on each category's rows (the others set to zero, same calendar), summed
    mint        the total and the categories reconciled with shrunk minimum-trace weights (Wickramasuriya et al.
                2019, from memory, not looked up), covariance from the replayed one-step errors
    tsb         bills as shipped; every other merchant by TSB (Teunter, Syntetos and Babai 2011, from memory):
                smoothed chance of a month with a charge x smoothed size of such a month

Judged by the registered bar: the mean absolute miss of the next month as a share of a typical
month must be at least 5% lower (relative) on the six everyday kinds, interval above zero, and
on no kind more than 2% worse. Ranges and the second simulator are examined only for a
candidate that clears that bar (none was expected to).

HQ2. Is the shipped forecast honest on one company's rows? The Upstream card forecasts the
rows matched to one company with every other row's amount set to zero. Here every merchant
with enough charges stands in for "a company"; results are grouped by how many of the last
six complete months had a charge there, and compared with "same as last month" and TSB.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any, Iterable, Sequence

import numpy as np

from .. import config
from ..spendscape_ref import forecast as fc

EVERYDAY = ("steady", "trend", "seasonal", "shift", "lumpy", "mixed")


def households(path: Path) -> Iterable[dict[str, Any]]:
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            yield json.loads(line)


def month_of(day: int) -> int:
    year, month, _ = fc.civil_from_day(day)
    return year * 12 + month - 1


def ledger_of(h: dict[str, Any], keep: Sequence[bool] | None = None) -> fc.Ledger:
    """The household's rows up to its cut. With `keep`, rows that are not kept stay in the calendar at amount zero."""
    rows = [i for i, day in enumerate(h["day"]) if day <= h["cut"]]
    cents = [int(h["cents"][i]) if keep is None or keep[i] else 0 for i in rows]
    return fc.Ledger([h["day"][i] for i in rows], cents, [h["merchant"][i] for i in rows], h["merchants"])


def monthly(h: dict[str, Any], keep: Sequence[bool] | None = None) -> dict[int, float]:
    """Spending per calendar month over the WHOLE simulated ledger (the truth included), in currency units."""
    out: dict[int, float] = {}
    for i, day in enumerate(h["day"]):
        if h["cents"][i] < 0 and (keep is None or keep[i]):
            out[month_of(day)] = out.get(month_of(day), 0.0) - h["cents"][i] / 100
    return out


def tsb(series: Sequence[float], alpha: float = config.TSB_ALPHA, beta: float = config.TSB_BETA) -> float:
    """Teunter-Syntetos-Babai: the chance of a month with demand and the size of such a month, each smoothed.

    Started from the first month: chance 1 or 0, size the first positive value (0 until one is seen).
    The forecast of the next month is chance x size.
    """
    chance, size = 0.0, 0.0
    started = False
    for value in series:
        if not started:
            chance, size, started = (1.0 if value > 0 else 0.0), max(value, 0.0), True
            continue
        if value > 0:
            size = value if size == 0 else size + alpha * (value - size)
            chance += beta * (1 - chance)
        else:
            chance += beta * (0 - chance)
    return chance * size


def shrunk_covariance(errors: np.ndarray) -> np.ndarray:
    """Schaefer-Strimmer shrinkage of the correlation matrix towards the identity (variances kept)."""
    n, p = errors.shape
    centred = errors - errors.mean(axis=0)
    sd = centred.std(axis=0, ddof=1)
    sd[sd == 0] = 1.0
    z = centred / sd
    r = z.T @ z / (n - 1)
    w = z[:, :, None] * z[:, None, :]
    var_r = ((w - w.mean(axis=0)) ** 2).sum(axis=0) * n / (n - 1) ** 3
    off = ~np.eye(p, dtype=bool)
    denominator = float((r[off] ** 2).sum())
    lam = 1.0 if denominator == 0 else float(np.clip(var_r[off].sum() / denominator, 0.0, 1.0))
    shrunk = lam * np.eye(p) + (1 - lam) * r
    return shrunk * np.outer(sd, sd)


def mint(base: np.ndarray, errors: np.ndarray) -> float:
    """Reconcile [total, parts...] so that the parts add up to the total; -> the reconciled total.

    y~ = S (S' W^-1 S)^-1 S' W^-1 y^, S = [1'; I], W the shrunk covariance of the base forecasts' errors.
    """
    parts = len(base) - 1
    s = np.vstack([np.ones(parts), np.eye(parts)])
    w = shrunk_covariance(errors) + 1e-9 * np.eye(parts + 1)
    w_inverse = np.linalg.inv(w)
    bottom = np.linalg.solve(s.T @ w_inverse @ s, s.T @ w_inverse @ base)
    return float(bottom.sum())


def one_household(h: dict[str, Any]) -> dict[str, Any] | None:
    """Every method's forecast of the month after the cut, and that month's truth. None: the page shows no forecast."""
    whole = fc.forecast_spend(ledger_of(h))
    if whole["status"] != "ok":
        return None
    target = whole["months"][0]
    year, month = (int(part) for part in target["month"].split("-"))
    ordinal = year * 12 + month - 1
    lead = whole["backtest"]["firstLead"]
    totals = monthly(h)
    complete = [fc.units(100 * totals.get(m, 0.0)) for m in range(ordinal - lead - config.HOUSEHOLD_WINDOW + 1, ordinal - lead + 1)]
    typical = float(np.median(complete))
    if not typical > 0:
        return None
    out: dict[str, Any] = {"k": h["k"], "shape": h["shape"], "typical": typical, "truth": totals.get(ordinal, 0.0),
                           "lo": target["lo"], "hi": target["hi"], "shipped": target["point"],
                           "last": complete[-1], "months": whole["backtest"]["completeMonths"]}

    # bottom-up and MinT: the shipped method on each category that has spending
    spending = sorted({h["category"][i] for i, c in enumerate(h["cents"]) if c < 0 and h["day"][i] <= h["cut"]})
    parts: list[float] = []
    folds: list[dict[tuple[str, str], float]] = []
    for category in spending:
        result = fc.forecast_spend(ledger_of(h, [c == category for c in h["category"]]))
        if result["status"] != "ok":
            parts.append(0.0)
            folds.append({})
            continue
        parts.append(result["months"][0]["point"])
        folds.append({(f["madeAfter"], f["month"]): f["actual"] - f["point"] for f in result["backtest"]["folds"] if f["lead"] == lead})
    out["bottom_up"] = float(sum(parts))
    total_folds = {(f["madeAfter"], f["month"]): f["actual"] - f["point"] for f in whole["backtest"]["folds"] if f["lead"] == lead}
    shared = sorted(set(total_folds).intersection(*[set(f) for f in folds if f])) if any(folds) else []
    usable = [k for k, f in enumerate(folds) if f]
    if len(shared) >= 4 and len(usable) >= 2:
        errors = np.array([[total_folds[key], *[folds[k][key] for k in usable]] for key in shared])
        rest = sum(parts[k] for k in range(len(parts)) if k not in usable)
        out["mint"] = mint(np.array([target["point"] - rest, *[parts[k] for k in usable]]), errors) + rest
    else:
        out["mint"] = target["point"]

    # TSB: bills as shipped, every merchant that is not a bill by TSB on its complete months
    bill_names = {bill["merchant"] for bill in whole["basis"]["bills"]} | {bill["merchant"] for bill in whole["basis"]["stopped"]}
    first = min(month_of(day) for day in h["day"])
    months = list(range(first, ordinal - lead + 1))
    per_merchant: dict[int, dict[int, float]] = {}
    for i, day in enumerate(h["day"]):
        if h["cents"][i] < 0 and month_of(day) <= ordinal - lead:
            series = per_merchant.setdefault(h["merchant"][i], {})
            series[month_of(day)] = series.get(month_of(day), 0.0) - h["cents"][i] / 100
    out["tsb"] = target["bills"] + sum(tsb([series.get(m, 0.0) for m in months]) for merchant, series in per_merchant.items()
                                        if h["merchants"][merchant] not in bill_names)
    return out


def sparse_rows(h: dict[str, Any]) -> list[dict[str, Any]]:
    """HQ2: every merchant with enough charges, forecast as the Upstream card forecasts one company."""
    counts: dict[int, int] = {}
    for i, day in enumerate(h["day"]):
        if h["cents"][i] < 0 and day <= h["cut"]:
            counts[h["merchant"][i]] = counts.get(h["merchant"][i], 0) + 1
    rows: list[dict[str, Any]] = []
    history = fc.complete_months(fc.outline_months(ledger_of(h)))
    if len(history) < config.HOUSEHOLD_WINDOW:
        return rows
    last_complete = history[-1].ordinal
    for merchant in sorted(m for m, n in counts.items() if n >= config.SPARSE_MIN_ROWS):
        keep = [m == merchant for m in h["merchant"]]
        result = fc.forecast_spend(ledger_of(h, keep))
        totals = monthly(h, keep)
        window = [totals.get(m, 0.0) for m in range(last_complete - 5, last_complete + 1)]
        active = sum(value > 0 for value in window)
        cut_year, cut_month, cut_day = fc.civil_from_day(h["cut"])
        in_progress = cut_day < fc.days_in_month(cut_year, cut_month) - 2
        ordinal = cut_year * 12 + cut_month - 1 + 1
        first = min(month_of(day) for i, day in enumerate(h["day"]) if keep[i])
        series = [totals.get(m, 0.0) for m in range(first, last_complete + 1)]
        row: dict[str, Any] = {"k": h["k"], "shape": h["shape"], "active": active, "truth": totals.get(ordinal, 0.0),
                               "scale": float(np.mean(window)), "last": window[-1], "tsb": tsb(series),
                               "status": result["status"], "in_progress": in_progress}
        if result["status"] == "ok":
            row.update(point=result["months"][0]["point"], lo=result["months"][0]["lo"], hi=result["months"][0]["hi"],
                       replays=result["backtest"]["verdict"]["n"])
        rows.append(row)
    return rows


# ---------- judging ----------

def _bootstrap(d: np.ndarray, seed: int) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    means = d[rng.integers(0, len(d), size=(2000, len(d)))].mean(axis=1)
    lo, hi = np.quantile(means, [0.025, 0.975])
    return float(lo), float(hi)


def judge_hq1(rows: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {"households": len(rows), "candidates": {}}
    truth = np.array([r["truth"] for r in rows])
    typical = np.array([r["typical"] for r in rows])
    shape = np.array([r["shape"] for r in rows])
    everyday = np.isin(shape, EVERYDAY)
    miss = {name: np.abs(np.array([r[name] for r in rows]) - truth) / typical for name in ("shipped", "last", "bottom_up", "mint", "tsb")}
    inside = np.array([r["lo"] <= r["truth"] <= r["hi"] for r in rows])
    out["shipped"] = {"miss_everyday": float(miss["shipped"][everyday].mean()), "miss_hard": float(miss["shipped"][~everyday].mean()),
                      "range80_everyday": float(inside[everyday].mean()), "range80_hard": float(inside[~everyday].mean()),
                      "by_kind": {kind: float(miss["shipped"][shape == kind].mean()) for kind in sorted(set(shape))}}
    for name in ("last", "bottom_up", "mint", "tsb"):
        gain = miss["shipped"] - miss[name]                      # above zero: the candidate missed by less
        base = float(miss["shipped"][everyday].mean())
        interval = _bootstrap(gain[everyday], config.SEED)
        by_kind = {kind: float(1 - miss[name][shape == kind].mean() / miss["shipped"][shape == kind].mean()) for kind in sorted(set(shape))}
        relative = float(gain[everyday].mean() / base)
        passes = relative >= config.HOUSEHOLD_REPLACE_BY and interval[0] > 0 and min(by_kind.values()) >= -config.HOUSEHOLD_NOT_WORSE_BY
        out["candidates"][name] = {"miss_everyday": float(miss[name][everyday].mean()), "miss_hard": float(miss[name][~everyday].mean()),
                                   "relative_gain_everyday": relative, "interval": [interval[0] / base, interval[1] / base],
                                   "relative_gain_by_kind": by_kind, "worst_kind": min(by_kind, key=lambda kind: by_kind[kind]),
                                   "clears_the_bar_on_points": bool(passes)}
    return out


def judge_hq2(rows: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {"merchants": len(rows), "groups": {}}
    lo_ok, hi_ok = config.SPARSE_RANGE_BETWEEN
    for lo, hi in config.SPARSE_GROUPS:
        group = [r for r in rows if lo <= r["active"] <= hi]
        shown = [r for r in group if r["status"] == "ok"]
        label = f"{lo}" if lo == hi else f"{lo}-{hi}"
        entry: dict[str, Any] = {"merchants": len(group), "forecast_shown": len(shown)}
        if shown:
            truth = np.array([r["truth"] for r in shown])
            scale = np.maximum(np.array([r["scale"] for r in shown]), 1e-9)
            inside = np.array([r["lo"] <= r["truth"] <= r["hi"] for r in shown])
            judged = [r for r in shown if r["replays"] >= fc.MIN_CHECKS]
            entry.update(
                range80=float(inside.mean()), inside=int(inside.sum()),
                below=int(sum(r["truth"] < r["lo"] for r in shown)), above=int(sum(r["truth"] > r["hi"] for r in shown)),
                range_passes=bool(lo_ok <= inside.mean() <= hi_ok),
                truth_zero_share=float((truth == 0).mean()),
                miss_shipped=float((np.abs(np.array([r["point"] for r in shown]) - truth) / scale).mean()),
                miss_last=float((np.abs(np.array([r["last"] for r in shown]) - truth) / scale).mean()),
                miss_tsb=float((np.abs(np.array([r["tsb"] for r in shown]) - truth) / scale).mean()),
                with_five_replays=len(judged),
                range80_with_five_replays=float(np.mean([r["lo"] <= r["truth"] <= r["hi"] for r in judged])) if judged else None)
        out["groups"][label] = entry
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="The household studies (simulation).")
    parser.add_argument("ledgers", type=Path, help="households exported by lab/household/export.mjs")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--sparse-households", type=int, default=600, help="households whose merchants are studied for HQ2")
    parser.add_argument("--rows", type=Path, help="also write every row behind the two judgements (gzipped JSON), to recompute them")
    args = parser.parse_args(argv)
    totals, sparse = [], []
    for h in households(args.ledgers):
        row = one_household(h)
        if row is not None:
            totals.append(row)
        if h["k"] < args.sparse_households:
            sparse.extend(sparse_rows(h))
    result = {"schema": "tokyo-comps/household-study@1", "simulation": True,
              "note": "Simulated households from Spendscape's own simulator. No real bank statement exists in either repository.",
              "input_sha256": hashlib.sha256(args.ledgers.read_bytes()).hexdigest(), "config_sha256": config.config_hash(households=True),
              "hq1": judge_hq1(totals), "hq2": judge_hq2(sparse)}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    if args.rows:
        import gzip
        with open(args.rows, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
            packed.write(json.dumps({"simulation": True, "hq1": totals, "hq2": sparse}, sort_keys=True, default=float).encode("utf-8"))
    args.out.write_text(json.dumps(result, indent=1, sort_keys=True, default=float) + "\n", encoding="utf-8", newline="\n")
    for name, candidate in result["hq1"]["candidates"].items():      # type: ignore[index]
        print(f"HQ1 {name}: {100 * candidate['relative_gain_everyday']:+.1f}% on the everyday kinds, worst kind "
              f"{candidate['worst_kind']} {100 * candidate['relative_gain_by_kind'][candidate['worst_kind']]:+.1f}%, "
              f"clears the bar on points: {candidate['clears_the_bar_on_points']}")
    for label, group in result["hq2"]["groups"].items():            # type: ignore[index]
        print(f"HQ2 active {label} of 6: {group['merchants']} merchants, forecast shown for {group['forecast_shown']}"
              + (f", 80% range held {100 * group['range80']:.1f}%" if group["forecast_shown"] else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
