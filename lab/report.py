"""From the table of forecasts to every number in the paper.

Input: the folds table of backtest.py. Output: one dict (written as results.json) with, per
target and horizon, each entry's scores, every paired comparison with its two intervals, the
verdicts under the rules of docs/RESEARCH.md section 6, what ships, whether its range may be
shown, the robustness rows, and the counts of everything that was not scored and why.

Nothing here fits or chooses anything: it only reads the table. The paper's author recomputes
the headline numbers from folds.csv with separate code (lab/analysis).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from . import config, scores
from .backtest import QCOLS, TARGETS

CANDIDATES = ("pool", "qreg", "fade")
EXPLORATORY = {"better": "ahead, uncorrected", "worse": "behind, uncorrected"}       # never "better": section 6
LAYERED = (*config.BASELINES, *CANDIDATES, "simple")


def _aligned(group: pd.DataFrame, truth: str = "truth") -> dict[str, Any]:
    """The scored forecasts of one target and horizon, every entry on the same rows in the same order."""
    wide: dict[str, Any] = {}
    reference = None
    for method, rows in group.groupby("method"):
        rows = rows.sort_values(["origin", "code"])
        keys = list(zip(rows.origin, rows.code))
        if reference is None:
            reference = keys
            wide["_code"] = rows.code.to_numpy()
            wide["_cohort"] = rows.target_cohort.to_numpy()
            wide["_sector"] = rows.sector.to_numpy()
            wide["_truth"] = rows[truth].to_numpy(dtype=float)
        if keys != reference:
            continue                                    # an entry without all rows (a native range for P) is not compared
        wide[str(method)] = (rows[QCOLS].to_numpy(dtype=float), rows.point.to_numpy(dtype=float))
    return wide


def _entry(quantiles: np.ndarray, point: np.ndarray, truth: np.ndarray, cohort: np.ndarray, rw_crps: float) -> dict[str, Any]:
    crps = scores.crps(quantiles, truth)
    inside = scores.covered(quantiles, truth, 0.8)
    return {
        "crps": float(crps.mean()), "skill": float(1 - crps.mean() / rw_crps) if rw_crps > 0 else None,
        "mae": float(np.abs(point - truth).mean()), "interval80": float(scores.interval_score(quantiles, truth).mean()),
        "cov50": float(scores.covered(quantiles, truth, 0.5).mean()), "cov80": float(inside.mean()),
        "cov90": float(scores.covered(quantiles, truth, 0.9).mean()), "inside80": int(inside.sum()),
        "below": int((truth < quantiles[:, scores.RANGES[0.8][0]]).sum()), "above": int((truth > quantiles[:, scores.RANGES[0.8][1]]).sum()),
        "cov80_by_cohort": {str(int(c)): [int(inside[cohort == c].sum()), int((cohort == c).sum())] for c in np.unique(cohort)},
    }


def _comparison(wide: dict[str, Any], baseline: str, method: str) -> dict[str, Any]:
    truth = wide["_truth"]
    b, m = scores.crps(wide[baseline][0], truth), scores.crps(wide[method][0], truth)
    c = scores.compare(b, m, wide["_code"], wide["_cohort"])
    base = float(b.mean())
    return {"n": c.n, "companies": c.companies, "cohorts": c.cohorts, "mean": c.mean, "skill": c.skill,
            "cohort_means": dict(zip(map(str, np.unique(wide["_cohort"]).tolist()), c.cohort_means)), "wins": c.wins,
            "year_interval": c.year_interval, "year_p": c.year_p, "company_interval": c.company_interval,
            "year_interval_skill": None if c.year_interval is None else [c.year_interval[0] / base, c.year_interval[1] / base],
            "company_interval_skill": [c.company_interval[0] / base, c.company_interval[1] / base],
            "detectable": c.detectable, "detectable_skill": None if c.detectable is None else c.detectable / base}


def _cell(group: pd.DataFrame, truth: str = "truth") -> dict[str, Any] | None:
    wide = _aligned(group, truth)
    if "rw" not in wide or len(wide["_truth"]) == 0:
        return None
    y, cohort = wide["_truth"], wide["_cohort"]
    rw = float(scores.crps(wide["rw"][0], y).mean())
    names = [name for name in wide if not name.startswith("_")]
    out: dict[str, Any] = {"n": len(y), "companies": len(set(wide["_code"])), "cohorts": sorted(map(int, np.unique(cohort))),
                           "by_cohort": {str(int(c)): int((cohort == c).sum()) for c in np.unique(cohort)},
                           "methods": {name: _entry(wide[name][0], wide[name][1], y, cohort, rw) for name in names}, "against": {}}
    for name in names:
        if name in config.BASELINES:
            continue
        out["against"][name] = {b: _comparison(wide, b, name) for b in config.BASELINES}
        if name != "pool" and "pool" in wide:
            out["against"][name]["pool"] = _comparison(wide, "pool", name)
    return out


def _verdict(against: dict[str, Any], year_passes: bool) -> str:
    comparisons = list(against[b] for b in config.BASELINES)
    if any(c["year_interval"] is None for c in comparisons):
        return "too few years to judge"
    if year_passes and all(c["mean"] > 0 and c["company_interval"][0] > 0 for c in comparisons):
        return "better"
    rw = against["rw"]
    if rw["year_interval"][1] < 0 and rw["company_interval"][1] < 0:
        return "worse"
    return "no clear difference"


def build(table: pd.DataFrame) -> dict[str, Any]:
    scored = table[table.scored]
    cells: dict[str, dict[str, Any]] = {}
    for target in TARGETS:
        cells[target] = {}
        for h in config.HORIZONS:
            found = _cell(scored[(scored.target == target) & (scored.h == h)])
            if found is not None:
                cells[target][str(h)] = found

    # ---- the two confirmatory tests: pool against the four baselines, one year ahead, growth and margin ----
    confirmatory: dict[str, Any] = {}
    p_values: dict[str, float | None] = {}
    for target in ("G", "M"):
        against = cells[target].get("1", {}).get("against", {}).get(config.PRIMARY)
        if against is None or any(against[b]["year_p"] is None for b in config.BASELINES):
            p_values[target] = None
        else:
            # A target's p-value is the largest of its four; a mean on the wrong side can never pass.
            p_values[target] = max(1.0 if against[b]["mean"] <= 0 else against[b]["year_p"] for b in config.BASELINES)
    judged = [t for t in ("G", "M") if p_values[t] is not None]
    passes = dict(zip(judged, scores.holm([float(p_values[t] or 0.0) for t in judged]))) if judged else {}
    for target in ("G", "M"):
        against = cells[target].get("1", {}).get("against", {}).get(config.PRIMARY)
        verdict = "too few years to judge" if against is None else _verdict(against, passes.get(target, False))
        confirmatory[target] = {"p": p_values[target], "passes_holm": bool(passes.get(target, False)), "verdict": verdict}

    # ---- every other comparison is exploratory: a verdict in the same words, uncorrected, never a claim ----
    for target in cells:
        for step, cell in cells[target].items():
            cell["verdicts"] = {}
            for name, against in cell["against"].items():
                if name == config.PRIMARY and step == "1" and target in confirmatory:
                    cell["verdicts"][name] = confirmatory[target]["verdict"]
                elif all(against[b]["year_p"] is not None for b in config.BASELINES):
                    # The same arithmetic, in other words: only the two registered tests may say "better" or "worse".
                    said = _verdict(against, all(against[b]["year_p"] <= 1 - config.CONFIDENCE and against[b]["mean"] > 0
                                                 for b in config.BASELINES))
                    cell["verdicts"][name] = EXPLORATORY.get(said, said)
                else:
                    cell["verdicts"][name] = "too few years to judge"

    # ---- what ships (section 6), and whether its range may be shown ----
    ships: dict[str, Any] = {}
    for target in TARGETS:
        ships[target] = {}
        judge = "M" if target == "P" else target          # profit is margin times growth: it ships pool only if both do
        kept = confirmatory.get(judge, {}).get("verdict") == "better" and (target != "P" or confirmatory["G"]["verdict"] == "better")
        for step, cell in cells[target].items():
            method = config.PRIMARY if kept else "simple"
            coverage = cell["methods"][method]["cov80"]
            lo, hi = config.SHOW_RANGE_BETWEEN
            ships[target][step] = {"method": method, "kept": bool(kept), "cov80": coverage, "show_range": bool(lo <= coverage <= hi)}

    return {"targets": cells, "confirmatory": confirmatory, "ships": ships, "robustness": robustness(table), "counts": counts(table)}


def robustness(table: pd.DataFrame) -> dict[str, Any]:
    """Pool against the baselines one year ahead, with the outcome read other ways (section 2). Exploratory."""
    out: dict[str, Any] = {}
    ranged = table[(table.method != "") & table["q50"].notna() & table.method.isin(LAYERED)]
    main = table[table.scored & table.method.isin(LAYERED)]
    variants: dict[str, tuple[pd.DataFrame, str]] = {
        "as registered": (main, "truth"),
        "year t as known at the origin": (ranged[ranged.truth_origin.notna()], "truth_origin"),
        "against the latest figures": (ranged[ranged.truth_latest.notna()], "truth_latest"),
        "with the 2021 Japanese-GAAP pairs": (ranged[ranged.truth_asbj29.notna()], "truth_asbj29"),
        "without cohort 2020": (main[main.target_cohort != 2020], "truth"),
        "without pairs across a first IFRS 15 year": (main[~main.ifrs15], "truth"),
    }
    for target in ("G", "M"):
        rows = main[(main.target == target) & (main.h == 1) & (main.method == "rw")]
        if len(rows):
            limit = np.quantile(np.abs(rows.truth.to_numpy(dtype=float)), 1 - config.TRIM_SHARE)
            keep = set(zip(rows.origin[np.abs(rows.truth) <= limit], rows.code[np.abs(rows.truth) <= limit]))
            index = pd.MultiIndex.from_frame(main[["origin", "code"]])
            variants[f"largest 1% of outcomes left out ({target})"] = (main[index.isin(keep)], "truth")
    for label, (rows, truth) in variants.items():
        out[label] = {}
        for target in ("G", "M"):
            if label.endswith(")") and not label.endswith(f"({target})"):
                continue
            group = rows[(rows.target == target) & (rows.h == 1)]
            # the same rule for a thin cohort as in the main table
            sizes = group[group.method == "rw"].groupby("target_cohort").size()
            group = group[group.target_cohort.isin(sizes[sizes >= config.MIN_COHORT_CELLS].index)]
            cell = _cell(group, truth) if len(group) else None
            if cell is None or config.PRIMARY not in cell["against"]:
                continue
            out[label][target] = {"n": cell["n"], "cohorts": len(cell["cohorts"]),
                                  "pool_skill": cell["methods"][config.PRIMARY]["skill"],
                                  "cov80_pool": cell["methods"][config.PRIMARY]["cov80"],
                                  "against": {b: {k: cell["against"][config.PRIMARY][b][k] for k in
                                                  ("skill", "year_interval_skill", "company_interval_skill", "wins")}
                                              for b in config.BASELINES}}
    return out


def counts(table: pd.DataFrame) -> dict[str, Any]:
    """Everything that was and was not forecast or scored, and why: nothing is dropped silently."""
    one = table[table.method.isin(["", "rw"])]
    out: dict[str, Any] = {"companies": int(table.code.nunique()), "filing_days": int(table.origin.nunique()), "by_target": {}}
    for (target, h), group in one.groupby(["target", "h"]):
        made = group[group.status == "ok"]
        out["by_target"][f"{target}{h}"] = {
            "origins": int(len(group)),
            "no_forecast": {str(k): int(v) for k, v in group[group.status != "ok"].status.value_counts().sort_index().items()},
            "forecast_made": int(len(made)),
            "truth": {str(k): int(v) for k, v in made.truth_status.value_counts().sort_index().items()},
            "no_range_yet": int((made.truth.notna() & made["q50"].isna()).sum()),
            "thin_cohort": int((made.truth.notna() & made["q50"].notna() & ~made.scored).sum()),
            "scored": int(made.scored.sum()),
            "scored_across_first_ifrs15_year": int((made.scored & made.ifrs15).sum()),
            "scored_touching_a_suspect_period": int((made.scored & made.suspect).sum()),
        }
    return out


def record(table: pd.DataFrame, ships: dict[str, Any]) -> dict[str, Any]:
    """How ranges made the same way did, for the page: by sector and for all companies (data/forecasts.json)."""
    names = {"G": "revenue", "M": "operating_margin", "P": "operating_income"}
    out: dict[str, Any] = {}
    scored = table[table.scored]
    for target, label in names.items():
        for h_text, shipped in ships.get(target, {}).items():
            group = scored[(scored.target == target) & (scored.h == int(h_text))]
            mine = group[group.method == shipped["method"]].sort_values(["origin", "code"])
            base = group[group.method == "rw"].sort_values(["origin", "code"])
            if not len(mine):
                continue
            for sector in ["all", *sorted(mine.sector.unique())]:
                pick = np.ones(len(mine), dtype=bool) if sector == "all" else (mine.sector == sector).to_numpy()
                if not pick.any():
                    continue
                truth = mine.truth.to_numpy(dtype=float)[pick]
                quantiles = mine[QCOLS].to_numpy(dtype=float)[pick]
                point, naive = mine.point.to_numpy(dtype=float)[pick], base.point.to_numpy(dtype=float)[pick]
                if target == "G":       # as a share of the sales that came: |forecast / actual - 1|
                    miss, naive_miss = np.abs(np.exp(point - truth) - 1), np.abs(np.exp(naive - truth) - 1)
                else:                   # in points of margin; for profit, as a share of the base year's sales
                    miss, naive_miss = np.abs(point - truth), np.abs(naive - truth)
                out.setdefault(sector, {}).setdefault(label, {})[h_text] = {
                    "method": shipped["method"], "n": int(pick.sum()), "companies": int(mine.code[pick].nunique()),
                    "years": int(mine.target_cohort[pick].nunique()), "inside": int(scores.covered(quantiles, truth, 0.8).sum()),
                    "miss": float(miss.mean()), "baseline": "rw", "baseline_miss": float(naive_miss.mean())}
    return out
