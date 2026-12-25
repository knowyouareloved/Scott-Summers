"""Older annual reports: find them, fetch them once, keep what the panel reads.

The monthly refresh (`build.py`) wants ONE filing per company, the newest.
The panel (`panel.py`) wants every annual report EDINET still serves, ten
years of them, because each adds a year of operating income and shows how the
older years were stated at the time.

    data/history/filings.json            every annual report found, and what became of it
    data/history/filings/<doc_id>.tsv.gz the facts of one report that the panel reads
    data/history/run_report.json         what is missing, per company, and why

    python -m pipeline.archive --years 10 --budget-minutes 100   # needs EDINET_API_KEY
    python -m pipeline.archive --report                          # no network: say what is held

Built to be interrupted. EDINET has no "filings of company X" call: a search
is one request per calendar day, so ten years are 3,650 requests at one per
second. The days are therefore walked in the order of what they are likely to
hold (the weeks in which our companies file come first, newest first), the
state is saved as it goes, and a run that hits its time budget stops cleanly;
the next one continues. A day is never asked for twice, a report never
downloaded twice: reports don't change once filed.

A company enters the panel only if EDINET's own lists give its securities code
to a filer whose name matches the one we wrote down (`check_names`). The codes
of the consumer-facing universe were typed from memory; this is the step that
makes them facts or throws them out.
"""
from __future__ import annotations

import argparse
import calendar
import datetime as dt
import gzip
import hashlib
import json
import re
import sys
import time
import unicodedata
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from . import edinet as ed
from . import facts as fs
from . import history as hi
from . import parse as ps

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SCHEMA = 1
INDEX = "filings.json"
REPORT = "run_report.json"
MAX_ATTEMPTS = 3

PLAIN = re.compile(r"^(CurrentYear|Prior[1-9]Year)(Duration|Instant)(_NonConsolidatedMember)?$")
RECENT = re.compile(r"^(CurrentYear|Prior1Year)(Duration|Instant)(_NonConsolidatedMember)?$")
STATEMENTS = ("jppfs_cor:", "jpigp_cor:")


def keep(f: ps.Fact) -> bool:
    """What the panel can ever read from a report: the five-year table in
    full, the primary statements of this year and last year (group and parent,
    no segment or other breakdown), headcount, and the short facts that say
    which standard and year the report is for. A few hundred rows."""
    if f.element.startswith("jpdei_cor:"):
        return 0 < len(f.raw.strip()) <= 100
    if not (f.number() is not None or f.is_dash):
        return False
    if fs.SUMMARY.search(f.local) or f.element == "jpcrp_cor:NumberOfEmployees":
        return bool(PLAIN.match(f.context))
    own = not f.element.split(":", 1)[0].endswith("_cor")  # a company's own line in its statements
    return (own or f.element.startswith(STATEMENTS)) and bool(RECENT.match(f.context))


# -- the store ----------------------------------------------------------------
class Archive:
    """data/history/: the index of annual reports and their kept facts."""

    def __init__(self, root: Path, keep: Callable[[ps.Fact], bool] | None = None):
        self.root = root
        self.keep = keep or globals()["keep"]  # which rows of a report are kept; in-year reports have their own
        self.index: dict[str, Any] = fs.read_json(root / INDEX, None) or {
            "schema": SCHEMA, "scanned": [], "filings": {}}
        self._scanned = _expand(self.index["scanned"])

    # what is held
    def path(self, doc_id: str) -> Path:
        return self.root / "filings" / f"{doc_id}.tsv.gz"

    def facts(self, doc_id: str) -> list[ps.Fact]:
        rec = self.index["filings"][doc_id]
        text = gzip.decompress(self.path(doc_id).read_bytes()).decode("utf-8")
        if hashlib.sha256(text.encode()).hexdigest() != rec["sha256"]:
            raise ValueError(f"{doc_id}: the kept facts do not match their checksum in {INDEX}")
        return fs.from_tsv(text)

    def filings(self) -> Iterator[tuple[str, list[ps.Fact], dict[str, Any]]]:
        """(code, facts, meta) of every held report whose filer's name fits."""
        rejected = self.rejected()
        for doc_id, rec in sorted(self.index["filings"].items()):
            if rec["status"] == "held" and rec["code"] not in rejected:
                yield rec["code"], self.facts(doc_id), rec

    def filers(self) -> dict[str, dict[str, Any]]:
        return dict(self.index.get("filers", {}))

    def rejected(self) -> set[str]:
        """Codes typed from memory that EDINET gives to somebody else. A code of
        the comps universe was checked by hand against its filing when it was
        added; a name that doesn't match there is reported, not thrown out."""
        return {c for c, f in self.index.get("filers", {}).items()
                if f.get("name_ok") is False and f.get("from_memory")}

    # changes
    def put(self, doc_id: str, facts: list[ps.Fact]) -> None:
        text = fs.to_tsv(f for f in facts if self.keep(f))
        rec = self.index["filings"][doc_id]
        rows = text.count("\n") - 1
        if rows <= 0:
            rec.update(status="empty", problem="the report's CSV holds none of the rows the panel reads")
            return
        fs.write_atomic(self.path(doc_id), gzip.compress(text.encode("utf-8"), mtime=0))
        rec.update(status="held", rows=rows, sha256=hashlib.sha256(text.encode()).hexdigest())
        rec.pop("problem", None)

    def is_scanned(self, day: dt.date) -> bool:
        return day.isoformat() in self._scanned

    def mark_scanned(self, day: dt.date) -> None:
        self._scanned.add(day.isoformat())

    def has_scanned(self) -> bool:
        return bool(self._scanned)

    def forget_scanned(self) -> None:
        self._scanned.clear()

    def save(self) -> None:
        self.index["scanned"] = _ranges(self._scanned)
        self.index["filings"] = dict(sorted(self.index["filings"].items()))
        fs.write_json(self.root / INDEX, self.index, sort_keys=True)


def _ranges(days: set[str]) -> list[list[str]]:
    """Sorted days as [first, last] runs: ten years fit in a few lines."""
    out: list[list[str]] = []
    for d in sorted(days):
        if out and dt.date.fromisoformat(out[-1][1]) + dt.timedelta(days=1) == dt.date.fromisoformat(d):
            out[-1][1] = d
        else:
            out.append([d, d])
    return out


def _expand(ranges: list[list[str]]) -> set[str]:
    out: set[str] = set()
    for a, b in ranges:
        day, end = dt.date.fromisoformat(a), dt.date.fromisoformat(b)
        while day <= end:
            out.add(day.isoformat())
            day += dt.timedelta(days=1)
    return out


# -- the universe -------------------------------------------------------------
def wide_universe(data: Path = DATA) -> dict[str, Any]:
    """The comps universe plus the consumer-facing companies of
    data/universe_consumer.json, in the same shape. A code in both keeps its
    comps sector."""
    universe = json.loads(json.dumps(fs.read_json(data / "universe.json")))
    have = {c for sec in universe["sectors"].values() for c in sec["companies"]}
    for name, sec in (fs.read_json(data / "universe_consumer.json", {}) or {}).get("sectors", {}).items():
        target = universe["sectors"].setdefault(name, {"name_en": sec["name_en"], "name_ja": sec["name_ja"],
                                                       "companies": {}})
        for code, meta in sec["companies"].items():
            ed.sec_code(code)
            if code not in have:
                target["companies"][code] = {**meta, "from_memory": True}
                have.add(code)
    return universe


LEGAL_FORMS = re.compile(r"株式会社|（株）|\(株\)|㈱|有限会社|合同会社")


def name_key(name: str) -> str:
    """A company name without what varies between two honest spellings:
    width, case, spaces, dots, the legal form and the word for a holding."""
    text = unicodedata.normalize("NFKC", name or "").upper()
    text = LEGAL_FORMS.sub("", text)
    text = re.sub(r"ホールディングス|ＨＯＬＤＩＮＧＳ|HOLDINGS|グループ|GROUP", "", text)
    return re.sub(r"[\s・･.,，、&＆'’\-‐−]+", "", text)


def same_company(ours: str, theirs: str) -> bool:
    a, b = name_key(ours), name_key(theirs)
    return bool(a) and bool(b) and (a == b or (min(len(a), len(b)) >= 3 and (a in b or b in a)))


def check_names(archive: Archive, universe: dict[str, Any]) -> None:
    """Record per code who EDINET says files under it, and whether that is the
    company we meant. Names change (Z Holdings became LY Corporation), so any
    name the code's filer has used in the window counts."""
    names = {c: m for sec in universe["sectors"].values() for c, m in sec["companies"].items()}
    seen: dict[str, dict[str, Any]] = {}
    for rec in archive.index["filings"].values():
        s = seen.setdefault(rec["code"], {"edinet_code": rec.get("edinet_code"), "names": [], "newest": ""})
        if rec.get("filer_name") and rec["filer_name"] not in s["names"]:
            s["names"].append(rec["filer_name"])
        if rec["filing_date"] >= s["newest"]:
            s["newest"], s["edinet_code"] = rec["filing_date"], rec.get("edinet_code")
    filers: dict[str, dict[str, Any]] = {}
    for code, s in sorted(seen.items()):
        if code not in names:
            continue
        ours = [names[code]["name_ja"], *names[code].get("also", [])]
        ok = any(same_company(o, t) for o in ours for t in s["names"])
        filers[code] = {"edinet_code": s["edinet_code"], "filer_names": sorted(s["names"]), "name_ok": ok,
                        "from_memory": bool(names[code].get("from_memory"))}
    archive.index["filers"] = filers


# -- finding ------------------------------------------------------------------
def season_weight(day: dt.date, year_end_months: dict[int, int]) -> int:
    """How many of our companies usually file their annual report around
    `day`. The law gives three months from the year end and nearly everybody
    uses them: days 70 to 93 count double, days 45 to 100 once."""
    weight = 0
    for month, n in year_end_months.items():
        for year in (day.year, day.year - 1):
            after = (day - dt.date(year, month, calendar.monthrange(year, month)[1])).days
            weight += n * ((45 <= after <= 100) + (70 <= after <= 93))
    return weight


def in_year_weight(day: dt.date, year_end_months: dict[int, int]) -> int:
    """The same for quarterly and half-year reports: due 45 days after the
    period, and most arrive in the last ten of them. (Half-year reports of
    companies that are not listed have three months; none of ours is.)"""
    weight = 0
    for month, n in year_end_months.items():
        for quarter in (3, 6, 9):
            m = (month + quarter - 1) % 12 + 1
            for year in (day.year, day.year - 1):
                after = (day - dt.date(year, m, calendar.monthrange(year, m)[1])).days
                weight += n * ((25 <= after <= 50) + (35 <= after <= 46))
    return weight


Weight = Callable[[dt.date, dict[int, int]], int]


def days_to_scan(archive: Archive, today: dt.date, years: float, year_end_months: dict[int, int],
                 weight: Weight = season_weight) -> list[dt.date]:
    """Unscanned days of the window, likeliest first, then newest first."""
    first = today - dt.timedelta(days=round(years * 365.25))
    days = [first + dt.timedelta(days=i) for i in range((today - first).days + 1)]
    days = [d for d in days if not archive.is_scanned(d)]
    return sorted(days, key=lambda d: (-weight(d, year_end_months), -d.toordinal()))


def record(doc: dict[str, Any], code: str, day: dt.date) -> dict[str, Any]:
    return {
        "code": code, "doc_id": doc["docID"], "doc_type": doc["docTypeCode"],
        "edinet_code": doc.get("edinetCode"), "filer_name": doc.get("filerName"),
        "filing_date": (doc.get("submitDateTime") or day.isoformat())[:10],
        "period_start": doc.get("periodStart"), "period_end": doc.get("periodEnd"),
        "description": doc.get("docDescription"),
        "parent_doc_id": doc.get("parentDocID"),
        "status": "wanted" if str(doc.get("csvFlag", "1")) == "1" else "no_csv",
    }


def discover(client: Any, archive: Archive, codes: list[str], years: float, year_end_months: dict[int, int],
             deadline: float | None = None, clock: Callable[[], float] = time.monotonic,
             log: Callable[..., None] = print, save_every: int = 100, max_days: int | None = None,
             doc_types: tuple[str, ...] = (ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED),
             weight: Weight = season_weight, filers: dict[str, str] | None = None) -> int:
    """Walk unscanned days and add every annual report (and amendment) of
    `codes` to the index; with other `doc_types`, those kinds of report.
    Stops at `deadline` or after `max_days` days. Returns the days still to do.

    `filers` = {EDINET code: our code}: a document whose list entry carries
    no securities code at all is also taken when its filer is one of these
    (the entry is marked `matched_by: edinet_code`). An entry with somebody
    else's securities code is never taken."""
    wanted = {ed.sec_code(c): c for c in codes}
    filers = filers or {}
    if filers and not archive.index.get("by_edinet_code") and archive.has_scanned():
        log("  searching by EDINET code as well: walking the whole window again")
        archive.forget_scanned()
    if filers:
        archive.index["by_edinet_code"] = True
    # An index without the list (written before it existed) has searched for nobody we can name.
    new = sorted(set(codes) - set(archive.index.get("searched", [])))
    if new and archive.has_scanned():
        # their reports lie in days already walked (the lists themselves are in
        # the client's cache, so this costs time, not requests, while that lasts)
        log(f"  {len(new)} new companies: walking the whole window again for {', '.join(new)}")
        archive.forget_scanned()
    archive.index["searched"] = sorted(set(codes) | set(archive.index.get("searched", [])))
    days = days_to_scan(archive, client.today, years, year_end_months, weight)
    done = 0
    for i, day in enumerate(days):
        if (deadline is not None and clock() >= deadline) or (max_days is not None and i >= max_days):
            if max_days is None or i < max_days:
                log(f"  time budget reached: {len(days) - i} days left for the next run")
            archive.save()
            return len(days) - i
        for doc in client.documents(day):
            sec = (doc.get("secCode") or "").strip().upper()
            code = wanted.get(sec) or ("" if sec else filers.get((doc.get("edinetCode") or "").strip(), ""))
            if not code or doc.get("docTypeCode") not in doc_types:
                continue
            if str(doc.get("withdrawalStatus", "0")) != "0":
                continue
            rec = record(doc, code, day)
            if sec not in wanted:
                rec["matched_by"] = "edinet_code"
            old = archive.index["filings"].get(rec["doc_id"])
            if old is None or old["status"] in ("wanted", "no_csv"):
                archive.index["filings"][rec["doc_id"]] = {**(old or {}), **rec}
        if (client.today - day).days > 2:  # the lists of the last days can still grow
            archive.mark_scanned(day)
        done += 1
        if done % save_every == 0:
            archive.save()
            log(f"  scanned {done} of {len(days)} days")
    archive.save()
    return 0


# -- fetching -----------------------------------------------------------------
def fetch(client: Any, archive: Archive, deadline: float | None = None,
          clock: Callable[[], float] = time.monotonic, log: Callable[..., None] = print,
          keep_zips: bool = False, save_every: int = 25) -> int:
    """Download every report that is wanted and not held, newest first, and
    keep its panel rows. Returns how many are still wanted."""
    rejected = archive.rejected()
    todo = sorted((r for r in archive.index["filings"].values() if r["code"] not in rejected and
                   (r["status"] == "wanted" or (r["status"] == "failed" and r.get("attempts", 0) < MAX_ATTEMPTS))),
                  key=lambda r: (r["filing_date"], r["doc_id"]), reverse=True)
    for i, rec in enumerate(todo):
        if deadline is not None and clock() >= deadline:
            log(f"  time budget reached: {len(todo) - i} reports left for the next run")
            archive.save()
            return len(todo) - i
        doc_id = rec["doc_id"]
        try:
            archive.put(doc_id, ps.read_zip(client.csv_zip(doc_id)))
        except Exception as e:  # one bad report must not lose the others
            rec.update(status="failed", attempts=rec.get("attempts", 0) + 1,
                       problem=ed.redact(f"{type(e).__name__}: {e}", getattr(client, "key", None))[:300])
            log(f"  ! {rec['code']} {doc_id}: {rec['problem']}")
        if not keep_zips:
            (Path(client.cache) / "docs" / f"{doc_id}.zip").unlink(missing_ok=True)
        if (i + 1) % save_every == 0:
            archive.save()
            log(f"  fetched {i + 1} of {len(todo)} reports")
    archive.save()
    return 0


def collect(client: Any, archive: Archive, codes: list[str], years: float, months: dict[int, int],
            universe: dict[str, Any], deadline: float | None = None, clock: Callable[[], float] = time.monotonic,
            log: Callable[..., None] = print, keep_zips: bool = False, step: int = 150,
            doc_types: tuple[str, ...] = (ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED),
            weight: Weight = season_weight, filers: dict[str, str] | None = None) -> tuple[int, int]:
    """Search and fetch in turns: `step` days of lists, then every report
    found so far, and again. The likeliest days come first, so a run that
    is cut short has already brought home most of what there is, instead of
    a complete list of reports and none of them. Returns (days, reports) left."""
    while True:
        left = discover(client, archive, codes, years, months, deadline, clock, log, max_days=step,
                        doc_types=doc_types, weight=weight, filers=filers)
        check_names(archive, universe)
        archive.save()
        wanted = fetch(client, archive, deadline, clock, log, keep_zips=keep_zips)
        if not left or (deadline is not None and clock() >= deadline):
            return left, wanted


# -- the report ---------------------------------------------------------------
def run_report(archive: Archive, universe: dict[str, Any], today: dt.date, years: float,
               rows: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Per company: what was found, what is held, and why something is not.
    `rows` = the panel's facts, to count years per metric."""
    first = today - dt.timedelta(days=round(years * 365.25))
    window = [(first + dt.timedelta(days=i)) for i in range((today - first).days - 2)]
    unscanned = [d for d in window if not archive.is_scanned(d)]
    filers = archive.filers()
    by_code: dict[str, list[dict[str, Any]]] = {}
    for rec in archive.index["filings"].values():
        by_code.setdefault(rec["code"], []).append(rec)
    years_of: dict[tuple[str, str], set[str]] = {}
    for r in rows or []:
        if r["primary"]:
            years_of.setdefault((r["code"], r["metric"]), set()).add(r["fiscal_year_end"])
    companies: dict[str, Any] = {}
    for sector, sec in universe["sectors"].items():
        for code, meta in sec["companies"].items():
            docs = sorted(by_code.get(code, []), key=lambda r: (r["filing_date"], r["doc_id"]))
            status: dict[str, int] = {}
            for d in docs:
                status[d["status"]] = status.get(d["status"], 0) + 1
            why: list[str] = []
            if not docs:
                why.append("no annual report under this code in the days scanned"
                           + (f" ({len(unscanned)} days not scanned yet)" if unscanned else
                              ": not listed in the window, or the code is wrong"))
            if filers.get(code, {}).get("name_ok") is False:
                why.append(("left out" if code in archive.rejected() else "kept, but check the name")
                           + f": EDINET files this code under {', '.join(filers[code]['filer_names'])}, "
                           f"we wrote {meta['name_ja']}")
            why += [f"{d['doc_id']} ({d['filing_date']}): {d.get('problem') or d['status']}"
                    for d in docs if d["status"] in ("failed", "no_csv", "empty")]
            ends = sorted(years_of.get((code, "revenue"), ()))
            gaps = [e for a, e in zip(ends, ends[1:]) if hi.years_back(e, 1) != a]
            if gaps:
                why.append(f"no figures for the year before {', '.join(gaps)}")
            companies[code] = {
                "name_en": meta["name_en"], "sector": sector, "reports": status,
                "years": {m: len(years_of.get((code, m), ())) for m in ("revenue", "operating_income", "net_income")},
                "first_year": ends[0] if ends else None, "last_year": ends[-1] if ends else None,
                "missing": why,
            }
    return {
        "window": {"from": first.isoformat(), "to": today.isoformat(), "days": len(window),
                   "days_not_scanned": len(unscanned)},
        "reports": {s: sum(1 for r in archive.index["filings"].values() if r["status"] == s)
                    for s in ("held", "wanted", "failed", "no_csv", "empty")},
        "companies": companies,
    }


def report_text(report: dict[str, Any]) -> list[str]:
    w, r = report["window"], report["reports"]
    lines = [f"window {w['from']} to {w['to']}: {w['days'] - w['days_not_scanned']} of {w['days']} days scanned",
             "reports: " + ", ".join(f"{n} {s}" for s, n in r.items() if n)]
    short = [(c, v) for c, v in report["companies"].items() if v["missing"]]
    full = len(report["companies"]) - len(short)
    lines.append(f"companies: {full} with nothing missing, {len(short)} with something")
    lines += [f"- {c} {v['name_en']}: " + "; ".join(v["missing"]) for c, v in short]
    return lines


def year_end_months(data: Path, archive: Archive) -> dict[int, int]:
    """How many companies close their year in each month, from what is known;
    an unknown company counts as March."""
    months: dict[str, int] = {}
    for code, rec in (fs.read_json(data / "filings.json", {}) or {}).get("originals", {}).items():
        if rec.get("period_end"):
            months[code] = int(rec["period_end"][5:7])
    for rec in archive.index["filings"].values():
        if rec.get("period_end"):
            months[rec["code"]] = int(rec["period_end"][5:7])
    out: dict[int, int] = {}
    codes = [c for sec in wide_universe(data)["sectors"].values() for c in sec["companies"]]
    for code in codes:
        m = months.get(code, 3)
        out[m] = out.get(m, 0) + 1
    return out


def mark_for_reparse(archive: Archive) -> int:
    """Every report that was read (held, or found empty) becomes wanted
    again. The index of what exists and the days searched are kept, so the
    next fetch reads each report once more and searches nothing."""
    n = 0
    for rec in archive.index["filings"].values():
        if rec["status"] in ("held", "empty"):
            rec["status"] = "wanted"
            n += 1
    return n


def in_year_summary(archive: Archive) -> list[str]:
    """Counts only: reports by kind, year of filing and what became of them."""
    table: dict[tuple[str, str], dict[str, int]] = {}
    for rec in archive.index["filings"].values():
        cell = table.setdefault((rec["doc_type"], rec["filing_date"][:4]), {})
        cell[rec["status"]] = cell.get(rec["status"], 0) + 1
    lines = [f"type {t} filed {y}: " + ", ".join(f"{n} {st}" for st, n in sorted(cell.items()))
             for (t, y), cell in sorted(table.items())]
    bad = [f"- {r['code']} {r['doc_id']} ({r['filing_date']}, type {r['doc_type']}): {r.get('problem') or r['status']}"
           for r in sorted(archive.index["filings"].values(), key=lambda r: (r["code"], r["filing_date"]))
           if r["status"] in ("failed", "no_csv", "empty")]
    return lines + bad


def in_year_main(args: argparse.Namespace) -> int:
    """`--inyear`: the same search and fetch for quarterly and half-year
    reports, kept in their own folder with their own filter. The year-end
    months that order the search come from the annual archive."""
    from . import inyear as iy

    out = Path(args.out) if args.out != str(DATA / "history") else iy.OUT
    archive = Archive(out, keep=iy.keep)
    universe = wide_universe(DATA)
    codes = [c for sec in universe["sectors"].values() for c in sec["companies"]]
    if args.reparse:
        print(f"{mark_for_reparse(archive)} reports will be read again")
        archive.save()
    # who files under each of our codes, as the annual reports' lists named them
    annual = Archive(DATA / "history")
    filers = {f["edinet_code"]: code for code, f in annual.filers().items()
              if f.get("edinet_code") and code not in annual.rejected()} if args.by_edinet_code else None
    if not args.report:
        try:
            client = ed.Edinet(cache_dir=args.cache)
        except ed.EdinetError as e:
            print(f"error: {e}", file=sys.stderr)
            return 2
        deadline = time.monotonic() + args.budget_minutes * 60
        try:
            print(f"looking for in-year reports of {len(codes)} companies, {args.years:g} years back…")
            left, wanted = collect(client, archive, codes, args.years, year_end_months(DATA, Archive(DATA / "history")),
                                   universe, deadline, keep_zips=args.keep_zips, doc_types=ed.IN_YEAR_REPORTS,
                                   weight=in_year_weight, filers=filers)
        except ed.EdinetError as e:
            archive.save()
            print(f"error: {e}", file=sys.stderr)
            return 2
        print(f"left for the next run: {left} days, {wanted} reports")
    check_names(archive, universe)
    archive.save()
    lines = in_year_summary(archive)
    print("\n".join(lines))
    from .build import to_page
    to_page(["## In-year reports for the panel", "", *lines])
    return 0


def main(argv: list[str] | None = None) -> int:
    from . import panel as pn

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", type=float, default=10.0, help="how far back to look (EDINET serves ten years)")
    ap.add_argument("--budget-minutes", type=float, default=100.0,
                    help="stop cleanly after this long; the next run continues")
    ap.add_argument("--out", default=str(DATA / "history"))
    ap.add_argument("--cache", default=str(ROOT / "cache"))
    ap.add_argument("--report", action="store_true", help="no network: write and print the report of what is held")
    ap.add_argument("--keep-zips", action="store_true")
    ap.add_argument("--reparse", action="store_true",
                    help="with --inyear: read every held report again from the kept downloads (after a change "
                         "to what is kept of a report); EDINET is asked only for what the cache lacks")
    ap.add_argument("--by-edinet-code", action="store_true",
                    help="with --inyear: also take a list entry that has no securities code when its filer is one "
                         "of ours (walks the window again once; the lists come from the cache)")
    ap.add_argument("--inyear", action="store_true",
                    help="quarterly and half-year reports instead, into data/inyear (then: python -m pipeline.inyear)")
    args = ap.parse_args(argv)
    if args.inyear:
        return in_year_main(args)
    out = Path(args.out)
    archive = Archive(out)
    universe = wide_universe(DATA)
    codes = [c for sec in universe["sectors"].values() for c in sec["companies"]]
    today = dt.datetime.now(ed.JST).date()
    if not args.report:
        try:
            client = ed.Edinet(cache_dir=args.cache)
        except ed.EdinetError as e:
            print(f"error: {e}", file=sys.stderr)
            return 2
        today = client.today
        deadline = time.monotonic() + args.budget_minutes * 60
        try:
            print(f"looking for annual reports of {len(codes)} companies, {args.years:g} years back…")
            left, wanted = collect(client, archive, codes, args.years, year_end_months(DATA, archive), universe,
                                   deadline, keep_zips=args.keep_zips)
        except ed.EdinetError as e:
            archive.save()  # what was found so far is good
            print(f"error: {e}", file=sys.stderr)
            return 2
        print(f"left for the next run: {left} days, {wanted} reports")
    check_names(archive, universe)
    archive.save()
    rows = pn.build_facts(pn.held_filings(fs.FactStore(DATA / "facts"), archive))
    report = run_report(archive, universe, today, args.years, rows)
    fs.write_json(out / REPORT, report)
    lines = report_text(report)
    print("\n".join(lines))
    from .build import to_page
    to_page(["## Annual reports for the panel", "", *lines])
    return 0


if __name__ == "__main__":
    sys.exit(main())
