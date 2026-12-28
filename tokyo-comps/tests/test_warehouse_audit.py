"""warehouse/audit.py: every line of its list, by planting the fault it is there for. Needs duckdb (market/requirements.txt)."""
import datetime as dt
import os

import pytest

if os.environ.get("MARKET_REQUIRED"):
    import duckdb
else:
    duckdb = pytest.importorskip("duckdb")

from warehouse import audit as wa

COMMON = {"doc_id": "VARCHAR", "edinet_code": "VARCHAR", "metric": "VARCHAR", "value": "DOUBLE", "scope": "VARCHAR", "standard": "VARCHAR", "source": "VARCHAR", "primary": "INTEGER",
          "rel_year": "INTEGER", "fiscal_year_end": "DATE", "element": "VARCHAR", "context": "VARCHAR", "unit": "VARCHAR", "filed_on": "DATE", "known_from": "DATE", "known_to": "DATE", "reader": "VARCHAR"}
TABLES = {"annual": {**COMMON, "doc_fiscal_year_end": "DATE"}, "in_year": {**COMMON, "period": "VARCHAR", "basis": "VARCHAR", "doc_period_end": "DATE"},
          "line": {"doc_id": "VARCHAR", "element": "VARCHAR", "context": "VARCHAR"}, "report": {"doc_id": "VARCHAR", "status": "VARCHAR", "left_out": "VARCHAR"}}


def small():
    """Ten years of one company: sales, operating profit and a margin worked out from the two; and one half-year."""
    rows = {t: [] for t in TABLES}
    for y in range(2015, 2025):
        doc, end, filed = f"S{y}", dt.date(y, 3, 31), dt.date(y, 6, 25)
        base = {"doc_id": doc, "edinet_code": "E00001", "scope": "consolidated", "standard": "JGAAP", "source": "statement", "primary": 1, "rel_year": 0, "fiscal_year_end": end,
                "context": "CurrentYearDuration", "unit": "JPY", "filed_on": filed, "known_from": filed, "known_to": None, "reader": "r@1", "doc_fiscal_year_end": end}
        rows["annual"] += [{**base, "metric": "revenue", "value": 1e9 + y, "element": "x:NetSales"}, {**base, "metric": "operating_income", "value": 1e8, "element": "x:OperatingIncome"},
                           {**base, "metric": "operating_margin", "value": 0.1, "unit": "ratio", "element": "OperatingIncome / NetSales"}]
        rows["line"] += [{"doc_id": doc, "element": e, "context": "CurrentYearDuration"} for e in ("x:NetSales", "x:OperatingIncome")]
        rows["report"].append({"doc_id": doc, "status": "held", "left_out": None})
    half = dt.date(2024, 9, 30)
    rows["in_year"].append({**rows["annual"][-3], "doc_id": "H2024", "fiscal_year_end": dt.date(2025, 3, 31), "period": "H1", "basis": "ytd", "doc_period_end": half, "filed_on": dt.date(2024, 11, 14), "known_from": dt.date(2024, 11, 14)})
    rows["line"].append({"doc_id": "H2024", "element": "x:NetSales", "context": "CurrentYearDuration"})
    rows["report"].append({"doc_id": "H2024", "status": "held", "left_out": None})
    return rows


def connect(rows, before=None):
    con = duckdb.connect()
    con.execute("create schema old")
    for t, columns, rows in [*((t, c, rows) for t, c in TABLES.items()), *((f"old.{t}", c, before) for t, c in TABLES.items() if before)]:
        con.execute(f"create table {t} ({', '.join(f'\"{c}\" {k}' for c, k in columns.items())})")
        for r in rows[t.removeprefix("old.")]:
            con.execute(f"insert into {t} values ({', '.join('?' * len(columns))})", [r[c] for c in columns])
    return con


def put(table, n, **more):
    return lambda rows: rows[table][n].update(more)


FAULTS = {
    "lines": lambda rows: rows["line"].pop(0),
    "first day": put("annual", 0, known_from=dt.date(2014, 1, 1)),
    "after the year": put("in_year", 0, doc_period_end=dt.date(2024, 12, 31)),
    "sales": put("annual", 0, value=-1.0),
    "profit": put("annual", 1, value=2e9),
    "unit": put("annual", 3, value=1e6),
    "yen": put("annual", 0, unit="USD"),
    "silent": lambda rows: rows["report"].append({"doc_id": "S9999", "status": "held", "left_out": None}),
}


def test_good_tables_pass_and_empty_ones_have_nothing_to_say():
    assert wa.audit(connect(small())) == [] and wa.audit(connect({t: [] for t in TABLES})) == []


def test_every_line_of_the_list_has_a_planted_fault():
    assert set(FAULTS) == {a.name for a in wa.AUDITS} and {a.name for a in wa.SINCE} == {"lost", "rewritten"}


@pytest.mark.parametrize("name", FAULTS)
def test_each_fault_is_seen(name):
    rows = small()
    FAULTS[name](rows)
    assert name in {line.split(":")[0] for line in wa.audit(connect(rows))}


def test_against_the_snapshot_before():
    old, asked = small(), lambda now: wa.audit(con := connect(now, old), con)  # noqa: E731
    assert asked(small()) == []
    fewer = small()
    del fewer["annual"][5]
    assert [x.split(":")[0] for x in asked(fewer)] == ["lost"]
    fewer["report"][1]["left_out"] = "check: profit"       # with a reason it may go
    fewer["annual"] = [r for r in fewer["annual"] if r["doc_id"] != "S2016"]
    assert asked(fewer) == []
    moved = small()                                         # a later report about a moved closing day gives old rows another label
    for r in moved["annual"][:3]:
        r["fiscal_year_end"] = dt.date(2015, 2, 28)
    assert asked(moved) == []
    other = small()
    other["annual"][3]["value"] *= 1.0001
    assert [x.split(":")[0] for x in asked(other)] == ["rewritten"]
    other["annual"][3]["reader"] = "r@2"                    # a mended reader may read another number
    assert asked(other) == []


def test_a_report_that_was_left_out_for_a_reason_is_not_silent():
    rows = small()
    rows["report"].append({"doc_id": "S9999", "status": "held", "left_out": "check: sales"})
    assert wa.audit(connect(rows)) == []
