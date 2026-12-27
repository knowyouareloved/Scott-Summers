"""The second lock: which number of which company counts, written down before an outcome exists (docs/GUIDANCE.md, Part I, sections 2, 3 and 7).

A lock is a folder `guidance/record/<fiscal year>/`:

    numbers.csv      the companies' numbers as they were read, one row per company-year and figure of the arena's lock; also the ones that do not count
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

from . import config

ROOT = Path(__file__).resolve().parents[1]
RECORD = ROOT / "guidance" / "record"
PROTOCOL = ROOT / "docs" / "GUIDANCE.md"
SCHEMA = "tokyo-comps/guidance-lock@1"
MIDDLE = 9                              # of the 19 quantiles
COLUMNS = ("code", "fy_end", "target", "kind", "low", "high", "unit", "ytd_actual", "label", "standard", "said_on", "first_on", "url", "document_sha256",
           "agreed", "note")
SAID = ("point", "range")
WHY = {"none": "company_gives_none", "words": "words_only", "other_period": "another_period", "withdrawn": "withdrawn",
       "not_reached": "not_read"}       # not_reached: we could not read it, or may not
KINDS = (*SAID, *WHY)
POINT_COLUMNS = ("entrant", "code", "fy_end", "target", "value")
FILES = ("numbers.csv", "forecasts.csv", "lock.json")
CODE = ("guidance/config.py", "guidance/compare.py", "guidance/locking.py", "guidance/score.py", "arena/score.py", "arena/locking.py", "arena/sequential.py")


class Reads:
    """Every file goes through here, so that the lock names all of them (docs/ARENA.md, known fault F2)."""

    def __init__(self, root: Path) -> None:
        self.root, self.seen = root, dict[str, str]()

    def text(self, path: Path) -> str:
        data = path.read_bytes()
        name = path.resolve().relative_to(self.root.resolve()).as_posix() if path.resolve().is_relative_to(self.root.resolve()) else path.name
        self.seen[name] = sha(data)
        return data.decode("utf-8")


@dataclass(frozen=True)
class Number:
    """What a company said in one release. Yen throughout."""
    code: str
    fy_end: str
    target: str
    kind: str
    low: float | None           # low = high for one number
    high: float | None
    unit: float                 # the release's rounding: 1_000_000 where it prints millions
    ytd_actual: float | None    # the same release's own figure for the half-year, of the same line
    label: str
    standard: str
    said_on: str
    first_on: str
    url: str
    document_sha256: str
    agreed: bool                # two readers wrote the same down independently
    note: str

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


def read_numbers(text: str) -> list[Number]:
    reader = csv.DictReader(io.StringIO(text))
    if tuple(reader.fieldnames or ()) != COLUMNS:
        raise LockError("the companies' numbers have other columns than agreed: " + ",".join(reader.fieldnames or ()))
    yen = lambda v: float(v) if v else None                                                        # noqa: E731
    out = []
    for r in reader:
        where = f"{r['code']} {r['target']}"
        if r["kind"] not in KINDS or r["target"] not in arena.TARGETS or r["agreed"] not in ("yes", "no"):
            raise LockError(f"{where}: kind, target or agreed is not one of the words allowed")
        n = Number(r["code"], r["fy_end"], r["target"], r["kind"], yen(r["low"]), yen(r["high"]), float(r["unit"] or 0), yen(r["ytd_actual"]), r["label"], r["standard"],
                   r["said_on"], r["first_on"], r["url"], r["document_sha256"], r["agreed"] == "yes", r["note"])
        if n.kind in SAID:
            if n.low is None or n.high is None or n.low > n.high or (n.kind == "point") != (n.low == n.high):
                raise LockError(f"{where}: a point needs one value and a range two in order")
            if not (n.said_on and n.url and len(n.document_sha256) == 64 and n.unit > 0):
                raise LockError(f"{where}: a number needs its day, address, document hash and unit")
        elif n.low is not None or n.high is not None:
            raise LockError(f"{where}: {n.kind}, and yet a value")
        out.append(n)
    return out


def why_not(n: Number, company: Mapping[str, Any], lock_day: dt.date) -> str | None:
    """The reason a company-year is outside the evidence, or None. The first that applies; nobody decides a case by hand."""
    if company["set"] != "evidence":
        return "outside_the_arenas_evidence"
    if n.kind in WHY:
        return WHY[n.kind]
    if dt.date.fromisoformat(n.said_on) > dt.date.fromisoformat(company["made"]):
        return "said_after_the_day"
    if not n.agreed:
        return "readers_differ"
    if n.ytd_actual is None or abs(n.ytd_actual - company[n.target]["ytd"]) > n.unit:
        return "another_measure"            # core profit against operating income, another standard, the parent company alone
    if n.target == "R" and n.middle <= 0:
        return "not_comparable"
    if dt.date.fromisoformat(company["fy_end"]) <= lock_day:
        return "year_ended_before_lock"
    return None


def on_scale(yen: float, target: str, scale: float) -> float:
    return math.log(yen) if target == "R" else yen / scale


def points_of(numbers: Sequence[Number], reasons: Mapping[tuple[str, str], str | None], locked: arena.Lock) -> dict[tuple[str, str, str], float]:
    """The company's number and the middle between it and the locked model, for every number that is a number of the same measure."""
    models = {(r["entrant"], r["code"], r["target"]): r for r in locked.rows}
    out = {}
    for n in numbers:
        if n.kind not in SAID or reasons[n.code, n.target] in ("another_measure", "readers_differ", "not_comparable", "said_after_the_day"):
            continue
        partner = models[config.PARTNER[n.target], n.code, n.target]
        own = on_scale(n.middle, n.target, partner["scale"])
        out[config.COMPANY, n.code, n.target] = own
        out[config.HALF, n.code, n.target] = (own + float(partner["q"][MIDDLE])) / 2
    return out


def _forecasts_text(points: Mapping[tuple[str, str, str], float], ends: Mapping[str, str]) -> str:
    return ",".join(POINT_COLUMNS) + "\n" + "".join(f"{e},{code},{ends[code]},{t},{value:.9f}\n" for (e, code, t), value in sorted(points.items()))


def create(folder: Path, numbers: Path, lock_day: dt.date, arena_folder: Path = arena.RECORD / "2026", protocol: Path = PROTOCOL, root: Path = ROOT,
           rehearsal: bool = False) -> Lock:
    """Once per fiscal year. Refuses a folder that exists, a day after the last one allowed, and rows that are missing, doubled or of nobody."""
    if folder.exists():
        raise LockError(f"refused: {folder} exists. A year is locked once; a lock is never replaced")
    if lock_day > config.LOCK_UNTIL:
        raise LockError(f"refused: no lock after {config.LOCK_UNTIL} (docs/GUIDANCE.md, section 7)")
    reads = Reads(root)
    locked = arena.read(arena_folder)
    for name in ("forecasts.csv", "lock.json"):
        reads.text(arena_folder / name)
    part = protocol_part(reads.text(protocol))
    text = reads.text(numbers)
    rows = read_numbers(text)
    wanted = {(c["code"], t): c for c in locked.meta["companies"] for t in arena.TARGETS if c[t] is not None}
    keys = [(n.code, n.target) for n in rows]
    if len(set(keys)) != len(keys) or set(keys) != set(wanted):
        lost, extra = sorted(set(wanted) - set(keys)), sorted(set(keys) - set(wanted))
        raise LockError(f"every company-year of the arena's lock needs one row, also when nothing was read: missing {lost[:5]}, not wanted {extra[:5]}, "
                        f"doubled {len(keys) - len(set(keys))}")
    if any(n.fy_end != wanted[n.code, n.target]["fy_end"] for n in rows):
        raise LockError("a number for another fiscal year than the one that was locked")
    reasons = {(n.code, n.target): why_not(n, wanted[n.code, n.target], lock_day) for n in rows}
    points = points_of(rows, reasons, locked)
    ends = {c["code"]: c["fy_end"] for c in locked.meta["companies"]}
    forecasts = _forecasts_text(points, ends)
    for name in CODE:
        reads.text(root / name)
    meta = {"schema": SCHEMA, "rehearsal": rehearsal, "fiscal_year": locked.year, "locked_on": lock_day.isoformat(), "closes": locked.meta["closes"],
            "arena": {"folder": arena_folder.name, "forecasts_sha256": locked.meta["forecasts_sha256"], "lock_sha256": sha((arena_folder / "lock.json").read_bytes())},
            "protocol_sha256": sha(part.encode("utf-8")), "numbers_sha256": sha(text.encode("utf-8")), "forecasts_sha256": sha(forecasts.encode("utf-8")),
            "level": config.LEVEL, "min_scored": config.MIN_SCORED, "min_industries": config.MIN_INDUSTRIES, "borrowed": list(config.BORROWED),
            "claims": [asdict(c) for c in config.CLAIMS], "shown": [list(s) for s in config.SHOWN], "read": dict(sorted(reads.seen.items())),
            "companies": [{"code": code, "target": t, "fy_end": ends[code], "why_not": why} for (code, t), why in sorted(reasons.items(), key=lambda x: (x[0][1], x[0][0]))]}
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
    if sha(protocol_part(protocol.read_text(encoding="utf-8")).encode("utf-8")) != lock.meta["protocol_sha256"]:
        fatal.append("docs/GUIDANCE.md, Part I")
    return fatal, [name for name in CODE if sha((root / name).read_bytes()) != lock.meta["read"].get(name)]
