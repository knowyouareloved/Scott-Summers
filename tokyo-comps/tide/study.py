"""One command from the frozen tables to every number of docs/TIDE.md, Part II, and of the page home/tide/.

    python -m tide.study                # the real panel -> tide/out/real (some minutes; no sampler, no network, no key)
    python -m tide.study --check        # ... and fail unless the committed numbers come out again
    python -m tide.study --smoke [--check]      # the same on invented companies

Fiscal 2019 to 2025 are the WORKSHOP: exploratory. Fiscal 2026 is shown as it stood on the panel's last day and is not scored.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
from scipy import stats

from guidance import together
from lab.study import dump, sha256
from nowcast import panel as inyear

from . import basket, config, flow, report
from .basket import Basket

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tide" / "out"
Say = Callable[[str], None]
FILES = ("results.json", "path.csv", "tables.md")
COLUMNS = ("target", "year", "way", "day", "largest", "report", "halves", "years", "halves_of_sales", "years_of_sales", "filed", "low", "q25", "middle", "q75", "high")


def interval_score(low: float, high: float, came: float) -> float:
    """Of an 80% range: its width, plus ten times what the outcome lies outside it."""
    return (high - low) + 10 * max(low - came, 0.0) + 10 * max(came - high, 0.0)


def scored(total: np.ndarray, came: float) -> dict[str, Any]:
    low, mid, high = (float(v) for v in np.quantile(total, [0.1, 0.5, 0.9]))
    return {"low": low, "middle": mid, "high": high, "miss": abs(mid - came), "crps": together.crps(total, came), "held": bool(low <= came <= high),
            "interval": interval_score(low, high, came)}


def spread(total: np.ndarray) -> dict[str, float]:
    return dict(zip(config.SHOWN.values(), (float(v) for v in np.quantile(total, list(config.SHOWN)))))


def change_days(now: Basket, until: dt.date) -> list[dt.date]:
    """The opening day and every later day on which a report of the basket was filed."""
    days = {now.opens} | {day for r in now.rows for day in (r.half_day, r.truth_day) if day is not None}
    return sorted(day for day in days if now.opens <= day <= until)


def standing(season: flow.Season, day: dt.date) -> dict[str, Any]:
    """Who has reported, by number and by last year's sales, and the part of the total that is known."""
    rows, (half, done) = season.basket.rows, season.state(day)
    size = np.array([r.scale for r in rows]) / season.basket.last_sales
    return {"halves": int(np.sum(half | done)), "years": int(np.sum(done)), "halves_of_sales": float(np.sum(size[half | done])), "years_of_sales": float(np.sum(size[done])),
            "filed": float(sum(rows[k].truth for k in np.flatnonzero(done))) / season.basket.last_total}


def largest(now: Basket, day: dt.date) -> dict[str, str]:
    """Of the companies that filed on this day the one with the largest sales last year, and which report it was."""
    filed = [(r.scale, r.code, kind) for r in now.rows for kind, when in (("half", r.half_day), ("year", r.truth_day)) if when == day]
    return {"largest": max(filed)[1], "report": max(filed)[2]} if filed else {"largest": "", "report": ""}


def narrow_from(path: Sequence[dict[str, Any]], way: str, limit: float) -> dict[str, Any] | None:
    """The first day from which the 80% range is never wider than the limit, and whether the truth stayed inside from then on."""
    first = None
    for step in reversed(path):
        if step[way]["high"] - step[way]["low"] > limit:
            break
        first = step
    if first is None:
        return None
    later = path[path.index(first):]
    return {"day": first["day"], "years": first["years"], "halves": first["halves"], "years_of_sales": first["years_of_sales"], "halves_of_sales": first["halves_of_sales"],
            "days_it_held": float(np.mean([step[way]["held"] for step in later]))}


def variogram(season: flow.Season, day: dt.date) -> dict[str, float]:
    """Within industries, on the scores of the companies still open: `together` over `apart`; below 1 the shared parts describe them better."""
    rows, target = season.basket.rows, season.basket.target
    half, _ = season.state(day)
    out = {}
    for way in ("apart", "together"):
        open_, z = season.scores(day, way)
        came = np.array([season.surprise[k] if half[k] else flow.margins.score(rows[k].start, float(np.log(rows[k].truth)) if target == "R" else rows[k].truth / rows[k].scale)
                         for k in open_])
        ind = season.industry[open_]
        out[way] = together.variogram(z[:1000], came, (ind[:, None] == ind[None, :]).astype(float))
    return out


def replay(baskets: Sequence[Basket], now: Basket, industries: Sequence[str], draws: int) -> tuple[flow.Season, dict[str, Any]]:
    learned = flow.learn_all([b for b in baskets if b.year < now.year], now.opens, industries, draws, f"{now.target} {now.year}")
    season = flow.Season(now, learned, industries, draws)
    about = {"companies": len(now.rows), "worth": now.worth(), "left_out": now.left_out, "opens": now.opens.isoformat(), "last_total": now.last_total, "last_sales": now.last_sales,
             "learned": {"resolved": learned.resolved, **{name: {"years": part.years, "year": part.mean[0], "industry": part.mean[1], "stretch": part.mean[2]}
                                                          for name, part in (("news", learned.news), ("surprise", learned.surprise))}}}
    return season, about


def one_year(baskets: Sequence[Basket], now: Basket, industries: Sequence[str], draws: int) -> dict[str, Any]:
    season, out = replay(baskets, now, industries, draws)
    came = now.truth / now.last_total
    same = np.array([not r.restated for r in now.rows])
    last_same, truth_same = sum(r.last for r, s in zip(now.rows, same) if s), sum(r.truth for r, s in zip(now.rows, same) if s)
    out |= {"truth": came, "ends": now.ends().isoformat(), "restated": int(np.sum(~same)), "named": {}, "path": []}
    for name, day in config.named_days(now.year).items():
        if day < now.opens:
            continue
        ways = {way: season.total(day, way) for way in config.WAYS}
        points = {rule: value / now.last_total for rule, value in flow.rules(now, day).items()}
        without = {rule: value for rule, value in flow.rules(now, day, same).items()}
        out["named"][name] = {"day": day.isoformat(), **standing(season, day), "ways": {way: scored(total / now.last_total, came) for way, total in ways.items()},
                              "rules": {rule: {"value": value, "miss": abs(value - came)} for rule, value in points.items()},
                              "not_restated": {**{way: abs(float(np.median(season.total(day, way, same))) - truth_same) / abs(last_same) for way in config.WAYS},
                                               **{rule: abs(value - truth_same) / abs(last_same) for rule, value in without.items()}}}
    for day in change_days(now, now.ends()):
        step: dict[str, Any] = {"day": day.isoformat(), **largest(now, day), **standing(season, day)}
        for way in config.WAYS:
            step[way] = spread(season.total(day, way) / now.last_total)
            step[way]["held"] = bool(step[way]["low"] <= came <= step[way]["high"]) if step["years"] < len(now.rows) else True
        out["path"].append(step)
    out["narrow_from"] = {way: narrow_from(out["path"], way, config.NARROW[now.target]) for way in config.WAYS}
    out["variogram"] = {name: variogram(season, day) for name, day in (("opening", now.opens), ("30 Nov", config.named_days(now.year)["30 Nov"]))}
    return out


def misses_of_rules(baskets: Sequence[Basket]) -> dict[int, dict[str, dict[str, float]]]:
    """Year -> named day -> rule -> outcome minus rule, over last year's total. Years before the replay count too: a rule needs no quantiles."""
    out: dict[int, dict[str, dict[str, float]]] = {}
    for one in baskets:
        if one.year >= config.OPEN_YEAR:
            continue
        out[one.year] = {name: {rule: (one.truth - value) / one.last_total for rule, value in flow.rules(one, day).items()}
                         for name, day in config.named_days(one.year).items() if day >= one.opens}
    return out


def range_of_rule(point: float, past: Sequence[float], came: float) -> dict[str, Any]:
    """Student's t around the rule, as wide as its own past misses."""
    sd, level = math.sqrt(float(np.mean(np.square(past)))), np.arange(1, 400) / 400
    q = point + sd * stats.t.ppf(level, len(past))
    low, high = (point + sd * float(stats.t.ppf(p, len(past))) for p in (0.1, 0.9))
    gap = came - q
    return {"crps": float(2 * np.mean(np.where(gap >= 0, level * gap, (level - 1) * gap))), "held": bool(low <= came <= high), "interval": interval_score(low, high, came),
            "low": low, "high": high, "years": len(past)}


def choose(years: dict[str, Any]) -> dict[str, Any]:
    """Section 7: from `apart` upwards, a further way is taken only if it earns it."""
    def mean(year: dict[str, Any], way: str, score: str) -> float:
        return float(np.mean([cell["ways"][way][score] for cell in year["named"].values()]))

    taken, steps = "apart", []
    for way in config.WAYS[1:]:
        ratio = {score: [mean(y, way, score) / mean(y, taken, score) for y in years.values()] for score in ("interval", "crps")}
        step: dict[str, Any] = {"way": way, "against": taken, "interval": float(np.mean(ratio["interval"])), "better_years": int(np.sum(np.array(ratio["interval"]) < 1)),
                "crps": float(np.mean(ratio["crps"])), "by_year": dict(zip(years, ratio["interval"])),
                "of_means": {score: float(np.mean([mean(y, way, score) for y in years.values()]) / np.mean([mean(y, taken, score) for y in years.values()]))
                             for score in ("interval", "crps")}}
        step["taken"] = bool(step["interval"] < 1 and step["better_years"] >= config.BETTER_YEARS and step["crps"] <= config.CRPS_ALLOWED)
        steps.append(step)
        taken = way if step["taken"] else taken
    return {"way": taken, "steps": steps}


def in_progress(baskets: Sequence[Basket], now: Basket, industries: Sequence[str], draws: int, way: str, last_day: dt.date) -> dict[str, Any]:
    season, out = replay(baskets, now, industries, draws)
    out |= {"as_of": last_day.isoformat(), "way": way, "path": []}
    for day in change_days(now, last_day):
        out["path"].append({"day": day.isoformat(), **largest(now, day), **standing(season, day), **{each: spread(season.total(day, each) / now.last_total) for each in config.WAYS}})
    out["today"] = {**out["path"][-1], "rules": {rule: value / now.last_total for rule, value in flow.rules(now, last_day).items()}}
    return out


def run(name: str, out: Path, draws: int, say: Say) -> None:
    directory = ROOT / "data" / ("inyear" if name == "real" else "inyear_synthetic")
    panel = inyear.read(directory)
    everything = basket.read(ROOT, name, panel)
    industries = basket.sectors(everything)
    # the real panel was built when 25 December had just begun in Japan: it holds what was filed up to the 24th (data/INYEAR.md)
    last_day = config.PANEL_DAY if name == "real" else panel.last_day()
    if panel.last_day() > last_day:
        raise SystemExit(f"the panel holds reports filed after {last_day}")
    results: dict[str, Any] = {"schema": "tokyo-comps/tide@1", "label": report.LABEL, "synthetic": panel.synthetic, "draws": draws, "panel_day": last_day.isoformat(),
                               "sources": {path: sha256(ROOT / path) for path in (f"nowcast/out/{name}/folds.csv.gz", f"arena/out/{name}/folds.csv.gz",
                                                                                  f"data/{directory.name}/facts.csv")}, "targets": {}}
    for target in ("R", "O"):
        own = [b for b in everything if b.target == target]
        years: dict[str, Any] = {}
        for now in own:
            if now.year in config.YEARS and len(now.rows) >= 10 and all(np.all(np.isfinite(r.start)) for r in now.rows):
                years[str(now.year)] = one_year(own, now, industries, draws)
                say(f"{target} {now.year}")
        missed = misses_of_rules(own)
        for year, found in years.items():
            for day, cell in found["named"].items():
                for rule, held in cell["rules"].items():
                    past = [missed[y][day][rule] for y in sorted(missed) if y < int(year) and day in missed[y]]
                    if len(past) >= config.RULE_YEARS:
                        held["range"] = range_of_rule(held["value"], past, found["truth"])
        chosen = choose(years)
        results["targets"][target] = {"years": years, "chosen": chosen}
        for now in own:
            if now.year == config.OPEN_YEAR:
                results["targets"][target]["in_progress"] = in_progress(own, now, industries, draws, chosen["way"], last_day)
    out.mkdir(parents=True, exist_ok=True)
    lines = [",".join(COLUMNS)]
    for target, found in results["targets"].items():
        for year, one in [*found["years"].items(), *([(str(config.OPEN_YEAR), found["in_progress"])] if "in_progress" in found else [])]:
            for step in one.pop("path"):
                for way in config.WAYS:
                    if way in step:
                        cells = {**step, **step[way]}
                        lines.append(",".join([target, year, way, *(f"{cells[c]:.8g}" if isinstance(cells[c], float) else str(cells[c]) for c in COLUMNS[3:])]))
    (out / "path.csv").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    dump(out / "results.json", results)
    (out / "tables.md").write_text(report.tables(json.loads((out / "results.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")


def read_path(folder: Path) -> list[dict[str, Any]]:
    """path.csv with numbers as numbers."""
    with open(folder / "path.csv", encoding="utf-8", newline="") as handle:
        words = COLUMNS[:6]
        return [{key: value if key in words else float(value) for key, value in row.items()} for row in csv.DictReader(handle)]


def differences(a: Any, b: Any, where: str = "") -> list[str]:
    """Where two results differ by more than the last bits of a processor's exponential function can explain."""
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            return [f"{where}: keys {sorted(set(a) ^ set(b))[:4]}"]
        return [line for key in a for line in differences(a[key], b[key], f"{where}/{key}")]
    if isinstance(a, list) and isinstance(b, list):
        return [f"{where}: length"] if len(a) != len(b) else [line for k, (x, y) in enumerate(zip(a, b)) for line in differences(x, y, f"{where}/{k}")]
    if isinstance(a, float) and isinstance(b, (float, int)) or isinstance(b, float) and isinstance(a, int):
        return [] if math.isclose(a, b, rel_tol=1e-6, abs_tol=2e-8) else [f"{where}: {a} and {b}"]
    return [] if a == b else [f"{where}: {a} and {b}"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0] if __doc__ else None)
    parser.add_argument("--smoke", action="store_true", help="invented companies")
    parser.add_argument("--check", action="store_true", help="compare with the committed numbers instead of replacing them")
    args = parser.parse_args(argv)
    say: Say = lambda line: print(line, file=sys.stderr, flush=True)                                # noqa: E731
    name, draws = ("smoke", 500) if args.smoke else ("real", config.DRAWS)
    if not args.check:
        run(name, OUT / name, draws, say)
        return 0
    with tempfile.TemporaryDirectory() as scratch:
        run(name, Path(scratch), draws, lambda line: None)
        read = lambda folder: json.loads((folder / "results.json").read_text(encoding="utf-8"))     # noqa: E731
        differ = differences(read(Path(scratch)), read(OUT / name)) + differences(read_path(Path(scratch)), read_path(OUT / name), "path.csv")
        if report.tables(read(OUT / name)) != (OUT / name / "tables.md").read_text(encoding="utf-8"):
            differ.append("tables.md is not what results.json gives")
    for line in differ[:10]:
        print(f"FAILED {line}", file=sys.stderr)
    if not differ:
        print(f"ok: the committed numbers in {OUT / name} come out again")
    return 1 if differ else 0


if __name__ == "__main__":
    raise SystemExit(main())
