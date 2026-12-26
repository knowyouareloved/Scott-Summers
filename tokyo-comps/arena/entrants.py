"""The entrants: what each is, in the words a page can print, and the harness that lets them forecast in order of time.

`forecast_all` walks through the half-year reports in the order they were filed. At each one an entrant
may use what `cases.known` cuts from the panel at that day, and the outcomes filed by it; the combinations
and the adaptive ranges see the other entrants' earlier forecasts and the outcomes filed by the day, no more.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np

from nowcast.panel import Panel

from . import adapt, cases, combine, config, hier, native, trees
from .cases import Case, Known

LEVELS = np.array(config.QUANTILES)
FINE = np.array(config.FINE)
_AT = [config.FINE.index(round(q, 3)) for q in config.QUANTILES]
BASELINES = ("rw", "start", "rest", "carried", "share", "carry")
NEW = ("hier", "trees", "equal", "pool", "online", "simple+adapt", "hier+adapt")
VERSION = {name: f"{name}-1" for name in (*BASELINES, *NEW)}
SIMPLER_FIRST = ("simple+adapt", "equal", "pool", "online", "trees", "hier", "hier+adapt")      # how a tie for champion is broken

ABOUT: dict[str, dict[str, str]] = {
    "rw": {"kind": "baseline", "name_en": "No change", "name_ja": "前年と同じ",
           "what_en": "Last year's figure again.", "what_ja": "前年の実績をそのまま使います。"},
    "start": {"kind": "baseline", "name_en": "Start-of-year forecast, held", "name_ja": "期初の予測のまま",
              "what_en": "The first study's forecast from last year's annual report, not updated.",
              "what_ja": "第1研究が前年の有価証券報告書から出した予測を、更新せずに使います。"},
    "rest": {"kind": "baseline", "name_en": "Plain sum", "name_ja": "単純な足し算",
             "what_en": "Reported so far plus what last year's remaining months brought.",
             "what_ja": "これまでの実績に、前年の残り期間の実績を足します。"},
    "carried": {"kind": "baseline", "name_en": "Change so far carried", "name_ja": "ここまでの伸びが続く",
                "what_en": "Last year's figure times the change seen so far.", "what_ja": "前年の実績に、ここまでの増減率を掛けます。"},
    "share": {"kind": "baseline", "name_en": "Own usual share", "name_ja": "いつもの割合",
              "what_en": "Reported so far divided by the share of the year it has usually been at this company.",
              "what_ja": "これまでの実績を、その会社で例年この時期までに占める割合で割ります。"},
    "carry": {"kind": "baseline", "name_en": "Half of the change carried", "name_ja": "伸びの一部が続く",
              "what_en": "The second study's candidate: an estimated part of the change so far goes on, by sector.",
              "what_ja": "第2研究の候補です。ここまでの増減のうち、業種ごとに推定した分だけが続くとみます。"},
    "hier": {"kind": "model", "name_en": "Hierarchical Bayes", "name_ja": "階層ベイズ",
             "what_en": "One regression that holds the simple rules as special cases, with a usual shape and an own uncertainty for each "
                        "company, learned together by sector; sampled by Hamiltonian Monte Carlo.",
             "what_ja": "単純な規則をすべて特別な場合として含む回帰です。会社ごとのいつもの形と不確かさを、業種の中で分け合いながら推定します（ハミルトニアン・モンテカルロ法）。"},
    "trees": {"kind": "model", "name_en": "Boosted quantiles", "name_ja": "勾配ブースティング",
              "what_en": "Gradient-boosted trees for each quantile of the error left when half of the change is carried by sector, "
                         "from nine numbers known on the day.",
              "what_ja": "「伸びの一部が続く」とした予測の外れ方を、当日わかっている9つの数字から、分位点ごとに勾配ブースティング木で予測します。"},
    "equal": {"kind": "combination", "name_en": "Equal mean of six", "name_ja": "6つの単純平均",
              "what_en": "The plain mean of six forecasts (four rules, two models). The yardstick for the mixtures that weigh the same six.",
              "what_ja": "6つの予測（規則4つ、モデル2つ）の単純平均です。同じ6つに重みを付ける方法の比較の基準です。"},
    "pool": {"kind": "combination", "name_en": "Best past mixture of six", "name_ja": "6つの最適な混合",
             "what_en": "A mixture of six forecasts (four rules, two models) with the weights that fitted the outcomes filed by that day best, pulled towards equal weights. "
                        "For an open year they rest on the finished ones.",
             "what_ja": "6つの予測（規則4つ、モデル2つ）を、その日までに提出された結果に最もよく合った重みで混ぜます。重みは均等に近づけてあり、進行中の年度の重みは終わった年度にもとづきます。"},
    "online": {"kind": "combination", "name_en": "Six, reweighted as outcomes arrive", "name_ja": "6つを結果が出るたびに調整",
               "what_en": "The mean of six forecasts (four rules, two models), with weights that move a little with every outcome filed. For an open year they rest on "
                          "the finished ones.",
               "what_ja": "6つの予測（規則4つ、モデル2つ）の平均で、結果が提出されるたびに重みを少しずつ動かします。進行中の年度の重みは終わった年度にもとづきます。"},
    "simple+adapt": {"kind": "model", "name_en": "Simple rule, self-correcting range", "name_ja": "単純な規則と自己修正する範囲",
                     "what_en": "Own usual share for revenue, plain sum for operating profit, with a range that widens or narrows after its own misses.",
                     "what_ja": "売上高はいつもの割合、営業利益は単純な足し算を使い、自分の外れ方に応じて範囲を広げたり狭めたりします。"},
    "hier+adapt": {"kind": "model", "name_en": "Hierarchical Bayes, self-correcting range", "name_ja": "階層ベイズと自己修正する範囲",
                   "what_en": "The hierarchical Bayesian model, with a range that widens or narrows after its own misses. A step on top of it, not a second model.",
                   "what_ja": "階層ベイズの範囲を、自分の外れ方に応じて広げたり狭めたりします。別のモデルではなく、その上の一段です。"},
}


@dataclass(frozen=True)
class Settings:
    """How much computing a run may use. The smoke run differs from the real one here and nowhere else."""
    chains: int = config.CHAINS
    warmup: int = config.WARMUP
    draws: int = config.DRAWS
    refit_after: int = config.REFIT_AFTER
    use: int = 400                              # posterior draws a predictive distribution is mixed from
    ablations: tuple[str, ...] = ()             # variants of the hierarchical model, on the scored cases only and with half the chains
    cache: bool = False
    shift: int = 0                              # another seed for the sampler and the forecast draws (arena.study --seeds)
    insist: bool = True                         # a fit with R-hat above 1.05 or fewer than 100 effective draws is made again, twice as long


@dataclass
class Made:
    """Everything one target's run produced, in the order of its cases."""
    target: str
    cases: list[Case]
    quantiles: dict[str, list[np.ndarray | None]]
    fine: dict[str, list[np.ndarray | None]]
    fits: list[dict[str, Any]] = field(default_factory=list)
    trees: list[dict[str, Any]] = field(default_factory=list)
    weights: dict[str, list[np.ndarray | None]] = field(default_factory=dict)
    online: dict[str, float] = field(default_factory=dict)
    levels: dict[str, np.ndarray] = field(default_factory=dict)


ABLATIONS: dict[str, tuple[str, ...]] = {       # variant -> parts of the hierarchical model that are switched off
    "hier-company_scale": ("company_scale",), "hier-company_level": ("company_level",), "hier-tails": ("tails",),
    "hier-year": ("year_level", "year_scale"), "hier-regime": ("regime",), "hier-sectors": ("sectors",)}


def seed_of(*parts: object) -> int:
    return int.from_bytes(hashlib.sha256("|".join(map(str, parts)).encode()).digest()[:8], "big")


def _fitted(known: Known, target: str, flags: int, settings: Settings) -> hier.Fit:
    """A posterior, from the private cache when the same data, model, code and settings have been sampled before."""
    data, unit = known.data(target), config.UNIT[target]
    seed = (config.SEED + settings.shift, config.TARGETS.index(target), known.day.toordinal())
    make = lambda: hier.fit(data, unit, seed, flags, settings.chains, settings.warmup, settings.draws)      # noqa: E731
    if not settings.cache:
        return make()
    key = hashlib.sha256()
    for name in ("hier.c", "hier.py", "nuts.py", "config.py"):
        key.update((Path(__file__).with_name(name)).read_bytes())
    for name, value in vars(data).items():
        key.update(name.encode() + (value.tobytes() if isinstance(value, np.ndarray) else repr(value).encode()))
    key.update(repr((unit, seed, flags, settings.chains, settings.warmup, settings.draws)).encode())
    path = native.cache_directory() / "fits" / f"{key.hexdigest()[:32]}.npz"
    if path.exists():
        with np.load(path) as saved:
            return hier.Fit(data, unit, flags, saved["draws"], json.loads(str(saved["diagnostics"])), data.slices())
    fit = make()
    path.parent.mkdir(exist_ok=True)
    partial = path.with_suffix(f".{seed_of(key.hexdigest())}.partial.npz")
    np.savez(partial, draws=fit.draws, diagnostics=np.array(json.dumps(dict(fit.diagnostics))))
    partial.replace(path)
    return fit


def hier_fine(fit: hier.Fit, case: Case, use: int, shift: int = 0) -> np.ndarray:
    """The model's distribution of the year, at the FINE levels."""
    rng = np.random.default_rng(seed_of(config.SEED + shift, case.target, case.code, case.fy_end))
    parts = fit.predictive(case.code, case.sector, case.cohort, case.half, case.before, case.y, rng, use)
    return case.year(hier.mixture_quantiles(*parts, FINE))


def believed(known: Known, target: str, flags: int, settings: Settings) -> hier.Fit:
    """The posterior; sampled once more with twice the warm-up and twice the draws where the first run had not mixed.
    The rule looks at the sampler's own numbers only, never at a score."""
    fit = _fitted(known, target, flags, settings)
    if settings.insist and (fit.diagnostics["rhat_max"] > 1.05 or fit.diagnostics["ess_min"] < 100):
        fit = _fitted(known, target, flags, replace(settings, warmup=2 * settings.warmup, draws=2 * settings.draws))
    return fit


def _hier(made: Made, fits: Sequence[Known], use: dict[tuple[str, dt.date], int], name: str, flags: int, settings: Settings,
          say: Callable[[str], None]) -> None:
    out: list[np.ndarray | None] = [None] * len(made.cases)
    for slot, known in enumerate(fits):
        wanted = [k for k, case in enumerate(made.cases) if use.get((case.code, case.fy_end)) == slot and (flags == hier.FULL or case.scored)]
        if not wanted:
            continue
        fit = believed(known, made.target, flags, settings)
        for k in wanted:
            out[k] = hier_fine(fit, made.cases[k], settings.use, settings.shift)
        made.fits.append({"entrant": name, "target": made.target, "day": known.day.isoformat(), "rows": len(known.linked()),
                          "loose": len(known.rows) - len(known.linked()), **dict(fit.diagnostics), "posterior": fit.summary()})
        say(f"{made.target} {name} {known.day} ({slot + 1}/{len(fits)}): R-hat {fit.diagnostics['rhat_max']:.3f}, "
            f"smallest ESS {fit.diagnostics['ess_min']:.0f}, divergences {fit.diagnostics['divergences']:.0f}")
    made.fine[name] = out
    made.quantiles[name] = [None if q is None else q[_AT] for q in out]


def _trees(made: Made, fits: Sequence[Known], use: dict[tuple[str, dt.date], int], everything: Sequence[Case], say: Callable[[str], None]) -> None:
    season = trees.Season(everything, made.target)
    out: list[np.ndarray | None] = [None] * len(made.cases)
    for slot, known in enumerate(fits):
        fit = trees.fit(known, season)
        wanted = [k for k, case in enumerate(made.cases) if use.get((case.code, case.fy_end)) == slot]
        for k, w in zip(wanted, fit.quantiles([made.cases[k] for k in wanted])):
            out[k] = made.cases[k].year(w)
        made.trees.append({"day": known.day.isoformat(), "rounds": fit.rounds, "depth": fit.depth, "b": fit.line.b})
    say(f"{made.target} trees: rounds chosen {[row['rounds'] for row in made.trees]}")
    made.quantiles["trees"] = out


def _known_by(case: Case, day: dt.date) -> bool:
    return case.truth is not None and case.truth_filed_on is not None and case.truth_filed_on <= day


def _combinations(made: Made) -> None:
    lists = [[c.baselines.get(name) for c in made.cases] if name in BASELINES else made.quantiles[name] for name in config.EXPERTS]
    usable = [k for k in range(len(made.cases)) if all(entry[k] is not None for entry in lists)]
    cube = np.array([[entry[k] for entry in lists] for k in usable], dtype=float)                   # cases x experts x levels
    picked = [made.cases[k] for k in usable]
    truth = np.array([np.nan if c.truth is None else c.truth for c in picked])
    for name in ("equal", "pool", "online"):
        made.quantiles[name] = [None] * len(made.cases)
        made.weights[name] = [None] * len(made.cases)
    cache: dict[int, np.ndarray] = {}
    never = dt.date.max.toordinal()
    online, facts = combine.run_online(cube, truth, [c.day.toordinal() for c in picked],
                                       [c.truth_filed_on.toordinal() if c.truth_filed_on and c.truth is not None else never for c in picked],
                                       config.ONLINE_RATE[made.target], config.ONLINE_CAP[made.target])
    made.online = facts
    for slot, k in enumerate(usable):
        day = picked[slot].day
        past = [j for j in range(slot) if _known_by(picked[j], day)]
        years = len({picked[j].cohort for j in past})
        key = len(past)                         # what is known only grows, so its size names it
        if key not in cache:
            cache[key] = combine.pool_weights(cube[past], truth[past], years)
        equal = np.full(len(config.EXPERTS), 1 / len(config.EXPERTS))
        for name, w, q in (("equal", equal, equal @ cube[slot]), ("pool", cache[key], combine.mix(cube[slot], cache[key])),
                           ("online", online[slot], np.sort(online[slot] @ cube[slot]))):
            made.quantiles[name][k], made.weights[name][k] = q, w


def _adaptive(made: Made) -> None:
    simple = config.SIMPLE[made.target]
    fine: list[np.ndarray | None] = []
    for k, case in enumerate(made.cases):       # the rule's own past errors, as study 2's layer: outcomes filed by the day
        errors = np.array([(c.truth or 0.0) - c.centres[simple] for c in made.cases[:k] if _known_by(c, case.day) and simple in c.centres])
        fine.append(None if len(errors) < 20 or simple not in case.centres else adapt.from_errors(case.centres[simple], errors))
    made.fine["simple"] = fine
    for name, base in (("simple+adapt", "simple"), ("hier+adapt", "hier")):
        at = [k for k, q in enumerate(made.fine[base]) if q is not None]
        issued = [adapt.Issued(made.cases[k].day, made.fine[base][k], made.cases[k].truth, made.cases[k].truth_filed_on)            # type: ignore[arg-type]
                  for k in at]
        published, levels = adapt.steer(issued)
        made.quantiles[name] = [None] * len(made.cases)
        for slot, k in enumerate(at):
            made.quantiles[name][k] = published[slot]
        made.levels[name] = levels


def hier_alone(panel: Panel, everything: Sequence[Case], target: str, settings: Settings, say: Callable[[str], None] = lambda line: None) -> Made:
    """Only the hierarchical model's forecasts, as `forecast_all` makes them."""
    own = [case for case in everything if case.target == target]
    made = Made(target, own, {}, {})
    fits, use = cases.refits(own, panel, target, settings.refit_after)
    _hier(made, fits, use, "hier", hier.FULL, settings, say)
    return made


def forecast_all(panel: Panel, everything: Sequence[Case], target: str, settings: Settings,
                 say: Callable[[str], None] = lambda line: None) -> Made:
    own = [case for case in everything if case.target == target]
    made = Made(target, own, {name: [case.baselines.get(name) for case in own] for name in BASELINES}, {})
    fits, use = cases.refits(own, panel, target, settings.refit_after)
    _hier(made, fits, use, "hier", hier.FULL, settings, say)
    _trees(made, fits, use, everything, say)
    _combinations(made)
    _adaptive(made)
    settings = replace(settings, chains=max(settings.chains // 2, 2), draws=min(settings.draws, 500))
    for name in settings.ablations:
        _hier(made, fits, use, name, hier.without(*ABLATIONS[name]), settings, say)
    if target == "R":                           # a year's revenue is not below what has been reported (study 2's floor, for every new entrant)
        for name, column in made.quantiles.items():
            if name not in BASELINES:
                made.quantiles[name] = [None if q is None else np.maximum(q, np.log(case.ytd)) for q, case in zip(column, own)]
    return made
