"""A fault that is known and not mended, because its repair would change data/inyear, which two studies and the locked
forecasts stand on by checksum: a full year that is not twelve months long gets its first day by counting whole months back
(pipeline/inyear.py, fy_rows), not from the report. The day it is mended, at the next freeze, this test says so."""
import csv
import gzip
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[1] / "data"


def odd_years() -> dict[tuple[str, str], tuple[str, str]]:
    """(code, year end) of every full year of another length, with its first day in the table and in its own report."""
    found = {}
    with open(DATA / "inyear" / "facts.csv", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["period"] != "FY" or r["rel_year"] != "0" or r["months"] == "12" or r["amendment"] != "0":
                continue
            with gzip.open(DATA / "history" / "filings" / f"{r['doc_id']}.tsv.gz", "rt", encoding="utf-8") as kept:
                stated = [c[4] for c in (line.rstrip("\n").split("\t") for line in kept) if c[0] == "jpdei_cor:CurrentFiscalYearStartDateDEI"]
            found[r["code"], r["fiscal_year_end"]] = (r["period_start"], stated[0])
    return found


@pytest.mark.xfail(strict=True, reason="data/inyear is frozen; see data/INYEAR.md, period_start")
def test_a_year_of_another_length_begins_on_the_day_its_report_says():
    assert {key: days for key, days in odd_years().items() if days[0] != days[1]} == {}


def test_it_is_these_three_and_no_others():
    assert sorted(key for key, days in odd_years().items() if days[0] != days[1]) == [("3391", "2025-02-28"), ("9143", "2018-03-31"), ("9843", "2023-03-31")]
