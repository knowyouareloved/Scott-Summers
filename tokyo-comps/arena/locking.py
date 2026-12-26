"""The lock: forecasts for years nobody has seen, written once with the hashes of everything they stand on.

docs/ARENA.md, Part I, sections 3, 7 and 9. A lock is a folder `arena/record/<fiscal year>/`:

    forecasts.csv    the 19 quantiles of every entrant for every company-year, exactly as arena.study wrote them
    lock.json        entrants, claims, the company-years by name with their set and the day a report is due, hashes
    SHA256SUMS       of the two

`create` refuses a folder that exists, a forecast that is missing, doubled or not in order, and a set that is not the
one the rule gives. `read` refuses anything altered. Nothing here scores.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

import numpy as np

from nowcast.panel import FY, Evidence, Panel, cohort

from . import sequential as sq

ROOT = Path(__file__).resolve().parents[1]
RECORD = ROOT / "arena" / "record"
PROTOCOL = ROOT / "docs" / "ARENA.md"
SCHEMA = "tokyo-comps/arena-lock@1"
LEVELS = np.arange(1, 20) / 20.0
QCOLS = tuple(f"q{5 * k:02d}" for k in range(1, 20))
COLUMNS = ("entrant", "version", "code", "fy_end", "target", "point", "known_on", "scale", "ytd", *QCOLS)
TARGETS = {"R": "revenue", "O": "operating_income"}
# id, target, reference, evidence needed, the claim that has to be shown first (docs/ARENA.md, section 2)
CLAIMS = (("P1", "R", "rest", 20.0, None), ("P2", "R", "share", 40.0, "P1"), ("P3", "O", "rest", 40.0, "P1"))
P1_ENTRANT = "share"
DATA = ("data/history/facts.csv", "data/inyear/facts.csv", "data/inyear/companies.csv", "nowcast/out/real/folds.csv.gz")
SCORER = ("arena/score.py", "arena/locking.py", "arena/sequential.py")


class LockError(RuntimeError):
    """The record cannot be written, or is not what was locked."""


@dataclass(frozen=True)
class Lock:
    folder: Path
    meta: dict[str, Any]
    rows: list[dict[str, Any]]              # quantiles under "q" as an array

    @property
    def year(self) -> int:
        return int(self.meta["fiscal_year"])

    @property
    def closes(self) -> dt.date:
        return dt.date.fromisoformat(self.meta["closes"])


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def protocol_text(path: Path = PROTOCOL) -> str:
    """Part I with its dated amendments: from its heading to Part II, without the rule and blank lines between them."""
    text = path.read_text(encoding="utf-8")
    start, end = text.find("\n# Part I. "), text.find("\n# Part II. ")
    if start < 0:
        raise LockError(f"{path.name} has no Part I")
    return text[start:end if end >= 0 else len(text)].strip().rstrip("-").rstrip()


def due(fy_end: dt.date) -> dt.date:
    """Three months after the year's last day: the statutory day for the annual report (from general knowledge)."""
    first = fy_end + dt.timedelta(days=1)
    month = first.month + 3
    return dt.date(first.year + (month - 1) // 12, (month - 1) % 12 + 1, first.day) - dt.timedelta(days=1)


def closing_day(year: int) -> dt.date:
    return dt.date(year + 1, 7, 31)


# ---------- which company-years ----------

def company_years(panel: Panel, year: int, lock_day: dt.date) -> list[dict[str, Any]]:
    """Every company-year of fiscal `year` or later whose half-year report is on file and whose annual report is not."""
    found = []
    for report in panel.reports("H1"):
        code, fy_end = report.code, report.fiscal_year_end
        if cohort(fy_end) < year or panel.first_report(code, fy_end, FY) is not None:
            continue
        evidence = panel.as_of(report.filed_on).view(code).evidence(fy_end, "H1")
        if not isinstance(evidence, Evidence):
            continue
        why = "next_cohort" if cohort(fy_end) != year else "year_ended_before_lock_may_be_announced" if fy_end <= lock_day else None
        profit = evidence.op_ytd is not None
        found.append({
            "code": code, "fy_end": fy_end.isoformat(), "made": report.filed_on.isoformat(), "doc_id": report.doc_id,
            "due": due(fy_end).isoformat(), "set": "evidence" if why is None else "outside", "why": why,
            "standard": evidence.standard, "scope": report.scope(), "source": evidence.source,
            "R": {"ytd": evidence.ytd, "last_year": evidence.fy_prev},
            "O": {"ytd": evidence.op_ytd, "last_year": evidence.op_fy_prev} if profit else None})
    return sorted(found, key=lambda c: (c["fy_end"], c["code"]))


# ---------- the forecasts ----------

def read_rows(text: str) -> list[dict[str, Any]]:
    reader = csv.DictReader(io.StringIO(text))
    if tuple(reader.fieldnames or ()) != COLUMNS:
        raise LockError("the forecasts have other columns than agreed: " + ",".join(reader.fieldnames or ()))
    rows = []
    for raw in reader:
        row: dict[str, Any] = {name: raw[name] for name in ("entrant", "version", "code", "fy_end", "target", "point", "known_on")}
        row["scale"], row["ytd"] = float(raw["scale"]), float(raw["ytd"])
        row["q"] = np.array([float(raw[name]) for name in QCOLS])
        rows.append(row)
    return rows


def check_rows(rows: Sequence[Mapping[str, Any]], companies: Sequence[Mapping[str, Any]], entrants: Sequence[Mapping[str, Any]],
               claims: Sequence[Mapping[str, Any]]) -> None:
    named = {e["id"]: e for e in entrants}
    known = {(c["code"], c["fy_end"]): c for c in companies}
    seen = set()
    for row in rows:
        key = (row["entrant"], row["target"], row["code"], row["fy_end"])
        where = " ".join(map(str, key))
        company = known.get((row["code"], row["fy_end"]))
        if company is None:
            raise LockError(f"{where}: not one of the company-years of this record")
        if key in seen:
            raise LockError(f"{where}: forecast twice")
        seen.add(key)
        if row["entrant"] not in named or row["version"] != named[row["entrant"]]["version"]:
            raise LockError(f"{where}: the entrant or its version is not in the list of entrants")
        if row["point"] != "H1" or row["known_on"] != company["made"] or company[row["target"]] is None:
            raise LockError(f"{where}: not made on the day the half-year report was filed")
        if not np.all(np.isfinite(row["q"])) or np.any(np.diff(row["q"]) < 0) or not row["scale"] > 0:
            raise LockError(f"{where}: quantiles missing or not in order")
        if abs(row["ytd"] - company[row["target"]]["ytd"]) > 0.5:
            raise LockError(f"{where}: another year-to-date figure than the report's")
    for claim in claims:
        for entrant in (claim["entrant"], claim["reference"]):
            missing = [c["code"] for c in companies if c["set"] == "evidence" and c[claim["target"]] is not None
                       and (entrant, claim["target"], c["code"], c["fy_end"]) not in seen]
            if missing:
                raise LockError(f"{claim['id']}: {entrant} has no forecast for {len(missing)} companies ({', '.join(missing[:5])})")


def yearly_means(cells: Iterable[tuple[int, float, float]]) -> dict[str, float]:
    """(fiscal year, entrant's CRPS, reference's CRPS) of the workshop's cells -> {year: mean of z}."""
    by_year: dict[int, list[tuple[float, float]]] = {}
    for year, mine, theirs in cells:
        by_year.setdefault(int(year), []).append((mine, theirs))
    return {str(year): round(float(sq.relative_score(np.array([a for a, _ in pairs]), np.array([b for _, b in pairs])).mean()), 6)
            for year, pairs in sorted(by_year.items())}


# ---------- writing and reading ----------

def _dump(meta: Mapping[str, Any]) -> str:
    """JSON with one company, entrant and claim per line, so that a person can read a difference."""
    listed = ("entrants", "claims", "companies")
    line = lambda v: json.dumps(v, ensure_ascii=False)                                             # noqa: E731
    parts = [f" {line(k)}: " + ("[\n  " + ",\n  ".join(line(item) for item in v) + "\n ]" if k in listed else line(v)) for k, v in meta.items()]
    return "{\n" + ",\n".join(parts) + "\n}\n"


def create(folder: Path, panel: Panel, year: int, lock_day: dt.date, panel_day: dt.date, forecasts: str, entrants: Sequence[Mapping[str, Any]],
           pasts: Mapping[str, Mapping[str, float]], hashes: Mapping[str, Any], rehearsal: bool = False) -> Lock:
    if folder.exists():
        raise LockError(f"refused: {folder} exists. A year is locked once; a lock is never replaced")
    champions = {t: next((e["id"] for e in entrants if t in e.get("champion_of", ())), None) for t in TARGETS}
    claims = []
    for name, target, reference, needed, after in CLAIMS:
        entrant = P1_ENTRANT if name == "P1" else champions[target]
        if entrant is not None:
            claims.append({"id": name, "target": target, "entrant": entrant, "reference": reference, "needed": needed, "after": after,
                           "past": dict(pasts[name])})
    companies = company_years(panel, year, lock_day)
    check_rows(read_rows(forecasts), companies, entrants, claims)
    data = forecasts.encode("utf-8")
    meta = {"schema": SCHEMA, "rehearsal": rehearsal, "fiscal_year": year, "locked_on": lock_day.isoformat(), "panel_day": panel_day.isoformat(),
            "closes": closing_day(year).isoformat(), "level": 0.8, "quantiles": [float(q) for q in LEVELS], "forecasts_sha256": sha(data), **hashes,
            "entrants": list(entrants), "claims": claims, "companies": companies}
    folder.mkdir(parents=True)
    (folder / "forecasts.csv").write_bytes(data)
    (folder / "lock.json").write_text(_dump(meta), encoding="utf-8", newline="\n")
    (folder / "SHA256SUMS").write_text("".join(f"{sha((folder / name).read_bytes())}  {name}\n" for name in ("forecasts.csv", "lock.json")),
                                       encoding="utf-8", newline="\n")
    return read(folder)


def read(folder: Path) -> Lock:
    """The lock, or LockError if a byte of it is not what was written."""
    try:
        sums = {name: value for value, name in (line.split("  ", 1) for line in (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines())}
        files = {name: (folder / name).read_bytes() for name in ("forecasts.csv", "lock.json")}
    except (OSError, ValueError) as error:
        raise LockError(f"{folder}: not a lock ({error})") from error
    changed = [name for name, data in files.items() if sums.get(name) != sha(data)]
    meta = json.loads(files["lock.json"]) if not changed else {}
    if changed or meta["forecasts_sha256"] != sha(files["forecasts.csv"]):
        raise LockError(f"refused: {folder} was altered after the lock ({', '.join(changed) or 'forecasts.csv'})")
    return Lock(folder, meta, read_rows(files["forecasts.csv"].decode("utf-8")))


def hashes_now(root: Path = ROOT) -> dict[str, Any]:
    models = sorted(p.relative_to(root).as_posix() for p in (root / "arena").iterdir() if p.suffix in (".py", ".c") and p.is_file())
    code = {name: sha((root / name).read_bytes()) for name in models}
    return {"protocol": {"path": "docs/ARENA.md", "part": "Part I with its amendments", "sha256": sha(protocol_text(root / "docs" / "ARENA.md").encode("utf-8"))},
            "data": {name: sha((root / name).read_bytes()) for name in DATA},
            "code": {"sha256": sha("".join(f"{h}  {n}\n" for n, h in code.items()).encode()), "files": code}}


def moved(lock: Lock, root: Path = ROOT) -> tuple[list[str], list[str]]:
    """(what must not have changed and has, scorer files that differ from the locked ones)."""
    now = hashes_now(root)
    fatal = [name for name, value in lock.meta["data"].items() if now["data"].get(name) != value]
    if now["protocol"]["sha256"] != lock.meta["protocol"]["sha256"]:
        fatal.append("docs/ARENA.md, Part I")
    return fatal, [name for name in SCORER if now["code"]["files"].get(name) != lock.meta["code"]["files"].get(name)]
