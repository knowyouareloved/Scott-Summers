"""What one fiscal year can show about the companies' own numbers, measured before any of them was read.

    python -m guidance.power            # writes guidance/record/power.json and power.md (under a minute)
    python -m guidance.power --check    # exit 1 unless the committed files are what this gives

Real: the misses of the plain sum and of the locked models' middles, with their industries and years, from the arena's published workshop
table (arena/out/real/folds.csv.gz, fiscal 2019 to 2025). GUESSED: everything about the companies' own numbers, namely

    ratio     the model's typical miss divided by the company's (1.6: the company misses by 1/1.6 of what the model misses by)
    caution   how far the company's numbers sit below the truth, in typical misses of the model; below zero: above it, still optimistic
    shock     how much all companies' numbers of a year, and all of an industry, are off together, in the same unit
    AGREE     how alike company and model miss (correlation 0.45), before caution and shock are added

A company's simulated miss is built from the real miss of its model in that year and the scaled miss of another company-year, so the
tails are real ones. The verdict is guidance.compare's; a test holds the fast version here and that one together.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

from . import compare, config

ROOT = Path(__file__).resolve().parents[1]
FOLDS = ROOT / "arena" / "out" / "real" / "folds.csv.gz"
OUT = ROOT / "guidance" / "record"
SEED = 20261227
STUDIES = 1000                      # per past year and row
AGREE = 0.45
RATIOS = (0.8, 1.0, 1.25, 1.6, 2.0)
WORLDS = (("fair", 0.0, 0.3), ("cautious", 0.5, 0.3), ("cautious, wild year", 0.5, 0.6), ("optimistic", -0.5, 0.3))
SIZES = (119, 102, 60, 45, 30)
FEW = 10                             # industries that are left when the companies one can read are not spread over all of them


def table(target: str, model: str) -> pd.DataFrame:
    """One row per past company-year: the misses (forecast - outcome) of the model's middle and the plain sum, the model's 80% range."""
    t = pd.read_csv(FOLDS, dtype={"code": str}, low_memory=False)
    t = t[(t.point == "H1") & (t.target == target) & t.scored & t.truth.notna()]
    key = ["cohort", "sector", "code"]
    middle = t.pivot(index=key, columns="entrant", values="q50")
    own = t[t.entrant == model].set_index(key)
    out = pd.DataFrame({"model": middle[model] - own.truth, "rest": middle["rest"] - own.truth, "share": middle["share"] - own.truth,
                        "width": own.q90 - own.q10}).dropna()
    return out[out.width > 0].reset_index()


def past_means(entrant: str = "share", reference: str = "rest") -> list[float]:
    """Yearly means of z on point errors, revenue: what config.BORROWED holds."""
    t = table("R", "hier")
    score = pd.Series(compare.z(t[entrant].abs().to_numpy(), t[reference].abs().to_numpy()))
    return [round(float(v), 6) for v in score.groupby(t.cohort).mean()]


def many_verdicts(a: np.ndarray, b: np.ndarray, used: np.ndarray, industries: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(mean z, A closer, B closer) per simulated study: misses (studies, companies), `used` says who was scored."""
    score = np.where(used, compare.z(a, b), 0.0)
    n = used.sum(1)
    mean = score.sum(1) / n
    _, at = np.unique(industries, return_inverse=True)
    member = np.eye(int(at.max()) + 1)[at]
    sums = np.where(used, score - mean[:, None], 0.0) @ member
    g = (used.astype(float) @ member > 0).sum(1)
    error = np.sqrt((sums ** 2).sum(1) * g / (g - 1)) / n
    half = stats.t.ppf(1 - config.LEVEL / 2, g - 1) * error
    ahead = np.where(used, b - a, 0.0).sum(1)
    return mean, (mean - half > 0) & (ahead > 0), (mean + half < 0) & (ahead < 0)


def one_row(t: pd.DataFrame, n: int, ratio: float, caution: float, shock: float, rng: np.random.Generator, studies: int,
            few: int | None = None) -> dict[str, float]:
    unit = (t.model / t.width).to_numpy()
    typical = float(np.median(np.abs(unit)))
    found: dict[str, list[np.ndarray]] = {}
    for _, year in t.groupby("cohort"):
        u, width, industries = (year.model / year.width).to_numpy(), year.width.to_numpy(), year.sector.to_numpy()
        m = len(year)
        _, at = np.unique(industries, return_inverse=True)
        lot = rng.random((studies, m))
        if few is not None:             # the companies come from `few` industries drawn at random, as many as those hold, n at most
            lot += rng.random((studies, int(at.max()) + 1)).argsort(1).argsort(1)[:, at] >= few
        used = (lot.argsort(1).argsort(1) < min(n, m)) & (lot < 1)
        other = AGREE * u + np.sqrt(1 - AGREE ** 2) * rng.choice(unit, (studies, m))
        other *= np.abs(u).mean() / np.abs(other).mean() / ratio
        together = rng.normal(0, shock, (studies, 1)) + rng.normal(0, shock, (studies, at.max() + 1))[:, at]
        company = (other + typical * (together - caution)) * width
        model, rest = year.model.to_numpy(), year.rest.to_numpy()
        for name, a, b in (("company, plain sum", company, rest), ("company, model", company, model),
                           ("half and half, company", (company + model) / 2, company)):
            found.setdefault(name, []).append(np.stack(many_verdicts(np.abs(a), np.broadcast_to(np.abs(b), company.shape), used, industries)))
    return {f"{name}: {what}": round(float(np.concatenate(parts, axis=1)[k].mean()), 3)
            for name, parts in found.items() for k, what in enumerate(("z", "closer", "other way"))}


def false_alarms_few(t: pd.DataFrame, rng: np.random.Generator, studies: int) -> list[dict[str, float]]:
    """The claim that is made, nothing to find, with few companies in few industries of the same size: how often "closer"."""
    score = pd.Series(compare.z(t.share.abs().to_numpy(), t.rest.abs().to_numpy()))
    pool = (score - score.groupby([t.cohort, t.sector]).transform("mean")).to_numpy()
    rows = []
    for n, g in ((60, 15), (45, 15), (45, FEW), (40, FEW), (30, FEW), (30, 6)):
        at = np.arange(n) % g
        x = rng.choice(pool, (studies, n)) + rng.normal(0, 0.08, (studies, g))[:, at]
        mean = x.mean(1)
        error = np.sqrt((((x - mean[:, None]) @ np.eye(g)[at]) ** 2).sum(1) * g / (g - 1)) / n
        rows.append({"n": n, "industries": g, "closer": round(float((mean / error > stats.t.ppf(1 - config.LEVEL / 2, g - 1)).mean()), 3)})
    return rows


def false_alarms(t: pd.DataFrame, rng: np.random.Generator, studies: int) -> list[dict[str, float]]:
    """Nothing to find: z around zero with the companies' real scatter, an industry's 0.08 and a year's common luck. How often "closer"."""
    last = t[t.cohort == t.cohort.max()]
    _, at = np.unique(last.sector.to_numpy(), return_inverse=True)
    score = pd.Series(compare.z(t.share.abs().to_numpy(), t.rest.abs().to_numpy()))
    pool = (score - score.groupby([t.cohort, t.sector]).transform("mean")).to_numpy()
    rows = []
    for luck in (0.0, 0.03, 0.07, 0.14):
        x = rng.choice(pool, (studies, len(at))) + rng.normal(0, 0.08, (studies, at.max() + 1))[:, at] + rng.normal(0, luck, (studies, 1))
        mean = x.mean(1)
        alone = mean / (x.std(1, ddof=1) / np.sqrt(len(at)))
        g = int(at.max()) + 1
        error = np.sqrt((((x - mean[:, None]) @ np.eye(g)[at]) ** 2).sum(1) * g / (g - 1)) / len(at)
        rows.append({"luck": luck, "industries as clusters": round(float((mean / error > stats.t.ppf(1 - config.LEVEL / 2, g - 1)).mean()), 3),
                     "companies counted singly": round(float((alone > stats.norm.ppf(1 - config.LEVEL / 2)).mean()), 3)})
    return rows


def build(studies: int = STUDIES) -> dict[str, object]:
    rows, stream = [], 0
    for target, sizes in (("R", SIZES), ("O", (112, 60, 45))):
        t = table(target, config.PARTNER[target])
        for n in sizes:
            for ratio in RATIOS:
                for world, caution, shock in WORLDS:
                    stream += 1
                    rows.append({"target": target, "n": n, "ratio": ratio, "world": world,
                                 **one_row(t, n, ratio, caution, shock, np.random.default_rng([SEED, stream]), studies)})
    narrow, t = [], table("R", config.PARTNER["R"])
    for n in (45, 30):
        for ratio in (1.0, 1.6):
            for world, caution, shock in WORLDS:
                stream += 1
                narrow.append({"n": n, "industries": FEW, "ratio": ratio, "world": world,
                               **one_row(t, n, ratio, caution, shock, np.random.default_rng([SEED, stream]), studies, FEW)})
    evidence = {f"{x:.1f}": [round(compare.over_years([x] * k)[0], 1) for k in range(1, 7)] for x in (0.1, 0.2, 0.3, 0.4)}
    return {"schema": "tokyo-comps/guidance-power@1", "simulated": True, "seed": SEED, "studies_per_past_year": studies, "agree": AGREE,
            "level": config.LEVEL, "borrowed": past_means(), "false_alarms": false_alarms(table("R", "hier"), np.random.default_rng([SEED, 0]), 20 * studies),
            "false_alarms_few": false_alarms_few(table("R", "hier"), np.random.default_rng([SEED, 9999]), 20 * studies), "rows": rows, "rows_few_industries": narrow,
            "evidence_if_every_year_shows": evidence}


def markdown(result: dict[str, object]) -> str:
    pct = lambda v: f"{100 * v:.0f}%"                                                               # noqa: E731
    rows: list[dict[str, float]] = result["rows"]                                                   # type: ignore[assignment]
    lines = ["# What one fiscal year can show about the companies' own numbers (simulation)", "",
             "**Everything about the companies' numbers in here is a guess, made before any was read.** The misses of the plain sum and the models are real",
             f"(workshop years 2019 to 2025). {result['studies_per_past_year']} studies per past year and row, seed {result['seed']}.",
             "Ratio: the model's typical miss divided by the company's. Cautious: the company's number half a typical miss too low; optimistic: as much too high. Wild year: twice the common shock.",
             "Each cell: verdict for the first side / for the second; what is missing to 100% ends \"cannot tell\".", ""]
    for target, title in (("R", "Revenue (model: `hier`)"), ("O", "Operating profit (model: `pool`)")):
        lines += [f"## {title}", "", "| Scored | Ratio | World | Company against plain sum | Company against model | Half and half against company |", "|---:|---:|---|---:|---:|---:|"]
        for r in (r for r in rows if r["target"] == target):
            cells = [f"{pct(r[f'{name}: closer'])} / {pct(r[f'{name}: other way'])}"
                     for name in ("company, plain sum", "company, model", "half and half, company")]
            lines.append(f"| {r['n']} | {r['ratio']} | {r['world']} | " + " | ".join(cells) + " |")
        lines.append("")
    lines += [f"## Revenue, when the readable companies come from {FEW} industries only", "", "| Scored, at most | Ratio | World | Company against plain sum | Company against model |",
              "|---:|---:|---|---:|---:|"]
    for r in result["rows_few_industries"]:                                                         # type: ignore[attr-defined]
        cells = [f"{pct(r[f'{name}: closer'])} / {pct(r[f'{name}: other way'])}" for name in ("company, plain sum", "company, model")]
        lines.append(f"| {r['n']} | {r['ratio']} | {r['world']} | " + " | ".join(cells) + " |")
    lines += ["", "## Nothing to find: how often the test says \"closer\" (2.5% is right)", "",
              "| Common luck of a year, sd of mean z | Industries as clusters (used) | Companies counted singly (not used) |", "|---:|---:|---:|"]
    for f in result["false_alarms"]:                                                                # type: ignore[attr-defined]
        lines.append(f"| {f['luck']:.2f} | {100 * f['industries as clusters']:.1f}% | {100 * f['companies counted singly']:.1f}% |")
    lines += ["", "With few companies, the claim that is made: " + ", ".join(
        f"{100 * f['closer']:.1f}% for {f['n']} in {f['industries']} industries" for f in result["false_alarms_few"]) + "."]             # type: ignore[attr-defined]
    lines += ["", "The first row of the table is the claim that is made, \"closer in this fiscal year\". The others show the same test read as \"closer as a rule\": wrong.", "",
              "## \"Closer as a rule\": evidence after 1 to 6 years (20 is needed), with the borrowed scatter", "", "| Every year shows a mean z of | 1 | 2 | 3 | 4 | 5 | 6 |",
              "|---:|" + "---:|" * 6]
    for x, values in result["evidence_if_every_year_shows"].items():                                # type: ignore[attr-defined]
        lines.append(f"| {x} | " + " | ".join(f"{v:.1f}" for v in values) + " |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    result = build()
    files = {"power.json": json.dumps(result, separators=(",", ":")) + "\n", "power.md": markdown(result)}
    if args.check:
        wrong = [name for name, text in files.items() if not (OUT / name).exists() or (OUT / name).read_text(encoding="utf-8") != text]
        print("differs: " + ", ".join(wrong) if wrong else "the committed files are what this gives", file=sys.stderr)
        return 1 if wrong else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        (OUT / name).write_text(text, encoding="utf-8", newline="\n")
    print(files["power.md"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
