"""An independent recomputation of the study's numbers from the folds table.

Written by the reviewer of the study, not by its author, and sharing no code with `lab/`
(numpy, pandas and scipy only). It answers three questions:

  A. Is the table what the protocol says it is?  (docs/RESEARCH.md sections 3, 5, 6; Part I-A)
     one scored set for all methods; truth filed after the forecast; quantiles in order;
     the middle quantile is the point; and the ranges of every layered method REBUILT here
     from the table's own earlier errors (A1, A2, A3) equal the stored ones; the nested
     choice among the simple rules rebuilt the same way (A4); thin cohorts left out (A8).
  B. What are the scores?  CRPS, skill, coverage, the year interval and the company
     interval of every comparison, Holm over the two confirmatory tests, the verdict and
     the smallest edge the year test could have found.
  D. Does the lab's own results.json say the same?  (--results)
  C. Is the truth what the filings say?  (needs facts.csv) Growth into each target year,
     recomputed with pandas from the first annual report's five-year table.

Usage:  python lab/analysis/check.py lab/out/folds.csv [--facts data/history/facts.csv] [--json out.json]
        [--drop-cohort 2020]
Exit status 1 if any check of part A fails.
"""
from __future__ import annotations

import argparse
import json
import math
import sys

import numpy as np
import pandas as pd
from scipy import stats

Q = [round(0.05 * k, 2) for k in range(1, 20)]
QCOLS = [f"q{int(round(q * 100)):02d}" for q in Q]
BASELINES = ["rw", "last", "own", "sector"]
LAYERED = ["rw", "last", "own", "sector", "pool", "qreg", "fade"]
MIN_ERRORS, MIN_COHORTS, MIN_COHORT_CELLS, BOOT, SEED = 20, 4, 20, 2000, 7


def layer(point: float, errors: np.ndarray) -> np.ndarray | None:
    """Part I-A, A1 and A2, written from the paper, not from lab/ranges.py."""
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
    levels = np.array(Q)
    return 2 * np.where(gap >= 0, levels * gap, (levels - 1) * gap).mean(axis=1)


def audit(folds: pd.DataFrame) -> list[str]:
    problems: list[str] = []
    made = folds[folds.method != ""]
    cell = ["target", "h", "origin", "code"]
    # one scored set for all methods
    mixed = made.groupby(cell).scored.nunique()
    if (mixed > 1).any():
        problems.append(f"{int((mixed > 1).sum())} cells are scored for some methods and not for others")
    scored = made[made.scored]
    if scored.truth.isna().any():
        problems.append("scored rows without a truth")
    late = scored[scored.truth_filed_on <= scored.origin]
    if len(late):
        problems.append(f"{len(late)} scored rows whose truth was filed on or before the forecast day")
    quantiles = scored[QCOLS].to_numpy(float)
    if np.isnan(quantiles).any():
        problems.append("scored rows with missing quantiles")
    if (np.diff(quantiles, axis=1) < -1e-12).any():
        problems.append("quantiles out of order")
    layered = scored[scored.method.isin(LAYERED + ["simple", "pool+sector", "pool+adapt"])]
    off = np.abs(layered.q50 - layered.point) > 1e-12
    if off.any():
        problems.append(f"{int(off.sum())} layered rows whose middle quantile is not the point")
    thin = scored[scored.method == "rw"].groupby(["target", "h", "target_cohort"]).size()
    if (thin < MIN_COHORT_CELLS).any():
        problems.append("a scored cohort has fewer than 20 forecasts (A8)")
    # rebuild every layered method's range from the table's own earlier errors
    checked = worst = 0
    for (target, h, method), rows in made[made.method.isin(LAYERED)].groupby(["target", "h", "method"]):
        known = rows[rows.truth.notna()].sort_values("truth_filed_on")
        filed = known.truth_filed_on.to_numpy()
        errors = (known.truth - known.point).to_numpy(float)
        for row in rows.itertuples():
            pool = errors[: int(np.searchsorted(filed, row.origin, side="right"))]
            mine = layer(row.point, pool)
            stored = np.array([getattr(row, c) for c in QCOLS], dtype=float)
            if mine is None:
                if not np.isnan(stored).all():
                    problems.append(f"{target}({h}) {method} {row.code} {row.origin}: a range from fewer than 20 errors")
                if row.scored:
                    problems.append(f"{target}({h}) {method} {row.code} {row.origin}: scored without a range")
                continue
            checked += 1
            if int(row.n_errors) != len(pool):
                problems.append(f"{target}({h}) {method} {row.code} {row.origin}: n_errors {row.n_errors}, rebuilt {len(pool)}")
            gap = float(np.nanmax(np.abs(mine - stored))) if not np.isnan(stored).all() else float("inf")
            worst = max(worst, gap)
            if gap > 1e-6:                                     # the table is written to 10 significant digits
                problems.append(f"{target}({h}) {method} {row.code} {row.origin}: range differs from the rebuilt one by {gap:.3g}")
    print(f"A. ranges rebuilt from earlier errors: {checked} forecasts, largest difference {worst:.2e}")
    # the nested choice among the simple rules
    wrong = total = 0
    for (target, h), rows in made.groupby(["target", "h"]):
        base = rows[rows.method.isin(BASELINES) & rows.truth.notna() & rows[QCOLS[0]].notna()]
        scores = pd.DataFrame({"method": base.method.to_numpy(), "filed": base.truth_filed_on.to_numpy(),
                               "crps": crps(base[QCOLS].to_numpy(float), base.truth.to_numpy(float))})
        by = {m: g.sort_values("filed") for m, g in scores.groupby("method")}
        for row in rows[rows.method == "simple"].itertuples():
            seen = {m: by[m].crps.to_numpy()[: int(np.searchsorted(by[m].filed.to_numpy(), row.origin, side="right"))]
                    if m in by else np.array([]) for m in BASELINES}
            chosen = "rw"
            if all(len(seen[m]) >= MIN_ERRORS for m in BASELINES):
                chosen = min(BASELINES, key=lambda m: (float(seen[m].mean()), BASELINES.index(m)))
            total += 1
            wrong += chosen != row.chosen
    print(f"A. nested choice among the simple rules rebuilt: {total} forecasts, {wrong} differ")
    if wrong:
        problems.append(f"{wrong} choices of the simple rule differ from the rebuilt ones")
    return problems


def interval_years(d: np.ndarray, cohort: np.ndarray) -> dict:
    means = np.array([d[cohort == c].mean() for c in np.unique(cohort)])
    e = len(means)
    if e < MIN_COHORTS:
        return {"cohorts": e, "wins": int((means > 0).sum())}
    se = means.std(ddof=1) / math.sqrt(e)
    t = stats.t.ppf(0.975, e - 1)
    p = float(2 * stats.t.sf(abs(means.mean()) / se, e - 1)) if se > 0 else 1.0
    return {"cohorts": e, "wins": int((means > 0).sum()), "lo": means.mean() - t * se, "hi": means.mean() + t * se, "p": p,
            "detectable": (t + stats.t.ppf(0.8, e - 1)) * se, "cohort_means": means.tolist()}


def interval_companies(d: np.ndarray, company: np.ndarray, rng: np.random.Generator) -> tuple[float, float]:
    names, index = np.unique(company, return_inverse=True)
    total = np.bincount(index, weights=d)
    count = np.bincount(index).astype(float)
    draw = rng.integers(0, len(names), (BOOT, len(names)))
    means = total[draw].sum(1) / count[draw].sum(1)
    return float(np.quantile(means, 0.025)), float(np.quantile(means, 0.975))


def scores(folds: pd.DataFrame) -> dict:
    out: dict = {}
    rng = np.random.default_rng(SEED)
    scored = folds[folds.scored & (folds.method != "")]
    confirm_p = {}
    for (target, h), rows in scored.groupby(["target", "h"]):
        wide = {m: g.sort_values(["origin", "code"]) for m, g in rows.groupby("method")}
        ref = wide["rw"]
        truth = ref.truth.to_numpy(float)
        company, cohort = ref.code.to_numpy(), ref.target_cohort.to_numpy()
        loss = {m: crps(g[QCOLS].to_numpy(float), g.truth.to_numpy(float)) for m, g in wide.items() if len(g) == len(ref)}
        table = {}
        for m, g in wide.items():
            if m not in loss:
                continue
            q = g[QCOLS].to_numpy(float)
            table[m] = {"crps": float(loss[m].mean()), "skill": float(1 - loss[m].mean() / loss["rw"].mean()),
                        "mae": float(np.abs(truth - q[:, 9]).mean()),
                        "cover50": float(((truth >= q[:, 4]) & (truth <= q[:, 14])).mean()),
                        "cover80": float(((truth >= q[:, 1]) & (truth <= q[:, 17])).mean()),
                        "cover90": float(((truth >= q[:, 0]) & (truth <= q[:, 18])).mean()),
                        "inside80": int(((truth >= q[:, 1]) & (truth <= q[:, 17])).sum())}
        key = f"{target}({h})"
        out[key] = {"n": int(len(ref)), "companies": int(len(set(company))), "cohorts": sorted(int(c) for c in set(cohort)),
                    "methods": table, "pool_against": {}}
        by_cohort = {}
        for c in np.unique(cohort):
            pick = cohort == c
            q = wide["simple"][QCOLS].to_numpy(float)[pick] if "simple" in loss else None
            by_cohort[int(c)] = {"n": int(pick.sum()),
                                 **{f"crps_{m}": float(loss[m][pick].mean()) for m in ("rw", "sector", "pool", "simple") if m in loss},
                                 **({"simple_cover80": float(((truth[pick] >= q[:, 1]) & (truth[pick] <= q[:, 17])).mean())} if q is not None else {})}
        out[key]["by_cohort"] = by_cohort
        if "pool" not in loss:
            continue
        for b in BASELINES:
            d = loss[b] - loss["pool"]
            years = interval_years(d, cohort)
            lo, hi = interval_companies(d, company, rng)
            out[key]["pool_against"][b] = {"mean": float(d.mean()), "share_of_baseline": float(d.mean() / loss[b].mean()),
                                           **years, "company_lo": lo, "company_hi": hi}
        ps = [out[key]["pool_against"][b].get("p") for b in BASELINES]
        signs = [out[key]["pool_against"][b].get("lo", -1) is not None and out[key]["pool_against"][b]["mean"] > 0 for b in BASELINES]
        if h == 1 and target in ("G", "M") and all(p is not None for p in ps):
            confirm_p[target] = max(ps) if all(signs) else 1.0
    # Holm over the two confirmatory tests, then the verdict
    order = sorted(confirm_p, key=confirm_p.get)
    passes = {}
    alive = True
    for rank, target in enumerate(order):
        alive = alive and confirm_p[target] <= 0.05 / (len(order) - rank)
        passes[target] = alive
    for target in ("G", "M"):
        key = f"{target}(1)"
        if key not in out or not out[key]["pool_against"]:
            continue
        against = out[key]["pool_against"]
        if any("lo" not in a for a in against.values()):
            verdict = "too few years to judge"
        elif passes.get(target) and all(a["lo"] > 0 and a["company_lo"] > 0 for a in against.values()):
            verdict = "better"
        elif against["rw"]["hi"] < 0 and against["rw"]["company_hi"] < 0:
            verdict = "worse"
        else:
            verdict = "no clear difference"
        out[key]["confirmatory"] = {"p_largest_of_four": confirm_p.get(target), "holm_passes": passes.get(target, False),
                                    "verdict": verdict}
    return out


def show(result: dict) -> None:
    for key, block in result.items():
        print(f"\nB. {key}: {block['n']} scored forecasts, {block['companies']} companies, cohorts {block['cohorts']}")
        print("   method        CRPS     skill   MAE      50%   80%   90%")
        for m, row in sorted(block["methods"].items(), key=lambda kv: kv[1]["crps"]):
            print(f"   {m:12s} {row['crps']:.5f} {row['skill']:+7.1%} {row['mae']:.5f}  {row['cover50']:.0%}  {row['cover80']:.0%}  {row['cover90']:.0%}")
        for b, a in block["pool_against"].items():
            years = (f"years [{a['lo']:+.5f}, {a['hi']:+.5f}] p={a['p']:.3f}, detectable {a['detectable']:.5f}"
                     if "lo" in a else "years: too few")
            print(f"   pool vs {b:6s} mean {a['mean']:+.5f} ({a['share_of_baseline']:+.1%} of it); {years}; "
                  f"companies [{a['company_lo']:+.5f}, {a['company_hi']:+.5f}]; ahead in {a['wins']} of {a['cohorts']} cohorts")
        if "confirmatory" in block:
            print(f"   CONFIRMATORY: {block['confirmatory']}")


def markdown(result: dict) -> str:
    """The tables of Part II of docs/RESEARCH.md, from this recomputation."""
    lines = []
    for key, block in result.items():
        lines += ["", f"**{key}**: {block['n']} scored forecasts, {block['companies']} companies, "
                      f"{len(block['cohorts'])} cohorts (FY{block['cohorts'][0]} to FY{block['cohorts'][-1]})", "",
                  "| Method | CRPS | Skill vs no change | Mean abs. error | 50% held | 80% held | 90% held |",
                  "|---|---:|---:|---:|---:|---:|---:|"]
        for m, row in sorted(block["methods"].items(), key=lambda kv: kv[1]["crps"]):
            lines.append(f"| `{m}` | {row['crps']:.4f} | {row['skill']:+.1%} | {row['mae']:.4f} | {row['cover50']:.0%} | "
                         f"{row['cover80']:.0%} ({row['inside80']} of {block['n']}) | {row['cover90']:.0%} |")
        if block["pool_against"]:
            lines += ["", "| `pool` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | "
                          "Cohorts ahead | Smallest edge the year test finds 8 times in 10 |", "|---|---:|---:|---|---:|---|---:|---:|"]
            for b, a in block["pool_against"].items():
                years = f"{a['lo']:+.4f} to {a['hi']:+.4f}" if "lo" in a else "too few years"
                p = f"{a['p']:.2f}" if "p" in a else ""
                det = f"{a['detectable']:.4f}" if "detectable" in a else ""
                lines.append(f"| `{b}` | {a['mean']:+.4f} | {a['share_of_baseline']:+.1%} | {years} | {p} | "
                             f"{a['company_lo']:+.4f} to {a['company_hi']:+.4f} | {a['wins']} of {a['cohorts']} | {det} |")
        if "confirmatory" in block:
            c = block["confirmatory"]
            lines += ["", f"Confirmatory verdict: **{c['verdict']}** (largest of the four p-values {c['p_largest_of_four']:.2f})."]
        lines += ["", "| Cohort | n | `rw` | `sector` | `pool` | `simple` | `simple` 80% held |", "|---|---:|---:|---:|---:|---:|---:|"]
        for c, row in block["by_cohort"].items():
            lines.append(f"| FY{c} | {row['n']} | " + " | ".join(f"{row.get('crps_' + m, float('nan')):.4f}" for m in ("rw", "sector", "pool", "simple"))
                         + f" | {row.get('simple_cover80', float('nan')):.0%} |")
    return "\n".join(lines) + "\n"


def against_lab(result: dict, path: str) -> list[str]:
    """Compare this recomputation with the lab's own results.json. Bootstrap intervals use different random
    draws, so they are compared loosely (a tenth of the interval's width); everything else to 1e-6."""
    with open(path, encoding="utf-8") as handle:
        lab = json.load(handle)
    differ: list[str] = []
    compared = 0
    for key, block in result.items():
        target, h = key[0], key[2]
        theirs = lab["targets"][target][h]
        if theirs["n"] != block["n"] or theirs["companies"] != block["companies"]:
            differ.append(f"{key}: n {block['n']} / companies {block['companies']} here, {theirs['n']} / {theirs['companies']} in the lab")
        for m, row in block["methods"].items():
            other = theirs["methods"].get(m)
            if other is None:
                differ.append(f"{key} {m}: not in the lab's results")
                continue
            for mine, name in ((row["crps"], "crps"), (row["skill"], "skill")):
                compared += 1
                if name in other and abs(other[name] - mine) > 1e-6:
                    differ.append(f"{key} {m} {name}: {mine:.8f} here, {other[name]:.8f} in the lab")
        for b, a in block["pool_against"].items():
            other = theirs["against"]["pool"][b]
            pairs = [("mean", a["mean"], other["mean"], 1e-6)]
            if "lo" in a and other.get("year_interval"):
                pairs += [("year lo", a["lo"], other["year_interval"][0], 1e-6), ("year hi", a["hi"], other["year_interval"][1], 1e-6),
                          ("year p", a["p"], other["year_p"], 1e-6), ("detectable", a["detectable"], other["detectable"], 1e-6)]
            width = other["company_interval"][1] - other["company_interval"][0]
            pairs += [("company lo", a["company_lo"], other["company_interval"][0], 0.1 * width),
                      ("company hi", a["company_hi"], other["company_interval"][1], 0.1 * width)]
            for name, mine, theirs_value, tolerance in pairs:
                compared += 1
                if abs(mine - theirs_value) > tolerance:
                    differ.append(f"{key} pool vs {b} {name}: {mine:.8f} here, {theirs_value:.8f} in the lab")
        if "confirmatory" in block:
            compared += 1
            if lab["confirmatory"][target]["verdict"] != block["confirmatory"]["verdict"]:
                differ.append(f"{key} verdict: {block['confirmatory']['verdict']} here, {lab['confirmatory'][target]['verdict']} in the lab")
    print(f"\nD. against the lab's results.json: {compared} numbers compared, {len(differ)} differ")
    for line in differ[:20]:
        print("   -", line)
    return differ


def truth_from_filings(folds: pd.DataFrame, facts_path: str) -> None:
    """Growth into the target year, from the first annual report's five-year table, with pandas alone."""
    facts = pd.read_csv(facts_path, dtype={"code": str, "doc_type": str}, keep_default_na=False)
    facts = facts[(facts.metric == "revenue") & (facts.source == "summary") & (facts.doc_type == "120") & (facts.value != "")]
    facts = facts.assign(value=facts.value.astype(float), rel_year=facts.rel_year.astype(int))
    rows = folds[(folds.target == "G") & (folds.h == 1) & (folds.method == "rw") & folds.truth.notna()]
    agree = differ = absent = 0
    examples = []
    for row in rows.itertuples():
        mine = facts[(facts.code == row.code) & (facts.filed_on == row.truth_filed_on)]
        first = mine[mine.doc_fiscal_year_end == mine.doc_fiscal_year_end.max()] if len(mine) else mine
        found = None
        for (scope, standard), group in first.groupby(["scope", "standard"]):
            now, before = group[group.rel_year == 0], group[group.rel_year == 1]
            if len(now) and len(before) and before.value.iloc[0] > 0 and now.value.iloc[0] > 0:
                value = math.log(now.value.iloc[0] / before.value.iloc[0])
                if found is None or abs(value - row.truth) < abs(found - row.truth):
                    found = value
        if found is None:
            absent += 1
        elif abs(found - row.truth) < 1e-6:
            agree += 1
        else:
            differ += 1
            examples.append((row.code, row.truth_filed_on, round(row.truth, 5), round(found, 5)))
    print(f"\nC. G(1) truths recomputed from the five-year table: {agree} agree, {differ} differ, "
          f"{absent} not in the table (taken from the statements by the lab)")
    for example in examples[:10]:
        print("   differs:", example)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("folds")
    ap.add_argument("--facts")
    ap.add_argument("--json")
    ap.add_argument("--results", help="the lab's results.json, to compare with")
    ap.add_argument("--markdown", help="write the tables of the paper here")
    ap.add_argument("--drop-cohort", type=int, action="append", default=[],
                    help="leave a target cohort out of the scores (the protocol's row without FY2020)")
    args = ap.parse_args()
    folds = pd.read_csv(args.folds, dtype={"code": str}, keep_default_na=False, na_values=[""])
    folds["method"] = folds.method.fillna("")
    folds["chosen"] = folds.chosen.fillna("")
    folds["truth_filed_on"] = folds.truth_filed_on.fillna("")
    folds["scored"] = folds.scored.astype(str).str.lower().eq("true")
    problems = audit(folds)
    print("A. " + ("all checks pass" if not problems else f"{len(problems)} PROBLEMS"))
    for problem in problems[:20]:
        print("   -", problem)
    if args.drop_cohort:
        print(f"B. scores WITHOUT target cohorts {args.drop_cohort}")
        folds = folds[~folds.target_cohort.isin(args.drop_cohort)]
    result = scores(folds)
    show(result)
    if args.facts:
        truth_from_filings(folds, args.facts)
    if args.results and not args.drop_cohort:
        problems += against_lab(result, args.results)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as handle:
            json.dump(result, handle, indent=1, sort_keys=True)
    if args.markdown:
        with open(args.markdown, "w", encoding="utf-8") as handle:
            handle.write(markdown(result))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
