"""One command from the frozen panels to every table and picture of the workshop.

    python -m arena.study --smoke              # the synthetic panel -> arena/out/smoke (CI), small sampler settings
    python -m arena.study --smoke --check      # ... and fail unless every number equals the committed one, byte for byte
    python -m arena.study --workshop           # the real panel -> arena/out/real, and the open years' forecasts -> arena/out/entries
    python -m arena.study --ablation           # the hierarchical model without each of its parts -> arena/out/ablation
    python -m arena.study --seeds              # the same model sampled with a second seed -> arena/out/seeds
    (--workshop --check and --ablation --check compare with the committed files)

It reads data/inyear and nowcast/out/real (both frozen and only read; their hashes are in results.json) and writes

    folds.csv.gz     one row per forecast: entrant, company, year, 19 quantiles, outcome (fiscal 2019 to 2025 only)
    results.json     every number of the tables, and the diagnostics of every fit
    tables.md        the same for reading
    skill.png, coverage.png
    SHA256SUMS
    ablation.json, ablation.md, ablation.png    (their own folder in the real run)

WORKSHOP means exploratory: these years had been looked at before a line of this package was written. Outcomes of
fiscal 2026 that were already on file are used where any forecaster would have had them (in fits made after they were
filed) and are neither scored nor printed. The forecasts for the open years come out of the same run, by the same
code, each as known on the day its half-year report was filed.
"""
from __future__ import annotations

import argparse
import gzip
import json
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
PICTURES = ("skill.png", "coverage.png")
SCHEMA = "tokyo-comps/arena-workshop@1"
SMOKE = entrants.Settings(chains=2, warmup=150, draws=100, refit_after=40, use=100, ablations=("hier-company_scale",), insist=False)
WORKSHOP = entrants.Settings(cache=True)
ABLATION = entrants.Settings(ablations=tuple(entrants.ABLATIONS), cache=True)


def run(panel_directory: Path, study2: Path, out: Path, settings: entrants.Settings, say: bool, entries: Path | None) -> dict[str, Any]:
    """`entries` None: only the ablation is written."""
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
    if settings.ablations:
        parts = report.ablation(results)
        dump(out / "ablation.json", parts)
        (out / "ablation.md").write_text(report.ablation_tables(parts), encoding="utf-8", newline="\n")
        figures.ablation(parts, out / "ablation.png")
    for cell in targets.values():
        del cell["ablation"]
        cell["fits"] = [f for f in cell["fits"] if f["entrant"] == "hier"]
    if entries is None:
        return results
    with open(out / "folds.csv.gz", "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(report.table(mades).to_csv(index=False, float_format="%.8g", lineterminator="\n").encode("utf-8"))
    dump(out / "results.json", results)
    (out / "tables.md").write_text(report.tables(results), encoding="utf-8", newline="\n")
    for draw, name in ((figures.skill, "skill.png"), (figures.coverage, "coverage.png")):
        draw(results, out / name)
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in (*NUMBERS, *PICTURES)), encoding="utf-8", newline="\n")
    entries.mkdir(parents=True, exist_ok=True)
    (entries / "forecasts.csv").write_text(report.entries_table(mades, entrants.VERSION, max(config.WORKSHOP) + 1), encoding="utf-8", newline="\n")
    listed = [{"id": name, "version": entrants.VERSION[name], **entrants.ABOUT[name], "targets": list(config.TARGETS),
               "champion_of": [t for t in config.TARGETS if targets[t]["champion"] == name]}
              for name in (*entrants.BASELINES, *entrants.NEW)]
    (entries / "entrants.json").write_text(json.dumps(listed, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    return results


def two_seeds(panel_directory: Path, study2: Path, out: Path) -> None:
    panel = inyear.read(panel_directory)
    everything = cases.build(panel, read_folds(study2 / "folds.csv.gz"))
    tell = lambda line: print(line, file=sys.stderr, flush=True)                                    # noqa: E731
    pair = {target: [entrants.hier_alone(panel, everything, target, entrants.Settings(cache=True, shift=shift), tell) for shift in (0, 1)]
            for target in config.TARGETS}
    found = {"label": report.NOTE, "targets": {target: report.seeds(*two) for target, two in pair.items()}}
    out.mkdir(parents=True, exist_ok=True)
    dump(out / "seeds.json", found)
    (out / "seeds.md").write_text(report.seeds_tables(found), encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--smoke", action="store_true", help="the synthetic panel (CI)")
    parser.add_argument("--workshop", action="store_true", help="the real panel, fiscal 2019 to 2025: exploratory")
    parser.add_argument("--ablation", action="store_true", help="the real panel: the hierarchical model without each of its parts")
    parser.add_argument("--seeds", action="store_true", help="the real panel: the hierarchical model with a second seed")
    parser.add_argument("--check", action="store_true", help="compare with the committed numbers instead of replacing them")
    parser.add_argument("--out", type=Path, help="another output directory")
    args = parser.parse_args(argv)
    if args.smoke + args.workshop + args.ablation + args.seeds != 1:
        parser.error("say which: --smoke (synthetic panel), --workshop, --ablation or --seeds (real panel)")
    data, frozen = ROOT / "data", ROOT / "nowcast" / "out"
    source = (data / "inyear_synthetic", frozen / "smoke") if args.smoke else (data / "inyear", frozen / "real")
    if args.seeds:
        two_seeds(*source, args.out or OUT / "seeds")
        return 0
    settings = SMOKE if args.smoke else WORKSHOP if args.workshop else ABLATION
    final = args.out or OUT / ("smoke" if args.smoke else "real" if args.workshop else "ablation")
    entries = None if args.ablation else OUT / "entries" if args.workshop and args.out is None else final / "entries"
    if not args.check:
        run(*source, final, settings, not args.smoke, entries)
        return 0
    parts = ("ablation.json", "ablation.md")
    with tempfile.TemporaryDirectory() as scratch:
        fresh = Path(scratch)
        run(*source, fresh, settings, not args.smoke, fresh / "entries" if entries else None)
        pairs = [(final / name, fresh / name) for name in (*(NUMBERS if entries else ()), *(parts if settings.ablations else ()))]
        pairs += [(entries / name, fresh / "entries" / name) for name in ("forecasts.csv", "entrants.json")] if entries else []
        differ = [old.name for old, new in pairs if not old.exists() or sha256(old) != sha256(new)]        # of a .gz: its content
        differ += [name for name in PICTURES if entries and not (fresh / name).stat().st_size]
    if differ:
        print(f"FAILED: these outputs differ from the committed ones in {final}: {', '.join(differ)}", file=sys.stderr)
        return 1
    print(f"ok: {len(pairs)} files equal the committed ones, byte for byte, in {final} (pictures are drawn from them)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
