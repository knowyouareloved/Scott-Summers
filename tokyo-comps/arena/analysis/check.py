"""The second program: rebuilds the workshop's and the record's numbers and shares no code with the packages that made them.

    python arena/analysis/check.py                      # everything there is: arena/out/real, arena/record
    python arena/analysis/check.py --workshop DIR       # another output directory of arena.study

numpy, scipy.stats and the standard library only; nothing of arena/, nowcast/, lab/ or pipeline/ is imported. Prints one
line per comparison with how many numbers agree, and exits 1 on the first kind that does not.

1. The filings (data/inyear/facts.csv, read here with csv): for every forecast of the workshop the year-to-date figure is the
   original half-year report's, its day the forecast's day, and the outcome the first annual report's.
2. The simple rules in the workshop's table are study 2's frozen forecasts.
3. Every score, share, coverage and interval over fiscal years in results.json; the rule that names the champions.
4. The record: the set, the forecasts (equal to the workshop table's open years), the past yearly means of the claims, the
   hashes, and the evidence by another formula (the integral over the spread done in closed form).
"""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import integrate, stats

ROOT = Path(__file__).resolve().parents[2]
Q = [f"q{k:02d}" for k in range(5, 100, 5)]
P = [k / 100 for k in range(5, 100, 5)]
METRIC = {"R": "revenue", "O": "operating_income"}
BASE = ("rw", "start", "rest", "carried", "share", "carry")
failed = []


def tell(what: str, good: int, of: int, note: str = "") -> None:
    print(f"{'ok ' if good == of and of else 'BAD'} {what}: {good} of {of}{note}")
    if good != of or not of:
        failed.append(what)


def close(a, b, tolerance=5e-5) -> bool:        # the workshop's table keeps seven figures, a ratio of two of its sums about five
    if a is None or b is None:
        return a is b
    return abs(a - b) <= tolerance * max(1.0, abs(a), abs(b))


def pinball(quantiles, truth) -> float:
    total = 0.0
    for p, q in zip(P, quantiles):
        total += p * (truth - q) if truth > q else (1 - p) * (q - truth)
    return 2 * total / len(P)


def rows_of(path: Path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as handle:
        yield from csv.DictReader(handle)


# ---------- the filings ----------

def filings(path: Path):
    """{(code, year end, period): (day, doc, {(metric, source, year end, period): value})} of the first original report of each."""
    docs = {}
    for r in rows_of(path):
        if r["basis"] != "ytd" or r["metric"] not in METRIC.values() or r["value"] == "":
            continue
        period = "FY" if r["doc_kind"] == "annual" else r["doc_period"]
        doc = docs.setdefault(r["doc_id"], {"key": (r["code"], r["doc_fiscal_year_end"], period), "day": r["filed_on"], "amended": r["amendment"] == "1",
                                            "standards": {}, "scopes": set(), "values": {}})
        doc["scopes"].add(r["scope"])
        doc["values"][(r["metric"], r["source"], r["fiscal_year_end"], r["period"], r["scope"], r["standard"])] = float(r["value"])
    first = {}
    for doc_id, doc in sorted(docs.items(), key=lambda item: (item[1]["day"], item[0])):
        if not doc["amended"]:
            first.setdefault(doc["key"], (doc_id, doc))
    return first


def figures(doc, metric, year_end, period):
    """Every value the report gives for one figure in its own scope, statement or table."""
    scope = "consolidated" if "consolidated" in doc["scopes"] else "nonconsolidated"
    return [v for (m, _, y, p, s, _), v in doc["values"].items() if (m, y, p, s) == (metric, year_end, period, scope)]


def check_filings(table, first) -> None:
    good = ytd = truth = n = 0
    seen = set()
    for r in table:
        key = (r["code"], r["fy_end"], r["target"])
        if r["entrant"] != "rest" or key in seen:
            continue
        seen.add(key)
        n += 1
        doc_id, half = first[(r["code"], r["fy_end"], "H1")]
        metric = METRIC[r["target"]]
        good += doc_id == r["doc_id"] and half["day"] == r["origin"]
        ytd += any(close(v, float(r["ytd"]), 1e-6) for v in figures(half, metric, r["fy_end"], "H1"))
        if r["truth"] == "":
            truth += 1
            continue
        _, annual = first[(r["code"], r["fy_end"], "FY")]
        wanted = [math.log(v) if r["target"] == "R" else v / float(r["scale"]) for v in figures(annual, metric, r["fy_end"], "FY") if r["target"] == "O" or v > 0]
        truth += annual["day"] == r["truth_filed_on"] and any(close(v, float(r["truth"]), 2e-6) for v in wanted)
    tell("forecast day and report", good, n)
    tell("year-to-date figure as filed", ytd, n)
    tell("outcome as first filed (or none shown)", truth, n)


def check_baselines(table, folds) -> None:
    theirs = {(r["entry"], r["code"], r["fy_end"], r["target"]): r for r in rows_of(folds) if r["point"] == "H1" and r["entry"] in BASE}
    good = n = 0
    for r in table:
        if r["entrant"] in BASE:
            n += 1
            other = theirs.get((r["entrant"], r["code"], r["fy_end"], r["target"]))
            good += other is not None and all(close(float(r[q]), float(other[q]), 2e-6) for q in Q)
    tell("simple rules equal study 2's frozen forecasts", good, n)


# ---------- the scores ----------

def yearly(cells):
    """[(cohort, value)] -> {cohort: mean}"""
    by = defaultdict(list)
    for year, value in cells:
        by[year].append(value)
    return {year: math.fsum(v) / len(v) for year, v in sorted(by.items())}


def interval(means):
    x = list(means.values())
    m = math.fsum(x) / len(x)
    half = stats.t.ppf(0.975, len(x) - 1) * math.sqrt(math.fsum((v - m) ** 2 for v in x) / (len(x) - 1) / len(x))
    return m - half, m + half


def check_scores(table, results) -> dict:
    loss = defaultdict(dict)
    cover = defaultdict(list)
    for r in table:
        if r["scored"] not in ("True", "1", "true") or r["truth"] == "":
            continue
        q, truth, year = [float(r[c]) for c in Q], float(r["truth"]), int(r["cohort"])
        loss[(r["target"], r["entrant"])][(year, r["code"], r["fy_end"])] = pinball(q, truth)
        cover[(r["target"], r["entrant"])].append((year, float(q[1] <= truth <= q[17])))
    good = n = 0
    champions = {}
    for target, cell in results["targets"].items():
        rest = loss[(target, "rest")]
        ratios = {}
        for name, said in cell["entries"].items():
            mine = loss[(target, name)]
            assert mine.keys() == rest.keys()
            by, base = yearly((k[0], v) for k, v in mine.items()), yearly((k[0], v) for k, v in rest.items())
            ratios[name] = math.fsum(by[y] / base[y] for y in by) / len(by)
            mean, total = math.fsum(mine.values()) / len(mine), math.fsum(rest.values()) / len(rest)
            held = cover[(target, name)]
            pairs = [(mean, said["crps"]), (1 - mean / total, said["skill"]), (ratios[name], said["mean_yearly_ratio"]),
                     (math.fsum(h for _, h in held) / len(held), said["cov80"])]
            pairs += [(v, said["cov80_by_year"][str(y)]) for y, v in yearly(held).items()]
            good += sum(close(a, b) for a, b in pairs)
            n += len(pairs)
        for name, against in cell["against"].items():
            for other, said in against.items():
                a, b = loss[(target, name)], loss[(target, other)]
                saved = yearly((k[0], b[k] - a[k]) for k in b)
                scale = math.fsum(yearly((k[0], v) for k, v in b.items()).values()) / len(saved)
                low, high = interval(saved)
                pairs = [(1 - math.fsum(a.values()) / math.fsum(b.values()), said["skill"]), (low / scale, said["year_interval_skill"][0]),
                         (high / scale, said["year_interval_skill"][1]), (float(sum(v > 0 for v in saved.values())), float(said["wins"]))]
                good += sum(close(x, y) for x, y in pairs)
                n += len(pairs)
        new = {name: v for name, v in ratios.items() if name not in BASE}
        within = [name for name, v in new.items() if v <= min(new.values()) + 0.001]
        champions[target] = cell["champion"]
        tell(f"champion for {METRIC[target]} is `{cell['champion']}`, lowest mean of yearly ratios ({new[cell['champion']]:.4f})", int(cell["champion"] in within), 1)
    tell("scores, shares, coverage and intervals of results.json", good, n)
    return {"loss": loss, "champions": champions}


def z_by_year(loss, target, entrant, reference):
    a, b = loss[(target, entrant)], loss[(target, reference)]
    return yearly((k[0], (b[k] - a[k]) / (b[k] + a[k])) for k in b)


# ---------- the record ----------

def evidence(years, past, thetas=(0.5, 1.0, 1.5, 2.0, 2.5), widen=1.25) -> float:
    """The same ratio with u = 1/spread integrated by quadrature, each likelihood written out from the normal density."""
    m = sum(past) / len(past)
    ss, df = widen ** 2 * sum((x - m) ** 2 for x in past), len(past) - 1
    top = math.sqrt(ss / df)

    def like(theta):
        def f(v):                               # v = top / spread
            u = v / top
            e = -0.5 * ss * u * u - 0.5 * sum((x * u - theta) ** 2 for x in years)
            return v ** (df + len(years) - 1) * math.exp(e)
        return integrate.quad(f, 0, 12, limit=500, points=[0.5, 1, 2, 4])[0]
    return sum(like(t) for t in thetas) / len(thetas) / like(0.0)


def check_record(record: Path, table, first, scores, folds) -> None:
    for folder in sorted(record.glob("20[0-9][0-9]")):
        lock = json.loads((folder / "lock.json").read_text(encoding="utf-8"))
        sums = dict(reversed(line.split("  ")) for line in (folder / "SHA256SUMS").read_text().splitlines())
        tell(f"{folder.name}: files equal their sums", sum(hashlib.sha256((folder / n).read_bytes()).hexdigest() == s for n, s in sums.items()), 2)
        named = lock["data"]
        tell(f"{folder.name}: frozen data as named in the lock", sum(hashlib.sha256((ROOT / n).read_bytes()).hexdigest() == s for n, s in named.items()), len(named))
        year, day = lock["fiscal_year"], lock["locked_on"]
        half = {k: v for k, v in first.items() if k[2] == "H1" and k[1] > f"{year}-04" and (k[0], k[1], "FY") not in first}
        inside = {(c, y) for c, y, _ in half if day < y <= f"{year + 1}-03-31"}
        mine = {(c["code"], c["fy_end"]) for c in lock["companies"] if c["set"] == "evidence"}
        tell(f"{folder.name}: the evidence set by the rule", len(inside & mine), len(inside | mine))
        rows = list(rows_of(folder / "forecasts.csv"))
        if year == 2026:
            source = {(r["entrant"], r["target"], r["code"], r["fy_end"]): r for r in table if r["truth"] == ""}
            tell(f"{folder.name}: locked forecasts equal the workshop run's",
                 sum(all(close(float(r[q]), float(source[(r["entrant"], r["target"], r["code"], r["fy_end"])][q]), 2e-6) for q in Q) for r in rows), len(rows))
            study2 = {(r["entry"], r["target"], r["code"], r["fy_end"]): r for r in rows_of(folds) if r["point"] == "H1" and r["entry"] in ("rest", "share")}
            simple = [r for r in rows if r["entrant"] in ("rest", "share")]
            tell(f"{folder.name}: `rest` and `share` equal study 2's file of 24 December",
                 sum(all(close(float(r[q]), float(study2[(r["entrant"], r["target"], r["code"], r["fy_end"])][q]), 2e-6) for q in Q) for r in simple), len(simple))
        for claim in lock["claims"]:
            loss = scores["loss"] if claim["id"] != "P1" else study2_loss(folds)
            again = z_by_year(loss, claim["target"], claim["entrant"], claim["reference"])
            tell(f"{folder.name}: past yearly means of {claim['id']} ({claim['entrant']} against {claim['reference']})",
                 sum(close(again.get(int(y)), v, 3e-6) for y, v in claim["past"].items()), len(again))


def study2_loss(folds):
    loss = defaultdict(dict)
    for r in rows_of(folds):
        if r["point"] == "H1" and r["scored"] == "True" and r["entry"] in BASE:
            loss[(r["target"], r["entry"])][(int(r["cohort"]), r["code"], r["fy_end"])] = pinball([float(r[c]) for c in Q], float(r["truth"]))
    return loss


def check_evidence(record: Path) -> None:
    """Of the program's evidence in the live file and in the rehearsal; and of the table in the protocol (power.json)."""
    good = n = 0
    for path in [*record.glob("live/results.json"), *record.glob("rehearsal/last-look/results.json")]:
        lock_dirs = [record / "rehearsal" / "lock"] if "rehearsal" in str(path) else sorted(record.glob("20[0-9][0-9]"))
        pasts = {(c["id"], c["entrant"]): list(c["past"].values()) for d in reversed(lock_dirs) for c in json.loads((d / "lock.json").read_text())["claims"]}
        for claim in json.loads(path.read_text(encoding="utf-8"))["claims"]:
            counted = []
            for year, step in zip([y for y in claim["years"] if y["counts"]], claim["trail"]):
                counted.append(year["mean_z"])
                past = pasts[(claim["id"], claim["entrant"])]
                good += close(evidence(counted, past), step["evidence"], 2e-4) and close(evidence([-x for x in counted], past), step["against"], 2e-4)
                n += 1
    power = json.loads((record / "power.json").read_text())
    past, centre = list(power["past"]["mean_z_by_year"].values()), power["past"]["mean_of_years"]
    for t, said in enumerate(power["if_the_past_repeats"], 1):
        good += abs(evidence([centre] * t, past) / said - 1) < 0.01
        n += 1
    tell("evidence by another formula", good, n)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--workshop", type=Path, default=ROOT / "arena" / "out" / "real")
    parser.add_argument("--record", type=Path, default=ROOT / "arena" / "record")
    args = parser.parse_args()
    folds, first = ROOT / "nowcast" / "out" / "real" / "folds.csv.gz", filings(ROOT / "data" / "inyear" / "facts.csv")
    if (args.workshop / "folds.csv.gz").exists():
        table = list(rows_of(args.workshop / "folds.csv.gz"))
        check_filings(table, first)
        check_baselines(table, folds)
        scores = check_scores(table, json.loads((args.workshop / "results.json").read_text(encoding="utf-8")))
        check_record(args.record, table, first, scores, folds)
    else:
        print(f"--  no workshop output in {args.workshop}")
    check_evidence(args.record)
    print("FAILED: " + "; ".join(failed) if failed else "everything agrees")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
