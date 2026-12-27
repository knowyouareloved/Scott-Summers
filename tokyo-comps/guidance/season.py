"""The year of all companies together, while their half-year reports come in one by one.

On any day of a season some companies have reported and some have not. A company that has is forecast by the locked model; one that has not
still stands at study 1's forecast from last year's annual report (`start`). Their sum is a forecast of the whole on that day.

The reports say something about the companies still silent, too. Let n_i be the news in a report, the distance the middle of company
i's forecast moved, in 80% widths of its start forecast. News comes in the same way for companies of one year and one industry
(guidance/together.py), so the news still to come is forecast from the news that is in:

    E[n_j | the news that is in]  =  the conditional mean under the factors learned from the news of earlier seasons

and the start forecast of company j is moved by that much. Its width is left alone. No outcome is needed for any of this: news is known the
day a report is filed. Seasons are cut where a quarter, half and three quarters of the companies had reported.
"""
from __future__ import annotations

import datetime as dt
from typing import Any, Sequence

import numpy as np
from scipy import special

from arena import config
from arena.cases import Case

from . import groups, together

LEVELS = np.array(config.QUANTILES)
STAGES = (0.0, 0.25, 0.5, 0.75, 1.0)
Margins = dict[tuple[str, dt.date], np.ndarray]


def finer(quantiles: np.ndarray) -> np.ndarray:
    """19 quantiles on the 199 levels: straight lines between them on a normal scale, going on beyond the outer ones."""
    x, at = special.ndtri(LEVELS), special.ndtri(together.FINE)
    out = np.interp(at, x, quantiles)
    low, high = at < x[0], at > x[-1]
    out[low] = quantiles[0] + (at[low] - x[0]) * (quantiles[1] - quantiles[0]) / (x[1] - x[0])
    out[high] = quantiles[-1] + (at[high] - x[-1]) * (quantiles[-1] - quantiles[-2]) / (x[-1] - x[-2])
    return out


def start_margins(own: Sequence[Case]) -> Margins:
    return {(c.code, c.fy_end): finer(c.baselines["start"]) for c in own if "start" in c.baselines}


def news(rows: Sequence[Case], start: Margins, model: Margins) -> np.ndarray:
    return np.array([(groups.middle(model[(c.code, c.fy_end)]) - groups.middle(start[(c.code, c.fy_end)])) / groups.width(start[(c.code, c.fy_end)]) for c in rows])


def cut(rows: Sequence[Case], stage: float) -> dt.date | None:
    """The first day by which this share of the companies had reported; None before the season."""
    if stage <= 0:
        return None
    days = sorted(c.day for c in rows)
    return days[int(np.ceil(stage * len(days))) - 1]


def earlier_news(own: Sequence[Case], start: Margins, model: Margins, cohort: int, industries: Sequence[str]) -> list[together.Year]:
    """The news of the seasons before this one, as far as it had been filed before this season's first report."""
    first = min(c.day for c in own if c.cohort == cohort)
    out = []
    for past in sorted({c.cohort for c in own if c.cohort < cohort}):
        rows = usable([c for c in own if c.cohort == past and c.day < first], start, model)
        if len(rows) >= 10:
            out.append(together.Year(news(rows, start, model), np.array([industries.index(c.sector) for c in rows])))
    return out


def usable(rows: Sequence[Case], start: Margins, model: Margins) -> list[Case]:
    return [c for c in rows if (c.code, c.fy_end) in start and (c.code, c.fy_end) in model]


def standing(rows: Sequence[Case], start: Margins, model: Margins, day: dt.date | None, factors: together.Factors | None,
             industries: Sequence[str]) -> tuple[np.ndarray, np.ndarray]:
    """(margins of all rows as they stood at the end of `day`, who had reported). With factors the silent ones hear the others."""
    reported = np.array([day is not None and c.day <= day for c in rows])
    cube = np.stack([(model if done else start)[(c.code, c.fy_end)] for c, done in zip(rows, reported)])
    if factors is not None and reported.any() and not reported.all():
        n = np.zeros(len(rows))
        n[reported] = news([c for c, done in zip(rows, reported) if done], start, model)
        mean, _ = together.after_seeing(factors, n, reported, np.array([industries.index(c.sector) for c in rows]))
        silent = np.flatnonzero(~reported)
        cube[silent] += (mean * np.array([groups.width(cube[k]) for k in silent]))[:, None]
    return cube, reported


def table(own: Sequence[Case], model: Margins, total: Any) -> dict[str, Any]:
    """Each season at each stage: the miss of the total, and how well the companies still silent are forecast. `total` adds up a group."""
    start, industries = start_margins(own), sorted({c.sector for c in own})
    out: dict[str, Any] = {}
    for cohort in config.WORKSHOP:
        rows = usable([c for c in own if c.cohort == cohort and c.scored], start, model)
        if len(rows) < 10:
            continue
        past = earlier_news(own, start, model, cohort, industries)
        factors = together.learn(past)
        truth = np.array([c.truth for c in rows], dtype=float)
        came = float(total(rows, truth))
        year: dict[str, Any] = {"seasons_learned_from": len(past), "year_share": factors.mean()[0], "industry_share": factors.mean()[1], "stages": {}}
        for stage in STAGES:
            day = cut(rows, stage)
            cell: dict[str, Any] = {"day": None if day is None else day.isoformat()}
            for way, known in (("alone", None), ("hearing", factors)):
                cube, reported = standing(rows, start, model, day, known, industries)
                cell["reported"] = int(reported.sum())
                cell[way] = {"miss": abs(float(total(rows, np.array([groups.middle(m) for m in cube]))) - came)}
                if not reported.all():
                    cell[way]["crps_of_silent"] = float(np.mean([together.crps_of(cube[k], truth[k]) for k in np.flatnonzero(~reported)]))
            year["stages"][str(stage)] = cell
        out[str(cohort)] = year
    return out
