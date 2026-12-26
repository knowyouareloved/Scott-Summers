"""What was filed after the freeze, beside the frozen panels, never in them.

Two studies and one public record stand on `data/history` and `data/inyear`, by hash. A monthly refresh
that wrote into those folders would pull the ground from under all three. So new reports go to a second,
small place, in the same layout:

    data/live/history/filings.json, filings/<doc>.tsv.gz     annual reports the frozen folder does not hold
    data/live/history/facts.csv                              the rows of those documents
    data/live/inyear/...                                     the same for half-year (and quarterly) reports
    data/live/*/manifest.json                                counts, the day, and the hash of the frozen facts it extends

"The whole panel" is the frozen rows, exactly as they are, plus the rows of the new documents:

    from pipeline import extend
    extend.annual_facts()      rows as panel.read_csv gives them for data/history/facts.csv
    extend.inyear_facts()      rows as inyear.read_csv gives them for data/inyear/facts.csv

    python -m pipeline.extend --into DIR       write both whole panels as folders: DIR/history, DIR/inyear
                                               (for whatever takes a panel folder: lab.study --panel, Part R's --history)
    python -m pipeline.extend --prepare DIR    a scratch copy for new reports to be added to
    python -m pipeline.extend --fetch DIR PART find and download what was filed since the freeze (needs EDINET_API_KEY)
    python -m pipeline.extend --take DIR PART  move what was added there to data/live/PART (all of it or nothing)
    python -m pipeline.extend --check          the frozen panels rebuild from their own kept reports, and data/live
                                               holds nothing frozen, nothing damaged and nothing but what its reports give

A new document can change how an OLD one would be read today (a year end that moved shows only later). The old
rows still stay as frozen: they are what was known and used. `--take` counts such rows and says so.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import sys
import tempfile
import time
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any

from . import archive as ar
from . import edinet as ed
from . import facts as fs
from . import inyear as iy
from . import panel as pn

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PARTS = ("history", "inyear")
SCHEMA = "tokyo-comps/live@1"
Row = dict[str, Any]
Filing = tuple[str, list[Any], dict[str, Any]]


def _archive(part: str, root: Path) -> ar.Archive:
    return ar.Archive(root) if part == "history" else iy.archive_of(root)


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _read(part: str, path: Path) -> list[Row]:
    return pn.read_csv(path) if part == "history" else iy.read_csv(path)


def _columns(part: str) -> list[str]:
    return pn.FACT_COLUMNS if part == "history" else iy.FACT_COLUMNS


def _order(part: str) -> Any:
    if part == "inyear":
        return iy.sort_key
    return lambda r: (r["code"], r["fiscal_year_end"], r["metric"], r["scope"], *pn.vintage(r), r["source"],
                      r["standard"], r["element"])      # the order panel.build_facts writes


def held(index: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {doc: rec for doc, rec in index["filings"].items() if rec["status"] == "held"}


UNREAD = ("wanted", "failed", "no_csv")


def unread(index: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Original annual reports that EDINET lists and we could not read yet."""
    return {doc: rec for doc, rec in index["filings"].items() if rec["status"] in UNREAD and rec["doc_type"] == ed.ANNUAL_REPORT}


# -- reading ------------------------------------------------------------------
def facts(part: str, data: Path = DATA) -> list[Row]:
    """The whole panel's rows. Without anything new: the frozen file's rows, in its order."""
    frozen = _read(part, data / part / "facts.csv")
    path = data / "live" / part / "facts.csv"
    new = _read(part, path) if path.exists() else []
    if part == "inyear" and has_new("history", data):
        new = _with_full_years(frozen, new, pn.read_csv(data / "live" / "history" / "facts.csv"))
    return sorted(frozen + new, key=_order(part)) if new else frozen


def _with_full_years(frozen: list[Row], new: list[Row], annual: list[Row]) -> list[Row]:
    """The in-year panel repeats the annual reports as its rows of the full year. Those of new annual
    reports are laid out here and not stored, so the two parts can be renewed one without the other. The
    marks that compare rows with each other are worked out over everything; the frozen rows keep theirs."""
    added = [{**r, "flags": list(r["flags"])} for r in new + iy.fy_rows(annual)]
    everything = [{**r, "flags": list(r["flags"])} for r in frozen] + added
    iy.spread_irregular(everything)
    pn.mark_revenue_standard(everything)
    iy.mark_restatements(everything)
    return added


def annual_facts(data: Path = DATA) -> list[Row]:
    return facts("history", data)


def inyear_facts(data: Path = DATA) -> list[Row]:
    return facts("inyear", data)


def annual_panel(data: Path = DATA) -> tuple[list[Row], list[Row]]:
    """(panel rows, company rows) of the whole annual panel: the newest view."""
    rows = annual_facts(data)
    return pn.build_panel(rows), pn.build_companies(rows, ar.wide_universe(data), _filers("history", data))


def has_new(part: str, data: Path = DATA) -> bool:
    return (data / "live" / part / "facts.csv").exists()


def _filers(part: str, data: Path) -> dict[str, dict[str, Any]]:
    live, frozen = (_archive(part, root).filers() for root in (data / "live" / part, data / part))
    return {**frozen, **live}


# -- the scratch copy the fetch works in --------------------------------------
def prepare(into: Path, data: Path = DATA) -> None:
    """Frozen and new reports together, as one archive folder per part. The kept reports are links, so
    this is small; the index is a merged copy. `archive.put` replaces files, it never writes into
    one, so a link never leads it to a frozen file."""
    for part in PARTS:
        out = into / part
        (out / "filings").mkdir(parents=True, exist_ok=False)
        frozen, live = (fs.read_json(root / "filings.json", None) for root in (data / part, data / "live" / part))
        index = dict(live or frozen)
        index["filings"] = {**(live or {"filings": {}})["filings"], **frozen["filings"]}
        fs.write_json(out / "filings.json", index, sort_keys=True)
        for root in (data / "live" / part, data / part):
            for path in (root / "filings").glob("*.tsv.gz"):
                os.symlink(path.resolve(), out / "filings" / path.name)


class _Noting:
    """The client, noting the working days on which nobody filed anything: a holiday or a fault on EDINET's side, which
    `edinet.py` cannot tell apart. They count as read, and the next run asks for them once more."""

    def __init__(self, client: Any, index: dict[str, Any]):
        self.client, self.index = client, index

    def __getattr__(self, name: str) -> Any:
        return getattr(self.client, name)

    def documents(self, day: dt.date) -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = self.client.documents(day)
        empty = set(self.index.get("empty_days", [])) - {day.isoformat()}
        if not found and day.weekday() < 5:
            empty.add(day.isoformat())
        self.index["empty_days"] = sorted(empty)
        return found


def fetch(client: Any, scratch: Path, part: str, data: Path = DATA, deadline: float | None = None,
          log: Callable[..., None] = print) -> tuple[int, int]:
    """`pipeline.archive`'s own search and download into scratch/part, with two things its command line does not do
    for annual reports. It goes back to the freeze, however long ago that is (a year is not enough when the key comes
    late). And it takes a report that EDINET lists with no securities code when its filer is one of ours: that is how
    a company files after it has left the market. Returns (days, reports) left for the next run."""
    archive = _archive(part, scratch / part)
    annual, universe = ar.Archive(data / "history"), ar.wide_universe(data)
    filers = {f["edinet_code"]: code for code, f in annual.filers().items() if f.get("edinet_code") and code not in annual.rejected()}
    freeze = dt.date.fromisoformat(fs.read_json(data / part / "filings.json")["scanned"][-1][1])
    years = max((client.today - freeze).days + 1, 30) / 365.25
    kinds, weight = ((ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED), ar.season_weight) if part == "history" else (ed.IN_YEAR_REPORTS, ar.in_year_weight)
    codes = [c for sec in universe["sectors"].values() for c in sec["companies"]]
    for rec in archive.index["filings"].values():
        if rec["status"] in UNREAD:     # pipeline.archive gives up after three tries and never looks again for a late CSV
            rec.update(status="wanted", attempts=0)
            (Path(client.cache) / "lists" / f"{rec['filing_date']}.json").unlink(missing_ok=True)
    for day in archive.index.get("empty_days", []):
        archive._scanned.discard(day)
    left = ar.collect(_Noting(client, archive.index), archive, codes, years, ar.year_end_months(data, annual), universe, deadline, log=log,
                      doc_types=kinds, weight=weight, filers=filers)
    ar.check_names(archive, universe)
    archive.save()
    return left


def _rows(part: str, archive: Any, annual: Iterable[Row], problems: list[dict[str, str]] | None = None) -> list[Row]:
    if part == "history":
        return pn.build_facts(archive.filings(), problems=problems)
    return iy.build_facts(archive.filings(), annual, problems=problems)


def _own(part: str, whole: list[Row], old_docs: set[str]) -> list[Row]:
    """The rows data/live/PART stores: those of documents the frozen part does not hold, and in the in-year
    part no full-year rows (see _with_full_years)."""
    return [r for r in whole if r["doc_id"] not in old_docs and (part == "history" or r["doc_kind"] != "annual")]


def take(scratch: Path, part: str, data: Path = DATA, stamp: str = "") -> dict[str, Any]:
    """What `pipeline.archive` added to scratch/part becomes data/live/part. Refuses if a frozen document
    is missing or differs there. The folder is built beside its place and swapped in at the end."""
    frozen = fs.read_json(data / part / "filings.json")
    archive = _archive(part, scratch / part)
    then, now = held(frozen), held(archive.index)
    moved = sorted(d for d, rec in then.items() if d not in now or now[d]["sha256"] != rec["sha256"])
    if moved:
        raise ValueError(f"{len(moved)} frozen documents are missing or changed in {scratch / part} (first: {moved[0]})")
    new = sorted(set(now) - set(then))
    before = held(fs.read_json(data / "live" / part / "filings.json", {"filings": {}}))
    lost = sorted(set(before) - set(new))
    if lost:
        raise ValueError(f"{len(lost)} documents taken earlier are gone (first: {lost[0]})")
    waiting = unread(archive.index) if part == "history" else {}
    # A day whose report is listed and not read has not been read. arena.score closes a fiscal year by these days, and
    # must not say "no report by the closing day" of a company that filed one.
    archive.index["scanned"] = ar._ranges(ar._expand(archive.index["scanned"]) - {r["filing_date"] for r in waiting.values()})
    problems: list[dict[str, str]] = []
    whole = _rows(part, archive, annual_facts(data), problems)
    old_docs = {r["doc_id"] for r in _read(part, data / part / "facts.csv")}
    mine = _own(part, whole, old_docs)
    text = pn.to_csv(mine, _columns(part))
    as_frozen = (data / part / "facts.csv").read_text(encoding="utf-8")
    kept = set(as_frozen.splitlines()[1:])
    reread = sum(line not in kept for line in
                 pn.to_csv([r for r in whole if r["doc_id"] in old_docs], _columns(part)).splitlines()[1:])
    index = {**archive.index, "filings": {d: r for d, r in archive.index["filings"].items() if d not in frozen["filings"]}}
    manifest = {
        "schema": SCHEMA, "part": part, "synthetic": False, "generated_at": stamp or _now(),
        "source": "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan (PDL 1.0). Processed by pipeline/extend.py.",
        "extends": {"facts_sha256": _sha(data / part / "facts.csv"), "documents": len(then)},
        "counts": {"documents": len(new), "facts": len(mine), "added_now": len(set(new) - set(before)),
                   "frozen_rows_that_would_read_differently_today": reread},
        "listed_but_not_read": {d: f"{r['code']}, filed {r['filing_date']}: {r.get('problem') or r['status']}" for d, r in sorted(waiting.items())},
        "unreadable": [p for p in problems if p["doc_id"] in set(new)],
        "files": {"facts.csv": hashlib.sha256(text.encode()).hexdigest()},
    }
    target = data / "live" / part
    target.parent.mkdir(parents=True, exist_ok=True)
    beside = Path(tempfile.mkdtemp(prefix=f".{part}-", dir=target.parent))
    try:
        (beside / "filings").mkdir()
        for doc in new:
            shutil.copyfile(scratch / part / "filings" / f"{doc}.tsv.gz", beside / "filings" / f"{doc}.tsv.gz")
        fs.write_json(beside / "filings.json", index, sort_keys=True)
        if mine:
            fs.write_atomic(beside / "facts.csv", text)
        fs.write_json(beside / "manifest.json", manifest)
        found = _live_problems(part, beside, data)
        if found:
            raise ValueError("; ".join(found[:3]))
        beside.chmod(0o755)
        if target.exists():
            shutil.rmtree(target)
        beside.rename(target)
    finally:
        shutil.rmtree(beside, ignore_errors=True)
    return manifest


def _now() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


# -- whole panels as folders --------------------------------------------------
def write_whole(into: Path, data: Path = DATA) -> None:
    """DIR/history and DIR/inyear as pipeline.panel and pipeline.inyear would write them. With nothing new
    they are the frozen files, byte for byte."""
    universe = ar.wide_universe(data)
    for part in PARTS:
        out = into / part
        out.mkdir(parents=True, exist_ok=True)
        if not has_new(part, data) and not (part == "inyear" and has_new("history", data)):
            for path in (data / part).iterdir():
                if path.is_file():
                    shutil.copyfile(path, out / path.name)
            continue
        rows, stamp = facts(part, data), _stamp(data)
        if part == "history":
            files = pn.render(rows, universe, _filers(part, data), synthetic=False, generated_at=stamp)
        else:
            index = _merged_index(part, data)
            day = dt.date.fromisoformat(stamp[:10])
            files = iy.render(rows, universe, iy.coverage(rows, index, universe, day, 10.0), synthetic=False, generated_at=stamp,
                              annual_manifest=fs.read_json(into / "history" / "manifest.json"))
        pn.write(files, out)


def _stamp(data: Path) -> str:
    """The day the whole stands on: the later of the two parts' own. (Part R's script reads it.)"""
    return max(m["generated_at"] for part in PARTS if (m := fs.read_json(data / "live" / part / "manifest.json", None)))


def _merged_index(part: str, data: Path) -> dict[str, Any]:
    frozen, live = (fs.read_json(root / "filings.json", {"filings": {}}) for root in (data / part, data / "live" / part))
    return {**frozen, **live, "filings": {**live["filings"], **frozen["filings"]}}


# -- the check ----------------------------------------------------------------
class _Both:
    """The frozen reports, then the new ones, as one archive to read from."""

    def __init__(self, *archives: ar.Archive):
        self.archives = archives

    def filings(self) -> Iterator[Filing]:
        for archive in self.archives:
            yield from archive.filings()


def _live_problems(part: str, folder: Path, data: Path) -> list[str]:
    """Everything that is wrong with one folder of new reports, without rebuilding rows."""
    if not (folder / "filings.json").exists():
        return [f"{part}: no filings.json"]
    manifest, archive = fs.read_json(folder / "manifest.json", {}), _archive(part, folder)
    out: list[str] = []
    frozen = fs.read_json(data / part / "filings.json")["filings"]
    both = sorted(set(archive.index["filings"]) & set(frozen))
    if both:
        out.append(f"{part}: {len(both)} frozen documents stand among the new ones (first: {both[0]})")
    if (manifest.get("extends") or {}).get("facts_sha256") != _sha(data / part / "facts.csv"):
        out.append(f"{part}: these reports extend another data/{part}/facts.csv than the one here")
    docs = set(held(archive.index))
    there = {p.name.removesuffix(".tsv.gz") for p in (folder / "filings").glob("*.tsv.gz")}
    if docs != there:
        out.append(f"{part}: the index and the kept files differ ({', '.join(sorted(docs ^ there)[:3])})")
    for doc in sorted(docs & there):
        try:
            archive.facts(doc)
        except (ValueError, OSError) as e:
            out.append(f"{part}: {doc} cannot be read: {e}")
    table = folder / "facts.csv"
    if (manifest.get("files") or {}).get("facts.csv") != (_sha(table) if table.exists()
                                                         else hashlib.sha256(pn.to_csv([], _columns(part)).encode()).hexdigest()):
        out.append(f"{part}: facts.csv is not the one the manifest vouches for")
    return out


def check(data: Path = DATA) -> list[str]:
    """[] when all is well. Rebuilds the frozen panels from their own reports and from nothing else: the
    latest reports in data/facts change every month and have no say here."""
    out: list[str] = []
    for part in PARTS:
        frozen = _archive(part, data / part)
        rows = _rows(part, frozen, pn.read_csv(data / "history" / "facts.csv"))
        tables = {"facts.csv": pn.to_csv(rows, _columns(part))}
        if part == "history":           # (the in-year panel's other files: python -m pipeline.inyear --check)
            tables["panel.csv"] = pn.to_csv(pn.build_panel(rows), pn.PANEL_COLUMNS)
            tables["companies.csv"] = pn.to_csv(pn.build_companies(rows, ar.wide_universe(data), frozen.filers()), pn.COMPANY_COLUMNS)
        out += [f"{part}: the kept reports do not give the frozen data/{part}/{name}" for name, text in tables.items()
                if text != (data / part / name).read_text(encoding="utf-8")]
        folder = data / "live" / part
        if not folder.exists():
            continue
        found = _live_problems(part, folder, data)
        if not found:
            both = _Both(frozen, _archive(part, folder))
            whole = _rows(part, both, annual_facts(data))
            again = pn.to_csv(_own(part, whole, {r["doc_id"] for r in rows}), _columns(part))
            table = folder / "facts.csv"
            if again != (table.read_text(encoding="utf-8") if table.exists() else pn.to_csv([], _columns(part))):
                found.append(f"{part}: data/live/{part}/facts.csv is not what its reports give")
        out += found
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    what = ap.add_mutually_exclusive_group(required=True)
    what.add_argument("--into", type=Path, metavar="DIR", help="write both whole panels as folders")
    what.add_argument("--prepare", type=Path, metavar="DIR", help="a scratch copy for new reports to be added to")
    what.add_argument("--fetch", nargs=2, metavar=("DIR", "PART"), help="what was filed since the freeze -> DIR/PART (needs EDINET_API_KEY)")
    what.add_argument("--take", nargs=2, metavar=("DIR", "PART"), help="what was added there becomes data/live/PART")
    what.add_argument("--check", action="store_true", help="exit 1 if the frozen panels or data/live are not what their reports give")
    ap.add_argument("--budget-minutes", type=float, default=20.0, help="with --fetch: stop cleanly after this long; the next run continues")
    ap.add_argument("--cache", type=Path, default=ROOT / "cache")
    args = ap.parse_args(argv)
    for given in (args.take, args.fetch):
        if given and given[1] not in PARTS:
            ap.error(f"PART is one of {', '.join(PARTS)}")
    try:
        if args.check:
            problems = check()
            print("\n".join(problems) if problems else "the frozen panels rebuild from their reports, and data/live extends them")
            return 1 if problems else 0
        if args.into:
            write_whole(args.into)
            print(f"whole panels written to {args.into}")
        elif args.prepare:
            prepare(args.prepare)
            print(f"ready for new reports: {args.prepare}")
        elif args.fetch:
            days, reports = fetch(ed.Edinet(cache_dir=args.cache), Path(args.fetch[0]), args.fetch[1],
                                  deadline=time.monotonic() + args.budget_minutes * 60)
            print(f"left for the next run: {days} days, {reports} reports")
        else:
            scratch, part = Path(args.take[0]), args.take[1]
            manifest = take(scratch, part)
            counts, waiting = manifest["counts"], manifest["listed_but_not_read"]
            # (first, because the pull request shows the start of this line only)
            late = f"NOT READ YET, and no fiscal year closes over it: {'; '.join(waiting.values())}. " if waiting else ""
            print(f"{late}data/live/{part}: {counts['documents']} reports since the freeze, {counts['added_now']} of them new today, "
                  f"{counts['facts']} rows; {counts['frozen_rows_that_would_read_differently_today']} frozen rows would read "
                  "differently today and stay as they are")
    except (ValueError, OSError, ed.EdinetError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
