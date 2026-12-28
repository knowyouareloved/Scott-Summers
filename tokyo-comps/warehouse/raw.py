"""The raw layer: the parts of market/fetch.py, taken as they are, and the reports of our 136 brought into the same form.

Nothing here opens a sealed part. `sources` names the parts a build may read, and `whose` says for each report who
filed it, asked in three places that do not depend on each other: EDINET's list, the ledger, and the report's own first page."""
from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from market import seal, split
from market.fetch import LINES, PART, Parts, as_lines
from market.seal import Sealed
from pipeline import archive as ar
from pipeline import inyear as iy

DATA = Path(__file__).resolve().parents[1] / "data"
FROZEN = (DATA / "history", DATA / "inyear")
LIVE = (DATA / "live" / "history", DATA / "live" / "inyear")
OPEN = ("reader", "workshop")


def ours(out: Path, folders: Iterable[Path] = (*FROZEN, *LIVE)) -> tuple[Parts, list[dict[str, str]]]:
    """Our kept reports as parts of the group `known`, and their entries as a census lists them. Reports already in a part stay
    there; new ones go into new parts, oldest first."""
    parts, entries, todo = Parts(out, "known"), [], []
    have = parts.reports()
    for folder in folders:
        archive = iy.archive_of(folder) if folder.name == "inyear" else ar.Archive(folder)
        for doc, m in archive.index["filings"].items():
            if m["status"] != "held" or m["code"] in archive.rejected():
                continue
            entries.append({"listed_on": m["filing_date"], "doc_id": doc, "doc_type": m["doc_type"], "edinet_code": m["edinet_code"],
                            "sec_code": m["code"] + "0", "filer_name": m["filer_name"], "submitted": m["filing_date"], "description": m["description"],
                            **{k: m.get(k) or "" for k in ("period_start", "period_end", "parent_doc_id")}, "csv": "1"})
            if doc not in have:
                todo.append((m["filing_date"], doc, m, archive))
    todo.sort(key=lambda t: t[:2])
    first = max((led["part"] for led in parts.ledgers()), default=0) + 1
    for n, start in enumerate(range(0, len(todo), PART), first):
        text, ledger = ["\t".join(LINES)], []
        for day, doc, m, archive in todo[start:start + PART]:
            text += as_lines(doc, archive.facts(doc))
            ledger.append({"doc_id": doc, "edinet_code": m["edinet_code"], "doc_type": m["doc_type"], "listed_on": day, "status": "held"})
        parts.write(n, "\n".join(text) + "\n", {}, ledger)
    return parts, entries


def opened(work: Path, manifest: Path) -> Parts:
    """The sealed group after its one opening: only if the opening has finished, and only the very lines that were sealed."""
    log, beside = manifest.with_name("OPENING.json"), manifest.with_name("OPENED.json")
    if not log.is_file() or not beside.is_file() or not json.loads(log.read_text(encoding="utf-8")).get("finished"):
        raise Sealed("the opening has not finished (docs/UNSEEN.md)")
    if json.loads(beside.read_text(encoding="utf-8"))["manifest_sha256"] != seal.sha(manifest):
        raise Sealed("this is not the manifest that was opened")
    files = json.loads(manifest.read_text(encoding="utf-8"))["files"]
    parts = Parts(work, "opened")
    now = {led["file"].replace(".lines.gz", ".sealed"): hashlib.sha256(seal.close((parts.root / led["file"]).read_bytes())).hexdigest()
           for led in parts.ledgers()}
    if now != files:
        raise Sealed("the opened parts are not those that were sealed")
    return parts


def sources(raw: Path, work: Path | None, manifest: Path | None = None) -> list[Parts]:
    out = [Parts(raw, "known"), *(Parts(work, g) for g in OPEN if work)]
    if manifest:
        if not work:
            raise ValueError("--opened goes with --parts")
        out.append(opened(work, manifest))
    for parts in out:
        if bad := parts.damaged():
            raise ValueError(f"{parts.group}: not what was written: {', '.join(bad)}")
    return out


def whose(group: str, filers: Iterable[str]) -> None:
    """Stop if anybody named here belongs to another group than the parts say."""
    want = "sealed" if group == "opened" else group
    for code in filers:
        if (got := split.group(code)) != want:
            word = "a sealed company" if got == "sealed" else f"a company of the group {got}"
            raise Sealed(f"the parts of the group {group} hold a report of {word} ({code}): nothing is built from them")


def entry(r: dict[str, Any]) -> tuple[str, ...]:
    """What the reader is told about a report besides its lines."""
    return (r["doc_id"], r["doc_type"], r["edinet_code"], (r["submitted"] or r["listed_on"])[:10], r["period_start"], r["period_end"])
