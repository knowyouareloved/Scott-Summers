"""The workshop's three pictures, drawn from results.json alone, in the style of the two studies."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from lab.figures import BLUE, GRID, INK, MUTED, _save, _style, plt

from .entrants import ABOUT, ABLATIONS, BASELINES
from .report import NAMES


def _stamp(results: dict[str, Any]) -> str:
    return "SYNTHETIC PANEL: made-up companies" if results["synthetic"] else "Workshop on years already looked at: exploratory, not evidence"


def skill(results: dict[str, Any], path: Path) -> None:
    """CRPS as a share of the plain sum's: one small dot a fiscal year, the mean of years as a large one."""
    fig, axes = plt.subplots(1, 2, figsize=(11, 5), constrained_layout=True)
    for ax, (target, cell) in zip(axes, results["targets"].items()):
        _style(ax)
        ax.set_title(f"{NAMES[target]}, at the half year", fontsize=10, color=INK, loc="left")
        names = sorted((n for n in cell["entries"] if n not in ("rw", "start")), key=lambda n: -cell["entries"][n]["mean_yearly_ratio"])
        for row, name in enumerate(names):
            m = cell["entries"][name]
            values = list(m["yearly_ratio"].values())
            colour = MUTED if name in BASELINES else BLUE
            ax.plot(values, [row] * len(values), "o", color=colour, markersize=4, alpha=0.35, markeredgewidth=0)
            ax.plot([m["mean_yearly_ratio"]], [row], "o", color=colour, markersize=9, markeredgecolor="white", markeredgewidth=1.5)
        ax.axvline(1, color=INK, linewidth=0.8)
        ax.set_yticks(range(len(names)), [ABOUT[n]["name_en"] for n in names], color=INK, fontsize=8)
        ax.set_xlabel("CRPS as a share of the plain sum's: left is better\nlarge: mean of the years, small: each year\nblue: new entrants, grey: study 2's rules",
                      fontsize=8, color=MUTED)
    _save(fig, path, _stamp(results))


def coverage(results: dict[str, Any], path: Path) -> None:
    """How often the 80% range held, year by year, before and after the range learns from its misses."""
    pairs = {"R": (("share", "simple+adapt"), ("hier", "hier+adapt")), "O": (("rest", "simple+adapt"), ("hier", "hier+adapt"))}
    fig, axes = plt.subplots(2, 2, figsize=(11, 6.4), constrained_layout=True, sharey=True)
    for line, (target, cell) in zip(axes, results["targets"].items()):
        for ax, (fixed, steered) in zip(line, pairs[target]):
            _style(ax)
            ax.grid(axis="x", visible=False)
            ax.grid(axis="y", color=GRID, linewidth=0.6)
            years = list(cell["entries"][fixed]["cov80_by_year"])
            for name, colour in ((fixed, MUTED), (steered, BLUE)):
                values = [100 * v for v in cell["entries"][name]["cov80_by_year"].values()]
                ax.plot(range(len(years)), values, "-o", color=colour, linewidth=2, markersize=6, markeredgecolor="white", label=ABOUT[name]["name_en"])
            ax.axhline(80, color=INK, linewidth=0.8)
            ax.set_xticks(range(len(years)), [f"FY{y}" for y in years])
            ax.set_ylim(0, 103)
            ax.set_title(f"{NAMES[target]}: 80% range held, % of companies", fontsize=10, color=INK, loc="left")
            ax.legend(fontsize=8, frameon=False, loc="lower right", labelcolor=INK)
    _save(fig, path, _stamp(results))


def ablation(results: dict[str, Any], path: Path) -> None:
    """What the hierarchical model loses without each of its parts."""
    fig, axes = plt.subplots(1, 2, figsize=(11, 3.6), constrained_layout=True, sharey=True)
    for ax, (target, cell) in zip(axes, results["targets"].items()):
        _style(ax)
        ax.set_title(f"{NAMES[target]}: hierarchical model without ...", fontsize=10, color=INK, loc="left")
        names = list(cell["ablation"])[::-1]
        for row, name in enumerate(names):
            c = cell["ablation"][name]["against_full"]
            if c["year_interval_skill"]:
                ax.plot([-100 * v for v in c["year_interval_skill"]], [row, row], color="#9c9c9c", linewidth=2, solid_capstyle="round")
            ax.plot([-100 * c["skill"]], [row], "o", color=BLUE, markersize=8, markeredgecolor="white", markeredgewidth=1.5)
        ax.axvline(0, color=INK, linewidth=0.8)
        ax.set_yticks(range(len(names)), [", ".join(ABLATIONS[n]).replace("_", " ") for n in names], color=INK, fontsize=8)
        ax.set_xlabel("CRPS worse by, % (grey: 95% interval over fiscal years)", fontsize=8, color=MUTED)
    _save(fig, path, _stamp(results))


def calibration(found: dict[str, Any], path: Path) -> None:
    """Simulation-based calibration: the ranks of the true values, against what chance allows."""
    rows = found["calibration"]["quantities"]
    fig, axes = plt.subplots(3, 6, figsize=(12, 5), constrained_layout=True, sharey=True)
    for ax in axes.flat:
        ax.axis("off")
    for ax, (name, row) in zip(axes.flat, rows.items()):
        ax.axis("on")
        _style(ax)
        ax.grid(axis="x", visible=False)
        counts = np.array(row["counts"])
        expected = counts.sum() / len(counts)
        ax.axhspan(expected - 1.96 * np.sqrt(expected * 0.9), expected + 1.96 * np.sqrt(expected * 0.9), color=GRID)
        ax.bar(range(len(counts)), counts, color=BLUE, width=0.86)
        ax.set_xticks([])
        ax.set_title(f"{name}  p = {row['p']:.2f}", fontsize=8, color=INK, loc="left")
    _save(fig, path, f"{found['calibration']['repeats']} made-up panels; grey: where 95% of bars fall if the sampler is right")
