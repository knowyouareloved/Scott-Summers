"""The chosen models of the whole market as files, and how a company they never met is asked through them (docs/SCALE.md, Part III).

    python -m guidance.scale.frozen --ready WAREHOUSE --panels DIR --revenue MODEL --profit MODEL      learn from the workshop companies, write guidance/scale/frozen/
    python -m guidance.scale.frozen --check                                                            the files are the ones index.json names

What companies share is learned once and written down. A new company brings its own earlier years, for its own level and spread, and nothing of it moves
anything shared. So each company's forecast depends on the files and on its own reports alone.

`tree`   the draws of the shared numbers, years and industries. Given one draw, a company's level and scale depend on nothing but its own years, and are
         summed on the grid of guidance/newcomer.py.
`boost`  the line, the common miss, what the teachers had reported by each day, and the trees as tables of numbers: a program read from a file could do
         anything, a table cannot.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np
import pandas as pd
from scipy import special

from arena import config, hier
from arena.cases import QCOLS, Case, Finished
from guidance.newcomer import LEVELS as GRID, SCALES
from guidance.next import both as next_both
from lab.study import dump, sha256
from nowcast.panel import Panel, cohort

from . import boost, study, tree

HERE = Path(__file__).resolve().parent / "frozen"
LEVELS = np.array(config.QUANTILES)
KEPT = 400                                      # draws of each fit that are kept, evenly taken
MODELS = {"tree": ("tree",), "boost": ("boost",), "both": ("tree", "boost")}
NODE = ("value", "feature_idx", "num_threshold", "missing_go_to_left", "left", "right", "is_leaf")


# ---------- tree ----------

@dataclass(frozen=True)
class Tree:
    unit: float
    industries: tuple[str, ...]
    years: tuple[int, ...]
    shared: np.ndarray                          # (draws, tree.SHARED)
    u: np.ndarray                               # (draws, years)
    h: np.ndarray                               # (draws, years)
    of_industry: np.ndarray                     # (draws, industries, 2 + years): m, c, v
    rhat: float
    ess: float

    def of(self, name: str) -> np.ndarray:
        return self.shared[:, tree.SHARED.index(name)]


def keep_tree(fit: tree.Fit, use: int = KEPT) -> Tree:
    rows = np.linspace(0, len(fit.shared) - 1, min(use, len(fit.shared))).astype(int)
    small = lambda block: block[rows].astype(np.float32).astype(float)                               # noqa: E731  what the file will hold
    return Tree(fit.unit, fit.data.industries, fit.data.years, small(fit.shared), small(fit.years), small(fit.year_scales), small(fit.industries), fit.rhat, fit.ess)


def _state(y: float) -> float:
    return float(tree.state_of(np.array([y]))[0])


def ask_tree(known: Tree, own: Sequence[Finished], case: Case, rng: np.random.Generator) -> np.ndarray:
    """19 quantiles of w. `own`: the company's finished years as known on the day of the fit."""
    n, unit = len(known.shared), known.unit
    rho, nu = special.expit(known.of("logit_rho")), 2 + np.exp(known.of("log_nu"))
    lam, kappa, d = known.of("lam"), known.of("kappa"), known.of("d")
    spread = {name: np.exp(known.of(f"log_tau_{name}")) for name in ("a", "m", "c", "v", "u", "omega", "h")}
    wide = lambda v: np.asarray(v)[:, None, None]                                                   # noqa: E731
    met = known.industries.index(case.sector) if case.sector in known.industries else None
    m, c = ((known.of_industry[:, met, 0], known.of_industry[:, met, 1]) if met is not None else
            (known.of("m0") + spread["m"] * rng.normal(size=n), known.of("c0") + spread["c"] * rng.normal(size=n)))
    found: dict[int, tuple[np.ndarray, np.ndarray]] = {}

    def of_year(cohort: int) -> tuple[np.ndarray, np.ndarray]:
        """The year's shock in the company's industry, and the year's scale. A year the fit has not met is drawn from its population, once."""
        if cohort not in found:
            k = known.years.index(cohort) if cohort in known.years else None
            u, h = (known.u[:, k], known.h[:, k]) if k is not None else (spread["u"] * rng.normal(size=n), spread["h"] * rng.normal(size=n))
            found[cohort] = (known.of_industry[:, met, 2 + k] if met is not None and k is not None else u + spread["v"] * rng.normal(size=n)), h
        return found[cohort]

    a = wide(m) + wide(spread["a"]) * GRID[None, :, None]
    omega = wide(spread["omega"]) * SCALES[None, None, :]
    log = np.broadcast_to(-0.5 * GRID[None, :, None] ** 2 - 0.5 * SCALES[None, None, :] ** 2, (n, len(GRID), len(SCALES))).copy()
    for row in own:
        if row.y is None:                       # a year known without the year before it: as far from the level as the memory rho lets it be
            mean, log_sd = a, omega + wide(lam - 0.5 * np.log1p(-rho ** 2))
        else:
            v, h = of_year(row.cohort)
            mean = a + wide(rho) * ((row.before or 0.0) / unit - a) - wide(c * row.y / unit - v)
            log_sd = omega + wide(lam + h + kappa * row.half + d * _state(row.y / unit))
        e = (row.w / unit - mean) * np.exp(-log_sd)
        log -= log_sd + 0.5 * (wide(nu) + 1) * np.log1p(e * e / wide(nu))
    mass = log.reshape(n, -1)
    mass = np.cumsum(np.exp(mass - np.max(mass, axis=1, keepdims=True)), axis=1)
    i, j = np.unravel_index(np.sum(mass < (rng.random(n) * mass[:, -1])[:, None], axis=1), (len(GRID), len(SCALES)))
    level = m + spread["a"] * (GRID[i] + (GRID[1] - GRID[0]) * (rng.random(n) - 0.5))
    scale = lam + spread["omega"] * (SCALES[j] + (SCALES[1] - SCALES[0]) * (rng.random(n) - 0.5))
    v, h = of_year(case.cohort)
    centre = level + rho * (case.before / unit - level) - c * case.y / unit + v
    return hier.mixture_quantiles(centre * unit, np.exp(scale + h + kappa * case.half + d * _state(case.y / unit)) * unit, nu, LEVELS)


# ---------- boost ----------

@dataclass
class Line:
    """The line of one figure, with the past years of the companies asked hung on it. The same arithmetic as guidance/next/forest.Line."""
    carry: Mapping[str, float]                  # "" is the one for an industry without teachers
    common: float
    past: dict[str, list[tuple[dt.date, float]]] = field(default_factory=dict)
    shape: dict[str, list[tuple[dt.date, float]]] = field(default_factory=dict)

    def centre(self, sector: str, before: float, y: float) -> float:
        return before - (1 - self.carry.get(sector, self.carry[""])) * y

    def usual(self, code: str, year_end: dt.date) -> float:
        from guidance.next import config as next_config
        past = np.clip([miss for end, miss in self.past.get(code, []) if end < year_end], -5 * self.common, 5 * self.common)
        return float(np.sqrt((np.sum(past ** 2) + next_config.SPREAD_YEARS * self.common ** 2) / (len(past) + next_config.SPREAD_YEARS)))

    def features(self, code: str, year_end: dt.date, before: float, y: float) -> tuple[list[float], int]:
        past = [w for end, w in self.shape.get(code, []) if end < year_end]
        return [y, (float(np.mean(past)) if past else before) - before, before, self.usual(code, year_end)], len(past)


@dataclass(frozen=True)
class Boost:
    target: str
    carry: Mapping[str, Mapping[str, float]]    # figure -> industry -> carry
    common: Mapping[str, float]
    news: Mapping[tuple[str, int, str | None], tuple[np.ndarray, np.ndarray]]      # as boost.News.reported
    start: np.ndarray                           # (19,)
    nodes: np.ndarray                           # (nodes, NODE)
    roots: np.ndarray                           # (19, rounds): where each tree begins


def keep_boost(learner: boost.Boost, target: str) -> Boost:
    sectors = sorted({row.sector for line in learner.lines.values() for row in line.known.linked()})
    carry = {t: {**{s: float(line.carry.carry_of(s)) for s in sectors}, "": float(line.carry.carry_of("no such industry"))} for t, line in learner.lines.items()}
    blocks, roots, at = [], [], 0
    for model in learner.models[target]:
        mine = []
        for (one,) in model._predictors:
            mine.append(at)
            block = np.column_stack([one.nodes[name].astype(float) for name in NODE])
            if one.nodes["is_categorical"].any():
                raise ValueError("no column is a category here")
            blocks.append(block)
            at += len(block)
        roots.append(mine)
    return Boost(target, carry, {t: float(line.common) for t, line in learner.lines.items()}, learner.news.reported,
                 np.array([float(np.ravel(m._baseline_prediction)[0]) for m in learner.models[target]]), np.concatenate(blocks), np.array(roots))


def grow(known: Boost, x: np.ndarray) -> np.ndarray:
    """(rows, features) -> (rows, 19): every tree walked from its root, as the library does it."""
    value, feature, threshold, missing_left, left, right, leaf = known.nodes.T
    x = np.asarray(x, dtype=np.float32).astype(float)
    out = np.repeat(known.start[None, :], len(x), axis=0)
    rows = np.arange(len(x))
    for q, roots in enumerate(known.roots):
        for root in roots:
            at = np.full(len(x), root)
            while not (done := leaf[at] > 0).all():
                seen = x[rows, feature[at].astype(int)]
                go = np.where(np.isnan(seen), missing_left[at] > 0, seen <= threshold[at])
                at = np.where(done, at, root + np.where(go, left[at], right[at]).astype(int))
            out[:, q] += value[at]
    return out


def ask_boost(known: Boost, own: Mapping[str, Sequence[Finished]], case: Case, partner: Mapping[str, Case | None]) -> np.ndarray:
    """19 quantiles of w. `own`: figure -> the company's finished years. `partner`: figure -> the open year."""
    lines = {}
    for t in config.TARGETS:
        line = lines[t] = Line(known.carry[t], known.common[t])
        for row in own.get(t, ()):
            line.shape.setdefault(row.code, []).append((row.fy_end, row.w))
            if row.y is not None and row.before is not None:
                line.past.setdefault(row.code, []).append((row.fy_end, row.w - line.centre(row.sector, row.before, row.y)))
    news = boost.News([], set())
    news.reported = dict(known.news)
    asker = boost.Boost(lines, news, {})                                                            # type: ignore[arg-type]
    profit = partner["O"]
    margin, last = (np.nan, np.nan) if profit is None else (profit.first_margin, profit.before + profit.first_margin - profit.y)
    x = asker.features(case.code, case.sector, case.fy_end, case.cohort, case.half, case.day, {t: None if c is None else (c.before, c.y) for t, c in partner.items()}, margin, last, case.scale)
    line = lines[case.target]
    return line.centre(case.sector, case.before, case.y) + line.usual(case.code, case.fy_end) * np.sort(grow(known, np.array([x]))[0])


# ---------- a year, both models, on file ----------

@dataclass(frozen=True)
class Learned:
    model: str                                  # tree, boost or both
    target: str
    day: dt.date                                # nothing filed after this day is in what companies share; the news goes on by the day of each report
    tree: Tree | None
    boost: Boost | None

    def ask(self, own: Mapping[str, Sequence[Finished]], case: Case, partner: Mapping[str, Case | None]) -> np.ndarray:
        """19 quantiles of the year's figure, as study.forecasts gives them."""
        made = []
        if self.tree is not None:
            made.append(ask_tree(self.tree, own.get(self.target, ()), case, np.random.default_rng(study.seed_of("frozen", self.target, case.code, case.fy_end))))
        if self.boost is not None:
            made.append(ask_boost(self.boost, own, case, partner))
        return np.asarray(sum(study.floored(case, case.year(q)) for q in made) / len(made), dtype=float)


def learn(source: study.Source, target: str, year: int, model: str, plan: study.Plan = study.MARKET, without: set[str] = frozenset()) -> Learned:      # type: ignore[assignment]
    """One fit on all companies of the source but `without`, from what was on file on 20 October."""
    day = dt.date(year, *study.FIT_DAY)
    both = source.known(day)
    # as in run B: also the companies without a finished year, whose half-year reports are news all the same
    teachers = ({row.code for row in (both.sales if target == "R" else both.profit).rows} | {c.code for c in study._open(source, target, year, day)}) - without
    parts = MODELS[model]
    fitted = keep_tree(study.ask_tree(both, target, teachers, [], plan, study.seed_of("frozen", target, year))) if "tree" in parts else None
    seen = [c for c in source.cases if c.cohort <= year]
    learner = keep_boost(boost.fit(both, seen, teachers, (target,)), target) if "boost" in parts else None
    return Learned(model, target, day, fitted, learner)


def write(path: Path, known: Learned) -> None:
    blocks: dict[str, Any] = {"model": np.array(known.model), "target": np.array(known.target), "day": np.array(known.day.isoformat())}
    if (t := known.tree) is not None:
        blocks |= {"tree/unit": np.array(t.unit), "tree/industries": np.array(t.industries), "tree/years": np.array(t.years, dtype=np.int32), "tree/mixed": np.array([t.rhat, t.ess]),
                   **{f"tree/{name}": getattr(t, name).astype(np.float32) for name in ("shared", "u", "h", "of_industry")}}
    if (b := known.boost) is not None:
        names = sorted(b.carry["R"])
        keys = sorted(b.news, key=lambda k: (k[0], k[1], k[2] or ""))
        blocks |= {"boost/industries": np.array(names), "boost/carry": np.array([[b.carry[f][s] for s in names] for f in config.TARGETS]), "boost/common": np.array([b.common[f] for f in config.TARGETS]),
                   "boost/start": b.start, "boost/nodes": b.nodes, "boost/roots": b.roots.astype(np.int32),
                   "news/keys": np.array([f"{f}|{c}|{s or ''}|{int(s is None)}" for f, c, s in keys]), "news/count": np.array([len(b.news[k][0]) for k in keys], dtype=np.int32),
                   "news/day": np.concatenate([b.news[k][0] for k in keys]).astype("datetime64[D]").astype(np.int32), "news/y": np.concatenate([b.news[k][1] for k in keys])}
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, **blocks)


def read(path: Path) -> Learned:
    with np.load(path, allow_pickle=False) as f:
        known_tree = known_boost = None
        if "tree/unit" in f:
            known_tree = Tree(float(f["tree/unit"]), tuple(map(str, f["tree/industries"])), tuple(map(int, f["tree/years"])), *(f[f"tree/{name}"].astype(float) for name in ("shared", "u", "h", "of_industry")),
                              *map(float, f["tree/mixed"]))
        if "boost/start" in f:
            names, ends = list(map(str, f["boost/industries"])), np.cumsum(f["news/count"])
            news: dict[tuple[str, int, str | None], tuple[np.ndarray, np.ndarray]] = {}
            days, y = f["news/day"].astype("datetime64[D]"), f["news/y"]
            for key, end, count in zip(map(str, f["news/keys"]), ends, f["news/count"]):
                figure, cohort, sector, everybody = key.split("|")
                news[(figure, int(cohort), None if everybody == "1" else sector)] = (days[end - count: end], y[end - count: end])
            known_boost = Boost(str(f["target"]), {t: dict(zip(names, map(float, f["boost/carry"][k]))) for k, t in enumerate(config.TARGETS)},
                                {t: float(f["boost/common"][k]) for k, t in enumerate(config.TARGETS)}, news, f["boost/start"], f["boost/nodes"], f["boost/roots"])
        return Learned(str(f["model"]), str(f["target"]), dt.date.fromisoformat(str(f["day"])), known_tree, known_boost)


# ---------- all years of the named models, and the companies nobody had looked at ----------

Held = Mapping[str, Mapping[int, Learned]]      # figure -> fiscal year -> what was learned by 20 October of it


def load(folder: Path = HERE) -> Held:
    """{} where no model was named. A file that is not the one index.json names is refused."""
    if not (folder / "index.json").is_file():
        return {}
    out: dict[str, dict[int, Learned]] = {}
    for target, said in json.loads((folder / "index.json").read_text(encoding="utf-8"))["figures"].items():
        for year, file in said["files"].items():
            if sha256(folder / file["file"]) != file["sha256"]:
                raise ValueError(f"{file['file']} is not the file index.json names")
            known = read(folder / file["file"])
            if (known.target, known.day.year, known.model) != (target, int(year), said["model"]):
                raise ValueError(f"{file['file']} holds something else than its name says")
            out.setdefault(target, {})[int(year)] = known
    return out


def strangers(panel: Panel, industry: Mapping[str, str], beside: pd.DataFrame, held: Held, entrant: str = "new") -> tuple[pd.DataFrame, dict[str, int]]:
    """-> (rows like those of guidance/strangers.py, why some are missing). `beside`: the forecasts of the old model; the new one is asked about the same company-years.
    Nothing here may stop the one opening: a company-year that cannot be forecast is left out and counted."""
    from .ready import opened
    panel.sector = {code: industry.get(code) or "not known" for code in panel.codes}
    why: Counter[str] = Counter()
    rows: list[dict[str, Any]] = []
    for target, by_year in held.items():
        wanted = {(r["year"], r["code"], r["fy_end"]): r for r in beside[(beside.target == target) & (beside.entrant == "hier")].to_dict("records")}
        for year, known in by_year.items():
            both = next_both.known(panel.as_of(known.day), known.day)
            of = {"R": both.sales.by_code(), "O": both.profit.by_code()}
            for document in panel.reports(config.POINT):
                key = (year, document.code, document.fiscal_year_end.isoformat())
                if cohort(document.fiscal_year_end) != year or key not in wanted:
                    continue
                if document.filed_on <= known.day:
                    why[f"{target}: reported by 20 October"] += 1
                    continue
                try:
                    cases = opened(panel, document.filed_on, document.code, document.fiscal_year_end)
                    q = known.ask({t: found.get(document.code, []) for t, found in of.items()}, cases[target], {t: cases.get(t) for t in config.TARGETS})
                    if not np.isfinite(q).all() or (np.diff(q) < 0).any():
                        raise ValueError("no forecast")
                except (ValueError, KeyError, ArithmeticError, IndexError):
                    why[f"{target}: no forecast could be made"] += 1
                    continue
                rows.append({**wanted[key], "entrant": entrant, **dict(zip(QCOLS, map(float, q)))})
    return pd.DataFrame(rows, columns=list(beside.columns)), dict(sorted(why.items()))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ready", type=Path, metavar="WAREHOUSE")
    ap.add_argument("--panels", type=Path)
    ap.add_argument("--revenue", choices=MODELS)
    ap.add_argument("--profit", choices=MODELS)
    ap.add_argument("--out", type=Path, default=HERE)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.check:
        print("; ".join(f"{t}: {next(iter(years.values())).model}, {len(years)} years" for t, years in load(args.out).items()) or "no model is frozen")
        return 0
    chosen = {t: m for t, m in (("R", args.revenue), ("O", args.profit)) if m}
    if not (args.ready and args.panels and chosen):
        ap.error("--ready, --panels and at least one of --revenue and --profit are needed")
    from . import ready
    source, _, counts = ready.source(args.ready, "workshop", args.panels)
    figures: dict[str, Any] = {}
    for target, model in chosen.items():
        files = {}
        for year in config.WORKSHOP:
            known = learn(source, target, year, model)
            path = args.out / f"{target}-{year}.npz"
            write(path, known)
            files[str(year)] = {"file": path.name, "sha256": sha256(path), **({} if known.tree is None else {"rhat": round(known.tree.rhat, 4), "ess": round(known.tree.ess)})}
            study.say(f"frozen: {target} {year}")
        figures[target] = {"model": model, "files": files}
    code = [*study.CODE, "frozen.py", "ready.py"]
    dump(args.out / "index.json", {"schema": "tokyo-comps/scale-frozen@1", "learned_from": "the workshop companies, without banks, insurers and brokers", "source_sha256": hashlib.sha256(source.name.encode()).hexdigest(),
                                   "counts": counts, "plan": repr(study.MARKET), "draws_kept": KEPT, "code_sha256": {name: sha256(Path(__file__).with_name(name)) for name in code}, "figures": figures})
    return 0


if __name__ == "__main__":
    sys.exit(main())
