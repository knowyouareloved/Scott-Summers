"""From the table of forecasts to every number in the paper.

Input: the fold table of backtest.py. Output: one dict (written as results.json) with, per
target and information point: each entry's scores with COUNTS, every paired comparison with
its two intervals (round 1's: a Student-t interval over fiscal years and a bootstrap over
companies, `lab.scores`), the verdicts under the rules of docs/NOWCAST.md, what ships and
whether its range may be shown, the carry itself with an interval over years, how much of the
narrowing through the year is arithmetic, the sensitivity rows, and the counts of everything
that was not scored and why.

Nothing here fits or chooses anything beyond the registered rules: it only reads the table.
The paper's author recomputes the headline numbers from folds.csv.gz with separate code
(nowcast/analysis).

Rules (docs/NOWCAST.md):
* one scored set per target and point: the cells where the five baselines and `carry` all have
  a range; an exploratory entry is compared on the scored cells where it exists (its n printed);
* "better" at a point: against EACH of the five baselines the interval over fiscal years and
  the interval over companies lie above zero; a point with fewer than MIN_COHORTS scored years
  is "too few years to judge";
* across the two targets Holm on the half-year point's p-value (the largest of its five year
  p-values); within a target the half-year point is the gate, and only where `carry` is kept
  there are Q1 and Q3 tested, together under Holm at the level the target held;
* what ships at an in-year point: `carry` where it is "better", else the mechanical rule (`rest`);
  at the start point nothing new ships (the page repeats round 1's figure). A range is shown where
  the shipped entry's 80% range held 70 to 90% of at least RECORD_MIN_CELLS scored forecasts over
  at least MIN_COHORTS years.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from lab import scores

from . import config, engine
from .backtest import QCOLS

BASELINES = config.BASELINES
EXPLORATORY = ("bayes", "sharepool", "qreg", "carry+native", "bayes+native", "sharepool+native", "qreg+native")
ORDER = (*BASELINES, config.PRIMARY, *EXPLORATORY)
KEY = ["origin", "code", "fy_end"]
TRIM_SHARE = 0.01


def _wide(group: pd.DataFrame, truth: str = "truth") -> dict[str, Any]:
    """The scored forecasts of one target and point: every entry on the same rows, NaN where an entry made none."""
    reference = group[group.entry == "rw"].sort_values(KEY)
    index = pd.MultiIndex.from_frame(reference[KEY])
    wide: dict[str, Any] = {"_code": reference.code.to_numpy(), "_cohort": reference.cohort.to_numpy(dtype=int),
                            "_sector": reference.sector.to_numpy(), "_regime": reference.regime.fillna("").to_numpy(),
                            "_truth": reference[truth].to_numpy(dtype=float), "_n": len(reference)}
    for entry, rows in group.groupby("entry"):
        rows = rows.set_index(KEY).reindex(index)
        wide[str(entry)] = (rows[QCOLS].to_numpy(dtype=float), rows["value"].to_numpy(dtype=float),
                            rows["fell_back"].fillna(False).to_numpy(dtype=bool))
    return wide


def _entry(wide: dict[str, Any], name: str, reference: str) -> dict[str, Any] | None:
    quantiles, point, fell_back = wide[name]
    have = ~np.isnan(quantiles[:, 0])
    if not have.any():
        return None
    truth, cohort, regime = wide["_truth"][have], wide["_cohort"][have], wide["_regime"][have]
    quantiles, point = quantiles[have], point[have]
    crps = scores.crps(quantiles, truth)
    inside = scores.covered(quantiles, truth, 0.8)
    out: dict[str, Any] = {
        "n": int(have.sum()), "crps": float(crps.mean()), "mae": float(np.abs(point - truth).mean()),
        "interval80": float(scores.interval_score(quantiles, truth).mean()),
        "inside50": int(scores.covered(quantiles, truth, 0.5).sum()), "inside80": int(inside.sum()),
        "inside90": int(scores.covered(quantiles, truth, 0.9).sum()),
        "cov50": float(scores.covered(quantiles, truth, 0.5).mean()), "cov80": float(inside.mean()),
        "cov90": float(scores.covered(quantiles, truth, 0.9).mean()),
        "below": int((truth < quantiles[:, scores.RANGES[0.8][0]]).sum()), "above": int((truth > quantiles[:, scores.RANGES[0.8][1]]).sum()),
        "width80": float(np.median(quantiles[:, scores.RANGES[0.8][1]] - quantiles[:, scores.RANGES[0.8][0]])),
        "fell_back": int(fell_back[have].sum()),
        "cov80_by_cohort": {str(int(c)): [int(inside[cohort == c].sum()), int((cohort == c).sum())] for c in np.unique(cohort)},
        "cov80_by_regime": {str(r): [int(inside[regime == r].sum()), int((regime == r).sum())] for r in np.unique(regime) if r},
    }
    for label, other in (("skill", reference), ("skill_rw", "rw")):
        base = scores.crps(wide[other][0][have], truth).mean()
        out[label] = float(1 - crps.mean() / base) if base > 0 else None
    return out


def _comparison(wide: dict[str, Any], baseline: str, method: str, seed: int = config.SEED) -> dict[str, Any] | None:
    have = ~np.isnan(wide[baseline][0][:, 0]) & ~np.isnan(wide[method][0][:, 0])
    if have.sum() < 2:
        return None
    truth = wide["_truth"][have]
    b, m = scores.crps(wide[baseline][0][have], truth), scores.crps(wide[method][0][have], truth)
    c = scores.compare(b, m, wide["_code"][have], wide["_cohort"][have], seed)
    scale = float(b.mean())
    as_skill = lambda pair: None if pair is None else [pair[0] / scale, pair[1] / scale]          # noqa: E731
    return {"n": c.n, "companies": c.companies, "cohorts": c.cohorts, "mean": c.mean, "skill": c.skill,
            "cohort_means": list(c.cohort_means), "cohort_mean": float(np.mean(c.cohort_means)), "wins": c.wins,
            "year_interval": None if c.year_interval is None else list(c.year_interval), "year_p": c.year_p,
            "year_interval_skill": as_skill(c.year_interval), "company_interval": list(c.company_interval),
            "company_interval_skill": as_skill(c.company_interval), "detectable": c.detectable,
            "cohort_spread": float(np.std(c.cohort_means, ddof=1)) if c.cohorts > 1 else None,
            "sign_flip_p": sign_flip_p(list(c.cohort_means)), "cohort_keys": [int(k) for k in np.unique(wide["_cohort"][have])],
            "detectable_skill": None if c.detectable is None else c.detectable / scale}


def _cell(group: pd.DataFrame, point: str, truth: str = "truth", compare: bool = True) -> dict[str, Any] | None:
    if group.empty:
        return None
    wide = _wide(group, truth)
    reference = "rw" if point == engine.START else config.MECHANICAL
    cohort = wide["_cohort"]
    cell: dict[str, Any] = {
        "n": wide["_n"], "companies": int(len(set(wide["_code"]))), "cohorts": [int(c) for c in np.unique(cohort)],
        "by_cohort": {str(int(c)): int((cohort == c).sum()) for c in np.unique(cohort)},
        "by_regime": {str(r): int((wide["_regime"] == r).sum()) for r in np.unique(wide["_regime"]) if r},
        "reference": reference, "entries": {}, "against": {}}
    for name in ORDER:
        if name in wide:
            scored = _entry(wide, name, reference)
            if scored is not None:
                cell["entries"][name] = scored
    if not compare:
        return cell
    for name in (config.PRIMARY, *EXPLORATORY):
        if name not in cell["entries"]:
            continue
        others = BASELINES if name == config.PRIMARY else (config.MECHANICAL, "rw", config.PRIMARY)
        cell["against"][name] = {other: found for other in others if other in wide and other != name
                                 and (found := _comparison(wide, other, name)) is not None}
    return cell


def _judge(against: dict[str, Any]) -> tuple[float | None, bool]:
    """-> (the largest of the five year p-values, 1 when the candidate is behind a baseline; whether every interval
    over companies lies above zero). None with a baseline missing or too few years."""
    if len(against) < len(BASELINES) or any(c["year_p"] is None for c in against.values()):
        return None, False
    p = max(1.0 if c["cohort_mean"] <= 0 else c["year_p"] for c in against.values())
    return p, all(c["company_interval"][0] > 0 for c in against.values())


def confirm(targets: dict[str, dict[str, Any]], alpha: float = 1 - config.CONFIDENCE) -> dict[str, dict[str, Any]]:
    """The registered tests (docs/NOWCAST.md, section 6).

    Across the two targets Holm on the gate's p-values (H1): the smaller against alpha / 2, the other against alpha.
    Within a target the gate first; only if `carry` is kept there are Q1 and Q3 tested, together under Holm at the
    level the target held (the smaller of the two against half of it, then the other against the whole)."""
    out: dict[str, dict[str, Any]] = {target: {} for target in config.TARGETS}
    judged = {}
    for target in config.TARGETS:
        for point in (config.GATE, *config.AFTER_GATE):
            cell = targets.get(target, {}).get(point)
            against = {} if cell is None else cell["against"].get(config.PRIMARY, {})
            judged[(target, point)] = (*_judge(against), against)

    def verdict(target: str, point: str, level: float | None) -> dict[str, Any]:
        p, companies, against = judged[(target, point)]
        behind = against.get(config.MECHANICAL)
        worse = (behind is not None and behind["year_interval"] is not None and behind["year_interval"][1] < 0
                 and behind["company_interval"][1] < 0)
        if p is None:
            words = "too few years to judge"
        elif level is None:
            words = "no verdict: not kept at the half-year point, so this point is reported with intervals only"
        elif level > 0 and p <= level and companies:
            words = "better"
        else:
            words = "worse" if worse else "no clear difference"
        return {"p": p, "level": level if level else None, "holm_stopped_before": level == 0.0,
                "companies_above_zero": companies, "verdict": words}

    gate = {target: judged[(target, config.GATE)][0] for target in config.TARGETS}
    order = sorted(config.TARGETS, key=lambda target: (1.0 if gate[target] is None else gate[target], target))
    level: dict[str, float] = {}
    open_ = True
    for rank, target in enumerate(order):                     # Holm: step down, stop at the first that fails
        level[target] = alpha / (len(order) - rank)
        p = gate[target]
        passed = open_ and p is not None and p <= level[target]
        out[target][config.GATE] = verdict(target, config.GATE, level[target] if open_ or p is None else 0.0)
        if not passed:
            open_ = False
    for target in config.TARGETS:
        kept = out[target][config.GATE]["verdict"] == "better"
        later = sorted(config.AFTER_GATE, key=lambda point: (1.0 if judged[(target, point)][0] is None else judged[(target, point)][0],
                                                              point))
        still = kept
        for rank, point in enumerate(later):
            at = level[target] / (len(later) - rank)
            out[target][point] = verdict(target, point, (at if still else 0.0) if kept else None)
            if out[target][point]["verdict"] != "better":
                still = False
    return out


def sign_flip_p(cohort_means: list[float]) -> float | None:
    """Exact two-sided sign-flip test of the mean of the cohort means. For information only: with E cohorts its
    smallest value is 2 / 2^E."""
    values = np.asarray(cohort_means, dtype=float)
    e = len(values)
    if e < 2 or e > 16:
        return None
    signs = np.array([[1.0 if (mask >> k) & 1 else -1.0 for k in range(e)] for mask in range(2 ** e)])
    sums = np.abs(signs @ values)
    return float(np.mean(sums >= abs(values.sum()) - 1e-15))


def ships(targets: dict[str, dict[str, Any]], confirmatory: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Per target and point: the entry that ships and its record. At the start point nothing new ships: the entry
    named there is round 1's rule, held (`start`), and the page repeats round 1's own figure for it."""
    lo, hi = config.SHOW_RANGE_BETWEEN
    out: dict[str, dict[str, Any]] = {}
    for target in config.TARGETS:
        out[target] = {}
        for point in config.POINTS:
            kept = confirmatory.get(target, {}).get(point, {}).get("verdict") == "better"
            entry = "start" if point == engine.START else config.PRIMARY if kept else config.MECHANICAL
            cell = targets.get(target, {}).get(point)
            scored = None if cell is None else cell["entries"].get(entry)
            show = bool(cell is not None and scored is not None and scored["n"] >= config.RECORD_MIN_CELLS
                        and len(cell["cohorts"]) >= config.MIN_COHORTS and lo <= scored["cov80"] <= hi)
            out[target][point] = {"entry": entry, "kept": kept, "n": 0 if scored is None else scored["n"],
                                  "inside80": 0 if scored is None else scored["inside80"],
                                  "cov80": None if scored is None else scored["cov80"],
                                  "years": 0 if cell is None else len(cell["cohorts"]), "show_range": show}
    return out


def realised(table: pd.DataFrame) -> pd.DataFrame:
    """One row per scored in-year cell with the change of the rest of the year as it turned out (r), beside y."""
    rows = table[table.scored & (table.entry == "rw") & (table.point != engine.START)].copy()
    truth, ytd, rest = rows.truth.to_numpy(dtype=float), rows.ytd.to_numpy(dtype=float), rows.rest_prev.to_numpy(dtype=float)
    revenue = rows.target.to_numpy() == "R"
    with np.errstate(invalid="ignore", divide="ignore"):
        r_revenue = np.log((np.exp(np.where(revenue, truth, 0.0)) - ytd) / rest)
        r_profit = (truth * rows.rev0.to_numpy(dtype=float) - ytd - rest) / rows.rest_prev_revenue.to_numpy(dtype=float)
    rows["r"] = np.where(revenue, r_revenue, r_profit)
    return rows[np.isfinite(rows.r) & np.isfinite(rows.y)]


def _slope(rows: pd.DataFrame) -> float | None:
    y, r = rows.y.to_numpy(dtype=float), rows.r.to_numpy(dtype=float)
    return float(y @ r) / float(y @ y) if len(y) and float(y @ y) > 0 else None


def _line(y: np.ndarray, r: np.ndarray) -> dict[str, float] | None:
    """Exploratory, beside the registered carry: the slope of r on y WITH an intercept, and the intercept. The registered
    carry has none, so a change every company shares every year counts as carry; this line says how much of it is that."""
    if len(y) < 3 or not float(np.var(y)) > 0:
        return None
    slope = float(np.cov(y, r, ddof=0)[0, 1] / np.var(y))
    return {"slope": slope, "intercept": float(np.mean(r) - slope * np.mean(y)), "mean_y": float(np.mean(y)), "sd_y": float(np.std(y))}


def carry(table: pd.DataFrame) -> dict[str, dict[str, Any]]:
    """How much of the change so far carried into the rest of the year: per target and point, the slope through the
    origin of the realised r on y in each scored fiscal year, their mean and a Student-t interval over years; and the
    model's own estimate on the last day it was fitted."""
    out: dict[str, dict[str, Any]] = {target: {} for target in config.TARGETS}
    done = realised(table)
    for (target, point), rows in done.groupby(["target", "point"]):
        slopes = {}
        for cohort, year in rows.groupby("cohort"):
            y, r = year.y.to_numpy(dtype=float), year.r.to_numpy(dtype=float)
            if len(y) >= config.MIN_COHORT_CELLS and float(y @ y) > 0:
                slopes[str(int(cohort))] = float(y @ r) / float(y @ y)
        values = np.array(list(slopes.values()))
        interval = None
        if len(values) >= config.MIN_COHORTS:
            half = stats.t.ppf(0.5 + config.CONFIDENCE / 2, len(values) - 1) * values.std(ddof=1) / math.sqrt(len(values))
            interval = [float(values.mean() - half), float(values.mean() + half)]
        y, r = rows.y.to_numpy(dtype=float), rows.r.to_numpy(dtype=float)
        fitted = table[(table.target == target) & (table.point == point) & (table.entry == "rw") & table.carry_b.notna()]
        last = None if fitted.empty else fitted.sort_values(["origin", "code"]).iloc[-1]
        out[str(target)][str(point)] = {
            "n": int(len(rows)), "by_cohort": slopes, "mean_of_years": float(values.mean()) if len(values) else None,
            "year_interval": interval, "pooled": float(y @ r) / float(y @ y) if float(y @ y) > 0 else None,
            "pooled_without_FY2019_to_FY2021": _slope(rows[~rows.cohort.isin(config.PANDEMIC_COHORTS)]),
            "about_the_average_change": _line(y, r),
            "winsorised_rows_most_in_any_fit": None if fitted.empty else int(fitted.carry_winsorised.max()),
            "fits_with_a_winsorised_row": None if fitted.empty else int(fitted.drop_duplicates(["origin"]).carry_winsorised.gt(0).sum()),
            "model_last": None if last is None else {"origin": str(last.origin), "b": float(last.carry_b), "se": float(last.carry_se),
                                                      "tau": float(last.carry_tau), "rows": int(last.carry_n),
                                                      "winsorised_rows": int(last.carry_winsorised)}}
    return out


def narrowing(table: pd.DataFrame) -> dict[str, dict[str, Any]]:
    """Arithmetic, not skill: the mechanical rule's CRPS and range width at each point, on the company-years that
    are scored at every point compared (so the sets are the same), as a share of the start-of-year figure."""
    out: dict[str, dict[str, Any]] = {}
    for target in config.TARGETS:
        rows = table[table.scored & (table.target == target) & table.entry.isin((config.MECHANICAL, config.PRIMARY, "rw"))]
        flagged = set(map(tuple, table[table.two_truths][["code", "fy_end"]].to_numpy()))     # Part I-A, D1: out of across-point statements
        rows = rows[[tuple(key) not in flagged for key in rows[["code", "fy_end"]].to_numpy()]]
        out[target] = {}
        for label, points in (("all_four", config.POINTS), ("start_and_H1", ("start", "H1"))):
            have = [set(map(tuple, rows[(rows.point == p) & (rows.entry == "rw")][["code", "fy_end"]].to_numpy())) for p in points]
            both = set.intersection(*have) if have else set()
            block: dict[str, Any] = {"company_years": len(both), "points": {}}
            keys = pd.MultiIndex.from_tuples(sorted(both), names=["code", "fy_end"]) if both else None
            for point in points:
                block["points"][point] = {}
                for entry in (config.MECHANICAL, config.PRIMARY):
                    if keys is None:
                        continue
                    # before any report the mechanical rule and the candidate ARE "no change": nothing is reported yet
                    part = rows[(rows.point == point) & (rows.entry == ("rw" if point == engine.START else entry))].set_index(["code", "fy_end"])
                    part = part[part.index.isin(keys)]
                    quantiles, truth = part[QCOLS].to_numpy(dtype=float), part.truth.to_numpy(dtype=float)
                    if len(part) == 0 or np.isnan(quantiles).any():
                        continue
                    block["points"][point][entry] = {"n": int(len(part)), "crps": float(scores.crps(quantiles, truth).mean()),
                                                     "width80": float(np.median(part.q90 - part.q10)),
                                                     "inside80": int(scores.covered(quantiles, truth).sum())}
            first = block["points"].get(points[0], {}).get(config.MECHANICAL)
            for point in points:
                for scored in block["points"][point].values():
                    scored["crps_share_of_start"] = scored["crps"] / first["crps"] if first and first["crps"] > 0 else None
                    scored["width_share_of_start"] = scored["width80"] / first["width80"] if first and first["width80"] > 0 else None
            out[target][label] = block
    return out


def funnel(table: pd.DataFrame) -> dict[str, dict[str, dict[str, int]]]:
    """What became of every information point: no forecast and why, forecast, outcome missing and why, scored."""
    out: dict[str, dict[str, dict[str, int]]] = {}
    cells = table[table.entry.isin(("", "rw"))]
    has_carry = set(map(tuple, table[table.entry == config.PRIMARY][["target", "point", *KEY]].to_numpy()))
    for (target, point), rows in cells.groupby(["target", "point"], sort=False):
        counts: dict[str, int] = {"information_points": int(len(rows))}
        for status, n in rows[rows.status != "ok"].status.value_counts().sort_index().items():
            counts[f"no_forecast:{status}"] = int(n)
        made = rows[rows.status == "ok"]
        counts["forecast_made"] = int(len(made))
        for status, n in made[made.truth_status != "ok"].truth_status.value_counts().sort_index().items():
            counts[f"outcome:{status}"] = int(n)
        with_truth = made[made.truth_status == "ok"]
        fitted = np.array([(target, point, *key) in has_carry for key in with_truth[KEY].itertuples(index=False, name=None)], dtype=bool)
        if point != engine.START:
            counts["carry_not_fitted_yet"] = int((~fitted).sum())
        counts["scored"] = int(with_truth.scored.sum())
        required = engine.REQUIRED_AT_START if point == engine.START else engine.REQUIRED
        ranged = table[(table.target == target) & (table.point == point) & table.entry.isin(required) & table.q10.notna()]
        complete = ranged.groupby(KEY).entry.nunique()
        has_ranges = np.array([complete.get(key, 0) == len(required) for key in with_truth[KEY].itertuples(index=False, name=None)], dtype=bool)
        counts["not_scored:a_range_has_fewer_than_20_past_errors"] = int((~has_ranges & (fitted | (point == engine.START))).sum())
        counts["not_scored:fiscal_year_with_fewer_than_20_cells"] = int((has_ranges & ~with_truth.scored.to_numpy()).sum())
        counts["restated_comparative"] = int(with_truth[with_truth.scored].restated.sum())
        counts["two_truths"] = int(with_truth[with_truth.scored].two_truths.sum())
        behind = table[(table.target == target) & (table.point == point) & (table.entry == "start") & table.scored]
        counts["start_is_no_change:round_1_made_no_forecast"] = int(behind.fell_back.sum())
        counts["source:summary_table"] = int((with_truth[with_truth.scored].source == "summary").sum())
        out.setdefault(str(target), {})[str(point)] = counts
    return out


def sensitivity(table: pd.DataFrame) -> dict[str, dict[str, Any]]:
    """`carry` against the mechanical rule under other readings; never a verdict."""
    out: dict[str, dict[str, Any]] = {}
    for target in config.TARGETS:
        out[target] = {}
        for point in config.IN_YEAR:
            rows = table[(table.target == target) & (table.point == point)]
            scored = rows[rows.scored]
            constant = scored.groupby("code").cohort.nunique() == scored.cohort.nunique()
            readings: dict[str, pd.DataFrame] = {
                "as_registered": scored, "without_FY2019_to_FY2021": scored[~scored.cohort.isin(config.PANDEMIC_COHORTS)],
                "without_restated_comparatives": scored[~scored.restated],
                "constant_set_of_companies": scored[scored.code.isin(constant[constant].index)]}
            for regime in ("quarterly", "half_year"):
                if point == config.GATE:
                    readings[f"{regime}_reports_only"] = scored[scored.regime == regime]
            if target == "R":
                extra = rows[rows.truth_status.astype(str).str.startswith("excluded_") & rows.truth_sensitivity.notna()].copy()
                extra["truth"] = extra["truth_sensitivity"]
                readings["with_years_left_out_by_date"] = pd.concat([scored, extra])
            if len(scored):
                rest = scored[scored.entry == config.MECHANICAL]
                size = np.abs(rest.truth - rest.value)
                cut = size.quantile(1 - TRIM_SHARE)
                keep = set(map(tuple, rest[size <= cut][KEY].to_numpy()))
                readings["largest_1pct_left_out"] = scored[[tuple(k) in keep for k in scored[KEY].to_numpy()]]
            block = {}
            for name, part in readings.items():
                if part.empty or not {config.MECHANICAL, config.PRIMARY} <= set(part.entry):
                    continue
                wide = _wide(part)
                found = _comparison(wide, config.MECHANICAL, config.PRIMARY)
                if found is not None:
                    block[name] = {key: found[key] for key in ("n", "companies", "cohorts", "skill", "mean", "cohort_mean", "year_interval",
                                                               "year_interval_skill", "year_p", "company_interval", "wins")}
            out[target][point] = block
    return out


def record(table: pd.DataFrame, shipped: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """For the pages: per group ("all", then each sector), target and point, the record of the entry that ships there and
    of the mechanical rule beside it, as COUNTS. Computed from the same quantiles the pages print."""
    out: dict[str, Any] = {}
    scored = table[table.scored]
    for group, rows in [("all", scored), *sorted(scored.groupby("sector"))]:
        block: dict[str, Any] = {}
        for target in config.TARGETS:
            block[target] = {}
            for point in config.POINTS:
                entry = shipped[target][point]["entry"]
                part = rows[(rows.target == target) & (rows.point == point)]
                beside = "rw" if point == engine.START else config.MECHANICAL
                block[target][point] = {"rule": entry, **_counts(part[part.entry == entry]),
                                        "baseline": {"rule": beside, **_counts(part[part.entry == beside])}}
        out[str(group)] = block
    return out


def _counts(part: pd.DataFrame) -> dict[str, Any]:
    part = part[part.q10.notna()]
    if part.empty:
        return {"n": 0, "inside": 0, "companies": 0, "years": 0, "by_regime": {}, "miss": None, "width": None}
    quantiles, truth = part[QCOLS].to_numpy(dtype=float), part.truth.to_numpy(dtype=float)
    inside = scores.covered(quantiles, truth, 0.8)
    regime = part.regime.fillna("").to_numpy()
    return {"n": int(len(part)), "inside": int(inside.sum()), "companies": int(part.code.nunique()), "years": int(part.cohort.nunique()),
            "by_regime": {str(r): {"n": int((regime == r).sum()), "inside": int(inside[regime == r].sum())} for r in np.unique(regime) if r},
            "miss": float(np.abs(part.q50.to_numpy(dtype=float) - truth).mean()), "width": float(np.median(part.q90 - part.q10))}


def build(table: pd.DataFrame) -> dict[str, Any]:
    targets: dict[str, dict[str, Any]] = {}
    scored = table[table.scored]
    for target in config.TARGETS:
        targets[target] = {}
        for point in config.POINTS:
            cell = _cell(scored[(scored.target == target) & (scored.point == point)], point)
            if cell is not None:
                targets[target][point] = cell
    confirmatory = confirm(targets)
    shipped = ships(targets, confirmatory)
    return {"targets": targets, "confirmatory": confirmatory, "ships": shipped, "carry": carry(table), "narrowing": narrowing(table),
            "funnel": funnel(table), "sensitivity": sensitivity(table), "record": record(table, shipped)}
