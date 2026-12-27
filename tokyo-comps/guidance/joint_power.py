"""Which score can tell a right model of dependence from a wrong one, with as many companies and years as we have (docs/UNSEEN.md, section 6).

    python -m guidance.joint_power            # writes guidance/record/joint.json and joint.md (a few minutes)
    python -m guidance.joint_power --check    # exit 1 unless the committed files are what this gives

Everything is made up. Every company has a standard normal forecast that is right by itself; all companies of a year share a part of their variance, those of an
industry another part. Two forecasters give every company that same right forecast. One knows the shared parts exactly, the other takes the companies as
independent. How often does a score of ONE year, and of the mean of SEVEN years, put the first one ahead? Half would be a coin.
"""
from __future__ import annotations

import argparse
import json
import math
import sys

import numpy as np

from .power import OUT

SEED = 20261229
YEARS, DRAWS, REPEATS = 1400, 800, 7
SHAPES = ((119, 17), (1000, 33))
SHARES = ((0.1, 0.2), (0.05, 0.1))              # (the year's part, the industry's part) of the variance
SCORES = ("energy", "variogram, all pairs", "variogram, same industry", "CRPS of the total")


def crps(draws: np.ndarray, truth: float) -> float:
    x = np.sort(draws)
    n = len(x)
    return float(np.abs(x - truth).mean() - ((2 * np.arange(1, n + 1) - n - 1) * x).sum() / (n * (n - 1)))


def energy(draws: np.ndarray, truth: np.ndarray) -> float:
    return float(np.linalg.norm(draws - truth, axis=1).mean() - 0.5 * np.linalg.norm(draws - np.roll(draws, len(draws) // 2, axis=0), axis=1).mean())


def one_year(industry: np.ndarray, year: float, group: float, rng: np.random.Generator) -> list[float]:
    """score of "independent" - score of the true model, for the four scores; above zero where the truth is ahead."""
    n, g = len(industry), int(industry.max()) + 1
    own = rng.normal(size=(DRAWS + 1, n))
    moved = np.sqrt(year) * rng.normal(size=(DRAWS + 1, 1)) + np.sqrt(group) * rng.normal(size=(DRAWS + 1, g))[:, industry] + np.sqrt(1 - year - group) * own
    truth, right, alone = moved[0], moved[1:], own[1:]              # the same noise in both, so that only the dependence differs
    # A pair's |x_i - x_j|^0.5 has a mean that depends only on the variance of the difference: known exactly, no draws needed.
    half = 2 ** 0.25 * math.gamma(0.75) / math.gamma(0.5)           # E|N(0,1)|^0.5
    first, second = np.triu_indices(n, 1)
    if len(first) > 20_000:
        keep = rng.choice(len(first), 20_000, replace=False)
        first, second = first[keep], second[keep]
    same = industry[first] == industry[second]
    came = np.sqrt(np.abs(truth[first] - truth[second]))
    expected = half * np.where(same, 2 * (1 - year - group), 2 * (1 - year)) ** 0.25
    plain = half * 2 ** 0.25
    gain = (came - plain) ** 2 - (came - expected) ** 2
    return [energy(alone, truth) - energy(right, truth), float(gain.mean()), float(gain[same].mean()),
            crps(alone.mean(1), float(truth.mean())) - crps(right.mean(1), float(truth.mean()))]


def build(years: int = YEARS) -> dict[str, object]:
    rows = []
    for k, (n, g) in enumerate(SHAPES):
        for j, (year, group) in enumerate(SHARES):
            rng = np.random.default_rng([SEED, k, j])
            many = years if n < 500 else years // 2
            gains = np.array([one_year(np.arange(n) % g, year, group, rng) for _ in range(many)])
            seven = gains[: many // REPEATS * REPEATS].reshape(-1, REPEATS, len(SCORES)).mean(1)
            rows.append({"companies": n, "industries": g, "year_share": year, "industry_share": group, "years": many,
                         "one_year": dict(zip(SCORES, np.round((gains > 0).mean(0), 3).tolist())),
                         "seven_years": dict(zip(SCORES, np.round((seven > 0).mean(0), 3).tolist()))})
    return {"schema": "tokyo-comps/joint-power@1", "simulated": True, "seed": SEED, "draws": DRAWS, "rows": rows}


def markdown(result: dict[str, object]) -> str:
    rows: list[dict] = result["rows"]                                                               # type: ignore[assignment]
    lines = ["# Which score notices how companies move together (simulation)", "",
             "How often the forecaster who knows the dependence exactly is put ahead of the one who takes companies as independent. 50% is a coin.", "",
             "| Companies | Industries | Shared by the year / the industry | Over | " + " | ".join(SCORES) + " |", "|---:|---:|---|---|" + "---:|" * len(SCORES)]
    for r in rows:
        for key, name in (("one_year", "one year"), ("seven_years", "seven years")):
            lines.append(f"| {r['companies']} | {r['industries']} | {r['year_share']:.2f} / {r['industry_share']:.2f} | {name} | "
                         + " | ".join(f"{100 * r[key][s]:.0f}%" for s in SCORES) + " |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    result = build()
    files = {"joint.json": json.dumps(result, separators=(",", ":")) + "\n", "joint.md": markdown(result)}
    if args.check:
        wrong = [name for name, text in files.items() if not (OUT / name).exists() or (OUT / name).read_text(encoding="utf-8") != text]
        print("differs: " + ", ".join(wrong) if wrong else "the committed files are what this gives", file=sys.stderr)
        return 1 if wrong else 0
    for name, text in files.items():
        (OUT / name).write_text(text, encoding="utf-8", newline="\n")
    print(files["joint.md"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
