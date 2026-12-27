"""One command from the frozen panel to every table of docs/NEXT.md, Part II, and to the forecasts for a lock.

    python -m guidance.next.study --smoke [--check]    # made-up companies -> guidance/next/out/smoke (CI, byte for byte)
    python -m guidance.next.study --workshop           # the 136, fiscal 2019 to 2025 -> guidance/next/out/real (about an hour; NEXT_CACHE keeps finished fits)
    python -m guidance.next.study --check              # the committed tables follow from the committed forecasts, and the specification is the committed one (CI)
    python -m guidance.next.study --explain            # `pair` without one of its parts, and with a second seed -> guidance/next/out/explain
    python -m guidance.next.study --open DIRECTORY     # only the open years, for a lock: minutes

WORKSHOP means exploratory: every fiscal year scored here had been looked at before these models were thought of. Outcomes of fiscal 2026 that were on file are
used where any forecaster would have had them, and are neither scored nor printed.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import io
import json
import sys
import tempfile
from dataclasses import replace
from pathlib import Path
from typing import Any, Mapping

import numpy as np
import pandas as pd

from arena import cases, config as arena_config
from arena.cases import QCOLS
from arena.entrants import seed_of
from lab.study import dump, sha256
from nowcast import panel as inyear
from nowcast.study import read_folds

from . import config, report
from .both import Key
from .forecast import SMOKE, Correlation, Run, Say, Settings, published, through, walk
from .pair_power import energy, sum_and_difference

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
CODE = ("pair.c", "pair.py", "both.py", "forest.py", "forecast.py", "config.py")
# The committed real run was sampled by these two files as they stood at the one look (docs/NEXT.md, Deviations). They were mended afterwards so that every
# processor samples the same chain; the run was not replaced.
AT_THE_LOOK = {"pair.c": "cf245cdfa5fed68a7c0f24943fde52ac487f000385959ab816a3690c66402b80", "pair.py": "377d2a8e77f6253a33de185c5aaf9b5a0ffd6adcc5afb1d714c12bd01736d4cf"}
JOINT = ("hier, independent", "hier, learned correlation", "pair", "forest", "stack")


def sources(smoke: bool) -> dict[str, Path]:
    name = "smoke" if smoke else "real"
    arena = ROOT / "arena" / "out"
    return {"panel": ROOT / "data" / ("inyear_synthetic" if smoke else "inyear"), "study2": ROOT / "nowcast" / "out" / name / "folds.csv.gz",
            "folds": arena / name / "folds.csv.gz", "entries": arena / ("smoke/entries" if smoke else "entries") / "forecasts.csv"}


def specification(smoke: bool) -> dict[str, Any]:
    """What a forecast of these models rests on, by hash."""
    at = sources(smoke)
    return {"config_sha256": config.config_hash(), "code_sha256": {name: sha256(HERE / name) for name in CODE},
            "arena_code_sha256": {name: sha256(ROOT / "arena" / name) for name in ("cases.py", "combine.py", "nuts.py", "trees.py", "config.py", "native.py")},
            "panel_sha256": sha256(at["panel"] / "facts.csv"), "arena_folds_sha256": sha256(at["folds"]), "arena_entries_sha256": sha256(at["entries"])}


def at_the_look() -> dict[str, Any]:
    """The specification of the committed real run: today's, but for the two files that were mended since."""
    now = specification(False)
    return {**now, "code_sha256": {**now["code_sha256"], **AT_THE_LOOK}}


def packed(frame: pd.DataFrame, path: Path) -> None:
    with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as file:
        file.write(frame.to_csv(index=False, float_format="%.7g", lineterminator="\n").encode("utf-8"))


def forecasts(run: Run) -> pd.DataFrame:
    """One row per candidate and company-year. The outcome is shown for the workshop's years only."""
    rows = []
    for target, columns in run.quantiles.items():
        for name, found in columns.items():
            for key, q in found.items():
                case = run.cases[target][key]
                shown = case.truth is not None and case.cohort in config.WORKSHOP
                rows.append({"origin": case.day.isoformat(), "code": case.code, "sector": case.sector, "target": target, "fy_end": case.fy_end.isoformat(),
                             "cohort": case.cohort, "entrant": name, "scored": case.scored, "truth": case.truth if shown else None, "scale": case.scale, "ytd": case.ytd,
                             "y": case.y, **dict(zip(QCOLS, map(float, q)))})
    return pd.DataFrame(rows).sort_values(["target", "fy_end", "code", "entrant"], kind="stable").reset_index(drop=True)


def joint_scores(run: Run, old: Mapping[str, Mapping[str, Mapping[Key, np.ndarray]]], settings: Settings) -> pd.DataFrame:
    """The scores of sales and profit together, company-year by company-year, in units of the plain sum's 80% range."""
    hier, rest = ({t: old[t][name] for t in config.TARGETS} for name in ("hier", "rest"))
    learned, count, rows = Correlation(run, hier), config.PER_DRAW * settings.use, []
    for key, profit in run.cases["O"].items():
        sales = run.cases["R"].get(key)
        if sales is None or not (profit.scored and sales.scored) or key not in run.levels["pair"]:
            continue
        assert sales.truth is not None and profit.truth is not None
        rng = np.random.default_rng(seed_of(config.SEED, "joint", profit.code, profit.fy_end))
        rho = learned.at(profit.day)
        levels = {"hier, independent": Correlation.levels(0.0, count, rng), "hier, learned correlation": Correlation.levels(rho, count, rng),
                  "pair": run.levels["pair"][key], "forest": run.levels["forest"][key], "stack": run.levels["pair"][key]}
        margins = {name: hier if name.startswith("hier") else {t: run.quantiles[t][name] for t in config.TARGETS} for name in JOINT}
        centre = np.array([rest[t][key][9] for t in config.TARGETS])
        wide = np.array([rest[t][key][17] - rest[t][key][1] for t in config.TARGETS])
        came = (np.array([sales.truth, profit.truth]) - centre) / wide
        for name in JOINT:
            drawn = (through({t: margins[name][t][key] for t in config.TARGETS}, levels[name]) - centre) / wide
            rows.append({"code": profit.code, "fy_end": profit.fy_end.isoformat(), "cohort": profit.cohort, "loss": profit.ytd < 0, "method": name,
                         "sum_and_difference": float(sum_and_difference(drawn[None], came[None])[0]), "energy": float(energy(drawn[None], came[None])[0]),
                         "correlation": float(np.corrcoef(levels[name], rowvar=False)[0, 1])})
    return pd.DataFrame(rows).sort_values(["fy_end", "code", "method"], kind="stable").reset_index(drop=True)


def load(smoke: bool) -> tuple[inyear.Panel, list[cases.Case], dict[str, dict[str, dict[Key, np.ndarray]]]]:
    at = sources(smoke)
    panel = inyear.read(at["panel"])
    return panel, cases.build(panel, read_folds(at["study2"])), published(at["folds"], at["entries"])


def read(path: Path) -> pd.DataFrame:
    return pd.read_csv(io.BytesIO(gzip.decompress(path.read_bytes())), dtype={"code": str}, keep_default_na=False, na_values=[""])


def earlier(folds: Path) -> dict[str, dict[str, dict[Key, np.ndarray]]]:
    """target -> candidate -> company-year -> quantiles, from the committed run: what the weights of `stack` have to look back on."""
    out: dict[str, dict[str, dict[Key, np.ndarray]]] = {t: {"pair": {}, "forest": {}} for t in config.TARGETS}
    for row in read(folds).to_dict("records"):
        if row["entrant"] in ("pair", "forest"):
            key = (str(row["code"]), dt.date.fromisoformat(str(row["fy_end"])))
            out[str(row["target"])][str(row["entrant"])][key] = np.array([row[name] for name in QCOLS], dtype=float)
    return out


def tables(out: Path, smoke: bool) -> None:
    """results.json and tables.md from the files beside them and the arena's published table: no model is run."""
    found = report.results(read(out / "folds.csv.gz"), read(out / "pairs.csv.gz"), read(sources(smoke)["folds"]),
                           json.loads((out / "fits.json").read_text(encoding="utf-8")), smoke)
    dump(out / "results.json", found)
    (out / "tables.md").write_text(report.markdown(json.loads((out / "results.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")


def entries(run: Run) -> str:
    """The open years' forecasts in the arena's format (arena/report.py)."""
    lines = [",".join(("entrant", "version", "code", "fy_end", "target", "point", "known_on", "scale", "ytd", *QCOLS))]
    rows = []
    for target, columns in run.quantiles.items():
        for name, found in columns.items():
            for key, q in found.items():
                case = run.cases[target][key]
                if case.truth is None and case.cohort > max(config.WORKSHOP):
                    rows.append(((target, case.fy_end.isoformat(), case.code, name),
                                 ",".join([name, f"next-{name}-1", case.code, case.fy_end.isoformat(), target, arena_config.POINT, case.day.isoformat(),
                                           f"{case.scale:.0f}", f"{case.ytd:.0f}", *(f"{v:.6f}" for v in q)])))
    return "\n".join([*lines, *(line for _, line in sorted(rows))]) + "\n"


WRITTEN = ("folds.csv.gz", "pairs.csv.gz", "fits.json", "results.json", "tables.md", "forecasts.csv", "specification.json")


def make(out: Path, smoke: bool, say: Say) -> None:
    settings = SMOKE if smoke else Settings()
    panel, everything, old = load(smoke)
    run = walk(panel, everything, old, settings, say)
    out.mkdir(parents=True, exist_ok=True)
    packed(forecasts(run), out / "folds.csv.gz")
    packed(joint_scores(run, old, settings), out / "pairs.csv.gz")
    weights = {t: {str(c): np.mean([w for key, w in run.weights[t].items() if run.cases[t][key].cohort == c and run.cases[t][key].scored], axis=0).tolist()
                   for c in config.WORKSHOP if any(run.cases[t][key].cohort == c and run.cases[t][key].scored for key in run.weights[t])} for t in config.TARGETS}
    dump(out / "fits.json", {"fits": run.fits, "weights_of_stack": weights})
    tables(out, smoke)
    (out / "forecasts.csv").write_text(entries(run), encoding="utf-8", newline="\n")
    dump(out / "specification.json", specification(smoke))
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in WRITTEN), encoding="utf-8", newline="\n")


EXPLAIN = replace(Settings(), chains=2, warmup=400, draws=500, refit_after=60)


def explain(out: Path, say: Say) -> None:
    """Why the result is what it is: `pair` with fewer fits and draws, the same with another seed, and without each part. They are compared with each other."""
    panel, everything, old = load(False)
    out.mkdir(parents=True, exist_ok=True)
    frames = []
    for name, settings in {report.LIGHT: EXPLAIN, "second seed": replace(EXPLAIN, shift=1),
                           **{f"without {part}": replace(EXPLAIN, off=part) for part in ("state", "skew", "link")}}.items():
        frames.append(forecasts(walk(panel, everything, old, settings, say, who=("pair",))).assign(entrant=name))
        say(name)
    packed(pd.concat(frames, ignore_index=True), out / "folds.csv.gz")
    explained(out)


def explained(out: Path) -> None:
    found = report.explained(read(out / "folds.csv.gz"), read(sources(False)["folds"]))
    dump(out / "explain.json", found)
    (out / "explain.md").write_text(report.explained_tables(json.loads((out / "explain.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")


def check(smoke: bool) -> list[str]:
    """What is wrong with the committed files. The smoke run is made again as a whole; of the real one, everything that needs no sampling."""
    held, wrong = OUT / ("smoke" if smoke else "real"), []
    with tempfile.TemporaryDirectory() as scratch:
        fresh = Path(scratch)
        if smoke:
            make(fresh, True, lambda line: None)
            return [name for name in WRITTEN if sha256(fresh / name) != sha256(held / name)]
        for name in ("folds.csv.gz", "pairs.csv.gz", "fits.json"):
            (fresh / name).write_bytes((held / name).read_bytes())
        tables(fresh, False)
        dump(fresh / "specification.json", at_the_look())
        wrong += [name for name in ("results.json", "tables.md", "specification.json") if sha256(fresh / name) != sha256(held / name)]
        listed = {line.split("  ")[1]: line.split("  ")[0] for line in (held / "SHA256SUMS").read_text(encoding="utf-8").splitlines()}
        wrong += [f"{name} (SHA256SUMS)" for name in WRITTEN if listed.get(name) != sha256(held / name)]
        if (OUT / "explain" / "folds.csv.gz").exists():
            (fresh / "x").mkdir()
            (fresh / "x" / "folds.csv.gz").write_bytes((OUT / "explain" / "folds.csv.gz").read_bytes())
            explained(fresh / "x")
            wrong += [name for name in ("explain.json", "explain.md") if sha256(fresh / "x" / name) != sha256(OUT / "explain" / name)]
    return wrong


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("--smoke", action="store_true", help="made-up companies")
    parser.add_argument("--workshop", action="store_true", help="the 136: exploratory")
    parser.add_argument("--explain", action="store_true", help="`pair` without its parts, and with a second seed")
    parser.add_argument("--open", type=Path, metavar="DIRECTORY", help="only the open years' forecasts, with the specification they rest on")
    parser.add_argument("--check", action="store_true", help="compare with the committed files instead of replacing them")
    args = parser.parse_args(argv)
    say: Say = lambda line: print(line, file=sys.stderr, flush=True)                                # noqa: E731
    if args.check:
        wrong = check(args.smoke)
        print(f"FAILED: not what the committed files say: {', '.join(wrong)}" if wrong else "ok: the committed files are what the program gives",
              file=sys.stderr if wrong else sys.stdout)
        return int(bool(wrong))
    if args.open:
        panel, everything, old = load(args.smoke)
        before = earlier(OUT / ("smoke" if args.smoke else "real") / "folds.csv.gz")
        run = walk(panel, everything, old, SMOKE if args.smoke else Settings(), say, config.CANDIDATES, max(config.WORKSHOP) + 1, before)
        args.open.mkdir(parents=True, exist_ok=True)
        (args.open / "forecasts.csv").write_text(entries(run), encoding="utf-8", newline="\n")
        dump(args.open / "specification.json", specification(args.smoke))
        return 0
    if args.explain:
        explain(OUT / "explain", say)
    elif args.smoke or args.workshop:
        make(OUT / ("smoke" if args.smoke else "real"), args.smoke, say)
    else:
        parser.error("say which: --smoke, --workshop, --explain, --open or --check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
