"""What a patrol found in market/: a stand-in EDINET that is slow, lies, repeats itself and forgets. Invented companies only."""
import csv
import datetime as dt
import gzip
import io
import json
import sys
from pathlib import Path
from urllib.parse import quote

import pytest

from market import census as ce, rehearse as rh
from market.polite import COOL_DOWN, REST, Polite, Stop
from pipeline import edinet as ed

ROOT = Path(__file__).resolve().parents[1]
NEVER = float("inf")
TODAY = dt.date(2026, 12, 27)
quiet = lambda *a, **k: None  # noqa: E731


def entry(doc="S1000001", code="E00001", **more):
    return {"docID": doc, "edinetCode": code, "secCode": "12340", "filerName": "例株式会社", "docTypeCode": "120", "ordinanceCode": "010",
            "formCode": "030000", "fundCode": None, "periodStart": "2025-04-01", "periodEnd": "2026-03-31", "submitDateTime": "2026-06-26 15:00",
            "docDescription": "有価証券報告書", "parentDocID": None, "withdrawalStatus": "0", "docInfoEditStatus": "0", "disclosureStatus": "0",
            "csvFlag": "1", **more}


def listing(day, entries, **meta):
    """The page as EDINET's specification shows it, with the question repeated in it."""
    head = {"title": "提出された書類を把握するためのAPI", "parameter": {"date": day, "type": "2"}, "resultset": {"count": len(entries)},
            "processDateTime": "2026-12-27 04:00", "status": "200", "message": "OK", **meta}
    return rh.Answer(json.dumps({"metadata": head, "results": entries}).encode())


class Fake:
    """answer(day, how many times this day was asked, key) -> Answer"""

    def __init__(self, answer):
        self.clock, self.answer, self.asked = rh.Clock(), answer, []

    def get(self, url, params, timeout):
        self.clock.now += 0.6
        day = params["date"]
        self.asked.append((self.clock.now, day))
        return self.answer(day, sum(d == day for _, d in self.asked), params["Subscription-Key"])

    def client(self, key=rh.KEY, today=TODAY):
        return Polite(key, session=self, sleep=self.clock.sleep, clock=self.clock, today=today)


@pytest.fixture
def one_year(monkeypatch):
    monkeypatch.setattr(ce, "YEARS", 1)


def census(server, folder, today=TODAY, key=rh.KEY):
    days = ce.Days(folder / "work")
    got = ce.ask(server.client(key, today), days, NEVER, server.clock, quiet)
    return got, ce.build(days, folder / "out", today), folder / "out"


def table(out, name="reports.csv.gz"):
    data = (out / name).read_bytes()
    return list(csv.DictReader(io.StringIO((gzip.decompress(data) if name.endswith(".gz") else data).decode())))


def take():
    sys.path.insert(0, str(ROOT.parent / "tools"))
    try:
        import market_take
    finally:
        sys.path.pop(0)
    return market_take


def test_too_many_requests_as_the_last_of_three_answers_still_costs_five_minutes():
    n = []

    def answer(day, times, key):
        n.append(day)
        return rh.broken(None) if len(n) < 3 else rh.too_many(None) if len(n) == 3 else listing(day, [])
    server = Fake(answer)
    client = server.client()
    with pytest.raises(ed.EdinetError):
        client.lists(dt.date(2026, 6, 1))
    client.lists(dt.date(2026, 6, 2))
    assert server.asked[3][0] - server.asked[2][0] >= COOL_DOWN


def test_a_server_that_names_a_time_is_given_that_time():
    for status, said in ((429, 1200), (503, 600)):
        server = Fake(lambda day, times, key, status=status, said=said: rh.Answer(b"", status, {"Retry-After": str(said)}) if times == 1 else listing(day, []))
        server.client().lists(dt.date(2026, 6, 1))
        assert server.asked[1][0] - server.asked[0][0] >= said


def test_a_server_that_asks_for_hours_ends_the_run():
    server = Fake(lambda day, times, key: rh.Answer(b"", 429, {"Retry-After": "86400"}))
    with pytest.raises(Stop, match="86400"):
        server.client().lists(dt.date(2026, 6, 1))
    assert len(server.asked) == 1
