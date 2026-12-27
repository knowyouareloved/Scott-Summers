"""Which score notices that sales and profit go together? Decided on invented company-years, before any real table (docs/NEXT.md, section 4).

    python -m guidance.next.pair_power            # writes guidance/next/record/pair.json and pair.md (about a minute)
    python -m guidance.next.pair_power --check

The world: every company-year is a pair with heavy tails, a correlation, and a scale the forecaster knows. Three forecasters have the right
two margins: one knows the correlation, one says "independent", one says "the same". A score is good if it puts the first one ahead.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from scipy import special

from lab.study import dump, rounded

HERE = Path(__file__).resolve().parent / "record"
SEED = 20261228
YEARS, COMPANIES, STUDIES, DRAWS = 7, 109, 100, 100       # 109: the 762 scored pairs of the workshop over seven years
CORRELATIONS = (0.2, 0.4, 0.6)
SCORES = ("sum and difference", "energy", "variogram")
DF = 5.0


def _normal(rng: np.random.Generator, rho: float, shape: tuple[int, ...]) -> np.ndarray:
    first, second = rng.normal(size=shape), rng.normal(size=shape)
    return np.stack([first, rho * first + np.sqrt(1 - rho * rho) * second], axis=-1)


def _heavy(z: np.ndarray) -> np.ndarray:
    return special.stdtrit(DF, special.ndtr(z)) * np.sqrt((DF - 2) / DF)


def _crps(draws: np.ndarray, came: np.ndarray) -> np.ndarray:
    """(n, draws) and (n,) -> the CRPS of each row, the fair form."""
    ordered, n = np.sort(draws, axis=1), draws.shape[1]
    return np.mean(np.abs(ordered - came[:, None]), axis=1) - ordered @ (2 * np.arange(1, n + 1) - n - 1) / (n * (n - 1))


def sum_and_difference(draws: np.ndarray, came: np.ndarray) -> np.ndarray:
    """(n, draws, 2) in units of the plain sum's range, and (n, 2) -> the mean CRPS of first + second and first - second."""
    return 0.5 * (_crps(draws[..., 0] + draws[..., 1], came[:, 0] + came[:, 1]) + _crps(draws[..., 0] - draws[..., 1], came[:, 0] - came[:, 1]))


def energy(draws: np.ndarray, came: np.ndarray) -> np.ndarray:
    other = np.roll(draws, draws.shape[1] // 2, axis=1)
    return np.mean(np.linalg.norm(draws - came[:, None], axis=2), axis=1) - 0.5 * np.mean(np.linalg.norm(draws - other, axis=2), axis=1)


def variogram(draws: np.ndarray, came: np.ndarray) -> np.ndarray:
    expected = np.mean(np.sqrt(np.abs(draws[..., 0] - draws[..., 1])), axis=1)
    return (np.sqrt(np.abs(came[:, 0] - came[:, 1])) - expected) ** 2


def table(studies: int = STUDIES) -> list[dict[str, Any]]:
    rows = []
    for k, rho in enumerate(CORRELATIONS):
        rng = np.random.default_rng([SEED, k])
        ahead = {score: {"independent": [0, 0], "the same": [0, 0]} for score in SCORES}
        lost: dict[str, list[float]] = {score: [] for score in SCORES}
        for _ in range(studies):
            came = _heavy(_normal(rng, rho, (YEARS * COMPANIES,)))
            z = _normal(rng, 0.0, (YEARS * COMPANIES, DRAWS))
            forecasts = {name: _heavy(np.stack([z[..., 0], r * z[..., 0] + np.sqrt(1 - r * r) * z[..., 1]], axis=-1))
                         for name, r in (("right", rho), ("independent", 0.0), ("the same", 1.0))}
            for score, rule in zip(SCORES, (sum_and_difference, energy, variogram)):
                year = {name: rule(draws, came).reshape(YEARS, COMPANIES).mean(axis=1) for name, draws in forecasts.items()}
                for name in ("independent", "the same"):
                    ahead[score][name][0] += int(np.sum(year["right"] < year[name]))
                    ahead[score][name][1] += int(year["right"].mean() < year[name].mean())
                lost[score].append(float(year["independent"].mean() / year["right"].mean() - 1))
        rows.append({"correlation": rho, "studies": studies,
                     "scores": {score: {**{name: {"one_year": count[0] / (studies * YEARS), "seven_years": count[1] / studies}
                                           for name, count in ahead[score].items()}, "independent_costs": float(np.mean(lost[score]))}
                                for score in SCORES}})
    return rows


def markdown(rows: list[dict[str, Any]]) -> str:
    lines = ["# Which score notices that sales and profit go together", "",
             f"Invented company-years, {YEARS} years of {COMPANIES}, {rows[0]['studies']} studies a row. How often the forecaster who knows the correlation is ahead "
             "of the one who says *independent*, and what independence costs. Written by `python -m guidance.next.pair_power`.", "",
             "| Correlation | Score | ahead in one year | ahead over seven years | independence costs | ahead of *the same*, seven years |",
             "|---:|---|---:|---:|---:|---:|"]
    for row in rows:
        for score, found in row["scores"].items():
            lines.append(f"| {row['correlation']:.1f} | {score} | {100 * found['independent']['one_year']:.0f}% | "
                         f"{100 * found['independent']['seven_years']:.0f}% | {100 * found['independent_costs']:.1f}% | {100 * found['the same']['seven_years']:.0f}% |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("--check", action="store_true", help="compare with the committed table")
    args = parser.parse_args(argv)
    rows = table()
    if args.check:
        if json.loads((HERE / "pair.json").read_text(encoding="utf-8")) != json.loads(json.dumps(rounded(rows))):
            print("FAILED: the simulation gives other numbers than guidance/next/record/pair.json", file=sys.stderr)
            return 1
        print("ok: the simulation gives the committed numbers")
        return 0
    HERE.mkdir(parents=True, exist_ok=True)
    dump(HERE / "pair.json", rows)
    text = markdown(json.loads((HERE / "pair.json").read_text(encoding="utf-8")))
    (HERE / "pair.md").write_text(text, encoding="utf-8", newline="\n")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
