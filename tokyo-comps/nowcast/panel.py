"""The in-year panel as a forecaster may see it: only what had been filed by a given day.

Input is `facts.csv` and `companies.csv` of the pipeline's in-year panel (schema
`tokyo-comps/inyear@1`): one row per document, fiscal year, period (Q1, H1, Q3, FY), metric and
basis, with the day the document was filed. The convenience view `panel.csv` holds restated
values and is never read here.

Three ideas carry the module (docs/NOWCAST.md, "What a forecast may see"):

* `Panel.as_of(day)` holds only the documents filed on or before `day`. Every forecast is made
  from such a panel and from nothing else, so a later report, a later restatement of a quarter
  and a report that arrived late cannot reach an earlier forecast by construction;
  tests/test_nowcast_leak.py plants all three and checks that no forecast moves.
* One basis per ratio (the in-year twin of round 1's A5). The year-to-date change is measured
  inside one document: the in-year report of year T states the same period of year T - 1 again
  on its own basis. Last year's rest of the year is last year's annual report minus that
  comparative column (docs/NOWCAST.md, section 2); a year in which the in-year report names
  another accounting standard than last year's annual report is no evidence at all. A past
  share of a year is taken from that year's own report where it is held, otherwise from the
  comparative column of the next year's report.
* A document about fiscal year T and period k is "the report of (T, k)". Its latest version
  known on a day is the original or the newest amendment filed by then. The first filing of
  the ORIGINAL fixes the information point; an amendment never moves it.
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import math
from bisect import bisect_right
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Mapping

from lab.facts import cohort_of, consecutive

from . import config

REVENUE, OPERATING_INCOME = "revenue", "operating_income"
YTD = "ytd"
FY = "FY"
Key = tuple[dt.date, str, str, str, str, str]       # fiscal year end, period, metric, source, standard, scope


@dataclass(frozen=True)
class Fact:
    value: float
    months: float | None = None                 # length of the cumulative span, from the fact's own context
    flags: frozenset[str] = frozenset()
    element: str = ""
    context: str = ""
    period_end: str = ""                        # the day the span ends, as the row gives it

    def regular(self, period: str) -> bool:
        # a span the pipeline could not name Q1, H1, Q3 or FY (it writes "M<n>" after a moved year end) is never regular
        return (period in config.MONTHS and "irregular_period" not in self.flags
                and (self.months is None or self.months == config.MONTHS[period]))


@dataclass
class Document:
    doc_id: str
    code: str
    kind: str                                   # quarterly | half_year | annual
    amendment: bool
    filed_on: dt.date
    fiscal_year_end: dt.date                    # the fiscal year the document belongs to
    period: str                                 # the period the document is about: Q1, H1, Q3 or FY
    values: dict[Key, Fact] = field(default_factory=dict)
    _scope: str | None = field(default=None, repr=False, compare=False)

    @property
    def order(self) -> tuple[dt.date, bool, str]:
        """Filing order; an amendment filed on the day of its original comes after it."""
        return self.filed_on, self.amendment, self.doc_id

    def scope(self) -> str:
        """Consolidated where the document has it; parent-only for a company that files nothing else (round 1, A15)."""
        if self._scope is None:
            self._scope = "consolidated" if any(key[5] == "consolidated" for key in self.values) else "nonconsolidated"
        return self._scope

    def get(self, year_end: dt.date, period: str, metric: str, source: str) -> tuple[Fact, str] | None:
        """The year-to-date figure the document states -> (fact, standard); its own standard first."""
        scope = self.scope()
        own = {key[4] for key in self.values if key[0] == self.fiscal_year_end and key[5] == scope}
        found = sorted((key[4] for key in self.values
                        if key[:4] == (year_end, period, metric, source) and key[5] == scope),
                       key=lambda standard: (standard not in own, standard))
        return (self.values[(year_end, period, metric, source, found[0], scope)], found[0]) if found else None

    def add(self, year_end: dt.date, period: str, metric: str, source: str, standard: str, scope: str, fact: Fact) -> None:
        """One figure of the document. Stated twice (it should not be), the first one read stays."""
        self.values.setdefault((year_end, period, metric, source, standard, scope), fact)
        self._scope = None

    def previous_year_end(self) -> dt.date | None:
        """The fiscal year end one year before the document's own, if the document states that year."""
        for year_end in sorted({key[0] for key in self.values}, reverse=True):
            if consecutive(year_end, self.fiscal_year_end):
                return year_end
        return None


@dataclass(frozen=True)
class Evidence:
    """What the in-year report of (fiscal year, period) says about its year, as known in one view.

    Revenue: `ytd` and `ytd_prev` are the report's own two columns (this year, the same period last
    year), so their ratio is inside one document. `fy_prev` is last year's full year from last year's
    annual report and `rest_prev` = fy_prev - ytd_prev, last year's rest of the year as a reader with
    the two documents in hand works it out: one rule for every year (the first cohort of the window
    has no in-year report of its own for the year before). Where the comparative differs from the
    figure last year's own report gave, the evidence says `restated`. Operating profit likewise, in yen.
    """
    code: str
    fy_end: dt.date
    prev_end: dt.date
    period: str
    doc_id: str
    kind: str
    source: str
    standard: str
    ytd: float
    ytd_prev: float
    fy_prev: float
    rest_prev: float
    restated: bool                              # the comparative differs from the figure first reported by more than RESTATED_BY
    op_ytd: float | None = None
    op_ytd_prev: float | None = None
    op_fy_prev: float | None = None
    op_rest_prev: float | None = None
    op_progress_prev: float | None = None       # last year's own year-to-date profit / full-year profit

    @property
    def share(self) -> float:
        """Last year's share of the year that had been reported by this period."""
        return 1.0 - self.rest_prev / self.fy_prev

    @property
    def y(self) -> float:
        return math.log(self.ytd / self.ytd_prev)

    @property
    def y_op(self) -> float | None:
        """The year-to-date change in profit per unit of last year's revenue, at a full-year pace."""
        if self.op_ytd is None or self.op_ytd_prev is None:
            return None
        return (self.op_ytd - self.op_ytd_prev) / (self.share * self.fy_prev)


@dataclass(frozen=True)
class Completed:
    """A fiscal year whose annual report is known: the evidence at one period and what the rest of the year did."""
    evidence: Evidence
    fy: float
    r: float | None                             # log(rest of this year / rest of last year); None when either is not positive
    share: float                                # year-to-date / full year, both from this year's own documents
    op_fy: float | None = None
    r_op: float | None = None                   # change of the rest of the year's profit per unit of last year's revenue, at a full-year pace
    op_progress: float | None = None            # year-to-date profit / full-year profit, this year's own documents
    monotone: bool = True                       # the full year is not below the year-to-date figure


class View:
    """One company's documents as known on some day, in filing order. Derived values are computed once per view."""

    def __init__(self, documents: list[Document]) -> None:
        self.documents = documents
        self._evidence: dict[tuple[dt.date, str], Evidence | str] = {}
        self._completed: dict[tuple[dt.date, str], Completed | str] = {}
        self._training: dict[str, list[Completed]] = {}
        self._shares: dict[tuple[str, str], list[tuple[dt.date, float | None]]] = {}
        self._monotone: bool | None = None

    def own(self, year_end: dt.date, period: str) -> Document | None:
        """The latest version known of the report of (year, period): the original or its newest amendment."""
        found = None
        for document in self.documents:
            if document.fiscal_year_end == year_end and document.period == period:
                found = document
        return found

    def years(self, period: str) -> list[dt.date]:
        return sorted({d.fiscal_year_end for d in self.documents if d.period == period})

    def evidence(self, year_end: dt.date, period: str) -> Evidence | str:
        """-> the evidence, or the reason there is none (counted in the paper)."""
        key = (year_end, period)
        if key not in self._evidence:
            self._evidence[key] = self._build(year_end, period)
        return self._evidence[key]

    def _build(self, year_end: dt.date, period: str) -> Evidence | str:
        report = self.own(year_end, period)
        if report is None:
            return "no_report"
        prev_end = report.previous_year_end()
        if prev_end is None:
            return "no_comparative"
        annual = self.own(prev_end, FY)
        if annual is None:
            return "no_base_year"
        if report.scope() != annual.scope():
            return "scope_changed"              # the company started or stopped consolidating (protocol, Part I-A, D4)
        before = self.own(prev_end, period)
        reason = "no_revenue"
        for source in config.SOURCES:
            now, then, full = (report.get(year_end, period, REVENUE, source), report.get(prev_end, period, REVENUE, source),
                               annual.get(prev_end, FY, REVENUE, source))
            if now is None or then is None or full is None:
                continue
            if not (now[0].regular(period) and then[0].regular(period) and full[0].regular(FY)):
                reason = "irregular_period"
                continue
            if not now[1] == then[1] == full[1]:
                reason = "standard_changed"     # the in-year report names another standard than last year's annual report
                continue
            if not (now[0].value > 0 and then[0].value > 0 and 0 < then[0].value < full[0].value):
                reason = "not_positive"
                continue
            original = None if before is None else before.get(prev_end, period, REVENUE, source)
            restated = original is not None and abs(then[0].value / original[0].value - 1) > config.RESTATED_BY
            evidence = Evidence(report.code, year_end, prev_end, period, report.doc_id, report.kind, source, now[1],
                                now[0].value, then[0].value, full[0].value, full[0].value - then[0].value, restated)
            return self._with_profit(evidence, report, annual, before)
        return reason

    def _with_profit(self, e: Evidence, report: Document, annual: Document, before: Document | None) -> Evidence:
        for source in config.SOURCES:
            now, then, full = (report.get(e.fy_end, e.period, OPERATING_INCOME, source),
                               report.get(e.prev_end, e.period, OPERATING_INCOME, source),
                               annual.get(e.prev_end, FY, OPERATING_INCOME, source))
            if now is None or then is None or full is None or not now[1] == then[1] == full[1]:
                continue
            if not (now[0].regular(e.period) and then[0].regular(e.period) and full[0].regular(FY)):
                continue
            last = then[0].value
            progress = last / full[0].value if full[0].value > 0 else None
            return Evidence(**{**e.__dict__, "op_ytd": now[0].value, "op_ytd_prev": then[0].value, "op_fy_prev": full[0].value,
                               "op_rest_prev": full[0].value - last, "op_progress_prev": progress})
        return e

    def completed(self, year_end: dt.date, period: str) -> Completed | str:
        key = (year_end, period)
        if key not in self._completed:
            self._completed[key] = self._finish(year_end, period)
        return self._completed[key]

    def _finish(self, year_end: dt.date, period: str) -> Completed | str:
        evidence = self.evidence(year_end, period)
        if isinstance(evidence, str):
            return evidence
        annual = self.own(year_end, FY)
        if annual is None:
            return "no_annual_report"
        full = annual.get(year_end, FY, REVENUE, evidence.source)
        if full is None or not full[0].regular(FY) or not full[0].value > 0:
            return "not_comparable"
        fy = full[0].value
        rest = fy - evidence.ytd
        r = math.log(rest / evidence.rest_prev) if rest > 0 else None
        op_fy = r_op = progress = None
        if evidence.op_ytd is not None and evidence.op_rest_prev is not None:
            for source in config.SOURCES:
                profit = annual.get(year_end, FY, OPERATING_INCOME, source)
                if profit is not None and profit[0].regular(FY):
                    op_fy = profit[0].value
                    r_op = ((op_fy - evidence.op_ytd) - evidence.op_rest_prev) / ((1 - evidence.share) * evidence.fy_prev)
                    progress = evidence.op_ytd / op_fy if op_fy > 0 else None
                    break
        return Completed(evidence, fy, r, evidence.ytd / fy, op_fy, r_op, progress, rest >= 0)

    def _part(self, year_end: dt.date, period: str, metric: str, source: str) -> tuple[Fact, str] | None:
        """A year-to-date figure of a past year: from that year's own report where it is held, otherwise from the
        comparative column of the next year's report."""
        report = self.own(year_end, period)
        found = None if report is None else report.get(year_end, period, metric, source)
        if found is not None:
            return found
        for document in self.documents:
            if document.period == period and consecutive(year_end, document.fiscal_year_end):
                found = document.get(year_end, period, metric, source) or found
        return found

    def shares(self, period: str) -> list[tuple[dt.date, float]]:
        """Year-to-date / full-year revenue of every year whose annual report is known, one source and one standard."""
        return [(year_end, share) for year_end, share in self._share_of(period, REVENUE) if share is not None]

    def progress(self, period: str) -> list[tuple[dt.date, float | None]]:
        """Year-to-date / full-year operating profit of every such year; None where the year's profit was not positive."""
        return self._share_of(period, OPERATING_INCOME)

    def _share_of(self, period: str, metric: str) -> list[tuple[dt.date, float | None]]:
        key = (period, metric)
        if key in self._shares:
            return self._shares[key]
        found: list[tuple[dt.date, float | None]] = []
        for year_end in self.years(FY):
            annual = self.own(year_end, FY)
            assert annual is not None
            for source in config.SOURCES:
                part, whole = self._part(year_end, period, metric, source), annual.get(year_end, FY, metric, source)
                if part is None or whole is None or part[1] != whole[1] or not (part[0].regular(period) and whole[0].regular(FY)):
                    continue
                if metric == REVENUE:
                    if 0 < part[0].value < whole[0].value:
                        found.append((year_end, part[0].value / whole[0].value))
                else:
                    found.append((year_end, part[0].value / whole[0].value if whole[0].value > 0 else None))
                break
        self._shares[key] = found
        return found

    def monotone(self) -> bool:
        """Whether, in every year known, revenue to date never fell from one report to the next (no negative period)."""
        if self._monotone is None:
            self._monotone = self._never_fell()
        return self._monotone

    def _never_fell(self) -> bool:
        latest: dict[tuple[dt.date, str], float] = {}
        for document in self.documents:
            for source in config.SOURCES:
                stated = document.get(document.fiscal_year_end, document.period, REVENUE, source)
                if stated is not None:
                    latest[(document.fiscal_year_end, document.period)] = stated[0].value
                    break
        order = ("Q1", "H1", "Q3", FY)
        for (year_end, period), value in latest.items():
            for earlier in order[:order.index(period)]:
                if latest.get((year_end, earlier), 0.0) > value:
                    return False
        return True

    def training(self, period: str) -> list[Completed]:
        """Every completed year of this company at one period, as known in this view."""
        if period not in self._training:
            done = (self.completed(year_end, period) for year_end in self.years(period))
            self._training[period] = [c for c in done if isinstance(c, Completed)]
        return self._training[period]


class Panel:
    """Documents by company in filing order. Immutable in use: `as_of` returns a new, smaller panel."""

    def __init__(self, documents: Iterable[Document], sector: Mapping[str, str], synthetic: bool = False) -> None:
        self.sector = dict(sector)
        self.synthetic = synthetic
        self.by_code: dict[str, list[Document]] = {}
        for document in sorted(documents, key=lambda d: (d.code, d.order)):
            self.by_code.setdefault(document.code, []).append(document)
        self._days = {code: [d.filed_on for d in documents] for code, documents in self.by_code.items()}
        # A company's derived values depend only on which of its documents are visible, so panels cut from
        # one root share the work: the key holds how many of the company's documents the panel has.
        self._views: dict[tuple[str, int], View] = {}
        self._visible: dict[str, int] = {code: len(documents) for code, documents in self.by_code.items()}

    @property
    def codes(self) -> list[str]:
        return sorted(code for code, count in self._visible.items() if count)

    def as_of(self, day: dt.date) -> "Panel":
        """The panel as it stood at the end of `day`: documents filed later do not exist in it."""
        cut = Panel((), self.sector, self.synthetic)
        cut.by_code, cut._days, cut._views = self.by_code, self._days, self._views
        cut._visible = {code: min(count, bisect_right(self._days[code], day)) for code, count in self._visible.items()}
        return cut

    def view(self, code: str) -> View:
        count = self._visible.get(code, 0)
        key = (code, count)
        if key not in self._views:
            self._views[key] = View(self.by_code.get(code, [])[:count])
        return self._views[key]

    def sector_of(self, code: str) -> str:
        return self.sector.get(code, "")

    def documents(self) -> list[Document]:
        return [d for code in self.codes for d in self.by_code[code][:self._visible[code]]]

    def last_day(self) -> dt.date:
        return max(d.filed_on for d in self.documents())

    # ---- the calendar of the backtest (read from the whole panel, never used to forecast) ----

    def first_report(self, code: str, year_end: dt.date, period: str) -> Document | None:
        """The first filing of the original report of (year, period); an amendment is never it."""
        for document in self.by_code.get(code, [])[:self._visible.get(code, 0)]:
            if not document.amendment and document.fiscal_year_end == year_end and document.period == period:
                return document
        return None

    def reports(self, period: str | None = None) -> list[Document]:
        """Every original report (of one period), in order of filing day, company and id."""
        found = [d for d in self.documents() if not d.amendment and d.period in config.MONTHS and (period is None or d.period == period)]
        first: dict[tuple[str, dt.date, str], Document] = {}
        for document in sorted(found, key=lambda d: (d.order, d.code)):
            first.setdefault((document.code, document.fiscal_year_end, document.period), document)
        return sorted(first.values(), key=lambda d: (d.filed_on, d.code, d.doc_id))

    def year_after(self, code: str, year_end: dt.date) -> dt.date | None:
        """The fiscal year end that follows `year_end` among the years the company has any document about."""
        for document in self.by_code.get(code, [])[:self._visible.get(code, 0)]:
            if consecutive(year_end, document.fiscal_year_end):
                return document.fiscal_year_end
        return None


def cohort(year_end: dt.date) -> int:
    return cohort_of(year_end)


# ---------- reading the pipeline's files ----------

_READ = (REVENUE, OPERATING_INCOME)


def read(directory: str | Path) -> Panel:
    """facts.csv + companies.csv (+ manifest.json for the synthetic flag) of an in-year panel directory."""
    directory = Path(directory)
    sector: dict[str, str] = {}
    with open(directory / "companies.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            sector[row["code"]] = row["sector"]
    documents: dict[str, Document] = {}
    with open(directory / "facts.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["metric"] not in _READ or row["value"] == "" or row["basis"] != YTD:
                continue
            document = documents.get(row["doc_id"])
            if document is None:
                document = documents[row["doc_id"]] = Document(
                    row["doc_id"], row["code"], row["doc_kind"], row["amendment"] == "1", dt.date.fromisoformat(row["filed_on"]),
                    dt.date.fromisoformat(row["doc_fiscal_year_end"]), _doc_period(row))
            months = row.get("months") or ""
            document.add(dt.date.fromisoformat(row["fiscal_year_end"]), row["period"], row["metric"], row["source"], row["standard"],
                         row["scope"], Fact(float(row["value"]), float(months) if months else None,
                                            frozenset(f for f in (row.get("flags") or "").split(";") if f),
                                            row.get("element", ""), row.get("context", ""), row.get("period_end", "")))
    manifest = directory / "manifest.json"
    synthetic = bool(json.loads(manifest.read_text(encoding="utf-8")).get("synthetic")) if manifest.exists() else False
    return Panel(documents.values(), {code: sector.get(code, "") for code in {d.code for d in documents.values()}}, synthetic)


def _doc_period(row: Mapping[str, str]) -> str:
    """Which period a document is about: FY for an annual report, else the period its own end date closes."""
    if row["doc_kind"] == "annual":
        return FY
    given = row.get("doc_period") or ""
    if given:
        return given
    if row["doc_period_end"] == row["period_end"] or row.get("rel_year") == "0":
        return row["period"]
    return row["period"]            # a comparative row names the same period of the year before
