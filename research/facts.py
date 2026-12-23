"""Read the committed raw facts of each filing.

The pipeline's manifest (data/facts/manifest.json) says which file holds a
company's facts and which filing they came from. Without it, the first keyword
dump in data/debug is used.

Deliberately independent of pipeline/parse.py: the point of research/ is to
reach the same numbers by a second route. Standard library only.
"""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEBUG = ROOT / "data" / "debug"
YEAR, END, FILED = "CurrentYearDuration", "CurrentYearInstant", "FilingDateInstant"


def source(code: str) -> tuple[Path, str | None]:
    """The facts file of a company and the filing (doc_id) it was made from."""
    manifest = ROOT / "data" / "facts" / "manifest.json"
    if manifest.exists():
        entry = json.loads(manifest.read_text(encoding="utf-8")).get(code)
        if entry:
            return (manifest.parent / entry["file"]).resolve(), entry.get("doc_id")
    return DEBUG / f"{code}.tsv", None


def to_number(raw: str) -> float | None:
    raw = raw.strip().replace(",", "")
    if raw in ("", "-", "－", "―", "—"):
        return None
    try:
        return float(raw)
    except ValueError:
        return None


class Filing:
    """All facts of one annual report, looked up by (element, context)."""

    def __init__(self, code: str, path: Path | None = None):
        self.code = code
        path = path or source(code)[0]
        self.facts: dict[tuple[str, str], str] = {}
        for line in path.read_text(encoding="utf-8").split("\n")[1:]:
            cells = line.split("\t")
            if len(cells) >= 5:
                self.facts.setdefault((cells[0], cells[2]), cells[4])

    def number(self, element: str, context: str) -> float | None:
        return to_number(self.facts.get((element, context), ""))

    def first(self, options: list[tuple[str, str]]) -> tuple[float | None, str | None]:
        """Value and element of the first (element, context) that is reported."""
        for element, context in options:
            value = self.number(element, context)
            if value is not None:
                return value, element
        return None, None

    def segment(self, element: str, member: str, base: str) -> float | None:
        """A segment figure; `member` is a regex on the segment part of the context."""
        for (el, context), raw in self.facts.items():
            if el == element and context.startswith(base + "_") and re.search(member, context):
                return to_number(raw)
        return None

    def text(self, ending: str) -> str:
        """The first text block whose element ends with `ending`, with full-width
        digits turned into ordinary ones (１兆 -> 1兆)."""
        for (el, _), raw in self.facts.items():
            if el.endswith(ending):
                return unicodedata.normalize("NFKC", raw)
        return ""


def table_numbers(text: str) -> list[float]:
    """Numbers of a table whose cells were glued together: '6,090,9579,885,097'
    is 6,090,957 then 9,885,097, because every comma is followed by exactly
    three digits. △ marks a negative. In the unit of the table (usually ¥m)."""
    return [float(m.replace(",", "").replace("△", "-")) for m in re.findall(r"△?\d{1,3}(?:,\d{3})+", text)]


def yen_words(text: str) -> float | None:
    """'12兆2,527億円' -> 12,252,700,000,000."""
    m = re.search(r"(?:(\d+)兆)?(?:([\d,]+)億)?円", text)
    if not m or not (m[1] or m[2]):
        return None
    return int(m[1] or 0) * 1e12 + int((m[2] or "0").replace(",", "")) * 1e8


def load_comps(path: Path = ROOT / "data" / "comps.json") -> dict:
    return json.loads(path.read_text(encoding="utf-8"))["companies"]
