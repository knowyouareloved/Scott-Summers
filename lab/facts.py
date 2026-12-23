"""The history panel as a forecaster may see it: only what had been filed by a given day.

Input is `facts.csv` and `companies.csv` of the pipeline's history panel (one row per document,
element and context, with the day the document was filed). The convenience view `panel.csv`
holds restated values and is never read here.

Three ideas carry the whole module (docs/RESEARCH.md, sections 2 and 3):

* `Facts.as_of(day)` returns a panel that holds only the documents filed on or before `day`.
  Every forecast is made from such a panel and from nothing else, so a later restatement
  cannot reach an earlier forecast by construction. tests/test_lab_leak.py plants absurd
  later values and checks that no forecast moves.
* A growth rate is always measured inside one document: the report for year s gives year
  s - 1 again on its own basis (a move to IFRS, a sold business, a corrected figure), so a
  change of definition between two filings is not mistaken for growth. History uses the
  latest document known that holds both years; the truth a forecast is scored against uses
  the first annual report for the target year.
* A year pair that cannot be compared is never a growth observation: a year that is not twelve
  months long, a missing year, revenue that is not positive, or Japanese-GAAP revenue across
  the first fiscal year that starts on or after 1 April 2021.
"""
from __future__ import annotations

import csv
import datetime as dt
import math
from bisect import bisect_right
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Mapping

from . import config

REVENUE = "revenue"
OPERATING_INCOME = "operating_income"
ANNUAL, AMENDMENT = "120", "130"
_ASBJ29 = dt.date.fromisoformat(config.ASBJ29_FROM)

Key = tuple[str, dt.date, str, str]            # metric, fiscal year end, standard, scope


def cohort_of(fiscal_year_end: dt.date) -> int:
    """The Japanese "FY": a year ending April to December of Y, or January to March of Y + 1, is cohort Y."""
    return fiscal_year_end.year if fiscal_year_end.month >= 4 else fiscal_year_end.year - 1


def consecutive(earlier: dt.date, later: dt.date) -> bool:
    lo, hi = config.YEAR_DAYS
    return lo <= (later - earlier).days <= hi


def crosses_asbj29(previous_end: dt.date, standard: str) -> bool:
    """Whether the fiscal year that starts the day after `previous_end` is the first under the 2021 revenue rule."""
    if standard != "JGAAP":
        return False
    start = previous_end + dt.timedelta(days=1)
    return _ASBJ29 <= start < _ASBJ29.replace(year=_ASBJ29.year + 1)


@dataclass(frozen=True)
class Value:
    value: float
    months: int
    from_statement: bool


@dataclass
class Document:
    doc_id: str
    code: str
    doc_type: str
    filed_on: dt.date
    fiscal_year_end: dt.date                    # the year the document reports on
    values: dict[Key, Value] = field(default_factory=dict)

    @property
    def order(self) -> tuple[dt.date, str, str]:
        """Filing order; an amendment filed on the day of its original comes after it."""
        return self.filed_on, self.doc_type, self.doc_id

    def bases(self, metric: str, year_end: dt.date) -> list[tuple[str, str]]:
        """The (standard, scope) pairs under which this document states `metric` for the year, consolidated first."""
        found = [(standard, scope) for (m, end, standard, scope) in self.values if m == metric and end == year_end]
        return sorted(found, key=lambda basis: (basis[1] != "consolidated", basis[0]))

    def get(self, metric: str, year_end: dt.date, standard: str, scope: str) -> Value | None:
        return self.values.get((metric, year_end, standard, scope))

    def year_ends(self, metric: str) -> list[dt.date]:
        return sorted({end for (m, end, _, _) in self.values if m == metric})


@dataclass(frozen=True)
class Observation:
    """One usable year of a target for one company, as known in some panel."""
    year_end: dt.date
    cohort: int
    value: float
    doc_id: str
    standard: str


class Facts:
    """Documents by company in filing order. Immutable in use: `as_of` returns a new, smaller panel."""

    def __init__(self, documents: Iterable[Document], sector: Mapping[str, str], synthetic: bool = False) -> None:
        self.sector = dict(sector)
        self.synthetic = synthetic
        self.by_code: dict[str, list[Document]] = {}
        for document in sorted(documents, key=lambda d: (d.code, d.order)):
            self.by_code.setdefault(document.code, []).append(document)
        # A company's history depends only on which of its documents are visible, so panels cut from one
        # root share the work: the key holds how many of the company's documents the panel has.
        self._history: dict[tuple[str, str, int], list[Observation]] = {}

    @property
    def codes(self) -> list[str]:
        return sorted(self.by_code)

    def documents(self) -> list[Document]:
        return [document for code in self.codes for document in self.by_code[code]]

    def as_of(self, day: dt.date) -> "Facts":
        """The panel as it stood at the end of `day`: documents filed later do not exist in it."""
        cut = Facts((), self.sector, self.synthetic)
        for code, documents in self.by_code.items():
            visible = documents[:bisect_right([d.filed_on for d in documents], day)]
            if visible:
                cut.by_code[code] = visible
        cut._history = self._history
        return cut

    def sector_of(self, code: str) -> str:
        return self.sector.get(code, "")

    # ---- what a forecaster may use ----

    def growth_history(self, code: str) -> list[Observation]:
        """Log revenue growth into each year, from the latest document that holds that year and the one before."""
        key = (code, "G", len(self.by_code.get(code, ())))
        if key not in self._history:
            found: dict[dt.date, Observation] = {}
            for document in reversed(self.by_code.get(code, [])):
                for year_end in document.year_ends(REVENUE):
                    if year_end in found:
                        continue
                    growth = _growth_inside(document, year_end, 1)
                    if growth is not None:
                        found[year_end] = Observation(year_end, cohort_of(year_end), growth[0], document.doc_id, growth[1])
            self._history[key] = [found[end] for end in sorted(found)]
        return self._history[key]

    def margin_history(self, code: str) -> list[Observation]:
        """Operating margin of each year, both figures from the latest document that holds them."""
        key = (code, "M", len(self.by_code.get(code, ())))
        if key not in self._history:
            found: dict[dt.date, Observation] = {}
            for document in reversed(self.by_code.get(code, [])):
                for year_end in document.year_ends(OPERATING_INCOME):
                    if year_end in found:
                        continue
                    margin = _margin_inside(document, year_end)
                    if margin is not None:
                        found[year_end] = Observation(year_end, cohort_of(year_end), margin[0], document.doc_id, margin[1])
            self._history[key] = [found[end] for end in sorted(found)]
        return self._history[key]

    def history(self, code: str, target: str) -> list[Observation]:
        return self.growth_history(code) if target == "G" else self.margin_history(code)

    def revenue_known(self, code: str, year_end: dt.date) -> tuple[float, str] | None:
        """Revenue of a year as the latest document in this panel states it -> (value, doc_id)."""
        for document in reversed(self.by_code.get(code, [])):
            for standard, scope in document.bases(REVENUE, year_end):
                value = document.get(REVENUE, year_end, standard, scope)
                if value is not None and value.months == 12 and value.value > 0:
                    return value.value, document.doc_id
        return None

    # ---- the calendar of the backtest (read from the whole panel, never from an as-of one) ----

    def first_report(self, code: str, year_end: dt.date) -> Document | None:
        """The first annual report a company filed for a fiscal year; an amendment is never it."""
        for document in self.by_code.get(code, []):
            if document.doc_type == ANNUAL and document.fiscal_year_end == year_end:
                return document
        return None

    def reported_years(self, code: str) -> list[dt.date]:
        return sorted({d.fiscal_year_end for d in self.by_code.get(code, []) if d.doc_type == ANNUAL})

    def year_after(self, code: str, year_end: dt.date, steps: int) -> dt.date | None:
        """The fiscal year end `steps` years after `year_end`, if the company reported every year on the way."""
        years = self.reported_years(code)
        current = year_end
        for _ in range(steps):
            following = [end for end in years if consecutive(current, end)]
            if not following:
                return None
            current = following[0]
        return current


def _growth_inside(document: Document, year_end: dt.date, steps: int) -> tuple[float, str] | None:
    """log(revenue of `year_end` / revenue `steps` years before), all from one document, one standard, one scope.

    None when a year on the way is missing, is not twelve months, has no positive revenue, or the span
    crosses the first year of the 2021 revenue rule under Japanese GAAP.
    """
    for standard, scope in document.bases(REVENUE, year_end):
        ends = [end for end in document.year_ends(REVENUE) if document.get(REVENUE, end, standard, scope) is not None]
        chain = [year_end]
        for _ in range(steps):
            before = [end for end in ends if consecutive(end, chain[-1])]
            if not before:
                break
            chain.append(before[-1])
        if len(chain) != steps + 1:
            continue
        values = [document.values[(REVENUE, end, standard, scope)] for end in chain]
        if any(v.months != 12 or not v.value > 0 for v in values):
            continue
        if any(crosses_asbj29(earlier, standard) for earlier in chain[1:]):
            continue
        return math.log(values[0].value / values[-1].value), standard
    return None


def _margin_inside(document: Document, year_end: dt.date) -> tuple[float, str] | None:
    for standard, scope in document.bases(OPERATING_INCOME, year_end):
        income = document.get(OPERATING_INCOME, year_end, standard, scope)
        revenue = document.get(REVENUE, year_end, standard, scope)
        if income is None or revenue is None or income.months != 12 or revenue.months != 12 or not revenue.value > 0:
            continue
        return income.value / revenue.value, standard
    return None


NO_REPORT, NOT_COMPARABLE = "no_report", "not_comparable"


def truth(facts: Facts, code: str, base_year_end: dt.date, target: str, horizon: int,
          revenue_at_origin: float | None = None) -> tuple[float, Document] | str:
    """What a forecast made after the report for `base_year_end` is scored against, and the document it is in.

    G: log growth over `horizon` years, both ends from the first annual report for the target year.
    M: operating income / revenue of the target year, from that report.
    P: operating income of the target year (that report) / revenue of the base year as known at the origin.
    Instead of a value: NO_REPORT when the report does not exist (yet), NOT_COMPARABLE when it does and
    the pair may not be compared (section 2 of the paper lists why).
    """
    target_end = facts.year_after(code, base_year_end, horizon)
    report = None if target_end is None else facts.first_report(code, target_end)
    if target_end is None or report is None:
        return NO_REPORT
    if target == "G":
        growth = _growth_inside(report, target_end, horizon)
        return NOT_COMPARABLE if growth is None else (growth[0], report)
    margin = _margin_inside(report, target_end)
    if margin is None:
        return NOT_COMPARABLE
    if target == "M":
        return margin[0], report
    if target == "P":
        if revenue_at_origin is None or not revenue_at_origin > 0:
            return NOT_COMPARABLE
        for standard, scope in report.bases(OPERATING_INCOME, target_end):
            income = report.get(OPERATING_INCOME, target_end, standard, scope)
            if income is not None and income.months == 12:
                return income.value / revenue_at_origin, report
        return NOT_COMPARABLE
    raise ValueError(f"unknown target {target!r}")


# ---------- reading the pipeline's files ----------

def read(directory: str | Path) -> Facts:
    """facts.csv + companies.csv (+ manifest.json for the synthetic flag) of a history panel directory."""
    import json

    directory = Path(directory)
    sector: dict[str, str] = {}
    with open(directory / "companies.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            sector[row["code"]] = row["sector"]
    documents: dict[str, Document] = {}
    with open(directory / "facts.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["metric"] not in (REVENUE, OPERATING_INCOME) or row["value"] == "":
                continue
            document = documents.get(row["doc_id"])
            if document is None:
                document = documents[row["doc_id"]] = Document(
                    row["doc_id"], row["code"], row["doc_type"], dt.date.fromisoformat(row["filed_on"]),
                    dt.date.fromisoformat(row["doc_fiscal_year_end"]))
            add_value(document, row["metric"], dt.date.fromisoformat(row["fiscal_year_end"]), row["standard"],
                      row["scope"], float(row["value"]), int(float(row["period_months"] or 12)), row["source"] == "statement")
    manifest = directory / "manifest.json"
    synthetic = bool(json.loads(manifest.read_text(encoding="utf-8")).get("synthetic")) if manifest.exists() else False
    return Facts(documents.values(), sector, synthetic)


def add_value(document: Document, metric: str, year_end: dt.date, standard: str, scope: str, value: float,
              months: int = 12, from_statement: bool = True) -> None:
    """Inside one document a figure from the statements wins over the same figure from the summary table."""
    key = (metric, year_end, standard, scope)
    held = document.values.get(key)
    if held is None or (from_statement and not held.from_statement):
        document.values[key] = Value(value, months, from_statement)
