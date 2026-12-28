"""From the reports held to a warehouse, in one command that can be cut off at any moment and started again.

    python -m warehouse.build --out DIR                          our 136, from the kept reports in data/ (no key, no network)
    python -m warehouse.build --out DIR --parts DIR              and the parts a fetch left in DIR/parts/reader and /workshop
    python -m warehouse.build --out DIR --check                  do the files match the snapshot, and the 136 the frozen panels?

Three layers: raw (the packed parts of market/fetch.py), cleaned (`line`, one file per part), ready (all other tables). A file is
named after what it was made from, written under another name and then renamed: a file that is there is whole, and a run that
died goes on behind it. No file is changed afterwards. When all are written the audit looks at them, and only then does
current.json name the new snapshot. A company is read again only if its reports, their entries in EDINET's list or the reader changed."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import fcntl
import functools
import hashlib
import importlib.util
import json
import multiprocessing
import os
import shutil
import sys
import tempfile
from collections import defaultdict
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Any

from market import census as ce
from market import panel as mp
from market import gates, split
from market.fetch import ANNUAL, LINES, Parts, read_reports
from market.industries import FINANCE
from market.industries import INTO as INDUSTRIES
from pipeline import inyear as iy
from pipeline import panel as pn
from pipeline import parse as ps
from pipeline.facts import write_atomic

from . import raw, tables
from .tables import FIGURES, KEY, VINTAGE, Row

if TYPE_CHECKING:
    import duckdb

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "cache" / "warehouse"
EMISSIONS = raw.DATA / "emissions" / "emission.csv.gz"
SCHEMA = "tokyo-comps/warehouse@1"
BUCKETS = 64        # files a table of figures is cut into, by company
KEEP = 3            # snapshots whose files are not cleared away
READER = [ROOT / p for p in ("pipeline/panel.py", "pipeline/inyear.py", "pipeline/parse.py", "pipeline/history.py", "pipeline/facts.py", "pipeline/elements.yaml",
                             "market/panel.py", "market/gates.py", "warehouse/build.py", "warehouse/tables.py")]
VERSION = {"annual": f"pipeline.panel@{pn.PARSER}", "in_year": f"pipeline.inyear@{iy.PARSER}"}     # which reader made a row: the column `reader`
Audit = Callable[["duckdb.DuckDBPyConnection", bool], list[str]]        # (the new snapshot, is there an old one under `old.`?) -> why not


class Refused(RuntimeError):
    """The new snapshot did not pass; the old one stands."""


def digest(*what: Any) -> str:
    return hashlib.sha256(json.dumps(what, ensure_ascii=False, sort_keys=True, default=str).encode()).hexdigest()


def code_of(entry: dict[str, str]) -> str | None:
    """The four characters of the securities code; EDINET writes zeros where there is none yet."""
    code = entry["sec_code"][:4]
    return code if code.strip("0") else None


def bucket(edinet_code: str) -> int:
    return int(edinet_code[1:]) % BUCKETS


@contextmanager
def alone(out: Path) -> Iterator[None]:
    """One build at a time. The lock goes with the process, however it ends."""
    out.mkdir(parents=True, exist_ok=True)
    with (out / ".lock").open("w") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refused(f"another build is at work in {out}") from None
        yield


# -- small tools for DuckDB -----------------------------------------------------------------------
def engine(out: Path, memory: str = "1GB", threads: int = 1) -> duckdb.DuckDBPyConnection:
    import duckdb
    return duckdb.connect(config={"memory_limit": memory, "threads": threads, "temp_directory": str(out / "tmp")})


def load(con: duckdb.DuckDBPyConnection, out: Path, name: str, columns: dict[str, str], rows: Iterable[Iterable[Any]]) -> None:
    """Python rows into a table by way of a file, which is much faster than one insert after another. None is NULL and '' is ''."""
    with tempfile.NamedTemporaryFile("w", dir=out / "tmp", suffix=".csv", encoding="utf-8", newline="") as f:
        csv.writer(f, quoting=csv.QUOTE_NOTNULL, lineterminator="\n").writerows(rows)
        f.flush()
        con.execute(f"""create or replace temp table "{name}" as select * from read_csv($file, header = false, auto_detect = false, delim = ',', quote = '"', escape = '"',
                        nullstr = '', allow_quoted_nulls = false, parallel = false, max_line_size = 10000000, columns = {json.dumps(columns)})""", {"file": f.name})


def save(con: duckdb.DuckDBPyConnection, out: Path, path: Path, query: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    half = out / "tmp" / f"{path.name}.{os.getpid()}"
    con.execute(f"copy ({query}) to '{str(half).replace(chr(39), chr(39) * 2)}' (format parquet, compression zstd)")
    os.replace(half, path)


# -- cleaned: one file of lines per part ----------------------------------------------------------
def clean(con: duckdb.DuckDBPyConnection, out: Path, parts: Parts, held: dict[str, Row], known: dict[str, Path]) -> None:
    """The lines of each part with their number inside the report: the reader takes the first element that fits, so their order
    is part of what a report says. A report that names another filer on its own first page is not taken over. `known`: part -> its file."""
    of_part: dict[int, list[tuple[str, str]]] = defaultdict(list)
    for d, r in held.items():
        if r["parts"] is parts:
            of_part[r["part"]].append((d, r["edinet_code"]))
    for led in parts.ledgers():
        mine = of_part[led["part"]]
        path = out / "cleaned" / "line" / f"{parts.group}-{led['part']:05d}-{digest(1, led['sha256'], sorted(mine))[:16]}.parquet"
        known[f"{parts.group}/{led['part']}"] = path
        if path.exists():
            continue
        load(con, out, "held", {"doc_id": "VARCHAR", "edinet_code": "VARCHAR"}, mine)
        con.execute(f"""create or replace temp table part as select row_number() over () as n, * from read_csv($file, header = true, auto_detect = false, delim = '\t', quote = '', escape = '',
                        nullstr = '\x01', parallel = false, compression = 'gzip', max_line_size = 10000000, columns = {json.dumps(dict.fromkeys(LINES, 'VARCHAR'))})""",
                    {"file": str(parts.root / led["file"])})
        save(con, out, path, """
            with other as (select doc_id from part join held using (doc_id) where element = 'jpdei_cor:EDINETCodeDEI' and trim(value) not in ('', edinet_code))
            select doc_id, (row_number() over (partition by doc_id order by n))::integer as line_no, edinet_code, element, context, unit, value
            from part join held using (doc_id) where doc_id not in (from other) order by edinet_code, doc_id, line_no""")


# -- ready: the figures, one bucket of companies at a time ------------------------------------------
def read_company(code: str, docs: dict[str, list[ps.Fact]], entry: dict[str, dict[str, str]], cfg: dict[str, Any]) -> tuple[list[Row], list[Row], list[dict[str, str]]]:
    """What market/panel.py makes of one company, with the frozen reader. A report that fails a check of market/gates.py is named, and
    the company is read once more without it: a report has a say in how the others are labelled."""
    problems: list[dict[str, str]] = []
    filings = [(code, docs[d], mp.meta(entry[d])) for d in sorted(docs)]
    annual = mp.drop_ordinary_revenue(pn.build_facts((f for f in filings if f[2]["doc_type"] in ANNUAL), cfg, problems))
    in_year = mp.drop_ordinary_revenue(iy.build_facts((f for f in filings if f[2]["doc_type"] not in ANNUAL), annual, cfg, problems))
    problems = [{**p, "problem": f"reader: {p['problem']}"} for p in problems]
    said: dict[str, list[Row]] = defaultdict(list)
    for r in (*annual, *(r for r in in_year if r["period"] != "FY")):
        said[r["doc_id"]].append(r)
    failed = {d: ", ".join(k for k, v in gates.check(rows, docs[d], mp.meta(entry[d])).items() if v == "fail") for d, rows in said.items()}
    if wrong := {d: why for d, why in failed.items() if why}:
        annual, in_year, more = read_company(code, {d: facts for d, facts in docs.items() if d not in wrong}, entry, cfg)
        problems = more + [{"doc_id": d, "problem": f"check: {why}"} for d, why in wrong.items()]
    return annual, in_year, problems


def facts_of(con: duckdb.DuckDBPyConnection, source: str, companies: list[str], docs: Iterable[str]) -> Iterator[tuple[str, dict[str, list[ps.Fact]]]]:
    """(company, its reports' lines in their order), one company after another."""
    take = set(docs)
    got = con.execute(f"select edinet_code, doc_id, element, context, unit, value from {source} where list_contains($who, edinet_code) order by edinet_code, doc_id, line_no",
                      {"who": companies})
    who, mine = "", defaultdict[str, list[ps.Fact]](list)
    while batch := got.fetchmany(50_000):
        for code, doc, *fact in batch:
            if code != who:
                if mine:
                    yield who, mine
                who, mine = code, defaultdict(list)
            if doc in take:
                mine[doc].append(ps.Fact(*fact))
    if mine:
        yield who, mine


elements = functools.cache(ps.load_elements)


def fill(job: dict[str, Any]) -> None:
    """The files of one bucket: companies that did not change are copied from the old files, the others are read again."""
    out, cfg = Path(job["out"]), elements()
    con = engine(out)
    found: dict[str, list[list[Any]]] = {"unread": [], "annual": [], "in_year": []}
    if job["read"]:
        for who, docs in facts_of(con, tables.files(job["lines"]), sorted(job["read"]), job["entries"]):
            annual, in_year, problems = read_company(job["read"][who], docs, job["entries"], cfg)
            found["unread"] += [[p["doc_id"], who, p["problem"]] for p in problems]
            for table, rows in (("annual", annual), ("in_year", in_year)):
                found[table] += [[*(";".join(r["flags"]) if c == "flags" else r.get(c) for c in FIGURES[table]), who, i] for i, r in enumerate(rows)]
    for table, listed in found.items():         # `unread` first: the bucket counts as done when the last file is there
        path = Path(job["paths"][table])
        columns = {"doc_id": "VARCHAR", "edinet_code": "VARCHAR", "problem": "VARCHAR"} if table == "unread" else \
            {**{c: tables.type_of(c) for c in FIGURES[table]}, "edinet_code": "VARCHAR", "row_no": "INTEGER"}
        load(con, out, "new", columns, listed)
        fresh = "select * from new"
        if table != "unread":
            # From the day a report that knows more is filed, a row is history. Two rows of one report can fall on one year after a moved year end: the first speaks.
            fresh = f"""select * exclude (row_no), filed_on as known_from, '{VERSION[table]}' as reader, case when "primary" = 1 then min(filed_on) over (partition by "primary", {', '.join(KEY[table])}
                        order by {', '.join(VINTAGE[table])}, row_no desc rows between 1 following and unbounded following) end as known_to, row_no from new"""
        if job["old"].get(table) and job["same"]:
            keep = ", ".join(f"'{c}'" for c in job["same"])
            fresh = f"({fresh}) union all (select * from read_parquet('{job['old'][table]}') where edinet_code in ({keep}))"
        save(con, out, path, f"select * from ({fresh}) order by edinet_code, {'doc_id' if table == 'unread' else 'row_no'}")
    con.close()


# -- ready: who filed what --------------------------------------------------------------------------
REPORT = {"doc_id": "VARCHAR", "edinet_code": "VARCHAR", "grp": "VARCHAR", "doc_type": "VARCHAR", "kind": "VARCHAR", "listed_on": "DATE", "submitted": "TIMESTAMP",
          "period_start": "DATE", "period_end": "DATE", "parent_doc_id": "VARCHAR", "has_csv": "BOOLEAN", "status": "VARCHAR", "zip_sha256": "VARCHAR", "part": "VARCHAR",
          "left_out": "VARCHAR", "code": "VARCHAR", "name_ja": "VARCHAR", "in_census": "BOOLEAN"}
COMPANY_TABLES = {
    # EDINET's lists write a later name beside many reports of 2017 to 2019: Inpex, renamed in 2021, stands under both names in turn. So a name is believed
    # on a day only if no name that went out of use earlier is seen on that day or after it. A company that took an old name back shows the later stay only.
    "company_name": """
        with seen as (select edinet_code, listed_on, name_ja, max(listed_on) over (partition by edinet_code, name_ja) as last_seen from entries),
             kept as (select edinet_code, name_ja, min(listed_on) as valid_from
                      from (select * from seen qualify last_seen = min(last_seen) over (partition by edinet_code order by listed_on range between current row and unbounded following)) group by all)
        select edinet_code, valid_from, lead(valid_from) over (partition by edinet_code order by valid_from) as valid_to, name_ja from kept order by 1, 2""",
    "company": """
        select edinet_code, last(code order by listed_on, doc_id) filter (code is not null) as code, any_value(grp) as grp, last(name_ja order by listed_on, doc_id) as name_ja,
               any_value(i.name_en) as name_en, any_value(i.industry) as industry, any_value(i.industry in (select * from finance)) as financial,
               min(listed_on) as first_filed, max(listed_on) as last_filed, count(*) filter (kind = 'annual') as n_annual, count(*) filter (kind = 'half') as n_half,
               count(*) filter (kind = 'other_quarters') as n_quarter, count(*) filter (kind = 'quarter_unknown') as n_unknown,
               count(*) filter (kind = 'amendments') as n_amendments, any_value(h.n_held) as n_held,
               coalesce(any_value(l.n), 0) as n_companies_linked
        from entries e left join (select edinet_code, count(*) filter (status = 'held') as n_held from entries group by 1) h using (edinet_code) left join industry i using (edinet_code) left join (select edinet_code, count(*) as n from link group by 1) l using (edinet_code)
        where in_census group by edinet_code order by 1""",
    "company_link": "select * from link order by 1, 2",
    "report": """select e.* exclude (code, name_ja, left_out, in_census), coalesce(e.left_out, u.problem) as left_out
                 from entries e left join unread u using (doc_id) order by edinet_code, listed_on, doc_id""",
}
EMISSION = {"edinet_code": "VARCHAR", "emitter_code": "VARCHAR", "corporate_number": "VARCHAR", "emitter_name": "VARCHAR", "fiscal_year": "INTEGER", "scope": "VARCHAR",
            "basis": "VARCHAR", "t_co2e": "DOUBLE", "state": "VARCHAR", "method": "VARCHAR", "match": "VARCHAR", "known_from": "DATE", "source_file": "VARCHAR",
            "source_sha256": "VARCHAR", "source_row": "INTEGER"}


def links(entries: list[dict[str, str]]) -> list[tuple[str, ...]]:
    """Pairs that may be one business (market/census.py), with what they share: a securities code, a name, or both."""
    by_code = ce.links({**r, "filer_name": ""} for r in entries)
    by_name = ce.links({**r, "sec_code": ""} for r in entries)
    return [(a, b, "both" if b in by_code.get(a, ()) and b in by_name.get(a, ()) else "code" if b in by_code.get(a, ()) else "name", split.group(a), split.group(b))
            for a in sorted(by_code.keys() | by_name.keys()) for b in sorted(by_code.get(a, set()) | by_name.get(a, set()))]


def describe(con: duckdb.DuckDBPyConnection, out: Path, entries: list[dict[str, str]], held: dict[str, Row], sealed: set[str], unread: list[str], named: set[str],
             emissions: Path | None) -> dict[str, Path]:
    def day(text: str) -> str | None:
        return text[:10] or None

    def lines() -> Iterator[list[Any]]:
        for r in entries:
            grp, h = split.group(r["edinet_code"]), held.get(r["doc_id"], {})
            status = "sealed" if r["doc_id"] in sealed else h.get("status", "not_fetched")
            yield [r["doc_id"], r["edinet_code"], grp, r["doc_type"], ce.kind(r), r["listed_on"], r["submitted"] or None, day(r["period_start"]), day(r["period_end"]),
                   r["parent_doc_id"] or None, r["csv"] == "1", status, h.get("zip_sha256"), h.get("part_name"), h.get("left_out"), code_of(r), r["filer_name"], r["doc_id"] in named]
    load(con, out, "entries", REPORT, lines())
    load(con, out, "link", dict.fromkeys(("edinet_code", "linked_to", "why", "grp", "linked_grp"), "VARCHAR"), links(entries))
    load(con, out, "finance", {"industry": "VARCHAR"}, [[i] for i in sorted(FINANCE)])
    con.execute(f"create or replace temp table industry as select edinet_code, name_en, industry from read_csv('{INDUSTRIES / 'industries.csv'}', header = true, all_varchar = true)")
    con.execute("create or replace temp table unread as select * from read_parquet($files)", {"files": unread})
    made = {**COMPANY_TABLES, "emission": "select * from told order by edinet_code, fiscal_year, scope, basis, known_from, source_row"}
    load(con, out, "told", EMISSION, [])
    if emissions:
        con.execute(f"insert into told select * from read_csv($file, header = true, auto_detect = false, delim = ',', quote = '\"', escape = '\"', columns = {json.dumps(EMISSION)})",
                    {"file": str(emissions)})
    paths = {}
    for table, query in made.items():
        half = out / "tmp" / f"{table}.parquet"
        save(con, out, half, query)
        paths[table] = out / "ready" / table / f"{hashlib.sha256(half.read_bytes()).hexdigest()[:16]}.parquet"
        paths[table].parent.mkdir(parents=True, exist_ok=True)
        os.replace(half, paths[table])
    return paths


# -- before a snapshot counts -----------------------------------------------------------------------
def audit(con: duckdb.DuckDBPyConnection, opened: bool = False) -> list[str]:
    """What has to be true of every snapshot, asked of the written files and not of the program that wrote them."""
    said = []
    for table in tables.WITH_FIGURES:
        if not opened:
            who = [c for (c,) in con.execute(f'select distinct edinet_code from "{table}"').fetchall()]
            if n := sum(c is None or split.group(c) == "sealed" for c in who):
                said.append(f"{table}: {n} sealed companies")
    one = {"company": "edinet_code", "report": "doc_id", "company_name": "edinet_code, valid_from", "company_link": "edinet_code, linked_to", "line": "doc_id, line_no"}
    for table, key in one.items():
        if table != "line" and con.execute(f"select 1 from {table} group by {key} having count(*) > 1 limit 1").fetchone():
            said.append(f"{table}: {key} is not one row")
    if (n := con.execute("select count(*) from emission anti join company using (edinet_code)").fetchall()[0][0]):
        said.append(f"emission: {n} rows of a company the census does not name")
    for table in FIGURES:
        for fault, query in {
            "of a report that is not held under this company": f'select 1 from "{table}" t left join report r on r.doc_id = t.doc_id and r.edinet_code = t.edinet_code and r.status = \'held\' where r.doc_id is null',
            "without a value, a day or an element": f'select 1 from "{table}" where value is null or not isfinite(value) or known_from is null or element = \'\'',
            "twice in the last known view": f'select 1 from "{table}" where "primary" = 1 and known_to is null group by {", ".join(KEY[table])} having count(*) > 1',
        }.items():
            if n := con.execute(f"select count(*) from ({query})").fetchall()[0][0]:
                said.append(f"{table}: {n} rows {fault}")
    return said


# -- one build --------------------------------------------------------------------------------------
def survey(parts_list: list[Parts], entry: dict[str, dict[str, str]]) -> dict[str, Row]:
    """What became of every report asked for, from the ledgers. The filer named there and the one in EDINET's list both have to belong to the group."""
    held: dict[str, Row] = {}
    for parts in parts_list:
        reports = parts.reports()
        raw.whose(parts.group, {r["edinet_code"] for r in reports.values()} | {entry[d]["edinet_code"] for d in reports if d in entry})
        for doc, r in reports.items():
            why = "check: identity" if doc in entry and entry[doc]["edinet_code"] != r["edinet_code"] else None
            if doc in held:
                raise ValueError(f"{doc} is in the parts of {held[doc]['parts'].group} and of {parts.group}")
            held[doc] = {"parts": parts, "part": r["part"], "part_name": f"{parts.group}/{r['part']}", "edinet_code": r["edinet_code"], "status": r["status"],
                         "zip_sha256": r.get("zip_sha256"), "left_out": why}
    return held


def build(out: Path, census: Path = ce.HELD_HERE, work: Path | None = None, manifest: Path | None = None, emissions: Path | None = None, jobs: int | None = None,
          audits: Iterable[Audit] = (), folders: Iterable[Path] = (*raw.FROZEN, *raw.LIVE), say: Callable[..., None] = print) -> dict[str, Any]:
    """Returns the snapshot that is now current. `manifest`: that of the seal, after the one opening. `folders`: where our own reports are kept."""
    with alone(out):
        shutil.rmtree(out / "tmp", ignore_errors=True)
        (out / "tmp").mkdir()
        old = tables.snapshot(out) if (out / "current.json").exists() else {"tables": {}, "companies": {}, "id": None}
        entries = read_reports(census / "reports.csv.gz")
        _, more = raw.ours(out / "raw", folders)
        listed = {r["doc_id"] for r in entries}
        entries = sorted([*entries, *(r for r in more if r["doc_id"] not in listed)], key=lambda r: (r["listed_on"], r["doc_id"]))
        entry = {r["doc_id"]: r for r in entries}
        parts_list = raw.sources(out / "raw", work, manifest)
        held = survey(parts_list, entry)
        sealed = set(Parts(work, "sealed").reports()) if work and not manifest else set()        # the ledgers only: which, not what

        con, line_files = engine(out), dict[str, Path]()
        for parts in parts_list:
            clean(con, out, parts, {d: r for d, r in held.items() if r["status"] == "held"}, line_files)
        stated = {d for (d,) in con.execute("select distinct doc_id from read_parquet($f)", {"f": [str(p) for p in line_files.values()]}).fetchall()} if line_files else set()
        for doc, r in held.items():
            if r["status"] == "held" and doc not in stated:
                r["left_out"] = "check: identity"

        reader = digest(*(hashlib.sha256(p.read_bytes()).hexdigest() for p in READER))
        code = {r["edinet_code"]: c for r in entries if (c := code_of(r))}
        docs: dict[str, list[str]] = defaultdict(list)
        for doc, r in held.items():
            if r["status"] == "held" and not r["left_out"] and doc in entry:                 # a report the census has stopped naming was withdrawn
                docs[r["edinet_code"]].append(doc)
        sha = {f"{p.group}/{led['part']}": led["sha256"] for p in parts_list for led in p.ledgers()}
        company = {who: digest(reader, code.get(who, who), sorted((raw.entry(entry[d]), sha[held[d]["part_name"]]) for d in mine))[:16] for who, mine in sorted(docs.items())}
        todo, paths = [], defaultdict[str, list[Path]](list)
        read = 0
        for n in sorted({bucket(c) for c in company}) or [0]:      # one empty file where nothing is held: a table has columns also then
            mine = [c for c in company if bucket(c) == n]
            name = f"{n:02d}-{digest(reader, [(c, company[c]) for c in mine])[:16]}.parquet"
            files = {t: out / "ready" / t / name for t in ("unread", "annual", "in_year")}
            for t, p in files.items():
                paths[t].append(p)
            if files["in_year"].exists() and files["annual"].exists() and files["unread"].exists():
                continue
            was = {t: str(out / f["path"]) for t in files for f in old["tables"].get(t, ()) if f["path"].rsplit("/", 1)[1][:3] == name[:3]}
            same = [c for c in mine if was and old["companies"].get(c) == company[c]]
            new = {c: code.get(c, c) for c in mine if c not in same}
            read += len(new)
            wanted = {d: entry[d] for c in new for d in docs[c]}
            todo.append({"out": str(out), "paths": {t: str(p) for t, p in files.items()}, "read": new, "same": same, "old": was, "entries": wanted,
                         "lines": sorted({str(line_files[held[d]["part_name"]]) for d in wanted})})
        say(f"{len(company)} companies, {sum(map(len, docs.values()))} reports; {read} companies to read in {len(todo)} of {BUCKETS} buckets")
        jobs = min(jobs or os.cpu_count() or 1, max(1, len(todo)))
        if jobs == 1:
            for job in todo:
                fill(job)
        else:
            with multiprocessing.get_context("spawn").Pool(jobs) as pool:
                for _ in pool.imap_unordered(fill, todo):
                    pass

        about = describe(con, out, entries, held, sealed, [str(p) for p in paths["unread"]], listed, emissions)
        named = {"line": list(line_files.values()), "annual": paths["annual"], "in_year": paths["in_year"], "unread": paths["unread"], **{t: [p] for t, p in about.items()}}
        rows = dict(con.execute("select file_name, num_rows from parquet_file_metadata($f)", {"f": [str(p) for files in named.values() for p in files]}).fetchall())
        con.close()
        listing = {t: [{"path": p.relative_to(out).as_posix(), "rows": rows[str(p)], "bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
                       for p in files] for t, files in named.items()}
        snap: dict[str, Any] = {"schema": SCHEMA, "id": digest(listing, company)[:16], "before": old["id"], "opened": bool(manifest), "rows": {t: sum(f["rows"] for f in fs) for t, fs in listing.items()},
                                "tables": listing, "companies": company}
        if snap["id"] == old["id"]:
            say(f"nothing new: snapshot {snap['id']} stands")
            return old
        looked = tables.connect(out, snap, old if old["id"] else None)
        wrong = audit(looked, bool(manifest)) + [w for f in audits for w in f(looked, bool(old["id"]))]
        looked.close()
        if wrong:
            raise Refused("the new snapshot is refused, the old one stands: " + "; ".join(wrong))
        snap["built_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        write_atomic(out / "snapshots" / f"{snap['id']}.json", json.dumps(snap, indent=1) + "\n")
        write_atomic(out / "current.json", json.dumps({"snapshot": snap["id"]}) + "\n")
        clear(out)
        say(f"snapshot {snap['id']}: " + ", ".join(f"{t} {n:,}" for t, n in snap["rows"].items()))
        return snap


def clear(out: Path) -> None:
    """Remove what none of the last KEEP snapshots names, and the snapshots before them."""
    snaps, name = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (out / "snapshots").glob("*.json")}, tables.snapshot(out)["id"]
    keep: list[str] = []
    while name in snaps and name not in keep and len(keep) < KEEP:
        keep.append(name)
        name = snaps[name]["before"]
    named = {f["path"] for k in keep for files in snaps[k]["tables"].values() for f in files}
    for p in [*(out / "ready").glob("*/*.parquet"), *(out / "cleaned").glob("*/*.parquet")]:
        if p.relative_to(out).as_posix() not in named:
            p.unlink()
    for gone in snaps.keys() - set(keep):
        (out / "snapshots" / f"{gone}.json").unlink()


def check(out: Path) -> list[str]:
    """The files against the snapshot, and the 136 against the frozen panels, text against text."""
    snap = tables.snapshot(out)
    said = [f"{f['path']} is not what the snapshot names" for files in snap["tables"].values() for f in files
            if not (out / f["path"]).is_file() or hashlib.sha256((out / f["path"]).read_bytes()).hexdigest() != f["sha256"]]
    if not said:
        con = tables.connect(out, snap)
        for table, folder in zip(FIGURES, raw.FROZEN, strict=True):
            if tables.to_csv(con, table, "edinet_code in (select edinet_code from company where grp = 'known')") != (folder / "facts.csv").read_text(encoding="utf-8"):
                said.append(f"{table}: the 136 do not give {folder.name}/facts.csv")
    return said


def further_audits() -> list[Audit]:
    """warehouse/audit.py, if it is there: what else has to hold before a snapshot counts."""
    if importlib.util.find_spec("warehouse.audit") is None:
        return []
    return [importlib.import_module("warehouse.audit").audit]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--census", type=Path, default=ce.HELD_HERE)
    ap.add_argument("--parts", type=Path, help="the folder a fetch worked in (its --work)")
    ap.add_argument("--opened", type=Path, metavar="MANIFEST", help="after the one opening: the manifest of the seal, with the opening's logs beside it")
    ap.add_argument("--emissions", type=Path, default=EMISSIONS if EMISSIONS.exists() else None)
    ap.add_argument("--jobs", type=int)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.check:
        bad = check(args.out)
        print("\n".join(bad) or "the files are those of the snapshot, and the 136 give the frozen panels")
        return 1 if bad else 0
    try:
        build(args.out, args.census, args.parts, args.opened, args.emissions, args.jobs, further_audits())
    except (Refused, raw.Sealed) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
