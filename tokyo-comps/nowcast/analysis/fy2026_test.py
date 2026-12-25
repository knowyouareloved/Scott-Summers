"""The FY2026 confirmation test of docs/NOWCAST.md, Part R. Registered 24 December 2026; to be run in July 2027.

    python nowcast/analysis/fy2026_test.py --history data/history                # July 2027, once
    python nowcast/analysis/fy2026_test.py --history data/history --selfcheck    # any day: R3 only

The forecasts under test are not made here. They are rows of round 1's frozen output
(lab/out/real/folds.csv.gz, hash below): the 19 quantiles each method gave, on the day each
FY2025 annual report was filed, for the year after. This script only joins them to outcomes
that did not exist when it was written, and scores them.

What it refuses to do:
  * run on another frozen file than the registered one (hash);
  * read any outcome of cohort 2026 before 1 July 2027 (R4), or from a panel not generated in July 2027,
    unless --deviation "reason" is given, in which case the reason is printed first (and belongs in the paper);
  * go on when the outcome reader does not reproduce the frozen outcomes of the cohorts up to 2025 (R3);
  * run a second time (R4): the first result is written to nowcast/out/fy2026.json and is never replaced.
The dates come from this computer's clock and the panel's manifest: a guard against haste, not against intent.

--selfcheck runs R3 alone and never asks for an outcome of cohort 2026. --selftest checks the scoring on
made-up rows with a known answer and reads no file.

Repaired on 24 December 2026, before any outcome of cohort 2026 was read (docs/NOWCAST.md, Part II, Deviations 8): it did
not print R10, the two other sets of R2 or R9's verdict, left operating profit out, and could be run twice.

Outcomes are read by round 1's own function (`lab.facts.truth`), because the registered definition of an
outcome is that function; the scores are computed here with numpy alone.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
FROZEN = ROOT / "lab" / "out" / "real" / "folds.csv.gz"
FROZEN_SHA256 = "8aa9b32fd0ae4a1587dc894695d0c5e5c32cded8f4e21f68cd08fce1736d3af4"     # of the uncompressed CSV
RESULT = ROOT / "nowcast" / "out" / "fy2026.json"
COHORT = 2026
NOT_BEFORE, NOT_AFTER = dt.date(2027, 7, 1), dt.date(2027, 7, 31)
TARGETS = ("G", "M")
METHODS = ("pool+native", "rw", "simple", "pool")
EXPLORATORY_TARGET = "P"                        # operating profit (R10): it has no native range
WITHOUT_NATIVE = ("rw", "simple", "pool")
QCOLS = [f"q{5 * k:02d}" for k in range(1, 20)]
LEVELS = np.arange(1, 20) / 20.0
BAND = (0.70, 0.90)
BOOT, SEED = 2000, 20261224


def crps(quantiles: np.ndarray, truth: np.ndarray) -> np.ndarray:
    gap = truth[:, None] - quantiles
    return 2 * np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap).mean(axis=1)


def held(quantiles: np.ndarray, truth: np.ndarray, lo: str, hi: str) -> np.ndarray:
    a, b = quantiles[:, QCOLS.index(lo)], quantiles[:, QCOLS.index(hi)]
    return (truth >= a) & (truth <= b)


def outcomes(history: Path, rows: pd.DataFrame) -> pd.Series:
    """The outcome of each row by round 1's own definition, NaN where there is no report or no comparable pair."""
    sys.path.insert(0, str(ROOT))
    from lab import facts as lab_facts          # noqa: PLC0415  (the registered definition of an outcome)

    panel = lab_facts.read(history)
    cache: dict[tuple[str, str, str, int], float] = {}
    out = []
    for row in rows.itertuples():
        key = (row.code, row.base_year_end, row.target, int(row.h))
        if key not in cache:
            revenue = float(row.base_revenue) if row.target == EXPLORATORY_TARGET else None      # P is a share of last year's sales
            found = lab_facts.truth(panel, row.code, dt.date.fromisoformat(row.base_year_end), row.target, int(row.h), revenue)
            cache[key] = float("nan") if isinstance(found, str) else float(found[0])
        out.append(cache[key])
    return pd.Series(out, index=rows.index, dtype=float)


def reader_check(folds: pd.DataFrame, history: Path) -> tuple[tuple[int, int, int], tuple[int, int]]:
    """R3: the reader must reproduce the frozen outcomes of every scored row of the cohorts up to 2025.
    -> (rows, equal, not found) for what R6 tests (G and M, one year ahead); (rows, equal) for what only R10 uses."""
    old = folds[(folds.target_cohort < COHORT) & (folds.method == "rw") & folds.scored]
    mine = outcomes(history, old)
    same = np.abs(mine - old.truth) < 1e-6
    tested = (old.h == 1) & old.target.isin(TARGETS)
    return (int(tested.sum()), int((same & tested).sum()), int((mine.isna() & tested).sum())), (int((~tested).sum()), int((same & ~tested).sum()))


def table(rows: pd.DataFrame, label: str) -> dict[str, object]:
    """Scores of one set of forecasts (rows of all METHODS for one target, outcome in column `outcome`)."""
    wide = {m: rows[rows.method == m].set_index("code") for m in METHODS}
    codes = sorted(set.intersection(*(set(w.index[w.outcome.notna() & w.q10.notna()]) for w in wide.values())))
    result: dict[str, object] = {"set": label, "forecasts": int(len(wide["rw"])), "scored": len(codes)}
    if not codes:
        return result
    truth = wide["rw"].loc[codes, "outcome"].to_numpy(float)
    score = {m: crps(wide[m].loc[codes, QCOLS].to_numpy(float), truth) for m in METHODS}
    native = wide["pool+native"].loc[codes, QCOLS].to_numpy(float)
    inside = held(native, truth, "q10", "q90")
    d = score["rw"] - score["pool+native"]
    rng = np.random.default_rng(SEED)
    means = d[rng.integers(0, len(d), size=(BOOT, len(d)))].mean(axis=1)
    result.update({
        "native_80_held": int(inside.sum()), "native_80_share": float(inside.mean()),
        "native_below_above": [int((truth < native[:, QCOLS.index("q10")]).sum()), int((truth > native[:, QCOLS.index("q90")]).sum())],
        "native_50_share": float(held(native, truth, "q25", "q75").mean()),
        "native_90_share": float(held(native, truth, "q05", "q95").mean()),
        "rw_80_share": float(held(wide["rw"].loc[codes, QCOLS].to_numpy(float), truth, "q10", "q90").mean()),
        "mean_crps": {m: float(score[m].mean()) for m in METHODS},
        "rw_minus_native": float(d.mean()),
        "company_interval_too_narrow_by_design": [float(np.quantile(means, 0.025)), float(np.quantile(means, 0.975))],
        "a_holds": bool(BAND[0] <= inside.mean() <= BAND[1]),
        "b_holds": bool(score["pool+native"].mean() < score["rw"].mean()),
        "chooser_not_better_than_rw": bool(score["simple"].mean() >= score["rw"].mean()),
    })
    return result


def without_native(rows: pd.DataFrame, label: str) -> dict[str, object]:
    """R10: a target without a native range, scored for the methods that have the shared layer."""
    wide = {m: rows[rows.method == m].set_index("code") for m in WITHOUT_NATIVE}
    codes = sorted(set.intersection(*(set(w.index[w.outcome.notna() & w.q10.notna()]) for w in wide.values())))
    result: dict[str, object] = {"set": label, "forecasts": int(len(wide["rw"])), "scored": len(codes)}
    if codes:
        truth = wide["rw"].loc[codes, "outcome"].to_numpy(float)
        quantiles = {m: wide[m].loc[codes, QCOLS].to_numpy(float) for m in WITHOUT_NATIVE}
        result["mean_crps"] = {m: float(crps(q, truth).mean()) for m, q in quantiles.items()}
        result["held_80"] = {m: float(held(q, truth, "q10", "q90").mean()) for m, q in quantiles.items()}
    return result


def line(found: dict[str, object]) -> str:
    """One set in one line, for R2 and R10."""
    text = f"   {found['target']}({found['h']}), {found['set']}: {found['scored']} of {found['forecasts']} have an outcome"
    if not found["scored"]:
        return text
    text += "; mean CRPS " + ", ".join(f"{m} {v:.5f}" for m, v in found["mean_crps"].items())                    # type: ignore[attr-defined]
    if "native_80_share" in found:
        return text + (f"; native range held 50/80/90%: {found['native_50_share']:.1%} / {found['native_80_share']:.1%} / "
                       f"{found['native_90_share']:.1%}; shared layer of rw, 80%: {found['rw_80_share']:.1%}")
    return text + "; 80% range held " + ", ".join(f"{m} {v:.1%}" for m, v in found["held_80"].items())           # type: ignore[attr-defined]


def selftest() -> int:
    """The scoring on made-up rows with a known answer (no file is read)."""
    def rows_for(method: str, centre: float, half: float) -> list[dict[str, object]]:
        made = []
        for code, outcome in (("A", 0.0), ("B", 0.05), ("C", -0.30), ("D", float("nan"))):
            quantiles = {q: centre + half * (2 * level - 1) for q, level in zip(QCOLS, LEVELS)}     # uniform on centre ± half
            made.append({"code": code, "method": method, "outcome": outcome, **quantiles})
        return made
    frame = pd.DataFrame([r for m, c, h in (("pool+native", 0.0, 0.1), ("rw", 0.0, 0.05), ("simple", 0.0, 0.05), ("pool", 0.0, 0.05))
                          for r in rows_for(m, c, h)])
    found = table(frame, "made up")
    # native: q10..q90 = ±0.08, so A (0.00) and B (0.05) are inside and C (-0.30) is below: 2 of 3; D has no outcome
    checks = [found["forecasts"] == 4, found["scored"] == 3, found["native_80_held"] == 2, found["native_below_above"] == [1, 0],
              found["a_holds"] is False, found["chooser_not_better_than_rw"] is True,
              abs(found["mean_crps"]["rw"] - found["mean_crps"]["simple"]) < 1e-12]                   # type: ignore[index]
    # CRPS of the outcome 0 under quantiles ±half*(2q-1): 2 * mean(|half*(2q-1)| * weight) computed directly
    direct = 2 * np.mean([(q if 0 >= 0.1 * (2 * q - 1) else 1 - q) * abs(0.1 * (2 * q - 1)) for q in LEVELS])
    one = crps(frame[(frame.method == "pool+native") & (frame.code == "A")][QCOLS].to_numpy(float), np.array([0.0]))[0]
    checks.append(abs(one - direct) < 1e-12)
    print(f"selftest: {sum(checks)} of {len(checks)} checks hold")
    return 0 if all(checks) else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--history", help="directory of the annual panel (facts.csv, companies.csv, manifest.json)")
    parser.add_argument("--selftest", action="store_true", help="check the scoring on made-up rows; reads no file")
    parser.add_argument("--selfcheck", action="store_true", help="R3 only: no outcome of cohort 2026 is read")
    parser.add_argument("--deviation", help="run outside the registered dates; the reason is printed and must be listed in the paper")
    parser.add_argument("--json", help="also write the results here")
    args = parser.parse_args()
    if args.selftest:
        return selftest()
    if not args.history:
        parser.error("--history is required")
    history = Path(args.history)

    digest = hashlib.sha256(gzip.decompress(FROZEN.read_bytes())).hexdigest()     # of the content, as round 1's SHA256SUMS
    if digest != FROZEN_SHA256:
        print(f"REFUSED: {FROZEN} is not the registered file (sha256 {digest}).")
        return 2
    folds = pd.read_csv(FROZEN, dtype={"code": str, "truth_filed_on": str}, low_memory=False)

    (total, agree, missing), (others, others_agree) = reader_check(folds, history)
    print(f"R3. Outcomes of cohorts before {COHORT} read again from {history}: {agree} of {total} equal the frozen file "
          f"({missing} not found in this panel); of what only R10 uses, {others_agree} of {others}.")
    if args.selfcheck:
        return 0 if agree == total and others_agree == others else 1
    if agree != total or others_agree != others:
        print("REFUSED: the outcome reader does not reproduce the frozen outcomes (Part R, R3). Find the cause first.")
        return 2

    generated = dt.date.fromisoformat(json.loads((history / "manifest.json").read_text(encoding="utf-8"))["generated_at"][:10])
    today = dt.date.today()
    if not (NOT_BEFORE <= generated <= NOT_AFTER) or today < NOT_BEFORE:
        if not args.deviation or today < NOT_BEFORE:
            print(f"REFUSED: registered for a panel generated between {NOT_BEFORE} and {NOT_AFTER} (this one: {generated}; today {today}).")
            return 2
        print(f"DEVIATION from Part R, R4: {args.deviation}")
    if RESULT.exists():
        print(f"REFUSED: {RESULT} holds the result of the one run (Part R, R4). There is no second run.")
        return 2

    results = []
    for horizon in (1, 2):
        mine = folds[(folds.target_cohort == COHORT) & (folds.h == horizon) & folds.target.isin((*TARGETS, EXPLORATORY_TARGET))
                     & folds.method.isin(METHODS) & (folds.status == "ok")].copy()
        mine["outcome"] = outcomes(history, mine)
        early = mine.truth.notna()                      # an outcome already stood in the frozen file (R2)
        for target in (*TARGETS, EXPLORATORY_TARGET):
            of = mine.target == target
            score = without_native if target == EXPLORATORY_TARGET else table
            for label, rows in (("confirmatory", mine[of & ~early]), ("already filed at registration", mine[of & early]), ("whole cohort", mine[of])):
                found = score(rows, label)
                found.update({"target": target, "h": horizon})
                results.append(found)

    print(f"\nPanel generated {generated}. Cohort {COHORT}. Forecasts: frozen, sha256 {FROZEN_SHA256[:12]}…\n")
    for found in results:
        if found["h"] == 1 and found["set"] == "confirmatory" and found["target"] in TARGETS:
            print(f"R6 {found['target']}(1), confirmatory set: {found['scored']} of {found['forecasts']} forecasts have an outcome.")
            if found["scored"]:
                crps_of = found["mean_crps"]
                below, above = found["native_below_above"]                         # type: ignore[misc]
                print(f"   (a) pool+native 80% range held {found['native_80_held']} of {found['scored']} = {found['native_80_share']:.1%} "
                      f"({below} below, {above} above); registered band 70% to 90%: {'HOLDS' if found['a_holds'] else 'FAILS'}")
                print(f"   (b) mean CRPS pool+native {crps_of['pool+native']:.5f} against rw {crps_of['rw']:.5f}: "    # type: ignore[index]
                      f"{'HOLDS' if found['b_holds'] else 'FAILS'} (company interval of the difference, too narrow by design: "
                      f"{found['company_interval_too_narrow_by_design']})")
                print(f"   R9 chooser {crps_of['simple']:.5f} against rw {crps_of['rw']:.5f}: prediction 'not better than rw' "   # type: ignore[index]
                      f"{'HOLDS' if found['chooser_not_better_than_rw'] else 'is REFUTED for this target'}")
    primary = [f for f in results if f["h"] == 1 and f["set"] == "confirmatory" and f["scored"] and f["target"] in TARGETS]
    if len(primary) == 2:
        earned = all(f["a_holds"] and f["b_holds"] for f in primary)
        print(f"\nR7 verdict: the native range has {'EARNED' if earned else 'NOT earned'} a registered confirmatory test of its own.")
        print("R8: one cohort. This is a gate for further work, not evidence that the range is better or calibrated.")
        refuted = not any(f["chooser_not_better_than_rw"] for f in primary)
        print(f"R9 verdict: 'the chooser does not score better than rw' {'is REFUTED (it was better for both)' if refuted else 'is not refuted'}.")
    else:
        print("\nR7: no verdict, because a target has no outcome in the confirmatory set.")
    print("\nR2. The same scores beside the confirmatory set, never pooled with it:")
    for found in results:
        if found["h"] == 1 and found["target"] in TARGETS and found["set"] != "confirmatory":
            print(line(found))
    print("\nR10. Exploratory, reported and nothing more:")
    for found in results:
        if found["h"] == 2 or found["target"] == EXPLORATORY_TARGET or found["set"] == "confirmatory":
            print(line(found))
    text = json.dumps({"panel_generated": generated.isoformat(), "run_on": today.isoformat(), "deviation": args.deviation, "sets": results},
                      indent=1, sort_keys=True) + "\n"
    RESULT.write_text(text, encoding="utf-8")
    print(f"\nWritten to {RESULT}. Commit it: this was the one run.")
    if args.json:
        Path(args.json).write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
