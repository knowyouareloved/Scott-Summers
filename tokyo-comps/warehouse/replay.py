"""What the reader would have said on a day, from the reports filed by then and nothing else; and how far the quick answer is from it.

    python -m warehouse.replay --warehouse DIR --day 2020-06-30 [--day ...]

`tables.as_of` takes the rows filed by a day. Their values are as filed. Some of their labels are not: when a company moves
its closing date, a later report settles which year an old column belongs to, how many months it had and which flags it carries, and the frozen
reader writes that on the old rows too. Here the reader runs again on the earlier reports alone, which takes seconds and not milliseconds."""
from __future__ import annotations

import argparse
import datetime as dt
import sys
from collections import Counter
from pathlib import Path
from typing import TYPE_CHECKING, Any

from pipeline import inyear as iy
from pipeline import panel as pn
from pipeline import parse as ps

from . import tables
from .build import facts_of, read_company
from .tables import Row

if TYPE_CHECKING:
    import duckdb

AS_OF: dict[str, Any] = {"annual": pn.as_of, "in_year": iy.as_of}


def replay(con: duckdb.DuckDBPyConnection, day: str, companies: list[str] | None = None) -> dict[str, list[Row]]:
    """{"annual": rows, "in_year": rows} as a build on the evening of `day` would have made them."""
    who = companies if companies is not None else [c for (c,) in con.execute("select distinct edinet_code from report where status = 'held' order by 1").fetchall()]
    entry = {r["doc_id"]: {k: v or "" for k, v in r.items()} for r in tables.rows(con, """
        select doc_id, doc_type, edinet_code, strftime(coalesce(submitted, listed_on), '%Y-%m-%d') as submitted, listed_on, period_start, period_end
        from report where status = 'held' and left_out is null and coalesce(submitted::date, listed_on) <= $1 and list_contains($2, edinet_code)""", [dt.date.fromisoformat(day), who])}
    code = dict(con.execute("select edinet_code, coalesce(code, edinet_code) from company").fetchall())
    cfg, out = ps.load_elements(), {"annual": list[Row](), "in_year": list[Row]()}
    for company, docs in facts_of(con, "line", who, entry):
        annual, in_year, _ = read_company(code[company], docs, entry, cfg)
        out["annual"] += annual
        out["in_year"] += in_year
    return out


def compare(con: duckdb.DuckDBPyConnection, day: str) -> dict[str, dict[str, int]]:
    """For each table: how many figures the quick answer and the replay share, and how many differ in value, in a label, or stand under a year of only one of them."""
    out = {}
    for table, rows in replay(con, day).items():
        strict = AS_OF[table](rows, day)
        names = tuple("code" if c == "edinet_code" else c for c in tables.KEY[table])
        quick = {tuple(r[c] for c in names): r for r in tables.rows(con, f'select * from "{table}" where "primary" = 1 and known_from <= $1 and (known_to is null or known_to > $1)',
                                                                   [dt.date.fromisoformat(day)])}
        n: Counter[str] = Counter(figures=len(strict), only_quick=len(quick.keys() - strict.keys()), only_replay=len(strict.keys() - quick.keys()), other_value=0, other_label=0)
        for key in strict.keys() & quick.keys():
            a, b = strict[key], quick[key]
            n["other_value"] += a["value"] != b["value"]
            n["other_label"] += a["value"] == b["value"] and any(a[c] != b[c] for c in tables.FIGURES[table])
        out[table] = dict(n)
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--warehouse", type=Path, required=True)
    ap.add_argument("--day", action="append", required=True)
    args = ap.parse_args(argv)
    con = tables.connect(args.warehouse)
    for day in args.day:
        for table, n in compare(con, day).items():
            print(day, table, ", ".join(f"{k} {v}" for k, v in n.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
