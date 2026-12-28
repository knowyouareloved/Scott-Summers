"""The runs of docs/SCALE.md, from a panel to the tables.

    python -m guidance.scale.study --real                       the 136 -> out/real (workshop; an hour or two on two cores, goes on where it was stopped)
    python -m guidance.scale.study --smoke [--check]            made-up companies -> out/smoke (CI)
    python -m guidance.scale.study --ready WAREHOUSE --group workshop --out DIR      new companies, from the ready tables (guidance/scale/ready.py)
    python -m guidance.scale.study --real --check               the tables follow from the committed scores

A piece (one run, one figure, one fiscal year) that is finished is kept in the private cache under the hash of the code and of what it was given.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

import numpy as np
import pandas as pd

from arena import cases as arena_cases, config, native
from arena.cases import QCOLS, Case, Finished
from guidance import leftout, study as old_study, together
from guidance.next import both as next_both
from guidance.next.both import Both
from lab.study import dump, sha256
from nowcast.config import CARRY_MIN_ROWS
from nowcast.panel import Panel, read
from nowcast.study import read_folds

from . import boost, report, tree

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "out"
LEVELS, FINE = np.array(config.QUANTILES), np.array(config.FINE)
FIT_DAY, TOTAL_DAY = (10, 20), (11, 30)
CODE = ("tree.c", "tree.py", "boost.py", "study.py")
say = lambda line: print(line, file=sys.stderr, flush=True)                                          # noqa: E731


@dataclass(frozen=True)
class Plan:
    years: tuple[int, ...]
    sizes: tuple[int, ...]                      # run B, beside all that are not hidden
    choices: int                                # random choices of companies per size
    hidden: int                                 # how many of the five parts are hidden in turn
    walk: bool = True
    least: int = 4                              # companies an industry needs in run C
    chains: int = tree.CHAINS
    warmup: int = tree.WARMUP
    draws: int = tree.DRAWS
    refit_after: int = config.REFIT_AFTER


REAL = Plan(config.WORKSHOP, (14, 27, 55), 5, 5)
MARKET = Plan(config.WORKSHOP, (50, 100, 200, 400, 800), 2, 5, walk=False)
SMOKE = Plan((2023, 2024), (12,), 1, 1, least=7, warmup=60, draws=60, refit_after=100)


@dataclass
class Source:
    """What the runs may see: `at(day)` is the panel as it was on a day; `cases` holds the open years with their outcomes for scoring."""
    at: Callable[[dt.date], Panel]
    cases: list[Case]
    name: str
    _known: dict[dt.date, Both]

    def known(self, day: dt.date) -> Both:
        if day not in self._known:
            self._known.clear()
            self._known[day] = next_both.known(self.at(day), day)
        return self._known[day]


def frozen(directory: Path, study2: Path) -> Source:
    panel = read(directory)
    return Source(panel.as_of, arena_cases.build(panel, read_folds(study2 / "folds.csv.gz")), sha256(directory / "facts.csv") + sha256(study2 / "folds.csv.gz"), {})


# ---------- one training set, all models ----------

def rows_of(both: Both, target: str, codes: set[str]) -> list[Finished]:
    return [row for row in (both.sales if target == "R" else both.profit).rows if row.code in codes]


def floored(case: Case, q: np.ndarray) -> np.ndarray:
    """A year's sales are not below what has been reported."""
    return np.maximum(q, np.log(case.ytd)) if case.target == "R" else q


def ask_tree(both: Both, target: str, teachers: set[str], asked: Sequence[Case], plan: Plan, seed: Sequence[int], parts: tree.Parts = tree.Parts()) -> tree.Fit:
    everybody = teachers | {c.code for c in asked}
    data = tree.panel(rows_of(both, target, everybody), asked, config.UNIT[target], teachers)
    fit = tree.fit(data, config.UNIT[target], seed, parts, plan.chains, plan.warmup, plan.draws)
    if fit.mixed or plan.draws < tree.DRAWS:
        return fit
    return tree.fit(data, config.UNIT[target], [*seed, 1], parts, plan.chains, 2 * plan.warmup, 2 * plan.draws)


def forecasts(both: Both, target: str, teachers: set[str], asked: Sequence[Case], everything: Sequence[Case], plan: Plan, seed: Sequence[int]
              ) -> tuple[dict[str, np.ndarray], tree.Fit]:
    """model -> (asked, 19) quantiles of the year. With too few finished company-years for its line the learner says nothing, and `both` neither."""
    fit = ask_tree(both, target, teachers, asked, plan, seed)
    out = {"tree": np.array([floored(c, c.year(fit.quantiles(k, LEVELS))) for k, c in enumerate(asked)])}
    if _enough(both, teachers):
        learner = boost.fit(both, everything, teachers, (target,))
        partner = {(c.target, c.code, c.fy_end): c for c in everything}
        out["boost"] = np.array([floored(c, c.year(q)) for c, q in zip(asked, learner.quantiles(target, asked, partner))])
        out["both"] = (out["tree"] + out["boost"]) / 2
    return out, fit


def scored(case: Case, q: np.ndarray) -> dict[str, float]:
    assert case.truth is not None
    gap = case.truth - q
    return {"crps": float(2 * np.mean(np.where(gap >= 0, LEVELS * gap, (LEVELS - 1) * gap))), "held50": float(q[4] <= case.truth <= q[14]),
            "held80": float(q[1] <= case.truth <= q[17])}


def seed_of(*parts: object) -> list[int]:
    return [int.from_bytes(hashlib.sha256("|".join(map(str, parts)).encode()).digest()[:8], "big")]


# ---------- the runs ----------

Rows = list[dict[str, Any]]


def lines(run: str, target: str, asked: Sequence[Case], quantiles: dict[str, np.ndarray], fit: tree.Fit, **more: Any) -> Rows:
    return [{"run": run, "target": target, "year": c.cohort, "code": c.code, "sector": c.sector, "fy_end": c.fy_end.isoformat(), "model": name, **more, **scored(c, q[k]),
             "rhat": fit.rhat if name == "tree" else np.nan, "ess": fit.ess if name == "tree" else np.nan} for name, q in quantiles.items() for k, c in enumerate(asked)]


def walk(source: Source, target: str, plan: Plan) -> tuple[Rows, Rows]:
    """Run A: the arena's calendar, everybody teaches. -> (scores, quantiles)"""
    own = [c for c in source.cases if c.target == target]
    fits, use = arena_cases.refits(own, source.at(dt.date.max), target, plan.refit_after)
    rows, made = [], []
    for slot, known in enumerate(fits):
        asked = [c for c in own if use.get((c.code, c.fy_end)) == slot and c.scored]
        if not asked:
            continue
        both = source.known(known.day)
        teachers = {row.code for row in known.rows}
        quantiles, fit = forecasts(both, target, teachers, asked, _reported(source.cases, known.day, asked), plan, seed_of("walk", target, known.day))
        plain = ask_tree(both, target, teachers, asked, plan, seed_of("walk", target, known.day), tree.OLD)
        quantiles["tree-old"] = np.array([floored(c, c.year(plain.quantiles(k, LEVELS))) for k, c in enumerate(asked)])
        rows += lines("walk", target, asked, quantiles, fit, arm="", size=len(teachers), choice=0)
        made += [{"target": target, "year": c.cohort, "code": c.code, "sector": c.sector, "fy_end": c.fy_end.isoformat(), "model": name, "truth": c.truth, **dict(zip(QCOLS, map(float, q[k])))}
                 for name, q in quantiles.items() for k, c in enumerate(asked)]
        say(f"walk {target} {known.day} ({slot + 1}/{len(fits)}): R-hat {fit.rhat:.3f} and {plain.rhat:.3f}")
    return rows, made


def _reported(everything: Sequence[Case], day: dt.date, asked: Sequence[Case]) -> list[Case]:
    """The half-year reports the learner may see: those filed by the day of the fit, and for each open year the reports filed by its own day, which `News` looks after."""
    last = max(c.day for c in asked)
    return [c for c in everything if c.day <= max(day, last)]


def _open(source: Source, target: str, year: int, day: dt.date) -> list[Case]:
    return [c for c in source.cases if c.target == target and c.cohort == year and c.scored and c.day > day]


def sizes(source: Source, target: str, year: int, plan: Plan) -> Rows:
    """Run B, with the lot of guidance/leftout.py."""
    day = dt.date(year, *FIT_DAY)
    both, test = source.known(day), _open(source, target, year, day)
    known = both.sales if target == "R" else both.profit
    if len(known.linked()) < config.MIN_ROWS or not test:
        return []
    codes = sorted({c.code for c in test} | {row.code for row in known.rows})
    part = dict(zip(codes, np.random.default_rng([config.SEED, year]).permutation(len(codes)) % 5))
    seen, rows = _reported(source.cases, day, test), []
    for hidden in range(plan.hidden):
        asked = [c for c in test if part[c.code] == hidden]
        others = [code for code in codes if part[code] != hidden]
        for size, choice in [(None, 0), *((size, k) for size in plan.sizes for k in range(plan.choices) if size < len(others))]:
            order = np.random.default_rng([config.SEED, year, hidden, choice]).permutation(len(others))
            teachers = set(others) if size is None else {others[k] for k in order[:size]}
            if not asked:
                continue
            quantiles, fit = forecasts(both, target, teachers, asked, seen, plan, seed_of("sizes", target, year, hidden, size, choice))
            rows += lines("sizes", target, asked, quantiles, fit, arm="all" if size is None else str(size), size=len(teachers), choice=choice)
    return rows


def _enough(both: Both, teachers: set[str]) -> bool:
    """Both lines need company-years to be drawn through: study 2's least number."""
    return all(sum(row.code in teachers for row in known.linked()) >= CARRY_MIN_ROWS for known in (both.sales, both.profit))


def industries(source: Source, target: str, year: int, plan: Plan) -> Rows:
    """Run C: a company's industry is missing from training, or half of it is there, with as many companies in both."""
    day = dt.date(year, *FIT_DAY)
    both, test = source.known(day), _open(source, target, year, day)
    known = both.sales if target == "R" else both.profit
    if len(known.linked()) < config.MIN_ROWS or not test:
        return []
    sector = {**{row.code: row.sector for row in known.rows}, **{c.code: c.sector for c in test}}
    seen, rows = _reported(source.cases, day, test), []
    for name in sorted({c.sector for c in test}):
        members = sorted(code for code, s in sector.items() if s == name)
        if len(members) < plan.least:
            continue
        rng = np.random.default_rng(seed_of("half", target, year, name))
        half = {code: int(k) % 2 for code, k in zip(members, rng.permutation(len(members)))}
        others = sorted(code for code, s in sector.items() if s != name)
        asked = [c for c in test if c.sector == name]
        quantiles, fit = forecasts(both, target, set(others), asked, seen, plan, seed_of("without", target, year, name))
        rows += lines("industries", target, asked, quantiles, fit, arm="without", size=len(others), choice=0)
        for side in (0, 1):
            asked, inside = [c for c in test if half.get(c.code) == side], {code for code in members if half[code] != side}
            if not asked:
                continue
            out = {others[k] for k in rng.permutation(len(others))[: len(inside)]}
            quantiles, fit = forecasts(both, target, (set(others) - out) | inside, asked, seen, plan, seed_of("with", target, year, name, side))
            rows += lines("industries", target, asked, quantiles, fit, arm="with", size=len(others), choice=0)
    return rows


def totals(source: Source, target: str, year: int, plan: Plan, margins: dict[int, dict[tuple[str, dt.date], np.ndarray]]) -> dict[str, Any] | None:
    """Run D. `margins`: year -> each company's own forecast on the fine levels, of the earlier years; this year's are added."""
    day = dt.date(year, *TOTAL_DAY)
    both = source.known(day)
    asked = [c for c in source.cases if c.target == target and c.cohort == year and c.scored and c.day <= day and c.truth_filed_on is not None and c.truth_filed_on > day]
    known = both.sales if target == "R" else both.profit
    if len(known.linked()) < config.MIN_ROWS or len(asked) < 10:
        return None
    fit = ask_tree(both, target, {row.code for row in known.rows}, asked, plan, seed_of("totals", target, year))
    cube = np.array([floored(c, c.year(fit.quantiles(k, FINE))) for k, c in enumerate(asked)])
    margins[year] = {(c.code, c.fy_end): q for c, q in zip(asked, cube)}
    flat = {key: q for some in margins.values() for key, q in some.items()}
    factors = together.learn(old_study.known_years([c for c in source.cases if c.target == target], flat, year, day))
    rng = np.random.default_rng(seed_of("draws", target, year))
    w = fit.together(rng, 4)
    joint = np.column_stack([floored(c, c.year(np.clip(w[:, k], -20, 5) if target == "R" else w[:, k])) for k, c in enumerate(asked)])
    industry, truth = old_study._industries(asked), np.array([c.truth for c in asked], dtype=float)
    values = {"apart": np.column_stack([rng.permutation(column) for column in joint.T]), "tree": joint,
              "factors": together.through(cube, together.normal_draws(factors, industry, len(joint), rng))}
    if all("rest" in c.baselines for c in asked):
        level = rng.random(joint.shape)
        values["rest"] = np.column_stack([np.interp(level[:, k], LEVELS, c.baselines["rest"]) for k, c in enumerate(asked)])
    middle, wide = cube[:, len(FINE) // 2], cube[:, config.FINE.index(0.9)] - cube[:, config.FINE.index(0.1)]
    same = (industry[:, None] == industry[None, :]).astype(float)
    out: dict[str, Any] = {"target": target, "year": year, "companies": len(asked), "rhat": fit.rhat, "ess": fit.ess, "factor_shares": list(factors.mean()), "variogram": {},
                           "company": {}, "market": old_study._one_total(asked, truth, values), "industries": {}}
    for way, drawn in values.items():
        out["variogram"][way] = together.variogram((drawn[::4] - middle) / wide, (truth - middle) / wide, same)
        out["company"][way] = float(np.mean([together.crps(drawn[:, k], truth[k]) for k in range(len(asked))]))
    for name in sorted({c.sector for c in asked}):
        at = [k for k, c in enumerate(asked) if c.sector == name]
        if len(at) >= 2:
            out["industries"][name] = old_study._one_total([asked[k] for k in at], truth[at], {way: drawn[:, at] for way, drawn in values.items()})
    return out


# ---------- everything ----------

def _kept(source: Source, plan: Plan, piece: tuple[Any, ...], make: Callable[[], Any], cache: bool) -> Any:
    if not cache:
        return make()
    key = hashlib.sha256(repr((source.name, plan, piece)).encode())
    for name in CODE:
        key.update((Path(__file__).with_name(name)).read_bytes())
    path = native.cache_directory() / f"scale-{key.hexdigest()[:24]}.json"
    if not path.exists():
        path.with_suffix(".part").write_text(json.dumps(make()), encoding="utf-8")
        path.with_suffix(".part").replace(path)
        say(f"done: {piece}")
    return json.loads(path.read_text(encoding="utf-8"))


def baselines(cases: Iterable[Case], locked: pd.DataFrame | None) -> pd.DataFrame:
    """The scores of `rest`, `share` and the locked `hier` on the same company-years."""
    rows = [{"target": c.target, "year": c.cohort, "code": c.code, "sector": c.sector, "fy_end": c.fy_end.isoformat(), "model": rule, **scored(c, c.baselines[rule])}
            for c in cases if c.scored and c.truth is not None for rule in ("rest", "share") if rule in c.baselines]
    if locked is not None:
        by_key = {(r["target"], str(r["code"]), str(r["fy_end"])): np.array([r[q] for q in QCOLS], dtype=float) for r in locked.to_dict("records")}
        for c in cases:
            key = (c.target, c.code, c.fy_end.isoformat())
            if c.scored and c.truth is not None and key in by_key:
                rows.append({"target": c.target, "year": c.cohort, "code": c.code, "sector": c.sector, "fy_end": key[2], "model": "hier", **scored(c, by_key[key])})
    return pd.DataFrame(rows)


def pack(table: pd.DataFrame, path: Path) -> None:
    with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as packed:
        packed.write(table.to_csv(index=False, float_format="%.6g", lineterminator="\n").encode("utf-8"))


def run(source: Source, plan: Plan, out: Path, locked: pd.DataFrame | None, cache: bool, label: str) -> None:
    out.mkdir(parents=True, exist_ok=True)
    scores: Rows = []
    quantiles: Rows = []
    sums: list[dict[str, Any]] = []
    for target in config.TARGETS:
        if plan.walk:
            some, made = _kept(source, plan, ("walk", target), lambda t=target: walk(source, t, plan), cache)                      # type: ignore[misc]
            scores, quantiles = scores + some, quantiles + made
        for name, what in (("sizes", sizes), ("industries", industries)):
            for year in plan.years:
                scores += _kept(source, plan, (name, target, year), lambda w=what, t=target, y=year: w(source, t, y, plan), cache)  # type: ignore[misc]

        def all_years(t: str = target) -> list[Any]:
            margins: dict[int, dict[tuple[str, dt.date], np.ndarray]] = {}
            return [found for year in plan.years if (found := totals(source, t, year, plan, margins)) is not None]
        sums += _kept(source, plan, ("totals", target), all_years, cache)
    pack(pd.concat([pd.DataFrame(scores).astype({"rhat": float, "ess": float}), baselines(source.cases, locked).assign(run="rule")], ignore_index=True), out / "scores.csv.gz")
    if quantiles:
        pack(pd.DataFrame(quantiles), out / "folds.csv.gz")
    dump(out / "totals.json", json.loads(json.dumps(sums), parse_float=lambda x: float(f"{float(x):.6g}")))
    dump(out / "about.json", {"schema": "tokyo-comps/scale@1", "label": label, "source_sha256": hashlib.sha256(source.name.encode()).hexdigest(),
                              "code_sha256": {name: sha256(Path(__file__).with_name(name)) for name in CODE}, "plan": repr(plan)})
    write_tables(out)


def write_tables(out: Path) -> None:
    results = report.results(pd.read_csv(out / "scores.csv.gz", dtype={"code": str, "arm": str}, keep_default_na=False, na_values=[""], low_memory=False),
                             json.loads((out / "totals.json").read_text(encoding="utf-8")))
    dump(out / "results.json", results)
    (out / "tables.md").write_text(report.tables(results, json.loads((out / "about.json").read_text(encoding="utf-8"))["label"]), encoding="utf-8", newline="\n")
    (out / "SHA256SUMS").write_text("".join(f"{sha256(path)}  {path.name}\n" for path in sorted(out.iterdir()) if path.name != "SHA256SUMS"), encoding="utf-8", newline="\n")


def locked_hier() -> pd.DataFrame:
    table = pd.read_csv(ROOT / "arena" / "out" / "real" / "folds.csv.gz", dtype={"code": str}, keep_default_na=False, na_values=[""], low_memory=False)
    return table[table.entrant == "hier"]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--real", action="store_true")
    which.add_argument("--smoke", action="store_true")
    which.add_argument("--ready", type=Path, metavar="WAREHOUSE")
    ap.add_argument("--group", default="workshop")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    out = args.out or OUT / ("real" if args.real else "smoke")
    if args.ready:
        from . import ready
        if args.out is None:
            ap.error("--ready needs --out")
        source, locked, counts = ready.source(args.ready, args.group, args.out / "panels")
        say(json.dumps(counts))
        run(source, MARKET, args.out / "tables", locked, True, f"Group {args.group}, from the warehouse. Workshop: companies for building models; the sealed ones are not among them. "
            + "; ".join(f"{name}: {n}" for name, n in counts.items()) + ".")
        return 0
    if args.real and args.check:
        before = {name: (out / name).read_bytes() for name in ("results.json", "tables.md", "SHA256SUMS")}
        write_tables(out)
        wrong = [name for name, was in before.items() if (out / name).read_bytes() != was]
        for name in wrong:
            (out / name).write_bytes(before[name])
        print("differs: " + ", ".join(wrong) if wrong else "the tables follow from the committed scores")
        return 1 if wrong else 0
    data, study2 = ROOT / "data", ROOT / "nowcast" / "out"
    if args.real:
        run(frozen(data / "inyear", study2 / "real"), REAL, out, locked_hier(), True, "Workshop: the 136, fiscal 2019 to 2025, years that have been looked at many times. Exploratory, no evidence.")
        return 0
    fresh = out if not args.check else out.with_name("smoke-check")
    run(frozen(data / "inyear_synthetic", study2 / "smoke"), SMOKE, fresh, None, False, "Made-up companies. The numbers mean nothing.")
    if args.check:
        wrong = [path.name for path in sorted(out.iterdir()) if path.name != "SHA256SUMS" and sha256(path) != sha256(fresh / path.name)]
        for path in fresh.iterdir():
            path.unlink()
        fresh.rmdir()
        print("differs: " + ", ".join(wrong) if wrong else "every file equals the committed one")
        return 1 if wrong else 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
