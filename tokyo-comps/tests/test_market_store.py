"""market/store.py needs pyarrow (market/requirements.txt): skipped without it, except where MARKET_REQUIRED says it must run."""
import os

import pytest

from market import fetch as fe, store

if os.environ.get("MARKET_REQUIRED"):
    import pyarrow  # noqa: F401
else:
    pytest.importorskip("pyarrow")


@pytest.fixture
def parts(tmp_path):
    p = fe.Parts(tmp_path / "work", "reader")
    line = lambda doc, value: "\t".join((doc, "jppfs_cor:NetSales", "CurrentYearDuration", "円", value))  # noqa: E731
    told = lambda doc, day, kind="120", status="held": {"doc_id": doc, "edinet_code": "E00003", "doc_type": kind, "listed_on": day, "status": status}  # noqa: E731
    head = "\t".join(fe.LINES)
    p.write(1, "\n".join([head, line("A", "1"), line("B", "－"), line("Q", "3")]) + "\n", {},
            [told("A", "2019-06-20"), told("B", "2020-06-20"), told("Q", "2020-08-10", "140"), told("F", "2020-08-11", status="failed")])
    p.write(2, "\n".join([head, line("F", "5")]) + "\n", {}, [told("F", "2020-08-11")])
    return p


def test_parts_become_one_table_a_year_and_a_changed_file_is_seen(parts, tmp_path):
    import duckdb
    out = tmp_path / "table"
    said = store.write(parts, out)
    assert sorted(said["files"]) == ["annual/2019.parquet", "annual/2020.parquet", "in_year/2020.parquet"] and said["rows"] == 4
    assert duckdb.sql(f"select doc_id, value from '{out}/annual/*.parquet' order by 1").fetchall() == [("A", "1"), ("B", "－"), ("F", "5")]
    assert store.check(out, said) == []
    (out / "annual/2019.parquet").write_bytes(b"x")
    (out / "in_year/2020.parquet").unlink()
    assert store.check(out, said) == ["annual/2019.parquet is not what the manifest names", "in_year/2020.parquet is not there"]
