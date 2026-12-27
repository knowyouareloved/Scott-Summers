"""Scores, the rule of docs/NEXT.md, section 5, and tables. Everything is worked out from the published forecasts, so CI can do it again."""
from __future__ import annotations

from dataclasses import asdict
from typing import Any, Sequence

import numpy as np
import pandas as pd

from arena import config as arena_config
from arena.cases import QCOLS
from guidance.groups import _thirds
from lab import scores

from . import config

LABEL = ("WORKSHOP: exploratory, not evidence. Every fiscal year scored here had been looked at many times before these models were thought of; the features they try were chosen "
         "because these years showed the fault. No p-value is given.")
NAMES = {"R": "Revenue", "O": "Operating profit"}
METHODS = (*config.OLD, *config.CANDIDATES)
KEY = ["target", "code", "fy_end"]
GROUPED = ("hier", "pool", *config.CANDIDATES)
TENTHS = [1, 3, 5, 7, 9, 11, 13, 15, 17]


class Cube:
    """One target: the outcomes, and every method's quantiles on the company-years that all of them forecast."""

    def __init__(self, new: pd.DataFrame, old: pd.DataFrame, target: str, methods: Sequence[str]) -> None:
        frames = {name: part.set_index(["code", "fy_end"]) for source in (old[old.entrant.isin(config.OLD)], new)
                  for name, part in source[source.target == target].groupby("entrant") if name in methods}
        facts = frames[next(name for name in methods if name not in config.OLD)]
        facts = facts[(facts.scored == True) & facts.truth.notna()]                                 # noqa: E712
        inside = facts.index
        for frame in frames.values():
            inside = inside.intersection(frame.index[frame[list(QCOLS)].notna().all(axis=1)])
        self.left_out = len(facts) - len(inside)
        facts = facts.loc[sorted(inside)]
        self.truth, self.cohort = facts.truth.to_numpy(dtype=float), facts.cohort.to_numpy(dtype=int)
        self.code, self.sector = [str(c) for c, _ in facts.index], facts.sector.tolist()
        self.loss = facts.ytd.to_numpy(dtype=float) < 0
        self.scale, self.change = facts.scale.to_numpy(dtype=float), np.abs(facts.y.to_numpy(dtype=float))
        # the arena's table gives its outcome with other digits: the candidates' own column is the one that is used for all
        self.q = {name: frames[name].loc[facts.index, list(QCOLS)].to_numpy(dtype=float) for name in methods}
        self.years = [int(c) for c in np.unique(self.cohort)]
        self.crps = {name: scores.crps(q, self.truth) for name, q in self.q.items()}
        self.interval = {name: scores.interval_score(q, self.truth) for name, q in self.q.items()}

    def yearly(self, name: str, other: str) -> dict[str, float]:
        return {str(c): float(self.crps[name][self.cohort == c].mean() / self.crps[other][self.cohort == c].mean()) for c in self.years}

    def row(self, name: str, at: np.ndarray) -> dict[str, Any]:
        q, truth = self.q[name][at], self.truth[at]
        return {"n": int(at.sum()), "crps": float(self.crps[name][at].mean()), "interval80": float(self.interval[name][at].mean()),
                **{f"held{int(100 * level)}": float(scores.covered(q, truth, level).mean()) for level in (0.5, 0.8, 0.9)},
                "width80": float(np.median(q[:, 17] - q[:, 1])), "miss": float(np.median(np.abs(truth - q[:, 9]))), "above_middle": float(np.mean(truth > q[:, 9]))}

    def against(self, name: str, other: str) -> dict[str, Any]:
        found = asdict(scores.compare(self.crps[other], self.crps[name], self.code, self.cohort.tolist(), config.SEED))
        scale = float(np.mean([self.crps[other][self.cohort == c].mean() for c in self.years]))
        interval = found["year_interval"]
        return {"saved": found["skill"], "interval_over_years": None if interval is None else [v / scale for v in interval], "years_ahead": found["wins"],
                "years": found["cohorts"], "yearly_ratio": self.yearly(name, other), "mean_yearly_ratio": float(np.mean(list(self.yearly(name, other).values())))}

    def groups(self) -> dict[str, dict[str, Any]]:
        year = [str(c) for c in self.cohort]
        labels = {"fiscal year": year, "industry": self.sector,
                  "size of the first half's change": _thirds(self.change, self.cohort, ("1 smallest third", "2 middle third", "3 largest third")),
                  "size, by last year's sales": _thirds(self.scale, self.cohort, ("1 smallest third", "2 middle third", "3 largest third"))}
        if self.loss.any():
            labels["first half"] = ["operating loss" if bad else "operating profit" for bad in self.loss]
            labels["first half with a loss, by year"] = [f"loss, {y}" if bad else "" for y, bad in zip(year, self.loss)]
        return {kind: {name: {way: self.row(way, np.array(names) == name) for way in GROUPED if way in self.q} for name in sorted(set(names)) if name}
                for kind, names in labels.items()}

    def ranks(self, name: str) -> list[int]:
        """How many outcomes fell into each tenth of their forecast."""
        return np.bincount(np.sum(self.truth[:, None] > self.q[name][:, TENTHS], axis=1), minlength=10).tolist()


def together(pairs: pd.DataFrame) -> dict[str, Any]:
    out: dict[str, Any] = {"n": int((pairs.method == "pair").sum()), "methods": {}}
    base = {name: pairs[pairs.method == name].groupby("cohort")[["sum_and_difference", "energy"]].mean() for name in pairs.method.unique()}
    for name, yearly in base.items():
        cell: dict[str, Any] = {"correlation": float(pairs[pairs.method == name].correlation.mean())}
        for score in ("sum_and_difference", "energy"):
            cell[score] = float(pairs[pairs.method == name][score].mean())
            for other in ("hier, independent", "hier, learned correlation"):
                ratio = yearly[score] / base[other][score]
                cell[f"{score} over {other}"] = {"mean_yearly_ratio": float(ratio.mean()), "years_below": int((ratio < 1).sum()), "yearly": {str(k): float(v) for k, v in ratio.items()}}
        out["methods"][str(name)] = cell
    return out


def healthy(fits: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Of the fits a scored or an open forecast rests on (docs/NEXT.md, amendment A1); the others are named."""
    def well(f: dict[str, Any]) -> bool:
        return bool(f["rhat_max"] <= config.RHAT and f["ess_min"] >= config.ESS and f["divergences"] / f["draws"] <= config.DIVERGED)

    judged, others = [f for f in fits if f["judged"]], [f for f in fits if not f["judged"]]
    return {"fits": len(judged), "rhat_max": max(f["rhat_max"] for f in judged), "ess_min": min(f["ess_min"] for f in judged),
            "diverged_share_max": max(f["divergences"] / f["draws"] for f in judged), "divergences": sum(f["divergences"] for f in judged),
            "draws": sum(f["draws"] for f in judged), "ok": all(map(well, judged)),
            "poor_but_not_judged": [{k: f[k] for k in ("target", "day", "rhat_max", "ess_min", "forecasts")} for f in others if not well(f)]}


def decide(cubes: dict[str, Cube], joint: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    rule, profit, sales = config.RULE, cubes["O"], cubes["R"]
    out: dict[str, Any] = {"candidates": {}}
    for name in config.CANDIDATES:
        ratios = profit.yearly(name, "hier")
        k1, below = float(np.mean(list(ratios.values()))), sum(v < 1 for v in ratios.values())
        loss = {way: profit.row(way, profit.loss) for way in (name, "hier")} if profit.loss.any() else None
        k3 = float(np.mean(list(sales.yearly(name, "hier").values())))
        k4 = joint["methods"][name]["sum_and_difference over hier, learned correlation"]["mean_yearly_ratio"]
        passed = {"K1": k1 <= rule["K1_ratio"] and below >= rule["K1_years"],
                  "K2": loss is not None and loss[name]["held80"] >= rule["K2_held"] and loss[name]["interval80"] < loss["hier"]["interval80"],
                  "K3": k3 <= rule["K3_ratio"], "K4": k4 <= rule["K4_ratio"]}
        sound = health["ok"] or name == "forest"                                                    # `stack` holds `pair`
        verdict = ("dropped: the sampler did not pass" if not sound else "candidate for the lock" if all(passed.values())
                   else "candidate for operating profit only" if passed["K1"] and passed["K2"] else "dropped")
        pool = float(np.mean(list(profit.yearly(name, "pool").values())))
        out["candidates"][name] = {"K1": {"ratio": k1, "years_below": below}, "K2": loss and {"held80": loss[name]["held80"], "interval": loss[name]["interval80"],
                                   "interval_hier": loss["hier"]["interval80"], "n": loss[name]["n"]}, "K3": {"ratio": k3}, "K4": {"ratio": k4},
                                   "passed": passed, "verdict": verdict, "profit_over_pool": pool}
    # full candidates first; the lowest K1, and within the margin the simpler one
    for wanted in ("candidate for the lock", "candidate for operating profit only"):
        some = {name: cell["K1"]["ratio"] for name, cell in out["candidates"].items() if cell["verdict"] == wanted}
        if some:
            out["chosen"] = next(name for name in config.SIMPLER_FIRST if name in some and some[name] <= min(some.values()) + rule["tie"])
            out["chosen_as"] = wanted
            break
    else:
        out["chosen"], out["chosen_as"] = None, "none passed: the old model stays"
    return out


def results(new: pd.DataFrame, pairs: pd.DataFrame, old: pd.DataFrame, fits: dict[str, Any], smoke: bool) -> dict[str, Any]:
    cubes = {t: Cube(new, old, t, METHODS) for t in config.TARGETS}
    joint, health = together(pairs), healthy(fits["fits"])
    out: dict[str, Any] = {"schema": "tokyo-comps/next-workshop@1", "label": LABEL, "synthetic": smoke, "config_sha256": config.config_hash(),
                           "decision": decide(cubes, joint, health), "sampler": health, "together": joint, "weights_of_stack": fits["weights_of_stack"], "targets": {}}
    everyone = {t: np.ones(len(cube.truth), dtype=bool) for t, cube in cubes.items()}
    for t, cube in cubes.items():
        out["targets"][t] = {
            "n": len(cube.truth), "left_out": cube.left_out, "by_year": {str(c): int(np.sum(cube.cohort == c)) for c in cube.years},
            "methods": {name: {**cube.row(name, everyone[t]), "held80_by_year": {str(c): cube.row(name, cube.cohort == c)["held80"] for c in cube.years},
                               "over_the_plain_sum": float(np.mean(list(cube.yearly(name, "rest").values()))), "ranks": cube.ranks(name)} for name in METHODS},
            "against": {name: {other: cube.against(name, other) for other in config.OLD} for name in config.CANDIDATES}, "groups": cube.groups()}
    last = {t: next((f for f in reversed(fits["fits"]) if f["target"] == t), None) for t in config.TARGETS}
    out["learned_at_the_end"] = {t: None if f is None else {"day": f["day"], "rows": f["rows"], **f["summary"]} for t, f in last.items()}
    out["learned_by_day"] = [{k: f[k] for k in ("target", "day", "rows", "first_halves_with_a_loss")} | {k: f["summary"].get(k) for k in ("d", "delta", "lambda", "alpha1")}
                             for f in fits["fits"]]
    return out


# ---------- tables ----------

def _pct(value: float | None) -> str:
    return "" if value is None else f"{100 * value:.0f}%"


def _points(target: str) -> tuple[float, str]:
    return 100.0, "log points x 100" if target == "R" else "% of last year's sales"


def markdown(found: dict[str, Any]) -> str:
    out = ["# The next model: tables", "", f"**{found['label']}**" + (" **Made-up companies.**" if found["synthetic"] else ""), "",
           "Written by `python -m guidance.next.study`; the rule stands in `docs/NEXT.md`, section 5.", "", "## What the rule says", "",
           "| Candidate | K1 profit over `hier`: ratio, years below 1 | K2 loss-makers: 80% held, interval score (`hier`) | K3 sales over `hier` | K4 together over `hier` | failed | verdict | profit over `pool` |",
           "|---|---:|---:|---:|---:|---|---|---:|"]
    for name, cell in found["decision"]["candidates"].items():
        loss = cell["K2"]
        out.append(f"| `{name}` | {cell['K1']['ratio']:.3f}, {cell['K1']['years_below']} | "
                   + ("none" if loss is None else f"{_pct(loss['held80'])} of {loss['n']}, {100 * loss['interval']:.1f} ({100 * loss['interval_hier']:.1f})")
                   + f" | {cell['K3']['ratio']:.3f} | {cell['K4']['ratio']:.3f} | {', '.join(k for k, ok in cell['passed'].items() if not ok) or 'none'} | {cell['verdict']} | "
                   f"{cell['profit_over_pool']:.3f} |")
    out += ["", f"Chosen by the rule: **{found['decision']['chosen'] or 'none'}** ({found['decision']['chosen_as']})."]
    s = found["sampler"]
    out += ["", f"Sampler of `pair`: {s['fits']} fits, worst R-hat {s['rhat_max']:.3f}, smallest effective size {s['ess_min']:.0f}, {s['divergences']:.0f} of {s['draws']:.0f} draws diverged "
            f"(at most {100 * s['diverged_share_max']:.2f}% in one fit): {'passes' if s['ok'] else 'does NOT pass'}."]
    out += [f"Not counted, because no scored or open forecast rests on it: {NAMES[f['target']].lower()}, {f['day']}, R-hat {f['rhat_max']:.3f}, effective size {f['ess_min']:.0f}, "
            f"{f['forecasts']} company-years of fiscal 2018." for f in s["poor_but_not_judged"]]
    for t, cell in found["targets"].items():
        unit, words = _points(t)
        out += ["", f"## {NAMES[t]}", "", f"{cell['n']} company-years ({cell['left_out']} left out because a method has no forecast). CRPS and interval score in {words}.", "",
                "| Method | CRPS | over the plain sum's, mean of years | interval score | 50 / 80 / 90% held | lowest and highest year, 80% | typical width |", "|---|---:|---:|---:|---:|---:|---:|"]
        for name, row in sorted(cell["methods"].items(), key=lambda item: item[1]["over_the_plain_sum"]):
            years = row["held80_by_year"].values()
            out.append(f"| {'**' if name in config.CANDIDATES else ''}`{name}`{'**' if name in config.CANDIDATES else ''} | {unit * row['crps']:.3f} | {row['over_the_plain_sum']:.3f} | "
                       f"{unit * row['interval80']:.2f} | {_pct(row['held50'])} / {_pct(row['held80'])} / {_pct(row['held90'])} | {_pct(min(years))} to {_pct(max(years))} | {unit * row['width80']:.2f} |")
        out += ["", "| Against | saved | 95% interval over fiscal years | years ahead | mean yearly ratio | by year |", "|---|---:|---|---:|---:|---|"]
        for name, others in cell["against"].items():
            for other, row in others.items():
                span = row["interval_over_years"]
                out.append(f"| `{name}` against `{other}` | {100 * row['saved']:+.1f}% | " + ("too few years" if span is None else f"{100 * span[0]:+.1f}% to {100 * span[1]:+.1f}%")
                           + f" | {row['years_ahead']} of {row['years']} | {row['mean_yearly_ratio']:.3f} | {' '.join(f'{v:.2f}' for v in row['yearly_ratio'].values())} |")
        out += ["", "Outcomes in each tenth of their forecast (equal numbers would be right):", "", "| Method | " + " | ".join(str(k) for k in range(1, 11)) + " |", "|---|" + "---:|" * 10]
        out += [f"| `{name}` | " + " | ".join(map(str, row["ranks"])) + " |" for name, row in cell["methods"].items()]
        out += ["", "| Group | n | " + " | ".join(f"`{way}`" for way in GROUPED) + " |", "|---|---:|" + "---:|" * len(GROUPED)]
        for kind, names in cell["groups"].items():
            for name, ways in names.items():
                out.append(f"| {kind}: {name} | {ways['hier']['n']} | " + " | ".join(f"{_pct(ways[w]['held80'])}, {unit * ways[w]['interval80']:.1f}, {unit * ways[w]['crps']:.2f}" for w in GROUPED) + " |")
        out += ["", "In each cell: 80% range held, its interval score, CRPS."]
    j = found["together"]
    out += ["", "## Sales and profit together", "", f"{j['n']} company-years with both, in units of the plain sum's 80% range. The first score decides.", "",
            "| Method | sum and difference | over `hier` with a learned correlation, mean of years (years below 1) | over `hier` as if independent | energy | over `hier` learned | correlation said |",
            "|---|---:|---:|---:|---:|---:|---:|"]
    for name, row in j["methods"].items():
        a, b, e = (row[f"{score} over hier, {way}"] for score, way in (("sum_and_difference", "learned correlation"), ("sum_and_difference", "independent"), ("energy", "learned correlation")))
        out.append(f"| {name} | {row['sum_and_difference']:.4f} | {a['mean_yearly_ratio']:.3f} ({a['years_below']}) | {b['mean_yearly_ratio']:.3f} ({b['years_below']}) | {row['energy']:.4f} | "
                   f"{e['mean_yearly_ratio']:.3f} ({e['years_below']}) | {row['correlation']:.2f} |")
    out += ["", "## What `pair` had learned", "", "Posterior mean and central 80% range.", "", "| | day | finished years | with a loss in the first half | d | delta | lambda | alpha1 |", "|---|---|---:|---:|---|---|---|---|"]
    show = lambda v: "" if v is None else f"{v[0]:.2f} ({v[1]:.2f} to {v[2]:.2f})"                   # noqa: E731
    for f in found["learned_by_day"]:
        out.append(f"| {NAMES[f['target']]} | {f['day']} | {f['rows']} | {f['first_halves_with_a_loss'] if f['target'] == 'O' else ''} | {show(f['d'])} | "
                   f"{show(f['delta']) if f['target'] == 'O' else ''} | {show(f['lambda'])} | {show(f['alpha1'])} |")
    out += ["", "## Weights of `stack`, mean by fiscal year", ""]
    for t, years in found["weights_of_stack"].items():
        out += [f"**{NAMES[t]}**", "", "| Fiscal year | " + " | ".join(f"`{name}`" for name in config.EXPERTS) + " |", "|---|" + "---:|" * len(config.EXPERTS)]
        out += [f"| {year} | " + " | ".join(f"{w:.2f}" for w in weights) + " |" for year, weights in years.items()] + [""]
    return "\n".join(out).rstrip() + "\n"


LIGHT = "all parts"


def explained(variants: pd.DataFrame, old: pd.DataFrame) -> dict[str, Any]:
    names = [LIGHT, *sorted(set(variants.entrant) - {LIGHT})]
    out: dict[str, Any] = {"label": LABEL, "targets": {}}
    for t in config.TARGETS:
        cube = Cube(variants, old, t, ("hier", *names))
        slump, rebound = (cube.loss & (cube.cohort == year) for year in (2020, 2021))
        out["targets"][t] = {name: {**cube.row(name, np.ones(len(cube.truth), dtype=bool)), "over_all_parts": cube.against(name, LIGHT),
                                    "loss": cube.row(name, cube.loss) if cube.loss.any() else None,
                                    "loss_2020": cube.row(name, slump) if slump.any() else None, "loss_2021": cube.row(name, rebound) if rebound.any() else None}
                             for name in ("hier", *names)}
    return out


def explained_tables(found: dict[str, Any]) -> str:
    out = ["# Which part of `pair` does what", "", f"**{found['label']}**", "",
           "Made after the look, to explain it. None of these can become a candidate. All rows but `hier` are fitted again only after 60 new company-years, with 1,000 draws, so they are "
           "compared with the first of them, *all parts*, and not with the main table. *Second seed* shows how much of a difference is the sampler's.", ""]
    for t, rows in found["targets"].items():
        out += [f"## {NAMES[t]}", "", "| | CRPS x 100 | over all parts, mean of years | lower in | by year | 80% held | after a loss: 80% held, interval score | loss 2020 | loss 2021 |",
                "|---|---:|---:|---:|---|---:|---:|---:|---:|"]
        for name, row in rows.items():
            own = row["over_all_parts"]
            cells = ["" if (part := row[key]) is None else f"{_pct(part['held80'])}, {100 * part['interval80']:.1f}" for key in ("loss", "loss_2020", "loss_2021")]
            out.append(f"| {name} | {100 * row['crps']:.3f} | {own['mean_yearly_ratio']:.3f} | {own['years_ahead']} of {own['years']} | {' '.join(f'{v:.2f}' for v in own['yearly_ratio'].values())} | "
                       f"{_pct(row['held80'])} | " + " | ".join(cells) + " |")
        out.append("")
    return "\n".join(out).rstrip() + "\n"


assert tuple(arena_config.QUANTILES) == tuple(config.QUANTILES)
