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


def test_the_list_of_another_day_is_not_taken(one_year, tmp_path):
    def answer(day, times, key):
        if day == "2026-06-26":
            return listing("2026-06-25", [entry("S1000099")]) if times == 1 else listing(day, [entry()])
        return listing(day, [])
    _, _, out = census(Fake(answer), tmp_path)
    assert [r["doc_id"] for r in table(out)] == ["S1000001"]


@pytest.mark.parametrize("page", [b"{}", b'{"metadata": {"status": "200"}}', b'{"metadata": {"status": "200"}, "results": null}'])
def test_a_page_without_a_list_is_not_a_day_without_reports(one_year, tmp_path, page):
    server = Fake(lambda day, times, key: rh.Answer(page) if day == "2026-06-26" and times == 1 else listing(day, [entry()] if day == "2026-06-26" else []))
    _, said, _ = census(server, tmp_path)
    assert said["reports"] == 1


def test_a_list_that_names_one_report_twice_and_another_not_at_all_is_asked_for_again(one_year, tmp_path):
    def answer(day, times, key):
        if day != "2026-06-26":
            return listing(day, [])
        return listing(day, [entry("S1000001"), entry("S1000001" if times == 1 else "S1000002")])
    _, said, _ = census(Fake(answer), tmp_path)
    assert said["reports"] == 2


def test_a_report_corrected_three_times_on_one_day_does_not_block_the_day(one_year, tmp_path):
    """As S100WUWE stands in the real list of 4 December 2025: three records of one report, none of them the report itself."""
    edits = [entry(docInfoEditStatus="1", opeDateTime=f"2026-06-30 1{i}:00") for i in range(3)]
    lists = {"2026-06-26": [entry(docInfoEditStatus="2")], "2026-06-30": [*edits, entry("S1000002"), entry("S1000002", disclosureStatus="1")]}
    server = Fake(lambda day, times, key: listing(day, lists.get(day, [])))
    got, said, _ = census(server, tmp_path)
    assert got == (0, "") and said["reports"] == 2 and said["days_missing"] == 0
    assert sum(d == "2026-06-30" for _, d in server.asked) == 1


def test_an_odd_page_that_comes_back_the_same_is_believed(one_year, tmp_path):
    server = Fake(lambda day, times, key: listing(day, [entry(), entry()] if day == "2026-06-26" else []))
    got, said, _ = census(server, tmp_path)
    assert got == (0, "") and said["reports"] == 1 and sum(d == "2026-06-26" for _, d in server.asked) == 2


def test_a_withdrawn_report_is_out_in_the_form_of_the_specification(one_year, tmp_path):
    """Its own entry is emptied, type and filer included; the notice stands on a later day and names it as its parent. A run
    that read the first list before the withdrawal has the report, and learns of it from the notice."""
    empty = dict.fromkeys(entry()) | {"docID": "S1000002", "withdrawalStatus": "2"}
    notice = entry("S1000009", withdrawalStatus="1", parentDocID="S1000001")
    lists = {"2026-06-26": [entry("S1000001"), empty, entry("S1000003")], "2026-07-10": [notice]}
    _, said, out = census(Fake(lambda day, times, key: listing(day, lists.get(day, []))), tmp_path)
    assert [r["doc_id"] for r in table(out)] == ["S1000003"] and said["withdrawn"] == 2
    assert take().look(out)


def test_an_error_in_the_form_of_the_specification_with_space_before_it(one_year):
    """401 and 429 come as a page with StatusCode at its top."""
    for code, says in ((401, "refused"), (429, "second time")):
        server = Fake(lambda day, times, key, code=code: rh.Answer(b"\r\n" + json.dumps({"StatusCode": code, "message": "no"}).encode()))
        with pytest.raises(Stop, match=says):
            server.client().lists(dt.date(2026, 6, 1))
        assert len(server.asked) == (1 if code == 401 else 2)


@pytest.mark.parametrize("page", [b'{"metadata": "x", "results": []}', b'{"metadata": {"status": "200"}, "results": ["x"]}',
                                  b'{"metadata": {"status": "200", "resultset": 7}, "results": []}'])
def test_a_page_of_another_shape_costs_one_question_and_not_the_run(one_year, tmp_path, page):
    server = Fake(lambda day, times, key: rh.Answer(page) if day == "2026-06-26" and times == 1 else listing(day, [entry()] if day == "2026-06-26" else []))
    got, said, _ = census(server, tmp_path)
    assert got == (0, "") and said["reports"] == 1


def test_a_report_taken_back_on_a_later_list_is_out(one_year, tmp_path):
    lists = {"2026-06-26": [entry()], "2026-06-30": [entry(withdrawalStatus="2")]}
    _, said, _ = census(Fake(lambda day, times, key: listing(day, lists.get(day, []))), tmp_path)
    assert (said["reports"], said["companies"]) == (0, 0)


@pytest.mark.parametrize("form", [str, lambda k: quote(k, safe="")])
def test_a_server_that_repeats_the_key_in_an_answer_does_not_get_it_into_a_file(one_year, tmp_path, form):
    key = "abc+/=& 0123456789"
    server = Fake(lambda day, times, key: listing(day, [entry(filerName=f"例 {form(key)}", docDescription=f"?Subscription-Key={form(key)}"),
                                                       entry("S1000002", docTypeCode=form(key))] if day == "2026-06-26" else []))
    census(server, tmp_path, key=key)
    for path in tmp_path.rglob("*"):
        if path.is_file():
            data = path.read_bytes()
            text = (gzip.decompress(data) if path.suffix == ".gz" else data).decode()
            assert key not in text and form(key) not in text, path


def test_a_name_with_an_odd_character_does_not_cost_the_whole_census(one_year, tmp_path):
    server = Fake(lambda day, times, key: listing(day, [entry(filerName="例\r\n<株式会社>\x1b")] if day == "2026-06-26" else []))
    _, _, out = census(server, tmp_path)
    assert set(take().look(out)) == {"reports.csv.gz", "filers.csv", "census.json"}


@pytest.mark.parametrize("change", [{"note": "<img src=x>"}, {"note": "anything else"}, {"entries_by_type": {"free text of any length": 1}},
                                    {"by_group": {"sealed": {"companies": 1, "a figure": 123456789}}}, {"withdrawn": "many"}, {"last_day": "tomorrow"}])
def test_the_counts_of_the_census_are_counts_and_nothing_else(one_year, tmp_path, change):
    _, said, out = census(Fake(lambda day, times, key: listing(day, [entry()] if day == "2026-06-26" else [])), tmp_path)
    assert take().look(out)
    (out / "census.json").write_text(json.dumps({**said, **change}, ensure_ascii=False))
    with pytest.raises(ValueError):
        take().look(out)


def test_a_census_of_a_month_later_keeps_what_edinet_no_longer_shows(one_year, tmp_path):
    old, new = entry("S1000001", "E00001"), entry("S1000002", "E00002", secCode="56780")
    lists = {"2025-12-29": [old], "2026-06-26": [new]}
    server = Fake(lambda day, times, key: listing(day, lists.get(day, [])))
    _, first, _ = census(server, tmp_path / "a")
    assert first["reports"] == 2
    later = TODAY + dt.timedelta(days=31)       # no cache left, and the oldest month is gone from EDINET
    days = ce.Days(tmp_path / "b" / "work")
    ce.ask(server.client(today=later), days, NEVER, server.clock, quiet)
    said = ce.build(days, tmp_path / "b" / "out", later, tmp_path / "a" / "out")
    assert [r["doc_id"] for r in table(tmp_path / "b" / "out")] == ["S1000001", "S1000002"]
    assert said["companies"] == 2 and said["reports"] == 2 and take().look(tmp_path / "b" / "out")


def test_a_report_taken_back_after_it_was_fetched_is_left_out_of_the_panel(tmp_path):
    from market import fetch as fe, panel as mp
    from pipeline import synthetic as sy
    world = sy.generate()
    clock = rh.Clock()
    server = rh.Server(world, clock)
    days = ce.Days(tmp_path / "work")
    ce.ask(rh.client(server, world["today"]), days, NEVER, clock, quiet)
    rows = ce.reports(days)
    parts = fe.Parts(tmp_path / "work", "reader")
    mine = fe.wanted(rows, "reader")[:12]
    fe.run(rh.client(server, world["today"]), mine, parts, NEVER, 50, clock, quiet)
    gone = mine[3]["doc_id"]
    mp.build(parts, [r for r in rows if r["doc_id"] != gone], tmp_path / "out")
    text = "".join(gzip.decompress((tmp_path / "out" / f"{n}.csv.gz").read_bytes()).decode() for n in ("history", "inyear"))
    assert mine[4]["doc_id"] in text and gone not in text


def test_what_the_seal_let_out_can_be_made_into_a_panel(tmp_path, monkeypatch):
    """The opening is for one use: a panel to score. It wrote lines without their ledgers, and nothing here could read them."""
    from market import fetch as fe, panel as mp, seal
    from pipeline import synthetic as sy
    world = sy.generate()
    clock = rh.Clock()
    server = rh.Server(world, clock)
    days = ce.Days(tmp_path)
    ce.ask(rh.client(server, world["today"]), days, NEVER, clock, quiet)
    rows, parts = ce.reports(days), fe.Parts(tmp_path, "sealed")
    fe.run(rh.client(server, world["today"]), fe.wanted(rows, "sealed")[:30], parts, NEVER, 12, clock, quiet)
    manifest, protocol = tmp_path / "seal.json", tmp_path / "P.md"
    manifest.write_text(json.dumps(seal.manifest(parts.root)))
    protocol.write_text(seal.sha(manifest))
    monkeypatch.setattr(seal, "public", lambda *a: "abc")
    assert seal.open_all(parts.root, manifest, protocol, tmp_path / "parts" / "opened", tmp_path / "OPENED.json") == 3
    said = mp.build(fe.Parts(tmp_path, "opened"), rows, tmp_path / "out")
    assert said["companies"] > 3 and said["annual_rows"] > 100 and not said["unreadable"]


def test_no_company_can_change_its_group_without_this_test():
    """The first codes and the shares to one per cent were held; a border moved from 0.100 to 0.104 went unseen."""
    import hashlib
    from market import split
    groups = " ".join(split.group(f"E{n:05d}") for n in range(1, 50000))
    assert hashlib.sha256(groups.encode()).hexdigest() == "fc933b018ce0f72ede39597263ce3267b7525081b4047c4e6d612b124c2f0297"


def test_a_company_that_left_the_market_keeps_its_later_reports_when_its_last_code_leaves_the_window(one_year, tmp_path):
    """Its reports after that day carry no securities code; with the coded one behind the edge they looked like a stranger's."""
    lists = {"2025-12-29": [entry("S1000001")], "2026-06-26": [entry("S1000002", secCode=None)], "2026-07-01": [entry("S1000003", "E00003", secCode=None)]}
    server = Fake(lambda day, times, key: listing(day, lists.get(day, [])))
    former = census(server, tmp_path / "a")[2]
    for n in (31, 62):          # the second time the coded report is known from the former census only
        later, days = TODAY + dt.timedelta(days=n), ce.Days(tmp_path / str(n) / "work")
        ce.ask(server.client(today=later), days, NEVER, server.clock, quiet)
        ce.build(days, tmp_path / str(n) / "out", later, former)
        former = tmp_path / str(n) / "out"
        assert [r["doc_id"] for r in table(former)] == ["S1000001", "S1000002"]


def test_a_seal_of_nothing_gets_no_name(tmp_path, capsys):
    from market import seal
    assert seal.main(["--work", str(tmp_path), "--manifest", str(tmp_path / "seal.json")]) == 1
    assert not (tmp_path / "seal.json").exists() and "no sealed part" in capsys.readouterr().err
