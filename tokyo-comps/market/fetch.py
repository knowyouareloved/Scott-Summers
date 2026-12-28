"""Reports of one group of companies, downloaded once, read, checked, kept.

    python -m market.fetch --work DIR --census DIR --group reader [--also-quarters] [--budget-minutes 285]

Needs EDINET_API_KEY. The census says what exists; this asks for one document after another, oldest first, and
writes them in parts of PART reports. A part is two files: the kept lines, and then its ledger, which says for
every report what became of it, with the SHA-256 of the download and of the kept lines. The ledger is written
last: a part without one never happened, so a run that dies loses at most one part (about ten minutes) and the
next run goes on behind the last ledger. Downloads are not kept; whoever doubts a line can ask EDINET for the
document again and compare the checksum.

For the group `sealed` the kept lines go into a file that no reader here opens before `market/seal.py` lets it, and
nothing that could show a figure leaves the program: not in the log, not in the ledger, not in an error."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import random
import sys
import time
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any

from pipeline import archive as ar
from pipeline import edinet as ed
from pipeline import inyear as iy
from pipeline import panel as pn
from pipeline import parse as ps
from pipeline.facts import write_atomic

from . import census as ce
from . import gates, seal, split
from .polite import Gone, Polite, Stop

PART = 200
LINES = ("doc_id", "element", "context", "unit", "value")
ANNUAL = (ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED)
METRICS = ("revenue", "operating_income")
GIVE_UP = 3        # parts in which a report may fail before it is left alone
MARGIN = 14        # days behind EDINET's ten years in which a missing report is no surprise


def wanted(rows: Iterable[dict[str, str]], group: str, quarters: bool = False) -> list[dict[str, str]]:
    """What the half-year question needs: annual and half-year reports, amendments, and the quarterly reports
    whose number the list does not say. First- and third-quarter reports only when asked for."""
    return [r for r in rows if split.group(r["edinet_code"]) == group and r["csv"] == "1"
            and (quarters or ce.kind(r) != "other_quarters")]


class Parts:
    """The parts of one group: <root>/<group>/<n>.lines.gz (or .sealed) and <n>.ledger.json."""

    def __init__(self, work: Path, group: str):
        self.group, self.root = group, work / "parts" / group

    def ledgers(self) -> list[dict[str, Any]]:
        return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(self.root.glob("*.ledger.json"))]

    def lines_path(self, n: int) -> Path:
        return self.root / f"{n:05d}.{'sealed' if self.group == 'sealed' else 'lines.gz'}"

    def write(self, n: int, lines: str, labels: dict[str, str], reports: list[dict[str, Any]]) -> None:
        packed = gzip.compress(lines.encode(), 9, mtime=0)
        data = seal.close(packed) if self.group == "sealed" else packed
        write_atomic(self.lines_path(n), data)
        ledger = {"part": n, "group": self.group, "file": self.lines_path(n).name, "bytes": len(data),
                  "sha256": hashlib.sha256(data).hexdigest(), "labels": dict(sorted(labels.items())), "reports": reports}
        write_atomic(self.root / f"{n:05d}.ledger.json", json.dumps(ledger, ensure_ascii=False, indent=1) + "\n")

    def damaged(self) -> list[str]:
        return [led["file"] for led in self.ledgers()
                if hashlib.sha256((self.root / led["file"]).read_bytes()).hexdigest() != led["sha256"]]

    def reports(self) -> dict[str, dict[str, Any]]:
        """The last word on each report, with the number of parts it was tried in."""
        out: dict[str, dict[str, Any]] = {}
        for led in self.ledgers():
            for r in led["reports"]:
                out[r["doc_id"]] = {**r, "part": led["part"], "tried": out.get(r["doc_id"], {}).get("tried", 0) + 1}
        return out


def read(row: dict[str, str], data: bytes, cfg: dict[str, Any]) -> tuple[list[ps.Fact], dict[str, Any]]:
    """The kept lines of one download, and what may be said about it: counts, names of checks, yes and no."""
    keep = ar.keep if row["doc_type"] in ANNUAL else iy.keep
    facts = [f for f in ps.read_zip(data) if keep(f)]
    return facts, judge(row, facts, cfg, {"zip_bytes": len(data), "zip_sha256": hashlib.sha256(data).hexdigest()})


def judge(row: dict[str, str], facts: list[ps.Fact], cfg: dict[str, Any], download: dict[str, Any]) -> dict[str, Any]:
    """The ledger's entry for one report, from its kept lines."""
    said: dict[str, Any] = {"doc_id": row["doc_id"], "edinet_code": row["edinet_code"], "doc_type": row["doc_type"],
                            "listed_on": row["listed_on"], **download, "lines": len(facts), "status": "held"}
    if not facts:
        return {**said, "status": "empty"}
    reader = pn if row["doc_type"] in ANNUAL else iy
    meta = {"doc_id": row["doc_id"], "doc_type": row["doc_type"], "edinet_code": row["edinet_code"],
            "filing_date": (row["submitted"] or row["listed_on"])[:10], "period_start": row["period_start"] or None,
            "period_end": row["period_end"] or None}
    said["standard"] = ps.detect_accounting(ps.FactIndex(facts), cfg)
    try:
        rows = reader.filing_rows(row["sec_code"][:4], facts, meta, cfg)
    except (ValueError, KeyError) as e:
        return {**said, "read": "no", "why": type(e).__name__}   # its text could quote the report
    said["read"] = "yes"
    said["checks"] = {k: v for k, v in gates.check(rows, facts, meta).items() if v != "none"}
    said["gives"] = [m for m in METRICS if gates.has(rows, m)]
    return said


def as_lines(doc_id: str, facts: list[ps.Fact]) -> Iterator[str]:
    clean = lambda s: " ".join(s.split())  # noqa: E731
    seen = set()
    for f in facts:
        line = "\t".join((doc_id, f.element, f.context, f.unit, clean(f.raw)))
        if line not in seen:
            seen.add(line)
            yield line


def row_of(r: dict[str, str], status: str, why: str, day: object) -> dict[str, Any]:
    return {**{k: r[k] for k in ("doc_id", "edinet_code", "doc_type", "listed_on")}, "status": status, "why": why, "asked_on": str(day)}


def run(client: Any, rows: list[dict[str, str]], parts: Parts, deadline: float, size: int = PART,
        clock: Callable[[], float] = time.monotonic, log: Callable[..., None] = print, oldest: str = "") -> tuple[int, str]:
    """Fetch what is not held. Returns (reports left, why it ended). `oldest`: the first day EDINET still shows. What was
    listed before it gets the status `gone` without a question, and so does a clear no in the MARGIN days behind it:
    vanished reports stand together, and five noes in a row would end the run."""
    cfg = ps.load_elements()
    before = parts.reports()
    todo = [r for r in rows if r["doc_id"] not in before
            or (before[r["doc_id"]]["status"] == "failed" and before[r["doc_id"]]["tried"] < GIVE_UP)]
    todo.sort(key=lambda r: (r["listed_on"], r["doc_id"]))
    n = max((led["part"] for led in parts.ledgers()), default=0)
    header = "\t".join(LINES)
    edge = (dt.date.fromisoformat(oldest) + dt.timedelta(days=MARGIN)).isoformat() if oldest else ""
    if gone := [r for r in todo if r["listed_on"] < oldest]:
        n += 1
        parts.write(n, header + "\n", {}, [row_of(r, "gone", "older than ten years", client.today) for r in gone])
        todo = todo[len(gone):]
    log(f"{parts.group}: {len(todo)} of {len(rows)} reports to fetch, oldest first; {len(gone)} have left EDINET's ten years")
    for start in range(0, len(todo), size):
        lines, labels, ledger = [header], {}, []
        why = ""
        for row in todo[start:start + size]:
            if clock() >= deadline:
                why = "time budget reached"
                break
            try:
                facts, said = read(row, client.zip(row["doc_id"], old=row["listed_on"] < edge), cfg)
            except Stop as e:
                why = str(e)
                break
            except Gone:
                ledger.append(row_of(row, "gone", "NotFound", client.today))
                continue
            except Exception as e:  # one bad report must not lose the others; its text is not repeated, only the kind
                ledger.append(row_of(row, "failed", type(e).__name__, client.today))
                continue
            lines += as_lines(row["doc_id"], facts)
            labels.update({f.element: f.label for f in facts if f.label})
            ledger.append(said)
        if ledger:
            n += 1
            parts.write(n, "\n".join(lines) + "\n", labels, ledger)
            log(f"  part {n}: " + ", ".join(f"{c} {s}" for s, c in sorted(Counter(r["status"] for r in ledger).items()))
                + f", up to {ledger[-1]['listed_on']}")
        if why:
            return len(todo) - start - len(ledger), why
    failed = sum(r["status"] == "failed" for r in parts.reports().values())
    return 0, f"{failed} reports failed" if failed else ""


def lines_of(parts: Parts, led: dict[str, Any]) -> list[str]:
    data = (parts.root / led["file"]).read_bytes()
    return gzip.decompress(seal._unwrap(data) if parts.group == "sealed" else data).decode("utf-8").split("\n")[1:-1]


def ask_again(client: Any, parts: Parts, n: int, edge: str = "") -> tuple[int, int, int]:
    """(compared, other lines, other download): n held reports drawn by lot are fetched once more. What an earlier run left in a
    cache is compared with its own ledger only, and somebody who can write the cache can write both; EDINET they cannot."""
    held = {d: r for d, r in parts.reports().items() if r["status"] == "held" and r["listed_on"] >= edge}
    where, compared, other, download = {led["part"]: led for led in parts.ledgers()}, 0, 0, 0
    drawn = random.SystemRandom().sample(sorted(held), min(n, len(held)))
    for doc in drawn:
        try:
            data = client.zip(doc)
        except ed.EdinetError:      # withdrawn since, perhaps
            continue
        compared += 1
        keep = ar.keep if held[doc]["doc_type"] in ANNUAL else iy.keep
        now = set(as_lines(doc, [f for f in ps.read_zip(data) if keep(f)]))
        other += now != {x for x in lines_of(parts, where[held[doc]["part"]]) if x.startswith(doc + "\t")}
        download += hashlib.sha256(data).hexdigest() != held[doc]["zip_sha256"]
    return compared, other, download


def summary(parts: Parts) -> dict[str, Any]:
    """Counts only, so it can be published for a sealed group too."""
    got = parts.reports().values()
    held = [r for r in got if r["status"] == "held"]
    checks: dict[str, Counter[str]] = {c: Counter() for c in gates.CHECKS}
    for r in held:
        for c in gates.CHECKS:
            checks[c][r.get("checks", {}).get(c, "none")] += 1
    by: Counter[str] = Counter()
    for r in held:
        kind = "annual" if r["doc_type"] in ANNUAL else "in_year"
        by[f"{kind} {r['standard']} reports"] += 1
        for m in r.get("gives", []):
            by[f"{kind} {r['standard']} with {m}"] += 1
    return {"schema": "tokyo-comps/market-parts@1", "group": parts.group, "parts": len(parts.ledgers()),
            "reports": dict(sorted(Counter(r["status"] for r in got).items())),
            "companies": len({r["edinet_code"] for r in held}), "lines": sum(r["lines"] for r in held),
            "zip_bytes": sum(r["zip_bytes"] for r in held), "not_read": sum(r.get("read") == "no" for r in held),
            "checks": {c: dict(sorted(n.items())) for c, n in checks.items()}, "gives": dict(sorted(by.items())),
            "files": {led["file"]: led["sha256"] for led in parts.ledgers()}}


def read_reports(path: Path) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(gzip.decompress(path.read_bytes()).decode("utf-8"))))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--census", type=Path, required=True, help="the folder with reports.csv.gz")
    ap.add_argument("--group", choices=split.GROUPS, required=True)
    ap.add_argument("--also-quarters", action="store_true", help="first- and third-quarter reports too")
    ap.add_argument("--budget-minutes", type=float, default=285.0)
    ap.add_argument("--ask-again", type=int, default=0, metavar="N", help="first fetch N held reports once more and compare their lines")
    args = ap.parse_args(argv)
    rows = wanted(read_reports(args.census / "reports.csv.gz"), args.group, args.also_quarters)
    from .quality import why_not_sealed     # here, because quality.py reads what this file writes
    if args.group == "sealed" and (closed := why_not_sealed()):
        print("the sealed group is not fetched yet: " + "; ".join(closed), file=sys.stderr)
        return 1
    parts = Parts(args.work, args.group)
    if bad := parts.damaged():
        print(f"error: these parts are not what was written: {', '.join(bad)}", file=sys.stderr)
        return 1
    try:
        client = Polite()
    except ed.EdinetError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    oldest = ce.window(client.today)[0]
    if args.ask_again and parts.ledgers():
        try:
            compared, other, download = ask_again(client, parts, args.ask_again, (oldest + dt.timedelta(days=MARGIN)).isoformat())
        except Stop as e:
            print(f"error: {e}", file=sys.stderr)
            return 1
        print(f"{compared} held reports fetched again: {other} have other lines, {download} come as another download")
        if other:
            print("error: what is held is not what EDINET shows; delete the caches named reports-... (Actions, Caches) and start again", file=sys.stderr)
            return 1
    left, why = run(client, rows, parts, time.monotonic() + args.budget_minutes * 60,
                    oldest=oldest.isoformat())
    write_atomic(parts.root / "summary.json", json.dumps(summary(parts), ensure_ascii=False, indent=1) + "\n")
    print(f"{args.group}: {client.asked} requests, {client.bytes / 1e6:.0f} MB, {client.warned} answers 429, {left} reports left"
          + (f" ({why})" if why else ""))
    return 0 if not left or why == "time budget reached" else 1


if __name__ == "__main__":
    sys.exit(main())
