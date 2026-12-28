"""What the figures of a new snapshot have to look like before it becomes the current one.

    python -m warehouse.audit --out DIR            the same questions to the snapshot that is current, with the counts

warehouse/build.py looks at the build: keys, held reports, sealed companies. This looks at the figures. The gates of
market/quality.py see one report at a time as it was fetched; here a wrong unit, a figure without its line in the report and a
number that changed without a new report show themselves. AUDITS is the whole list: each query counts something bad among
something, and has to stay below the share named. The snapshot that is current now is asked against as old.annual, old.in_year; the first
time there is none."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import TYPE_CHECKING, NamedTuple

from market.gates import within

if TYPE_CHECKING:
    import duckdb

BOTH = """(select doc_id, edinet_code, metric, value, scope, standard, source, "primary", rel_year, fiscal_year_end, 'FY' period, 'ytd' basis, element, context, unit,
                  filed_on, doc_fiscal_year_end ends, known_from, known_to, reader from annual
           union all select doc_id, edinet_code, metric, value, scope, standard, source, "primary", rel_year, fiscal_year_end, period, basis, element, context, unit,
                  filed_on, doc_period_end, known_from, known_to, reader from in_year)"""
WAS = BOTH.replace("from annual", "from old.annual").replace("from in_year", "from old.in_year")
# The figure of a year that is last known, one row for each company, year, metric and kind of accounts.
YEARS = """(select edinet_code, fiscal_year_end, scope, standard, metric, value from annual where "primary" = 1 and known_to is null)"""
SAME = "doc_id, metric, scope, standard, source, rel_year, period, basis, element, context"      # not the year's end: a later report can move its label


class Audit(NamedTuple):
    name: str
    bad: str        # what is counted, as a sentence
    query: str      # gives (bad, of)
    most: float     # has to be less than this share; 0 lets nothing through


AUDITS = (
    Audit("lines", "figures read off a line that is not in the report", f"""
        with f as (select doc_id, element, context, count(*) n from {BOTH} where regexp_matches(element, '^[A-Za-z0-9_-]+:[A-Za-z0-9_]+$') group by all),
             found as (select f.doc_id, f.element, f.context, any_value(n) n from line join f using (doc_id, element, context) group by all)
        select coalesce((select sum(n) from f), 0)::bigint - coalesce((select sum(n) from found), 0)::bigint, coalesce((select sum(n) from f), 0)::bigint""", 0),
    Audit("first day", "figures that count as known from another day than that of their report", f"""
        select count(*) filter (where known_from is distinct from filed_on), count(*) from {BOTH}""", 0),
    Audit("after the year", "figures filed before the period they speak of had ended", f"""
        select count(*) filter (where filed_on < ends), count(*) from {BOTH} where rel_year = 0""", 0),
    Audit("sales", "sales below zero", f"""select count(*) filter (where value < 0), count(*) from {BOTH} where metric = 'revenue' and "primary" = 1""", 0.001),
    Audit("profit", "operating profits larger than sales", """
        select count(*) filter (where p.value > s.value), count(*) from annual p join annual s using (doc_id, edinet_code, fiscal_year_end, scope, standard, source)
        where p.metric = 'operating_income' and s.metric = 'revenue' and s.value > 0""", 0.005),
    Audit("unit", "sales a hundred times or a hundredth of the year before", f"""
        select count(*) filter (where a.value > 100 * b.value or b.value > 100 * a.value), count(*) from {YEARS} a join {YEARS} b using (edinet_code, scope, standard, metric)
        where metric = 'revenue' and a.value > 0 and b.value > 0 and date_diff('month', b.fiscal_year_end, a.fiscal_year_end) = 12""", 0.002),
    Audit("yen", "sales, profits or assets in another currency than yen", f"""
        select count(*) filter (where unit <> 'JPY'), count(*) from {BOTH} where metric in ('revenue', 'operating_income', 'net_income', 'total_assets')""", 0.02),
    Audit("silent", "reports held that give no figure, and no reason why", """
        select count(*) filter (where r.left_out is null and a.doc_id is null and i.doc_id is null), count(*) from report r
        left join (select distinct doc_id from annual) a using (doc_id) left join (select distinct doc_id from in_year) i using (doc_id) where r.status = 'held'""", 0.005),
)
# Asked of both snapshots.
SINCE = (
    Audit("lost", "figures that were there before and are not now, though their report is held and was not left out", f"""
        select count(*) filter (where n.there is null), count(*) from {WAS} w join (select doc_id from report where status = 'held' and left_out is null) r using (doc_id)
        left join (select distinct {SAME}, true there from {BOTH}) n using ({SAME})""", 0.001),
    Audit("rewritten", "figures of the same report, read by the same reader, that say something else now", f"""
        select count(*) filter (where abs(n.value - w.value) > 1e-9 * abs(w.value)), count(*) from {WAS} w join {BOTH} n using ({SAME}, reader)""", 0),
)


def ask(con: duckdb.DuckDBPyConnection, old: bool = False) -> list[tuple[Audit, int, int]]:
    """(audit, bad, of) for every line of the list. `old`: is there a snapshot before this one? A table without a row has
    nothing to say about most of them."""
    out = []
    for a in (*AUDITS, *(SINCE if old else ())):
        bad, of = con.execute(a.query).fetchall()[0]
        out.append((a, bad, of))
    return out


def audit(con: duckdb.DuckDBPyConnection, old: bool = False) -> list[str]:
    """What stops the new snapshot; [] if nothing does. warehouse/build.py calls it."""
    return [f"{a.name}: {bad:,} of {of:,} {a.bad} ({a.most:.1%} is the limit)" for a, bad, of in ask(con, old) if of and not within(bad, of, a.most)]


def main(argv: list[str] | None = None) -> int:
    from . import tables
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    got = ask(tables.connect(args.out))
    for a, bad, of in got:
        print(f"{'holds' if not of or within(bad, of, a.most) else 'FAILS'}  {a.name:<15} {bad:>9,} of {of:>11,}  {a.bad}")
    return 0 if all(not of or within(bad, of, a.most) for a, bad, of in got) else 1


if __name__ == "__main__":
    sys.exit(main())
