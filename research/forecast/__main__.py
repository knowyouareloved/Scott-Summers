"""One command from committed history to forecasts:

    python -m research.forecast            # writes data/forecast.json, or says why it can't yet
    python -m research.forecast --force    # recompute even if nothing changed

Reads data/history.json (pipeline/history.py) and the sectors in
data/universe.json. No network, no key, numpy only, two to three minutes. Same
input and same numpy, same bytes. When neither the history nor the method
changed the old file is left alone, so a monthly run without new annual reports
doesn't touch it.

Forecasts are for fundamentals, one to three years ahead, as ranges. There is
no share price in here, on purpose.
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

from . import backtest as bt
from . import score
from .model import fit, paths, rhat
from .panel import GROWTH, PRIORS, VARIABLES, Panel, make_panel

ROOT = Path(__file__).resolve().parents[2]
HISTORY, UNIVERSE, OUT = (ROOT / "data" / f for f in ("history.json", "universe.json", "forecast.json"))
METHOD = 1             # raise when a change here should replace old results
SEED = 20261223
CHAINS = 4
HORIZON = 3
MIN_COMPANIES = 20     # with fewer there is no panel to pool, and
MIN_YEARS = 4          # with fewer nothing can be backtested
MAX_RHAT = 1.1         # above this the chains disagree and the variable is left out


def sectors_of(universe: dict[str, Any]) -> dict[str, str]:
    return {code: sector for sector, s in universe["sectors"].items() for code in s["companies"]}


def enough(history: dict[str, Any], sector_of: dict[str, str]) -> tuple[bool, str]:
    years = [len(c["series"]["year_ends"]) for code, c in history.get("companies", {}).items() if code in sector_of]
    n = sum(y >= MIN_YEARS for y in years)
    message = f"{n} companies have {MIN_YEARS} or more years of history (needed: {MIN_COMPANIES})"
    return n >= MIN_COMPANIES, message


def fingerprint(history: dict[str, Any], sector_of: dict[str, str]) -> str:
    series = {code: c["series"] for code, c in history["companies"].items()}
    text = json.dumps([METHOD, SEED, series, sector_of], sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()


def to_percent_change(variable: str, v: np.ndarray) -> np.ndarray:
    """Growth is modelled as a log difference and shown as an ordinary rate."""
    return np.expm1(v) if variable in GROWTH else v


def quantiles(v: np.ndarray, qs: tuple[float, ...] = score.QUANTILES) -> dict[str, float]:
    return {f"p{round(100 * q)}": float(x) for q, x in zip(qs, np.quantile(v, qs))}


def later(iso: str, years: int) -> str:
    y, m, d = iso.split("-")
    return f"{int(y) + years}-{m}-{'28' if (m, d) == ('02', '29') else d}"


def estimate(panel: Panel, seed: int, **kw: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    """Fit on everything there is: parameters, and one fan per company."""
    prior = PRIORS[panel.variable]
    x = np.repeat(panel.x[None], CHAINS, 0)
    rng = np.random.default_rng([seed, 1, VARIABLES.index(panel.variable)])
    f = fit(x, panel.sector, [prior] * CHAINS, rng, **kw)
    future = paths(f, HORIZON, rng)
    names = ("phi", "tau", "omega", "kappa", "scale", "psi")
    parameters: dict[str, Any] = {n: quantiles(getattr(f, n)) for n in names}
    phi = parameters["phi"]["p50"]
    parameters["half_life_years"] = math.log(0.5) / math.log(phi) if phi > 0 else 0.0
    parameters["worst_rhat"] = max(rhat(getattr(f, n)) for n in names)

    # do the answers hang on the priors?
    middle = np.median(future[..., 0], axis=(0, 1))
    width = np.subtract(*np.quantile(future[..., 0], [0.9, 0.1], axis=(0, 1)))
    sensitivity = {}
    for label, factor in (("priors_halved", 0.5), ("priors_doubled", 2.0)):
        wide = prior.scaled(tau=factor, omega=factor, kappa=factor, sigma=factor)
        g = fit(x, panel.sector, [wide] * CHAINS, rng, **kw)
        shift = np.abs(np.median(paths(g, 1, rng)[..., 0], axis=(0, 1)) - middle) / width
        sensitivity[label] = {"phi": quantiles(g.phi), "largest_shift_of_a_median_in_80_range_widths": float(shift.max())}
    parameters["sensitivity"] = sensitivity

    companies: dict[str, Any] = {}
    past = to_percent_change(panel.variable, panel.x)
    for i, code in enumerate(panel.codes):
        end, T = panel.year_ends[i], panel.x.shape[1]
        companies[code] = {
            "history": [{"year": later(end, t - T + 1), "value": float(past[i, t])}
                        for t in range(T) if not np.isnan(past[i, t])],
            "fan": [{"year": later(end, h + 1),
                     **quantiles(to_percent_change(panel.variable, future[:, :, i, h]))} for h in range(HORIZON)],
            "long_run": quantiles(to_percent_change(panel.variable, f.level[:, :, i]), (0.1, 0.5, 0.9)),
        }
    return parameters, companies


def evaluate(panel: Panel, seed: int, horizon: int = 1, **kw: Any) -> dict[str, Any] | None:
    growth = panel.variable in GROWTH
    if not bt.origins(panel.x.shape[1], growth, horizon):
        return None
    res = bt.run(panel.x[None], panel.sector, [PRIORS[panel.variable]], growth, seed, horizon=horizon,
                 chains=CHAINS, **kw)
    out = bt.summarise(res, seed)
    out["horizon"] = horizon
    out["unit"] = "log points" if growth else "fractions"
    return out


def build(history: dict[str, Any], sector_of: dict[str, str], *, seed: int = SEED,
          fit_kw: dict[str, int] | None = None, test_kw: dict[str, int] | None = None,
          max_rhat: float = MAX_RHAT) -> dict[str, Any]:
    fit_kw = fit_kw or dict(draws=2000, burn=500)
    test_kw = test_kw or dict(draws=1500, burn=500)
    out: dict[str, Any] = {
        "schema": 1, "method": METHOD, "input_sha256": fingerprint(history, sector_of),
        "about": "Ranges for fundamentals, not prices. Method, tests and limits: docs/FORECASTS.md.",
        "variables": {}, "companies": {}}
    for variable in VARIABLES:
        panel = make_panel(history, sector_of, variable)
        # the history can be long enough overall and still lack one measure
        usable = int(((~np.isnan(panel.x)).sum(axis=1) >= MIN_YEARS - (variable in GROWTH)).sum())
        if usable < MIN_COMPANIES:
            out["variables"][variable] = {"left_out": f"{usable} companies have enough years (needed: {MIN_COMPANIES})"}
            print(f"{variable:14s} left out: {out['variables'][variable]['left_out']}", flush=True)
            continue
        parameters, companies = estimate(panel, seed, **fit_kw)
        if parameters["worst_rhat"] > max_rhat:
            out["variables"][variable] = {"left_out": "the sampler did not settle", "worst_rhat": parameters["worst_rhat"]}
            print(f"{variable:14s} left out: chains disagree, rhat {parameters['worst_rhat']:.2f}", flush=True)
            continue
        out["variables"][variable] = {
            "companies": len(panel.codes), "columns": panel.x.shape[1],
            "latest_year_ends": [min(panel.year_ends), max(panel.year_ends)],
            "parameters": parameters,
            "evaluation": evaluate(panel, seed, 1, **test_kw),
            "evaluation_two_years_ahead": evaluate(panel, seed, 2, **test_kw)}
        for code, record in companies.items():
            out["companies"].setdefault(code, {})[variable] = record
        print(headline(variable, out["variables"][variable]), flush=True)
    out["companies"] = dict(sorted(out["companies"].items()))
    return out


def headline(variable: str, v: dict[str, Any]) -> str:
    p, e = v["parameters"], v["evaluation"]
    text = (f"{variable:14s} {v['companies']} companies  phi {p['phi']['p50']:.2f} "
            f"[{p['phi']['p5']:.2f}, {p['phi']['p95']:.2f}]  rhat {p['worst_rhat']:.3f}")
    if e:
        f = e["methods"]["fade"]
        text += (f"  skill vs no change {f['skill']:+.1%} [{f['skill_range'][0]:+.1%}, {f['skill_range'][1]:+.1%}]"
                 f" by year {', '.join(f'{s:+.1%}' for s in f['skill_by_year'])}"
                 f"  80% range held {f['coverage']['80']:.0%}  -> {f['verdict']}")
    return text


def rounded(obj: Any, digits: int = 5) -> Any:
    if isinstance(obj, dict):
        return {k: rounded(v, digits) for k, v in obj.items()}
    if isinstance(obj, list):
        return [rounded(v, digits) for v in obj]
    return round(obj, digits) if isinstance(obj, float) else obj


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if not HISTORY.exists():
        print("forecast: no data/history.json; run python -m pipeline.history first")
        return 0
    history = json.loads(HISTORY.read_text(encoding="utf-8"))
    sector_of = sectors_of(json.loads(UNIVERSE.read_text(encoding="utf-8")))
    ok, why = enough(history, sector_of)
    if not ok:
        print(f"forecast: not enough history yet, so data/forecast.json is not written: {why}")
        return 0
    if OUT.exists() and "--force" not in argv \
            and json.loads(OUT.read_text(encoding="utf-8")).get("input_sha256") == fingerprint(history, sector_of):
        print("forecast: history and method unchanged, data/forecast.json is up to date")
        return 0
    result = build(history, sector_of)
    OUT.write_text(json.dumps(rounded(result), indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(result['companies'])} companies")
    return 0


if __name__ == "__main__":
    sys.exit(main())
