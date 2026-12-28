"""One group of companies as the files the models read, whole or as they would have stood on a day.

    python -m warehouse.panel --warehouse DIR --group reader --into DIR [--day 2024-11-30]

Writes history/facts.csv, inyear/facts.csv and companies.csv in the columns of data/history, data/inyear and market/panel.py. With --day the
reader runs again on the reports filed by then (warehouse/replay.py), so that not even a label comes from a later one."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import TYPE_CHECKING

from market import split
from market.industries import read as industries
from market.panel import companies
from pipeline import panel as pn
from pipeline.facts import write_atomic

from . import tables
from .replay import replay

if TYPE_CHECKING:
    import duckdb


def write(con: duckdb.DuckDBPyConnection, group: str, into: Path, day: str | None = None) -> None:
    who = con.execute("select distinct r.edinet_code, coalesce(c.code, r.edinet_code) from report r join company c using (edinet_code) where c.grp = $1 and r.status = 'held'", [group]).fetchall()
    if day:
        texts = {t: pn.to_csv(sorted(rows, key=lambda r: r["code"]), tables.FIGURES[t]) for t, rows in replay(con, day, [c for c, _ in who]).items()}
    else:
        texts = {t: tables.to_csv(con, t, f"edinet_code in (select edinet_code from company where grp = '{group}')") for t in tables.FIGURES}
    for table, name in (("annual", "history"), ("in_year", "inyear")):
        write_atomic(into / name / "facts.csv", texts[table])
    there = {line.split(",", 1)[0] for text in texts.values() for line in text.splitlines()[1:]}
    write_atomic(into / "companies.csv", companies([(code, edinet) for edinet, code in who if code in there], industries()))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--warehouse", type=Path, required=True)
    ap.add_argument("--group", choices=split.GROUPS, required=True)
    ap.add_argument("--into", type=Path, required=True)
    ap.add_argument("--day")
    args = ap.parse_args(argv)
    write(tables.connect(args.warehouse), args.group, args.into, args.day)
    return 0


if __name__ == "__main__":
    sys.exit(main())
