"""The second lock: which number of which company counts, written down before an outcome exists (docs/GUIDANCE.md, Part I, sections 2, 3 and 7).

A lock is a folder `guidance/record/<fiscal year>/`:

    numbers.csv      what each company had said by the day of its half-year report, one row per company-year and figure of the arena's lock, also where nothing counts
    forecasts.csv    the points that are compared: company, half and half, on the arena's scale
    lock.json        claims, test, who is in the evidence and who is not and why, and the SHA-256 of EVERY file that was read to make it
    SHA256SUMS       of the three

It stands on the arena's lock and never writes there. The models' points are the middles of the forecasts locked on 25 December 2026.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import math
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

from arena import locking as arena
from arena.locking import LockError, sha

from . import config, entry

ROOT = Path(__file__).resolve().parents[1]
RECORD = ROOT / "guidance" / "record"
PROTOCOL = ROOT / "docs" / "GUIDANCE.md"
SCHEMA = "tokyo-comps/guidance-lock@1"
MIDDLE = 9                              # of the 19 quantiles
INPUTS = ("sources.csv", "readings/A.csv", "readings/B.csv", "decisions.csv", "guidance.csv")      # of data/guidance/: what was read, by whom, and what a program made of it
COLUMNS = ("code", "fiscal_year_end", "target", "kind", "low", "high", "release", "said_on", "change", "label", "standard", "scope", "half_check", "settled_by_hand",
           "address", "sha256", "why_not")
POINT_COLUMNS = ("entrant", "code", "fy_end", "target", "value")
FILES = ("numbers.csv", "forecasts.csv", "lock.json")
CODE = ("guidance/entry.py", "guidance/config.py", "guidance/compare.py", "guidance/locking.py", "guidance/score.py", "arena/score.py", "arena/locking.py", "arena/sequential.py")


class Reads:
    """Every file goes through here, so that the lock names all of them (docs/ARENA.md, known fault F2)."""

    def __init__(self, root: Path) -> None:
        self.root, self.seen = root, dict[str, str]()

    def text(self, path: Path) -> str:
        data = path.read_bytes()
        full, root = path.resolve(), self.root.resolve()
        name = full.relative_to(root).as_posix() if full.is_relative_to(root) else f"{full.parent.name}/{full.name}"
        self.seen[name] = sha(data)
        return data.decode("utf-8")


@dataclass(frozen=True)
class Number:
    """What a company had said by the day its half-year report was filed; one row for every company-year and figure, also where there is nothing."""
    code: str
    fy_end: str
    target: str
    kind: str                   # guidance.entry.KINDS, or "" where no release was read
    low: float | None           # yen; low = high for one number
    high: float | None
    why_not: str                # empty where the number counts

    @property
    def middle(self) -> float:
        assert self.low is not None and self.high is not None
        return (self.low + self.high) / 2


@dataclass(frozen=True)
class Lock:
    folder: Path
    meta: dict[str, Any]
    numbers: list[Number]
    points: dict[tuple[str, str, str], float]           # (entrant, code, target) -> value on the arena's scale


def protocol_part(text: str) -> str:
    """Part I: from its heading to the next part."""
    start, end = text.find("\n# Part I. "), text.find("\n# Part II. ")
    if start < 0 or end < start:
        raise LockError("docs/GUIDANCE.md has no Part I, or nothing after it")
    return text[start:end].strip().rstrip("-").rstrip()


def why_not(standing: Mapping[str, Any] | None, company: Mapping[str, Any], target: str, lock_day: dt.date, disputed: bool = False) -> str:
    """The reason a company-year is outside the evidence, or "". The first that applies; nobody decides a case by hand. The words of
    guidance.entry are kept: none, words, other_period, withdrawn, other_measure, measure_not_checked, open_dispute."""
    if company["set"] != "evidence":
        return "outside_the_arenas_evidence"
    if standing is None:
        return "open_dispute" if disputed else "not_read"
    if standing["usable"] != "yes":
        return str(standing["why_not"])
    if target == "R" and int(standing["low"]) <= 0:
        return "not_comparable"
    if dt.date.fromisoformat(company["fy_end"]) <= lock_day:
        return "year_ended_before_lock"
    return ""


def standing_numbers(folder: Path, arena_lock: arena.Lock, lock_day: dt.date) -> list[dict[str, Any]]:
    """The last thing each company had said by the day of its half-year report, worked out again from what the two readers wrote."""
    halves: dict[tuple[str, str], dict[str, Any]] = {}
    for c in arena_lock.meta["companies"]:
        halves[c["code"], c["fy_end"]] = {"known_on": c["made"], "half": {t: int(c[t]["ytd"]) for t in arena.TARGETS if c[t] is not None}}
    try:
        numbers, disputes, _ = entry.merge(folder, halves)
        if entry.build(folder, halves)["guidance.csv"] != (folder / "guidance.csv").read_text(encoding="utf-8"):
            raise LockError("guidance.csv is not what the two readers' entries give: python -m guidance.entry compare")
    except entry.EntryError as error:
        raise LockError(f"the companies' numbers cannot be used as they stand: {error}") from error
    for name, column in (("readings/A.csv", "read_on"), ("readings/B.csv", "read_on"), ("decisions.csv", "decided_on"), ("sources.csv", "decided_on")):
        with (folder / name).open(encoding="utf-8", newline="") as handle:
            if any(entry.plain(row[column]) > lock_day.isoformat() for row in csv.DictReader(handle)):
                raise LockError(f"refused: {name} holds an entry made after the day of this lock, {lock_day}")
    disputed = {(d["code"], d["fiscal_year_end"]) for d in disputes}
    rows = []
    for c in sorted(arena_lock.meta["companies"], key=lambda c: str(c["code"])):
        for t in arena.TARGETS:
            if c[t] is None:
                continue
            said = entry.standing_on(numbers, c["code"], c["fy_end"], t, c["made"])
            rows.append({**{k: "" for k in COLUMNS}, **{k: v for k, v in (said or {}).items() if k in COLUMNS}, "code": c["code"], "fiscal_year_end": c["fy_end"],
                         "target": t, "why_not": why_not(said, c, t, lock_day, (c["code"], c["fy_end"]) in disputed)})
    return rows


def read_numbers(text: str) -> list[Number]:
    reader = csv.DictReader(io.StringIO(text))
    if tuple(reader.fieldnames or ()) != COLUMNS:
        raise LockError("the companies' numbers have other columns than agreed: " + ",".join(reader.fieldnames or ()))
    return [Number(r["code"], r["fiscal_year_end"], r["target"], r["kind"], float(r["low"]) if r["low"] else None, float(r["high"]) if r["high"] else None, r["why_not"])
            for r in reader]


def on_scale(yen: float, target: str, scale: float) -> float:
    return math.log(yen) if target == "R" else yen / scale


def points_of(numbers: Sequence[Number], locked: arena.Lock) -> dict[tuple[str, str, str], float]:
    """The company's number and the middle between it and the locked model: for the evidence, and for numbers that are only outside it by their calendar."""
    models = {(r["entrant"], r["code"], r["target"]): r for r in locked.rows}
    out = {}
    for n in numbers:
        if n.low is None or n.why_not not in ("", "year_ended_before_lock"):
            continue
        partner = models[config.PARTNER[n.target], n.code, n.target]
        own = on_scale(n.middle, n.target, partner["scale"])
        out[config.COMPANY, n.code, n.target] = own
        out[config.HALF, n.code, n.target] = (own + float(partner["q"][MIDDLE])) / 2
    return out


def _forecasts_text(points: Mapping[tuple[str, str, str], float], ends: Mapping[str, str]) -> str:
    return ",".join(POINT_COLUMNS) + "\n" + "".join(f"{e},{code},{ends[code]},{t},{value:.9f}\n" for (e, code, t), value in sorted(points.items()))


def create(folder: Path, guidance: Path, lock_day: dt.date, arena_folder: Path = arena.RECORD / "2026", protocol: Path = PROTOCOL, root: Path = ROOT,
           rehearsal: bool = False) -> Lock:
    """Once per fiscal year, from data/guidance/. Refuses a folder that exists, a day after the last one allowed, and entries that do not hold together."""
    if folder.exists():
        raise LockError(f"refused: {folder} exists. A year is locked once; a lock is never replaced")
    if lock_day > config.LOCK_UNTIL:
        raise LockError(f"refused: no lock after {config.LOCK_UNTIL} (docs/GUIDANCE.md, section 7)")
    reads = Reads(root)
    locked = arena.read(arena_folder)
    for name in ("forecasts.csv", "lock.json"):
        reads.text(arena_folder / name)
    part = protocol_part(reads.text(protocol))
    for name in INPUTS:
        reads.text(guidance / name)
    standing = standing_numbers(guidance, locked, lock_day)
    text = entry.as_csv(standing, COLUMNS)
    rows = read_numbers(text)
    points = points_of(rows, locked)
    ends = {c["code"]: c["fy_end"] for c in locked.meta["companies"]}
    forecasts = _forecasts_text(points, ends)
    for name in CODE:
        reads.text(root / name)
    meta = {"schema": SCHEMA, "rehearsal": rehearsal, "fiscal_year": locked.year, "locked_on": lock_day.isoformat(), "closes": locked.meta["closes"],
            "arena": {"folder": arena_folder.name, "forecasts_sha256": locked.meta["forecasts_sha256"], "lock_sha256": sha((arena_folder / "lock.json").read_bytes())},
            "protocol_sha256": sha(part.encode("utf-8")), "numbers_sha256": sha(text.encode("utf-8")), "forecasts_sha256": sha(forecasts.encode("utf-8")),
            "level": config.LEVEL, "min_scored": config.MIN_SCORED, "min_industries": config.MIN_INDUSTRIES, "borrowed": list(config.BORROWED),
            "claims": [asdict(c) for c in config.CLAIMS], "shown": [list(s) for s in config.SHOWN], "read": dict(sorted(reads.seen.items())),
            "companies": [{"code": n.code, "target": n.target, "fy_end": n.fy_end, "why_not": n.why_not or None} for n in sorted(rows, key=lambda n: (n.target, n.code))]}
    folder.mkdir(parents=True)
    contents = {"numbers.csv": text, "forecasts.csv": forecasts, "lock.json": json.dumps(meta, ensure_ascii=False, indent=1) + "\n"}
    for name, content in contents.items():
        (folder / name).write_bytes(content.encode("utf-8"))
    (folder / "SHA256SUMS").write_text("".join(f"{sha(contents[name].encode('utf-8'))}  {name}\n" for name in FILES), encoding="utf-8", newline="\n")
    return read(folder)


def read(folder: Path) -> Lock:
    """The lock, or LockError if a byte of it is not what was written."""
    try:
        sums = {name: value for value, name in (line.split("  ", 1) for line in (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines())}
        files = {name: (folder / name).read_bytes() for name in FILES}
    except (OSError, ValueError) as error:
        raise LockError(f"{folder}: not a lock ({error})") from error
    changed = [name for name, data in files.items() if sums.get(name) != sha(data)]
    if changed:
        raise LockError(f"refused: {folder} was altered after the lock ({', '.join(changed)})")
    meta = json.loads(files["lock.json"])
    if (meta["numbers_sha256"], meta["forecasts_sha256"]) != (sha(files["numbers.csv"]), sha(files["forecasts.csv"])):
        raise LockError(f"refused: {folder}: the lock names other files than the ones beside it")
    points = {(r["entrant"], r["code"], r["target"]): float(r["value"]) for r in csv.DictReader(io.StringIO(files["forecasts.csv"].decode("utf-8")))}
    return Lock(folder, meta, read_numbers(files["numbers.csv"].decode("utf-8")), points)


def moved(lock: Lock, arena_lock: arena.Lock, protocol: Path = PROTOCOL, root: Path = ROOT) -> tuple[list[str], list[str]]:
    """(what must not have changed and has, program files that are not the locked ones)."""
    fatal = []
    if arena_lock.meta["forecasts_sha256"] != lock.meta["arena"]["forecasts_sha256"]:
        fatal.append("the arena's forecasts")
    if sha((arena_lock.folder / "lock.json").read_bytes()) != lock.meta["arena"]["lock_sha256"]:
        fatal.append("the arena's lock.json (who is in the evidence, and when the year closes)")
    if sha(protocol_part(protocol.read_text(encoding="utf-8")).encode("utf-8")) != lock.meta["protocol_sha256"]:
        fatal.append("docs/GUIDANCE.md, Part I")
    rules = {"level": config.LEVEL, "min_scored": config.MIN_SCORED, "min_industries": config.MIN_INDUSTRIES, "borrowed": list(config.BORROWED)}
    fatal += [f"guidance/config.py: {name}" for name, value in rules.items() if lock.meta[name] != value]
    return fatal, [name for name in CODE if sha((root / name).read_bytes()) != lock.meta["read"].get(name)]
