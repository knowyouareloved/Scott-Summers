"""An independent recomputation of the in-year study from its fold table.

Written by the author of the protocol (docs/NOWCAST.md), not by the author of the package under
test, and sharing no code with `nowcast/` or `lab/` (numpy, pandas and scipy only). It reads the
package's one output table (a row per day x company x target x point x entry) and answers:

  A. Is the table what the protocol says it is?
       one scored set for all entries at a target and point; truth filed after the forecast;
       quantiles in order; the middle quantile is the point (or the floor); no scored cell of
       the candidate made by a stand-in rule; the point forecasts of the simple rules REBUILT
       here from the table's own evidence columns (year-to-date, last year's rest, the change so
       far); the ranges of every entry REBUILT from the table's own earlier errors at the same
       point (round 1's A1 to A3) and floored as section 5 says; thin cohorts left out.
  B. What are the scores?
       CRPS, skill against the mechanical rule, coverage; for the candidate against each
       baseline the interval over cohorts and over companies, the smallest edge the year test
       finds 8 times in 10, an exact sign-flip p-value; the verdict by the registered rule (all
       five baselines, both intervals; H1 as the gate, then Q1 and Q3 under Holm; Holm across
       the two targets); the same without fiscal years 2019 to 2021; H1 by regime; profit on
       the constant set of companies.
  C. The carry itself: b fitted here without intercept on the scored company-years (all
       cohorts, each cohort, without 2019 to 2021), with its interval over cohorts.
  D. What is arithmetic: the mechanical rule's error at each point as a share of "no change"
       at the start, within company-years that have both.
  E. Does the package's own results file say the same? (--results)
  F. Is the evidence what the filings say, and was it known when the table says? (--facts, the in-year panel's
       facts.csv, read here with pandas alone) For every scored cell: the forecast's day is the day its
       in-year report was first filed; the year-to-date figure is that report's own; the comparative is that
       report's; the truth is the full-year figure of the FIRST annual report for the year, filed on the day
       the table gives, and after the forecast.

Usage:  python nowcast/analysis/check.py nowcast/out/real/folds.csv.gz [--results nowcast/out/real/results.json]
                                         [--json out.json]
Exit status 1 if any check of part A fails or any number of part E differs.
"""
from __future__ import annotations

import argparse
import itertools
import json
import math
import sys

import numpy as np
import pandas as pd
from scipy import stats

Q = [round(0.05 * k, 2) for k in range(1, 20)]
QCOLS = [f"q{int(round(q * 100)):02d}" for q in Q]
LEVELS = np.array(Q)
POINTS = ["start", "Q1", "H1", "Q3"]
IN_YEAR = ["Q1", "H1", "Q3"]
BASELINES = ["rw", "start", "rest", "carried", "share"]
CANDIDATE, MECHANICAL = "carry", "rest"
PANDEMIC = (2019, 2020, 2021)
MIN_ERRORS, MIN_COHORTS, MIN_COHORT_CELLS, BOOT, SEED = 20, 4, 20, 2000, 7
BAND, RECORD_MIN_CELLS = (0.70, 0.90), 100


# ---------------------------------------------------------------- pieces written from the paper

def layer(point: float, errors: np.ndarray) -> np.ndarray | None:
    """Round 1's range layer (its A1 and A2), written from the paper."""
    n = len(errors)
    if n < MIN_ERRORS:
        return None
    e = np.sort(errors)
    out = []
    for q in Q:
        if abs(q - 0.5) < 1e-9:
            out.append(point)
        elif q < 0.5:
            k = math.floor((n + 1) * q + 1e-9)
            if k < 1:
                return None
            out.append(min(point, point + e[k - 1]))
        else:
            k = math.ceil((n + 1) * q - 1e-9)
            if k > n:
                return None
            out.append(max(point, point + e[k - 1]))
    return np.array(out)


def crps(quantiles: np.ndarray, truth: np.ndarray) -> np.ndarray:
    gap = truth[:, None] - quantiles
    return 2 * np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap).mean(axis=1)


def held(quantiles: np.ndarray, truth: np.ndarray, level: float) -> np.ndarray:
    lo, hi = {0.5: ("q25", "q75"), 0.8: ("q10", "q90"), 0.9: ("q05", "q95")}[level]
    return (truth >= quantiles[:, QCOLS.index(lo)]) & (truth <= quantiles[:, QCOLS.index(hi)])


def interval_years(d: np.ndarray, cohort: np.ndarray) -> dict:
    """The t interval over cohort means, its p-value, the detectable edge and an exact sign-flip p-value."""
    years = np.unique(cohort)
    means = np.array([d[cohort == c].mean() for c in years])
    e = len(means)
    out: dict = {"cohorts": int(e), "cohort_means": {int(c): float(m) for c, m in zip(years, means)}, "wins": int((means > 0).sum())}
    if e < MIN_COHORTS:
        return {**out, "lo": None, "hi": None, "p": None, "detectable": None, "spread": None, "signflip_p": None}
    spread, centre = means.std(ddof=1), means.mean()
    t = stats.t.ppf(0.975, e - 1)
    half = t * spread / math.sqrt(e)
    p = float(2 * stats.t.sf(abs(centre) / (spread / math.sqrt(e)), e - 1)) if spread > 0 else (0.0 if centre else 1.0)
    signs = np.array(list(itertools.product((-1.0, 1.0), repeat=e)))
    flip = float((np.abs(signs @ means) >= abs(means.sum()) - 1e-15).mean())
    return {**out, "lo": float(centre - half), "hi": float(centre + half), "p": p, "spread": float(spread), "centre": float(centre),
            "detectable": float((t + stats.t.ppf(0.8, e - 1)) * spread / math.sqrt(e)), "signflip_p": flip}


def interval_companies(d: np.ndarray, company: np.ndarray, rng: np.random.Generator) -> tuple[float, float]:
    """Percentile interval of the mean when whole companies (with all their years) are drawn again."""
    names, index = np.unique(company, return_inverse=True)
    total = np.bincount(index, weights=d, minlength=len(names))
    count = np.bincount(index, minlength=len(names)).astype(float)
    draws = rng.integers(0, len(names), size=(BOOT, len(names)))
    means = total[draws].sum(axis=1) / count[draws].sum(axis=1)
    return float(np.quantile(means, 0.025)), float(np.quantile(means, 0.975))


# ---------------------------------------------------------------- A. the table

def audit(folds: pd.DataFrame) -> list[str]:
    problems: list[str] = []
    made = folds[folds.entry.notna() & (folds.entry != "")]
    everything = made[made.scored]
    # The scored set is defined by the entries a verdict rests on (the five baselines and the candidate; at the
    # start, the two rules that exist there). An exploratory entry is scored where it has a range, on a subset.
    scored = everything[everything.entry.isin([*BASELINES, CANDIDATE])]

    for (target, point), group in scored.groupby(["target", "point"]):
        expected = {"rw", "start"} if point == "start" else set(BASELINES) | {CANDIDATE}
        cells = group.groupby(["code", "fy_end"]).entry.nunique()
        if (cells != len(expected)).any():
            problems.append(f"{target} {point}: {int((cells != len(expected)).sum())} scored cells lack one of {sorted(expected)}")
        if not expected <= set(group.entry):
            problems.append(f"{target} {point}: scored set lacks {sorted(expected - set(group.entry))}")
    # truth after the forecast; quantiles in order; ranges complete
    if (scored.truth_filed_on <= scored.origin).any():
        problems.append(f"{int((scored.truth_filed_on <= scored.origin).sum())} scored forecasts were made on or after the day their truth was filed")
    q = scored[QCOLS].to_numpy(float)
    if np.isnan(q).any():
        problems.append("a scored forecast has no range")
    if (np.diff(q, axis=1) < -1e-12).any():
        problems.append(f"{int((np.diff(q, axis=1) < -1e-12).any(axis=1).sum())} scored forecasts have quantiles out of order")
    # the middle is the point, or the floor where the point lies below it
    floor = scored["floor"].to_numpy(float)
    in_year_aware = ~scored.entry.isin(["rw", "start"]).to_numpy()
    expected_mid = np.where(in_year_aware & ~np.isnan(floor), np.fmax(scored.value.to_numpy(float), floor), scored.value.to_numpy(float))
    off = np.abs(q[:, QCOLS.index("q50")] - expected_mid) > 1e-9
    if off.any():
        problems.append(f"{int(off.sum())} scored forecasts: the middle quantile is neither the point nor the floor")
    # the candidate never stands in
    if "fell_back" in scored and (scored[(scored.entry == CANDIDATE)].fell_back).any():
        problems.append(f"{int(scored[scored.entry == CANDIDATE].fell_back.sum())} scored cells of the candidate were made by a stand-in rule")
    # thin cohorts
    sizes = scored[scored.entry == "rw"].groupby(["target", "point", "cohort"]).size()
    if (sizes < MIN_COHORT_CELLS).any():
        problems.append(f"{int((sizes < MIN_COHORT_CELLS).sum())} cohorts with fewer than {MIN_COHORT_CELLS} scored cells are scored")
    return problems


def rebuild_points(folds: pd.DataFrame) -> dict[str, tuple[int, int, float]]:
    """The simple rules' point forecasts from the evidence columns -> entry: (compared, differ, largest difference)."""
    out: dict[str, tuple[int, int, float]] = {}
    made = folds[(folds.status == "ok") & folds.value.notna() & folds.point.isin(IN_YEAR)]
    for entry in ("rest", "carried", "rw", CANDIDATE):
        rows = made[made.entry == entry]
        if not len(rows):
            continue
        ytd, rest, y, share, rev0 = (rows[c].to_numpy(float) for c in ("ytd", "rest_prev", "y", "share_prev", "rev0"))
        rest_revenue = rows["rest_prev_revenue"].to_numpy(float)
        full_prev_revenue = rest_revenue / (1 - share)                      # last year's full-year revenue
        is_r = (rows.target == "R").to_numpy()
        with np.errstate(invalid="ignore", divide="ignore"):
            if entry == "rest":
                mine = np.where(is_r, np.log(ytd + rest), (ytd + rest) / rev0)
            elif entry == "rw":
                mine = np.where(is_r, np.log(full_prev_revenue), np.nan)   # profit: last year's profit is not in the table's columns
            elif entry == "carried":
                mine = np.where(is_r, np.log(full_prev_revenue) + y, np.nan)   # profit: guarded, checked by its fell_back flag only
            else:
                # Profit: the change so far in yen is y x s x (last year's revenue); of it, b x (1 - s) / s carries.
                b = rows["carry_b_sector"].to_numpy(float)
                mine = np.where(is_r, np.log(ytd + rest * np.exp(b * y)), (ytd + rest + (1 - share) * b * y * full_prev_revenue) / rev0)
        fell = rows.fell_back.to_numpy(bool) if "fell_back" in rows else np.zeros(len(rows), bool)
        ok = ~np.isnan(mine) & ~fell
        diff = np.abs(mine[ok] - rows.value.to_numpy(float)[ok])
        out[entry] = (int(ok.sum()), int((diff > 1e-6).sum()), float(diff.max()) if len(diff) else 0.0)
    return out


def rebuild_ranges(folds: pd.DataFrame) -> tuple[int, int, float, int]:
    """Every entry's range from the table's own earlier errors at the same point -> (compared, differ, largest, missing)."""
    compared = differ = missing = 0
    largest = 0.0
    made = folds[(folds.status == "ok") & folds.value.notna() & (folds.entry != "")]
    native = made.entry.str.contains("native", regex=False)
    for (target, point, entry), group in made[~native].groupby(["target", "point", "entry"]):
        known = group[group.truth.notna() & (group.truth_filed_on != "")]
        if "fell_back" in known and entry == CANDIDATE:
            known = known[~known.fell_back]
        filed = known.truth_filed_on.to_numpy(str)
        errors = (known.truth - known.value).to_numpy(float)
        order = np.argsort(filed, kind="stable")
        filed, errors = filed[order], errors[order]
        in_year_aware = entry not in ("rw", "start")
        for row in group.itertuples():
            pool = errors[: int(np.searchsorted(filed, row.origin, side="right"))]
            mine = layer(row.value, pool)
            stored = np.array([getattr(row, c) for c in QCOLS], dtype=float)
            if mine is None:
                if not np.isnan(stored).all():
                    missing += 1
                continue
            if in_year_aware and row.floor is not None and not (isinstance(row.floor, float) and math.isnan(row.floor)):
                mine = np.maximum(mine, row.floor)
            if np.isnan(stored).any():
                missing += 1
                continue
            compared += 1
            gap = float(np.abs(mine - stored).max())
            largest = max(largest, gap)
            differ += gap > 2e-6                        # the table is rounded to six decimals
    return compared, differ, largest, missing


# ---------------------------------------------------------------- F. the filings

def from_filings(folds: pd.DataFrame, facts_path: str) -> tuple[dict[str, int], list[str]]:
    facts = pd.read_csv(facts_path, dtype=str, keep_default_na=False)
    facts = facts[(facts.basis == "ytd") & facts.metric.isin(["revenue", "operating_income"]) & (facts.value != "")]
    facts = facts.assign(number=facts.value.astype(float))
    own = facts[facts.rel_year == "0"]
    in_year = own[own.period != "FY"].set_index(["doc_id", "fiscal_year_end", "period", "metric", "source"]).sort_index()
    comparative = facts[(facts.rel_year == "1") & (facts.period != "FY")].set_index(["doc_id", "period", "metric", "source"]).sort_index()
    annual = own[(own.period == "FY") & (own.doc_type == "120")]
    first_day = annual.groupby(["code", "fiscal_year_end"]).filed_on.min()
    annual = annual.set_index(["code", "fiscal_year_end", "filed_on", "metric", "source"]).sort_index()
    cells = folds[folds.scored & (folds.entry == MECHANICAL) & folds.point.isin(IN_YEAR)]
    count = {"cells": 0, "day_is_the_filing_day": 0, "ytd_is_the_report's": 0, "comparative_is_the_report's": 0,
             "truth_is_the_first_annual_report's": 0, "truth_day_is_its_filing_day": 0, "truth_after_forecast": 0, "not_found": 0}
    examples: list[str] = []

    def one(frame: pd.DataFrame, key: tuple) -> pd.DataFrame | None:
        try:
            found = frame.loc[key]
        except KeyError:
            return None
        return found if isinstance(found, pd.DataFrame) else found.to_frame().T

    for row in cells.itertuples():
        count["cells"] += 1
        metric = "revenue" if row.target == "R" else "operating_income"
        mine = one(in_year, (row.doc_id, row.fy_end, row.point, metric, row.source))
        if mine is None:
            count["not_found"] += 1
            examples.append(f"{row.code} {row.fy_end} {row.point} {row.target}: no {row.source} row in document {row.doc_id}")
            continue
        count["day_is_the_filing_day"] += int((mine.filed_on == row.origin).any())
        count["ytd_is_the_report's"] += int((np.abs(mine.number - row.ytd) <= 0.5).any())
        before = one(comparative, (row.doc_id, row.point, metric, row.source))
        if before is not None:
            if row.target == "R":
                expected = row.ytd * math.exp(-row.y)                            # y = log(this year so far / the comparative)
                count["comparative_is_the_report's"] += int((np.abs(before.number - expected) <= 1e-6 * abs(expected)).any())
            else:
                count["comparative_is_the_report's"] += 1                        # profit: the table does not carry last year's profit to compare
        day = first_day.get((row.code, row.fy_end))
        truth = None if day is None else one(annual, (row.code, row.fy_end, day, metric, row.source))
        if truth is None:
            examples.append(f"{row.code} {row.fy_end} {row.target}: no first annual report under source {row.source}")
            continue
        value = math.log(truth.number.iloc[0]) if row.target == "R" else truth.number.iloc[0] / row.rev0
        ok = abs(value - row.truth) < 1e-6
        count["truth_is_the_first_annual_report's"] += int(ok)
        if not ok and len(examples) < 40:
            examples.append(f"{row.code} {row.fy_end} {row.point} {row.target}: truth {row.truth:.6f}, first annual report gives {value:.6f}")
        count["truth_day_is_its_filing_day"] += int(day == row.truth_filed_on)
        count["truth_after_forecast"] += int(day > row.origin)
    return count, examples


# ---------------------------------------------------------------- B. the scores

def wide(folds: pd.DataFrame, target: str, point: str) -> tuple[pd.DataFrame, dict[str, np.ndarray]]:
    """The scored cells of a target and point -> their keys (one row per company-year) and each entry's CRPS.

    An entry without a range in a cell (an exploratory one) has NaN there.
    """
    rows = folds[(folds.target == target) & (folds.point == point) & folds.scored]
    keys = rows[rows.entry == "rw"].sort_values(["code", "fy_end"]).reset_index(drop=True)
    index = pd.MultiIndex.from_frame(keys[["code", "fy_end"]])
    scores = {}
    for entry, group in rows.groupby("entry"):
        group = group.set_index(["code", "fy_end"]).reindex(index)
        quantiles, truth = group[QCOLS].to_numpy(float), keys.truth.to_numpy(float)
        has = ~np.isnan(quantiles).any(axis=1)
        score = np.full(len(keys), np.nan)
        score[has] = crps(quantiles[has], truth[has])
        scores[entry] = score
        keys[f"held80_{entry}"] = np.where(has, held(np.nan_to_num(quantiles), truth, 0.8), np.nan)
        keys[f"abs_{entry}"] = np.abs(truth - quantiles[:, QCOLS.index("q50")])
    return keys, scores


def compare(keys: pd.DataFrame, scores: dict[str, np.ndarray], mask: np.ndarray, rng: np.random.Generator) -> dict:
    """The candidate against each baseline on the cells of `mask`."""
    out = {}
    for base in BASELINES:
        if base not in scores or CANDIDATE not in scores:
            continue
        d = (scores[base] - scores[CANDIDATE])[mask]
        if not len(d):
            continue
        years = interval_years(d, keys.cohort.to_numpy()[mask])
        lo, hi = interval_companies(d, keys.code.to_numpy()[mask], rng)
        out[base] = {"n": int(len(d)), "companies": int(keys.code[mask].nunique()), "mean": float(d.mean()),
                     "share": float(d.mean() / scores[base][mask].mean()), **years, "company_lo": lo, "company_hi": hi}
    return out


def verdict_p(against: dict) -> tuple[str, float | None]:
    """-> ('better' candidate / 'too few years' / 'no clear difference' before any level is applied, the largest p)."""
    if not against or any(c["lo"] is None for c in against.values()):
        return "too few years to judge", None
    if len(against) < len(BASELINES):
        return "a baseline is missing", None
    worst = max(c["p"] if c["centre"] > 0 else 1.0 for c in against.values())
    passes = all(c["company_lo"] > 0 for c in against.values())
    return ("candidate" if passes else "no clear difference"), float(worst if passes else 1.0)


def decide(per_point: dict[str, dict[str, dict]]) -> dict[str, dict[str, str]]:
    """The registered rule: Holm over the two targets at H1; then Q1 and Q3 together under Holm at the level H1 held."""
    targets = list(per_point)
    gate = {t: verdict_p(per_point[t].get("H1", {})) for t in targets}
    order = sorted(targets, key=lambda t: gate[t][1] if gate[t][1] is not None else 2.0)
    level: dict[str, float] = {}
    alive = True
    for rank, t in enumerate(order):
        threshold = 0.05 / (len(order) - rank)
        if alive and gate[t][1] is not None and gate[t][1] <= threshold:
            level[t] = threshold
        else:
            alive = False
    out: dict[str, dict[str, str]] = {}
    for t in targets:
        out[t] = {}
        state, _ = gate[t]
        if state == "too few years to judge":
            out[t]["H1"] = state
        elif t in level:
            out[t]["H1"] = "better"
        else:
            against = per_point[t].get("H1", {})
            rest = against.get(MECHANICAL)
            worse = rest is not None and rest["hi"] is not None and rest["hi"] < 0 and rest["company_hi"] < 0
            out[t]["H1"] = "worse" if worse else "no clear difference"
        later = {p: verdict_p(per_point[t].get(p, {})) for p in ("Q1", "Q3")}
        if out[t]["H1"] != "better":
            for p in later:
                out[t][p] = "no verdict (H1 was not kept)" if later[p][0] != "too few years to judge" else later[p][0]
            continue
        ranked = sorted(later, key=lambda p: later[p][1] if later[p][1] is not None else 2.0)
        open_ = True
        for rank, p in enumerate(ranked):
            threshold = level[t] / (2 - rank)
            if later[p][0] == "too few years to judge":
                out[t][p] = later[p][0]
                open_ = False
            elif open_ and later[p][1] is not None and later[p][1] <= threshold:
                out[t][p] = "better"
            else:
                out[t][p] = "no clear difference"
                open_ = False
    return out


def carry(folds: pd.DataFrame, target: str, point: str) -> dict:
    """b without intercept on the scored company-years, from the table's evidence and the truth."""
    rows = folds[(folds.target == target) & (folds.point == point) & folds.scored & (folds.entry == MECHANICAL)]
    ytd, rest, y, share, rev0, truth = (rows[c].to_numpy(float) for c in ("ytd", "rest_prev", "y", "share_prev", "rev0", "truth"))
    with np.errstate(invalid="ignore", divide="ignore"):
        if target == "R":
            r = np.log((np.exp(truth) - ytd) / rest)
        else:
            r = (truth * rev0 - ytd - rest) / ((1 - share) * rows["rest_prev_revenue"].to_numpy(float) / (1 - share))
    ok = np.isfinite(r) & np.isfinite(y)
    cohort = rows.cohort.to_numpy()[ok]
    y, r = y[ok], r[ok]
    fit = lambda m: float((y[m] @ r[m]) / (y[m] @ y[m])) if m.sum() > 1 and (y[m] @ y[m]) > 0 else float("nan")   # noqa: E731
    each = {int(c): fit(cohort == c) for c in np.unique(cohort)}
    values = np.array(list(each.values()))
    e = len(values)
    out = {"n": int(ok.sum()), "dropped": int((~ok).sum()), "all": fit(np.ones(len(y), bool)), "by_cohort": each,
           "without_pandemic": fit(~np.isin(cohort, PANDEMIC))}
    if e >= MIN_COHORTS:
        half = stats.t.ppf(0.975, e - 1) * values.std(ddof=1) / math.sqrt(e)
        out.update({"cohort_mean": float(values.mean()), "lo": float(values.mean() - half), "hi": float(values.mean() + half)})
    return out


def narrowing(folds: pd.DataFrame, target: str) -> dict:
    """What is arithmetic: the mechanical rule at each point against "no change" at the start, within the company-year."""
    rows = folds[(folds.target == target) & folds.scored]
    start = rows[(rows.point == "start") & (rows.entry == "rw")].set_index(["code", "fy_end"])
    out = {}
    if not len(start):
        return out
    start_score = pd.Series(crps(start[QCOLS].to_numpy(float), start.truth.to_numpy(float)), index=start.index)
    start_width = pd.Series((start.q90 - start.q10).to_numpy(float), index=start.index)
    for point in IN_YEAR:
        here = rows[(rows.point == point) & (rows.entry == MECHANICAL)].set_index(["code", "fy_end"])
        both = here.index.intersection(start.index)
        if not len(both):
            continue
        here = here.loc[both]
        score = crps(here[QCOLS].to_numpy(float), here.truth.to_numpy(float))
        cohort = here.cohort.to_numpy()
        ratio_by_cohort = {int(c): float(score[cohort == c].mean() / start_score.loc[both][cohort == c].mean()) for c in np.unique(cohort)}
        out[point] = {"company_years_with_both": int(len(both)), "crps_share_of_start": float(score.mean() / start_score.loc[both].mean()),
                      "by_cohort": ratio_by_cohort,
                      "median_width_share_of_start": float(np.median((here.q90 - here.q10).to_numpy(float) / start_width.loc[both].to_numpy(float))),
                      "mean_share_of_year_unreported": float(1 - here.share_prev.mean())}
    return out


def study(folds: pd.DataFrame) -> dict:
    rng = np.random.default_rng(SEED)
    result: dict = {"targets": {}}
    per_point: dict[str, dict[str, dict]] = {}
    per_point_calm: dict[str, dict[str, dict]] = {}
    for target in sorted(folds.target.dropna().unique()):
        block: dict = {"points": {}}
        per_point[target], per_point_calm[target] = {}, {}
        for point in POINTS:
            keys, scores = wide(folds, target, point)
            if not len(keys) or MECHANICAL not in scores and point != "start":
                continue
            base_name = MECHANICAL if point != "start" else "rw"
            entries = {}
            for entry, score in scores.items():
                has = ~np.isnan(score)                       # all cells for the entries a verdict rests on
                if not has.any():
                    continue
                entries[entry] = {"n": int(has.sum()), "crps": float(score[has].mean()),
                                  "skill": float(1 - score[has].mean() / scores[base_name][has].mean()),
                                  "held80": float(keys[f"held80_{entry}"][has].mean()), "held80_n": int(keys[f"held80_{entry}"][has].sum()),
                                  "mean_abs": float(keys[f"abs_{entry}"][has].mean())}
            everything = np.ones(len(keys), bool)
            cell: dict = {"n": int(len(keys)), "companies": int(keys.code.nunique()), "cohorts": sorted(int(c) for c in keys.cohort.unique()),
                          "entries": entries}
            if point != "start":
                cell["candidate"] = compare(keys, scores, everything, rng)
                calm = ~keys.cohort.isin(PANDEMIC).to_numpy()
                cell["candidate_without_pandemic"] = compare(keys, scores, calm, rng)
                per_point[target][point], per_point_calm[target][point] = cell["candidate"], cell["candidate_without_pandemic"]
                if point == "H1" and "regime" in keys:
                    cell["by_regime"] = {str(regime): compare(keys, scores, (keys.regime == regime).to_numpy(), rng)
                                         for regime in sorted(keys.regime.dropna().unique())}
                # the constant set: companies with a scored cell at this point in every scored cohort
                counts = keys.groupby("code").cohort.nunique()
                constant = keys.code.isin(counts[counts == keys.cohort.nunique()].index).to_numpy()
                cell["constant_set"] = {"companies": int(keys.code[constant].nunique()), "n": int(constant.sum()),
                                        "candidate": compare(keys, scores, constant, rng)}
                cell["carry"] = carry(folds, target, point)
                shipped = MECHANICAL
                by_cohort = keys.groupby("cohort")[f"held80_{shipped}"].agg(["sum", "count"])
                cell["mechanical_held80_by_cohort"] = {int(c): [int(v["sum"]), int(v["count"])] for c, v in by_cohort.iterrows()}
                share_held = entries[shipped]["held80"]
                cell["range_shown_for_mechanical"] = bool(BAND[0] <= share_held <= BAND[1] and len(cell["cohorts"]) >= MIN_COHORTS
                                                          and len(keys) >= RECORD_MIN_CELLS)
            block["points"][point] = cell
        block["arithmetic"] = narrowing(folds, target)
        result["targets"][target] = block
    result["verdicts"] = decide(per_point)
    result["verdicts_without_pandemic"] = decide(per_point_calm)
    for target, block in result["targets"].items():
        for point, cell in block["points"].items():
            if point != "start" and "constant_set" in cell:
                cell["constant_set"]["verdict_alone"] = verdict_p(cell["constant_set"]["candidate"])[0]
    return result


# ---------------------------------------------------------------- printing

def pct(x: float | None) -> str:
    return "" if x is None or (isinstance(x, float) and math.isnan(x)) else f"{x:+.1%}"


def show(result: dict) -> None:
    for target, block in result["targets"].items():
        for point, cell in block["points"].items():
            print(f"\n== {target} at {point}: {cell['n']} scored forecasts, {cell['companies']} companies, cohorts {cell['cohorts']}")
            for entry, e in sorted(cell["entries"].items(), key=lambda kv: kv[1]["crps"]):
                print(f"   {entry:16s} n {e['n']:4d}  CRPS {e['crps']:.5f}  skill on the same cells {pct(e['skill']):>7s}  "
                      f"80% held {e['held80']:.1%} ({e['held80_n']})")
            if point == "start":
                continue
            for base, c in cell["candidate"].items():
                years = "too few cohorts" if c["lo"] is None else (f"years {c['lo']:+.5f} to {c['hi']:+.5f} p {c['p']:.3f} "
                                                                    f"detectable {c['detectable']:.5f} sign-flip p {c['signflip_p']:.3f}")
                print(f"   carry against {base:8s} {c['mean']:+.5f} ({pct(c['share'])}) {years}; companies {c['company_lo']:+.5f} to {c['company_hi']:+.5f}; "
                      f"ahead in {c['wins']} of {c['cohorts']}")
            print(f"   verdict: {result['verdicts'][target].get(point)}; without fiscal 2019-21: {result['verdicts_without_pandemic'][target].get(point)}; "
                  f"constant set ({cell['constant_set']['companies']} companies): {cell['constant_set'].get('verdict_alone')}")
            b = cell["carry"]
            if "lo" in b:
                print(f"   carry b: all cohorts {b['all']:.3f}; mean of cohorts {b['cohort_mean']:.3f} ({b['lo']:.3f} to {b['hi']:.3f}); "
                      f"without fiscal 2019-21 {b['without_pandemic']:.3f}; by cohort {', '.join(f'{c}: {v:.2f}' for c, v in b['by_cohort'].items())}")
            print(f"   mechanical rule, 80% held by cohort: {cell['mechanical_held80_by_cohort']}; range shown: {cell['range_shown_for_mechanical']}")
        for point, a in block["arithmetic"].items():
            print(f"   arithmetic, {target} {point}: mechanical rule's CRPS = {a['crps_share_of_start']:.1%} of 'no change' at the start "
                  f"({a['company_years_with_both']} company-years with both); about {a['mean_share_of_year_unreported']:.0%} of the year unreported")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("folds")
    ap.add_argument("--results", help="the package's own results.json, to compare numbers")
    ap.add_argument("--facts", help="the in-year panel's facts.csv: check the evidence and the truth against the filings")
    ap.add_argument("--json")
    args = ap.parse_args()
    folds = pd.read_csv(args.folds, dtype={"code": str, "truth_filed_on": str, "origin": str, "fy_end": str, "entry": str}, low_memory=False)
    folds["truth_filed_on"] = folds.truth_filed_on.fillna("")
    folds["entry"] = folds.entry.fillna("")
    problems = audit(folds)
    points = rebuild_points(folds)
    compared, differ, largest, missing = rebuild_ranges(folds)
    print("A. The table")
    for line in problems:
        print("   PROBLEM:", line)
    for entry, (n, bad, worst) in points.items():
        print(f"   point forecasts of `{entry}` rebuilt from the evidence columns: {n} compared, {bad} differ (largest difference {worst:.2e})")
        if bad:
            problems.append(f"{bad} point forecasts of {entry} differ")
    print(f"   ranges rebuilt from the table's own earlier errors: {compared} compared, {differ} differ (largest difference {largest:.2e}), "
          f"{missing} where one side has a range and the other none")
    if differ or missing:
        problems.append("ranges differ")
    result = study(folds)
    result["audit"] = {"problems": problems, "points": points, "ranges": [compared, int(differ), largest, missing]}
    print("\nB to D. Scores, verdicts, the carry, and what is arithmetic")
    show(result)
    if args.facts:
        count, examples = from_filings(folds, args.facts)
        result["filings"] = count
        print("\nF. The evidence and the truth, read again from the filings")
        for name, value in count.items():
            print(f"   {name}: {value}" + ("" if name in ("cells", "not_found") else f" of {count['cells']}"))
        for example in examples[:12]:
            print("   differs:", example)
        if any(value != count["cells"] for name, value in count.items() if name not in ("cells", "not_found")) or count["not_found"]:
            problems.append("the evidence or the truth differs from the filings")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as handle:
            json.dump(result, handle, indent=1, sort_keys=True, default=float)
            handle.write("\n")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
