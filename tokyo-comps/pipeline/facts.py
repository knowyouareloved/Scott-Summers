"""The committed raw material: every number on the site can be rebuilt from it.

A run of the pipeline has two inputs, the annual reports and the share prices.
Both are saved in the repo, so `comps.json` is a pure function of files anyone
can read:

    data/facts/manifest.json     which filing each facts file came from
    data/facts/<code>.tsv        the filing's facts (element, context, value)
    data/quotes.json             prices, 52-week range and splits of the run

    python -m pipeline.build --from-facts    # no key, no network

The facts files are plain text on purpose: a restatement or a new filing shows
up as a readable diff. A filing has thousands of facts we never use (most text
notes, one row per shareholding), so `keep()` drops those and keeps every
number of this year and last year, the five-year summary table, and the few
notes we do read.

The first real run (December 2026) predates this module. It saved a keyword
filtered dump instead (data/debug/<code>.tsv, current year only), which misses
net income, net assets and the year end. Those few values are taken back from
the comps.json of the same run by `pipeline/recover.py` and live in
data/facts/recovered.tsv, one row each with a note on how it was recovered.
The manifest marks such files `"scope": "keyword"`; the next refresh replaces
them with full ones (`"scope": "full"`).
"""
from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import tempfile
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .parse import Fact

HEADER = ("element_id", "label", "context", "unit", "value")
MANIFEST = "manifest.json"
RECOVERED = "recovered.tsv"

# Bigger than any filing seen so far; a file over this is a sign that keep()
# lets something through that it should not. The build warns, it doesn't fail.
SIZE_BUDGET = 600_000

KEEP_CONTEXTS = re.compile(r"^(CurrentYear|Prior1Year|FilingDate)(Duration|Instant)")
# One row per shareholder, per officer, or per stock held: never used.
DROP_MEMBERS = re.compile(r"_(Row\d+|No\d+MajorShareholders)Member")
DROP_ELEMENTS = re.compile(r"TextBlock$|(ReportingCompany|LargestHoldingCompany)$|DirectorsAndOtherOfficers")
# Row 1 of the treasury-share table is the company itself, which we do need.
OWN_SHARES = re.compile(r"^(TotalNumberOfShares|NumberOfSharesHeldInOwnName).*TreasurySharesEtc$")
# The five-year summary table (経営指標等): the only history a single filing holds.
SUMMARY = re.compile(r"(SummaryOfBusinessResults|KeyFinancialData)$")  # the second is Toyota and Sony
SUMMARY_CONTEXTS = re.compile(r"^Prior[1-4]Year(Duration|Instant)(_NonConsolidatedMember)?$")
# The notes and commentary that something in this repo reads: debt and leases
# (pipeline/notes.py and checks.py), the capital history (class shares), and the
# management commentary that the research scripts take the finance arm from.
NOTES = re.compile(
    r"^(Notes\w*(Borrow|Bonds|Debt|InterestBearing|Lease|Other\w*Financial(Liab|Assets)|FinancialAndOtherTrade|"
    r"CashAndCashEquivalents|CashFlowInfo|DiscontinuedOperations|EarningsPerShare)|"
    r"\w*DetailedScheduleOf(Borrowings|CorporateBonds)|ChangesInNumberOfIssuedShares|"
    r"ManagementAnalysisOfFinancialPosition)\w*TextBlock$")


@dataclass
class Filing:
    """The facts of one annual report plus where they came from."""
    facts: list[Fact]
    meta: dict[str, Any] = field(default_factory=dict)

    @property
    def complete(self) -> bool:
        """True when a missing line means the filing really doesn't tag it."""
        return self.meta.get("scope") == "full"


def write_atomic(path: Path, content: str | bytes) -> None:
    """Write next to the target, then rename: a reader (or a killed job) sees
    the old file or the new one, never half of one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(content.encode("utf-8") if isinstance(content, str) else content)
        os.chmod(tmp, 0o644)  # mkstemp makes files private; these are public data
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def write_json(path: Path, obj: Any, indent: int = 1, sort_keys: bool = False) -> None:
    write_atomic(path, json.dumps(obj, ensure_ascii=False, indent=indent, sort_keys=sort_keys) + "\n")


def read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


# -- TSV ----------------------------------------------------------------------
def keep(f: Fact) -> bool:
    """Is this fact worth committing? Numbers (and the "－" that says a line is
    empty) for this year and last year, plus the short DEI facts that say which
    accounting standard and year end the filing uses."""
    if NOTES.match(f.local):
        return f.context.startswith(("CurrentYear", "FilingDate")) and bool(f.raw.strip())
    if SUMMARY.search(f.local) and SUMMARY_CONTEXTS.match(f.context):
        return f.number() is not None or f.is_dash
    if f.context == "CurrentYearInstant_Row1Member" and OWN_SHARES.match(f.local):
        return True
    if not KEEP_CONTEXTS.match(f.context) or DROP_MEMBERS.search(f.context) or DROP_ELEMENTS.search(f.local):
        return False
    if f.element.startswith("jpdei_cor:"):
        return 0 < len(f.raw.strip()) <= 100
    return f.number() is not None or f.is_dash


def _clean(text: str) -> str:
    return re.sub(r"[\t\r\n]+", " ", text).strip()


def to_tsv(facts: Iterable[Fact]) -> str:
    out = ["\t".join(HEADER)]
    seen: set[str] = set()
    for f in facts:
        row = "\t".join((f.element, _clean(f.label), f.context, f.unit, _clean(f.raw)))
        if row not in seen:
            seen.add(row)
            out.append(row)
    return "\n".join(out) + "\n"


def from_tsv(text: str) -> list[Fact]:
    rows = csv.reader(text.split("\n"), delimiter="\t", quoting=csv.QUOTE_NONE)
    header = next(rows, None)
    if header is None or tuple(header[:5]) != HEADER:
        raise ValueError(f"not a facts file: header {header}")
    return [Fact(element=r[0], context=r[2], unit=r[3], raw=r[4], label=r[1]) for r in rows if len(r) >= 5]


# -- the store ----------------------------------------------------------------
class FactStore:
    """Reads and writes data/facts/. Nothing is written until `save()`."""

    def __init__(self, root: Path):
        self.root = root
        self.manifest: dict[str, dict[str, Any]] = read_json(root / MANIFEST, {})
        self._pending: dict[str, str] = {}
        self._superseded: list[Path] = []

    def put(self, code: str, facts: Iterable[Fact], filing: dict[str, Any], fetched_at: str) -> Filing:
        text = to_tsv(f for f in facts if keep(f))
        self._pending[code] = text
        old = self.manifest.get(code, {}).get("file")
        if old and old != f"{code}.tsv":
            self._superseded.append(self.root / old)  # the keyword dump this replaces
        self.manifest[code] = {
            "doc_id": filing["doc_id"], "doc_type": filing.get("doc_type"),
            "edinet_code": filing.get("edinet_code"), "filing_date": filing.get("filing_date"),
            "period_end": filing.get("period_end"), "fetched_at": fetched_at,
            "file": f"{code}.tsv", "scope": "full",
            "rows": text.count("\n") - 1, "sha256": hashlib.sha256(text.encode()).hexdigest(),
        }
        return Filing(from_tsv(text), self.manifest[code])

    def get(self, code: str) -> Filing | None:
        meta = self.manifest.get(code)
        if meta is None:
            return None
        text = self._pending.get(code)
        if text is None:
            text = (self.root / meta["file"]).read_text(encoding="utf-8")
            if hashlib.sha256(text.encode()).hexdigest() != meta["sha256"]:
                raise ValueError(f"{code}: {meta['file']} does not match its checksum in {MANIFEST}")
        facts = from_tsv(text)
        if meta.get("recovered"):
            facts += self.recovered(code)
        return Filing(facts, meta)

    def recovered(self, code: str) -> list[Fact]:
        text = (self.root / RECOVERED).read_text(encoding="utf-8")
        lines = [x for x in text.split("\n") if not x.startswith("#")]
        rows = csv.DictReader(lines, delimiter="\t", quoting=csv.QUOTE_NONE)
        return [Fact(element=r["element_id"], context=r["context"], unit=r["unit"], raw=r["value"],
                     label=r["how"]) for r in rows if r["code"] == code]

    def oversized(self) -> list[str]:
        return [c for c, t in self._pending.items() if len(t.encode()) > SIZE_BUDGET]

    def save(self) -> None:
        for code, text in self._pending.items():
            write_atomic(self.root / f"{code}.tsv", text)
        write_json(self.root / MANIFEST, self.manifest, sort_keys=True)
        for path in self._superseded:
            path.unlink(missing_ok=True)
        self._pending.clear()
        self._superseded.clear()
