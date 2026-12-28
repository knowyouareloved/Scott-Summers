"""`tree` against worlds with a known answer (docs/SCALE.md, section 6). Nothing here is a real company.

    python -m guidance.scale.known             # -> out/known (about an hour on two shared cores)

1. calibration   300 panels drawn from the priors: is every shared number, a teacher's and a hidden company's level, and the open year where it should be?
2. market        1,734 companies, ten years: are the numbers put in found, how long does it take, and how much memory?
3. curve         such markets, forecast for hidden companies by 50 to 1,387 others: what do more companies bring when the form of the model is right?
"""
from __future__ import annotations

import argparse
import hashlib
import json
import resource
import time
from pathlib import Path
from typing import Any, Callable

import numpy as np
from scipy import special, stats

from arena import config as arena_config, native
from lab.study import dump

from . import tree, world

OUT = Path(__file__).resolve().parent / "out" / "known"
SEED = 20261228
LEVELS = np.array(arena_config.QUANTILES)
# Two worlds near what `hier` had learned of the 136 (the middle of its posterior for sales and for profit, October 2024; no score was looked at), with the new parts switched on
CENTRE = {"sales": dict(logit_rho=0.12, log_tau_a=-0.88, log_tau_m=-1.2, log_tau_c=-2.2, log_tau_v=-1.6, log_tau_u=-1.55, lam=-0.9, kappa=0.0, d=0.15, log_tau_omega=-0.49, log_tau_h=-1.08, log_nu=0.08, m0=0.75, c0=0.23),
          "profit": dict(logit_rho=1.03, log_tau_a=-2.05, log_tau_m=-1.07, log_tau_c=-1.53, log_tau_v=-1.6, log_tau_u=-1.92, lam=0.12, kappa=0.0, d=0.15, log_tau_omega=-0.15, log_tau_h=-1.18, log_nu=1.56, m0=-0.12, c0=0.6)}


def vector(numbers: dict[str, float]) -> np.ndarray:
    return np.array([numbers[name] for name in tree.SHARED])


def calibration(repeats: int) -> dict[str, Any]:
    ranks: dict[str, list[float]] = {}
    inside: list[bool] = []
    unmixed = 0
    for k in range(repeats):
        rng = np.random.default_rng([SEED, 1, k])
        shared = world.from_prior(rng)
        w = world.make(rng, 40, 5, 5, shared, hidden=0.25)
        fit = tree.fit(w.panel, 1.0, (SEED, 1, k), warmup=500, draws=495, thin=6, levels=True)
        unmixed += not fit.mixed
        assert fit.levels is not None
        teacher, hidden = (int(np.flatnonzero(w.panel.teaches == on)[0]) for on in (True, False))
        found = {**{name: (shared[j], fit.shared[:, j]) for j, name in enumerate(tree.SHARED)}, "the newest finished year": (w.year[4], fit.years[:, 4]),
                 "one industry's carry": (w.industry[0, 1], fit.industries[:, 0, 1]), "a teacher's level": (w.level[teacher], fit.levels[:, 0, teacher]),
                 "a hidden company's level": (w.level[hidden], fit.levels[:, 0, hidden])}
        for name, (true, draws) in found.items():
            ranks.setdefault(name, []).append(float(np.sum(draws[9::10] < true)) / 100)            # 99 thinned draws: 0 .. 99
        for name, who in (("open year, teacher", teacher), ("open year, hidden company", hidden)):
            level = np.mean(special.stdtr(fit.nu, (w.truth[who] - fit.centre[:, who]) / fit.scale[:, who]))
            ranks.setdefault(name, []).append(min(float(level), 0.999999))
    rows: dict[str, dict[str, Any]] = {}
    for name, values in ranks.items():
        counts = np.bincount((np.array(values) * 10).astype(int), minlength=10)
        rows[name] = {"counts": counts.tolist(), "p": float(stats.chisquare(counts).pvalue)}
    order = sorted(rows, key=lambda n: rows[n]["p"])
    worst = 0.0
    for place, name in enumerate(order):
        worst = max(worst, min(1.0, rows[name]["p"] * (len(order) - place)))
        rows[name]["holm"] = worst
    return {"repeats": repeats, "not_mixed": unmixed, "quantities": rows}


def market(name: str, companies: int, repeats: int) -> dict[str, Any]:
    shared, hits, held, seconds, rhats, sizes = vector(CENTRE[name]), np.zeros(len(tree.SHARED)), [], [], [], []
    for k in range(repeats):
        w = world.make(np.random.default_rng([SEED, 2, k]), companies, 30, 9, shared)
        start = time.perf_counter()
        fit = tree.fit(w.panel, 1.0, (SEED, 2, k))
        seconds.append(time.perf_counter() - start)
        rhats.append(fit.rhat)
        sizes.append(fit.ess)
        low, high = np.quantile(fit.shared, [0.05, 0.95], axis=0)
        hits += (low <= shared) & (shared <= high)
        level = np.mean(special.stdtr(fit.nu[:, None], (w.truth - fit.centre) / fit.scale), axis=0)
        held.append(float(np.mean((level > 0.1) & (level < 0.9))))
    return {"world": name, "companies": companies, "company_years": len(w.panel.w), "repeats": repeats, "inside_90": dict(zip(tree.SHARED, map(int, hits))), "held80": held,
            "rhat": max(rhats), "ess": min(sizes), "seconds": [min(seconds), max(seconds)], "peak_mb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024}


def curve(name: str, repeats: int, sizes: tuple[int, ...] = (14, 27, 55, 109, 200, 400, 800, 1387)) -> dict[str, Any]:
    """Every world has its own luck, so the sizes are compared within a world."""
    shared = vector(CENTRE[name])
    rows = []
    for k in range(repeats):
        rng = np.random.default_rng([SEED, 3, k])
        w = world.make(rng, 1734, 30, 8, shared)
        order = rng.permutation(1734)
        test = np.sort(order[1387:])
        found = {}
        for size in sizes:
            teaches = np.zeros(1734, dtype=bool)
            teaches[order[:size]] = True
            keep = np.sort(np.concatenate([order[:size], test]))
            fit = tree.fit(world.part(w, keep, teaches, test), 1.0, (SEED, 3, k, size))
            quantiles = np.array([fit.quantiles(j, LEVELS) for j in range(len(test))])
            gap = w.truth[test][:, None] - quantiles
            found[size] = [float(2 * np.mean(np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap))), float(np.mean((quantiles[:, 1] <= w.truth[test]) & (w.truth[test] <= quantiles[:, 17])))]
        rows.append(found)
    table = {}
    for size in sizes:
        ratio = np.array([r[size][0] / r[sizes[-1]][0] for r in rows])
        table[str(size)] = {"of_largest": float(ratio.mean()), "sd_between_worlds": float(ratio.std(ddof=1)), "held80": float(np.mean([r[size][1] for r in rows])),
                            "held80_lowest_and_highest": [float(min(r[size][1] for r in rows)), float(max(r[size][1] for r in rows))]}
    return {"world": name, "repeats": repeats, "sizes": table}


def kept(name: str, make: Callable[[], Any]) -> Any:
    """A finished part stays in the private cache under the hash of the code, so that a run that was stopped goes on."""
    here = Path(__file__).resolve().parent
    key = hashlib.sha256(name.encode() + b"".join((here / file).read_bytes() for file in ("tree.c", "tree.py", "world.py", "known.py")))
    path = native.cache_directory() / f"scale-known-{key.hexdigest()[:24]}.json"
    if not path.exists():
        path.with_suffix(".part").write_text(json.dumps(make()), encoding="utf-8")
        path.with_suffix(".part").replace(path)
        print(f"done: {name}", flush=True)
    return json.loads(path.read_text(encoding="utf-8"))


def markdown(r: dict[str, Any]) -> str:
    c = r["calibration"]
    out = ["# `tree` against known answers", "", "Invented companies. Made by `python -m guidance.scale.known`.", "", f"## Calibration, {c['repeats']} panels drawn from the priors", "",
           "How often the true value fell into each tenth of its posterior; the share of chance after Holm's correction.", "", "| | ten tenths | p | Holm |", "|---|---|---:|---:|"]
    out += [f"| {name} | {' '.join(map(str, v['counts']))} | {v['p']:.3f} | {v['holm']:.3f} |" for name, v in c["quantities"].items()]
    out += ["", f"{c['not_mixed']} of the fits had an R-hat above 1.05 or fewer than 100 effective draws; they are in the table.", "", "## A whole market", "",
            "| World | companies | company-years | seconds a fit (two chains side by side, other work running) | peak memory, MB | worst R-hat | smallest effective size | true numbers inside their 90% range | 80% range of the open year held, by world |", "|---|---:|---:|---:|---:|---:|---:|---:|---|"]
    out += [f"| {m['world']} | {m['companies']} | {m['company_years']} | {m['seconds'][0]:.0f} to {m['seconds'][1]:.0f} | {m['peak_mb']} | {m['rhat']:.3f} | {m['ess']:.0f} | {sum(m['inside_90'].values())} of {len(m['inside_90']) * m['repeats']} | "
            + ", ".join(f"{100 * h:.0f}%" for h in m["held80"]) + " |" for m in r["markets"]]
    out += ["", "## What more training companies bring when the model is right", "", "CRPS for 347 hidden companies over that with 1,387 in training; 80% held on average, and in the worst and best world.", ""]
    names = [one["world"] for one in r["curves"]]
    out += ["| Training companies | " + " | ".join(f"{n}: CRPS (sd between worlds) | 80% held" for n in names) + " |", "|---:|" + "---:|---:|" * len(names)]
    for size in sorted(r["curves"][0]["sizes"], key=int):
        cells = [one["sizes"][size] for one in r["curves"]]
        out.append(f"| {size} | " + " | ".join(f"{v['of_largest']:.3f} ({v['sd_between_worlds']:.3f}) | {100 * v['held80']:.0f}% ({100 * v['held80_lowest_and_highest'][0]:.0f} to {100 * v['held80_lowest_and_highest'][1]:.0f})" for v in cells) + " |")
    out += ["", f"{r['curves'][0]['repeats']} worlds each."]
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quick", action="store_true", help="a few repeats, printed and not written")
    args = ap.parse_args(argv)
    many, few, worlds = (20, 1, 2) if args.quick else (300, 5, 8)
    result: dict[str, Any] = {"schema": "tokyo-comps/scale-known@1", "calibration": kept(f"calibration {many}", lambda: calibration(many)),
                              "markets": [kept(f"market {name} {few}", lambda n=name: market(n, 1734, few)) for name in CENTRE],           # type: ignore[misc]
                              "curves": [kept(f"curve {name} {worlds}", lambda n=name: curve(n, worlds)) for name in CENTRE]}              # type: ignore[misc]
    if args.quick:
        print(markdown(result))
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    dump(OUT / "known.json", json.loads(json.dumps(result)))
    (OUT / "known.md").write_text(markdown(json.loads((OUT / "known.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
