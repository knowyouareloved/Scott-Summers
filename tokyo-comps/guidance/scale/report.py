"""Scores -> the numbers and words of docs/SCALE.md, section 5. Nothing here fits or forecasts."""
from __future__ import annotations

from typing import Any, Sequence

import numpy as np
import pandas as pd
from scipy import stats

FIGURES = {"R": "Revenue", "O": "Operating profit"}
MODELS = ("tree", "boost", "both")
ORDER = ("rest", "share", "hier", "tree-old", "tree", "boost", "both")
WAYS = ("apart", "tree", "factors", "rest")


def interval(values: Sequence[float]) -> dict[str, Any]:
    """Mean and 95% Student-t interval over units (years or industries)."""
    v = np.array(list(values), dtype=float)
    half = float(stats.t.ppf(0.975, len(v) - 1) * np.std(v, ddof=1) / np.sqrt(len(v))) if len(v) > 1 else None
    mean = float(np.mean(v))
    return {"mean": mean, "low": None if half is None else mean - half, "high": None if half is None else mean + half, "units": len(v), "below": int(np.sum(v < 1)),
            "values": [float(x) for x in v]}


def _walk(table: pd.DataFrame) -> dict[str, Any]:
    """Every method on the company-years that all of them have."""
    key = ["year", "code", "fy_end"]
    some = pd.concat([table[table.run == "walk"], table[table.run == "rule"]])
    names = [n for n in ORDER if n in set(some.model)]
    wide = {what: some.pivot(index=key, columns="model", values=what)[names].dropna() for what in ("crps", "held50", "held80")}
    crps = wide["crps"]
    by_year = crps.groupby("year").mean()
    year_held = wide["held80"].groupby("year").mean()
    out: dict[str, Any] = {"n": len(crps), "methods": {}}
    for name in names:
        out["methods"][name] = {"crps": float(crps[name].mean()), "of_rest": float((by_year[name] / by_year["rest"]).mean()), "held50": float(wide["held50"][name].mean()),
                                "held80": float(wide["held80"][name].mean()), "held80_years": [float(year_held[name].min()), float(year_held[name].max())]}
        if "hier" in names:
            out["methods"][name]["of_hier"] = interval((by_year[name] / by_year["hier"]).tolist())
    return out


def complete_years(table: pd.DataFrame, model: str) -> list[int]:
    """The fiscal years in which every size, in every random choice, forecast every hidden company. In the others the sizes would be compared on different companies."""
    own = table[(table.run == "sizes") & (table.model == model)]
    rows = own.groupby(["year", "arm"]).size().unstack("arm")
    each = rows.div(own.groupby("arm").choice.nunique(), axis=1)
    return [int(year) for year, n in each.iterrows() if n.eq(each.loc[year, "all"]).all()]


def _sizes(table: pd.DataFrame, rules: pd.DataFrame, model: str, years: list[int]) -> dict[str, Any]:
    own = table[(table.run == "sizes") & (table.model == model) & table.year.isin(years)]
    arms = sorted(set(own.arm), key=lambda a: (a == "all", int(a) if a != "all" else 0))
    if not years:
        return {"years": [], "arms": {}}
    crps = own.groupby(["arm", "year"]).crps.mean().unstack("arm")[arms].dropna()
    held = own.groupby(["arm", "year"]).held80.mean().unstack("arm")[arms].dropna()
    size = np.log2(own.groupby(["arm", "year"])["size"].mean().unstack("arm")[arms].loc[crps.index])
    out: dict[str, Any] = {"years": years, "arms": {a: {"companies": float(2 ** size[a].mean()), "crps": float(crps[a].mean()), "of_all": interval((crps[a] / crps["all"]).tolist()),
                                        "held50": float(own[own.arm == a].held50.mean()), "held80": float(own[own.arm == a].held80.mean())} for a in arms}}
    here = own[own.arm == "all"][["year", "code", "fy_end"]].drop_duplicates()
    for rule in ("rest", "share", "hier"):
        same = rules[rules.model == rule].merge(here, on=["year", "code", "fy_end"])
        if len(same):
            both = own[own.arm == "all"].merge(same, on=["year", "code", "fy_end"], suffixes=("", "_rule"))
            out[f"of_{rule}"] = interval((both.groupby("year").crps.mean() / both.groupby("year").crps_rule.mean()).tolist())
    if len(arms) < 2 or len(crps) < 2:
        return out
    slopes = [float(np.polyfit(size.loc[year], np.log(crps.loc[year]), 1)[0]) for year in crps.index]
    out["slope"], out["last_step"] = interval(slopes), interval((crps["all"] / crps[arms[-2]]).tolist())
    step = out["last_step"]
    out["more_companies"] = ("gain" if out["slope"]["high"] < 0 and step["mean"] <= 0.99 else
                             "no gain worth having" if step["low"] > 0.98 and step["high"] < 1.02 else "cannot tell")
    off = (held - 0.8).abs()
    closer = off[arms[0]] - off["all"]
    out["distance_from_80"] = {a: float(off[a].mean()) for a in arms}
    out["years_closer"] = int((closer > 0).sum())
    out["ranges"] = "more honest" if closer.mean() >= 0.02 and (closer > 0).sum() >= 5 else "not more honest"
    return out


def _industries(table: pd.DataFrame, model: str) -> dict[str, Any]:
    own = table[(table.run == "industries") & (table.model == model)]
    wide = own.pivot(index=["sector", "year", "code", "fy_end"], columns="arm", values="crps").dropna()
    if wide.empty:
        return {}
    ratio = (wide.groupby("sector").mean()).pipe(lambda m: m["without"] / m["with"])
    said = interval(ratio.tolist())
    held = own.groupby("arm").held80.mean()
    if said["low"] is None:
        word = "cannot tell"
    elif said["low"] > 1:
        word = "a small loss" if said["high"] < 1.02 else "loss"
    else:
        word = "no loss worth speaking of" if said["high"] < 1.02 else "cannot tell"
    return {"ratio": said, "company_years": len(wide), "industries": {str(k): float(v) for k, v in ratio.items()}, "held80": {str(k): float(v) for k, v in held.items()}, "word": word}


def _totals(years: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {"years": len(years), "ways": {}}
    if not years:
        return out
    cells = [cell for year in years for cell in year["industries"].values()]
    ways = [way for way in WAYS if all(way in year["variogram"] for year in years)]

    def industry(year: dict[str, Any], way: str) -> float:
        return float(np.mean([cell["ways"][way]["crps"] for cell in year["industries"].values()]))
    for way in ways:
        out["ways"][way] = {
            "variogram": interval([y["variogram"][way] / y["variogram"]["apart"] for y in years]), "industry_crps": interval([industry(y, way) / industry(y, "apart") for y in years]),
            "market_crps": interval([y["market"]["ways"][way]["crps"] / y["market"]["ways"]["apart"]["crps"] for y in years]),
            "market_crps_sum": float(sum(y["market"]["ways"][way]["crps"] for y in years) / sum(y["market"]["ways"]["apart"]["crps"] for y in years)),
            "company_crps": float(np.mean([y["company"][way] / y["company"]["apart"] for y in years])),
            "industry_held80": [int(sum(cell["ways"][way]["held80"] for cell in cells)), len(cells)], "market_held80": [int(sum(y["market"]["ways"][way]["held80"] for y in years)), len(years)],
            "market_width80": float(np.mean([y["market"]["ways"][way]["width80"] for y in years]))}
    tree = out["ways"]["tree"]
    out["shared_shocks"] = "better than apart" if tree["variogram"]["below"] >= 5 and tree["industry_crps"]["mean"] <= 1 else "not better than apart"
    return out


def results(table: pd.DataFrame, sums: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    fits = table[(table.model == "tree") & table.rhat.notna()].drop_duplicates(["run", "target", "year", "arm", "choice", "rhat"])
    for target in FIGURES:
        whole = {m: complete_years(table[table.target == target], m) for m in MODELS}
        shared = sorted(set.intersection(*(set(y) for y in whole.values())))
        own, rules = table[table.target == target], table[(table.target == target) & (table.run == "rule")]
        out[target] = {"walk": _walk(own) if (own.run == "walk").any() else None,
                       "sizes": {m: _sizes(own, rules, m, whole[m]) for m in MODELS} if (own.run == "sizes").any() else None,
                       "sizes_same_years": {m: _sizes(own, rules, m, shared)["arms"] for m in MODELS}, "same_years": shared,
                       "industries": {m: _industries(own, m) for m in MODELS} if (own.run == "industries").any() else None,
                       "totals": _totals([y for y in sums if y["target"] == target])}
    failed = fits[(fits.rhat > 1.05) | (fits.ess < 100)]
    out["fits"] = {"tree": len(fits), "worst_rhat": float(fits.rhat.max()), "smallest_ess": float(fits.ess.min()), "not_mixed": [f"{FIGURES[r['target']].lower()}, {r['run']}, fiscal {r['year']}" + (f", {r['arm']}" if r["arm"] == r["arm"] and r["arm"] else "") for r in failed.to_dict("records")]}
    return out


NEAR = 0.005


def choose(r: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """docs/SCALE.md, Part I, section 5: per figure the model with the lowest mean over years of CRPS over `hier`'s on hidden companies, with all others teaching;
    within 0.005 of it the simplest, in the order of MODELS; none if none is below 1."""
    out = {}
    for target in FIGURES:
        sizes = r[target]["sizes"]
        if len({tuple(sizes[m]["years"]) for m in MODELS}) != 1:
            raise ValueError("the three models were not scored on the same years: Part I does not say what then")
        score = {m: float(sizes[m]["of_hier"]["mean"]) for m in MODELS}
        below = [m for m in MODELS if score[m] < 1]
        out[target] = {"over_hier": score, "named": next((m for m in below if score[m] <= min(score.values()) + NEAR), None)}
    return out


def _of(v: dict[str, Any], digits: int = 3) -> str:
    return f"{v['mean']:.{digits}f}" + ("" if v["low"] is None else f" ({v['low']:.{digits}f} to {v['high']:.{digits}f})")


def _percent(x: float) -> str:
    return f"{100 * x:.0f}%"


def tables(r: dict[str, Any], label: str) -> str:
    out = ["# Models for the whole market: tables", "", label, "", "Made by `guidance/scale/study.py`; how to read them, and the bars, in `docs/SCALE.md`. CRPS: lower is better. In brackets 95% intervals over fiscal years "
           "(for a missing industry: over industries).", ""]
    for target, name in FIGURES.items():
        unit, cell = 100, r[target]
        if cell["walk"]:
            hier = "hier" in cell["walk"]["methods"]
            out += [f"## {name}: every method, {cell['walk']['n']} company-years", "", "| | CRPS × 100 | over the plain sum's, mean of years | " + ("over `hier`'s | years below `hier` | " if hier else "")
                    + "50% held | 80% held | lowest and highest year |", "|---|---:|---:|" + ("---:|---:|" if hier else "") + "---:|---:|---|"]
            for m, v in cell["walk"]["methods"].items():
                out.append(f"| `{m}` | {unit * v['crps']:.2f} | {v['of_rest']:.3f} | " + (f"{_of(v['of_hier'])} | {v['of_hier']['below']} of {v['of_hier']['units']} | " if hier else "")
                           + f"{_percent(v['held50'])} | {_percent(v['held80'])} | {_percent(v['held80_years'][0])} to {_percent(v['held80_years'][1])} |")
            out.append("")
        if cell["sizes"]:
            years = cell["same_years"]
            out += [f"## {name}: more training companies, forecasts of hidden ones", "", "Fiscal " + ", ".join(map(str, years)) + ": the years in which all three models forecast every hidden company at every size.", "",
                    "| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |", "|---|---:|---:|---:|---:|---:|"]
            for m, arms in cell["sizes_same_years"].items():
                out += [f"| `{m}` | {a['companies']:.0f} | {unit * a['crps']:.2f} | {_of(a['of_all'])} | {_percent(a['held50'])} | {_percent(a['held80'])} |" for a in arms.values()]
            out += ["", "Each model on all of its own complete years:", "", "| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | " + " | ".join(f"over `{n}`" for n in ("rest", "share", "hier") if f"of_{n}" in cell["sizes"]["tree"]) + " |",
                    "|---|---:|---:|---:|---|---|" + "---:|" * sum(f"of_{n}" in cell["sizes"]["tree"] for n in ("rest", "share", "hier"))]
            for m, v in cell["sizes"].items():
                if "slope" in v:
                    s = v["slope"]
                    out.append(f"| `{m}` | {len(v['years'])} | {100 * np.expm1(s['mean']):+.1f}% ({100 * np.expm1(s['low']):+.1f}% to {100 * np.expm1(s['high']):+.1f}%) | {_of(v['last_step'])} | {v['more_companies']} | {v['ranges']} | "
                               + " | ".join(_of(v[f"of_{n}"]) for n in ("rest", "share", "hier") if f"of_{n}" in v) + " |")
            out.append("")
        if cell["industries"] and cell["industries"]["tree"]:
            out += [f"## {name}: no company of the industry in training", "", "| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |", "|---|---:|---:|---:|---:|---:|---|"]
            out += [f"| `{m}` | {v['ratio']['units']} | {v['company_years']} | {_of(v['ratio'])} | {_percent(v['held80']['without'])} | {_percent(v['held80']['with'])} | {v['word']} |" for m, v in cell["industries"].items()]
            out.append("")
        if cell["totals"]["ways"]:
            t = cell["totals"]
            out += [f"## {name}: totals, {t['years']} years", "", f"Shared shocks of `tree`: {t['shared_shocks']}. Ratios to the same company forecasts drawn independently; in brackets the years below 1.", "",
                    "| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |", "|---|---:|---:|---:|---:|---:|---:|---:|"]
            for way, v in t["ways"].items():
                out.append(f"| `{way}` | {v['variogram']['mean']:.3f} ({v['variogram']['below']}) | {v['industry_crps']['mean']:.3f} ({v['industry_crps']['below']}) | {v['industry_held80'][0]} of {v['industry_held80'][1]} | "
                           f"{v['market_crps']['mean']:.3f} ({v['market_crps']['below']}) | {v['market_crps_sum']:.3f} | {v['market_held80'][0]} of {v['market_held80'][1]} | {100 * v['market_width80']:.1f} |")
            out.append("")
    f = r["fits"]
    out += ["## The sampler", "", f"{f['tree']} fits of `tree`. Worst R-hat {f['worst_rhat']:.3f}, smallest effective size {f['smallest_ess']:.0f}; {len(f['not_mixed'])} still outside the bars after a second, longer try"
            + (": " + "; ".join(f["not_mixed"][:12]) + (" and others" if len(f["not_mixed"]) > 12 else "") if f["not_mixed"] else "") + ".", ""]
    return "\n".join(out)
