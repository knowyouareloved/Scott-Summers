"""What the yearly evidence of arena/sequential.py can and cannot do, measured before a forecast is locked.

    python -m arena.sequential_power            # writes arena/record/power.json and power.md (about a minute)
    python -m arena.sequential_power --claims   # the same question for P2 and P3, from the workshop's yearly means -> power-claims.md
    python -m arena.sequential_power --check    # exit 1 unless the committed files are what this gives (with --claims: that one)

Everything is simulated; the only real numbers used are study 2's frozen, published scores
(nowcast/out/real/folds.csv.gz): for each past fiscal year the relative scores z of own share against plain sum, revenue
after the half-year report. They set how large a year's common luck is and how companies scatter within a year.

One simulated study = seven past years (only their scatter is used), then `HORIZON` new ones, looked at after each.
A new year's z are a past year's own z (drawn with replacement, so the companies' scatter and their
ties within the year are real), moved to the mean the world gives that year.

Worlds, all with a long-run mean of `mean`:
    normal     a year's luck is normal with the spread seen in the past
    resampled  a year's luck is one of the seven seen, taken from their mean
    break      one year in five is a break three spreads down, the others make up for it
    persist    luck carries over: correlation 0.5 from year to year
    doubled    the new years scatter twice as much as the past ones
`selected` keeps only studies whose seven past years look like a finding (t above 2.45), as ours did.

The row "companies as units" is the test this project does NOT use: the same evidence with every company counted as an
independent observation. It is here to show what goes wrong.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Mapping

import numpy as np
import pandas as pd

from . import sequential as sq

ROOT = Path(__file__).resolve().parents[1]
FOLDS = ROOT / "nowcast" / "out" / "real" / "folds.csv.gz"
OUT = ROOT / "arena" / "record"
SEED = 20261225
STUDIES = 20_000
HORIZON = 6
WORLDS = ("normal", "resampled", "break", "persist", "doubled")
LEVELS = np.arange(1, 20) / 20.0
QCOLS = [f"q{5 * k:02d}" for k in range(1, 20)]


def past_scores(entrant: str = "share", reference: str = "rest", target: str = "R", folds: Path = FOLDS) -> dict[int, np.ndarray]:
    """{fiscal year: z of every company scored at the half-year point} from the frozen table of study 2."""
    table = pd.read_csv(folds, dtype={"code": str}, low_memory=False)
    table = table[(table.point == "H1") & (table.target == target) & table.scored & table.entry.isin([entrant, reference])]
    table = table.assign(crps=sq.crps(table[QCOLS].to_numpy(), LEVELS, table.truth.to_numpy()))
    wide = table.pivot_table(index=["cohort", "code", "fy_end"], columns="entry", values="crps")
    z = pd.Series(sq.relative_score(wide[entrant].to_numpy(), wide[reference].to_numpy()), index=wide.index)
    return {int(year): group.to_numpy() for year, group in z.groupby("cohort")}


def luck(world: str, seen: np.ndarray, shape: tuple[int, int], new_from: int, rng: np.random.Generator) -> np.ndarray:
    """The common luck of each year, long-run mean zero; columns from `new_from` on are the years of the record."""
    spread = float(seen.std(ddof=1))
    centred = seen - seen.mean()
    if world == "resampled":
        return rng.choice(centred, size=shape)
    draw = rng.normal(0.0, spread, size=shape)
    if world == "break":
        return draw + np.where(rng.random(shape) < 0.2, -3.0 * spread, 0.75 * spread)
    if world == "persist":
        for k in range(1, shape[1]):
            draw[:, k] = 0.5 * draw[:, k - 1] + math.sqrt(0.75) * draw[:, k]
        return draw
    if world == "doubled":
        draw[:, new_from:] *= 2.0
    return draw


def many_log_evidence(years: np.ndarray, ss: np.ndarray, df: int) -> np.ndarray:
    """sequential.log_evidence for many studies at once: (n, t) years, (n,) scatters -> (n,). A test holds the two together."""
    out = np.empty(len(years))
    ss = ss * sq.INFLATE ** 2
    grid = np.linspace(-4.0, 4.0, 401)
    t = years.shape[1]
    for start in range(0, len(years), 2000):
        x, a = years[start:start + 2000], ss[start:start + 2000]
        s = np.exp(grid)[None, :] * np.sqrt(a / df)[:, None]
        base = -(df + t) * np.log(s) - (a + (x ** 2).sum(1))[:, None] / (2 * s * s)
        total = x.sum(1)[:, None]
        top = base.max(1, keepdims=True)
        null = np.log(np.exp(base - top).sum(1))
        parts = []
        for theta in sq.THETAS:
            e = base - top + theta * total / s - t * theta * theta / 2
            m = e.max(1, keepdims=True)
            parts.append(m[:, 0] + np.log(np.exp(e - m).sum(1)) - null)
        stacked = np.stack(parts)
        m = stacked.max(0)
        out[start:start + 2000] = m + np.log(np.exp(stacked - m).mean(0))
    return out


def simulate(world: str, mean: float, selected: bool, past: dict[int, np.ndarray], rng: np.random.Generator,
             fixed_past: bool = False, studies: int = STUDIES) -> dict[str, object]:
    """Share of studies whose evidence has reached NEEDED by each year, and the same for the test on companies."""
    seen = np.array([z.mean() for z in past.values()])
    pools = [z - z.mean() for z in past.values()]
    # The spread of yearly means already holds the companies' own scatter, so a year's mean is luck alone.
    want, ss_all, new_all = studies, [], []
    while want > 0:
        size = 40_000
        total = luck(world, seen, (size, len(seen) + HORIZON), len(seen), rng) + mean
        before, new = total[:, :len(seen)], total[:, len(seen):]
        sd = before.std(1, ddof=1)
        keep = sd > 1e-9                # seven equal years: possible when they are drawn from seven
        if selected:
            keep &= before.mean(1) > 2.447 * sd / math.sqrt(len(seen))
        ss_all.append((sd[keep] ** 2 * (len(seen) - 1))[:want])
        new_all.append(new[keep][:want])
        want -= min(int(keep.sum()), want)
    ss, new = np.concatenate(ss_all), np.concatenate(new_all)
    if fixed_past:                      # what the record can do with the past we in fact have
        ss = np.full(len(ss), sq.scatter(seen.tolist())[0])
    reached = np.zeros(len(new), dtype=bool)
    by_year = []
    for t in range(1, HORIZON + 1):
        reached |= many_log_evidence(new[:, :t], ss, len(seen) - 1) >= math.log(sq.NEEDED)
        by_year.append(round(float(reached.mean()), 4))
    row: dict[str, object] = {"world": world, "mean": round(mean, 4), "selected": selected, "own_past": fixed_past,
                              "studies": len(new), "reached_by_year": by_year}
    # The test nobody should use: companies as independent units, evidence for a normal mean with the known company spread.
    spread = float(np.concatenate(pools).std())
    n = int(np.mean([len(p) for p in pools]))
    wrong = np.zeros(len(new), dtype=bool)
    score = np.zeros((len(new), len(sq.THETAS)))
    for t in range(3):
        for k, theta in enumerate(sq.THETAS):
            delta = theta * 0.1         # edges of 0.05 to 0.25 in z
            score[:, k] += (delta * new[:, t] - delta * delta / 2) * n / spread ** 2
        m = score.max(1, keepdims=True)
        wrong |= m[:, 0] + np.log(np.exp(score - m).mean(1)) >= math.log(sq.NEEDED)
    row["companies_as_units_by_year_3"] = round(float(wrong.mean()), 4)
    return row


def stream(row: int) -> np.random.Generator:
    """Every row has its own random numbers, so that one can be repeated without the others."""
    return np.random.default_rng([SEED, row])


def needed_in_one_year(past: dict[int, np.ndarray]) -> float:
    """The mean of z that ONE year would have to show for the evidence to reach NEEDED."""
    seen = [float(z.mean()) for z in past.values()]
    low, high = 0.0, 5.0
    for _ in range(60):
        middle = (low + high) / 2
        low, high = (middle, high) if sq.evidence([middle], seen) < sq.NEEDED else (low, middle)
    return high


def build(studies: int = STUDIES) -> dict[str, object]:
    past = past_scores()
    means = {str(year): round(float(z.mean()), 4) for year, z in past.items()}
    centre = float(np.mean([z.mean() for z in past.values()]))
    false_alarms = [simulate(world, 0.0, selected, past, stream(k), studies=studies)
                    for k, (world, selected) in enumerate((w, s) for w in WORLDS for s in (False, True))]
    power = [simulate(world, share * centre, False, past, stream(100 + k), fixed_past=True, studies=studies)
             for k, (share, world) in enumerate((s, w) for s in (1.0, 0.75, 0.5) for w in ("normal", "resampled", "break"))]
    return {"schema": "tokyo-comps/arena-power@1", "simulated": True, "seed": SEED, "studies": studies, "horizon_registered": 3,
            "thetas": list(sq.THETAS), "inflate": sq.INFLATE, "needed": sq.NEEDED,
            "past": {"comparison": "share against rest, revenue, half year", "companies": {str(y): len(z) for y, z in past.items()},
                     "mean_z_by_year": means, "mean_of_years": round(centre, 4),
                     "spread_of_years": round(float(np.std([z.mean() for z in past.values()], ddof=1)), 4),
                     "spread_of_companies_within_a_year": round(float(np.concatenate([z - z.mean() for z in past.values()]).std()), 4)},
            "mean_z_needed_in_one_year": round(needed_in_one_year(past), 3),
            "if_the_past_repeats": [round(sq.evidence([centre] * t, [float(z.mean()) for z in past.values()]), 2) for t in range(1, HORIZON + 1)],
            "false_alarms": false_alarms, "power": power}


def markdown(result: dict[str, object]) -> str:
    pct = lambda v: f"{100 * v:.1f}%"                                                               # noqa: E731
    lines = ["# What the yearly evidence can do (simulation)", "",
             f"{result['studies']:,} simulated studies a row, seed {result['seed']}. Share of studies whose evidence had reached "
             f"{result['needed']:.0f} by the end of year 1 … {HORIZON}.", "", "## Nothing to find (every hit is a false alarm)", "",
             "| World | Past looked like a finding | 1 | 2 | 3 | 4 | 5 | 6 | companies as units, by year 3 |",
             "|---|---|" + "---:|" * 7]
    for r in result["false_alarms"]:                                                                # type: ignore[attr-defined]
        lines.append(f"| {r['world']} | {'yes' if r['selected'] else 'no'} | " + " | ".join(pct(v) for v in r["reached_by_year"])
                     + f" | {pct(r['companies_as_units_by_year_3'])} |")
    lines += ["", f"One year alone would need a mean z of {result['mean_z_needed_in_one_year']:.2f}; the largest of the seven past years was "
              f"{max(result['past']['mean_z_by_year'].values()):.2f}.",                              # type: ignore[index]
              "If every new year showed exactly the past years' mean, the evidence would read "
              + ", ".join(f"{v:.1f}" for v in result["if_the_past_repeats"]) + " after year 1 … 6.",     # type: ignore[attr-defined]
              "", "## Something to find (with the past we have)", "", "| World | True mean of z | 1 | 2 | 3 | 4 | 5 | 6 |",
              "|---|---:|" + "---:|" * 6]
    for r in result["power"]:                                                                       # type: ignore[attr-defined]
        lines.append(f"| {r['world']} | {r['mean']:.3f} | " + " | ".join(pct(v) for v in r["reached_by_year"]) + " |")
    return "\n".join(lines) + "\n"


def claims_table(pasts: Mapping[str, Mapping[str, float]], studies: int = STUDIES) -> str:
    """How often each claim would be shown by its own evidence, before the gate, if its past yearly means were the truth or half of it."""
    lines = ["# What three years can show for each claim (simulation)", "",
             f"{studies:,} simulated studies a row, seed {SEED}, normal luck with the past years' spread. The order between the claims is left out: "
             "P2 and P3 are opened only after P1 is shown.", "",
             "| Claim | Needed | Past yearly means of z | Mean | Spread | True mean | 1 | 2 | 3 | 4 | 5 | 6 years |", "|---|---:|---|---:|---:|---|" + "---:|" * 6]
    needed = {"P1": 20.0, "P2": 40.0, "P3": 40.0}
    for k, (name, past) in enumerate(sorted(pasts.items())):
        x = np.array(list(past.values()))
        centre, spread = float(x.mean()), float(x.std(ddof=1))
        for j, share in enumerate((1.0, 0.5)):
            new = stream(200 + 10 * k + j).normal(share * centre, spread, (studies, HORIZON))
            reached, by_year = np.zeros(studies, dtype=bool), []
            for t in range(1, HORIZON + 1):
                reached |= many_log_evidence(new[:, :t], np.full(studies, sq.scatter(x.tolist())[0]), len(x) - 1) >= math.log(needed[name])
                by_year.append(f"{100 * reached.mean():.1f}%")
            lines.append(f"| {name} | {needed[name]:.0f} | {', '.join(f'{v:.3f}' for v in x)} | {centre:.3f} | {spread:.3f} | "
                         f"{'as large' if share == 1 else 'half as large'} | " + " | ".join(by_year) + " |")
    return "\n".join(lines) + "\n"


def claims_now() -> str:
    """From the workshop's table and the champions named in its list of entrants."""
    from . import score
    out = ROOT / "arena" / "out"
    entrants = json.loads((out / "entries" / "entrants.json").read_text(encoding="utf-8"))
    champions = {t: next((e["id"] for e in entrants if t in e["champion_of"]), None) for t in ("R", "O")}
    table = pd.read_csv(out / "real" / "folds.csv.gz", dtype={"code": str})
    pasts = score.workshop_pasts(table[table.truth.notna() & table.scored], champions)
    return claims_table({**pasts, "P1": score.workshop_pasts(score.study2_table(range(2019, 2026)), {})["P1"]})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--claims", action="store_true")
    args = parser.parse_args(argv)
    if args.claims:
        files = {"power-claims.md": claims_now()}
    else:
        result = build()
        files = {"power.json": json.dumps(result, indent=1) + "\n", "power.md": markdown(result)}
    if args.check:
        wrong = [name for name, text in files.items() if not (OUT / name).exists() or (OUT / name).read_text(encoding="utf-8") != text]
        print("differs: " + ", ".join(wrong) if wrong else "the committed files are what this gives", file=sys.stderr)
        return 1 if wrong else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        (OUT / name).write_text(text, encoding="utf-8", newline="\n")
    print(list(files.values())[-1])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
