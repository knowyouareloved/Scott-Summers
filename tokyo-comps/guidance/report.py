"""The tables, written from results.json alone."""
from __future__ import annotations

from typing import Any

import numpy as np

LABEL = "WORKSHOP: years looked at many times before. Exploratory, not evidence."
NAMES = {"R": "Revenue", "O": "Operating profit"}
WAYS = ("independent", "factors", "all together")


def _ratio(cell: dict[str, Any], pick: Any, way: str) -> tuple[float, int, int]:
    """Mean over years of a way's score over the independent one's, and in how many years it was lower."""
    values = [pick(year, way) / pick(year, "independent") for year in cell["years"].values()]
    return float(np.mean(values)), sum(v < 1 for v in values), len(values)


def _industry_mean(year: dict[str, Any], way: str) -> float:
    return float(np.mean([one["ways"][way]["crps"] for one in year["industries"].values()]))


def tables(results: dict[str, Any]) -> str:
    lines = ["# Guidance workshop" + (" (SYNTHETIC PANEL: made-up companies, not a finding)" if results["synthetic"] else ""), "", LABEL, "",
             f"panel `{results['panel_sha256'][:12]}` · {results['draws']} joint draws a year", ""]
    for target, cell in results["targets"].items():
        lines += [f"## {NAMES[target]}", "", "### All companies at once", "",
                  "Learned from earlier years only. A share below 1 means better than treating companies as independent.", "",
                  "| | " + " | ".join(WAYS) + " |", "|---|" + "---:|" * len(WAYS)]
        picks = {"CRPS of the total of all companies": lambda y, w: y["all"]["ways"][w]["crps"], "CRPS of the industries' totals": _industry_mean,
                 "variogram score, pairs of one industry": lambda y, w: y["joint"][w]["variogram_same_industry"],
                 "variogram score, all pairs": lambda y, w: y["joint"][w]["variogram_all_pairs"], "energy score": lambda y, w: y["joint"][w]["energy"]}
        for name, pick in picks.items():
            parts = [_ratio(cell, pick, way) for way in WAYS]
            lines.append(f"| {name} | " + " | ".join("1" if w == "independent" else f"{r:.3f} (better in {b} of {n} years)" for w, (r, b, n) in zip(WAYS, parts)) + " |")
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
                  "| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | industry only |", "|---|---:|---:|---:|---:|---:|"]
        for name, row in cell["left_out"]["arms"].items():
            own = row["own"]
            share, rest = (f"{own[k]:.3f}" if own[k] is not None else "" for k in ("of_share", "of_rest"))
            lines.append(f"| {name} | {own['of_met']:.3f} | {share} | {rest} | {100 * own['held80']:.0f}% | {row['industry']['of_met']:.3f} |")
        lines += ["", "### What more companies are worth", "",
                  "CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. "
                  "Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.", "",
                  "| Companies in the fit | own filed years used | years worse | industry only | years worse |", "|---|---:|---:|---:|---:|"]
        for name, ways in cell["left_out"]["against_four_fifths"].items():
            shown = []
            for way in ("own", "industry"):
                one = ways[way]
                interval = f" ({one['interval'][0]:.3f} to {one['interval'][1]:.3f})" if one["interval"] else ""
                shown += [f"{one['ratio']:.3f}{interval}", f"{one['worse_years']} of {len(one['by_year'])}"]
            lines.append(f"| {name} | " + " | ".join(shown) + " |")
        lines.append("")
    return "\n".join(lines)
