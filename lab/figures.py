"""The paper's figures, drawn from results.json alone (so they cannot disagree with its tables).

Static PNGs, light surface. One hue for what is measured, grey for its uncertainty; the four
baselines, where they share a plot, take the first four slots of a palette checked for
colour-blind separation (the lines cross and end together, so they are named in a legend).
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams["font.family"] = "DejaVu Sans"         # ships with matplotlib: the same letters on every machine

from . import config  # noqa: E402

INK, MUTED, GRID, BLUE = "#191919", "#666666", "#e4e4e4", "#257de0"
SLOTS = {"rw": "#257de0", "last": "#f47230", "own": "#00b894", "sector": "#f2a600"}
NAMES = {"G": "Revenue growth", "M": "Operating margin", "P": "Operating profit / sales"}
LABELS = {"rw": "no change", "last": "last change again", "own": "own mean", "sector": "sector mean", "pool": "pool",
          "qreg": "quantile regression", "fade": "fade (earlier study)", "simple": "simple rule, chosen as it went",
          "pool+native": "pool, own range", "qreg+native": "quantile regression, own range", "fade+native": "fade, own range",
          "pool+sector": "pool, errors of the sector", "pool+adapt": "pool, errors of the last 3 years"}


def _style(ax: Any) -> None:
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=MUTED, labelsize=8, length=0)
    ax.grid(axis="x", color=GRID, linewidth=0.6)
    ax.set_axisbelow(True)


def _save(fig: Any, path: Path, stamp: str) -> None:
    if stamp:
        fig.suptitle(stamp, x=0.995, ha="right", fontsize=8, color="#b00020")
    fig.savefig(path, dpi=150, metadata={"Software": None})
    plt.close(fig)


def skill(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """Share of "no change"'s CRPS each entry saves, one year ahead, with the interval over fiscal years."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.6), constrained_layout=True)
    for ax, target in zip(axes, ("G", "M")):
        cell = results["targets"].get(target, {}).get("1")
        _style(ax)
        ax.set_title(f"{NAMES[target]}, one year ahead", fontsize=10, color=INK, loc="left")
        if cell is None:
            ax.text(0.5, 0.5, "nothing scored", transform=ax.transAxes, ha="center", color=MUTED)
            continue
        names = [n for n in LABELS if n in cell["methods"] and n != "rw"]
        for row, name in enumerate(reversed(names)):
            value = cell["methods"][name]["skill"]
            interval = cell["against"].get(name, {}).get("rw", {}).get("year_interval_skill") if name not in config.BASELINES else None
            if interval:
                ax.plot(interval, [row, row], color="#9c9c9c", linewidth=2, solid_capstyle="round")
            ax.plot([value], [row], "o", color=BLUE, markersize=7, markeredgecolor="white", markeredgewidth=1.5)
        ax.axvline(0, color=INK, linewidth=0.8)
        ax.set_yticks(range(len(names)), [LABELS[n] for n in reversed(names)], color=INK, fontsize=8)
        ax.set_xlabel(f"share of no change's CRPS saved; {cell['n']} forecasts, {len(cell['cohorts'])} fiscal years\n"
                      "grey: 95% interval over fiscal years", fontsize=8, color=MUTED)
    _save(fig, path, stamp)


def coverage(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """How often the 80% range of the method that ships held, by fiscal year."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6), constrained_layout=True, sharey=True)
    for ax, target in zip(axes, ("G", "M")):
        cell = results["targets"].get(target, {}).get("1")
        _style(ax)
        ax.grid(axis="y", color=GRID, linewidth=0.6)
        ax.grid(axis="x", visible=False)
        shipped = results["ships"].get(target, {}).get("1")
        ax.set_title(f"{NAMES[target]}: 80% range of the method that ships", fontsize=10, color=INK, loc="left")
        if cell is None or shipped is None:
            continue
        by = cell["methods"][shipped["method"]]["cov80_by_cohort"]
        years = sorted(by)
        share = [by[y][0] / by[y][1] for y in years]
        ax.axhspan(*config.SHOW_RANGE_BETWEEN, color="#f0f0f0", zorder=0)
        ax.axhline(0.8, color=INK, linewidth=0.8)
        ax.plot(range(len(years)), share, "-o", color=BLUE, linewidth=2, markersize=7, markeredgecolor="white", markeredgewidth=1.5)
        for x, y in enumerate(years):
            ax.annotate(f"{by[y][0]}/{by[y][1]}", (x, share[x]), textcoords="offset points", xytext=(0, 8), ha="center", fontsize=7, color=MUTED)
        ax.set_xticks(range(len(years)), [f"FY{y}" for y in years])
        ax.set_ylim(0, 1.08)
        ax.set_xlabel(f"fiscal year forecast; all years together {shipped['cov80']:.0%} (band: shown if 70% to 90%)", fontsize=8, color=MUTED)
    axes[0].set_ylabel("share of outcomes inside", fontsize=8, color=MUTED)
    _save(fig, path, stamp)


def cohorts(results: dict[str, Any], path: Path, stamp: str = "") -> None:
    """Pool against each simple rule, fiscal year by fiscal year: the numbers the year interval is made of."""
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.8), constrained_layout=True)
    for ax, target in zip(axes, ("G", "M")):
        cell = results["targets"].get(target, {}).get("1")
        _style(ax)
        ax.grid(axis="y", color=GRID, linewidth=0.6)
        ax.grid(axis="x", visible=False)
        ax.set_title(f"{NAMES[target]}: pool minus each simple rule, per fiscal year", fontsize=10, color=INK, loc="left")
        against = None if cell is None else cell["against"].get("pool")
        if against is None:
            continue
        ax.axhline(0, color=INK, linewidth=0.8)
        for name in config.BASELINES:
            means = against[name]["cohort_means"]
            years = sorted(means)
            ax.plot(range(len(years)), [means[y] for y in years], "-o", color=SLOTS[name], linewidth=2, markersize=6,
                    markeredgecolor="white", markeredgewidth=1.2, label=f"against {LABELS[name]}")
        ax.set_xticks(range(len(years)), [f"FY{y}" for y in years])
        ax.set_xlabel("above zero: pool had the lower CRPS that year", fontsize=8, color=MUTED)
        ax.legend(fontsize=7, frameon=False, loc="best")
    axes[0].set_ylabel("CRPS of the rule minus CRPS of pool", fontsize=8, color=MUTED)
    _save(fig, path, stamp)
