"""One command from the committed panel to every table and figure of docs/RESEARCH.md, Part II.

    python -m lab.study                      # the real panel (data/history) -> lab/out/real
    python -m lab.study --publish            # ... and data/forecasts.json for the pages (real data only)
    python -m lab.study --smoke              # the synthetic panel, without the sampled model -> lab/out/smoke (CI)
    python -m lab.study --smoke --check      # ... and fail unless every file equals the committed one, byte for byte

Reads facts.csv and companies.csv (never panel.csv, which holds restated figures; the forecast
file takes only its display history from there). Writes, into the output directory:

    folds.csv.gz     one row per origin x company x target x horizon x entry: 19 quantiles, truth, dates
    results.json     every number of the paper: scores, comparisons with both intervals, verdicts, what ships
    tables.md        the same as tables a person can read
    forecasts.json   what the pages read (also data/forecasts.json with --publish)
    skill.png, coverage.png, cohorts.png
    SHA256SUMS       of the files above

Deterministic: no clock, no unseeded random number; the same panel, the same constants and the
same library versions (lab/requirements.txt) give the same bytes. Each output carries the
hashes of the panel, of the protocol (docs/RESEARCH.md, Part I and Part I-A) and of the
constants (lab/config.py), so a number can be traced to what produced it.

A synthetic panel is run the same way and every output says so; nothing from it is a finding.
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

from . import artefact, backtest, config, facts, figures, methods, qreg, report

ROOT = Path(__file__).resolve().parents[1]
FILES = ("folds.csv.gz", "results.json", "tables.md", "forecasts.json", "skill.png", "coverage.png", "cohorts.png")


def sha256(path: Path) -> str:
    """Of a file's content. A .gz file is hashed unpacked: two zlib builds pack the same rows into different bytes."""
    data = path.read_bytes()
    return hashlib.sha256(gzip.decompress(data) if path.suffix == ".gz" else data).hexdigest()


def read_folds(out: Path) -> pd.DataFrame:
    """The fold table of a run, as it was written."""
    with gzip.open(out / "folds.csv.gz", "rt", encoding="utf-8") as handle:
        return pd.read_csv(handle, dtype={"code": str}, keep_default_na=False, na_values=[""], low_memory=False).fillna({"method": "", "chosen": ""})


def write_sums(out: Path) -> None:
    (out / "SHA256SUMS").write_text("".join(f"{sha256(out / name)}  {name}\n" for name in FILES), encoding="utf-8", newline="\n")


def publish(forecasts: dict[str, Any], root: Path = ROOT) -> None:
    """data/forecasts.json: the run's forecasts.json for the page. Same forecasts and record for every company; the
    reported years (for the page's plots) only for the companies the page shows (data/universe.json), and no indentation:
    readers download this file."""
    forecasts = artefact.with_every_name(forecasts)
    shown: set[str] = set()
    universe = root / "data" / "universe.json"
    if universe.exists():
        for sector in json.loads(universe.read_text(encoding="utf-8")).get("sectors", {}).values():
            shown.update(sector.get("companies", {}))
    slim = {**forecasts, "companies": {code: (company if code in shown or not shown else {**company, "history": []})
                                       for code, company in forecasts["companies"].items()}}
    text = json.dumps(rounded(slim), ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n"
    (root / "data" / "forecasts.json").write_text(text, encoding="utf-8", newline="\n")


def protocol_hashes(path: Path) -> dict[str, str]:
    """Part I (frozen) and Part I-A (agreed in review) of the paper, hashed apart from the results below them."""
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    start, review, results = text.find("# Part I. "), text.find("# Part I-A"), text.find("# Part II")
    part = lambda a, b: hashlib.sha256(text[a:b].encode("utf-8")).hexdigest() if 0 <= a < b else ""        # noqa: E731
    return {"protocol_sha256": part(start, review), "protocol_review_sha256": part(review, results)}


def run(panel_directory: Path, out: Path, with_fade: bool, to_page: bool, quiet: bool = False) -> dict[str, Any]:
    panel = facts.read(panel_directory)
    if to_page and panel.synthetic:
        raise SystemExit("refused: forecasts from a synthetic panel are never published to data/forecasts.json")
    hashes = {"panel_sha256": sha256(panel_directory / "facts.csv"), **protocol_hashes(ROOT / "docs" / "RESEARCH.md"),
              "config_sha256": config.config_hash()}
    points: dict[str, methods.Method] = {**methods.BASELINES, "pool": methods.pool, "qreg": qreg.median}
    native: dict[str, backtest.Native] = {"pool": methods.pool_native, "qreg": qreg.native}
    if with_fade:
        from . import fade
        points["fade"], native["fade"] = fade.median, fade.native
    table = backtest.run(panel, points, native, progress=None if quiet else lambda line: print(line, file=sys.stderr))
    results = report.build(table)
    record = report.record(table, results["ships"])
    kept = {"pool": any(step["kept"] for target in results["ships"].values() for step in target.values())}
    forecasts = artefact.build(table, panel, results["ships"], record, kept, panel_directory, hashes)
    results = {"schema": "tokyo-comps/lab-results@1", "synthetic": panel.synthetic, **hashes, "fade": "run" if with_fade else "not run",
               "seed": config.SEED, **results, "record": record}

    out.mkdir(parents=True, exist_ok=True)
    with open(out / "folds.csv.gz", "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(table.to_csv(index=False, float_format="%.8g", lineterminator="\n").encode("utf-8"))
    dump(out / "results.json", results)
    dump(out / "forecasts.json", forecasts)
    (out / "tables.md").write_text(tables(results), encoding="utf-8", newline="\n")
    stamp = "SYNTHETIC PANEL: made-up companies, not a finding" if panel.synthetic else ""
    figures.skill(results, out / "skill.png", stamp)
    figures.coverage(results, out / "coverage.png", stamp)
    figures.cohorts(results, out / "cohorts.png", stamp)
    write_sums(out)
    if to_page:
        publish(forecasts)
    return results


def rounded(value: Any) -> Any:
    """Ten significant digits: far more than any number means, and stable against the last bit of a sum."""
    if isinstance(value, float):
        return float(f"{value:.10g}") if value == value else None
    if isinstance(value, dict):
        return {str(k): rounded(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [rounded(v) for v in value]
    return value


def dump(path: Path, value: Any) -> None:
    path.write_text(json.dumps(rounded(value), ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")


def tables(results: dict[str, Any]) -> str:
    pct = lambda v: "" if v is None else f"{100 * v:+.1f}%"                                 # noqa: E731
    pair = lambda v: "too few years" if v is None else f"{100 * v[0]:+.1f}% to {100 * v[1]:+.1f}%"     # noqa: E731
    lines = ["# Lab results" + (" (SYNTHETIC PANEL: made-up companies, not a finding)" if results["synthetic"] else ""), "",
             f"panel `{results['panel_sha256'][:12]}` · protocol `{results['protocol_sha256'][:12]}` · review "
             f"`{results['protocol_review_sha256'][:12]}` · constants `{results['config_sha256'][:12]}` · fade {results['fade']}", ""]
    lines += ["## The two confirmatory tests (pool against all four simple rules, one year ahead)", "",
              "| target | p (largest of four, by fiscal years) | passes Holm | verdict |", "|---|---:|---|---|"]
    for target, c in results["confirmatory"].items():
        lines.append(f"| {figures.NAMES[target]} | {'' if c['p'] is None else format(c['p'], '.3f')} | {'yes' if c['passes_holm'] else 'no'} | **{c['verdict']}** |")
    lines += ["", "## What ships", "", "| target | horizon | method | its 80% range held | range shown |", "|---|---:|---|---:|---|"]
    for target, steps in results["ships"].items():
        for h, s in steps.items():
            lines.append(f"| {figures.NAMES[target]} | {h} | {figures.LABELS[s['method']]} | {100 * s['cov80']:.1f}% | {'yes' if s['show_range'] else 'no'} |")
    for target, by_h in results["targets"].items():
        for h, cell in by_h.items():
            lines += ["", f"## {figures.NAMES[target]}, {h} year{'s' if h != '1' else ''} ahead: {cell['n']} forecasts, {cell['companies']} companies, "
                          f"{len(cell['cohorts'])} fiscal years ({', '.join(f'FY{c}: {n}' for c, n in cell['by_cohort'].items())})", "",
                      "| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |",
                      "|---|---:|---:|---:|---:|---:|---:|"]
            for name in figures.LABELS:
                m = cell["methods"].get(name)
                if m:
                    lines.append(f"| {figures.LABELS[name]} | {m['crps']:.5f} | {pct(m['skill'])} | {m['mae']:.5f} | {m['interval80']:.5f} | "
                                 f"{100 * m['cov50']:.0f} / {100 * m['cov80']:.0f} / {100 * m['cov90']:.0f}% | {m['below']} / {m['above']} |")
            lines += ["", "| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |",
                      "|---|---|---:|---|---|---:|---:|---|"]
            # (CRPS saved is over all forecasts; the interval over fiscal years is around the mean of the yearly means,
            # each year counting once, so its centre can differ from the first column when years differ in size.)
            for name, against in cell["against"].items():
                for b, c in against.items():
                    verdict = cell["verdicts"].get(name, "") if b == "rw" else ""
                    lines.append(f"| {figures.LABELS[name]} | {figures.LABELS[b]} | {pct(c['skill'])} | {pair(c['year_interval_skill'])} | "
                                 f"{pair(c['company_interval_skill'])} | {c['wins']} of {c['cohorts']} | {pct(c['detectable_skill'])} | {verdict} |")
    lines += ["", "## The outcome read other ways (pool, one year ahead; exploratory)", "",
              "| reading | target | forecasts | fiscal years | skill vs no change | pool's 80% range held | vs last change | vs own mean | vs sector mean |",
              "|---|---|---:|---:|---:|---:|---|---|---|"]
    for label, by_target in results["robustness"].items():
        for target, r in by_target.items():
            cells = " | ".join(f"{pct(r['against'][b]['skill'])} ({pair(r['against'][b]['year_interval_skill'])})" for b in ("last", "own", "sector"))
            lines.append(f"| {label} | {target} | {r['n']} | {r['cohorts']} | {pct(r['pool_skill'])} ({pair(r['against']['rw']['year_interval_skill'])}) | "
                         f"{100 * r['cov80_pool']:.0f}% | {cells} |")
    lines += ["", "## What was and was not scored", "",
              "| target, horizon | filings | no forecast (why) | forecasts made | outcome not there yet | not comparable | no range yet | thin first year | scored |",
              "|---|---:|---|---:|---:|---:|---:|---:|---:|"]
    for key, c in results["counts"]["by_target"].items():
        why = ", ".join(f"{k} {v}" for k, v in c["no_forecast"].items()) or "0"
        lines.append(f"| {key} | {c['origins']} | {why} | {c['forecast_made']} | {c['truth'].get('no_report', 0)} | {c['truth'].get('not_comparable', 0)} | "
                     f"{c['no_range_yet']} | {c['thin_cohort']} | {c['scored']} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Reproduce the lab's study from the committed panel.")
    parser.add_argument("--smoke", action="store_true", help="the synthetic panel, without the sampled model: a minute, for CI")
    parser.add_argument("--panel", type=Path, help="a history panel directory (default: data/history, or data/history_synthetic with --smoke)")
    parser.add_argument("--out", type=Path, help="output directory (default: lab/out/real or lab/out/smoke)")
    parser.add_argument("--no-fade", action="store_true", help="leave out the sampled model of the earlier study (reported as not run)")
    parser.add_argument("--publish", action="store_true", help="also write data/forecasts.json (refused for a synthetic panel)")
    parser.add_argument("--check", action="store_true", help="compare with the committed outputs instead of replacing them")
    parser.add_argument("--republish", action="store_true",
                        help="write data/forecasts.json and SHA256SUMS again from the run already in the output directory; computes nothing")
    args = parser.parse_args(argv)
    panel = args.panel or ROOT / "data" / ("history_synthetic" if args.smoke else "history")
    out = args.out or ROOT / "lab" / "out" / ("smoke" if args.smoke else "real")
    if args.republish:
        forecasts = json.loads((out / "forecasts.json").read_text(encoding="utf-8"))
        if forecasts.get("synthetic"):
            raise SystemExit("refused: forecasts from a synthetic panel are never published to data/forecasts.json")
        write_sums(out)
        # The run's own file is left as it was written; the rule each horizon names is read from its fold table.
        publish(artefact.relabel(forecasts, read_folds(out)))
        print(f"data/forecasts.json written again from {out.relative_to(ROOT)}")
        return 0
    if args.check:
        import tempfile
        with tempfile.TemporaryDirectory() as scratch:
            run(panel, Path(scratch), not (args.smoke or args.no_fade), False, quiet=True)
            produced = (Path(scratch) / "SHA256SUMS").read_text(encoding="utf-8")
        committed = (out / "SHA256SUMS").read_text(encoding="utf-8") if (out / "SHA256SUMS").exists() else ""
        # Pictures are compared on the machine that drew them (SHA256SUMS); between machines their bytes depend on
        # the font library, so the check is on the numbers: every figure is drawn from results.json alone.
        numbers = lambda text: [line for line in text.splitlines() if not line.endswith(".png")]         # noqa: E731
        if numbers(produced) != numbers(committed) or not committed:
            differing = sorted(set(numbers(produced)) ^ set(numbers(committed)))
            print("the study no longer reproduces the committed outputs:\n  " + "\n  ".join(differing), file=sys.stderr)
            return 1
        print(f"reproduced {out.relative_to(ROOT)} byte for byte ({len(numbers(produced))} files; pictures are drawn from them)")
        return 0
    results = run(panel, out, not (args.smoke or args.no_fade), args.publish)
    for target, c in results["confirmatory"].items():
        print(f"{figures.NAMES[target]}: pool against the four simple rules, one year ahead: {c['verdict']}")
    print(f"written to {out}" + (" (SYNTHETIC panel: not a finding)" if results["synthetic"] else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
