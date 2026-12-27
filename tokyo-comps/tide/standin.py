"""Is the published forecast, 19 numbers a company, enough for a total? The same totals with the locked model's own 199 levels, sampled again.

    python -m tide.standin          # writes tide/out/standin; needs the sampler (arena/requirements.txt), about an hour without a cache

Not part of the check in CI: it is a test of an approximation, made once, and its table is committed.
"""
from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np

from arena import cases, entrants
from lab.study import dump
from nowcast import panel as inyear
from nowcast.study import read_folds

from . import basket, config, flow, study

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tide" / "out" / "standin"


def main() -> int:
    panel = inyear.read(ROOT / "data" / "inyear")
    everything = basket.read(ROOT, "real", panel)
    points = cases.build(panel, read_folds(ROOT / "nowcast" / "out" / "real" / "folds.csv.gz"))
    industries = basket.sectors(everything)
    found: dict[str, Any] = {"schema": "tokyo-comps/tide-standin@1", "draws": config.DRAWS, "rows": [], "chosen": {}, "held": {}}
    for target in ("R", "O"):
        made = entrants.hier_alone(panel, points, target, entrants.Settings(cache=True), lambda line: print(line, file=sys.stderr, flush=True))
        fine = {(c.code, c.fy_end): q for c, q in zip(made.cases, made.fine["hier"]) if q is not None}
        own = [b for b in everything if b.target == target]
        sampled = [replace(b, rows=tuple(replace(r, hier=fine[(r.code, r.fy_end)]) if r.half_day is not None else r for r in b.rows)) for b in own]
        years: tuple[dict[str, Any], dict[str, Any]] = ({}, {})
        for k, now in enumerate(own):
            if now.year not in config.YEARS:
                continue
            seasons = [flow.Season(some[k], flow.learn_all(some[:k], now.opens, industries, config.DRAWS, f"{target} {now.year}"), industries) for some in (own, sampled)]
            for into, one in zip(years, seasons):
                into[str(now.year)] = {"named": {name: {"ways": {way: study.scored(one.total(day, way) / now.last_total, now.truth / now.last_total) for way in config.WAYS}}
                                                 for name, day in config.named_days(now.year).items() if day >= now.opens}}
            for name in ("10 Nov", "30 Nov", "31 May"):
                day = config.named_days(now.year)[name]
                for way in ("apart", "hearing"):
                    (low, mid, high), (low_, mid_, high_) = (np.quantile(s.total(day, way), [0.1, 0.5, 0.9]) for s in seasons)
                    found["rows"].append({"target": target, "year": now.year, "day": name, "way": way, "middle_apart": float(abs(mid - mid_) / (high_ - low_)),
                                          "width_ratio": float((high - low) / (high_ - low_))})
        for kind, into in zip(("published", "sampled"), years):
            found["chosen"][f"{target} {kind}"] = study.choose(into)
            found["held"][f"{target} {kind}"] = {way: [sum(cell["ways"][way]["held"] for y in into.values() for cell in y["named"].values()),
                                                       sum(y["named"]["30 Nov"]["ways"][way]["held"] for y in into.values())] for way in config.WAYS}
    OUT.mkdir(parents=True, exist_ok=True)
    dump(OUT / "standin.json", found)
    lines = ["# Published quantiles against the model's own 199 levels", "", "Totals of fiscal 2019 to 2025 on three days, the same random numbers. Written by `python -m tide.standin`.", "",
             "| | Way | Middle moves by, share of the 80% range: median, largest | Width of the 80% range over the sampled one: median (lowest to highest) |", "|---|---|---:|---:|"]
    for target, title in (("R", "Sales"), ("O", "Operating profit")):
        for way in ("apart", "hearing"):
            rows = [r for r in found["rows"] if r["target"] == target and r["way"] == way]
            moved, ratio = [r["middle_apart"] for r in rows], [r["width_ratio"] for r in rows]
            lines.append(f"| {title} | `{way}` | {100 * np.median(moved):.1f}%, {100 * max(moved):.1f}% | {np.median(ratio):.3f} ({min(ratio):.3f} to {max(ratio):.3f}) |")
    lines += ["", "Would the choice of section 7 have been another? Held: year-days of all named days, and years on 30 November.", "",
              "| | Quantiles | Chosen | `hearing` against `apart`: interval score, CRPS | `apart` held | `hearing` held |", "|---|---|---|---|---|---|"]
    for target, title in (("R", "Sales"), ("O", "Operating profit")):
        for kind in ("published", "sampled"):
            chosen, held = found["chosen"][f"{target} {kind}"], found["held"][f"{target} {kind}"]
            step = next(x for x in chosen["steps"] if x["way"] == "hearing")
            lines.append(f"| {title} | {kind} | `{chosen['way']}` | {step['interval']:.3f}, {step['crps']:.3f} (against `{step['against']}`) | {held['apart'][0]}, {held['apart'][1]} of 7 | {held['hearing'][0]}, {held['hearing'][1]} of 7 |")
    (OUT / "standin.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
