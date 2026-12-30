"""home/tools/warehouse_page.py: what it refuses, and the year a report is put in. And the page's query engine against DuckDB."""
from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

if not os.environ.get("MARKET_REQUIRED"):
    pytest.importorskip("duckdb")
import duckdb

SCRIPT = Path(__file__).resolve().parents[2] / "home" / "tools" / "warehouse_page.py"
spec = importlib.util.spec_from_file_location("warehouse_page", SCRIPT)
assert spec and spec.loader
page = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page)


def report(con: Any, rows: list[tuple[str, str, str, str, str | None, str | None]]) -> None:
    con.execute("create table report (edinet_code varchar, doc_id varchar, grp varchar, kind varchar, doc_type varchar, listed_on date, period_end date, status varchar, parent_doc_id varchar)")
    kinds = {"annual": "120", "half": "160", "other_quarters": "140", "amendments": "130"}
    for i, (who, grp, kind, listed, end, parent) in enumerate(rows):
        con.execute("insert into report values (?, ?, ?, ?, ?, ?, ?, 'held', ?)", [who, f"D{i}", grp, kind, kinds[kind], listed, end, parent])


def test_a_report_stands_in_its_fiscal_year() -> None:
    con = duckdb.connect()
    report(con, [("E1", "known", "other_quarters", "2023-08-10", "2023-06-30", None), ("E1", "known", "annual", "2024-06-20", "2024-03-31", None), ("E1", "known", "amendments", "2024-07-01", None, "D1"),
                 ("E1", "known", "half", "2024-11-10", "2024-09-30", None), ("E1", "known", "amendments", "2025-01-01", None, None), ("E2", "reader", "half", "2024-11-10", "2024-09-30", None),
                 ("E3", "sealed", "annual", "2024-06-20", "2024-03-31", None)])
    got = {r["doc"]: r["year_end"] for r in page.reports(con)}
    assert got == {"D0": "2024-03-31", "D1": "2024-03-31", "D2": "2024-03-31", "D3": "2025-03-31", "D4": None, "D5": None}


def test_two_figures_that_both_speak_stop_it() -> None:
    con = duckdb.connect()
    con.execute("""create table annual as select * from (values
        ('E1', date '2024-03-31', 'revenue', 5.0, 'consolidated', 'IFRS', 'A', 'x:Sales', 12, date '2024-06-20', date '2024-06-20', null::date, 1, 1),
        ('E1', date '2024-03-31', 'revenue', 7.0, 'nonconsolidated', 'IFRS', 'A', 'x:Own', 12, date '2024-06-20', date '2024-06-20', null::date, 1, 2)
        ) t(edinet_code, fiscal_year_end, metric, value, scope, standard, doc_id, element, period_months, filed_on, known_from, known_to, "primary", row_no)""")
    [row] = page.figures(con, "annual", page.YEARS)
    assert (row["sales"], row["doc sales"], row["year"], row["operating_income"], row["doc operating_income"]) == (5, "A", 2023, None, None)   # the group's figure, not the company's own
    con.execute("insert into annual select edinet_code, fiscal_year_end, metric, 6.0, scope, standard, 'B', element, period_months, filed_on, known_from, known_to, \"primary\", 3 from annual where row_no = 1")
    with pytest.raises(SystemExit, match="both speak"):
        page.figures(con, "annual", page.YEARS)


def test_a_newer_census_does_not_turn_the_check_red(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    (tmp_path / "index.json").write_text(json.dumps({"inputs": {**page.inputs(), "market/census/filers.csv": "0"}}), encoding="utf-8")
    monkeypatch.setattr(page, "OUT", tmp_path)
    assert page.main(["--check", "--warehouse", str(tmp_path / "none")]) == 0
    assert "older than market/census/filers.csv" in capsys.readouterr().out


@pytest.mark.skipif(not shutil.which("node") and not os.environ.get("MARKET_REQUIRED"), reason="needs Node")
def test_random_questions_have_the_answer_of_duckdb() -> None:
    """QUESTIONS=40000 asks more. Rewritten for DuckDB as the table in home/README.md says: LIKE without capitals, x/0 as NULL, numbers as DOUBLE."""
    count = int(os.environ.get("QUESTIONS", "300"))
    run = subprocess.Popen(["node", str(SCRIPT.parents[1] / "tests" / "warehouse-random.mjs"), "100000", str(100000 + count)], stdout=subprocess.PIPE, text=True, encoding="utf-8")
    con, asked, refused = duckdb.connect(), 0, 0
    con.execute("set ieee_floating_point_ops = false")
    assert run.stdout
    for line in run.stdout:
        said = json.loads(line)
        for name, table in said["tables"].items():
            columns = table["columns"]
            con.execute(f"create or replace temp table {name} ({', '.join(f'{c} ' + ('double' if v['type'] == 'number' else 'varchar') for c, v in columns.items())})")
            if table["n"]:
                con.executemany(f"insert into {name} values ({', '.join('?' * len(columns))})", [list(r) for r in zip(*(v["data"] for v in columns.values()), strict=True)])
        text = re.sub(r", (-?\d)\.0, (\d)\.0\)(?!\s*IN)", r", \1, \2)", said["text"].replace(" LIKE ", " ILIKE "))      # substr takes whole numbers
        text = re.sub(r"(?<![\w.])(\d+\.\d+)", r"\1::double", text)
        try:
            theirs = con.execute(text).fetchall()
        except duckdb.InvalidInputException as e:
            assert "Division by zero" in str(e), f"{said['seed']}: {e}"
            refused += 1
            continue
        assert len(theirs) == len(said["rows"]), f"{said['seed']}: {text}"
        for a, b in zip(theirs, said["rows"], strict=True):
            assert list(a) == pytest.approx(b, rel=1e-9, abs=1e-9) if all(isinstance(x, (int, float)) for x in [*a, *b]) else all(x == y or (isinstance(x, (int, float)) and y == pytest.approx(x, rel=1e-9, abs=1e-9)) for x, y in zip(a, b, strict=True)), f"{said['seed']}: {text}"
        asked += 1
    assert run.wait() == 0
    assert asked + refused == count and asked > 0.98 * count


def test_a_list_is_packed_only_when_that_is_shorter() -> None:
    assert page.packed(["a", "a", "a", None, "a", "b"]) == {"of": ["a", "b"], "at": [0, 0, 0, None, 0, 1]}
    assert page.packed([1, 2, 3]) == [1, 2, 3]
    assert page.packed([True, False, True, True, True, True, True]) == [True, False, True, True, True, True, True]


def test_no_figure_of_the_parent_alone_beside_figures_of_the_group():
    """A bank's holding company states its own fees as sales, and no sales for the group."""
    duckdb = pytest.importorskip("duckdb")
    con = duckdb.connect()
    con.execute("""create table annual (edinet_code varchar, fiscal_year_end date, metric varchar, scope varchar, value double, standard varchar, doc_id varchar, element varchar,
                   filed_on date, known_from date, known_to date, row_no integer, period_months integer, "primary" integer)""")
    for code, year, metric, scope in [("E1", 2024, "revenue", "nonconsolidated"), ("E1", 2024, "total_assets", "consolidated"),       # the bank
                                      ("E1", 2022, "revenue", "nonconsolidated"),                                                    # before it had a group
                                      ("E2", 2024, "revenue", "nonconsolidated"), ("E2", 2024, "total_assets", "nonconsolidated")]:  # a company without one
        con.execute("insert into annual values (?, ?, ?, ?, 5, 'JGAAP', 'S1', 'x', '2025-06-20', '2025-06-20', null, 1, 12, 1)", [code, f"{year}-03-31", metric, scope])
    rows = {(r["edinet"], r["year_end"][:4]): r for r in page.figures(con, "annual", {"revenue": "sales", "total_assets": "total_assets"})}
    assert rows["E1", "2024"]["sales"] is None and rows["E1", "2024"]["total_assets"] == 5
    assert rows["E1", "2022"]["sales"] == 5 and rows["E2", "2024"]["sales"] == 5
