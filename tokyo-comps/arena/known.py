"""The hierarchical model against worlds with a known answer, before it sees a real number.

    python -m arena.known            # writes arena/out/known: known.json, known.md, calibration.png (about half an hour of computing)
    python -m arena.known --quick    # the few repetitions the smoke run uses, printed

Three questions, each with its own table:

1. Is the sampler right for this model? Simulation-based calibration (Talts, Betancourt, Simpson, Vehtari and
   Gelman 2018): draw the parameters from the priors, data from the parameters, fit, and note the rank of the
   true value among the posterior draws. If density, gradient, sampler and simulator agree, every rank is
   equally likely. A chi-squared test per quantity, with Holm's correction over all of them.
2. Does it find numbers that were put in, and do its ranges hold, when its assumptions are true?
3. What happens to its ranges when an assumption is false? One world per assumption.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Callable

import numpy as np
from scipy import special, stats

from lab.scores import RANGES, holm

from . import config, figures, hier, native

HERE = Path(__file__).resolve().parent
LEVELS = np.array(config.QUANTILES)


def draw_prior(rng: np.random.Generator, sectors: int, years: int, companies: int) -> dict[str, Any]:
    """One set of parameters from the priors of the full model (in units)."""
    p = config.PRIORS
    half = lambda scale: float(abs(rng.normal(0, scale)))                                           # noqa: E731
    out: dict[str, Any] = {
        "rho": float(special.expit(rng.normal(0, p["logit_rho_sd"]))), "c0": rng.normal(p["c_mean"], p["c_sd"]), "tau_c": half(p["c_sector"]),
        "m0": rng.normal(0, p["m_sd"]), "tau_m": half(p["m_sector"]), "tau_a": half(p["a_company"]),
        "lam": rng.normal(p["log_scale_mean"], p["log_scale_sd"]), "tau_omega": half(p["log_scale_company"]), "kappa": rng.normal(0, p["regime_sd"]),
        "tau_u": half(p["year_level"]), "tau_h": half(p["year_scale"]), "nu": 2 + float(np.exp(rng.normal(p["log_nu_mean"], p["log_nu_sd"])))}
    return fill(out, rng, sectors, years, companies)


def fill(out: dict[str, Any], rng: np.random.Generator, sectors: int, years: int, companies: int) -> dict[str, Any]:
    """Add the effects the spreads imply. One year more than is fitted: the year to be forecast."""
    out["sector_of"] = np.arange(companies) % sectors
    out["c"] = out["c0"] + out["tau_c"] * rng.normal(size=sectors)
    out["m"] = out["m0"] + out["tau_m"] * rng.normal(size=sectors)
    out["a"] = out["m"][out["sector_of"]] + out["tau_a"] * rng.normal(size=companies)
    out["omega"] = out["tau_omega"] * rng.normal(size=companies)
    out["u"], out["h"] = out["tau_u"] * rng.normal(size=years + 1), out["tau_h"] * rng.normal(size=years + 1)
    return out


def simulate(t: dict[str, Any], rng: np.random.Generator, half_from: int, change_sd: float = 1.0, drift: float = 0.0, skew: float = 0.0,
             lopsided: float = 0.0, break_at_end: float = 0.0) -> tuple[hier.Data, dict[str, np.ndarray]]:
    """Every company's years in order -> (all years but the last as Data, the last as cases to forecast).

    The keyword arguments break one assumption each: company levels that wander, errors with a long side,
    falls that are given back less than rises, and a last year with a shock no earlier year had.
    """
    companies, years = len(t["a"]), len(t["u"]) - 1
    names, sectors = tuple(f"c{i:03d}" for i in range(companies)), tuple(f"s{s:02d}" for s in range(len(t["c"])))
    sd = np.exp(t["lam"] + t["omega"])

    def error(size: int) -> np.ndarray:
        e = rng.standard_t(t["nu"], size)
        return e if not skew else e + skew * (rng.exponential(1.0, size) - 1.0)

    w = t["a"] + sd / np.sqrt(1 - t["rho"] ** 2) * error(companies)
    first, level = w.copy(), t["a"].copy()
    rows: list[tuple[np.ndarray, ...]] = []
    for year in range(years + 1):
        y = rng.normal(0, change_sd, companies)
        level = level + drift * rng.normal(size=companies)
        half = float(year >= half_from)
        c = t["c"][t["sector_of"]] * np.where(y < 0, 1 - lopsided, 1.0)
        shock = t["u"][year] + (break_at_end if year == years else 0.0)
        mean = level + t["rho"] * (w - level) - c * y + shock
        new = mean + sd * np.exp(t["h"][year] + t["kappa"] * half) * error(companies)
        rows.append((np.arange(companies), np.full(companies, year), np.full(companies, half), new, w, y))
        w = new
    company, year_of, half_of, now, before, change = (np.concatenate([row[k] for row in rows[:-1]]) for k in range(6))
    data = hier.Data(names, sectors, tuple(range(years)), t["sector_of"], company.astype(int), year_of.astype(int), half_of, now, before, change,
                     np.arange(companies), first)
    last = rows[-1]
    return data, {"year": last[1], "half": last[2], "w": last[3], "before": last[4], "y": last[5]}


def truths(t: dict[str, Any]) -> dict[str, float]:
    return {"logit_rho": float(special.logit(t["rho"])), "c0": t["c0"], "log_tau_c": np.log(t["tau_c"]), "m0": t["m0"],
            "log_tau_m": np.log(t["tau_m"]), "log_tau_a": np.log(t["tau_a"]), "lam": t["lam"], "log_tau_omega": np.log(t["tau_omega"]),
            "kappa": t["kappa"], "log_tau_u": np.log(t["tau_u"]), "log_tau_h": np.log(t["tau_h"]), "log_nu": np.log(t["nu"] - 2)}


def calibration(repeats: int, seed: int = config.SEED, bins: int = 10, thin: int = 10,
                progress: Callable[[str], None] | None = None) -> dict[str, Any]:
    """Simulation-based calibration of the full model on a small panel (20 companies, 4 sectors, 5 years)."""
    ranks: dict[str, list[int]] = {}
    size, divergent, kept = 99, 0, 0
    for k in range(repeats):
        rng = np.random.default_rng([seed, 1, k])
        t = draw_prior(rng, 4, 5, 20)
        data, _ = simulate(t, rng, half_from=3)
        fit = hier.fit(data, 1.0, [seed, 2, k], chains=1, warmup=400, draws=99 * thin)
        divergent += fit.diagnostics["divergences"] > 0
        kept += int(fit.diagnostics["divergences"])
        kept_draws = np.arange(size) * thin + thin - 1
        true = {**truths(t), "a[0]": t["a"][0], "c[0]": t["c"][0], "sd[0]": t["lam"] + t["omega"][0], "u[4]": t["u"][4], "h[4]": t["h"][4]}
        got = {name: fit.of(name) for name in hier.GLOBALS}
        got |= {"a[0]": fit.levels()[:, 0], "c[0]": fit.of("c0") + np.exp(fit.of("log_tau_c")) * fit.of("z_c")[:, 0],
                "sd[0]": fit.of("lam") + np.exp(fit.of("log_tau_omega")) * fit.of("z_omega")[:, 0], "u[4]": np.exp(fit.of("log_tau_u")) * fit.of("z_u")[:, 4], "h[4]": np.exp(fit.of("log_tau_h")) * fit.of("z_h")[:, 4]}
        for name, value in true.items():
            ranks.setdefault(name, []).append(int(np.sum(got[name][kept_draws] < value)))
        if progress and (k + 1) % 20 == 0:
            progress(f"calibration {k + 1}/{repeats}")
    out: dict[str, Any] = {"repeats": repeats, "fits_with_a_divergence": divergent, "divergences": kept, "quantities": {}}
    for name, values in ranks.items():
        counts = np.bincount(np.array(values) * bins // (size + 1), minlength=bins)
        out["quantities"][name] = {"counts": counts.tolist(), "p": float(stats.chisquare(counts).pvalue)}
    names = list(out["quantities"])
    rejected = holm([out["quantities"][name]["p"] for name in names])
    out["rejected_after_holm"] = [name for name, no in zip(names, rejected) if no]
    return out


CENTRE = {"rho": 0.45, "c0": 0.45, "tau_c": 0.12, "m0": 0.3, "tau_m": 0.5, "tau_a": 1.2, "lam": -0.7, "tau_omega": 0.5, "kappa": -0.2,
          "tau_u": 0.15, "tau_h": 0.2, "nu": 5.0}
WORLDS: dict[str, tuple[dict[str, float], dict[str, float], int]] = {       # changed parameters, broken assumptions, model
    "as assumed": ({}, {}, hier.FULL),
    "`rest` is true (rho = 1, c = 1)": ({"rho": 0.97, "c0": 1.0, "tau_c": 0.01}, {}, hier.FULL),
    "`share` is true (rho = 0, c = 0)": ({"rho": 0.02, "c0": 0.0, "tau_c": 0.01}, {}, hier.FULL),
    "WRONG: company levels wander": ({}, {"drift": 0.4}, hier.FULL),
    "WRONG: errors have a long upper side": ({}, {"skew": 1.0}, hier.FULL),
    "WRONG: falls are given back half as much as rises": ({}, {"lopsided": 0.5}, hier.FULL),
    "WRONG: the year forecast has a shock no year had": ({}, {"break_at_end": 0.8}, hier.FULL),
    "as assumed, model without a scale per company": ({}, {}, hier.without("company_scale")),
    "as assumed, model with normal errors": ({}, {}, hier.without("tails")),
    "as assumed, model without a year shock": ({"tau_u": 0.4}, {}, hier.without("year_level")),
}


def world(name: str, repeats: int, seed: int = config.SEED, companies: int = 60, years: int = 6) -> dict[str, Any]:
    changed, broken, flags = WORLDS[name]
    number = list(WORLDS).index(name)
    held: dict[int, list[float]] = {50: [], 80: [], 90: []}
    found: list[list[float]] = []
    worst, divergences = 0.0, 0.0
    for k in range(repeats):
        rng = np.random.default_rng([seed, 3, number, k])
        t = fill({**CENTRE, **changed}, rng, 8, years, companies)
        data, new = simulate(t, rng, half_from=years - 1, **broken)
        fit = hier.fit(data, 1.0, [seed, 4, number, k], flags, chains=2, warmup=300, draws=300)
        worst, divergences = max(worst, fit.diagnostics["rhat_max"]), divergences + fit.diagnostics["divergences"]
        summary = fit.summary()
        found.append([summary["rho"][0], summary["c"][0], summary["typical_sd"][0]])
        draws = np.random.default_rng([seed, 5, number, k])
        quantiles = np.array([hier.mixture_quantiles(*fit.predictive(data.companies[i], data.sectors[t["sector_of"][i]], years, bool(new["half"][i]),
                                                                     new["before"][i], new["y"][i], draws), LEVELS) for i in range(companies)])
        for level in held:
            lo, hi = RANGES[level / 100]
            held[level].append(float(np.mean((new["w"] >= quantiles[:, lo]) & (new["w"] <= quantiles[:, hi]))))
    mean = np.mean(found, axis=0)
    true = {**CENTRE, **changed}
    return {"repeats": repeats, "put_in": {"rho": true["rho"], "c": true["c0"], "typical_sd": float(np.exp(true["lam"]))},
            "found": dict(zip(("rho", "c", "typical_sd"), map(float, mean))),
            **{f"held{level}": float(np.mean(v)) for level, v in held.items()}, "held80_spread": float(np.std(held[80])),
            "rhat_max": worst, "divergences": divergences}


def table(quick: bool = False, progress: Callable[[str], None] | None = None, kept: Path | None = None) -> dict[str, Any]:
    """Both parts. `kept`: a file finished parts are stored in, so that a run that was stopped goes on where it was."""
    done: dict[str, Any] = json.loads(kept.read_text(encoding="utf-8")) if kept and kept.exists() else {}

    def part(name: str, make: Callable[[], Any]) -> Any:
        if name not in done:
            done[name] = make()
            if kept:
                kept.write_text(json.dumps(done), encoding="utf-8")
            if progress:
                progress(name)
        return done[name]

    names = list(WORLDS) if not quick else list(WORLDS)[:1]
    return {"calibration": part("calibration", lambda: calibration(20 if quick else 300, thin=5 if quick else 10, progress=progress)),
            "worlds": {name: part(name, lambda: world(name, 2 if quick else 16)) for name in names}}


def markdown(found: dict[str, Any]) -> str:
    sbc = found["calibration"]
    lines = ["## Simulation-based calibration", "",
             f"{sbc['repeats']} panels drawn from the priors; {sbc['fits_with_a_divergence']} fits had a divergence ({sbc['divergences']} draws in all). "
             f"Rejected after Holm's correction at 5%: {', '.join(sbc['rejected_after_holm']) or 'none'}.", "",
             "| quantity | ranks of the true value, in ten equal bins | p |", "|---|---|---:|"]
    lines += [f"| {name} | {' '.join(map(str, row['counts']))} | {row['p']:.3f} |" for name, row in sbc["quantities"].items()]
    lines += ["", "## Worlds with a known answer", "",
              "| world | put in: rho, c, sd | found | 50 / 80 / 90% range of the next year held | spread of the 80% figure between panels |",
              "|---|---|---|---:|---:|"]
    triple = lambda row: f"{row['rho']:.2f}, {row['c']:.2f}, {row['typical_sd']:.2f}"                # noqa: E731
    for name, row in found["worlds"].items():
        lines.append(f"| {name} | {triple(row['put_in'])} | {triple(row['found'])} | {100 * row['held50']:.0f} / {100 * row['held80']:.0f} / "
                     f"{100 * row['held90']:.0f}% | {100 * row['held80_spread']:.0f} points |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--quick", action="store_true", help="few repetitions, printed and not written")
    args = parser.parse_args(argv)
    code = hashlib.sha256(b"".join((HERE / name).read_bytes() for name in ("hier.c", "hier.py", "nuts.py", "known.py", "config.py"))).hexdigest()
    found = table(args.quick, lambda line: print(line, file=sys.stderr, flush=True),
                  None if args.quick else native.cache_directory() / f"known-{code[:16]}.json")
    if not args.quick:
        out = HERE / "out" / "known"
        out.mkdir(parents=True, exist_ok=True)
        (out / "known.json").write_text(json.dumps(found, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        (out / "known.md").write_text(markdown(found), encoding="utf-8")
        figures.calibration(found, out / "calibration.png")
    print(markdown(found))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
