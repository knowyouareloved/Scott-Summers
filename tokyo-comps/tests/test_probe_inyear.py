"""The in-year probe counts list entries and never reads a figure."""
from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any

from tools import probe_inyear as pi


def doc(code: str, typ: str, text: str, start: str, end: str, day: str, **extra: Any) -> dict[str, Any]:
    return {"docID": f"S{code}{day}", "secCode": code + "0", "docTypeCode": typ, "docDescription": text,
            "periodStart": start, "periodEnd": end, "submitDateTime": day + " 15:00", "csvFlag": "1",
            "xbrlFlag": "1", "withdrawalStatus": "0", "_code": code, "_day": day, **extra}


def test_period_comes_from_the_description_in_either_digit_width() -> None:
    assert pi.period_of({"docDescription": "四半期報告書－第80期第１四半期(2019/04/01－2019/06/30)"}) == "Q1"
    assert pi.period_of({"docDescription": "四半期報告書－第80期第2四半期"}) == "H1"
    assert pi.period_of({"docDescription": "訂正四半期報告書－第80期第3四半期"}) == "Q3"
    assert pi.period_of({"docDescription": "半期報告書－第81期(2024/04/01－2025/03/31)"}) == "H1"
    assert pi.period_of({"docDescription": "有価証券報告書－第80期"}) == "?"


def test_fiscal_year_end_under_both_readings_of_the_list_period() -> None:
    assert pi.fiscal_year_end({"periodStart": "2019-04-01", "periodEnd": "2020-03-31"}) == "2020-03-31"
    q = "四半期報告書－第80期第%d四半期"
    assert pi.fiscal_year_end({"docDescription": q % 1, "periodStart": "2019-04-01", "periodEnd": "2019-06-30"}) == "2020-03-31"
    # the list gives a quarterly report its own three months: the year started earlier
    assert pi.fiscal_year_end({"docDescription": q % 2, "periodStart": "2019-07-01", "periodEnd": "2019-09-30"}) == "2020-03-31"
    assert pi.fiscal_year_end({"docDescription": q % 3, "periodStart": "2019-09-01", "periodEnd": "2019-11-30"}) == "2020-02-29"
    assert pi.fiscal_year_end({"docDescription": q % 3, "periodStart": "2016-08-21", "periodEnd": "2016-11-20"}) == "2017-02-20"
    # ... unless it gives the cumulative span, which already starts with the year
    assert pi.fiscal_year_end({"docDescription": q % 2, "periodStart": "2019-04-01", "periodEnd": "2019-09-30"}) == "2020-03-31"
    assert pi.fiscal_year_end({"docDescription": "四半期報告書", "periodStart": "2019-07-01", "periodEnd": "2019-09-30"}) == "unknown"
    assert pi.fiscal_year_end({"docDescription": "半期報告書－第9期", "periodStart": "2020-03-01", "periodEnd": "2020-08-31"}) == "2021-02-28"
    assert pi.fiscal_year_end({"periodStart": None, "periodEnd": "2020-03-31"}) == "unknown"


def test_tables_count_company_years_and_keep_amendments_and_withdrawn_apart() -> None:
    ours = [
        doc("7203", "140", "四半期報告書－第116期第1四半期", "2019-04-01", "2019-06-30", "2019-08-09"),
        doc("7203", "140", "四半期報告書－第116期第2四半期", "2019-07-01", "2019-09-30", "2019-11-13"),
        doc("7203", "140", "四半期報告書－第116期第3四半期", "2019-10-01", "2019-12-31", "2020-02-20"),
        doc("7203", "120", "有価証券報告書－第115期", "2018-04-01", "2019-03-31", "2019-06-21"),
        doc("7203", "150", "訂正四半期報告書－第116期第3四半期", "2019-04-01", "2019-12-31", "2020-03-02"),
        doc("7203", "160", "半期報告書－第121期", "2024-04-01", "2025-03-31", "2024-11-13"),
        doc("8267", "140", "四半期報告書－第95期第1四半期", "2019-03-01", "2019-05-31", "2019-07-12", csvFlag="0"),
        doc("8267", "140", "四半期報告書－第95期第2四半期", "2019-03-01", "2019-08-31", "2019-10-11",
            withdrawalStatus="1"),
        doc("8267", "120", "有価証券報告書－第94期", "2018-03-01", "2019-02-28", "2019-05-30"),
    ]
    t = pi.tables(ours)
    assert t["document_types"]["140"]["n"] == 5 and t["document_types"]["140"]["withdrawn"] == 1
    assert t["per_calendar_year_by_type"]["2019"] == {"120": 2, "140": 4}
    iy = t["in_year"]
    assert iy["documents"] == 6  # the withdrawn one and the annual report are not in-year documents
    assert iy["amendments_per_year_and_type"] == {"2020:150": 1}
    cohort = iy["company_years_by_fiscal_year_end_year"]
    assert cohort["2020"]["company_years"] == 2 and cohort["2020"]["all_three"] == 1
    assert cohort["2020"]["Q1:quarterly(no csv)"] == 1
    assert cohort["2025"]["H1_only"] == 1 and cohort["2025"]["H1:half_year"] == 1
    assert iy["quarterly_filing_lag_by_fiscal_year_end_year"]["2020"] == {"by day 45": 3, "day 46 to 60": 1}
    order = iy["last_annual_report_against_first_in_year_report"]
    assert order["2020"] == {"annual report first": 2}  # 8267 files its annual report in May, Q1 in July
    assert order["2025"] == {"no annual report for the year before in the window": 1}
    assert iy["distinct_document_ids"] == 7 and iy["listed_more_than_once"] == [] and iy["listed_on_a_weekend"] == 0
    twice = pi.tables(ours + [dict(ours[0], _day="2019-08-10", docInfoEditStatus="2")])["in_year"]
    assert twice["distinct_document_ids"] == 7 and twice["listed_on_a_weekend"] == 1
    assert twice["listed_more_than_once"] == [{"doc_id": "S72032019-08-09", "code": "7203", "type": ["140"],
                                               "days": ["2019-08-09", "2019-08-10"], "edit_status": ["None", "2"],
                                               "disclosure_status": ["None", "None"], "weekday": [4, 5]}]
    assert iy["periods_held"]["7203|2020-03-31"] == "H1=quarterly,Q1=quarterly,Q3=quarterly"


class Lists:
    """A client whose lists are fixed: two days hold a document, one day fails."""
    def __init__(self, tmp: Path) -> None:
        self.cache, self.today = tmp, dt.date(2020, 1, 10)

    def documents(self, day: dt.date) -> list[dict[str, Any]]:
        if day == dt.date(2020, 1, 5):
            raise pi.ed.EdinetError("busy")
        return [{"secCode": "72030", "docID": "S1"}, {"secCode": "99990", "docID": "S2"},
                {"secCode": None, "docID": "S3", "edinetCode": "E02144", "docTypeCode": "140",
                 "docDescription": "四半期報告書－第1期第1四半期"},
                {"secCode": "72031", "docID": "S4", "edinetCode": "E02144", "docTypeCode": "350"}] if day.day in (2, 3) else []


def test_scan_keeps_only_our_companies_and_says_what_it_could_not_read(tmp_path: Path) -> None:
    ours, cover = pi.scan(Lists(tmp_path), {"72030": "7203"}, 10 / 365.25, deadline=float("inf"))  # type: ignore[arg-type]
    assert [d["docID"] for d in ours] == ["S1", "S1"] and {d["_code"] for d in ours} == {"7203"}
    assert cover["days"] == 11 and cover["days_read"] == 10 and len(cover["days_failed"]) == 1


def test_scan_stops_asking_at_the_deadline_but_still_reads_the_cache(tmp_path: Path) -> None:
    (tmp_path / "lists").mkdir()
    (tmp_path / "lists" / "2020-01-02.json").write_text("[]")
    ours, cover = pi.scan(Lists(tmp_path), {"72030": "7203"}, 10 / 365.25, deadline=0.0)  # type: ignore[arg-type]
    assert cover["days_read"] == 1 and cover["days_from_cache"] == 1 and len(ours) == 1


class Zips(Lists):
    def __init__(self, tmp: Path) -> None:
        super().__init__(tmp)
        self.asked: list[str] = []

    def csv_zip(self, doc_id: str) -> bytes:
        self.asked.append(doc_id)
        if doc_id.endswith("bad"):
            raise pi.ed.EdinetError("no such document")
        path = self.cache / "docs" / f"{doc_id}.zip"
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(b"zip")
        return b"zip"


def test_warming_the_cache_asks_once_per_in_year_document_and_never_again(tmp_path: Path) -> None:
    q = "四半期報告書－第1期第1四半期"
    ours = [doc("7203", "140", q, "2019-04-01", "2019-06-30", "2019-08-09"),
            doc("7203", "120", "有価証券報告書－第1期", "2018-04-01", "2019-03-31", "2019-06-21"),
            doc("8267", "140", q, "2019-03-01", "2019-05-31", "2019-07-12", csvFlag="0"),
            doc("8267", "140", q, "2019-03-01", "2019-05-31", "2019-07-13", docID="Sbad")]
    client = Zips(tmp_path)
    first = pi.warm(client, ours, deadline=float("inf"))  # type: ignore[arg-type]
    assert first == {"documents": 2, "held": 1, "asked_now": 2, "failed_now": 1, "megabytes": 0.0}
    assert client.asked == ["S72032019-08-09", "Sbad"]  # not the annual report, not the one without a CSV
    client.asked.clear()
    again = pi.warm(client, ours, deadline=0.0)  # type: ignore[arg-type]
    assert again["held"] == 1 and again["asked_now"] == 0 and client.asked == []


def test_documents_of_our_filers_under_another_securities_code_are_counted_apart(tmp_path: Path) -> None:
    found, _ = pi.scan(Lists(tmp_path), {"72030": "7203"}, 10 / 365.25, float("inf"), {"E02144": "7203"})  # type: ignore[arg-type]
    assert [d["docID"] for d in found if not d.get("_by_filer")] == ["S1", "S1"]  # the counts above are of these only
    other = pi.other_code([d for d in found if d.get("_by_filer")])
    assert other["entries_by_type"] == {"140": 2, "350": 2} and other["in_year_per_company"] == {"7203": 2}
    assert [(r["doc_id"], r["listed_sec_code"], r["type"]) for r in other["in_year"]] == [("S3", None, "140")] * 2
