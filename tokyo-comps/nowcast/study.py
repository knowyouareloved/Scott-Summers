"""One command from the committed panels to every table and figure of docs/NOWCAST.md, Part II.

    python -m nowcast.study --smoke              # the synthetic in-year panel -> nowcast/out/smoke (CI)
    python -m nowcast.study --smoke --check      # ... and fail unless every number equals the committed one, byte for byte
    python -m nowcast.study --registered         # the real panel (data/inyear) -> nowcast/out/real: THE registered run, once
    python -m nowcast.study --registered --publish   # ... and data/nowcast.json for the pages (real data only)
    python -m nowcast.study --republish          # rewrite data/nowcast.json from nowcast/out/real without computing

Reads the in-year panel's facts.csv and companies.csv (never panel.csv, which holds restated
figures) and round 1's fold table for the start-of-year forecasts (lab/out/real or
lab/out/smoke: read as it is, nothing of round 1 is recomputed). Writes, into the output directory:

    folds.csv.gz     one row per day x company x target x point x entry: 19 quantiles, truth, dates, the fitted carry
    results.json     every number of the paper: scores with counts, comparisons with both intervals, verdicts, what ships
    tables.md        the same as tables a person can read
    nowcast.json     what the pages read (also data/nowcast.json with --publish)
    skill.png, coverage.png, narrowing.png, carry.png
    SHA256SUMS       of the files above

Deterministic: no clock, no unseeded random number; the same panels, the same constants and the
same library versions (lab/requirements.txt) give the same bytes. Each output carries the hashes
of the in-year panel, of round 1's fold table, of the protocol (docs/NOWCAST.md, Part I and
what was added before the first score) and of the constants (nowcast/config.py).

A real outcome is scored only by `--registered`, and only when the protocol is on file, the in-year
panel is frozen (data/inyear/FROZEN.json, and nothing differs from it) and was built beside the
annual panel round 1 forecast from. A synthetic panel is run
the same way and every output says so; nothing from it is a finding.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

import pandas as pd

from lab.study import dump, rounded, sha256

from . import artefact, backtest, config, figures, known, panel as inyear, prior, report

ROOT = Path(__file__).resolve().parents[1]
FILES = ("folds.csv.gz", "results.json", "tables.md", "nowcast.json", "skill.png", "coverage.png", "narrowing.png", "carry.png")
SCHEMA = "tokyo-comps/nowcast-results@1"
# In tables.md of every run since the registered one, whose file was written before it and stays as it is.
READING_NOTE = ("How to read a share beside an interval over fiscal years: the share ('CRPS saved, as a share') weighs every forecast alike; the "
                "interval is around the mean of the yearly means, each fiscal year counting once. Years hold different numbers of forecasts, so "
                "the share is not the centre of its interval and can even lie on the other side of zero from that centre (`cohort_mean` in "
                "results.json is the centre).")


def read_folds(path: Path) -> pd.DataFrame:
    """A fold table (round 1's or this package's), as it was written."""
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        table = pd.read_csv(handle, dtype={"code": str, "standard": str, "source": str, "doc_id": str, "regime": str},
                            keep_default_na=False, na_values=[""], low_memory=False)
    return table.fillna({name: "" for name in ("method", "chosen", "entry", "doc_id", "regime", "standard", "source", "truth_status",
                                              "truth_filed_on") if name in table.columns})


def write_sums(out: Path) -> None:
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in FILES), encoding="utf-8", newline="\n")


def protocol_hashes(path: Path) -> dict[str, str]:
    """Part I (frozen) and the parts added before the first score (I-A, I-B ...), hashed apart from everything below them."""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    start, added = text.find("# Part I. "), text.find("# Part I-A")
    ends = [k for k in (text.find("# Part R."), text.find("# Part II")) if k >= 0]
    end = min(ends) if ends else len(text)
    part = lambda a, b: hashlib.sha256(text[a:b].encode("utf-8")).hexdigest() if 0 <= a < b else ""        # noqa: E731
    return {"protocol_sha256": part(start, added if added >= 0 else end), "protocol_added_sha256": part(added, end)}


def publish(nowcast: dict[str, Any], root: Path = ROOT) -> None:
    """data/nowcast.json: the run's nowcast.json without indentation (readers download this file)."""
    text = json.dumps(rounded(nowcast), ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n"
    (root / "data" / "nowcast.json").write_text(text, encoding="utf-8", newline="\n")


def run(panel_directory: Path, round1: Path, out: Path, to_page: bool, quick_known: bool, quiet: bool = False) -> dict[str, Any]:
    panel = inyear.read(panel_directory)
    if to_page and panel.synthetic:
        raise SystemExit("refused: nowcasts from a synthetic panel are never published to data/nowcast.json")
    manifest = json.loads((panel_directory / "manifest.json").read_text(encoding="utf-8")) if (panel_directory / "manifest.json").exists() else {}
    before = json.loads((round1 / "results.json").read_text(encoding="utf-8")) if (round1 / "results.json").exists() else {}
    beside = manifest.get("annual_panel", {}).get("facts_sha256")
    if beside and before.get("panel_sha256") and beside != before["panel_sha256"]:
        raise SystemExit(f"refused: the in-year panel was built beside annual panel {beside[:12]}, round 1's forecasts were made from "
                         f"{before['panel_sha256'][:12]}")
    # A synthetic run is no registered run: it pins the panel and the constants, not the protocol's text (so an
    # addition to docs/NOWCAST.md does not change the smoke run's bytes).
    protocol = protocol_hashes(ROOT / "docs" / "NOWCAST.md") if not panel.synthetic else {"protocol_sha256": "", "protocol_added_sha256": ""}
    hashes = {"panel_sha256": sha256(panel_directory / "facts.csv"), "round1_folds_sha256": sha256(round1 / "folds.csv.gz"),
              **protocol, "config_sha256": config.config_hash()}
    frozen = panel_directory / "FROZEN.json"
    freeze: dict[str, Any] | None = None
    if frozen.exists():             # the freeze covers the pipeline's code as well as the panel (protocol, Part I-A, A9)
        from pipeline import inyear as pipeline_inyear
        record = json.loads(frozen.read_text(encoding="utf-8"))
        problems = pipeline_inyear.frozen_problems(panel_directory)
        if problems:
            raise SystemExit("refused: the in-year panel or its parser differs from what was frozen: " + "; ".join(problems))
        hashes["frozen_sha256"] = sha256(frozen)
        freeze = {"panel": record.get("panel"), "parser": record.get("parser"), "deviations": record.get("deviations", [])}
    elif not panel.synthetic:
        raise SystemExit(f"refused: {panel_directory} is not frozen (no FROZEN.json): no real outcome is scored before the panel is "
                         "complete and frozen (python -m pipeline.inyear --freeze)")
    priors = prior.from_table(read_folds(round1 / "folds.csv.gz"))
    table = backtest.run(panel, priors, progress=None if quiet else lambda line: print(line, file=sys.stderr))
    results = report.build(table)
    as_of = artefact.panel_day(panel_directory, panel)
    run_report = panel_directory / "run_report.json"
    nowcast = artefact.build(table, panel, results["ships"], results["record"], as_of, hashes,
                             json.loads(run_report.read_text(encoding="utf-8")) if run_report.exists() else None)
    artefact.check(nowcast, table)
    results = {"schema": SCHEMA, "synthetic": panel.synthetic, **hashes, "seed": config.SEED, "as_of": as_of.isoformat(), **results,
               "known": known.table(quick=quick_known)}
    if freeze is not None:
        results["freeze"] = freeze

    out.mkdir(parents=True, exist_ok=True)
    with open(out / "folds.csv.gz", "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(table.to_csv(index=False, float_format="%.8g", lineterminator="\n").encode("utf-8"))
    dump(out / "results.json", results)
    dump(out / "nowcast.json", nowcast)
    (out / "tables.md").write_text(tables(results), encoding="utf-8", newline="\n")
    stamp = "SYNTHETIC PANEL: made-up companies, not a finding" if panel.synthetic else ""
    figures.skill(results, out / "skill.png", stamp)
    figures.coverage(results, out / "coverage.png", stamp)
    figures.narrowing(results, out / "narrowing.png", stamp)
    figures.carry(results, out / "carry.png", stamp)
    write_sums(out)
    if to_page:
        publish(nowcast)
    return results


# ---------- tables a person can read ----------

def _pct(value: float | None, signed: bool = True) -> str:
    return "" if value is None else (f"{100 * value:+.1f}%" if signed else f"{100 * value:.1f}%")


def _pair(value: list[float] | None, digits: int = 5) -> str:
    return "too few years" if value is None else f"{value[0]:+.{digits}f} to {value[1]:+.{digits}f}"


def _pct_pair(value: list[float] | None) -> str:
    return "too few years" if value is None else f"{100 * value[0]:+.1f}% to {100 * value[1]:+.1f}%"


def _without_note(path: Path) -> str:
    return path.read_text(encoding="utf-8").replace(READING_NOTE + "\n\n", "")


def tables(results: dict[str, Any]) -> str:
    names, labels, points = figures.NAMES, figures.LABELS, figures.POINT_NAMES
    lines = ["# Nowcast results" + (" (SYNTHETIC PANEL: made-up companies, not a finding)" if results["synthetic"] else ""), "",
             f"in-year panel `{results['panel_sha256'][:12]}` · round 1's forecasts `{results['round1_folds_sha256'][:12]}` · "
             + ("" if results["synthetic"] else f"protocol `{results['protocol_sha256'][:12]}` · added before the first score "
                                                f"`{results['protocol_added_sha256'][:12]}` · ")
             + f"constants `{results['config_sha256'][:12]}` · panel day {results['as_of']}", ""]
    lines += [READING_NOTE, "",
              "## The confirmatory tests (`carry` against all five baselines)", "",
              "| target | point | p (largest of five, by fiscal years) | compared with | every company interval above zero | verdict |",
              "|---|---|---:|---:|---|---|"]
    for target, by_point in results["confirmatory"].items():
        for point in (config.GATE, *config.AFTER_GATE):
            c = by_point.get(point)
            if c:
                lines.append(f"| {names[target]} | {points[point]} | {'' if c['p'] is None else format(c['p'], '.3f')} | "
                             f"{'(Holm had stopped)' if c['holm_stopped_before'] else '' if c['level'] is None else format(c['level'], '.4g')} | "
                             f"{'yes' if c['companies_above_zero'] else 'no'} | "
                             f"**{c['verdict']}** |")
    lines += ["", "## What ships", "", "| target | point | entry | its 80% range held | fiscal years | range shown |", "|---|---|---|---:|---:|---|"]
    for target, steps in results["ships"].items():
        for point, s in steps.items():
            held = "" if s["cov80"] is None else f"{s['inside80']} of {s['n']} ({100 * s['cov80']:.1f}%)"
            lines.append(f"| {names[target]} | {points[point]} | {labels[s['entry']]} | {held} | {s['years']} | {'yes' if s['show_range'] else 'no'} |")
    lines += ["", "## The carry: how much of the change so far showed again in the rest of the year", "",
              "| target | point | company-years | all years together | mean of the yearly values | 95% interval over fiscal years | "
              "without FY2019 to FY2021 | by fiscal year | the model's last fit (b, standard error, sd between sectors, rows) | "
              "exploratory: slope with an intercept, and the intercept |",
              "|---|---|---:|---:|---:|---|---:|---|---|---|"]
    for target, by_point in results["carry"].items():
        for point in config.IN_YEAR:
            c = by_point.get(point)
            if not c:
                continue
            num = lambda v: "" if v is None else f"{v:.3f}"                                         # noqa: E731
            last = c["model_last"]
            fit = ("" if last is None else f"{last['b']:.3f}, {last['se']:.3f}, {last['tau']:.2f}, {last['rows']} "
                   f"({last['winsorised_rows']} moved in by the 8-deviation guard; {last['origin']})")
            interval = "too few years" if c["year_interval"] is None else f"{c['year_interval'][0]:.3f} to {c['year_interval'][1]:.3f}"
            lines.append(f"| {names[target]} | {points[point]} | {c['n']} | {num(c['pooled'])} | {num(c['mean_of_years'])} | {interval} | "
                         f"{num(c['pooled_without_FY2019_to_FY2021'])} | {', '.join(f'FY{y}: {v:.2f}' for y, v in c['by_cohort'].items())} | {fit} | "
                         + ("" if c["about_the_average_change"] is None else
                            f"{c['about_the_average_change']['slope']:.3f}, {c['about_the_average_change']['intercept']:+.4f}") + " |")
    for target, by_point in results["targets"].items():
        for point, cell in by_point.items():
            lines += ["", f"## {names[target]}, {points[point]}: {cell['n']} forecasts, {cell['companies']} companies, "
                          f"{len(cell['cohorts'])} fiscal years ({', '.join(f'FY{c}: {n}' for c, n in cell['by_cohort'].items())})"
                          + (f"; by kind of report: {', '.join(f'{k} {n}' for k, n in cell['by_regime'].items())}" if cell["by_regime"] else ""), "",
                      f"| entry | forecasts | CRPS | skill vs {labels[cell['reference']]} | skill vs no change | abs. error of the middle | "
                      "interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |",
                      "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
            for name in labels:
                m = cell["entries"].get(name)
                if m:
                    lines.append(f"| {labels[name]} | {m['n']} | {m['crps']:.5f} | {_pct(m['skill'])} | {_pct(m['skill_rw'])} | {m['mae']:.5f} | "
                                 f"{m['interval80']:.5f} | {m['inside50']} / {m['inside80']} / {m['inside90']} "
                                 f"({100 * m['cov50']:.0f} / {100 * m['cov80']:.0f} / {100 * m['cov90']:.0f}%) | {m['below']} / {m['above']} | "
                                 f"{m['width80']:.5f} | {m['fell_back']} |")
            if not cell["against"]:
                continue
            # (CRPS saved is over all forecasts; the interval over fiscal years is around the mean of the yearly means,
            # each year counting once, so its centre can differ from the first column.)
            lines += ["", "| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | "
                          "years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |",
                      "|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|"]
            for name, against in cell["against"].items():
                for other, c in against.items():
                    kind = "confirmatory" if name == config.PRIMARY else "exploratory: never 'better'"
                    lines.append(f"| {labels[name]} | {labels[other]} | {c['n']} | {c['mean']:+.5f} | {_pct(c['skill'])} | {_pair(c['year_interval'])} | "
                                 f"{'' if c['year_p'] is None else format(c['year_p'], '.3f')} | {_pair(c['company_interval'])} | "
                                 f"{c['wins']} of {c['cohorts']} | {'' if c['detectable'] is None else format(c['detectable'], '.5f')} | "
                                 f"{'' if c['sign_flip_p'] is None else format(c['sign_flip_p'], '.3f')} | {kind} |")
    lines += ["", "## Other readings of `carry` against the mechanical rule (never a verdict)", "",
              "| target | point | reading | forecasts | companies | fiscal years | CRPS saved, as a share | interval over fiscal years | years won |",
              "|---|---|---|---:|---:|---:|---:|---|---:|"]
    for target, by_point in results["sensitivity"].items():
        for point, block in by_point.items():
            for reading, c in block.items():
                lines.append(f"| {names[target]} | {points[point]} | {reading.replace('_', ' ')} | {c['n']} | {c['companies']} | {c['cohorts']} | "
                             f"{_pct(c['skill'])} | {_pct_pair(c['year_interval_skill'])} | {c['wins']} of {c['cohorts']} |")
    lines += ["", "## How much of the narrowing is arithmetic", "",
              "The same company-years at every point compared. The mechanical rule is addition; what it gains through the year is the months "
              "that are no longer a forecast.", "",
              "| target | set | company-years | point | entry | CRPS | as a share of the start | median width of the 80% range | as a share of the start | inside |",
              "|---|---|---:|---|---|---:|---:|---:|---:|---:|"]
    for target, sets in results["narrowing"].items():
        for label, block in sets.items():
            for point, by_entry in block["points"].items():
                for name, m in by_entry.items():
                    lines.append(f"| {names[target]} | {label.replace('_', ' ')} | {block['company_years']} | {points[point]} | {labels[name]} | "
                                 f"{m['crps']:.5f} | {_pct(m['crps_share_of_start'], False)} | {m['width80']:.5f} | "
                                 f"{_pct(m['width_share_of_start'], False)} | {m['inside80']} of {m['n']} |")
    lines += ["", "## What became of every information point", ""]
    keys = sorted({key for by_point in results["funnel"].values() for counts in by_point.values() for key in counts},
                  key=lambda key: (not key.startswith("information"), key.startswith("scored"), key))
    for target, by_point in results["funnel"].items():
        lines += [f"**{names[target]}**", "", "| | " + " | ".join(points[p] for p in by_point) + " |", "|---|" + "---:|" * len(by_point)]
        for key in keys:
            if any(key in counts for counts in by_point.values()):
                lines.append(f"| {key.replace('_', ' ')} | " + " | ".join(str(counts.get(key, "")) for counts in by_point.values()) + " |")
        lines.append("")
    lines += ["## The models against worlds with a known answer (simulation; `python -m nowcast.known`)", "", known.markdown(results["known"])]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--smoke", action="store_true", help="the synthetic in-year panel (CI)")
    parser.add_argument("--check", action="store_true", help="compare with the committed outputs instead of replacing them")
    parser.add_argument("--registered", action="store_true", help="the real in-year panel: the registered run")
    parser.add_argument("--publish", action="store_true", help="also write data/nowcast.json (real data only)")
    parser.add_argument("--republish", action="store_true", help="rewrite data/nowcast.json from nowcast/out/real without computing")
    parser.add_argument("--panel", type=Path, help="another in-year panel directory")
    parser.add_argument("--round1", type=Path, help="round 1's output directory for that panel's annual part")
    parser.add_argument("--out", type=Path, help="output directory")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args(argv)
    here = ROOT / "nowcast" / "out"
    if args.republish:
        publish(json.loads((here / "real" / "nowcast.json").read_text(encoding="utf-8")))
        return 0
    if args.smoke == args.registered:
        parser.error("say which: --smoke (synthetic panel) or --registered (the real panel, the registered run)")
    if args.registered and not (ROOT / "docs" / "NOWCAST.md").exists():
        raise SystemExit("refused: no real outcome is scored before the protocol (docs/NOWCAST.md) is on file")
    panel_directory = args.panel or ROOT / "data" / ("inyear_synthetic" if args.smoke else "inyear")
    round1 = args.round1 or ROOT / "lab" / "out" / ("smoke" if args.smoke else "real")
    final = args.out or here / ("smoke" if args.smoke else "real")
    if args.check:
        import tempfile
        with tempfile.TemporaryDirectory() as scratch:
            run(panel_directory, round1, Path(scratch), False, args.smoke, args.quiet)
            got = (Path(scratch) / "SHA256SUMS").read_text(encoding="utf-8")
            if (final / "tables.md").exists() and _without_note(final / "tables.md") == _without_note(Path(scratch) / "tables.md"):
                got = "".join(f"{sha256(final / 'tables.md')}  tables.md\n" if line.endswith("  tables.md\n") else line
                              for line in got.splitlines(keepends=True))
            undrawn = [name for name in FILES if name.endswith(".png") and not (Path(scratch) / name).stat().st_size]
        wanted = (final / "SHA256SUMS").read_text(encoding="utf-8") if (final / "SHA256SUMS").exists() else ""
        # As in lab/study.py: a PNG's bytes depend on the font library of the machine that drew it, so the check
        # is on the numbers. Every figure is drawn from results.json alone; here it only has to be drawn.
        numbers = lambda text: {line for line in text.splitlines() if not line.endswith(".png")}              # noqa: E731
        differ = sorted({line.split()[1] for line in numbers(got) ^ numbers(wanted)}) + undrawn
        if differ:
            print(f"FAILED: these outputs differ from the committed ones in {final}: {', '.join(differ)}", file=sys.stderr)
            return 1
        print(f"ok: {len(numbers(got))} files equal the committed bytes in {final} (pictures are drawn from them)")
        return 0
    if args.registered and (final / "SHA256SUMS").exists():
        raise SystemExit(f"refused: {final} already holds a registered run; a second run is a deviation (docs/NOWCAST.md, section 11). "
                         "Use --out to write elsewhere and report both.")
    results = run(panel_directory, round1, final, args.publish, args.smoke, args.quiet)
    for target, by_point in results["confirmatory"].items():
        for point, c in by_point.items():
            print(f"{figures.NAMES[target]}, {figures.POINT_NAMES[point]}: {c['verdict']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
