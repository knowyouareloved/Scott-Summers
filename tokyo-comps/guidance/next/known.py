"""`pair` against worlds with a known answer, before it sees a real number.

    python -m guidance.next.known            # writes guidance/next/out/known: known.json, known.md (about an hour on one core; goes on where it was stopped)
    python -m guidance.next.known --quick    # few repetitions, printed

1. Is the sampler right? Simulation-based calibration, as in arena/known.py: parameters from the priors, data from the parameters, a fit, and the rank of the
   true value among the draws. Every rank has to be equally likely.
2. Does the model find what was put in? Do its ranges hold after a first half with a loss, where the old model's do not? What do the new parts cost when they are not there?
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Callable

import numpy as np
from scipy import special, stats

from arena import config as arena_config
from arena.hier import Data
from lab.scores import RANGES, crps, holm
from lab.study import dump

from . import config, pair
from .pair import PROFIT, SALES, Open, Rows

OUT = Path(__file__).resolve().parent / "out" / "known"
LEVELS = np.array(config.QUANTILES)
SPREADS = ("c", "m", "a", "omega", "u", "h", "d", "lambda")


def draw_prior(rng: np.random.Generator) -> dict[str, float]:
    p, own = arena_config.PRIORS, config.PRIORS
    half = lambda scale: float(abs(rng.normal(0, scale)))                                           # noqa: E731
    return {"rho": float(special.expit(rng.normal(0, p["logit_rho_sd"]))), "c0": rng.normal(p["c_mean"], p["c_sd"]), "tau_c": half(p["c_sector"]),
            "m0": rng.normal(0, p["m_sd"]), "tau_m": half(p["m_sector"]), "tau_a": half(p["a_company"]), "lam": rng.normal(p["log_scale_mean"], p["log_scale_sd"]),
            "tau_omega": half(p["log_scale_company"]), "kappa": rng.normal(0, p["regime_sd"]), "tau_u": half(p["year_level"]), "tau_h": half(p["year_scale"]),
            "nu": 2 + float(np.exp(rng.normal(p["log_nu_mean"], p["log_nu_sd"]))), "d0": rng.normal(0, own["state_sd"]), "tau_d": half(own["state_sector"]),
            "delta": rng.normal(0, own["loss_sd"]), "alpha0": rng.normal(0, own["skew_sd"]), "alpha1": rng.normal(0, own["skew_slope_sd"]),
            "lambda0": rng.normal(own["margin_mean"], own["margin_sd"]), "tau_lambda": half(own["margin_sector"])}


def effects(t: dict[str, float], rng: np.random.Generator, sectors: int, years: int, companies: int) -> dict[str, np.ndarray]:
    """The effects the spreads imply, with one year more than is fitted."""
    sizes = dict(zip(SPREADS, (sectors, sectors, companies, companies, years + 1, years + 1, sectors, sectors)))
    made = {name: t[f"tau_{name}"] * rng.normal(size=size) for name, size in sizes.items()}
    sector = np.arange(companies) % sectors
    return {**made, "sector_of": sector, "level": t["m0"] + made["m"][sector] + made["a"]}


def simulate(t: dict[str, float], e: dict[str, np.ndarray], y: np.ndarray, loss: np.ndarray, g1: np.ndarray, g2: np.ndarray, half_from: int,
             rng: np.random.Generator) -> tuple[Rows, np.ndarray]:
    """y, loss, g1, g2: (years + 1, companies). -> (the finished years, w of every year with the one before the first in front).

    What was drawn is kept to twelve decimals: the last digits of numpy's exp and log depend on the processor, and a chain follows every digit it is given."""
    y, g1, g2 = (np.round(values, 12) for values in (y, g1, g2))
    s, companies, years = e["sector_of"], y.shape[1], y.shape[0] - 1
    sd = np.exp(t["lam"] + e["omega"])
    w = [np.round(e["level"] + sd / np.sqrt(1 - t["rho"] ** 2) * rng.standard_t(t["nu"], companies), 12)]
    c, share = t["c0"] + e["c"][s], t["lambda0"] + e["lambda"][s]
    for k in range(years + 1):
        log_sd = np.log(sd) + e["h"][k] + t["kappa"] * (k >= half_from) + (t["d0"] + e["d"][s]) * pair.size_of(y[k]) + t["delta"] * loss[k]
        alpha = t["alpha0"] + t["alpha1"] * pair.lean_of(y[k])
        mean = (e["level"] + t["rho"] * (w[-1] - e["level"]) - c * y[k] + e["u"][k] + share * (g2[k] - (1 - c) * g1[k]))
        w.append(pair.Mixture(mean, np.exp(log_sd), np.full(companies, t["nu"]), alpha).draw(rng).round(12))
    ws, who = np.array(w), np.tile(np.arange(companies), years)
    when = np.repeat(np.arange(years), companies)
    base = Data(tuple(f"c{i:03d}" for i in range(companies)), tuple(f"s{k:02d}" for k in range(len(e["m"]))), tuple(range(years)), s, who, when,
                (when >= half_from).astype(float), ws[1:-1].ravel(), ws[:-2].ravel(), y[:-1].ravel(), np.arange(companies), ws[0])
    return Rows(base, loss[:-1].ravel().astype(float), g1[:-1].ravel(), g2[:-1].ravel()), ws


def truths(t: dict[str, float]) -> dict[str, float]:
    out = {"logit_rho": float(special.logit(t["rho"])), "log_nu": float(np.log(t["nu"] - 2))}
    for name in pair.GLOBALS:
        if name.startswith("log_tau_"):
            out[name] = float(np.log(t[name[4:]]))
        elif name not in out:
            out[name] = t[name]
    return out


def calibration_fit(k: int, thin: int) -> tuple[dict[str, int], int]:
    rng = np.random.default_rng([config.SEED, 1, k])
    t, companies, years = draw_prior(rng), 20, 5
    e = effects(t, rng, 4, years, companies)
    y = rng.standard_t(4, (years + 1, companies))
    rows, _ = simulate(t, e, y, rng.random(y.shape) < 0.3, rng.normal(0, 1, y.shape), rng.normal(0, 1, y.shape), 3, rng)
    fit = pair.fit(rows, 1.0, [config.SEED, 2, k], PROFIT, chains=1, warmup=400, draws=99 * thin)
    at = np.arange(99) * thin + thin - 1
    true = truths(t) | {"a[0]": e["level"][0], "u[4]": e["u"][4], "d[0]": t["d0"] + e["d"][0], "lambda[0]": t["lambda0"] + e["lambda"][0]}
    got = {name: fit.of(name) for name in pair.GLOBALS}
    got["a[0]"] = fit.of("m0") + np.exp(fit.of("log_tau_m")) * fit.of("z_m")[:, 0] + np.exp(fit.of("log_tau_a")) * fit.of("z_a")[:, 0]
    got["u[4]"] = np.exp(fit.of("log_tau_u")) * fit.of("z_u")[:, 4]
    got["d[0]"] = fit.of("d0") + np.exp(fit.of("log_tau_d")) * fit.of("z_d")[:, 0]
    got["lambda[0]"] = fit.of("lambda0") + np.exp(fit.of("log_tau_lambda")) * fit.of("z_lambda")[:, 0]
    return {name: int(np.sum(got[name][at] < value)) for name, value in true.items()}, int(fit.diagnostics["divergences"])


def calibration_table(found: list[tuple[dict[str, int], int]], bins: int = 10) -> dict[str, Any]:
    out: dict[str, Any] = {"repeats": len(found), "fits_with_a_divergence": sum(d > 0 for _, d in found), "divergences": sum(d for _, d in found), "quantities": {}}
    for name in found[0][0]:
        counts = np.bincount(np.array([ranks[name] for ranks, _ in found]) * bins // 100, minlength=bins)
        out["quantities"][name] = {"counts": counts.tolist(), "p": float(stats.chisquare(counts).pvalue)}
    names = list(out["quantities"])
    out["rejected_after_holm"] = [n for n, no in zip(names, holm([out["quantities"][n]["p"] for n in names])) if no]
    return out


# ---------- worlds ----------

CENTRE = {"rho": 0.45, "c0": 0.45, "tau_c": 0.12, "m0": 0.0, "tau_m": 0.3, "tau_a": 0.8, "lam": -0.4, "tau_omega": 0.5, "kappa": -0.1, "tau_u": 0.15,
          "tau_h": 0.2, "nu": 5.0, "d0": 0.0, "tau_d": 0.0, "delta": 0.0, "alpha0": 0.0, "alpha1": 0.0, "lambda0": 0.0, "tau_lambda": 0.0}
NEW = {"d0": 0.5, "tau_d": 0.1, "delta": 0.4, "alpha0": 0.1, "alpha1": -0.3, "lambda0": 0.25, "tau_lambda": 0.1}
WORLDS: dict[str, dict[str, float]] = {
    "all new parts are true": NEW,
    "the old model is true": {},
    "only the state matters": {"d0": 0.5, "tau_d": 0.1, "delta": 0.4},
    "WRONG: no loss was ever seen before the year forecast": NEW,
}


def world(name: str, repeat: int, companies: int = 100, years: int = 6) -> dict[str, Any]:
    """One panel with a slump in one year; the last year is forecast by the old model, by the new one, and by the new one without its joint draw of sales."""
    number = list(WORLDS).index(name)
    rng = np.random.default_rng([config.SEED, 3, number, repeat])
    t = {**CENTRE, **WORLDS[name]}
    e, sales = effects(t, rng, 8, years, companies), {**CENTRE, **{k: v for k, v in t.items() if k in ("d0", "tau_d", "alpha0", "alpha1")}}
    es, unit_r, unit_o = effects(sales, rng, 8, years, companies), config.UNIT["R"], config.UNIT["O"]
    slump = np.zeros((years + 1, 1))
    slump[years] = -1.5                                                         # the year forecast is a slump; so was one finished year, unless the world says no
    if not name.startswith("WRONG"):
        slump[years - 2] = -1.5
    y_r = slump + rng.standard_t(4, (years + 1, companies)) * 0.6
    none = np.zeros_like(y_r)
    rows_r, w_r = simulate(sales, es, y_r, none, none, none, years - 1, rng)
    g1 = np.expm1(unit_r * y_r)
    g2 = np.expm1(unit_r * (w_r[1:] - w_r[:-1] + y_r))
    y_o = 0.25 * g1 / unit_o + rng.standard_t(4, y_r.shape) * 0.7
    margin = rng.gamma(1.5, 2.0, companies)                                     # in units: usual profit of a first half, 6% of sales on average
    loss = margin + y_o < 0
    if name.startswith("WRONG"):
        loss[:years] = False
    rows_o, w_o = simulate(t, e, y_o, loss, g1 / unit_o, g2 / unit_o, years - 1, rng)
    sizes = {"chains": 2, "warmup": 300, "draws": 300}
    seeds = [config.SEED, 4, number, repeat]
    fit_r = pair.fit(rows_r, unit_r, [*seeds, 0], SALES, **sizes)
    old, new = (pair.fit(rows_o, unit_o, [*seeds, flags], flags, **sizes) for flags in (0, PROFIT))
    draws = np.random.default_rng([config.SEED, 5, number, repeat])
    made: dict[str, list[np.ndarray]] = {"old": [], "new": []}
    names, sectors = rows_o.base.companies, rows_o.base.sectors
    for i in range(companies):
        sector = sectors[e["sector_of"][i]]
        sale = pair.predictive(fit_r, Open(names[i], sector, years, True, w_r[years, i] * unit_r, y_r[years, i] * unit_r), draws, 300).draw(draws)
        growth = np.expm1(np.clip(sale - w_r[years, i] * unit_r + y_r[years, i] * unit_r, *config.GROWTH))      # held as in forecast.growth
        case = Open(names[i], sector, years, True, w_o[years, i] * unit_o, y_o[years, i] * unit_o, bool(loss[years, i]), g1[years, i])
        made["old"].append(pair.predictive(old, case, draws, 300).quantiles(LEVELS))
        made["new"].append(pair.predictive(new, case, draws, 300, growth).quantiles(LEVELS))
    truth, lo, hi = w_o[years + 1] * unit_o, *RANGES[0.8]
    out: dict[str, Any] = {"losses": int(loss[years].sum()), "found": {k: v[0] for k, v in new.summary().items()}}
    for way, quantiles in made.items():
        q = np.array(quantiles)
        held, score = (truth >= q[:, lo]) & (truth <= q[:, hi]), crps(q, truth)
        now = loss[years]
        out[way] = {"held80": float(held.mean()), "crps": float(score.mean()), "held80_loss": float(held[now].mean()) if now.any() else None,
                    "crps_loss": float(score[now].mean()) if now.any() else None}
    out["divergences"] = new.diagnostics["divergences"] + fit_r.diagnostics["divergences"]
    out["rhat_max"] = max(new.diagnostics["rhat_max"], fit_r.diagnostics["rhat_max"])
    return out


def world_table(found: list[dict[str, Any]], name: str) -> dict[str, Any]:
    mean = lambda way, key: float(np.mean([f[way][key] for f in found if f[way][key] is not None]))                                # noqa: E731
    return {"repeats": len(found), "losses": float(np.mean([f["losses"] for f in found])),
            "put_in": {k: {**CENTRE, **WORLDS[name]}[v] for k, v in (("d", "d0"), ("delta", "delta"), ("alpha1", "alpha1"), ("lambda", "lambda0"))},
            "found": {k: float(np.mean([f["found"][k] for f in found])) for k in ("d", "delta", "alpha1", "lambda")},
            "old": {k: mean("old", k) for k in ("held80", "held80_loss")}, "new": {k: mean("new", k) for k in ("held80", "held80_loss")},
            "crps_ratio": float(np.mean([f["new"]["crps"] / f["old"]["crps"] for f in found])),
            "crps_ratio_loss": float(np.mean([f["new"]["crps_loss"] / f["old"]["crps_loss"] for f in found if f["losses"]])),
            "divergences": float(sum(f["divergences"] for f in found)), "rhat_max": max(f["rhat_max"] for f in found)}


def markdown(found: dict[str, Any]) -> str:
    sbc = found["calibration"]
    lines = ["# `pair` against known answers", "", "Invented companies only.", "", "## Simulation-based calibration", "",
             f"{sbc['repeats']} panels drawn from the priors; {sbc['fits_with_a_divergence']} fits had a divergence ({sbc['divergences']} draws in all). "
             f"Rejected after Holm's correction at 5%: {', '.join(sbc['rejected_after_holm']) or 'none'}.", "",
             "| quantity | ranks of the true value, in ten equal bins | p |", "|---|---|---:|"]
    lines += [f"| {name} | {' '.join(map(str, row['counts']))} | {row['p']:.3f} |" for name, row in sbc["quantities"].items()]
    lines += ["", "## Worlds", "", "100 companies, six finished years, the seventh forecast; it is a slump. Profit only. *Old* is the same program with the new parts off.", "",
              "| world | losses in the year | put in: d, delta, alpha1, lambda | found | 80% range held, old | new | after a loss, old | new | CRPS new over old | after a loss |",
              "|---|---:|---|---|---:|---:|---:|---:|---:|---:|"]
    four = lambda row: ", ".join(f"{row[k]:.2f}" for k in ("d", "delta", "alpha1", "lambda"))        # noqa: E731
    for name, row in found["worlds"].items():
        pct = [f"{100 * row[way][key]:.0f}%" for key in ("held80", "held80_loss") for way in ("old", "new")]
        lines.append(f"| {name} | {row['losses']:.0f} | {four(row['put_in'])} | {four(row['found'])} | {' | '.join(pct)} | {row['crps_ratio']:.3f} | {row['crps_ratio_loss']:.3f} |")
    return "\n".join(lines) + "\n"


def run(repeats: int, worlds: int, thin: int, store: Path | None, say: Callable[[str], None]) -> dict[str, Any]:
    """`store`: a folder in which every finished repetition is kept, so that a stopped run goes on."""
    def each(label: str, make: Callable[[], Any]) -> Any:
        path = store / f"{label}.json" if store else None
        if path is not None and path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        made = make()
        if path is not None:
            partial = path.with_suffix(f".{os.getpid()}")
            partial.write_text(json.dumps(made), encoding="utf-8")
            partial.replace(path)
        say(label)
        return made

    ranks = [each(f"calibration-{thin}-{k}", lambda: calibration_fit(k, thin)) for k in range(repeats)]
    table = {name: world_table([each(f"world-{number}-{k}", lambda: world(name, k)) for k in range(worlds)], name) for number, name in enumerate(WORLDS)}
    return {"calibration": calibration_table([(r, d) for r, d in ranks]), "worlds": table}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("--quick", action="store_true", help="few repetitions, printed and not written")
    args = parser.parse_args(argv)
    say = lambda line: print(line, file=sys.stderr, flush=True)                                      # noqa: E731
    if args.quick:
        print(markdown(run(10, 1, 5, None, say)))
        return 0
    where = os.environ.get("NEXT_CACHE")
    store = Path(where) / f"known-{code_hash()}" if where else None
    if store:
        store.mkdir(parents=True, exist_ok=True)
    found = run(300, 16, 10, store, say)
    OUT.mkdir(parents=True, exist_ok=True)
    dump(OUT / "known.json", {**found, "code": code_hash()})
    (OUT / "known.md").write_text(markdown(json.loads((OUT / "known.json").read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    return 0


def code_hash() -> str:
    import hashlib
    here = Path(__file__).resolve().parent
    return hashlib.sha256(b"".join((here / name).read_bytes() for name in ("pair.c", "pair.py", "known.py", "config.py"))).hexdigest()[:16]


if __name__ == "__main__":
    raise SystemExit(main())
