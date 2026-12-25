"""What can an in-year panel of a given shape detect? Run BEFORE any real in-year outcome is read.

docs/NOWCAST.md, section 9. Everything here is simulation with assumed parameters; no real
figure is read. It shares no code with `nowcast/` (the package under test) or with `lab/`.

    python nowcast/analysis/power.py --companies 136 --quarterly 7 --half 2 --reps 300

`--quarterly` is the number of cohorts (fiscal years) for which Q1, H1 and Q3 reports exist,
`--half` the number of later cohorts with only an H1 report. One more year of year-to-date
figures is assumed before the first cohort, because every in-year report prints last year's
same period beside its own.

The simulated world. Revenue of company i in quarter j of year t:

    log R(i,t,j) = log R(i,t-1,j) + m_i + A_t + x(i,t,j) + n(i,t,j)

m_i a company's mean growth, A_t a shock every company shares in year t, x a company's own
AR(1) over consecutive quarters (persistence `phi`), n noise that does not persist. One world
adds a shock that every company shares and that arrives only in the second half of a year, in
one year of five: what a pandemic or a tax rise in mid-year does to every in-year rule at once. Seasonal
shares differ by sector (one sector is strongly back-loaded) and by company. The "carry" b,
how much of the year-to-date change shows up in the rest of the year, is not set directly: it
follows from phi and the sizes of x, n and A, and is measured in each world on a large sample.

Entries, as the protocol names them (each a point forecast of the full year at Q1, H1, Q3):

    rw        no change: last year's full year
    rest      year-to-date + last year's remainder                    (carry 0)
    carried   last year's full year x year-to-date growth             (carry 1)
    share     year-to-date / the company's mean past share
    carry     year-to-date + last year's remainder x exp(b x year-to-date growth), b fitted
              without intercept on all earlier company-years (the candidate). Before any pair
              exists to fit b on, `--first` decides: `rest` (the mechanical rule under the
              candidate's name), `half` (b = 0.5), or `none` (no forecast, the cohort is not scored)

Ranges: the shared layer (errors of the same entry at the same point in earlier cohorts, at least
20, order statistics as in round 1's A1 and A2). Score: CRPS as twice the mean pinball loss over
19 quantiles of log full-year revenue. Decision: at a point the candidate is "better" when,
against EACH of the four baselines, the t interval over cohort means of the paired difference
and the percentile interval over resampled companies both lie above zero. H1 is tested first;
the last rows of each world compare what follows: Q1 and Q3 in a fixed order, or together under Holm.

A second world is additive (operating profit over last year's revenue): the same structure on
changes instead of log changes, with the registered guard on profit shares.
"""
from __future__ import annotations

import argparse
import math
from dataclasses import dataclass

import numpy as np
from scipy import stats

LEVELS = np.arange(1, 20) / 20.0
POINTS = ("Q1", "H1", "Q3")
BASELINES = ("rw", "rest", "carried", "share")
MIN_ERRORS = 20
MIN_COHORTS = 4


@dataclass(frozen=True)
class World:
    name: str
    phi: float            # persistence of a company's own growth from one quarter to the next
    own: float            # sd of the innovation of that persistent part, per quarter
    noise: float          # sd of quarterly growth that does not persist
    year: float           # sd of the shock all companies share in a year
    level: float = 0.0    # sd of a company-year effect present in all four quarters (carry 1 when alone)
    year_rho: float = 0.0  # correlation of the shared shock from one year to the next
    additive: bool = False
    breaks: float = 0.0   # sd of a shock all companies share that arrives in the second half of one year in five


WORLDS = (
    World("no memory beyond a company's mean growth", phi=0.0, own=0.0, noise=0.10, year=0.0),
    World("low persistence", phi=0.3, own=0.06, noise=0.06, year=0.03),
    World("middle persistence", phi=0.6, own=0.05, noise=0.04, year=0.04),
    World("high persistence", phi=0.85, own=0.04, noise=0.025, year=0.04),
    World("carry 1: one company-year effect, all quarters alike", phi=0.0, own=0.0, noise=0.004, year=0.05, level=0.07),
    World("middle persistence, years correlated 0.5", phi=0.6, own=0.05, noise=0.04, year=0.04, year_rho=0.5),
    World("middle persistence, a shared break in the second half of one year in five", phi=0.6, own=0.05, noise=0.04,
          year=0.04, breaks=0.10),
    World("profit (additive), middle persistence", phi=0.6, own=0.004, noise=0.004, year=0.003, additive=True),
    World("profit (additive), no memory", phi=0.0, own=0.0, noise=0.006, year=0.0, additive=True),
)


def simulate(world: World, n: int, years: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """-> quarterly values, shape (company, year, quarter), and each company's sector (0..7)."""
    sector = np.arange(n) % 8
    base = np.where(sector[:, None] == 0, np.array([0.20, 0.22, 0.22, 0.36]), np.array([0.24, 0.25, 0.25, 0.26]))
    share = base * np.exp(rng.normal(0, 0.06, size=(n, 4)))
    share /= share.sum(axis=1, keepdims=True)
    shock = np.empty(years)
    previous = 0.0
    for t in range(years):
        previous = world.year_rho * previous + math.sqrt(1 - world.year_rho ** 2) * rng.normal(0, 1)
        shock[t] = world.year * previous
    x = np.zeros(n)
    if world.phi:
        x = rng.normal(0, world.own / math.sqrt(1 - world.phi ** 2), size=n)
    mean = rng.normal(0.02, 0.02, size=n) if not world.additive else np.zeros(n)
    out = np.empty((n, years, 4))
    if world.additive:
        # operating profit per quarter as a share of a year's revenue (taken as 1): margin about 8%, sector 0 back-loaded
        margin = np.clip(rng.normal(0.08, 0.04, size=n), 0.01, None)
        last = margin[:, None] * share
    else:
        last = share * np.exp(rng.normal(0, 1, size=n))[:, None]
    for t in range(years):
        effect = rng.normal(0, world.level, size=n) if world.level else np.zeros(n)
        late = rng.normal(0, world.breaks) if world.breaks and rng.random() < 0.2 else 0.0
        for j in range(4):
            x = world.phi * x + rng.normal(0, world.own, size=n) if world.own else x
            change = mean + shock[t] + (late if j >= 2 else 0.0) + effect + x + rng.normal(0, world.noise, size=n)
            last = last.copy()
            last[:, j] = last[:, j] + change if world.additive else last[:, j] * np.exp(change)
            out[:, t, j] = last[:, j]
    return out, sector


def layer(point: np.ndarray, errors: np.ndarray) -> np.ndarray | None:
    """Round 1's range layer (A1, A2): 19 quantiles from a point and the sorted past errors, or None."""
    m = len(errors)
    if m < MIN_ERRORS:
        return None
    errors = np.sort(errors)
    out = np.empty((len(point), 19))
    for slot in range(19):
        twentieth = slot + 1
        if twentieth == 10:
            out[:, slot] = point
        elif twentieth < 10:
            k = ((m + 1) * twentieth) // 20
            if k < 1:
                return None
            out[:, slot] = np.minimum(point, point + errors[k - 1])
        else:
            k = -((-(m + 1) * twentieth) // 20)
            if k > m:
                return None
            out[:, slot] = np.maximum(point, point + errors[k - 1])
    return out


def crps(quantiles: np.ndarray, truth: np.ndarray) -> np.ndarray:
    gap = truth[:, None] - quantiles
    return 2 * np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap).mean(axis=1)


def points_of(values: np.ndarray, t: int, k: int, world: World, b: float | None) -> tuple[dict[str, np.ndarray], np.ndarray, np.ndarray]:
    """Point forecasts for year index t after k quarters (in the scored unit), with y and r of that year.

    Revenue is scored as log of the full year; profit as full-year profit over last year's revenue (taken as 1 here).
    """
    ytd, ytd_last = values[:, t, :k].sum(axis=1), values[:, t - 1, :k].sum(axis=1)
    full_last, full = values[:, t - 1].sum(axis=1), values[:, t].sum(axis=1)
    rest_last, rest = full_last - ytd_last, full - ytd
    past = [values[:, s, :k].sum(axis=1) / values[:, s].sum(axis=1) for s in range(t)]
    if world.additive:
        s_rev = np.full(len(ytd), k / 4.0)                 # the revenue share that scales y and r (flat here)
        y, r = (ytd - ytd_last) / s_rev, (rest - rest_last) / (1 - s_rev)
        usable = np.all([(p >= 0.10) & (p <= 1.0) for p in past], axis=0) & (full_last > 0)      # the registered guard
        mechanical = ytd + rest_last
        made = {"rw": full_last, "rest": mechanical,
                "carried": np.where((past[-1] >= 0.10) & (past[-1] <= 1.0) & (full_last > 0), ytd / past[-1], mechanical),
                "share": np.where(usable, ytd / np.mean(past, axis=0), mechanical),
                "carry": mechanical if b is None else ytd + rest_last + (1 - s_rev) * b * y}
        return made, y, r
    y, r = np.log(ytd / ytd_last), np.log(rest / rest_last)
    made = {"rw": full_last, "rest": ytd + rest_last, "carried": full_last * ytd / ytd_last,
            "share": ytd / np.mean(past, axis=0),
            "carry": ytd + rest_last if b is None else ytd + rest_last * np.exp(b * y)}
    return {name: np.log(value) for name, value in made.items()}, y, r


def truth_of(values: np.ndarray, t: int, world: World) -> np.ndarray:
    full = values[:, t].sum(axis=1)
    return full if world.additive else np.log(full)


def one_panel(world: World, n: int, quarterly: int, half: int, rng: np.random.Generator,
              first: str = "none", resamples: int = 400) -> dict[str, dict[str, object]]:
    """One simulated study -> per point, the paired differences' test results against each baseline."""
    years = 1 + quarterly + half
    values, _ = simulate(world, n, years, rng)
    result: dict[str, dict[str, object]] = {}
    for k, name in enumerate(POINTS, start=1):
        cohorts = range(1, years) if name == "H1" else range(1, 1 + quarterly)
        errors: dict[str, list[np.ndarray]] = {e: [] for e in (*BASELINES, "carry")}
        pairs_y: list[np.ndarray] = []
        pairs_r: list[np.ndarray] = []
        diffs: dict[str, list[np.ndarray]] = {e: [] for e in BASELINES}
        base_scores: dict[str, list[np.ndarray]] = {e: [] for e in BASELINES}
        fitted = []
        for t in cohorts:
            b = 0.5 if first == "half" else None
            if pairs_y:
                yy, rr = np.concatenate(pairs_y), np.concatenate(pairs_r)
                b = float(yy @ rr / (yy @ yy))
                fitted.append(b)
            made, y, r = points_of(values, t, k, world, b)
            truth = truth_of(values, t, world)
            ranges = {e: layer(made[e], np.concatenate(errors[e])) if errors[e] else None for e in made}
            if first == "none" and not pairs_y:
                ranges["carry"] = None                                 # no number at all until b can be fitted
            if all(q is not None for q in ranges.values()):
                score = {e: crps(ranges[e], truth) for e in made}          # type: ignore[arg-type]
                for e in BASELINES:
                    diffs[e].append(score[e] - score["carry"])
                    base_scores[e].append(score[e])
            for e in made:
                if not (e == "carry" and first == "none" and not pairs_y):
                    errors[e].append(truth - made[e])
            pairs_y.append(y)
            pairs_r.append(r)
        scored = len(diffs["rw"])
        tests = {}
        for e in BASELINES:
            if scored < MIN_COHORTS:
                tests[e] = None
                continue
            d = np.stack(diffs[e])                       # (cohort, company)
            means = d.mean(axis=1)
            spread = means.std(ddof=1)
            half_width = stats.t.ppf(0.975, scored - 1) * spread / math.sqrt(scored)
            p = float(2 * stats.t.sf(abs(means.mean()) / (spread / math.sqrt(scored)), scored - 1)) if spread > 0 else 1.0
            per_company = d.mean(axis=0)
            draws = rng.integers(0, n, size=(resamples, n))
            lo = float(np.quantile(per_company[draws].mean(axis=1), 0.025))
            tests[e] = {"mean": float(d.mean()), "base": float(np.mean(base_scores[e])), "year_lo": float(means.mean() - half_width),
                        "year_hi": float(means.mean() + half_width), "p": p if means.mean() > 0 else 1.0, "company_lo": lo}
        result[name] = {"scored": scored, "tests": tests, "b": float(np.mean(fitted)) if fitted else float("nan")}
    return result


def summarise(world: World, n: int, quarterly: int, half: int, reps: int, seed: int, first: str) -> list[str]:
    rng = np.random.default_rng(seed)
    runs = [one_panel(world, n, quarterly, half, rng, first) for _ in range(reps)]
    lines = []
    passed = {alpha: {name: np.zeros(reps, dtype=bool) for name in POINTS} for alpha in (0.05, 0.025)}
    for name in POINTS:
        scored = runs[0][name]["scored"]
        if scored < MIN_COHORTS:                                       # type: ignore[operator]
            lines.append(f"| {world.name} | {name} | {scored} | | | | | too few cohorts: no verdict possible | |")
            continue
        b = np.mean([run[name]["b"] for run in runs])
        cells = []
        hardest, hardest_gain = "", math.inf
        alone = {}
        for e in BASELINES:
            tests = [run[name]["tests"][e] for run in runs]            # type: ignore[index]
            true_mean = np.mean([t["mean"] for t in tests])
            gain = true_mean / np.mean([t["base"] for t in tests])
            holds = np.mean([t["year_lo"] <= true_mean <= t["year_hi"] for t in tests])
            over = np.mean([t["year_lo"] > true_mean for t in tests])       # the interval lies wholly above the truth: the miss that flatters
            alone[e] = np.mean([t["year_lo"] > 0 and t["company_lo"] > 0 for t in tests])
            cells.append((e, gain, holds, over))
            if gain < hardest_gain:
                hardest, hardest_gain = e, gain
        for alpha in passed:
            for r, run in enumerate(runs):
                tests = run[name]["tests"]                             # type: ignore[assignment]
                passed[alpha][name][r] = all(t["p"] <= alpha and t["company_lo"] > 0 for t in tests.values())   # type: ignore[union-attr]
        gains = ", ".join(f"{e} {gain:+.0%}" for e, gain, _, _ in cells)
        holds, over = min((h, o) for _, _, h, o in cells)
        lines.append(f"| {world.name} | {name} | {scored} | {b:.2f} | {gains} | {hardest} {hardest_gain:+.1%} | {holds:.0%} ({over:.0%}) | "
                     f"{alone[hardest]:.0%} | {passed[0.05][name].mean():.0%} / {passed[0.025][name].mean():.0%} |")
    # After H1: a fixed order of the two other points, or the two together under Holm. A point counts only if H1 passed.
    worst = {name: np.array([max((t["p"] if t["company_lo"] > 0 else 1.0) for t in run[name]["tests"].values())      # type: ignore[union-attr]
                             if run[name]["scored"] >= MIN_COHORTS else 1.0 for run in runs]) for name in POINTS}    # type: ignore[operator]
    gate = worst["H1"] <= 0.05
    for order in (("Q1", "Q3"), ("Q3", "Q1")):
        second = gate & (worst[order[0]] <= 0.05)
        third = second & (worst[order[1]] <= 0.05)
        lines.append(f"| {world.name} | H1, then {order[0]}, then {order[1]} (fixed order) at 5% | | | | | | | "
                     f"H1 {gate.mean():.0%}, {order[0]} {second.mean():.0%}, {order[1]} {third.mean():.0%} |")
    low, high = np.minimum(worst["Q1"], worst["Q3"]), np.maximum(worst["Q1"], worst["Q3"])
    first = gate & (low <= 0.025)
    both = first & (high <= 0.05)
    q1 = (first & (worst["Q1"] <= worst["Q3"])) | both
    q3 = (first & (worst["Q3"] < worst["Q1"])) | both
    lines.append(f"| {world.name} | H1, then Q1 and Q3 together (Holm) at 5% | | | | | | | H1 {gate.mean():.0%}, Q1 {q1.mean():.0%}, Q3 {q3.mean():.0%} |")
    return lines


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--companies", type=int, default=136)
    parser.add_argument("--quarterly", type=int, default=7, help="cohorts with Q1, H1 and Q3 reports")
    parser.add_argument("--half", type=int, default=2, help="later cohorts with an H1 report only")
    parser.add_argument("--reps", type=int, default=300)
    parser.add_argument("--seed", type=int, default=20261224)
    parser.add_argument("--first", choices=("rest", "half", "none"), default="none",
                        help="the candidate before any pair exists to fit b on: the mechanical rule, b = 0.5, or no forecast")
    args = parser.parse_args()
    print(f"companies {args.companies}, cohorts with quarterly reports {args.quarterly}, with a half-year report only {args.half}, "
          f"{args.reps} simulated studies per world, seed {args.seed}, candidate before its first fit: {args.first}. ALL SIMULATION, assumed parameters.\n")
    print("| World | Point | Scored cohorts | Fitted carry b | True gain of the candidate over each baseline (share of its CRPS) | "
          "Hardest baseline | Year interval holds the truth, lowest of four (share of studies where it lies wholly above the truth) | 'Better' against the hardest alone | "
          "'Better' by the full rule at 5% / 2.5% |")
    print("|---|---|---:|---:|---|---|---:|---:|---|")
    for world in WORLDS:
        for line in summarise(world, args.companies, args.quarterly, args.half, args.reps, args.seed, args.first):
            print(line)


if __name__ == "__main__":
    main()
