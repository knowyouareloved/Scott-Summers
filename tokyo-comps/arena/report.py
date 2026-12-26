"""Scores, comparisons and tables of the workshop. Nothing here is a verdict: every fiscal year had been looked at before.

The scored set of a target is study 2's (825 half-year points for revenue, 843 for operating profit), kept where every
entrant made a forecast; the count left out is printed. Scores are `lab.scores`: the CRPS over 19 quantiles, the
interval score, how often the ranges held; a comparison's interval is over fiscal years, as in study 2, and a
second one over companies.
"""
from __future__ import annotations

from dataclasses import asdict
from typing import Any, Iterable

import numpy as np
import pandas as pd

from lab import scores

from . import config
from .cases import QCOLS, Case
from .entrants import ABLATIONS, ABOUT, BASELINES, NEW, SIMPLER_FIRST, Made

AGAINST = ("rest", "share", "carry")
NOTE = ("WORKSHOP: exploratory. Every fiscal year scored here had been looked at before these models were built, so nothing in this file "
        "shows that a model is better than another. The test is the locked forecasts in arena/record.")


def common_set(made: Made) -> list[int]:
    """Positions of the scored cases every entrant (ablations included) forecast."""
    return [k for k, case in enumerate(made.cases) if case.scored and all(column[k] is not None for column in made.quantiles.values())]


def describe(q: np.ndarray, truth: np.ndarray, cohort: np.ndarray, half: np.ndarray, rest: np.ndarray) -> dict[str, Any]:
    loss, held = scores.crps(q, truth), scores.covered(q, truth, 0.8)
    lo, hi = (q[:, k] for k in scores.RANGES[0.8])
    years = [int(c) for c in np.unique(cohort)]
    by_year = {c: float(loss[cohort == c].mean() / rest[cohort == c].mean()) for c in years}
    return {"crps": float(loss.mean()), "skill": float(1 - loss.mean() / rest.mean()), "mean_yearly_ratio": float(np.mean(list(by_year.values()))),
            "yearly_ratio": by_year, "mae": float(np.abs(truth - q[:, 9]).mean()), "interval80": float(scores.interval_score(q, truth).mean()),
            "cov50": float(scores.covered(q, truth, 0.5).mean()), "cov80": float(held.mean()), "cov90": float(scores.covered(q, truth, 0.9).mean()),
            "below": int(np.sum(truth < lo)), "above": int(np.sum(truth > hi)), "above_middle": float(np.mean(truth > q[:, 9])),
            "width80": float(np.median(hi - lo)), "cov80_by_year": {c: float(held[cohort == c].mean()) for c in years},
            "worst_year_miss": float(max(abs(float(held[cohort == c].mean()) - 0.8) for c in years)),
            "mean_year_miss": float(np.mean([abs(float(held[cohort == c].mean()) - 0.8) for c in years])),
            "cov80_quarterly": float(held[~half].mean()) if np.any(~half) else None, "cov80_half_year": float(held[half].mean()) if np.any(half) else None}


def champion(entries: dict[str, dict[str, Any]]) -> str:
    """The new entrant sent against the simple rules on the record. The rule was fixed before the first table was seen: the
    lowest mean over fiscal years of CRPS / the plain sum's CRPS; within one part in a thousand, the simpler one."""
    best = min(entries[name]["mean_yearly_ratio"] for name in NEW)
    return next(name for name in SIMPLER_FIRST if entries[name]["mean_yearly_ratio"] <= best + 0.001)


def build(made: Made) -> dict[str, Any]:
    at = common_set(made)
    picked = [made.cases[k] for k in at]
    truth = np.array([c.truth for c in picked], dtype=float)
    cohort, half = np.array([c.cohort for c in picked]), np.array([c.half for c in picked])
    company = [c.code for c in picked]
    q = {name: np.array([column[k] for k in at], dtype=float) for name, column in made.quantiles.items()}
    loss = {name: scores.crps(values, truth) for name, values in q.items()}
    entries = {name: describe(values, truth, cohort, half, loss["rest"]) for name, values in q.items()}

    def compare(name: str, other: str) -> dict[str, Any]:
        found = asdict(scores.compare(loss[other], loss[name], company, cohort.tolist(), config.SEED))
        scale = float(np.mean([loss[other][cohort == c].mean() for c in np.unique(cohort)]))
        found["year_interval_skill"] = None if found["year_interval"] is None else [v / scale for v in found["year_interval"]]
        return found

    names = [name for name in q if name not in BASELINES and name not in ABLATIONS]
    out: dict[str, Any] = {
        "n": len(at), "left_out": sum(c.scored for c in made.cases) - len(at), "companies": len(set(company)),
        "by_cohort": {int(c): int(np.sum(cohort == c)) for c in np.unique(cohort)}, "entries": {k: v for k, v in entries.items() if k not in ABLATIONS},
        "against": {name: {other: compare(name, other) for other in AGAINST} for name in names},
        "champion": champion(entries), "against_equal": {name: compare(name, "equal") for name in ("pool", "online")},
        "ablation": {name: {**entries[name], "against_full": compare(name, "hier")} for name in q if name in ABLATIONS},
        "fits": made.fits, "trees": made.trees, "online": made.online,
        "weights": {name: {int(c): np.mean([made.weights[name][k] for k in at if made.cases[k].cohort == c], axis=0).tolist()
                           for c in np.unique(cohort)} for name in ("pool", "online")}}
    return out


def table(mades: Iterable[Made]) -> pd.DataFrame:
    """Every forecast of every entrant, one row each; the columns of study 2's fold table that mean the same carry the same names."""
    rows: list[dict[str, object]] = []
    for made in mades:
        inside = set(common_set(made))
        for name, column in made.quantiles.items():
            for k, (case, q) in enumerate(zip(made.cases, column)):
                if q is None or name in ABLATIONS:
                    continue
                shown = case.truth is not None and case.cohort in config.WORKSHOP       # later outcomes are not repeated here
                rows.append({"label": "workshop", "origin": case.day.isoformat(), "code": case.code, "sector": case.sector, "target": case.target,
                             "point": config.POINT, "fy_end": case.fy_end.isoformat(), "cohort": case.cohort,
                             "regime": "half_year" if case.half else "quarterly", "entrant": name, "scored": k in inside,
                             "truth": case.truth if shown else None, "truth_filed_on": case.truth_filed_on.isoformat()
                             if shown and case.truth_filed_on else "", "doc_id": case.doc_id, "scale": case.scale, "ytd": case.ytd,
                             **dict(zip(QCOLS, map(float, q)))})
    frame = pd.DataFrame(rows)
    return frame.sort_values(["target", "fy_end", "code", "origin", "entrant"], kind="stable").reset_index(drop=True)


ENTRY_COLUMNS = ("entrant", "version", "code", "fy_end", "target", "point", "known_on", "scale", "ytd", *QCOLS)


def entries_table(mades: Iterable[Made], versions: dict[str, str], from_cohort: int) -> str:
    """The forecasts for fiscal years still open, as the lock takes them (format agreed with the keeper of the record)."""
    rows: list[tuple[tuple[str, ...], str]] = []
    for made in mades:
        for name in (*BASELINES, *NEW):
            for case, q in zip(made.cases, made.quantiles[name]):
                if case.cohort < from_cohort or case.truth is not None or q is None:
                    continue
                cells = [name, versions[name], case.code, case.fy_end.isoformat(), case.target, config.POINT, case.day.isoformat(),
                         f"{case.scale:.0f}", f"{case.ytd:.0f}", *(f"{v:.6f}" for v in q)]
                rows.append(((case.target, case.fy_end.isoformat(), case.code, name), ",".join(cells)))
    return "\n".join([",".join(ENTRY_COLUMNS), *(line for _, line in sorted(rows))]) + "\n"


def seeds(first: Made, second: Made) -> dict[str, Any]:
    """The same model sampled with two seeds: how far apart its scores and its forecasts for the open years are."""
    a, b = first.quantiles["hier"], second.quantiles["hier"]
    scored = [k for k, case in enumerate(first.cases) if case.scored]
    still = [k for k, case in enumerate(first.cases) if case.truth is None and case.cohort > max(config.WORKSHOP)]
    truth = np.array([first.cases[k].truth for k in scored], dtype=float)
    out: dict[str, Any] = {"n": len(scored), "open": len(still)}
    for name, q in (("first", a), ("second", b)):
        values = np.array([q[k] for k in scored], dtype=float)
        out[name] = {"crps": float(scores.crps(values, truth).mean()), "cov80": float(scores.covered(values, truth).mean())}
    x, y = (np.array([q[k] for k in still], dtype=float) for q in (a, b))
    width = x[:, 17] - x[:, 1]
    for label, at in (("q10", 1), ("q50", 9), ("q90", 17)):
        apart = np.abs(x[:, at] - y[:, at]) / width
        out[label] = {"typical": float(np.median(apart)), "largest": float(np.max(apart))}
    return out


def seeds_tables(found: dict[str, Any]) -> str:
    lines = ["# The hierarchical model sampled twice, with two seeds", "", f"**{NOTE}**", "",
             "How far a forecast for an open year moves is given as a share of the width of its own 80% range (typical company, furthest company).", "",
             "| target | CRPS, first seed | second seed | 80% range held | lower end moved | middle | upper end |", "|---|---:|---:|---:|---:|---:|---:|"]
    for target, row in found["targets"].items():
        moved = " | ".join(f"{100 * row[q]['typical']:.1f}%, {100 * row[q]['largest']:.1f}%" for q in ("q10", "q50", "q90"))
        lines.append(f"| {NAMES[target]} | {row['first']['crps']:.5f} | {row['second']['crps']:.5f} | {100 * row['first']['cov80']:.1f}%, "
                     f"{100 * row['second']['cov80']:.1f}% | {moved} |")
    return "\n".join(lines) + "\n"


# ---------- tables a person can read ----------

NAMES = {"R": "Revenue", "O": "Operating profit"}


def _pct(value: float | None, digits: int = 1, sign: bool = True) -> str:
    return "" if value is None else f"{100 * value:{'+' if sign else ''}.{digits}f}%"


def tables(results: dict[str, Any]) -> str:
    lines = ["# The workshop" + (" (SYNTHETIC PANEL: made-up companies)" if results["synthetic"] else ""), "", f"**{NOTE}**", "",
             "CRPS: revenue in log points, operating profit in shares of last year's revenue; lower is better. 'Saved' is against the plain sum "
             "(reported so far plus last year's remaining months) on the same forecasts. 'Mean of years' gives each fiscal year one vote.", ""]
    for target, cell in results["targets"].items():
        years = ", ".join(f"FY{c}: {n}" for c, n in cell["by_cohort"].items())
        lines += [f"## {NAMES[target]}: {cell['n']} forecasts, {cell['companies']} companies ({years})", "",
                  f"Left out because an entrant had no forecast: {cell['left_out']}. Champion by the rule fixed beforehand: "
                  f"**{ABOUT[cell['champion']]['name_en']}** (`{cell['champion']}`).", "",
                  "| entrant | CRPS | saved | CRPS / plain sum's, mean of years | middle's error | interval score 80% | ranges held 50 / 80 / 90% | "
                  "80% range by fiscal year | furthest year from 80% | median width of the 80% range |",
                  "|---|---:|---:|---:|---:|---:|---:|---|---:|---:|"]
        for name, m in sorted(cell["entries"].items(), key=lambda item: item[1]["mean_yearly_ratio"]):
            kind = "" if name in BASELINES else " (new)"
            lines.append(f"| {ABOUT[name]['name_en']} `{name}`{kind} | {m['crps']:.5f} | {_pct(m['skill'])} | {m['mean_yearly_ratio']:.3f} | {m['mae']:.5f} | "
                         f"{m['interval80']:.5f} | {100 * m['cov50']:.0f} / {100 * m['cov80']:.0f} / {100 * m['cov90']:.0f}% | "
                         f"{' '.join(format(100 * v, '.0f') for v in m['cov80_by_year'].values())} | {100 * m['worst_year_miss']:.0f} points | {m['width80']:.5f} |")
        lines += ["", "Against three simple rules (the interval is over fiscal years; with seven of them, all seen before, it describes and does not decide):", "",
                  "| entrant | against | CRPS saved | 95% interval over fiscal years | 95% interval over companies, in CRPS | years ahead |", "|---|---|---:|---|---|---:|"]
        for name, against in cell["against"].items():
            for other, c in against.items():
                pair = c["year_interval_skill"]
                lines.append(f"| `{name}` | `{other}` | {_pct(c['skill'])} | {'too few years' if pair is None else _pct(pair[0]) + ' to ' + _pct(pair[1])} | "
                             f"{c['company_interval'][0]:+.5f} to {c['company_interval'][1]:+.5f} | {c['wins']} of {c['cohorts']} |")
        lines += ["", "What the weights of the two combinations looked like, mean by fiscal year (" + ", ".join(config.EXPERTS) + "):", "",
                  "| fiscal year | pool | online |", "|---|---|---|"]
        for c in cell["weights"]["pool"]:
            two = [" ".join(f"{v:.2f}" for v in cell["weights"][name][c]) for name in ("pool", "online")]
            lines.append(f"| {c} | {two[0]} | {two[1]} |")
        o = cell["online"]
        if o.get("rounds"):
            lines += ["", f"Online pool: regret after {o['rounds']:.0f} outcomes {o['regret']:.4f}, bound {o['bound']:.1f} (the delay of the outcomes makes the "
                          f"bound empty here), {o['clipped']:.0f} outcomes scaled down to the cap."]
        for name in ("pool", "online"):
            c = cell["against_equal"][name]
            lines.append(f"`{name}` against the plain mean of the same six: {_pct(c['skill'])}, ahead in {c['wins']} of {c['cohorts']} years.")
        fits = [f for f in cell["fits"] if f["entrant"] == "hier"]
        if fits:
            last = fits[-1]
            lines += ["", f"The sampler: {len(fits)} fits; largest R-hat {max(f['rhat_max'] for f in fits):.3f}, smallest effective sample {min(f['ess_min'] for f in fits):.0f} "
                          f"of {last['draws']:.0f}, divergences {sum(f['divergences'] for f in fits):.0f} in {sum(f['draws'] for f in fits):.0f} draws.", "",
                      f"The newest posterior ({last['day']}, {last['rows']} finished company-years), mean and 80% range:", "", "| | mean | 80% range |", "|---|---:|---|"]
            lines += [f"| {k.replace('_', ' ')} | {v[0]:.3f} | {v[1]:.3f} to {v[2]:.3f} |" for k, v in last["posterior"].items()]
        lines.append("")
    return "\n".join(lines)


def ablation(results: dict[str, Any]) -> dict[str, Any]:
    """The part of a run that says what each piece of the hierarchical model is worth, taken out of its results."""
    kept = {key: results[key] for key in ("label", "synthetic", "panel_sha256", "study2_folds_sha256", "config_sha256", "settings")}
    return {**kept, "schema": "tokyo-comps/arena-ablation@1", "targets": {
        target: {"n": cell["n"], "full": cell["entries"]["hier"], "ablation": cell["ablation"],
                 "fits": [{k: v for k, v in f.items() if k != "posterior"} for f in cell["fits"] if f["entrant"] in ABLATIONS]}
        for target, cell in results["targets"].items()}}


def ablation_tables(found: dict[str, Any]) -> str:
    lines = ["# What each part of the hierarchical model is worth" + (" (SYNTHETIC PANEL: made-up companies)" if found["synthetic"] else ""), "",
             f"**{NOTE}**", "", "The model fitted again without one part at a time, on the same forecasts; positive: worse without it. The variants use half "
             "the chains, so differences of a few tenths of a percent are the sampler's.", ""]
    for target, cell in found["targets"].items():
        full = cell["full"]
        lines += [f"## {NAMES[target]}, {cell['n']} forecasts", "",
                  "| switched off | CRPS | worse by | 95% interval over fiscal years | years worse | 80% range held | by fiscal year |", "|---|---:|---:|---|---:|---:|---|",
                  f"| nothing | {full['crps']:.5f} | | | | {100 * full['cov80']:.0f}% | {' '.join(format(100 * v, '.0f') for v in full['cov80_by_year'].values())} |"]
        for name, m in cell["ablation"].items():
            c = m["against_full"]
            pair = c["year_interval_skill"]
            lines.append(f"| {' and '.join(ABLATIONS[name]).replace('_', ' ')} | {m['crps']:.5f} | {_pct(-c['skill'])} | "
                         f"{'too few years' if pair is None else _pct(-pair[1]) + ' to ' + _pct(-pair[0])} | {c['cohorts'] - c['wins']} of {c['cohorts']} | "
                         f"{100 * m['cov80']:.0f}% | {' '.join(format(100 * v, '.0f') for v in m['cov80_by_year'].values())} |")
        fits = cell["fits"]
        lines += ["", f"{len(fits)} fits: largest R-hat {max(f['rhat_max'] for f in fits):.3f}, divergences {sum(f['divergences'] for f in fits):.0f} "
                      f"in {sum(f['draws'] for f in fits):.0f} draws.", ""]
    return "\n".join(lines)
