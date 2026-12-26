"""Write the numbers behind "Inside the forecaster" (home/machine/): what the locked model knew when it made its forecasts.

    python3 home/tools/machine.py            write the files (needs tokyo-comps/arena/requirements.txt and gcc; a quarter of an hour of computing, six
                                             fits, or half a minute once they are kept: ARENA_CACHE=/a/folder/of/yours)
    python3 home/tools/machine.py --check    fail if a committed file is not what this script writes

It only reads the arena package (tokyo-comps/arena), whose files are sealed by the lock, and samples again, with the same seeds,
the posterior that the locked sales forecasts were made from: the fit of 27 July 2026. Before it writes anything it makes the
forecast of every locked company-year again and compares the 19 quantiles with arena/record/2026/forecasts.csv.

    draws.json          400 draws of the numbers all companies share (the same 400 a locked forecast is mixed from)
    sectors.json        the same draws for the 17 sectors, for a company the model has not met
    company/<code>.json one company's own numbers in the same draws, and the three figures its forecast starts from
    slice.json          every finished company-year, reduced to what two numbers of the model, rho and c, leave open
    borrow.json         a fit made without one company (Fuji Electric), and that company's years
    ../tests/machine/*.json   answers of the Python code for the tests of the page's arithmetic

Numbers are stored as whole steps between a column's lowest and highest value: [low, step, [k, k, ...]] is low + step k.
"""
from __future__ import annotations

import csv
import dataclasses
import json
import math
import os
import sys
from pathlib import Path
from typing import Any

HOME = Path(__file__).resolve().parents[1]
TOKYO = HOME.parent / "tokyo-comps"
sys.path.insert(0, str(TOKYO))
os.chdir(TOKYO)

import numpy as np                                                          # noqa: E402
from scipy import special                                                   # noqa: E402

from arena import cases, config, entrants, hier, nuts                       # noqa: E402
from nowcast import panel as inyear                                         # noqa: E402
from nowcast.study import read_folds                                        # noqa: E402

OUT, TESTS = HOME / "machine", HOME / "tests" / "machine"
UNIT = config.UNIT["R"]
USE = 400                                                                   # entrants.Settings.use: draws a forecast is mixed from
STEPS = 9999
EXAMPLE = "6504"                                                            # Fuji Electric: a shape of its own, and one odd year
READ = (40, 200)                                                            # company-years the map of rules can be drawn from, besides all
SEED = 20261226


def pack(values: np.ndarray, steps: int = STEPS) -> list[Any]:
    low, high = float(f"{np.min(values):.7g}"), float(np.max(values))
    step = float(f"{max(high - low, 1e-9) / steps:.7g}")
    return [low, step, [int(k) for k in np.rint((np.asarray(values) - low) / step)]]


def unpack(column: list[Any]) -> np.ndarray:
    return column[0] + column[1] * np.array(column[2])


def rounded(values: Any, digits: int = 10) -> Any:
    return [float(f"{v:.{digits}g}") for v in np.ravel(values)]


class Shared:
    """A fit's draws in the model's own words (arena/README.md, section 2), one row per draw that is used."""

    def __init__(self, fit: hier.Fit, use: int = USE) -> None:
        self.fit = fit
        self.rows = np.linspace(0, len(fit.draws) - 1, use).astype(int)     # the rows Fit.predictive takes
        self.get = lambda name: fit.of(name)[self.rows]
        g = self.get
        self.rho, self.lam, self.kappa, self.nu = special.expit(g("logit_rho")), g("lam"), g("kappa"), 2 + np.exp(g("log_nu"))
        self.tau_a, self.tau_omega = np.exp(g("log_tau_a")), np.exp(g("log_tau_omega"))
        self.tau_u, self.tau_h = np.exp(g("log_tau_u")), np.exp(g("log_tau_h"))

    def sector(self, name: str) -> tuple[np.ndarray, np.ndarray]:
        """(c, usual level) of a sector."""
        s = self.fit.data.sectors.index(name)
        return (self.get("c0") + np.exp(self.get("log_tau_c")) * self.get("z_c")[:, s], self.get("m0") + np.exp(self.get("log_tau_m")) * self.get("z_m")[:, s])

    def year(self, year: int) -> tuple[np.ndarray, np.ndarray]:
        t = self.fit.data.years.index(year)
        return self.tau_u * self.get("z_u")[:, t], self.tau_h * self.get("z_h")[:, t]

    def company(self, code: str, sector: str) -> tuple[np.ndarray, np.ndarray]:
        """(level, log of the company's own scale)."""
        i = self.fit.data.companies.index(code)
        return self.sector(sector)[1] + self.tau_a * self.get("z_a")[:, i], self.tau_omega * self.get("z_omega")[:, i]


# ---------- the forecasts ----------

def posteriors(open_cases: list[cases.Case], fits: list[cases.Known], use: dict[Any, int], settings: entrants.Settings) -> dict[int, hier.Fit]:
    """Every posterior the open years stand on, the newest among them, each sampled once: two companies of one day share it."""
    return {k: entrants.believed(fits[k], "R", hier.FULL, settings) for k in sorted({len(fits) - 1, *(use[(c.code, c.fy_end)] for c in open_cases)})}


def forecasts(open_cases: list[cases.Case], fits: list[cases.Known], use: dict[Any, int], sampled: dict[int, hier.Fit]) -> dict[str, str]:
    with open(TOKYO / "arena" / "record" / "2026" / "forecasts.csv", encoding="utf-8") as f:
        locked = {(r["entrant"], r["code"], r["fy_end"]): r for r in csv.DictReader(f) if r["target"] == "R"}
    lock = json.loads((TOKYO / "arena" / "record" / "2026" / "lock.json").read_text(encoding="utf-8"))
    names = {r["code"]: r for r in csv.DictReader(open(TOKYO / "data" / "inyear" / "companies.csv", encoding="utf-8"))}
    entry = {(c["code"], c["fy_end"]): c for c in lock["companies"]}
    main = len(fits) - 1
    fit = sampled[main]
    shared = Shared(fit)
    u, h = shared.year(2026)
    stranger = np.random.default_rng(SEED).normal(size=(2, USE))
    made = {"draws.json": dump({
        "schema": "scott-summers/machine-draws@1", "fit": fits[main].day.isoformat(), "locked_on": lock["locked_on"], "unit": UNIT, "draws": len(fit.draws), "years": fit.data.years,
        "company_years": len(fit.data.w) + len(fit.data.loose_w), "companies": len(fit.data.companies), "numbers": fit.data.dimension, "usual_change": rounded(np.expm1(UNIT * np.quantile(fit.data.y, [0.01, 0.99])), 3),
        "usual_shape": rounded(1 / (1 + np.exp(UNIT * np.quantile(fit.data.before, [0.99, 0.01]))), 3),
        "columns": {"rho": pack(shared.rho), "lam": pack(shared.lam), "kappa": pack(shared.kappa), "nu": pack(shared.nu), "u": pack(u), "h": pack(h),
                    "tau_a": pack(shared.tau_a), "tau_omega": pack(shared.tau_omega), "z_a": pack(stranger[0]), "z_omega": pack(stranger[1])}})}
    english = {r["sector"]: (r["sector_en"], r["sector_ja"]) for r in names.values()}
    made["sectors.json"] = dump({"schema": "scott-summers/machine-sectors@1", "sectors": {
        s: {"en": english[s][0], "ja": english[s][1], "c": pack(shared.sector(s)[0]), "m": pack(shared.sector(s)[1])} for s in fit.data.sectors}})

    listed, answers = [], []
    for case in open_cases:
        key = (case.code, case.fy_end.isoformat())
        if ("hier", *key) not in locked:
            continue
        own_fit = sampled[use[(case.code, case.fy_end)]]
        row = locked[("hier", *key)]
        again = np.maximum(entrants.hier_fine(own_fit, case, USE)[entrants._AT], math.log(case.ytd))
        there = np.array([float(row[f"q{5 * k:02d}"]) for k in range(1, 20)])
        if np.max(np.abs(again - there)) > 6e-7:
            raise SystemExit(f"{key}: the forecast made here is not the locked one ({np.max(np.abs(again - there)):.1e})")
        known = use[(case.code, case.fy_end)] == main and case.cohort in own_fit.data.years
        mine = shared if known else Shared(own_fit)
        level, omega = mine.company(case.code, case.sector)
        columns = {"a": pack(level), "omega": pack(omega), "c": pack(mine.sector(case.sector)[0])}
        if not known:                                                       # another fit, or a year no fit has met: its effects are drawn, as Fit.predictive draws them
            rng = np.random.default_rng(entrants.seed_of(config.SEED, case.target, case.code, case.fy_end))
            fresh = rng.normal(size=(6, USE))
            uu, hh = mine.year(case.cohort) if case.cohort in own_fit.data.years else (mine.tau_u * fresh[4], mine.tau_h * fresh[5])
            columns |= {"rho": pack(mine.rho), "lam": pack(mine.lam), "kappa": pack(mine.kappa), "nu": pack(mine.nu), "u": pack(uu), "h": pack(hh)}
        ytd, last = case.ytd, entry[key]["R"]["last_year"]
        last_half = last - case.rest_prev
        assert abs(math.log(case.rest_prev / last_half) - case.before) < 1e-12 and abs(math.log(ytd / last_half) - case.y) < 1e-12 and case.half
        share = math.exp(math.log(ytd) - case.centres["share"])
        info = {"code": case.code, "en": names[case.code]["name_en"], "ja": names[case.code]["name_ja"], "sector": case.sector, "fy_end": key[1], "made": case.day.isoformat(),
                "last": last, "last_half": last_half, "half": ytd, "usual_share": round(share, 6),
                "locked": [round(math.exp(there[k])) for k in (1, 9, 17)]}                          # the 10%, 50% and 90% lines of the locked file, in yen
        assert abs(case.centres["rest"] - math.log(ytd + case.rest_prev)) < 1e-6                        # the plain sum as the page works it out
        text = dump({"schema": "scott-summers/machine-company@1", **info, "columns": columns})
        if known:
            made[f"company/{case.code}.json"] = text
            listed.append([case.code, info["en"], info["ja"]])
        else:
            made[f"../tests/machine/{case.code}.json"] = text
        answers.append({"code": case.code, "listed": known, "half": case.half, "log_quantiles": rounded(again, 9)})
    # a company the model has not met, by Fit.predictive itself, with the two columns of draws.json as its luck
    code, sector, before, y = "none", "restaurants", math.log(0.52 / 0.48), math.log(1.1)
    class Luck:
        def normal(self, size: Any) -> np.ndarray:
            return np.stack([np.zeros(USE), np.zeros(USE), stranger[0], stranger[1], np.zeros(USE), np.zeros(USE)])
    parts = fit.predictive(code, sector, 2026, True, before, y, Luck(), USE)                          # type: ignore[arg-type]
    w = hier.mixture_quantiles(*parts, entrants.FINE)
    x = np.array([-40.0, -6.0, -1.3, -0.2, 0.0, 0.7, 2.5, 9.0, 200.0])
    made["companies.json"] = dump({"schema": "scott-summers/machine-companies@1", "companies": listed})
    made["../tests/machine/answers.json"] = dump({
        "locked": answers, "levels": list(config.FINE),
        "stranger": {"sector": sector, "last": 100, "last_half": 48, "half": 52.8, "log_quantiles": rounded(math.log(52.8) + np.logaddexp(0, w))},
        "student": [{"nu": nu, "x": list(x), "p": rounded(special.stdtr(nu, x), 15)} for nu in (2.05, 3.3, 5.0, 11.7, 60.0)]})
    return made


# ---------- the map of rules: rho and c free, everything else held ----------

@dataclasses.dataclass(frozen=True)
class Slice:
    """The model's density over (logit rho, c0) with every other number of it held at its posterior mean.

    With the rest held, a linked company-year k says only e = p - rho q + c0 y, already divided by its scale, and a loose one
    e = p sqrt(1 - rho^2)."""
    p: np.ndarray
    q: np.ndarray
    y: np.ndarray
    loose: np.ndarray
    nu: float

    def density(self, at: np.ndarray) -> tuple[float, np.ndarray]:
        prior, nu = config.PRIORS, self.nu
        rho = float(special.expit(at[0]))
        c = float(at[1])
        inner = 1 - rho * rho
        e = self.p - rho * self.q + c * self.y
        f = self.loose * math.sqrt(inner)
        lp = -0.5 * (at[0] / prior["logit_rho_sd"]) ** 2 - 0.5 * ((c - prior["c_mean"]) / prior["c_sd"]) ** 2
        lp += -0.5 * (nu + 1) * float(np.sum(np.log1p(e * e / nu)) + np.sum(np.log1p(f * f / nu))) + 0.5 * len(f) * math.log(inner)
        de, df = -(nu + 1) * e / (nu + e * e), -(nu + 1) * f / (nu + f * f)
        by_rho = float(np.sum(de * -self.q)) + float(np.sum(df * self.loose)) * -rho / math.sqrt(inner) - len(f) * rho / inner
        by_c = float(np.sum(de * self.y))
        return lp, np.array([by_rho * rho * (1 - rho) - at[0] / prior["logit_rho_sd"] ** 2, by_c - (c - prior["c_mean"]) / prior["c_sd"] ** 2])

    def first(self, n: int) -> "Slice":
        """The first n company-years of the shuffled file: linked and loose ones as they come."""
        kinds = self.kinds[:n]                                              # type: ignore[attr-defined]
        return Slice(self.p[: int(kinds.sum())], self.q[: int(kinds.sum())], self.y[: int(kinds.sum())], self.loose[: int((~kinds).sum())], self.nu)


def the_map(fit: hier.Fit) -> dict[str, str]:
    data, at = fit.data, fit.data.slices()
    q = fit.draws.mean(axis=0)
    g = dict(zip(hier.GLOBALS, q))
    level = g["m0"] + math.exp(g["log_tau_m"]) * q[at["z_m"]][data.sector_of] + math.exp(g["log_tau_a"]) * q[at["z_a"]]
    scale = g["lam"] + math.exp(g["log_tau_omega"]) * q[at["z_omega"]]
    i, t = data.company, data.year
    sd = np.exp(scale[i] + math.exp(g["log_tau_h"]) * q[at["z_h"]][t] + g["kappa"] * data.half)
    c_gap = math.exp(g["log_tau_c"]) * q[at["z_c"]][data.sector_of[i]]
    p = (data.w - level[i] + c_gap * data.y - math.exp(g["log_tau_u"]) * q[at["z_u"]][t]) / sd
    whole = Slice(p, (data.before - level[i]) / sd, data.y / sd, (data.loose_w - level[data.loose_company]) / np.exp(scale[data.loose_company]), 2 + math.exp(g["log_nu"]))
    # the same function as the model's own density, up to one constant
    rng = np.random.default_rng(SEED)
    gaps = []
    for _ in range(12):
        two = np.array([rng.normal(0, 2), rng.normal(0.5, 0.7)])
        there = q.copy()
        there[hier._G["logit_rho"]], there[hier._G["c0"]] = two
        (a, da), (b, db) = whole.density(two), hier.log_density(there, data)
        assert np.allclose(da, db[[hier._G["logit_rho"], hier._G["c0"]]], rtol=1e-8, atol=1e-6)
        gaps.append(a - b)
    assert np.ptp(gaps) < 1e-7, np.ptp(gaps)

    kinds = rng.permutation(np.arange(len(p) + len(whole.loose)) < len(p))
    linked, loose = rng.permutation(len(p)), rng.permutation(len(whole.loose))
    columns = {"p": pack(whole.p[linked], 99999), "q": pack(whole.q[linked], 99999), "y": pack(whole.y[linked], 99999), "loose": pack(whole.loose[loose], 99999)}
    stored = Slice(*(unpack(columns[k]) for k in ("p", "q", "y", "loose")), float(f"{whole.nu:.7g}"))
    object.__setattr__(stored, "kinds", kinds)
    settings, moves = [], []
    for n in (*READ, len(kinds)):
        part = stored.first(n) if n < len(kinds) else stored
        chain = nuts.sample(part.density, np.array([0.0, 0.5]), config.WARMUP, 4000, np.random.default_rng([SEED, n]), config.TARGET_ACCEPT, config.MAX_DEPTH)
        settings.append({"n": n, "linked": len(part.p), "step": float(f"{chain.step:.5g}"), "inverse": rounded(chain.mass_inverse, 5)})
        engine = nuts.Nuts(part.density, None, config.MAX_DEPTH)                                    # type: ignore[arg-type]
        engine.step, engine.inverse = settings[-1]["step"], np.array(settings[-1]["inverse"])
        for start in ([4.0, 1.0], [4.0, 0.0], [-4.0, 0.0], [0.1, 0.3], [0.0, 0.22]):
            normals, coins = rng.normal(size=2), rng.random(2 ** config.MAX_DEPTH + 2 * config.MAX_DEPTH)
            engine.rng = type("Given", (), {"normal": lambda _, size: normals, "random": lambda _, size: coins})()     # the move's luck, written down
            lp, grad = part.density(np.array(start))
            state, accept, depth, diverged = engine.move(nuts._State(np.array(start), np.zeros(2), lp, grad))
            moves.append({"n": n, "start": start, "normals": rounded(normals, 17), "coins": rounded(coins[:40], 17), "lp0": lp, "grad0": rounded(grad, 15), "end": rounded(state.q, 15),
                          "lp": state.lp, "accept": accept, "depth": depth, "diverged": bool(diverged)})
        settings[-1]["check"] = {"rho": rounded(np.quantile(special.expit(chain.draws[:, 0]), [0.1, 0.5, 0.9]), 4), "c": rounded(np.quantile(chain.draws[:, 1], [0.1, 0.5, 0.9]), 4)}
    prior = config.PRIORS
    checks = [{"n": s["n"], **s.pop("check")} for s in settings]
    return {"slice.json": dump({"schema": "scott-summers/machine-slice@1", "nu": stored.nu, "prior": [prior["logit_rho_sd"], prior["c_mean"], prior["c_sd"]], "max_depth": config.MAX_DEPTH,
                                "diverged": nuts.DIVERGED, "held": data.dimension - 2, "settings": settings, "columns": columns}),
            "../tests/machine/moves.json": dump({"moves": moves, "python_chain": checks})}


# ---------- borrowing: one company taken out, and put back by hand ----------

def without(known: cases.Known, code: str) -> cases.Known:
    return cases.Known(known.day, tuple(row for row in known.rows if row.code != code))


def borrowing(known: cases.Known, settings: entrants.Settings) -> dict[str, str]:
    rows = sorted((row for row in known.rows if row.code == EXAMPLE), key=lambda r: r.fy_end)
    linked = [row for row in rows if row.y is not None]
    fit = entrants._fitted(without(known, EXAMPLE), "R", hier.FULL, settings)
    shared = Shared(fit, 200)
    c, m = shared.sector(rows[0].sector)
    share = lambda w: 1 / (1 + math.exp(w))                                                          # noqa: E731
    names = {r["code"]: r for r in csv.DictReader(open(TOKYO / "data" / "inyear" / "companies.csv", encoding="utf-8"))}
    before = {row.fy_end.year: row.w for row in rows}
    years = [{"fy_end": row.fy_end.isoformat(), "cohort": row.cohort, "half": row.half, "w": round(row.w, 6), "before": None if row.before is None else round(row.before, 6),
              "y": None if row.y is None else round(row.y, 6)} for row in rows]
    effects = {str(row.cohort): shared.year(row.cohort) for row in linked}
    columns = {"rho": pack(shared.rho), "lam": pack(shared.lam), "kappa": pack(shared.kappa), "nu": pack(shared.nu), "tau_a": pack(shared.tau_a), "tau_omega": pack(shared.tau_omega),
               "c": pack(c), "m": pack(m)}
    # the answer of a whole new fit, with the company put back as it is, or with one year moved: what the page's shortcut is tested against
    def refit(change: dict[int, float], keep: int) -> dict[str, Any]:
        kept, last = [], {}
        for row in rows[-keep:] if keep else []:
            w = change.get(row.fy_end.year, row.w)
            prev = last.get(row.fy_end.year - 1)
            kept.append(dataclasses.replace(row, w=w, before=None if row.before is None else row.before if prev is None or row.fy_end.year - 1 not in change else change[row.fy_end.year - 1]))
            last[row.fy_end.year] = w
        full = entrants._fitted(cases.Known(known.day, tuple(sorted((*without(known, EXAMPLE).rows, *kept), key=lambda r: r.code))), "R", hier.FULL, settings)
        level = full.levels()[:, full.data.companies.index(EXAMPLE)] * UNIT
        return {"change": {str(k): v for k, v in change.items()}, "keep": keep, "share": rounded(1 / (1 + np.exp(np.quantile(level, [0.9, 0.5, 0.1]))), 6)}
    odd = min(linked, key=lambda r: abs(r.cohort - 2023)).fy_end.year
    answers = [refit({}, len(rows)), refit({}, 3), refit({odd: math.log(0.62 / 0.38)}, len(rows)), refit({odd: math.log(0.80 / 0.20)}, len(rows))]
    assert before and share
    return {"borrow.json": dump({"schema": "scott-summers/machine-borrow@1", "code": EXAMPLE, "en": names[EXAMPLE]["name_en"], "ja": names[EXAMPLE]["name_ja"],
                                 "sector": [names[EXAMPLE]["sector_en"], names[EXAMPLE]["sector_ja"]], "peers": sum(1 for s in fit.data.sector_of if fit.data.sectors[s] == rows[0].sector), "unit": UNIT, "years": years,
                                 "columns": columns, "effects": {y: [pack(u), pack(h)] for y, (u, h) in effects.items()}}),
            "../tests/machine/refits.json": dump({"refits": answers})}


def alike(a: Any, b: Any) -> bool:
    """Equal, up to the last digits that differ between processors: numbers to 1 in 10 million, stored steps to one step."""
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(alike(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(alike(x, y) for x, y in zip(a, b))
    if type(a) is int and type(b) is int and 0 <= a <= 99999 and 0 <= b <= 99999:
        return abs(a - b) <= 1
    if type(a) in (int, float) and type(b) in (int, float):
        return abs(a - b) <= 1e-7 * max(abs(a), abs(b)) + 1e-12
    return bool(a == b)


def dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"


def build() -> dict[str, str]:
    settings = entrants.Settings(cache=bool(os.environ.get("ARENA_CACHE")))
    data = inyear.read(TOKYO / "data" / "inyear")
    everything = [c for c in cases.build(data, read_folds(TOKYO / "nowcast" / "out" / "real" / "folds.csv.gz")) if c.target == "R"]
    fits, use = cases.refits(everything, data, "R")
    open_cases = [c for c in everything if c.cohort >= 2026 and c.truth is None]
    sampled = posteriors(open_cases, fits, use, settings)
    return {**forecasts(open_cases, fits, use, sampled), **the_map(sampled[len(fits) - 1]), **borrowing(fits[-1], settings)}


def main(argv: list[str]) -> int:
    made = build()
    if "--check" in argv:
        wrong = [name for name, text in made.items() if not (OUT / name).exists() or not alike(json.loads((OUT / name).read_text(encoding="utf-8")), json.loads(text))]
        wrong += [p.name for p in (OUT / "company").glob("*.json") if f"company/{p.name}" not in made]
        print(f"NOT what the locked model gives: {', '.join(wrong[:8])}" if wrong else f"the {len(made)} files of home/machine are what the locked model gives")
        return 1 if wrong else 0
    for name, text in made.items():
        (OUT / name).parent.mkdir(parents=True, exist_ok=True)
        (OUT / name).write_text(text, encoding="utf-8")
    print(f"{len(made)} files, {sum(len(t) for t in made.values()):,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
