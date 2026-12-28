"""Reading a warehouse: a DuckDB connection with one view per table, what was known on a day, and the way back to a report.

    con = tables.connect(DIR)
    tables.as_of(con, "annual", "2023-11-15").df()        needs pandas; .fetchall() does not
    tables.trace(con, "annual", row)                      the printed lines a figure was read from

The files behind the views are named by the snapshot that current.json points to; do not open them by name."""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import re
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import TYPE_CHECKING, Any

from pipeline import edinet as ed
from pipeline import inyear as iy
from pipeline import panel as pn
from pipeline import parse as ps

if TYPE_CHECKING:
    import duckdb

Row = dict[str, Any]
_DATES = {"fiscal_year_end", "filed_on", "doc_fiscal_year_end", "period_start", "period_end", "doc_period_end"}
_WHOLE = {"rel_year", "primary", "period_months", "months", "single_months", "amendment"}
FIGURES = {"annual": pn.FACT_COLUMNS, "in_year": iy.FACT_COLUMNS}
# What names one figure, and which of two reports about it knows more: `as_of` and `vintage` of the two readers, as columns.
KEY = {"annual": ("edinet_code", "fiscal_year_end", "metric", "scope"),
       "in_year": ("edinet_code", "fiscal_year_end", "period", "metric", "basis", "scope")}
VINTAGE = {"annual": ("doc_fiscal_year_end", "filed_on", "doc_type", "doc_id"),
           "in_year": ("doc_period_end", "filed_on", "amendment", "doc_id")}
WITH_FIGURES = ("line", "annual", "in_year", "emission")       # where a sealed company may not appear


def type_of(column: str) -> str:
    return "DATE" if column in _DATES else "INTEGER" if column in _WHOLE else "DOUBLE" if column == "value" else "VARCHAR"


def snapshot(folder: Path) -> dict[str, Any]:
    """The snapshot current.json points to."""
    name = json.loads((folder / "current.json").read_text(encoding="utf-8"))["snapshot"]
    return json.loads((folder / "snapshots" / f"{name}.json").read_text(encoding="utf-8"))


def files(paths: Iterable[Path | str]) -> str:
    return "read_parquet([" + ", ".join("'" + str(p).replace("'", "''") + "'" for p in paths) + "])"


def connect(folder: Path | str, snap: dict[str, Any] | None = None, before: dict[str, Any] | None = None, memory: str = "2GB") -> duckdb.DuckDBPyConnection:
    """`snap`: another snapshot than the current one. `before`: a second one beside it, its tables under `old.`, to compare the two."""
    import duckdb
    folder = Path(folder)
    con = duckdb.connect(config={"memory_limit": memory, "temp_directory": str(folder / "tmp")})
    con.execute("create schema old")
    for schema, of in (("main", snap or snapshot(folder)), ("old", before or {"tables": {}})):
        for table, listed in of["tables"].items():
            con.execute(f'create view {schema}."{table}" as select * from {files(folder / f["path"] for f in listed)}')
    return con


def as_of(con: duckdb.DuckDBPyConnection, table: str, day: str, source: str | None = None) -> duckdb.DuckDBPyRelation:
    """What was known on `day`, one row per figure. With `source` ('statement' or 'summary') what that place alone said last, as the
    two readers' own `as_of` has it."""
    when = dt.date.fromisoformat(day)
    if source is None:
        return con.sql(f'select * from "{table}" where "primary" = 1 and known_from <= $day and (known_to is null or known_to > $day)', params={"day": when})
    order = ", ".join(f"{c} desc" for c in VINTAGE[table])
    return con.sql(f"""select * from "{table}" where known_from <= $day and source = $source and not list_contains(string_split(flags, ';'), 'other_standard')
                       qualify row_number() over (partition by {', '.join(KEY[table])} order by {order}, row_no) = 1""", params={"day": when, "source": source})


def rows(con: duckdb.DuckDBPyConnection, query: str, params: Any = None) -> Iterator[Row]:
    """Rows as the readers of pipeline/ know them: dates as text, flags as a list."""
    got = con.execute(query, params)
    names = [d[0] for d in got.description or ()]
    while batch := got.fetchmany(20_000):
        for values in batch:
            r = {k: v.isoformat() if isinstance(v, dt.date) else v for k, v in zip(names, values, strict=True)}
            if "flags" in r:
                r["flags"] = r["flags"].split(";") if r["flags"] else []
            yield r


def to_csv(con: duckdb.DuckDBPyConnection, table: str, where: str = "true") -> str:
    """The text of facts.csv: for the 136 the very bytes of the frozen panels."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(FIGURES[table])
    for r in rows(con, f'select * from "{table}" where {where} order by code, edinet_code, row_no'):
        w.writerow([pn._cell(r[c]) for c in FIGURES[table]])
    return out.getvalue()


# -- the way back ---------------------------------------------------------------------------------
Line = dict[str, Any]
_SUM = re.compile(r"(?:^|\s)([+-]?)\s?([A-Za-z0-9_-]+:[A-Za-z0-9_]+)")


def inputs(row: Row, report: Iterable[Row]) -> list[Row]:
    """The other figures of the same report that a figure was worked out from; none if it was read off a line."""
    element = row["element"]
    if " / " in element:
        wanted = [("operating_income", row["source"]), ("revenue", "summary" if "table" in element else row["source"])]
    elif " * " in element:
        wanted = [("equity_ratio", "summary"), ("total_assets", "summary")]
    else:
        return []
    alike = [c for c in ("fiscal_year_end", "rel_year", "scope", "period", "basis") if c in row]
    near = [r for r in report if r["doc_id"] == row["doc_id"] and all(r[c] == row[c] for c in alike)]
    out = []
    for metric, source in wanted:
        found = [r for r in near if r["metric"] == metric and r["source"] == source]
        found.sort(key=lambda r: r["standard"] != row["standard"])
        if not found:
            raise LookupError(f"{row['doc_id']}: no {metric} beside {row['metric']} = {element}")
        out.append(found[0])
    return out


def again(row: Row, report: list[Row], lines: dict[tuple[str, str], Line]) -> tuple[float, list[Line]]:
    """The figure worked out once more from the printed lines alone, and the lines. `report`: the rows of the same table
    and report. `lines`: the report's lines by (element, context), the first where one stands twice."""
    if parts := inputs(row, report):
        (a, first), (b, second) = (again(p, report, lines) for p in parts)
        return (a / b if " / " in row["element"] else a * b), first + second
    total, used = 0.0, []
    for sign, element in _SUM.findall(row["element"]):
        line = lines[element, row["context"]]
        number = ps.Fact(element, line["context"], line["unit"], line["value"]).number()
        if number is None:
            raise LookupError(f"{row['doc_id']}: {element} holds no number")
        total += -number if sign == "-" else number
        used.append(line)
    if not used:
        raise LookupError(f"{row['doc_id']}: nothing is known about {row['element']!r}")
    return total, used


def lines_of(got: Iterable[Line]) -> dict[tuple[str, str], Line]:
    out: dict[tuple[str, str], Line] = {}
    for line in got:
        out.setdefault((line["element"], line["context"]), line)
    return out


def trace(con: duckdb.DuckDBPyConnection, table: str, row: Row) -> dict[str, Any]:
    """`download` is where the checksum's file came from; EDINET answers there with a key only. `row`: as `rows` gives it, or at least its doc_id, metric, fiscal_year_end, source (and scope, standard, period, basis)."""
    report = list(rows(con, f'select * from "{table}" where edinet_code = (select edinet_code from report where doc_id = $1) and doc_id = $1', [row["doc_id"]]))
    mine = [r for r in report if all(r[k] == v for k, v in row.items() if k in r)]
    if len(mine) != 1:
        raise LookupError(f"{len(mine)} rows of {table} fit {row}")
    lines = lines_of(rows(con, "select * from line where doc_id = $1 order by line_no", [row["doc_id"]]))
    value, used = again(mine[0], report, lines)
    about = next(rows(con, "select * from report where doc_id = $1", [row["doc_id"]]))
    return {"value": mine[0]["value"], "worked_out_again": value, "lines": used, "report": about,
            "download": f"{ed.BASE}/documents/{row['doc_id']}?type=5"}

