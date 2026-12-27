"""The tables, written from results.json alone."""
from __future__ import annotations

from typing import Any

import numpy as np
from scipy import stats

LABEL = "WORKSHOP: years looked at many times before. Exploratory, not evidence."
NAMES = {"R": "Revenue", "O": "Operating profit"}
WAYS = ("independent", "factors", "all together")


def _ratio(cell: dict[str, Any], pick: Any, way: str) -> tuple[float, float, int, int]:
    """A way's score over the independent one's: of the sums over years, the mean of the yearly ratios, and in how many years it was lower.

    The mean of ratios came first. A total has one outcome a year, and in a year in which it came near the middle a narrow range looks many times
    better: such years rule that mean. The ratio of the sums was added after the first real table had shown this; both are printed."""
    ours, theirs = (np.array([pick(year, w) for year in cell["years"].values()]) for w in (way, "independent"))
    return float(np.sum(ours) / np.sum(theirs)), float(np.mean(ours / theirs)), int(np.sum(ours < theirs)), len(ours)


def _arms(cell: dict[str, Any]) -> list[tuple[str, Any]]:
    """Most companies first."""
    return sorted(cell.items(), key=lambda item: -int(item[0]) if item[0].isdigit() else -1000 + len(item[0]))


def _over_years(values: list[float]) -> str:
    mean = float(np.mean(values))
    if len(values) < 3:
        return f"{mean:.3f}"
    half = float(stats.t.ppf(0.975, len(values) - 1) * np.std(values, ddof=1) / np.sqrt(len(values)))
    return f"{mean:.3f} (95% interval over years {mean - half:.3f} to {mean + half:.3f}; below 1 in {sum(v < 1 for v in values)} of {len(values)})"


def _industry_mean(year: dict[str, Any], way: str) -> float:
    return float(np.mean([one["ways"][way]["crps"] for one in year["industries"].values()]))


def tables(results: dict[str, Any]) -> str:
    lines = ["# Guidance workshop" + (" (SYNTHETIC PANEL: made-up companies, not a finding)" if results["synthetic"] else ""), "", LABEL, "",
             f"panel `{results['panel_sha256'][:12]}` · {results['draws']} joint draws a year", ""]
    for target in (name for name in NAMES if name in results["targets"]):
        cell = results["targets"][target]
        lines += [f"## {NAMES[target]}", "", "### All companies at once", "",
                  "Learned from earlier years only. Scores over those of independent companies, below 1 is better: sums over the years; in brackets the mean of the yearly ratios and the years in which it was better.", "",
                  "| | " + " | ".join(WAYS) + " |", "|---|" + "---:|" * len(WAYS)]
        picks = {"**variogram score, pairs of one industry (decides)**": lambda y, w: y["joint"][w]["variogram_same_industry"],
                 "variogram score, all pairs": lambda y, w: y["joint"][w]["variogram_all_pairs"], "energy score": lambda y, w: y["joint"][w]["energy"],
                 "CRPS of the total of all companies": lambda y, w: y["all"]["ways"][w]["crps"], "CRPS of the industries' totals": _industry_mean}
        for name, pick in picks.items():
            parts = [_ratio(cell, pick, way) for way in WAYS]
            lines.append(f"| {name} | " + " | ".join("1" if w == "independent" else f"{r:.3f} ({m:.3f}; {b} of {n})" for w, (r, m, b, n) in zip(WAYS, parts)) + " |")
        held = [f"{sum(y['all']['ways'][w]['held80'] for y in cell['years'].values())} of {len(cell['years'])}" for w in WAYS]
        lines.append("| 80% range of the total held | " + " | ".join(held) + " |")
        held = []
        for w in WAYS:
            inside = [one["ways"][w]["held80"] for y in cell["years"].values() for one in y["industries"].values()]
            held.append(f"{100 * float(np.mean(inside)):.0f}% of {len(inside)}" if inside else "none")
        lines.append("| 80% range of an industry's total held | " + " | ".join(held) + " |")
        lines += ["", "| Fiscal year | finished years learned from | year's share | industry's share | total: miss of the model, % | plain sum | own share |", "|---|---:|---:|---:|---:|---:|---:|"]
        for name, year in cell["years"].items():
            miss = year["all"]["miss"]
            lines.append(f"| {name} | {year['finished_years']} | {year['year_share']:.2f} | {year['industry_share']:.2f} | " + " | ".join(
                f"{100 * miss[k]:.2f}" if k in miss else "" for k in ("hier", "rest", "share")) + " |")
        lines += ["", "Misses are in % of last year's sales.", "", "### What the first outcomes say about the rest", "",
                  "| Fiscal year | outcomes in by 10 June | still open | CRPS of the open ones after hearing them, over before |", "|---|---:|---:|---:|"]
        for name, year in cell["years"].items():
            first = year["after_first_outcomes"]
            if first:
                lines.append(f"| {name} | {first['seen']} | {first['open']} | {first['crps_after'] / first['crps_before']:.3f} |")
        heard = [y["after_first_outcomes"]["crps_after"] / y["after_first_outcomes"]["crps_before"] for y in cell["years"].values() if y["after_first_outcomes"]]
        if heard:
            lines += ["", f"Mean of the years: {_over_years(heard)}."]
        lines += ["", "### While the reports come in", "",
                  "Miss of the total of all companies, in % of last year's sales, mean of the seasons. Silent companies stand at the start-of-year forecast; "
                  "\"hearing\" moves it by what the companies that have reported brought.", "",
                  "| Share of companies that have reported | miss | miss, hearing | CRPS of the silent ones, hearing over alone: sums | seasons better |", "|---:|---:|---:|---:|---:|"]
        seasons = list(cell["season"].values())
        for stage in seasons[0]["stages"] if seasons else ():
            some = [year["stages"][stage] for year in seasons]
            line = [f"{100 * float(np.mean([one[way]['miss'] for one in some])):.2f}" for way in ("alone", "hearing")]
            silent = [(one["alone"]["crps_of_silent"], one["hearing"]["crps_of_silent"]) for one in some if "crps_of_silent" in one["alone"]]
            if silent and 0 < float(stage) < 1:
                line += [f"{sum(h for _, h in silent) / sum(a for a, _ in silent):.3f}", f"{sum(h < a for a, h in silent)} of {len(silent)}"]
            else:
                line += ["", ""]
            lines.append(f"| {100 * float(stage):.0f}% | " + " | ".join(line) + " |")
        lines += ["", "### Does it know when it does not know?", "", "| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |",
                  "|---|---:|---:|---:|---:|---:|---:|"]
        table = cell["groups"]
        for kind, rows in {"": {"all": table["all"]}, **table["groups"]}.items():
            for name, row in rows.items():
                lines.append(f"| {kind + ': ' if kind else ''}{name} | {row['n']:.0f} | {100 * row['held50']:.0f}% | {100 * row['held80']:.0f}% | "
                             f"{100 * row['above_the_middle']:.0f}% | {100 * row['typical_miss']:.2f} | {100 * row['typical_width']:.2f} |")
        rank = table["rank_correlation_of_width_and_miss"]
        lines += ["", "Rank correlation between the width of a range and the size of its miss: " + ("all ranges alike." if rank is None else f"{rank:.2f}."), "",
                  "### A company the model never met", "",
                  f"{cell['left_out']['rows']} company-years; worst R-hat of the fits {cell['left_out']['worst_rhat']:.3f}. CRPS as a share of the same case with the company in the fit.", "",
                  "| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | own years, only the exchange's industry known | industry alone, no own years |",
                  "|---|---:|---:|---:|---:|---:|---:|"]
        for name, row in _arms(cell["left_out"]["arms"]):
            own = row["own"]
            share, rest = (f"{own[k]:.3f}" if own[k] is not None else "" for k in ("of_share", "of_rest"))
            lines.append(f"| {name} | {own['of_met']:.3f} | {share} | {rest} | {100 * own['held80']:.0f}% | {row['exchange']['of_met']:.3f} | {row['industry']['of_met']:.3f} |")
        lines += ["", "### What more companies are worth", "",
                  "CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. "
                  "Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.", "",
                  "| Companies in the fit | own filed years used | years worse | industry alone, no own years | years worse |", "|---|---:|---:|---:|---:|"]
        for name, ways in _arms(cell["left_out"]["against_four_fifths"]):
            shown = []
            for way in ("own", "industry"):
                one = ways[way]
                interval = f" ({one['interval'][0]:.3f} to {one['interval'][1]:.3f})" if one["interval"] else ""
                shown += [f"{one['ratio']:.3f}{interval}", f"{one['worse_years']} of {len(one['by_year'])}"]
            lines.append(f"| {name} | " + " | ".join(shown) + " |")
        lines.append("")
    return "\n".join(lines)
