"""Turn one annual report into the numbers tokyo comps needs, and remember
exactly where each number came from.

EDINET serves every filing as "XBRL to CSV" (UTF-16, tab-separated). Each row
is a fact: an element (what is it?), a context (when, and for which part of
the group?) and a value. For example

    jpigp_cor:RevenueIFRS   CurrentYearDuration   21796610000000

is this year's consolidated revenue, and the same element in the context
CurrentYearDuration_...FinancialServicesBusinessReportableSegmentMember is the
finance arm's share of it. Reading a filing is therefore a lookup problem, and
every mistake is one of three kinds: the wrong element, the wrong context, or
a line nobody mapped. `elements.yaml` holds the mapping, this file applies it,
and `unmapped_debt()` looks for the third kind, the one that is invisible.

The rule for all numbers: null and a flag rather than a guess.
"""
from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import yaml

from . import notes

ELEMENTS_PATH = Path(__file__).with_name("elements.yaml")

# Column names as EDINET writes them. Matched loosely (prefix) because the
# exact header text has varied slightly between releases.
COLS = {
    "element": "要素ID",
    "label": "項目名",
    "context": "コンテキストID",
    "unit": "単位",
    "value": "値",
}

PLAIN_NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?")
DASHES = ("-", "－", "―", "—")
UNIT_SCALE = {"円": 1, "千円": 1_000, "百万円": 1_000_000, "十億円": 1_000_000_000}


def load_elements(path: Path = ELEMENTS_PATH) -> dict[str, Any]:
    with open(path, encoding="utf-8") as fh:
        return yaml.safe_load(fh)


@dataclass(frozen=True)
class Fact:
    element: str
    context: str
    unit: str
    raw: str
    label: str = ""

    @property
    def local(self) -> str:
        """Element name without its namespace prefix, so company extension
        elements (e.g. jpcrp030000-asr_E02144-000:SalesRevenuesIFRS) can be
        matched by name."""
        return self.element.split(":", 1)[-1]

    @property
    def is_dash(self) -> bool:
        """A dash in a filing: the line exists and is empty."""
        return self.raw.strip() in DASHES

    def number(self) -> float | None:
        text = self.raw.strip().replace(",", "")
        if text == "" or text in DASHES:
            return None
        neg = text.startswith(("△", "▲"))
        text = text.lstrip("△▲")
        if not PLAIN_NUMBER.fullmatch(text):  # float() would also take "NAN" and "1_000"
            return None
        val = float(text) * UNIT_SCALE.get(self.unit.strip(), 1)
        return -val if neg else val


def read_csv_bytes(data: bytes) -> list[Fact]:
    """Decode one EDINET CSV (UTF-16 with BOM, tab-separated)."""
    for enc in ("utf-16", "utf-16-le", "utf-8-sig"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:  # pragma: no cover
        raise ValueError("could not decode EDINET CSV")
    reader = csv.reader(io.StringIO(text), delimiter="\t")
    rows = list(reader)
    if not rows:
        return []
    header = [h.strip().strip('"') for h in rows[0]]

    def col(name: str) -> int:
        want = COLS[name]
        for i, h in enumerate(header):
            if h.startswith(want):
                return i
        raise ValueError(f"column {want} missing in EDINET CSV header: {header}")

    ie, ic, iu, iv = col("element"), col("context"), col("unit"), col("value")
    try:
        il = col("label")
    except ValueError:
        il = None
    facts = []
    for r in rows[1:]:
        if len(r) <= max(ie, ic, iu, iv):
            continue
        label = r[il].strip() if il is not None and len(r) > il else ""
        facts.append(Fact(r[ie].strip(), r[ic].strip(), r[iu].strip(), r[iv], label))
    return facts


def read_zip(data: bytes) -> list[Fact]:
    """Facts from the main annual-report CSV(s) inside a type=5 download.
    Audit-report CSVs (jpaud-*) are skipped."""
    facts: list[Fact] = []
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
        main = [n for n in names if Path(n).name.startswith("jpcrp")] or names
        for n in sorted(main):
            facts.extend(read_csv_bytes(zf.read(n)))
    return facts


@dataclass(frozen=True)
class Source:
    """One line of a filing that went into a number. `sign` is -1 where the
    line is subtracted, or where the filing shows a gain as a negative."""
    element: str
    context: str
    value: float
    sign: int = 1
    row: str = ""    # for a value read from a note's table: the row label
    label: str = ""  # EDINET's Japanese name of the element

    def as_json(self) -> dict[str, Any]:
        out: dict[str, Any] = {"element": self.element, "context": self.context, "sign": self.sign,
                               "value": self.value}
        out.update({k: v for k, v in (("row", self.row), ("label", self.label)) if v})
        return out

    @property
    def name(self) -> str:
        return f"{self.element} [{self.row}]" if self.row else self.element


@dataclass
class Amount:
    """A number together with the lines it was added up from."""
    sources: list[Source]

    @property
    def value(self) -> float:
        return sum(s.sign * s.value for s in self.sources)

    def __add__(self, other: Amount) -> Amount:
        return Amount(self.sources + other.sources)

    def negated(self) -> Amount:
        return Amount([replace(s, sign=-s.sign) for s in self.sources])

    def describe(self) -> str:
        """"a + b - c", the form used in comps.json `provenance`."""
        text = ""
        for i, s in enumerate(self.sources):
            text += (" - " if s.sign < 0 else " + ") if i else ("-" if s.sign < 0 else "")
            text += s.name
        return text


class FactIndex:
    """Facts by element. Lookups name the context in full, so a parent-only or
    single-segment figure can never stand in for the consolidated one."""

    def __init__(self, facts: list[Fact]):
        self.by_element: dict[str, list[Fact]] = {}
        for f in facts:
            self.by_element.setdefault(f.element, []).append(f)

    def fact(self, element: str, contexts: list[str]) -> Fact | None:
        """The first context that has a number wins."""
        facts = self.by_element.get(element, [])
        for ctx in contexts:
            for f in facts:
                if f.context == ctx and f.number() is not None:
                    return f
        return None

    def get(self, element: str, contexts: list[str]) -> float | None:
        f = self.fact(element, contexts)
        return f.number() if f else None

    def conflicts(self, s: Source) -> bool:
        """The filing gives two different numbers for one element and context."""
        return len({f.number() for f in self.by_element.get(s.element, []) if f.context == s.context}) > 1

    def names(self, pattern: str) -> list[str]:
        """Elements whose local name matches, standard taxonomies first, then
        the company's own extension elements."""
        rx = re.compile(pattern)
        found = [e for e in self.by_element if rx.search(e.split(":", 1)[-1])]
        return sorted(found, key=lambda e: (not e.split(":", 1)[0].endswith("_cor"), e))

    def is_dash(self, pattern: str, contexts: list[str]) -> bool:
        """The line exists in the filing and is empty."""
        names = self.names(pattern[3:]) if pattern.startswith("re:") else [pattern]
        return any(f.is_dash and f.context in contexts for e in names for f in self.by_element.get(e, []))

    def find(self, candidate: str, contexts: list[str]) -> tuple[float | None, str | None]:
        """Value and element for an element ID or a "re:<regex>" on local names."""
        names = self.names(candidate[3:]) if candidate.startswith("re:") else [candidate]
        for e in names:
            v = self.get(e, contexts)
            if v is not None:
                return v, e
        return None, None

    def amount(self, candidate: Any, contexts: list[str]) -> Amount | None:
        """Resolve one candidate from elements.yaml:

            jppfs_cor:NetSales          that element
            re:^Revenues?IFRS$          any element with such a local name
            -jppfs_cor:...              the same, with the sign turned round
            {sum: [a, b]}               all of them added up; a line the filing
                                        leaves empty counts as zero, a line it
                                        doesn't have means no answer
        """
        if isinstance(candidate, dict):
            total = Amount([])
            for part in candidate["sum"]:
                got = self.amount(part, contexts)
                if got is None:
                    if self.is_dash(part.removeprefix("-"), contexts):
                        continue
                    return None
                total += got
            return total if total.sources else None
        name = candidate.removeprefix("-")
        for e in self.names(name[3:]) if name.startswith("re:") else [name]:
            f = self.fact(e, contexts)
            if f is not None:
                value = f.number()
                assert value is not None
                sign = -1 if candidate.startswith("-") else 1
                return Amount([Source(f.element, f.context, value, sign, label=f.label)])
        return None

    def first(self, candidates: list[Any], contexts: list[str]) -> tuple[Amount | None, Any]:
        """The first candidate that has a value, and which one it was."""
        for cand in candidates:
            got = self.amount(cand, contexts)
            if got is not None:
                return got, cand
        return None, None

    def any_local(self, rx: str, contexts: list[str]) -> bool:
        return any(self.get(e, contexts) is not None for e in self.names(rx))

    def text(self, element: str) -> str | None:
        for f in self.by_element.get(element, []):
            if f.raw.strip():
                return f.raw.strip()
        return None

    def note(self, pattern: str) -> Fact | None:
        """A consolidated note's text."""
        for e in self.names(pattern):
            for f in self.by_element[e]:
                if "NonConsolidated" not in f.context and f.raw.strip():
                    return f
        return None

    def contexts_of(self, element_rx: str) -> set[str]:
        return {f.context for e in self.names(element_rx) for f in self.by_element[e]}

    def has_prefix(self, prefix: str) -> bool:
        return any(e.startswith(prefix) for e in self.by_element)


@dataclass
class Parsed:
    accounting: str
    fiscal_year_end: str | None
    financials: dict[str, float | None]
    provenance: dict[str, str]
    flags: list[str] = field(default_factory=list)
    bridge: dict[str, float | None] = field(default_factory=dict)
    captive_finance: dict[str, Any] | None = None
    one_offs: dict[str, float | None] = field(default_factory=dict)
    per_share: dict[str, float | None] = field(default_factory=dict)
    prior_year: dict[str, float | None] | None = None
    sources: dict[str, list[dict[str, Any]]] = field(default_factory=dict)


FIN_KEYS = ["revenue", "operating_income", "d_and_a", "ebitda", "net_income", "total_equity",
            "cash", "total_debt", "non_controlling_interests", "shares_outstanding"]


def detect_accounting(idx: FactIndex, cfg: dict[str, Any]) -> str:
    raw = (idx.text(cfg["dei"]["accounting_standard"]) or "").lower()
    if "ifrs" in raw:
        return "IFRS"
    if "us" in raw:
        return "USGAAP"
    if "japan" in raw or "日本" in raw:
        return "JGAAP"
    if idx.has_prefix("jpigp_cor:"):
        return "IFRS"
    if any("USGAAP" in e for e in idx.by_element):
        return "USGAAP"
    return "JGAAP"


# -- debt -----------------------------------------------------------------------
def unmapped_debt(idx: FactIndex, contexts: list[str], used: set[str], cfg: dict[str, Any]) -> list[Source]:
    """Balance-sheet lines that look like debt and that no mapping claimed.

    A wrong element shows up as an odd number. A missing one doesn't show up
    at all: NTT's ¥11.3tn of long-term debt sat under a name of its own
    (LongTermDebtIFRSNCLIFRS), the sum was simply too small, and nothing
    complained. So we also ask the question the other way round: which lines
    did we NOT use?"""
    out = []
    for e in idx.names(cfg["debt_like"]["match"]):
        if e in used or re.search(cfg["debt_like"]["ignore"], e.split(":", 1)[-1]):
            continue
        f = idx.fact(e, contexts)
        if f is not None and (v := f.number()):
            out.append(Source(e, f.context, v))
    return out


class _Debt:
    """Total debt = the sum of the components in elements.yaml, then leases."""

    def __init__(self, idx: FactIndex, contexts: list[str], cfg: dict[str, Any], rules: dict[str, Any],
                 accounting: str, column: int):
        self.idx, self.contexts, self.cfg, self.rules = idx, contexts, cfg, rules
        self.accounting, self.column = accounting, column
        self.flags: list[str] = []
        self.explained: set[str] = set()              # wider lines that a note broke down for us
        self.total: Amount | None = None
        self.leases: Amount | None = None             # the part of total that is lease liabilities
        self.operating_leases: Amount | None = None   # recognised by the filer but left out of total
        self._run()

    def _run(self) -> None:
        borrowings, combined = Amount([]), False
        used: set[str] = set()
        aliases_seen: set[str] = set()
        for comp, aliases in self.cfg["debt_components"].items():
            if isinstance(aliases[0], dict) and "all" in aliases[0]:
                got, cand = self._every(aliases[0]["all"], used), "re:"
            else:
                got, cand = self.idx.first(aliases, self.contexts)
            if got is None:
                continue
            borrowings += got
            used |= {s.element for s in got.sources}
            aliases_seen |= self._aliases(aliases)
            combined = combined or comp.startswith("combined_incl_leases")
            if isinstance(cand, str) and cand.startswith("re:"):
                self.flags.append(f"debt_{comp}_via_pattern")
        self._check_subtotals(borrowings)
        borrowings += self._from_note(self.cfg["debt_notes"]["borrowings"], "debt_from_note")

        lease_lines = Amount([])
        for aliases in self.cfg["lease_components"].values():
            got, _ = self.idx.first(aliases, self.contexts)
            if got is not None:
                used |= {s.element for s in got.sources}
                lease_lines += got
        leases = self._leases(lease_lines, combined)

        missed = unmapped_debt(self.idx, self.contexts, used | self.explained, self.cfg)
        # Two names for one component in the same filing: the first was taken.
        # Usually the same amount under an old and a new name, but worth a look.
        if any(s.element in aliases_seen for s in missed):
            self.flags.append("debt_alias_skipped")
            missed = [s for s in missed if s.element not in aliases_seen]
        everything = borrowings + leases
        if not everything.sources:
            self.flags.append("debt_missing")
            return
        if missed:
            share = sum(s.value for s in missed) / max(everything.value + sum(s.value for s in missed), 1)
            self.flags.append("debt_unmapped_line")
            if share > 0.01:  # too much to be wrong about: no number is better
                self.flags.append("debt_incomplete")
                return
        if not borrowings.sources:
            # only lease liabilities were found: either the company has no
            # borrowings, or they are tagged under a name we don't map yet
            self.flags.append("debt_leases_only")
        self.total = everything
        self.leases = leases if leases.sources else None

    def _aliases(self, candidates: list[Any]) -> set[str]:
        out: set[str] = set()
        for c in candidates:
            if isinstance(c, str):
                out |= set(self.idx.names(c[3:])) if c.startswith("re:") else {c}
        return out

    def _every(self, pattern: str, used: set[str]) -> Amount | None:
        ignore = self.cfg["debt_like"]["ignore"]
        out = Amount([])
        for e in self.idx.names(pattern):
            got = self.idx.amount(e, self.contexts)
            if got is not None and e not in used and not re.search(ignore, e.split(":", 1)[-1]):
                out += got
        return out if out.sources else None

    def _check_subtotals(self, amount: Amount) -> None:
        """If one component equals the sum of others, a subtotal and its parts
        have probably both been counted."""
        values = [s.value for s in amount.sources if s.value]
        for i, v in enumerate(values):
            rest = values[:i] + values[i + 1:]
            sums = {0.0}
            for r in rest:
                sums |= {x + r for x in sums}
            if len(rest) > 1 and v in sums - set(rest):
                self.flags.append("debt_possible_double_count")
                return

    def _from_note(self, rules: list[dict[str, Any]], flag: str) -> Amount:
        """Lines that the balance sheet hides inside "other financial
        liabilities" and only the note breaks out."""
        for rule in rules:
            f = self.idx.note(rule["block"])
            if f is None:
                continue
            rows = notes.table_rows(f.raw, rule["rows"], self.column)
            if rows is None:
                continue
            if "ties_to" in rule:
                parts = [p for c in rule["ties_to"] if (p := self.idx.amount(c, self.contexts)) is not None]
                if not notes.has_total(f.raw, sum(p.value for p in parts), self.column):
                    self.flags.append(f"{flag}_rejected")  # the table isn't the one we think it is
                    continue
                self.explained |= {s.element for p in parts for s in p.sources}
            self.flags.append(flag)
            return Amount([Source(f.element, f.context, v, 1, label) for label, v in rows])
        return Amount([])

    def _leases(self, face: Amount, combined: bool) -> Amount:
        """Which lease liabilities belong in debt?

        The test is where the cost of the lease went. If it is below EBITDA
        (IFRS 16, finance leases: depreciation and interest), EBITDA is higher
        because of the lease, so enterprise value must carry the liability. If
        the rent is still an expense above EBITDA (US operating leases under
        ASC 842), the liability must stay out, or the lease counts twice."""
        if combined or "leases_inside_debt" in self.rules:
            self.flags.append("leases_inside_debt_line")
            return Amount([])
        if self.accounting == "JGAAP":
            f = self.idx.note(self.cfg["debt_notes"]["jgaap_schedule"]["block"])
            rows = notes.table_rows(f.raw, self.cfg["debt_notes"]["jgaap_schedule"]["rows"], self.column) if f else None
            if f is not None and rows is not None:
                schedule = Amount([Source(f.element, f.context, v, 1, label) for label, v in rows])
                if not face.sources:          # inside "other liabilities" on the balance sheet
                    self.flags.append("leases_from_note")
                    return schedule
                if schedule.value < 0.99 * face.value:
                    self.operating_leases = face + schedule.negated()
                    self.flags.append("operating_leases_excluded")
                    return schedule
            return face
        if face.sources:
            return face
        note = self._from_note(self.rules.get("lease_note") or self.cfg["debt_notes"]["leases"], "leases_from_note")
        if not note.sources:
            self.flags.append("leases_not_found")
        return note


# -- the parser -----------------------------------------------------------------
class _Reader:
    """Collects values, provenance and flags for one filing and one year."""

    def __init__(self, idx: FactIndex, cfg: dict[str, Any], code: str | None, accounting: str, year: str):
        self.idx, self.cfg, self.accounting = idx, cfg, accounting
        self.rules: dict[str, Any] = cfg.get("company_rules", {}).get(code, {})
        self.column = 1 if year == "CurrentYear" else 0  # note tables show last year first
        parent_only = (idx.text(cfg["dei"]["consolidated"]) or "").strip().lower() == "false"
        self.suffix = "_NonConsolidatedMember" if parent_only else ""
        self.duration = [f"{year}Duration{self.suffix}"]
        self.instant = [f"{year}Instant{self.suffix}"]
        self.year = year
        self.flags: list[str] = ["parent_only_accounts"] if parent_only else []
        self.found: dict[str, Amount] = {}

    def contexts(self, period: str) -> list[str]:
        return {"duration": self.duration, "instant": self.instant,
                "either": self.instant + self.duration}[period]

    def pick(self, key: str, spec: dict[str, Any]) -> Any:
        """Look a field up and remember its sources. Returns the candidate used."""
        got, cand = self.idx.first(self.rules.get("metrics", {}).get(key, []) + spec["candidates"],
                                   self.contexts(spec["period"]))
        if got is not None:
            self.found[key] = got
        return cand

    def value(self, key: str) -> float | None:
        return self.found[key].value if key in self.found else None

    # the ten core numbers
    def core(self) -> dict[str, float | None]:
        idx, cfg = self.idx, self.cfg
        for metric, spec in cfg["metrics"].items():
            cand = self.pick(metric, spec)
            if cand is None:
                continue
            names = " ".join(s.element for s in self.found[metric].sources)
            if "SummaryOfBusinessResults" in names:
                self.flags.append(f"{metric}_from_summary")
            if isinstance(cand, dict):
                self.flags.append(f"{metric}_summed" if metric != "operating_income" else "operating_income_derived")
            elif cand.startswith("re:"):
                self.flags.append(f"{metric}_via_pattern")
            if metric == "d_and_a" and "Impairment" in names:
                self.flags.append("d_and_a_includes_impairment")

        for metric, check in cfg["cross_checks"].items():
            ours = self.value(metric)
            contexts = self.contexts(cfg["metrics"][metric]["period"])
            theirs = [v for e in idx.names(check["match"]) if (v := idx.get(e, contexts)) is not None]
            if ours is not None and theirs and \
                    all(abs(ours - v) > check["tolerance"] * abs(v) for v in theirs):
                self.flags.append(f"{metric}_differs_from_{check['name']}")

        # Japanese GAAP writes goodwill off over up to 20 years, above operating
        # income; IFRS doesn't. Adding it back puts both on one footing. Only when
        # the cash-flow statement shows it as its own line, else D&A may hold it.
        goodwill = idx.amount(cfg["goodwill_amortization"]["own_line"], self.duration)
        if goodwill is not None and "d_and_a" in self.found and goodwill.value:
            self.found["d_and_a"] += goodwill
            self.flags.append("goodwill_amortization_added")

        # Japanese GAAP owners' equity = net assets - NCI - stock acquisition rights
        if "total_equity" not in self.found:
            eq = cfg["jgaap_equity"]
            net = idx.amount(eq["net_assets"], self.instant)
            if net is not None:
                for part in ("non_controlling", "subscription_rights"):
                    less = idx.amount(eq[part], self.instant)
                    if less is not None:
                        net += less.negated()
                self.found["total_equity"] = net

        # P/B compares the price of ordinary shares with what belongs to them
        preferred = self._preferred_equity()
        if preferred is not None:
            self.found["preferred_equity"] = preferred
            if "total_equity" in self.found:
                self.found["total_equity"] += preferred.negated()
                self.flags.append("equity_excludes_class_shares")

        self.debt = _Debt(idx, self.instant, cfg, self.rules, self.accounting, self.column)
        self.flags += self.debt.flags
        if self.debt.total is not None:
            self.found["total_debt"] = self.debt.total

        self._shares()
        fin = {k: self.value(k) for k in FIN_KEYS}
        if fin["non_controlling_interests"] is None:
            fin["non_controlling_interests"] = 0.0
            self.flags.append("nci_assumed_zero")
        for m in ("revenue", "operating_income", "d_and_a", "net_income", "total_equity", "cash"):
            if fin[m] is None:
                self.flags.append(f"{m}_missing")
        if fin["operating_income"] is None and \
                not idx.any_local(r"Operating(Profit|Income)", self.duration):
            # e.g. the sogo shosha: their IFRS income statement has no operating
            # profit line at all, so EV/EBITDA is genuinely not measurable
            self.flags.append("operating_income_not_presented")
        if fin["operating_income"] is not None and fin["d_and_a"] is not None:
            fin["ebitda"] = fin["operating_income"] + fin["d_and_a"]
            self.found["ebitda"] = self.found["operating_income"] + self.found["d_and_a"]
        return fin

    def _shares(self) -> None:
        """Ordinary shares outstanding = issued - held by the company itself."""
        sh = self.cfg["shares"]
        issued = treasury = None
        for part in ("issued", "treasury"):
            for lookup in sh[part]:
                contexts = lookup["contexts"]
                if self.year != "CurrentYear":  # a filing-date count says nothing about last year
                    contexts = [c.replace("CurrentYear", self.year) for c in contexts if "CurrentYear" in c]
                got = self.idx.amount(lookup["element"], contexts)
                if got is not None:
                    if part == "issued":
                        issued = got
                    else:
                        treasury = got
                    break
        if issued is None:
            self.flags.append("shares_missing")
            return
        self.found["shares_issued"] = issued
        if treasury is None:
            self.flags.append("treasury_shares_missing")
            if self.year != "CurrentYear":
                return  # last year's treasury shares are rarely tagged: no count rather than a gross one
            self.found["shares_outstanding"] = issued
            return
        self.found["treasury_shares"] = treasury
        self.found["shares_outstanding"] = issued + treasury.negated()
        if not 0.5 * issued.value <= issued.value - treasury.value <= issued.value:
            self.flags.append("shares_outstanding_suspicious")

    # everything around the core: what the EV bridge and the notes need
    def extras(self, block: str) -> dict[str, float | None]:
        out: dict[str, float | None] = {}
        for key, spec in self.cfg[block].items():
            self.pick(key, spec)
            out[key] = self.value(key)
        return out

    def bridge(self) -> dict[str, float | None]:
        out = self.extras("bridge")
        if "goodwill_amortization" not in self.found:
            got, _ = self.idx.first(self.cfg["goodwill_amortization"]["shown_in"], self.duration)
            if got is not None:
                self.found["goodwill_amortization"] = got
                if got.value and "goodwill_amortization_added" not in self.flags:
                    self.flags.append("goodwill_amortization_not_added")
            out["goodwill_amortization"] = self.value("goodwill_amortization")
        for key, amount in (("lease_liabilities", self.debt.leases),
                            ("operating_lease_liabilities", self.debt.operating_leases),
                            ("short_term_investments", self._short_term_investments()),
                            ("preferred_equity", None)):   # found with the core numbers
            if amount is not None:
                self.found[key] = amount
            out[key] = self.value(key)
        return out

    def _short_term_investments(self) -> Amount | None:
        """Cash-like money that isn't in "cash and cash equivalents": time
        deposits over three months and short-term securities. Japanese GAAP
        filers don't show it as such, but cash and deposits + securities - cash
        equivalents is exactly that (some securities ARE cash equivalents, so
        adding the securities line alone would count them twice)."""
        spec = self.cfg["short_term_investments"]
        if self.accounting == "JGAAP":
            deposits, securities, cash = (self.idx.amount(spec["jgaap"][k], self.instant)
                                          for k in ("deposits", "securities", "cash"))
            if deposits is None or cash is None or (securities is None and
                                                    not self.idx.is_dash(spec["jgaap"]["securities"], self.instant)):
                return None
            total = deposits + (securities or Amount([])) + cash.negated()
            return total if total.value >= 0 else None
        got, _ = self.idx.first(spec["candidates"], self.instant)
        if got is not None:
            return got
        for rule in spec["notes"]:
            f = self.idx.note(rule["block"])
            rows = notes.table_rows(f.raw, rule["rows"], self.column) if f else None
            if f is not None and rows is not None:
                self.flags.append("short_term_investments_from_note")
                return Amount([Source(f.element, f.context, v, 1, label) for label, v in rows])
        return None

    def _preferred_equity(self) -> Amount | None:
        """Bond-type class shares: equity in the accounts, but the holders of
        ordinary shares don't own it. The filing tags how many there are and
        prints the issue price in the capital history."""
        spec = self.cfg["class_shares"]
        counts = self.idx.names(spec["count"])
        if not counts:
            return None
        self.flags.append("class_shares_present")
        f = self.idx.note(spec["prices"])
        if f is None:
            return None
        prices = notes.class_share_prices(f.raw)
        out = Amount([])
        for e in counts:
            series = int(re.search(r"Series(\d+)", e).group(1))  # type: ignore[union-attr]
            ctx = [f"{self.year}Duration_NonConsolidatedMember", f"{self.year}Instant_NonConsolidatedMember"]
            n = self.idx.fact(e, ctx)
            if n is None or series not in prices:
                return None
            count = n.number()
            assert count is not None
            out += Amount([Source(e, n.context, count * prices[series], 1,
                                  f"{count:,.0f} shares x ¥{prices[series]:,.0f} issue price")])
        return out

    def captive_finance(self) -> dict[str, Any] | None:
        """The finance arm (car loans, credit cards), from the segment note."""
        spec = self.cfg["captive_finance"]
        members = {}
        for ctx in self.idx.contexts_of(spec["found_by"]):
            base, _, member = ctx.partition("_")
            name = re.sub(r"^jpcrp\d+-asr_[A-Z]\d+-\d+", "", member)
            if base in (self.duration[0], self.instant[0]) and re.search(spec["member"], name):
                members[member] = name
        if len(members) != 1:
            return None
        (member, name), = members.items()
        out: dict[str, Any] = {"segment": spec["labels"].get(name.split("Reportable")[0], name), "member": name}
        for key, s in spec["fields"].items():
            contexts = [f"{c}_{member}" for c in self.contexts(s["period"])]
            got, _ = self.idx.first(s["candidates"], contexts)
            if got is not None:
                self.found[f"captive_finance.{key}"] = got
            out[key] = got.value if got is not None else None
        return out


def parse_facts(facts: list[Fact], cfg: dict[str, Any] | None = None, code: str | None = None,
                complete: bool = True) -> Parsed:
    """`complete` says whether `facts` is everything the filing tags, which
    decides how a missing extra is explained (see `_explain_nulls`)."""
    cfg = cfg or load_elements()
    idx = FactIndex(facts)
    accounting = detect_accounting(idx, cfg)
    r = _Reader(idx, cfg, code, accounting, "CurrentYear")
    fin = r.core()
    blocks: dict[str, dict[str, float | None]] = {"financials": fin}
    blocks["bridge"] = r.bridge()
    blocks["one_offs"] = r.extras("one_offs")
    blocks["per_share"] = r.extras("per_share")
    basic, diluted = blocks["per_share"]["eps_basic"], blocks["per_share"]["eps_diluted"]
    blocks["per_share"]["dilution"] = round(1 - diluted / basic, 6) if basic and diluted and basic > 0 else None
    finance = r.captive_finance()
    if any(idx.any_local(p, r.duration + r.instant) for p in cfg["discontinued_operations_signs"]):
        r.flags.append("discontinued_operations_present")
    if any(idx.conflicts(s) for a in r.found.values() for s in a.sources if not s.row):
        r.flags.append("facts_conflict")
    _explain_nulls(r.flags, blocks, complete)

    sources = {}
    for block, values in blocks.items():
        for key in values:
            if key in r.found and values[key] is not None:
                sources[f"{block}.{key}"] = [s.as_json() for s in r.found[key].sources]
    for key, amount in r.found.items():
        if key.startswith("captive_finance.") or key in ("shares_issued", "treasury_shares"):
            sources[key] = [s.as_json() for s in amount.sources]

    prov = {k: r.found[k].describe() for k in FIN_KEYS if k in r.found and fin[k] is not None}
    for k in ("shares_issued", "treasury_shares"):
        if k in r.found:
            prov[k] = r.found[k].describe()
    if "shares_outstanding" in prov:
        prov["shares_outstanding"] = "shares_issued - treasury_shares" if "treasury_shares" in prov else "shares_issued"
    if "ebitda" in prov:
        prov["ebitda"] = "operating_income + d_and_a"

    return Parsed(
        accounting=accounting, fiscal_year_end=idx.text(cfg["dei"]["fiscal_year_end"]),
        financials=fin, provenance=prov, flags=list(dict.fromkeys(r.flags)),
        bridge=blocks["bridge"], captive_finance=finance, one_offs=blocks["one_offs"],
        per_share=blocks["per_share"], prior_year=_prior_year(idx, cfg, code, accounting), sources=sources)


def _explain_nulls(flags: list[str], blocks: dict[str, dict[str, float | None]], complete: bool) -> None:
    """Say why an extra is null: the filing has no such line, or we only hold
    part of the filing and can't tell."""
    why = "not_tagged" if complete else "not_in_committed_facts"
    # these are null for nearly everyone, and mean "there is none"
    quiet = {"preferred_equity", "operating_lease_liabilities", "leased_vehicle_depreciation",
             "customer_deposits", "goodwill_amortization", "dilution"}
    for block in ("bridge", "one_offs", "per_share"):
        flags += [f"{k}_{why}" for k, v in blocks[block].items() if v is None and k not in quiet]


def _prior_year(idx: FactIndex, cfg: dict[str, Any], code: str | None, accounting: str) -> dict[str, float | None] | None:
    """Last year's core numbers as shown in THIS filing, so a restatement is
    already in them. None when the facts hold no prior-year statements."""
    r = _Reader(idx, cfg, code, accounting, "Prior1Year")
    if not any(idx.first(cfg["metrics"][m]["candidates"], r.contexts(cfg["metrics"][m]["period"]))[0]
               for m in ("revenue", "total_equity", "net_income")):
        return None
    fin = r.core()
    if fin["revenue"] is None and fin["net_income"] is None:
        return None
    return fin


def parse_zip(data: bytes, cfg: dict[str, Any] | None = None) -> Parsed:
    return parse_facts(read_zip(data), cfg)
