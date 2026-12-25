"""The paper's figures, drawn from results.json alone (so they cannot disagree with its tables).

Static PNGs in the style of round 1's (`lab.figures`): one hue for what is measured, grey for
its uncertainty; where several entries share a plot they are named in a legend.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from lab.figures import BLUE, GRID, INK, MUTED, _save, _style, plt

from . import config

NAMES = {"R": "Revenue, full year", "O": "Operating profit, full year"}
LABELS = {"rw": "no change", "start": "start-of-year forecast, held", "rest": "reported so far + last year's rest",
          "carried": "change so far carried", "share": "reported so far ÷ usual share", "carry": "carry (the candidate)",
          "bayes": "start-of-year prior, updated", "sharepool": "share, pooled to sector", "qreg": "quantile regression",
          "carry+native": "carry, own range", "bayes+native": "prior updated, own range", "sharepool+native": "pooled share, own range",
          "qreg+native": "quantile regression, own range"}
SLOTS = {"rw": "#9c9c9c", "start": "#666666", "rest": "#257de0", "carried": "#f47230", "share": "#00b894", "carry": "#191919"}
POINT_NAMES = {"start": "start", "Q1": "after Q1", "H1": "after H1", "Q3": "after Q3"}


def skill(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """Share of the mechanical rule's CRPS each entry saves, at each in-year point; interval over fiscal years for the candidate."""
    fig, axes = plt.subplots(2, 3, figsize=(12, 7.4), constrained_layout=True)
    for row, target in enumerate(config.TARGETS):
        for column, point in enumerate(config.IN_YEAR):
            ax = axes[row][column]
            _style(ax)
            cell = results["targets"].get(target, {}).get(point)
            ax.set_title(f"{NAMES[target]}, {POINT_NAMES[point]}", fontsize=10, color=INK, loc="left")
            if cell is None:
                ax.text(0.5, 0.5, "nothing scored", transform=ax.transAxes, ha="center", color=MUTED)
                continue
            names = [n for n in LABELS if n in cell["entries"] and n != config.MECHANICAL]
            for slot, name in enumerate(reversed(names)):
                value = cell["entries"][name]["skill"]
                interval = cell["against"].get(name, {}).get(config.MECHANICAL, {}).get("year_interval_skill")
                if interval:
                    ax.plot(interval, [slot, slot], color="#9c9c9c", linewidth=2, solid_capstyle="round")
                ax.plot([max(value, -1.0)], [slot], "o" if value >= -1 else "<", color=BLUE if name == config.PRIMARY else MUTED,
                        markersize=7, markeredgecolor="white", markeredgewidth=1.5)
            ax.axvline(0, color=INK, linewidth=0.8)
            ax.set_xlim(left=-1.05)
            ax.set_yticks(range(len(names)), [LABELS[n] for n in reversed(names)], color=INK, fontsize=7)
            ax.set_xlabel(f"share of the mechanical rule's CRPS saved\n{cell['n']} forecasts, {len(cell['cohorts'])} fiscal years; "
                          "grey: 95% interval over fiscal years\na triangle: worse than -100%", fontsize=7, color=MUTED)
    _save(fig, path, stamp)


def coverage(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """How often the 80% range of the entry that ships held, at each point, with its counts."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.8), constrained_layout=True, sharey=True)
    for ax, target in zip(axes, config.TARGETS):
        _style(ax)
        ax.grid(axis="y", color=GRID, linewidth=0.6)
        ax.grid(axis="x", visible=False)
        ax.set_title(f"{NAMES[target]}: 80% range, by information point", fontsize=10, color=INK, loc="left")
        ax.axhspan(*config.SHOW_RANGE_BETWEEN, color="#f0f0f0", zorder=0)
        ax.axhline(0.8, color=INK, linewidth=0.8)
        for name in (config.MECHANICAL, config.PRIMARY):
            xs, ys, notes = [], [], []
            for x, point in enumerate(config.POINTS):
                at_start = "rw" if point == "start" else name       # before any report both are "no change"
                scored = results["targets"].get(target, {}).get(point, {}).get("entries", {}).get(at_start)
                if scored:
                    xs.append(x), ys.append(scored["cov80"]), notes.append(f"{scored['inside80']}/{scored['n']}")     # type: ignore[func-returns-value]
            ax.plot(xs, ys, "-o", color=SLOTS[name], linewidth=2, markersize=7, markeredgecolor="white", markeredgewidth=1.5, label=LABELS[name])
            for x, y, note in zip(xs, ys, notes):
                ax.annotate(note, (x, y), textcoords="offset points", xytext=(0, 8 if name == config.PRIMARY else -14), ha="center",
                            fontsize=7, color=MUTED)
        ax.set_xticks(range(len(config.POINTS)), [POINT_NAMES[p] for p in config.POINTS])
        ax.set_ylim(0, 1.08)
        ax.legend(fontsize=7, frameon=False, loc="lower left")
        ax.set_xlabel("grey band: a range is shown where it held 70% to 90%", fontsize=8, color=MUTED)
    axes[0].set_ylabel("share of outcomes inside", fontsize=8, color=MUTED)
    _save(fig, path, stamp)


def narrowing(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """Arithmetic, not skill: the mechanical rule's error through the year, as a share of its error at the start."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.8), constrained_layout=True, sharey=True)
    for ax, target in zip(axes, config.TARGETS):
        _style(ax)
        ax.grid(axis="y", color=GRID, linewidth=0.6)
        ax.grid(axis="x", visible=False)
        block = results["narrowing"].get(target, {}).get("all_four", {})
        ax.set_title(f"{NAMES[target]}: error left, by information point", fontsize=10, color=INK, loc="left")
        for name in (config.MECHANICAL, config.PRIMARY):
            xs, ys = [], []
            for x, point in enumerate(config.POINTS):
                scored = block.get("points", {}).get(point, {}).get(name)
                if scored and scored.get("crps_share_of_start") is not None:
                    xs.append(x), ys.append(scored["crps_share_of_start"])        # type: ignore[func-returns-value]
            ax.plot(xs, ys, "-o", color=SLOTS[name], linewidth=2, markersize=7, markeredgecolor="white", markeredgewidth=1.5, label=LABELS[name])
        ax.set_xticks(range(len(config.POINTS)), [POINT_NAMES[p] for p in config.POINTS])
        ax.set_ylim(0, 1.15)
        ax.legend(fontsize=7, frameon=False, loc="upper right")
        ax.set_xlabel(f"the same {block.get('company_years', 0)} company-years at every point; most of the fall is the months already reported",
                      fontsize=8, color=MUTED)
    axes[0].set_ylabel("CRPS as a share of the start-of-year CRPS", fontsize=8, color=MUTED)
    _save(fig, path, stamp)


def carry(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """The carry itself: how much of the change so far showed again in the rest of the year, per fiscal year."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.8), constrained_layout=True, sharey=True)
    for ax, target in zip(axes, config.TARGETS):
        _style(ax)
        ax.grid(axis="y", color=GRID, linewidth=0.6)
        ax.grid(axis="x", visible=False)
        ax.set_title(f"{NAMES[target]}: the carry, by information point", fontsize=10, color=INK, loc="left")
        ax.axhline(0, color=INK, linewidth=0.8)
        ax.axhline(1, color=INK, linewidth=0.8)
        for x, point in enumerate(config.IN_YEAR):
            found = results["carry"].get(target, {}).get(point)
            if not found:
                continue
            years = sorted(found["by_cohort"])
            ax.plot([x + 0.06 * (k - (len(years) - 1) / 2) for k in range(len(years))], [found["by_cohort"][y] for y in years], "o",
                    color="#9c9c9c", markersize=4)
            if found["year_interval"]:
                ax.plot([x, x], found["year_interval"], color=BLUE, linewidth=2, solid_capstyle="round")
            if found["mean_of_years"] is not None:
                ax.plot([x], [found["mean_of_years"]], "o", color=BLUE, markersize=8, markeredgecolor="white", markeredgewidth=1.5)
        ax.set_xticks(range(len(config.IN_YEAR)), [POINT_NAMES[p] for p in config.IN_YEAR])
        ax.set_xlabel("0: the rest of the year repeats last year's; 1: the change so far carries in full\n"
                      "grey: single fiscal years; blue: their mean and its 95% interval", fontsize=8, color=MUTED)
    axes[0].set_ylabel("carry b", fontsize=8, color=MUTED)
    _save(fig, path, stamp)
