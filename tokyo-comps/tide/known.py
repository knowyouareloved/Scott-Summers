"""Known answers: invented markets whose truth is drawn, run through the same code as the real ones (docs/TIDE.md, section 9).

    python -m tide.known            # writes tide/out/known (some minutes on one core)

A market: 119 companies in 17 industries, sizes as unequal as ours, seven earlier years and the one that is followed; one company in seven
closes its year in December, one in ten in February, the rest in March, and they file when such companies file.
"""
from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path
from typing import Any

import numpy as np

from guidance import together
from lab.study import dump

from . import config, flow, margins
from .basket import Basket, Row, yen

OUT = Path(__file__).resolve().parent / "out" / "known"
COMPANIES, INDUSTRIES, EARLIER = 119, 17, 7
START_SD, RESOLVED = 0.10, 0.85                 # of ln sales; the part of the variance a half-year report resolves
SIZE_SD = 1.25                                  # of ln size: the total is worth about 30 equal companies, as ours is
Shares = tuple[float, float]


class World:
    """news and surprise: (year, industry) shares in every year, None for shares drawn from the prior of guidance/together.py, new in every
    market; then what is different in the year that is followed."""

    def __init__(self, news: Shares | None = (0.2, 0.2), surprise: Shares | None = (0.1, 0.2), last: tuple[Shares, Shares] | None = None,
                 shock: float = 1.0, fat: bool = False) -> None:
        self.news, self.surprise, self.last, self.shock, self.fat = news, surprise, last, shock, fat


WORLDS = {
    "as assumed, shares drawn from the prior": World(None, None),
    "shares a little above the prior's mean": World(),
    "no dependence": World((0.0, 0.0), (0.0, 0.0)),
    "the year's shock is three times the usual": World(shock=3.0),
    "companies with fat tails": World(fat=True),
    "dependence appears only in the last year": World((0.0, 0.0), (0.0, 0.0), last=((0.2, 0.2), (0.1, 0.2))),
}


def _from_prior(rng: np.random.Generator) -> Shares:
    while True:
        ry, rs = rng.beta(1, together.PRIOR + 1, 2)
        if max(ry, rs) <= together.STEP * (together.SIDE - 1) and ry + rs < 0.95:
            return float(ry), float(rs)


def _scores(rng: np.random.Generator, shares: Shares, industry: np.ndarray, shock: float, fat: bool) -> np.ndarray:
    ry, rs = shares
    own = rng.standard_t(4, len(industry)) / np.sqrt(2) if fat else rng.normal(size=len(industry))
    return np.sqrt(ry) * shock * rng.normal() + np.sqrt(rs) * rng.normal(size=INDUSTRIES)[industry] + np.sqrt(1 - ry - rs) * own


def _filed(rng: np.random.Generator, year: int, closes: int) -> tuple[dt.date, dt.date]:
    """(half-year report, annual report) of a company closing in December, February or March."""
    if closes == 12:
        return dt.date(year, 8, 1) + dt.timedelta(int(rng.integers(0, 14))), dt.date(year + 1, 3, 20) + dt.timedelta(int(rng.integers(0, 11)))
    if closes == 2:
        return dt.date(year, 10, 5) + dt.timedelta(int(rng.integers(0, 11))), dt.date(year + 1, 5, 20) + dt.timedelta(int(rng.integers(0, 11)))
    return dt.date(year, 11, 1) + dt.timedelta(int(rng.integers(0, 14))), dt.date(year + 1, 6, 15) + dt.timedelta(int(rng.integers(0, 15)))


def market(world: World, seed: int, target: str = "R") -> list[Basket]:
    """Eight baskets; in each the published ranges are exactly right for every single company, if the world is the assumed one."""
    rng = np.random.default_rng([config.SEED, 9, seed])
    industry = rng.permutation(np.arange(COMPANIES) % INDUSTRIES)
    size = 1e11 * np.exp(SIZE_SD * rng.normal(size=COMPANIES))
    closes = rng.choice([12, 2, 3], COMPANIES, p=[0.15, 0.10, 0.75])
    usual = (world.news or _from_prior(rng), world.surprise or _from_prior(rng))
    out = []
    for year in range(2018, 2018 + EARLIER + 1):
        now = year == 2018 + EARLIER
        news, surprise = world.last if world.last and now else usual
        shock = world.shock if now else 1.0
        n, e = _scores(rng, news, industry, shock, world.fat), _scores(rng, surprise, industry, shock, world.fat)
        rows = []
        for k in range(COMPANIES):
            half_day, truth_day = _filed(rng, year, int(closes[k]))
            centre = np.log(size[k])
            middle, sd = centre + START_SD * np.sqrt(RESOLVED) * n[k], START_SD * np.sqrt(1 - RESOLVED)
            x = middle + sd * e[k]
            rows.append(Row(f"{k:04d}", f"i{industry[k]:02d}", dt.date(year + (closes[k] < 12), int(closes[k]), 28), dt.date(year, 6, 20), size[k], size[k],
                            centre + START_SD * margins.KNOTS, half_day, middle + sd * margins.KNOTS, -np.inf, float(np.exp(middle)), float(np.exp(middle)),
                            float(yen(target, x, size[k])), truth_day))
        out.append(Basket(target, year, tuple(rows), {}, dt.date(year, *config.OPENS)))
    return out


def one(world: World, seed: int, draws: int = 1000) -> dict[str, dict[str, tuple[float, bool, float]]]:
    """Named day -> way -> (CRPS, held, width) over last year's total."""
    baskets = market(world, seed)
    industries = [f"i{k:02d}" for k in range(INDUSTRIES)]
    now = baskets[-1]
    season = flow.Season(now, flow.learn_all(baskets[:-1], now.opens, industries, draws, f"known {seed}"), industries, draws)
    out: dict[str, dict[str, tuple[float, bool, float]]] = {}
    for name, day in config.named_days(now.year).items():
        out[name] = {}
        for way in config.WAYS:
            total = season.total(day, way) / now.last_total
            low, high = np.quantile(total, [0.1, 0.9])
            came = now.truth / now.last_total
            out[name][way] = (together.crps(total, came), bool(low <= came <= high), float(high - low))
    return out


def plain(found: dict[str, dict[str, tuple[float, bool, float]]]) -> dict[str, dict[str, list[float]]]:
    """One market's numbers as a file can hold them: a test makes the first one of each world again."""
    return {name: {way: [cell[0], float(cell[1]), cell[2]] for way, cell in ways.items()} for name, ways in found.items()}


def table(worlds: int, draws: int = 1000) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for title, world in WORLDS.items():
        found = [one(world, seed, draws) for seed in range(worlds)]
        out[title] = {name: {way: {"held80": float(np.mean([f[name][way][1] for f in found])), "width80": float(np.mean([f[name][way][2] for f in found])),
                                   "crps_of_apart": float(np.mean([f[name][way][0] for f in found]) / np.mean([f[name]["apart"][0] for f in found]))}
                             for way in config.WAYS} for name in config.NAMED}
        print(title, file=sys.stderr, flush=True)
    return out


def markdown(found: dict[str, Any]) -> str:
    lines = ["# Known answers: invented markets", "", f"*{found['worlds']} markets a world, {COMPANIES} companies, {found['draws']} draws. Written by `python -m tide.known`.*", "",
             "How often the 80% range of the total held (its standard error is at most "
             f"{100 * np.sqrt(0.25 / found['worlds']):.1f} points, near 80% {100 * np.sqrt(0.16 / found['worlds']):.1f}), and the CRPS of the total as a share of `apart`'s.", ""]
    for title in WORLDS:
        days = found["table"][title]
        lines += [f"## {title[0].upper()}{title[1:]}", "", "| Day | " + " | ".join(f"{way}: held | CRPS" for way in config.WAYS) + " |",
                  "|---|" + "---:|---:|" * len(config.WAYS)]
        lines += [f"| {name} | " + " | ".join(f"{100 * ways[w]['held80']:.0f}% | {ways[w]['crps_of_apart']:.2f}" for w in config.WAYS) + " |" for name, ways in ((name, days[name]) for name in config.NAMED)]
        lines.append("")
    return "\n".join(lines)


def main() -> int:
    worlds, draws = 1000, 1000
    found = {"schema": "tokyo-comps/tide-known@1", "synthetic": True, "worlds": worlds, "draws": draws, "table": table(worlds, draws),
             "first_markets": {title: plain(one(world, 0, draws)) for title, world in WORLDS.items()}}
    OUT.mkdir(parents=True, exist_ok=True)
    dump(OUT / "known.json", found)
    (OUT / "known.md").write_text(markdown(found), encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
