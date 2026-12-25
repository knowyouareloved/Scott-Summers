"""One command from the frozen panels to every table and picture of the workshop.

    python -m arena.study --smoke              # the synthetic panel -> arena/out/smoke (CI), small sampler settings
    python -m arena.study --smoke --check      # ... and fail unless every number equals the committed one, byte for byte
    python -m arena.study --workshop           # the real panel -> arena/out/real, and the open years' forecasts -> arena/out/entries
    python -m arena.study --workshop --check   # the same, compared with the committed files

It reads data/inyear and nowcast/out/real (both frozen and only read; their hashes are in results.json) and writes

    folds.csv.gz     one row per forecast: entrant, company, year, 19 quantiles, outcome (fiscal 2019 to 2025 only)
    results.json     every number of the tables, and the diagnostics of every fit
    tables.md        the same for reading
    skill.png, coverage.png, ablation.png
    SHA256SUMS

WORKSHOP means exploratory: these years had been looked at before a line of this package was written. Outcomes of
fiscal 2026 that were already on file are used where any forecaster would have had them (in fits made after they were
filed) and are neither scored nor printed. The forecasts for the open years come out of the same run, by the same
code, each as known on the day its half-year report was filed.
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

from lab.study import dump, sha256
from nowcast import panel as inyear
from nowcast.study import read_folds

from . import cases, config, entrants, figures, native, report

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "arena" / "out"
NUMBERS = ("folds.csv.gz", "results.json", "tables.md")
PICTURES = ("skill.png", "coverage.png", "ablation.png")
SCHEMA = "tokyo-comps/arena-workshop@1"
SMOKE = entrants.Settings(chains=2, warmup=150, draws=100, refit_after=40, use=100, ablations=("hier-company_scale",))
WORKSHOP = entrants.Settings(ablations=tuple(entrants.ABLATIONS), cache=True)


def run(panel_directory: Path, study2: Path, out: Path, settings: entrants.Settings, say: bool, entries: Path) -> dict[str, Any]:
    panel = inyear.read(panel_directory)
    if not panel.synthetic:
        from pipeline import inyear as pipeline_inyear
        problems = pipeline_inyear.frozen_problems(panel_directory)
        if problems:
            raise SystemExit("refused: the in-year panel differs from what was frozen: " + "; ".join(problems))
    if native.library() is None:
        print("no gcc: the numpy density is used, which is several times slower and may differ in the last digits", file=sys.stderr)
    everything = cases.build(panel, read_folds(study2 / "folds.csv.gz"))
    tell = (lambda line: print(line, file=sys.stderr, flush=True)) if say else (lambda line: None)
    mades = [entrants.forecast_all(panel, everything, target, settings, tell) for target in config.TARGETS]
    targets = {made.target: report.build(made) for made in mades}
    results = {"schema": SCHEMA, "label": report.NOTE, "synthetic": panel.synthetic, "panel_sha256": sha256(panel_directory / "facts.csv"),
               "study2_folds_sha256": sha256(study2 / "folds.csv.gz"), "config_sha256": config.config_hash(), "panel_day": panel.last_day().isoformat(),
               "settings": {"chains": settings.chains, "warmup": settings.warmup, "draws": settings.draws, "mixed_from": settings.use},
               "targets": targets}
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "folds.csv.gz", "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(report.table(mades).to_csv(index=False, float_format="%.7g", lineterminator="\n").encode("utf-8"))
    dump(out / "results.json", results)
    (out / "tables.md").write_text(report.tables(results), encoding="utf-8", newline="\n")
    for draw, name in ((figures.skill, "skill.png"), (figures.coverage, "coverage.png"), (figures.ablation, "ablation.png")):
        draw(results, out / name)
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in (*NUMBERS, *PICTURES)), encoding="utf-8", newline="\n")
    entries.mkdir(parents=True, exist_ok=True)
    (entries / "forecasts.csv").write_text(report.entries_table(mades, entrants.VERSION, max(config.WORKSHOP) + 1), encoding="utf-8", newline="\n")
    listed = [{"id": name, "version": entrants.VERSION[name], **entrants.ABOUT[name], "targets": list(config.TARGETS),
               "champion_of": [t for t in config.TARGETS if targets[t]["champion"] == name]}
              for name in (*entrants.BASELINES, *entrants.NEW)]
    (entries / "entrants.json").write_text(json.dumps(listed, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--smoke", action="store_true", help="the synthetic panel (CI)")
    parser.add_argument("--workshop", action="store_true", help="the real panel, fiscal 2019 to 2025: exploratory")
    parser.add_argument("--check", action="store_true", help="compare with the committed numbers instead of replacing them")
    parser.add_argument("--out", type=Path, help="another output directory")
    args = parser.parse_args(argv)
    if args.smoke == args.workshop:
        parser.error("say which: --smoke (synthetic panel) or --workshop (real panel)")
    final = args.out or OUT / ("smoke" if args.smoke else "real")
    source = (ROOT / "data" / "inyear_synthetic", ROOT / "nowcast" / "out" / "smoke") if args.smoke else (ROOT / "data" / "inyear", ROOT / "nowcast" / "out" / "real")
    settings = SMOKE if args.smoke else WORKSHOP
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    entries = OUT / "entries" if args.workshop and args.out is None else final / "entries"
    if not args.check:
        run(*source, final, settings, args.workshop, entries)
        return 0
    with tempfile.TemporaryDirectory() as scratch:
        run(*source, Path(scratch), settings, args.workshop, Path(scratch) / "entries")
        pairs = [(final / name, Path(scratch) / name) for name in NUMBERS]
        pairs += [(entries / name, Path(scratch) / "entries" / name) for name in ("forecasts.csv", "entrants.json")]
        differ = [old.name for old, new in pairs if not old.exists() or old.read_bytes() != new.read_bytes()]
        differ += [name for name in PICTURES if not (Path(scratch) / name).stat().st_size]
    if differ:
        print(f"FAILED: these outputs differ from the committed ones in {final}: {', '.join(differ)}", file=sys.stderr)
        return 1
    print(f"ok: {len(pairs)} files equal the committed bytes in {final} (pictures are drawn from them)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
