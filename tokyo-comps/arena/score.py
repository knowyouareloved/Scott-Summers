"""The record's program: reads new annual reports, scores the locked forecasts and nothing else.

    python -m arena.score                     # score what has arrived -> arena/record/live/ (its last line is for people)
    python -m arena.score --check             # exit 1 unless the committed live files are what the committed data give
    python -m arena.score --lock              # ONCE a year: arena/out/entries -> arena/record/<fiscal year>/
    python -m arena.score --rehearse 2025     # fiscal 2025 treated as if it lay ahead -> arena/record/rehearsal/

docs/ARENA.md, Part I, is the rule; this is the rule carried out. No clock is read when scoring: a year is closed when
EDINET's lists have been read beyond its closing day, and a report counts if it was filed by that day, so it does not
matter when the program is run. It needs no key and no network. A forecast that is not in a lock, or a lock that was altered,
stops it.

Files in arena/record/live/ (the only folder scoring writes):

    outcomes.csv    one row per company-year and target of the locks: waiting, scored or left out with the reason, and the figure with its document
    results.json    per lock: every entrant's scores so far; per claim: year by year, the evidence, the verdict
    page.json       what the page reads: the forecasts in whole yen, the outcomes, the claims (schema tokyo-comps/arena-page@1)
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import math
import shutil
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import numpy as np
import pandas as pd

from lab.facts import consecutive
from nowcast import panel as inyear
from nowcast.backtest import _stated
from nowcast.panel import FY, OPERATING_INCOME, REVENUE, Document, Panel, cohort

from . import locking, sequential as sq
from .locking import LEVELS, RECORD, ROOT, TARGETS, Lock, LockError

LIVE = RECORD / "live"
REHEARSAL = RECORD / "rehearsal"
MIN_SCORED = 60                         # company-years below which a closed year does not count for a claim (section 5)
RESTATED_BY = 0.01
FILES = ("outcomes.csv", "results.json", "page.json")
OUTCOME_COLUMNS = ("fiscal_year", "code", "fy_end", "target", "set", "status", "reason", "value", "filed_on", "doc_id", "restates_last_year")
WAITING, SCORED, LEFT_OUT = "waiting", "scored", "left_out"


@dataclass(frozen=True)
class Outcome:
    company: Mapping[str, Any]
    target: str
    status: str
    reason: str = ""
    value: float | None = None          # yen
    filed_on: str = ""
    doc_id: str = ""
    restates: bool = False


# ---------- outcomes ----------

def outcome(panel: Panel, company: Mapping[str, Any], target: str, closes: dt.date, read_until: dt.date) -> Outcome:
    """What the first annual report for the year says, or why there is nothing to score (docs/ARENA.md, section 5)."""
    fy_end, made = dt.date.fromisoformat(company["fy_end"]), dt.date.fromisoformat(company["made"])
    annual = [d for d in panel.view(company["code"]).documents if d.period == FY and not d.amendment and made < d.filed_on <= closes]
    report = next((d for d in annual if d.fiscal_year_end == fy_end), None)
    if report is None:
        other = next((d for d in annual if d.fiscal_year_end > made and d.fiscal_year_end != fy_end), None)
        if other is not None:
            return Outcome(company, target, LEFT_OUT, "year_end_moved", None, other.filed_on.isoformat(), other.doc_id)
        return Outcome(company, target, LEFT_OUT, "no_report_by_close") if read_until > closes else Outcome(company, target, WAITING)
    left = lambda why: Outcome(company, target, LEFT_OUT, why, None, report.filed_on.isoformat(), report.doc_id)     # noqa: E731
    metric = REVENUE if target == "R" else OPERATING_INCOME
    sources = (company["source"],) if target == "R" else ("statement", "summary")
    if report.scope() != company["scope"]:
        return left("scope_changed")
    if any("irregular_period" in fact.flags or (fact.months is not None and fact.months != 12)
           for key, fact in report.values.items() if key[0] == fy_end and key[1] == FY):
        return left("year_end_moved")
    stated = _stated(report, fy_end, metric, sources)
    if stated is None or (target == "R" and not stated[0] > 0):
        return left("not_comparable")
    if stated[2] != company["standard"]:
        return left("standard_changed")
    return Outcome(company, target, SCORED, "", stated[0], report.filed_on.isoformat(), report.doc_id,
                   _restates(report, fy_end, metric, sources, company[target]["last_year"]))


def _restates(report: Document, fy_end: dt.date, metric: str, sources: Sequence[str], used: float) -> bool:
    """Whether the annual report prints last year's figure more than 1% away from the one the forecasts were made with."""
    for source in sources:
        for year_end in sorted({key[0] for key in report.values}, reverse=True):
            found = report.get(year_end, FY, metric, source) if consecutive(year_end, fy_end) else None
            if found is not None:
                return abs(found[0].value - used) > RESTATED_BY * abs(used)
    return False


def scaled(value: float, target: str, scale: float) -> float:
    return math.log(value) if target == "R" else value / scale


# ---------- scores ----------

def score(lock: Lock, outcomes: Sequence[Outcome]) -> pd.DataFrame:
    """One row per locked forecast whose outcome is there."""
    found = {(o.company["code"], o.company["fy_end"], o.target): o for o in outcomes if o.status == SCORED}
    rows = []
    for row in lock.rows:
        o = found.get((row["code"], row["fy_end"], row["target"]))
        if o is None or o.value is None:
            continue
        truth = scaled(o.value, row["target"], row["scale"])
        q = row["q"]
        rows.append({"target": row["target"], "entrant": row["entrant"], "code": row["code"], "fy_end": row["fy_end"], "set": o.company["set"],
                     "restates": o.restates, "crps": float(sq.crps(q[None, :], LEVELS, np.array([truth]))[0]),
                     "inside80": bool(q[1] <= truth <= q[17]), "above_middle": bool(truth > q[9])})
    return pd.DataFrame(rows, columns=["target", "entrant", "code", "fy_end", "set", "restates", "crps", "inside80", "above_middle"])


def _round(value: float | None, digits: int = 8) -> float | None:
    return None if value is None else round(float(value), digits)


def entrant_table(scores: pd.DataFrame, lock: Lock) -> list[dict[str, Any]]:
    out = []
    for target in TARGETS:
        for entrant in lock.meta["entrants"]:
            part = scores[(scores.target == target) & (scores.entrant == entrant["id"]) & (scores.set == "evidence")]
            n = len(part)
            out.append({"target": target, "entrant": entrant["id"], "n": n, "crps": _round(part.crps.mean()) if n else None,
                        "inside80": int(part.inside80.sum()) if n else None, "above_middle": int(part.above_middle.sum()) if n else None})
    return out


def pairs(scores: pd.DataFrame, claim: Mapping[str, Any]) -> pd.DataFrame:
    """The companies of the evidence on which both sides of a claim were scored: crps of each and z."""
    part = scores[(scores.target == claim["target"]) & (scores.set == "evidence")]
    wide = part[part.entrant.isin([claim["entrant"], claim["reference"]])].pivot(index=["code", "fy_end"], columns="entrant", values="crps")
    wide = wide.reindex(columns=[claim["entrant"], claim["reference"]]).dropna()
    mine, theirs = wide[claim["entrant"]].to_numpy(dtype=float), wide[claim["reference"]].to_numpy(dtype=float)
    kept = part.drop_duplicates(["code", "fy_end"]).set_index(["code", "fy_end"]).restates.reindex(wide.index).to_numpy()
    return pd.DataFrame({"mine": mine, "theirs": theirs, "z": sq.relative_score(mine, theirs), "restates": kept.astype(bool)})


def claim_year(lock: Lock, claim: Mapping[str, Any], scores: pd.DataFrame, closed: bool) -> dict[str, Any]:
    p = pairs(scores, claim)
    clean = p[~p.restates]
    n = len(p)
    locked = sum(c["set"] == "evidence" and c[claim["target"]] is not None for c in lock.meta["companies"])
    return {"fiscal_year": lock.year, "n_locked": locked, "n_scored": n, "closed": closed, "counts": bool(closed and n >= MIN_SCORED),
            "ahead": int((p.z > 0).sum()) if n else None, "mean_z": _round(p.z.mean()) if n else None,
            "crps_entrant": _round(p.mine.mean()) if n else None, "crps_reference": _round(p.theirs.mean()) if n else None,
            "without_restated": {"n": len(clean), "mean_z": _round(clean.z.mean())} if n and len(clean) else None}


def judge(claim: Mapping[str, Any], years: Sequence[Mapping[str, Any]], opened: int | None) -> dict[str, Any]:
    """The verdict of one claim from its years, in order (docs/ARENA.md, section 6). `opened`: the fiscal year from which it
    may be judged at all (0 for a claim that waits for none), None while the claim before it is not shown."""
    past = list(claim["past"].values())
    counted, trail, state, since = [], [], "open", None
    if not any(y["n_scored"] for y in years):
        state = "no_outcome"
    for year in years:
        if not year["counts"]:
            continue
        counted.append(year)
        means = [float(y["mean_z"]) for y in counted]
        n = sum(int(y["n_scored"]) for y in counted)
        lead = sum((float(y["crps_reference"]) - float(y["crps_entrant"])) * int(y["n_scored"]) for y in counted) / n
        ahead, behind = sq.evidence(means, past), sq.evidence_against(means, past)
        trail.append({"fiscal_year": year["fiscal_year"], "evidence": round(ahead, 4), "against": round(behind, 4), "crps_saved": _round(lead)})
        if opened is None or year["fiscal_year"] < opened:
            continue
        if state == "open" and ahead >= claim["needed"] and lead > 0:
            state, since = "shown", year["fiscal_year"]
        elif state == "open" and behind >= claim["needed"] and lead < 0:
            state, since = "other_way", year["fiscal_year"]
    return {**{k: claim[k] for k in ("id", "target", "entrant", "reference", "needed", "after")}, "state": state, "since": since,
            "evidence": trail[-1]["evidence"] if trail else None, "against": trail[-1]["against"] if trail else None,
            "trail": trail, "years": list(years)}


def claims_over_years(per_lock: Sequence[tuple[Lock, pd.DataFrame, bool]]) -> list[dict[str, Any]]:
    """Every claim followed through the locks. A claim whose entrant changed version is another claim and starts again."""
    order: list[tuple[str, str, str]] = []
    years: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    first: dict[tuple[str, str, str], Mapping[str, Any]] = {}
    for lock, scores, closed in per_lock:
        version = {e["id"]: e["version"] for e in lock.meta["entrants"]}
        for claim in lock.meta["claims"]:
            key = (claim["id"], claim["entrant"], version[claim["entrant"]])
            if key not in years:
                order.append(key)
                years[key], first[key] = [], claim          # the past scatter of the first lock stays the claim's
            years[key].append(claim_year(lock, claim, scores, closed))
    shown: dict[str, int] = {}
    out = []
    for key in order:
        claim = first[key]
        judged = judge(claim, years[key], 0 if claim["after"] is None else shown.get(claim["after"]))
        if judged["state"] == "shown":
            shown[claim["id"]] = judged["since"]
        out.append(judged)
    return out


# ---------- the files ----------

def _yen(value: float, target: str, scale: float) -> int:
    """A forecast in yen to six significant figures: more would be invented, and would not compress."""
    yen = math.exp(value) if target == "R" else value * scale
    return int(float(f"{yen:.5e}"))


def page(lock: Lock, outcomes: Sequence[Outcome], results: Mapping[str, Any], read_until: dt.date) -> dict[str, Any]:
    by = {(o.company["code"], o.target): o for o in outcomes}
    forecasts: dict[tuple[str, str], dict[str, list[int]]] = {}
    for row in lock.rows:
        forecasts.setdefault((row["code"], row["target"]), {})[row["entrant"]] = [_yen(float(row["q"][k]), row["target"], row["scale"]) for k in (1, 9, 17)]
    companies: dict[str, Any] = {}
    for c in lock.meta["companies"]:
        entry: dict[str, Any] = {"fy_end": c["fy_end"], "made": c["made"], "doc_id": c["doc_id"], "due": c["due"], "set": c["set"], "why": c["why"]}
        for target, name in TARGETS.items():
            if c[target] is None:
                entry[name] = None
                continue
            o = by[(c["code"], target)]
            entry[name] = {"ytd": int(c[target]["ytd"]), "last_year": int(c[target]["last_year"]), "entrants": forecasts.get((c["code"], target), {}),
                           "status": o.status, "why": o.reason or None,
                           "outcome": None if o.value is None else {"value": int(o.value), "filed": o.filed_on, "doc_id": o.doc_id}}
        companies[c["code"]] = entry
    names = ("id", "version", "kind", "name_en", "name_ja", "what_en", "what_ja", "targets", "champion_of")
    return {"schema": "tokyo-comps/arena-page@1", "rehearsal": lock.meta["rehearsal"], "fiscal_year": lock.year, "locked_on": lock.meta["locked_on"],
            "panel_day": lock.meta["panel_day"], "read_until": read_until.isoformat(), "closes": lock.meta["closes"], "level": lock.meta["level"],
            "due_basis": "statutory_three_months", "lock": f"arena/record/{lock.folder.name}/lock.json", "forecasts_sha256": lock.meta["forecasts_sha256"],
            "protocol_sha256": lock.meta["protocol"]["sha256"], "entrants": [{k: e[k] for k in names if k in e} for e in lock.meta["entrants"]],
            "claims": results["claims"], "coverage": [{k: row[k] for k in ("target", "entrant", "n", "inside80")} for row in results["locks"][-1]["entrants"]],
            "scorer_repaired": results["scorer_differs_from_lock"], "companies": companies}


def sentence(results: Mapping[str, Any]) -> str:
    """The last line printed: what a person needs to know."""
    last = results["locks"][-1]
    head = "REHEARSAL on a year already known. " if last["rehearsal"] else ""
    day = dt.date.fromisoformat(results["read_until"])
    until = f"EDINET read until {day.day} {day:%B %Y}"
    p1 = next(c for c in results["claims"] if c["id"] == "P1")
    year = p1["years"][-1]
    outside = last["outcomes"]["outside"][SCORED]
    if not year["n_scored"]:
        extra = f" ({outside} arrived for companies outside the evidence)" if outside else ""
        return f"{head}No outcome yet: 0 of {year['n_locked']} companies have filed their annual report for fiscal {year['fiscal_year']}{extra}; {until}."
    counted = [y for y in p1["years"] if y["counts"]]
    evidence = (f"Evidence {p1['evidence']:.1f} of {p1['needed']:.0f} needed after {len(counted)} closed year{'s' if len(counted) != 1 else ''}: {p1['state'].replace('_', ' ')}."
                if counted else f"Nothing is decided before the year closes on {last['closes']}.")
    return (f"{head}Fiscal {year['fiscal_year']}, revenue: {year['n_scored']} of {year['n_locked']} outcomes; own share was closer than the plain sum for "
            f"{year['ahead']}, mean CRPS {year['crps_entrant']:.4f} against {year['crps_reference']:.4f}. {evidence} {until[0].upper() + until[1:]}.")


def build(locks: Sequence[Lock], panel: Panel, read_until: dt.date, repaired: Sequence[str] = ()) -> dict[str, str]:
    """{file name: text} of everything scoring writes."""
    per_lock, summaries, lines, latest = [], [], [], []
    for lock in locks:
        outcomes = [outcome(panel, c, target, lock.closes, read_until) for c in lock.meta["companies"] for target in TARGETS if c[target] is not None]
        scores, closed = score(lock, outcomes), read_until > lock.closes
        per_lock.append((lock, scores, closed))
        counts = {s: {status: sum(o.target == "R" and o.company["set"] == s and o.status == status for o in outcomes)
                      for status in (WAITING, SCORED, LEFT_OUT)} for s in ("evidence", "outside")}
        summaries.append({"fiscal_year": lock.year, "rehearsal": lock.meta["rehearsal"], "locked_on": lock.meta["locked_on"], "closes": lock.meta["closes"],
                          "closed": closed, "forecasts_sha256": lock.meta["forecasts_sha256"], "outcomes": counts, "entrants": entrant_table(scores, lock),
                          "left_out": [{"code": o.company["code"], "target": o.target, "reason": o.reason} for o in outcomes if o.status == LEFT_OUT]})
        lines += [",".join(str(v) for v in (lock.year, o.company["code"], o.company["fy_end"], o.target, o.company["set"], o.status, o.reason,
                                            "" if o.value is None else int(o.value), o.filed_on, o.doc_id, int(o.restates) if o.status == SCORED else ""))
                  for o in outcomes]
        latest = outcomes
    results = {"schema": "tokyo-comps/arena-results@1", "read_until": read_until.isoformat(), "scorer_differs_from_lock": list(repaired),
               "claims": claims_over_years(per_lock), "locks": summaries}
    results["sentence"] = sentence(results)
    return {"outcomes.csv": ",".join(OUTCOME_COLUMNS) + "\n" + "".join(line + "\n" for line in lines),
            "results.json": json.dumps(results, ensure_ascii=False, indent=1) + "\n",
            "page.json": json.dumps(page(locks[-1], latest, results, read_until), ensure_ascii=False, separators=(",", ":")) + "\n"}


# ---------- the data as it stands ----------

def read_until(data: Path = ROOT / "data") -> dt.date:
    """The last day up to which EDINET's lists were read for annual reports without a gap since the frozen panel."""
    ranges = json.loads((data / "history" / "filings.json").read_text(encoding="utf-8"))["scanned"]
    until = dt.date.fromisoformat(ranges[-1][1])
    live = data / "live" / "history" / "filings.json"
    if live.exists():
        for first, last in json.loads(live.read_text(encoding="utf-8"))["scanned"]:
            if dt.date.fromisoformat(first) <= until + dt.timedelta(days=1):
                until = max(until, dt.date.fromisoformat(last))
    return until


def whole_panel() -> Panel:
    """The frozen in-year panel with everything filed since (pipeline.extend), read by study 2's own reader."""
    from pipeline import extend
    with tempfile.TemporaryDirectory() as scratch:
        extend.write_whole(Path(scratch))
        return inyear.read(Path(scratch) / "inyear")


def locks_on_file(record: Path = RECORD) -> list[Lock]:
    return [locking.read(folder) for folder in sorted(record.glob("20[0-9][0-9]")) if folder.is_dir()]


# ---------- locking ----------

def workshop_pasts(table: pd.DataFrame, champions: Mapping[str, str | None], name: str = "entrant") -> dict[str, dict[str, float]]:
    """{claim: {fiscal year: mean z}} from a table of past forecasts with their outcomes; the CRPS is taken here, not read."""
    table = table.assign(crps=sq.crps(table[list(locking.QCOLS)].to_numpy(dtype=float), LEVELS, table.truth.to_numpy(dtype=float)))
    out = {}
    for claim, target, reference, _, _ in locking.CLAIMS:
        entrant = locking.P1_ENTRANT if claim == "P1" else champions.get(target)
        if entrant is None:
            continue
        part = table[(table.target == target) & table[name].isin([entrant, reference])]
        wide = part.pivot(index=["cohort", "code"], columns=name, values="crps").dropna()
        out[claim] = locking.yearly_means(zip(wide.index.get_level_values(0), wide[entrant], wide[reference]))
    return out


def study2_table(cohorts: Sequence[int]) -> pd.DataFrame:
    """Study 2's scored half-year forecasts of the given fiscal years, from its frozen output."""
    from nowcast.study import read_folds
    table = read_folds(ROOT / locking.DATA[-1])
    table = table[(table.point == "H1") & table.scored & table.cohort.isin(list(cohorts))].rename(columns={"entry": "entrant"})
    return table


def lock_now(entries: Path, workshop: Path, day: dt.date) -> Lock:
    """The one act that cannot be repeated. The fiscal year is the one most of the open company-years belong to."""
    entrants = json.loads((entries / "entrants.json").read_text(encoding="utf-8"))
    champions = {t: next((e["id"] for e in entrants if t in e["champion_of"]), None) for t in TARGETS}
    with gzip.open(workshop / "folds.csv.gz", "rt", encoding="utf-8") as handle:
        past = pd.read_csv(handle, dtype={"code": str})
    pasts = workshop_pasts(past[past.truth.notna() & past.scored], champions)
    pasts["P1"] = workshop_pasts(study2_table(range(2019, 2026)), {})["P1"]
    panel = inyear.read(ROOT / "data" / "inyear")
    open_years = [cohort(d.fiscal_year_end) for d in panel.reports("H1") if panel.first_report(d.code, d.fiscal_year_end, FY) is None]
    year = max(set(open_years), key=open_years.count)
    if not dt.date(year, 11, 20) <= day <= dt.date(year + 1, 1, 31):
        raise LockError(f"refused: fiscal {year} may be locked from 20 November {year} to 31 January {year + 1} (docs/ARENA.md, section 7)")
    return locking.create(RECORD / str(year), panel, year, day, dt.date(2026, 12, 24) if year == 2026 else read_until(),
                          (entries / "forecasts.csv").read_text(encoding="utf-8"), entrants, pasts, locking.hashes_now())


# ---------- the rehearsal ----------

def rehearsal(folder: Path, year: int = 2025) -> dict[str, str]:
    """The whole path on a past year: lock with what was known on 25 December, then look again on days of the next year.
    Forecasts: study 2's own, as frozen. The outcomes were known all along: this tests the program and nothing else."""
    day = dt.date(year, 12, 25)
    full = inyear.read(ROOT / "data" / "inyear")
    then = full.as_of(day)
    from nowcast.study import read_folds
    table = read_folds(ROOT / locking.DATA[-1])
    names = {"rest": "The plain sum", "share": "Own usual share", "carry": "Part of the change carried"}
    table = table[(table.point == "H1") & table.entry.isin(list(names)) & (table.status == "ok") & (table.origin <= day.isoformat())]
    open_now = {(c["code"], c["fy_end"], t) for c in locking.company_years(then, year, day) for t in TARGETS if c[t] is not None}
    rows = [r for r in table.itertuples(index=False) if (r.code, r.fy_end, r.target) in open_now and r.q05 == r.q05]
    text = ",".join(locking.COLUMNS) + "\n" + "".join(
        ",".join([r.entry, "study-2", r.code, r.fy_end, r.target, "H1", r.origin, f"{r.rev0:.0f}", f"{r.ytd:.0f}",
                  *(f"{getattr(r, name):.6f}" for name in locking.QCOLS)]) + "\n" for r in sorted(rows, key=lambda r: (r.target, r.fy_end, r.code, r.entry)))
    entrants = [{"id": name, "version": "study-2", "kind": "model" if name == "carry" else "baseline", "name_en": label, "name_ja": label,
                 "what_en": "", "what_ja": "", "targets": ["R", "O"], "champion_of": ["R", "O"] if name == "carry" else []} for name, label in names.items()]
    pasts = workshop_pasts(study2_table(range(2019, year)), {"R": "carry", "O": "carry"})
    lock = locking.create(folder / "lock", then, year, day, day, text, entrants, pasts, locking.hashes_now(), rehearsal=True)
    steps, files = [], {}
    for looked in (day, dt.date(year + 1, 1, 31), dt.date(year + 1, 3, 31), dt.date(year + 1, 6, 30), dt.date(year + 1, 8, 1)):
        files = build([lock], full.as_of(looked), looked)
        steps.append("- " + json.loads(files["results.json"])["sentence"])
    note = (f"# Rehearsal: fiscal {year} treated as if it lay ahead\n\n**Its outcomes were known. This tests the program and is evidence of nothing.**\n"
            f"Forecasts: study 2's own, frozen on 24 December 2026. The program locked them as on {day.isoformat()} and looked again five times:\n\n" + "\n".join(steps) + "\n")
    return {**{f"last-look/{name}": text for name, text in files.items() if name != "page.json"}, "README.md": note}


# ---------- the command ----------

def _write(folder: Path, files: Mapping[str, str]) -> None:
    for name, text in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text, encoding="utf-8", newline="\n")


def _differs(folder: Path, files: Mapping[str, str]) -> list[str]:
    return [name for name, text in files.items() if not (folder / name).exists() or (folder / name).read_text(encoding="utf-8") != text]


def main(argv: list[str] | None = None, say: Callable[[str], None] = print) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="write nothing; exit 1 if the committed files differ")
    parser.add_argument("--lock", action="store_true", help="once a year: put arena/out/entries on the record")
    parser.add_argument("--rehearse", nargs="?", type=int, const=2025, metavar="YEAR", help="a past fiscal year (2025) as if it lay ahead")
    args = parser.parse_args(argv)
    try:
        if args.rehearse:
            with tempfile.TemporaryDirectory() as scratch:
                files = rehearsal(Path(scratch), args.rehearse)
                made = {f"lock/{p.name}": p.read_text(encoding="utf-8") for p in sorted((Path(scratch) / "lock").iterdir())}
            wrong = _differs(REHEARSAL, files) if args.check else []
            if args.check:                  # the rehearsal's lock names the code of its day; its forecasts and its results must repeat
                wrong += _differs(REHEARSAL, {k: v for k, v in made.items() if k.endswith("forecasts.csv")})
            else:
                shutil.rmtree(REHEARSAL, ignore_errors=True)
                _write(REHEARSAL, {**made, **files})
            say("differs from the committed rehearsal: " + ", ".join(wrong) if wrong else files["README.md"].strip())
            return 1 if wrong else 0
        if args.lock:
            lock = lock_now(ROOT / "arena" / "out" / "entries", ROOT / "arena" / "out" / "real", dt.datetime.now(dt.timezone.utc).date())
            say(f"locked: {lock.folder.relative_to(ROOT)}, {len(lock.rows)} forecasts, SHA-256 {lock.meta['forecasts_sha256']}")
        locks = locks_on_file()
        if not locks:
            say("Nothing is on the record yet: no forecast has been locked.")
            return 0
        repaired: list[str] = []
        for lock in locks:
            fatal, scorer = locking.moved(lock)
            if fatal:
                raise LockError(f"refused: changed since the lock of fiscal {lock.year}: {', '.join(fatal)}")
            repaired += [name for name in scorer if name not in repaired]
        files = build(locks, whole_panel(), read_until(), repaired)
    except LockError as error:
        print(f"arena.score: {error}", file=sys.stderr)
        return 2
    if args.check:
        wrong = _differs(LIVE, files)
        if wrong:
            print("arena.score: the committed files are not what the data give: " + ", ".join(wrong), file=sys.stderr)
            return 1
    else:
        _write(LIVE, files)
    if repaired:
        say("Note: " + ", ".join(repaired) + " changed after the lock; docs/ARENA.md, Deviations, says why.")
    say(json.loads(files["results.json"])["sentence"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
