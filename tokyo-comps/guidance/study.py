"""One command from the frozen panels to every table of guidance/README.md that does not need a company's own number.

    python -m guidance.study --smoke             # the synthetic panel -> guidance/out/smoke (CI), small sampler settings
    python -m guidance.study --smoke --check     # ... and fail unless every number equals the committed one, byte for byte
    python -m guidance.study --workshop          # the real panel, fiscal 2019 to 2025 -> guidance/out/real
    python -m guidance.study --freeze            # what the locked model had learned by each day -> guidance/frozen

WORKSHOP means exploratory: these years had been looked at many times before. Outcomes of fiscal 2026 are neither scored nor
printed. The forecasts are the locked model's own (arena/entrants.py, same code, same seeds); the run stops unless
they equal the arena's published ones.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
import tempfile
from dataclasses import replace
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
import pandas as pd

from arena import cases, config, entrants, hier
from arena.cases import Case, QCOLS
from arena.study import SMOKE as ARENA_SMOKE
from lab.study import dump, sha256
from nowcast import panel as inyear
from nowcast.panel import Panel
from nowcast.study import read_folds

from . import groups, leftout, newcomer, report, together

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "guidance" / "out"
FROZEN = ROOT / "guidance" / "frozen"
SEED = 20261227
DRAWS = 4000
SMALLEST_INDUSTRY = 3                           # companies in a year for an industry's total to be scored
FIRST_OUTCOMES = (6, 10)                        # 10 June of the next calendar year: companies closing by February have filed, March has not
WAYS = ("independent", "factors", "all together")
Say = Callable[[str], None]


def rng_of(*parts: object) -> np.random.Generator:
    return np.random.default_rng(int.from_bytes(hashlib.sha256("|".join(map(str, (SEED, *parts))).encode()).digest()[:8], "big"))


def margins_of(made: entrants.Made) -> dict[tuple[str, dt.date], np.ndarray]:
    """hier's distributions on the 199 levels, with the arena's floor: a year's sales are not below what has been reported."""
    out = {}
    for case, fine in zip(made.cases, made.fine["hier"]):
        if fine is not None:
            out[(case.code, case.fy_end)] = np.maximum(fine, np.log(case.ytd)) if case.target == "R" else fine
    return out


def same_as_published(own: Sequence[Case], margins: dict[tuple[str, dt.date], np.ndarray], folds: Path) -> float:
    """The largest distance between these forecasts and the arena's published ones."""
    table = pd.read_csv(folds, dtype={"code": str}, keep_default_na=False, na_values=[""])
    table = table[(table.entrant == "hier") & (table.target == own[0].target)]
    at = [config.FINE.index(round(q, 3)) for q in config.QUANTILES]
    worst, seen = 0.0, 0
    for row in table.to_dict("records"):
        key = (str(row["code"]), dt.date.fromisoformat(str(row["fy_end"])))
        if key in margins:
            seen += 1
            worst = max(worst, float(np.max(np.abs(margins[key][at] - np.array([row[name] for name in QCOLS], dtype=float)))))
    if not seen:
        raise ValueError(f"no forecast of hier in {folds}")
    return worst


def _industries(rows: Sequence[Case]) -> np.ndarray:
    names = sorted({c.sector for c in rows})
    return np.array([names.index(c.sector) for c in rows])


def known_years(own: Sequence[Case], margins: dict[tuple[str, dt.date], np.ndarray], before: int, day: dt.date) -> list[together.Year]:
    """The scores of earlier fiscal years whose outcome had been filed by `day`."""
    out = []
    for cohort in sorted({c.cohort for c in own if c.cohort < before}):
        rows = [c for c in own if c.cohort == cohort and c.truth is not None and c.truth_filed_on is not None and c.truth_filed_on <= day
                and (c.code, c.fy_end) in margins]
        if len(rows) >= 2:
            z = together.scores(np.stack([margins[(c.code, c.fy_end)] for c in rows]), np.array([c.truth for c in rows], dtype=float))
            out.append(together.Year(z, _industries(rows)))
    return out


def _total(rows: Sequence[Case], values: np.ndarray) -> np.ndarray:
    """(…, companies) of the target -> the group's sales, or operating profit, over its sales of last year."""
    scale = np.array([c.scale for c in rows])
    return (np.sum(np.exp(values), axis=-1) if rows[0].target == "R" else np.sum(values * scale, axis=-1)) / np.sum(scale)


def _one_total(rows: Sequence[Case], truth: np.ndarray, draws: dict[str, np.ndarray]) -> dict[str, Any]:
    came = float(_total(rows, truth))
    out: dict[str, Any] = {"companies": len(rows), "ways": {}, "miss": {}}
    for way, joint in draws.items():
        total = _total(rows, joint)
        low, mid, high = np.quantile(total, [0.1, 0.5, 0.9])
        out["ways"][way] = {"crps": together.crps(total, came), "held80": bool(low <= came <= high), "width80": float(high - low),
                            "rank": float(np.mean(total < came))}
        if way == "factors":
            out["miss"]["hier"] = abs(float(mid) - came)
    for rule in ("rest", "share"):
        if all(rule in c.centres for c in rows):
            out["miss"][rule] = abs(float(_total(rows, np.array([c.centres[rule] for c in rows]))) - came)
    return out


def joint_year(own: Sequence[Case], margins: dict[tuple[str, dt.date], np.ndarray], cohort: int, draws: int) -> dict[str, Any] | None:
    """One fiscal year, all companies at once, as it could have been said on the day its last half-year report was filed."""
    rows = [c for c in own if c.cohort == cohort and c.scored and (c.code, c.fy_end) in margins]
    if len(rows) < 10:
        return None
    day = max(c.day for c in rows)
    factors = together.learn(known_years(own, margins, cohort, day))
    cube = np.stack([margins[(c.code, c.fy_end)] for c in rows])
    truth, industry = np.array([c.truth for c in rows], dtype=float), _industries(rows)
    rng = rng_of(rows[0].target, cohort)
    z = {"independent": together.normal_draws(None, industry, draws, rng), "factors": together.normal_draws(factors, industry, draws, rng),
         "all together": together.all_together(industry, draws, rng)}
    values = {way: together.through(cube, score) for way, score in z.items()}
    centre, wide = np.array([groups.middle(m) for m in cube]), np.array([groups.width(m) for m in cube])
    same = (industry[:, None] == industry[None, :]).astype(float)
    out: dict[str, Any] = {"day": day.isoformat(), "companies": len(rows), "finished_years": factors.years, "year_share": factors.mean()[0],
                           "industry_share": factors.mean()[1], "joint": {}, "all": _one_total(rows, truth, values), "industries": {}}
    for way, joint in values.items():
        unit, came = (joint - centre) / wide, (truth - centre) / wide
        out["joint"][way] = {"variogram_all_pairs": together.variogram(unit[:1000], came, np.ones_like(same)),
                             "variogram_same_industry": together.variogram(unit[:1000], came, same), "energy": together.energy(unit, came)}
    for name in sorted({c.sector for c in rows}):
        at = [k for k, c in enumerate(rows) if c.sector == name]
        if len(at) >= SMALLEST_INDUSTRY:
            out["industries"][name] = _one_total([rows[k] for k in at], truth[at], {way: joint[:, at] for way, joint in values.items()})
    out["after_first_outcomes"] = first_outcomes(own, margins, rows, cohort)
    return out


def first_outcomes(own: Sequence[Case], margins: dict[tuple[str, dt.date], np.ndarray], rows: Sequence[Case], cohort: int) -> dict[str, Any] | None:
    """Do the companies that close their year first say anything about the rest? CRPS of the rest, before and after hearing them."""
    day = dt.date(cohort + 1, *FIRST_OUTCOMES)
    seen = np.array([c.truth_filed_on is not None and c.truth_filed_on <= day for c in rows])
    if not seen.any() or seen.all():
        return None
    factors = together.learn(known_years(own, margins, cohort, day))
    cube, truth = np.stack([margins[(c.code, c.fy_end)] for c in rows]), np.array([c.truth for c in rows], dtype=float)
    z = np.zeros(len(rows))
    z[seen] = together.scores(cube[seen], truth[seen])                      # the open ones stay at zero and are never read
    mean, sd = together.after_seeing(factors, z, seen, _industries(rows))
    still = np.flatnonzero(~seen)
    before = [_crps_of(cube[k], truth[k]) for k in still]
    after = [_crps_of(together.moved(cube[k], m, s), truth[k]) for k, m, s in zip(still, mean, sd)]
    return {"day": day.isoformat(), "seen": int(seen.sum()), "open": int(len(still)), "crps_before": float(np.mean(before)),
            "crps_after": float(np.mean(after)), "mean_shift": float(np.mean(mean))}


def _crps_of(margin: np.ndarray, truth: float) -> float:
    gap = truth - margin
    return float(2 * np.mean(np.where(gap >= 0, together.FINE * gap, (together.FINE - 1) * gap)))


def forecasts(panel: Panel, everything: Sequence[Case], target: str, settings: entrants.Settings, say: Say) -> entrants.Made:
    return entrants.hier_alone(panel, everything, target, settings, say)


def run(panel_directory: Path, study2: Path, published: Path, out: Path, settings: entrants.Settings, plan: leftout.Plan, draws: int, say: Say) -> dict[str, Any]:
    panel = inyear.read(panel_directory)
    everything = cases.build(panel, read_folds(study2 / "folds.csv.gz"))
    results: dict[str, Any] = {"schema": "tokyo-comps/guidance-workshop@1", "label": report.LABEL, "synthetic": panel.synthetic,
                               "panel_sha256": sha256(panel_directory / "facts.csv"), "draws": draws, "targets": {}}
    for target in config.TARGETS:
        own = [c for c in everything if c.target == target]
        margins = margins_of(forecasts(panel, everything, target, settings, say))
        apart = same_as_published(own, margins, published)
        if apart > 1e-6:
            raise SystemExit(f"refused: hier's forecasts for {target} are not the published ones (largest distance {apart:.2g})")
        years = {str(cohort): joint_year(own, margins, cohort, draws) for cohort in config.WORKSHOP}
        scored = [c for c in own if c.scored and (c.code, c.fy_end) in margins]
        results["targets"][target] = {"years": {k: v for k, v in years.items() if v is not None},
                                      "groups": groups.table(scored, [margins[(c.code, c.fy_end)] for c in scored]),
                                      "left_out": leftout.table(panel, own, target, plan, say)}
        say(f"{target}: joint years and groups done")
    out.mkdir(parents=True, exist_ok=True)
    dump(out / "results.json", results)
    (out / "tables.md").write_text(report.tables(results), encoding="utf-8", newline="\n")
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in ("results.json", "tables.md")), encoding="utf-8", newline="\n")
    return results


def freeze(settings: entrants.Settings, say: Say) -> None:
    """What the locked model had learned by each day of its own fitting calendar, thinned, for companies it never met."""
    panel = inyear.read(ROOT / "data" / "inyear")
    everything = cases.build(panel, read_folds(ROOT / "nowcast" / "out" / "real" / "folds.csv.gz"))
    FROZEN.mkdir(parents=True, exist_ok=True)
    index: dict[str, Any] = {"schema": "tokyo-comps/shared-posteriors@1", "about": "The locked hierarchical model's shared numbers as known on each day; "
                             "no company of the 136 is named in it. See guidance/newcomer.py.", "files": {}}
    for target in config.TARGETS:
        fits, _ = cases.refits([c for c in everything if c.target == target], panel, target, settings.refit_after)
        held = []
        for known in fits:
            held.append(newcomer.shared(entrants.believed(known, target, hier.FULL, settings), target, known.day, newcomer.KEPT))
            say(f"{target} {known.day}")
        path = FROZEN / f"shared-{target}.npz"
        newcomer.write(path, held)
        index["files"][path.name] = {"sha256": sha256(path), "days": [one.day.isoformat() for one in held]}
    (FROZEN / "index.json").write_text(json.dumps(index, indent=1) + "\n", encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0] if __doc__ else None)
    parser.add_argument("--smoke", action="store_true", help="the synthetic panel (CI)")
    parser.add_argument("--workshop", action="store_true", help="the real panel, fiscal 2019 to 2025: exploratory")
    parser.add_argument("--freeze", action="store_true", help="write the locked model's shared posteriors")
    parser.add_argument("--check", action="store_true", help="compare with the committed numbers instead of replacing them")
    args = parser.parse_args(argv)
    if args.smoke + args.workshop + args.freeze != 1:
        parser.error("say which: --smoke, --workshop or --freeze")
    say: Say = lambda line: print(line, file=sys.stderr, flush=True)                                # noqa: E731
    real = entrants.Settings(cache=True)
    if args.freeze:
        freeze(real, say)
        return 0
    name = "smoke" if args.smoke else "real"
    source = (ROOT / "data" / ("inyear_synthetic" if args.smoke else "inyear"), ROOT / "nowcast" / "out" / name, ROOT / "arena" / "out" / name / "folds.csv.gz")
    settings = replace(ARENA_SMOKE, ablations=()) if args.smoke else real
    plan = leftout.SMOKE if args.smoke else leftout.REAL
    work = lambda out: run(*source, out, settings, plan, 400 if args.smoke else DRAWS, (lambda line: None) if args.smoke else say)      # noqa: E731
    if not args.check:
        work(OUT / name)
        return 0
    with tempfile.TemporaryDirectory() as scratch:
        work(Path(scratch))
        differ = [f for f in ("results.json", "tables.md") if sha256(Path(scratch) / f) != sha256(OUT / name / f)]
    if differ:
        print(f"FAILED: these outputs differ from the committed ones in {OUT / name}: {', '.join(differ)}", file=sys.stderr)
        return 1
    print(f"ok: 2 files equal the committed ones, byte for byte, in {OUT / name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
