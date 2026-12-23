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

Two sources inside a report are kept apart (Part I-A of the paper, A13): the five-year table
("summary") and the statements. Growth is read from the table, whose columns share one
definition; margin and the profit ratio from the statements. Some retailers print operating
revenue in one and net sales in the other, and a ratio must not mix them.

"Latest" among documents (A12) means: the report for the latest fiscal year first, then the
later filing day, then an amendment over its original. An amendment filed late to an old
report does not override what a newer annual report says about the same year.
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

OPERATING_MARGIN = "operating_margin"
SUMMARY, STATEMENT = "summary", "statement"
Key = tuple[str, dt.date, str, str, str]       # metric, fiscal year end, standard, scope, source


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
    regular: bool = True                        # a twelve-month year (A14: the year's own report says when it is not)
    marks: frozenset[str] = frozenset()         # the pipeline's flags the paper counts (MARKS): never used to forecast or to score


@dataclass
class Document:
    doc_id: str
    code: str
    doc_type: str
    filed_on: dt.date
    fiscal_year_end: dt.date                    # the year the document reports on
    values: dict[Key, Value] = field(default_factory=dict)
    _scope: str | None = field(default=None, repr=False, compare=False)       # caches; add_value() clears them
    _own: frozenset[str] | None = field(default=None, repr=False, compare=False)

    @property
    def order(self) -> tuple[dt.date, str, str]:
        """Filing order; an amendment filed on the day of its original comes after it."""
        return self.filed_on, self.doc_type, self.doc_id

    @property
    def vintage(self) -> tuple[dt.date, dt.date, str, str]:
        """What "latest" means among documents that state the same year (A12)."""
        return self.fiscal_year_end, self.filed_on, self.doc_type, self.doc_id

    def scope(self) -> str:
        """Consolidated where the document has it; parent-only figures for a company that files nothing else (A15)."""
        if self._scope is None:
            self._scope = "consolidated" if any(key[3] == "consolidated" for key in self.values) else "nonconsolidated"
        return self._scope

    def standards(self, metric: str, year_end: dt.date, source: str) -> list[str]:
        """The standards under which this document states `metric` for the year, its own (that of its newest year) first."""
        scope = self.scope()
        if self._own is None:
            self._own = frozenset(key[2] for key in self.values if key[1] == self.fiscal_year_end and key[3] == scope)
        own = self._own
        found = {key[2] for key in self.values if key[0] == metric and key[1] == year_end and key[3] == scope and key[4] == source}
        return sorted(found, key=lambda standard: (standard not in own, standard))

    def get(self, metric: str, year_end: dt.date, standard: str, source: str) -> Value | None:
        return self.values.get((metric, year_end, standard, self.scope(), source))

    def year_ends(self, metric: str) -> list[dt.date]:
        return sorted({key[1] for key in self.values if key[0] == metric})


@dataclass(frozen=True)
class Observation:
    """One usable year of a target for one company, as known in some panel."""
    year_end: dt.date
    cohort: int
    value: float
    doc_id: str
    standard: str
    suspect: bool = False                       # built from a column the pipeline marks as a possible part-year (Part I-B, B2)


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

    def latest_first(self, code: str) -> list[Document]:
        return sorted(self.by_code.get(code, ()), key=lambda d: d.vintage, reverse=True)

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
            for document in self.latest_first(code):
                for year_end in document.year_ends(REVENUE):
                    if year_end in found:
                        continue
                    growth = _growth_inside(document, year_end, 1)
                    if growth is not None:
                        found[year_end] = Observation(year_end, cohort_of(year_end), growth[0], document.doc_id, growth[1],
                                                      SUSPECT in growth_marks(document, year_end, 1))
            self._history[key] = [found[end] for end in sorted(found)]
        return self._history[key]

    def margin_history(self, code: str) -> list[Observation]:
        """Operating margin of each year, both figures from the latest document that holds them."""
        key = (code, "M", len(self.by_code.get(code, ())))
        if key not in self._history:
            found: dict[dt.date, Observation] = {}
            for document in self.latest_first(code):
                for year_end in sorted(set(document.year_ends(OPERATING_INCOME)) | set(document.year_ends(OPERATING_MARGIN))):
                    if year_end in found:
                        continue
                    margin = _margin_inside(document, year_end)
                    if margin is not None:
                        found[year_end] = Observation(year_end, cohort_of(year_end), margin[0], document.doc_id, margin[1])
            self._history[key] = [found[end] for end in sorted(found)]
        return self._history[key]

    def history(self, code: str, target: str) -> list[Observation]:
        return self.growth_history(code) if target == "G" else self.margin_history(code)

    def revenue_known(self, code: str, year_end: dt.date, source: str) -> tuple[float, str] | None:
        """Revenue of a year in the table or in the statements, as the latest document here states it -> (value, doc_id)."""
        for document in self.latest_first(code):
            for standard in document.standards(REVENUE, year_end, source):
                value = document.get(REVENUE, year_end, standard, source)
                if value is not None and value.regular and value.value > 0:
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


def _growth_chain(document: Document, year_end: dt.date, steps: int, asbj29: bool = True) -> tuple[list[Value], str] | None:
    """The revenue of `year_end` and of each of the `steps` years before it (newest first), from one document, one
    source, one standard: the five-year table first, the statements if the table cannot give it.

    None when a year on the way is missing, is not twelve months, has no positive revenue, or the span crosses the
    first year of the 2021 revenue rule under Japanese GAAP.
    """
    for source in (SUMMARY, STATEMENT):
        for standard in document.standards(REVENUE, year_end, source):
            ends = [end for end in document.year_ends(REVENUE) if document.get(REVENUE, end, standard, source) is not None]
            chain = [year_end]
            for _ in range(steps):
                before = [end for end in ends if consecutive(end, chain[-1])]
                if not before:
                    break
                chain.append(before[-1])
            if len(chain) != steps + 1:
                continue
            values = [document.values[(REVENUE, end, standard, document.scope(), source)] for end in chain]
            if any(not v.regular or not v.value > 0 for v in values):
                continue
            if asbj29 and any(crosses_asbj29(earlier, standard) for earlier in chain[1:]):
                continue
            return values, standard
    return None


def _growth_inside(document: Document, year_end: dt.date, steps: int, asbj29: bool = True) -> tuple[float, str] | None:
    """log(revenue of `year_end` / revenue `steps` years before), all from one document (see _growth_chain)."""
    chain = _growth_chain(document, year_end, steps, asbj29)
    return None if chain is None else (math.log(chain[0][0].value / chain[0][-1].value), chain[1])


IFRS15, SUSPECT = "ifrs15_first_year", "suspect_period"
MARKS = frozenset({IFRS15, SUSPECT})


def growth_marks(document: Document, year_end: dt.date, steps: int) -> set[str]:
    """Which of the counted flags a growth pair carries (Part I-B): IFRS15 when one of the later years is a company's
    first under IFRS 15 (so the pair crosses the change), SUSPECT when any year of it is a possible part-year."""
    chain = _growth_chain(document, year_end, steps, asbj29=False)
    if chain is None:
        return set()
    values = chain[0]
    found = set()
    if any(IFRS15 in v.marks for v in values[:-1]):
        found.add(IFRS15)
    if any(SUSPECT in v.marks for v in values):
        found.add(SUSPECT)
    return found


def _margin_inside(document: Document, year_end: dt.date) -> tuple[float, str] | None:
    """Operating income / revenue of one year, both from one source of one document: the statements first."""
    for source in (STATEMENT, SUMMARY):
        for standard in document.standards(OPERATING_INCOME, year_end, source) or document.standards(OPERATING_MARGIN, year_end, source):
            ratio = document.get(OPERATING_MARGIN, year_end, standard, source)
            if ratio is not None:                           # the pipeline's own ratio, made the same way
                if ratio.regular:
                    return ratio.value, standard
                continue
            income = document.get(OPERATING_INCOME, year_end, standard, source)
            revenue = document.get(REVENUE, year_end, standard, source)
            if income is None or revenue is None or not income.regular or not revenue.regular or not revenue.value > 0:
                continue
            return income.value / revenue.value, standard
    return None


NO_REPORT, NOT_COMPARABLE = "no_report", "not_comparable"


def truth(facts: Facts, code: str, base_year_end: dt.date, target: str, horizon: int,
          revenue_at_origin: float | None = None) -> tuple[float, Document] | str:
    """What a forecast made after the report for `base_year_end` is scored against, and the document it is in.

    G: log growth over `horizon` years, both ends from the first annual report for the target year.
    M: operating income / revenue of the target year, from that report.
    P: operating income of the target year (that report's statements) / revenue of the base year in the
       statements as known at the origin (`revenue_at_origin`).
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
        for source in (STATEMENT, SUMMARY):
            for standard in report.standards(OPERATING_INCOME, target_end, source):
                income = report.get(OPERATING_INCOME, target_end, standard, source)
                if income is not None and income.regular:
                    return income.value / revenue_at_origin, report
        return NOT_COMPARABLE
    raise ValueError(f"unknown target {target!r}")


def other_truths(facts: Facts, code: str, base_year_end: dt.date, target: str, horizon: int,
                 table_revenue_at_origin: float | None) -> dict[str, float]:
    """The same outcome read three other ways, for the robustness rows of the paper (section 2). Never used to
    build a range or to choose a method.

    ifrs15_first_year, suspect_period   G only: 1.0 when the pair the truth is made of carries that flag (Part I-B)
    origin   G only: the target year's revenue (first report) over the base year's revenue as known at the origin
    latest   G and M: from the latest documents in the whole panel (restated figures)
    asbj29   G only: as the truth, but pairs across the 2021 revenue rule under Japanese GAAP are kept
    """
    found: dict[str, float] = {}
    target_end = facts.year_after(code, base_year_end, horizon)
    report = None if target_end is None else facts.first_report(code, target_end)
    if target_end is None or report is None or target not in ("G", "M"):
        return found
    if target == "M":
        latest = {o.year_end: o.value for o in facts.margin_history(code)}
        if target_end in latest:
            found["latest"] = latest[target_end]
        return found
    kept = _growth_inside(report, target_end, horizon, asbj29=False)
    if kept is not None:
        found["asbj29"] = kept[0]
    for mark in growth_marks(report, target_end, horizon):
        found[mark] = 1.0
    if table_revenue_at_origin is not None and _growth_inside(report, target_end, horizon) is not None:
        for standard in report.standards(REVENUE, target_end, SUMMARY):
            value = report.get(REVENUE, target_end, standard, SUMMARY)
            if value is not None and value.regular and value.value > 0:
                found["origin"] = math.log(value.value / table_revenue_at_origin)
                break
    latest = {o.year_end: o.value for o in facts.growth_history(code)}
    steps, current = [], target_end
    for _ in range(horizon):
        if current not in latest:
            break
        steps.append(latest[current])
        before = [end for end in latest if consecutive(end, current)]
        current = before[-1] if before else dt.date.min
    if len(steps) == horizon:
        found["latest"] = float(sum(steps))
    return found


# ---------- reading the pipeline's files ----------

_READ = (REVENUE, OPERATING_INCOME, OPERATING_MARGIN)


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
            if row["metric"] not in _READ or row["value"] == "":
                continue
            document = documents.get(row["doc_id"])
            if document is None:
                document = documents[row["doc_id"]] = Document(
                    row["doc_id"], row["code"], row["doc_type"], dt.date.fromisoformat(row["filed_on"]),
                    dt.date.fromisoformat(row["doc_fiscal_year_end"]))
            months = row.get("period_months") or ""
            regular = "irregular_period" not in (row.get("flags") or "").split(";") and (months == "" or float(months) == 12)
            flags = frozenset((row.get("flags") or "").split(";")) & MARKS
            add_value(document, row["metric"], dt.date.fromisoformat(row["fiscal_year_end"]), row["standard"], row["scope"],
                      row["source"], float(row["value"]), regular, flags)
    manifest = directory / "manifest.json"
    synthetic = bool(json.loads(manifest.read_text(encoding="utf-8")).get("synthetic")) if manifest.exists() else False
    return Facts(documents.values(), {code: sector.get(code, "") for code in {d.code for d in documents.values()}}, synthetic)


def add_value(document: Document, metric: str, year_end: dt.date, standard: str, scope: str, source: str, value: float,
              regular: bool = True, marks: frozenset[str] = frozenset()) -> None:
    """One figure of a document. Stated twice in one source (it should not be), the first one read stays."""
    document.values.setdefault((metric, year_end, standard, scope, source), Value(value, regular, marks))
    document._scope = document._own = None
