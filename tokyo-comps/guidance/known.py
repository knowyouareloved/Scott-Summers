"""Worlds with a known answer: what can be found out, with how much data, before any real number is used.

    python -m guidance.known             # writes guidance/out/known (about half an hour on one core)

1. company   invented companies that publish a number: which way of using it is best with 0, 1, 3 and 7 past years?
2. sampler   is guidance/company.py's sampler right? Simulation-based calibration, as in arena/known.py.
3. together  how well do the year's and the industries' shares show, by the number of years and of companies, and do totals hold?
4. market    the hierarchical model with 300, 1,000 and 3,000 invented companies, one world each.
5. shocks    the same with 400 companies in twenty worlds: is the shock of a year found, and what is known of the next one?
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any, Callable

import numpy as np
from scipy import stats

from arena import config as arena_config, hier, known as arena_known
from lab.study import dump

from . import company, market, together

OUT = Path(__file__).resolve().parent / "out" / "known"
SEED = 20261227
HISTORY = (0, 1, 3, 7)
NOISE = (0.6, 1.0, 1.6)                         # the company's own noise over the model's
WORLD = {"bias": 0.3, "habit": 0.5, "company_year": 0.35, "model_year": 0.45, "shared_surprise": 0.4, "df": 4.0}
WAYS = ("model alone", "half and half", "company, own past errors", "company less its own mean error", "learned")


def invented(rng: np.random.Generator, companies: int, years: int, noise: float) -> tuple[np.ndarray, np.ndarray]:
    """(y, x), each (companies, years), in the model's own scale: y = outcome - model, x = company's number - model.

    A part of every outcome surprises both; the company's number has a bias, a habit of its own and a common error of the year."""
    w = WORLD
    e = lambda: rng.standard_t(w["df"], (companies, years)) * np.sqrt((w["df"] - 2) / w["df"])       # noqa: E731
    surprise = e()
    share = w["shared_surprise"]
    y = np.sqrt(share) * surprise + np.sqrt(1 - share) * e() + w["model_year"] * rng.normal(size=years)
    off = noise * (-np.sqrt(share) * surprise + np.sqrt(1 - share) * e()) + w["company_year"] * rng.normal(size=years)
    return y, y + off + w["bias"] + w["habit"] * rng.normal(size=(companies, 1))


def company_world(companies: int, history: int, noise: float, seed: int, draws: int = 600) -> dict[str, Any]:
    rng = np.random.default_rng([SEED, 1, companies, history, int(10 * noise), seed])
    y, x = invented(rng, companies, history + 1, noise)
    past_y, past_x, now_y, now_x = y[:, :history], x[:, :history], y[:, history], x[:, history]
    width = np.sqrt(1 + WORLD["model_year"] ** 2)
    base = width * rng.standard_t(4, (draws, companies)) * np.sqrt(0.5)
    made = {"model alone": base, "half and half": base + 0.5 * now_x}
    weight = None
    if history:
        off = past_x - past_y
        made["company, own past errors"] = now_x - rng.choice(off.ravel(), (draws, companies))
        centred = off - np.mean(off, axis=1, keepdims=True) if history > 1 else off - np.median(off)
        made["company less its own mean error"] = now_x - np.mean(off, axis=1) - rng.choice(centred.ravel(), (draws, companies))
        who, when = np.repeat(np.arange(companies), history), np.tile(np.arange(history), companies)
        new = rng.random(companies * history) < 0.5
        learned = company.fit(company.History(past_y.ravel(), past_x.ravel(), who, when, new), rng, draws, 300)
        made["learned"] = learned.predictive(now_x, np.arange(companies), rng.random(companies) < 0.5, rng)
        weight = float(np.mean(learned.weights))
    out: dict[str, Any] = {"weight": weight}
    for name, sample in made.items():
        low, high = np.quantile(sample, [0.1, 0.9], axis=0)
        out[name] = [float(np.mean([together.crps(sample[:, k], now_y[k]) for k in range(companies)])), float(np.mean((now_y >= low) & (now_y <= high)))]
    return out


def company_table(worlds: int, companies: int = 119) -> list[dict[str, Any]]:
    rows = []
    for noise in NOISE:
        for history in HISTORY:
            found = [company_world(companies, history, noise, k) for k in range(worlds)]
            alone = float(np.mean([f["model alone"][0] for f in found]))
            row: dict[str, Any] = {"noise": noise, "past_years": history, "worlds": worlds, "ways": {}}
            for way in WAYS:
                if way in found[0]:
                    values = np.array([f[way][0] for f in found]) / alone
                    row["ways"][way] = {"crps": float(np.mean(values)), "held80": float(np.mean([f[way][1] for f in found])),
                                        "se": float(np.std(values - np.array([f["model alone"][0] for f in found]) / alone, ddof=1) / np.sqrt(worlds))}
            if history:
                row["weight"] = [float(np.mean([f["weight"] for f in found])), float(np.std([f["weight"] for f in found], ddof=1))]
            rows.append(row)
    return rows


def calibration(repeats: int) -> dict[str, Any]:
    ranks: dict[str, list[int]] = {}
    for k in range(repeats):
        rng = np.random.default_rng([SEED, 2, k])
        w, mu = rng.normal(company.W_MEAN, company.W_SD, 2), float(rng.normal(0, company.MU_SD))
        ta, tu = np.abs(company.SPREAD * rng.standard_cauchy(2))
        sigma = float(np.sqrt(0.5 / rng.gamma(2.0)))
        who, when = np.repeat(np.arange(20), 4), np.tile(np.arange(4), 20)
        a, u = mu + ta * rng.normal(size=20), tu * rng.normal(size=4)
        x, new = rng.normal(0, 1.2, 80), rng.random(80) < 0.5
        y = np.where(new, w[1], w[0]) * x + a[who] + u[when] + sigma * rng.standard_t(company.NU, 80)
        got = company.fit(company.History(y, x, who, when, new), rng, 1980, 400)
        for name, true, sample in (("weight, standing", w[0], got.weights[:, 0]), ("weight, revised", w[1], got.weights[:, 1]), ("common bias", mu, got.mu),
                                   ("spread of habits", ta, got.ta), ("spread of years", tu, got.tu), ("noise", sigma, got.sigma), ("one company", a[0], got.a[:, 0])):
            ranks.setdefault(name, []).append(int(np.sum(sample[19::20] < true)))
    out = {}
    for name, values in ranks.items():
        counts = np.bincount(np.array(values) * 10 // 100, minlength=10)
        out[name] = {"counts": counts.tolist(), "p": float(stats.chisquare(counts).pvalue)}
    return {"repeats": repeats, "quantities": out}


def together_table(worlds: int, draws: int = 1000) -> list[dict[str, Any]]:
    """Scores with known shares; what is learned of them, and whether the 80% range of next year's mean score holds."""
    rows = []
    for ry, rs in ((0.0, 0.0), (0.1, 0.2)):
        for companies, industries in ((120, 17), (3000, 33)):
            for years in (0, 1, 3, 7):
                found = []
                for k in range(worlds):
                    rng = np.random.default_rng([SEED, 3, int(100 * ry), companies, years, k])
                    industry = np.arange(companies) % industries
                    true = together.Factors(np.array([ry]), np.array([rs]), np.array([1.0]), 0)
                    z = together.normal_draws(true, industry, 1, rng)[0]                # next year
                    past = [together.Year(together.normal_draws(true, industry, 1, rng)[0], industry) for _ in range(years)]
                    learned = together.learn(past)
                    mean = np.mean(together.normal_draws(learned, industry, draws, rng) if companies < 1000 else _means(learned, industry, draws, rng), axis=1)
                    low, high = np.quantile(mean, [0.1, 0.9])
                    alone = 1.2815515655446004 / np.sqrt(companies)
                    found.append([*learned.mean(), low <= np.mean(z) <= high, high - low, abs(np.mean(z)) <= alone])
                got = np.array(found, dtype=float)
                rows.append({"year_share": ry, "industry_share": rs, "companies": companies, "years": years, "worlds": worlds,
                             "found_year": [float(np.mean(got[:, 0])), float(np.std(got[:, 0]))], "found_industry": [float(np.mean(got[:, 1])), float(np.std(got[:, 1]))],
                             "held80": float(np.mean(got[:, 2])), "width": float(np.mean(got[:, 3])), "held80_if_independent": float(np.mean(got[:, 4]))})
    return rows


def _means(factors: together.Factors, industry: np.ndarray, draws: int, rng: np.random.Generator) -> np.ndarray:
    """The mean score of many companies, drawn without drawing the companies (one column)."""
    ry, rs = factors.draw(rng, draws)
    size = np.bincount(industry) / len(industry)
    return (np.sqrt(ry) * rng.normal(size=draws) + np.sqrt(rs) * (rng.normal(size=(draws, len(size))) @ size)
            + np.sqrt((1 - ry - rs) / len(industry)) * rng.normal(size=draws))[:, None]


def market_table(say: Callable[[str], None]) -> list[dict[str, Any]]:
    rows = []
    for companies in (300, 1000, 3000):
        rng = np.random.default_rng([SEED, 4, companies])
        truth = arena_known.fill(dict(arena_known.CENTRE), rng, 33, 8, companies)
        data, new = arena_known.simulate(truth, rng, half_from=6)
        began = time.monotonic()
        fit = market.fit(data, 1.0, [SEED, 5, companies])
        say(f"market {companies}: {time.monotonic() - began:.0f} s for four chains one after another")
        found = fit.summary()
        held = []
        for i in range(0, companies, max(companies // 300, 1)):
            q = hier.mixture_quantiles(*fit.predictive(data.companies[i], data.sectors[truth["sector_of"][i]], 8, bool(new["half"][i]), new["before"][i], new["y"][i],
                                                       np.random.default_rng([SEED, 6, i])), np.array([0.1, 0.5, 0.9]))
            held.append(q[0] <= new["w"][i] <= q[2])
        rows.append({"companies": companies, "rows": len(data.w), "numbers": data.dimension, "diagnostics": dict(fit.diagnostics), "held80": float(np.mean(held)),
                     "put_in": {"rho": truth["rho"], "c": truth["c0"], "sd_of_year_shock": truth["tau_u"], "sd_of_company_levels": truth["tau_a"],
                                "sd_of_log_scale_between_companies": truth["tau_omega"]},
                     "found": {name: found[name] for name in ("rho", "c", "sd_of_year_shock", "sd_of_company_levels", "sd_of_log_scale_between_companies")}})
    return rows


def spread_if_seen(shocks: np.ndarray) -> list[float]:
    """What eight shocks would say about their spread if they were seen WITHOUT error: posterior mean and 80% range under the model's prior.

    Their common mean is unknown: a shift of every year is the same as a shift of every company's level."""
    tau = np.linspace(0.005, 2.0, 4000)
    log = -(len(shocks) - 1) * np.log(tau) - 0.5 * float(np.sum((shocks - np.mean(shocks)) ** 2)) / tau ** 2 - 0.5 * (tau / arena_config.PRIORS["year_level"]) ** 2
    weight = np.exp(log - np.max(log))
    weight /= np.sum(weight)
    below = np.cumsum(weight)
    return [float(np.sum(weight * tau)), float(tau[np.searchsorted(below, 0.1)]), float(tau[np.searchsorted(below, 0.9)])]


def came_table() -> list[dict[str, Any]]:
    """The shocks that came in the three worlds of `market_table`, and what they alone say of their spread."""
    rows = []
    for companies in (300, 1000, 3000):
        shocks = arena_known.fill(dict(arena_known.CENTRE), np.random.default_rng([SEED, 4, companies]), 33, 8, companies)["u"][:8]
        rows.append({"companies": companies, "spread_that_came": float(np.std(shocks, ddof=1)), "if_seen": spread_if_seen(shocks)})
    return rows


def shock_table(worlds: int, companies: int = 400, years: int = 8) -> dict[str, Any]:
    """Many worlds instead of one: are the shocks of the finished years found, is their spread, and does the coming year's range hold?"""
    rows = []
    for k in range(worlds):
        rng = np.random.default_rng([SEED, 7, k])
        truth = arena_known.fill(dict(arena_known.CENTRE), rng, 33, years, companies)
        data, new = arena_known.simulate(truth, rng, half_from=6)
        fit = market.fit(data, 1.0, [SEED, 8, k], chains=2, warmup=350, draws=400)
        shocks = np.exp(fit.of("log_tau_u"))[:, None] * fit.of("z_u") 
        shocks = shocks - np.mean(shocks, axis=1, keepdims=True)                # a shift of all years is a shift of all companies' levels
        low, high = np.quantile(shocks, [0.1, 0.9], axis=0)
        spread = fit.summary()["sd_of_year_shock"]
        held = []
        for i in range(0, companies, 4):
            q = hier.mixture_quantiles(*fit.predictive(data.companies[i], data.sectors[truth["sector_of"][i]], years, bool(new["half"][i]), new["before"][i], new["y"][i],
                                                       np.random.default_rng([SEED, 9, k, i])), np.array([0.1, 0.5, 0.9]))
            held.append(q[0] <= new["w"][i] <= q[2])
        put = truth["u"][:years] - np.mean(truth["u"][:years])
        rows.append([float(np.mean((put >= low) & (put <= high))), float(np.sqrt(np.mean((shocks.mean(axis=0) - put) ** 2))), float(np.mean(high - low)), spread[0],
                     float(spread[1] <= truth["tau_u"] <= spread[2]), float(np.std(put, ddof=1)), float(np.mean(held)), fit.diagnostics["rhat_max"],
                     *(lambda seen: (seen[0], float(seen[1] <= truth["tau_u"] <= seen[2])))(spread_if_seen(put))])
    got = np.array(rows)
    return {"worlds": worlds, "companies": companies, "years": years, "put_in": arena_known.CENTRE["tau_u"], "years_inside_80": float(np.mean(got[:, 0])),
            "typical_miss_of_a_year": float(np.mean(got[:, 1])), "typical_width_of_a_year": float(np.mean(got[:, 2])), "spread_found": [float(np.mean(got[:, 3])), float(np.std(got[:, 3]))],
            "spread_inside_80": float(np.mean(got[:, 4])), "spread_of_the_shocks_that_came": [float(np.mean(got[:, 5])), float(np.std(got[:, 5]))],
            "held80": [float(np.mean(got[:, 6])), float(np.min(got[:, 6])), float(np.max(got[:, 6]))], "worst_rhat": float(np.max(got[:, 7])),
            "spread_if_seen": float(np.mean(got[:, 8])), "spread_if_seen_inside_80": float(np.mean(got[:, 9]))}


def markdown(found: dict[str, Any]) -> str:
    lines = ["# Worlds with a known answer", "", "Invented companies throughout. No real company's own forecast has been read.", "", "## The company's number", "",
             f"119 companies, {found['company'][0]['worlds']} worlds a row. CRPS over that of the model alone (standard error); below 1 is better.", "",
             "| Company's own noise over the model's | past years | half and half | company, own past errors | company less its own mean error | learned | 80% range of the learned one held | weight found (sd between worlds) |",
             "|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for row in found["company"]:
        cell = lambda way: f"{row['ways'][way]['crps']:.2f} ({row['ways'][way]['se']:.2f})" if way in row["ways"] else "nothing to learn from"     # noqa: B023, E731
        held = f"{100 * row['ways']['learned']['held80']:.0f}%" if "learned" in row["ways"] else ""
        weight = f"{row['weight'][0]:.2f} ({row['weight'][1]:.2f})" if "weight" in row else "0.50, fixed"
        lines.append(f"| {row['noise']} | {row['past_years']} | {cell(WAYS[1])} | {cell(WAYS[2])} | {cell(WAYS[3])} | {cell(WAYS[4])} | {held} | {weight} |")
    lines += ["", "## Is the sampler right?", "", f"{found['calibration']['repeats']} panels drawn from the priors; the rank of the true value among the draws should be flat.", "",
              "| quantity | ranks in ten equal bins | p |", "|---|---|---:|"]
    lines += [f"| {name} | {' '.join(map(str, one['counts']))} | {one['p']:.3f} |" for name, one in found["calibration"]["quantities"].items()]
    lines += ["", "## Companies that miss together", "",
              f"{found['together'][0]['worlds']} worlds a row. The last two columns: did the 80% range of next year's mean score hold, with the learned factors and as if companies were independent?", "",
              "| put in: year, industry | companies | finished years | found: year (sd) | industry (sd) | held | held if independent |", "|---|---:|---:|---:|---:|---:|---:|"]
    for row in found["together"]:
        lines.append(f"| {row['year_share']:.2f}, {row['industry_share']:.2f} | {row['companies']:,} | {row['years']} | {row['found_year'][0]:.2f} ({row['found_year'][1]:.2f}) | "
                     f"{row['found_industry'][0]:.2f} ({row['found_industry'][1]:.2f}) | {100 * row['held80']:.0f}% | {100 * row['held80_if_independent']:.0f}% |")
    lines += ["", "## A whole market in one model", "", "| companies | company-years | numbers sampled | worst R-hat | smallest effective size | divergences | 80% range held | rho 0.45: found | year shock 0.15: found |",
              "|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for row in found["market"]:
        d, f = row["diagnostics"], row["found"]
        span = lambda v: f"{v[0]:.3f} ({v[1]:.3f} to {v[2]:.3f})"                                   # noqa: E731
        lines.append(f"| {row['companies']:,} | {row['rows']:,} | {row['numbers']:,} | {d['rhat_max']:.3f} | {d['ess_min']:.0f} | {d['divergences']:.0f} | {100 * row['held80']:.0f}% | "
                     f"{span(f['rho'])} | {span(f['sd_of_year_shock'])} |")
    lines += ["", "Each row is ONE invented world. All companies of the year that is forecast share one shock, so the share held moves with it from world to world and says nothing about size.",
              "", "**Why the shock looks too large with 3,000 companies.** The spread put in is 0.15, but only eight shocks were drawn from it, and those are all the model can see:", "",
              "| companies | spread of the eight shocks that came | what they say of the spread if seen without any error (80% range) | found by the model |", "|---:|---:|---:|---:|"]
    for row, one in zip(found["came"], found["market"]):
        lines.append(f"| {row['companies']:,} | {row['spread_that_came']:.3f} | {span(row['if_seen'])} | {span(one['found']['sd_of_year_shock'])} |")
    many = found["shocks"]
    lines += ["", f"**The same in {many['worlds']} worlds** of {many['companies']} companies and {many['years']} finished years (worst R-hat {many['worst_rhat']:.3f}):", "",
              "| | |", "|---|---:|",
              f"| shocks of finished years, against their mean, inside their 80% range | {100 * many['years_inside_80']:.0f}% of {many['worlds'] * many['years']} |",
              f"| how far such a shock is missed, typically; width of its 80% range | {many['typical_miss_of_a_year']:.3f}; {many['typical_width_of_a_year']:.3f} |",
              f"| spread of the shocks: put in; that came (sd between worlds) | {many['put_in']:.2f}; {many['spread_of_the_shocks_that_came'][0]:.2f} ({many['spread_of_the_shocks_that_came'][1]:.2f}) |",
              f"| spread found by the model (sd between worlds); if the shocks were seen without error | {many['spread_found'][0]:.2f} ({many['spread_found'][1]:.2f}); {many['spread_if_seen']:.2f} |",
              f"| the spread put in was inside the 80% range of the model; if seen without error | {100 * many['spread_inside_80']:.0f}%; {100 * many['spread_if_seen_inside_80']:.0f}% of worlds |",
              f"| 80% range of the coming year held, mean of worlds (lowest, highest) | {100 * many['held80'][0]:.0f}% ({100 * many['held80'][1]:.0f}%, {100 * many['held80'][2]:.0f}%) |"]
    return "\n".join([*lines, ""])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    say: Callable[[str], None] = lambda line: print(line, file=sys.stderr, flush=True)               # noqa: E731
    parts: dict[str, Callable[[], Any]] = {"company": lambda: company_table(100), "calibration": lambda: calibration(400), "together": lambda: together_table(400),
                                           "market": lambda: market_table(say), "came": came_table, "shocks": lambda: shock_table(20)}
    parser.add_argument("--only", nargs="+", choices=list(parts), help="compute these parts again and keep the others")
    args = parser.parse_args(argv)
    OUT.mkdir(parents=True, exist_ok=True)
    kept, final = OUT / ".partial.json", OUT / "known.json"
    done: dict[str, Any] = json.loads(kept.read_text(encoding="utf-8")) if kept.exists() else {}
    if args.only and not done:
        done = {name: one for name, one in json.loads(final.read_text(encoding="utf-8")).items() if name not in args.only}
    for name, make in parts.items():            # a run that was stopped goes on where it was
        if name not in done:
            done[name] = make()
            kept.write_text(json.dumps(done), encoding="utf-8")
            say(name)
    dump(final, done)
    (OUT / "known.md").write_text(markdown(json.loads(final.read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    kept.unlink()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
