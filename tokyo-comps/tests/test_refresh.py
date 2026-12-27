"""A whole refresh against a SYNTHETIC EDINET and price feed: what gets
published, and above all what does not."""
import datetime as dt
import io
import json
import zipfile

import pytest

from pipeline import build, gate
from pipeline import edinet as ed
from pipeline import prices as px

KEY = "TOP/SECRET+123"
HEADER = "要素ID\t項目名\tコンテキストID\t相対年度\t連結・個別\t期間・時点\tユニットID\t単位\t値\n"
BASE = {
    ("jpdei_cor:AccountingStandardsDEI", "FilingDateInstant"): "Japan GAAP",
    ("jpdei_cor:CurrentFiscalYearEndDateDEI", "FilingDateInstant"): "2026-03-31",
    ("jppfs_cor:NetSales", "CurrentYearDuration"): 1_000,
    ("jppfs_cor:NetSales", "Prior1YearDuration"): 900,
    ("jppfs_cor:OperatingIncome", "CurrentYearDuration"): 100,
    ("jppfs_cor:DepreciationAndAmortizationOpeCF", "CurrentYearDuration"): 50,
    ("jppfs_cor:ProfitLossAttributableToOwnersOfParent", "CurrentYearDuration"): 60,
    ("jppfs_cor:NetAssets", "CurrentYearInstant"): 800,
    ("jppfs_cor:CashAndCashEquivalents", "CurrentYearInstant"): 200,
    ("jppfs_cor:LongTermLoansPayable", "CurrentYearInstant"): 300,
    ("jpcrp_cor:NumberOfIssuedSharesAsOfFiscalYearEndIssuedSharesTotalNumberOfSharesEtc",
     "FilingDateInstant_OrdinaryShareMember"): 1_000,
    ("jpcrp_cor:TotalNumberOfSharesHeldTreasurySharesEtc", "CurrentYearInstant_Row1Member"): 100,
}


def zip_of(facts):
    body = HEADER + "".join(f"{e}\t\t{c}\t\t\t\t\t\t{v}\n" for (e, c), v in facts.items())
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("XBRL_TO_CSV/jpcrp030000-asr-001_SYNTHETIC.csv", body.encode("utf-16"))
    return buf.getvalue()


class Response:
    def __init__(self, body=None, status=200, content=b"", headers=None):
        self.status_code, self._body, self.headers = status, body, headers or {}
        self.content = content or (b"" if body is None else json.dumps(body).encode())     # a real answer's JSON is its content

    def json(self):
        if self._body is None:
            raise ValueError("Expecting value: line 1 column 1 (char 0)")
        return self._body


class World:
    """SYNTHETIC EDINET: filings by day, zips by document."""

    def __init__(self):
        self.days, self.docs, self.asked = {}, {}, []

    def file(self, code, doc_id, day, facts, period_end="2026-03-31"):
        self.days.setdefault(day, []).append({
            "docID": doc_id, "secCode": code + "0", "docTypeCode": "120", "edinetCode": "E99999",
            "filerName": "SYNTHETIC", "submitDateTime": f"{day} 15:00", "periodEnd": period_end,
            "csvFlag": "1", "withdrawalStatus": "0"})
        self.docs[doc_id] = zip_of(facts)

    def get(self, url, params=None, timeout=None):
        assert params["Subscription-Key"] == KEY
        if url.endswith("documents.json"):
            self.asked.append(params["date"])
            hits = self.days.get(params["date"], [])
            return Response({"metadata": {"status": "200", "resultset": {"count": len(hits)}}, "results": hits})
        return Response(content=self.docs[url.rsplit("/", 1)[1]])


@pytest.fixture
def world(tmp_path, monkeypatch):
    w = World()
    data = tmp_path / "data"
    data.mkdir()
    w.data = data
    w.price = {"1111": 10.0, "2222": 20.0}
    monkeypatch.setattr(build, "DATA", data)
    monkeypatch.setenv("EDINET_API_KEY", KEY)
    monkeypatch.setattr(ed.time, "sleep", lambda s: None)
    monkeypatch.setattr(px.time, "sleep", lambda s: None)
    monkeypatch.setattr(ed.requests, "Session", lambda: w)
    monkeypatch.setattr(px, "google", lambda c, s: None)
    monkeypatch.setattr(px, "stooq", lambda c, s: None)
    today = ed.dt.datetime.now(ed.JST).date()
    monkeypatch.setattr(px, "fetch_all", lambda codes: {
        c: {"price": w.price[c], "price_date": today.isoformat(), "high_52w": w.price[c], "low_52w": w.price[c],
            "provider": "SYNTHETIC", "splits": []} for c in codes if c in w.price})
    w.today = today
    w.run = lambda *a: build.main(["--cache", str(tmp_path / "cache"), "--days", "30", *a])
    w.universe = lambda *codes: (data / "universe.json").write_text(json.dumps({"sectors": {"s": {
        "companies": {c: {"name_en": c, "name_ja": c} for c in codes}}}}))
    w.universe("1111")
    # Filings arrive on working days. An empty weekend list is cached for good (EDINET takes no filing then),
    # so a made-up filing on a Saturday would vanish in the tests that first show the client an empty world.
    w.ago = lambda days: next(d for d in (today - dt.timedelta(days=days + i) for i in range(3)) if d.weekday() < 5)
    w.file("1111", "S1", w.ago(20).isoformat(), BASE)
    w.comps = lambda: json.loads((data / "comps.json").read_text())
    w.files = lambda: {str(p.relative_to(data)): p.read_bytes() for p in data.rglob("*") if p.is_file()}
    return w


def test_a_refresh_publishes_files_that_rebuild_themselves(world, capfd):
    assert world.run("--report") == 0
    rec = world.comps()["companies"]["1111"]
    assert rec["status"] == "ok" and rec["market"]["market_cap"] == 10 * 900
    assert rec["prior_year"]["revenue"] == 900
    assert set(world.files()) == {"universe.json", "comps.json", "filings.json", "quotes.json", "run.json",
                                  "facts/1111.tsv", "facts/manifest.json", "provenance/1111.json"}
    assert build.main(["--from-facts", "--check"]) == 0
    out = capfd.readouterr()
    everything = out.out + out.err + "".join(b.decode() for b in world.files().values())
    assert KEY not in everything and "Subscription-Key" not in everything


def test_a_filing_that_loses_a_number_publishes_nothing(world, capfd):
    assert world.run() == 0
    before = world.files()
    broken = {k: v for k, v in BASE.items() if k[0] != "jppfs_cor:LongTermLoansPayable"}
    world.file("1111", "S2", world.today.isoformat(), broken, "2027-03-31")
    assert world.run() == 3
    assert world.files() == before
    assert "lost total_debt" in capfd.readouterr().err
    assert build.main(["--from-facts", "--check"]) == 0


def test_a_wild_jump_needs_a_reason_from_a_person(world):
    assert world.run() == 0
    before = world.files()
    world.file("1111", "S2", world.today.isoformat(),
               {**BASE, ("jppfs_cor:NetSales", "CurrentYearDuration"): 5_000}, "2027-03-31")
    assert world.run() == 3 and world.files() == before
    assert world.run("--accept", "1111: merged with a rival") == 0
    assert world.comps()["companies"]["1111"]["financials"]["revenue"] == 5_000
    assert json.loads((world.data / "run.json").read_text())["accepted"] == {"1111": "merged with a rival"}


def test_a_dead_price_feed_keeps_the_last_price_and_says_so(world):
    assert world.run() == 0
    world.price = {}
    assert world.run() == 0
    rec = world.comps()["companies"]["1111"]
    assert rec["market"]["price"] == 10 and "price_stale" in rec["flags"]


def test_a_failed_download_keeps_the_filing_we_have(world):
    assert world.run() == 0
    world.file("1111", "S2", world.today.isoformat(), BASE, "2027-03-31")
    world.docs["S2"] = b"<html>busy</html>"
    assert world.run() == 0
    assert world.comps()["companies"]["1111"]["doc_id"] == "S1"
    assert any("could not be downloaded" in n for n in json.loads((world.data / "run.json").read_text())["notes"])


def test_a_company_added_later_is_looked_for_in_the_past_once(world):
    world.file("2222", "S9", world.ago(25).isoformat(), BASE)
    assert world.run() == 0                       # 2222 has filed, but nobody asked for it yet
    world.universe("1111", "2222", "3333")
    assert build.main(["--from-facts"]) == 0
    assert world.comps()["companies"]["2222"]["flags"] == ["not_fetched"]      # not "not found": we never looked
    assert world.run() == 0
    status = {c: r["status"] for c, r in world.comps()["companies"].items()}
    assert status == {"1111": "ok", "2222": "ok", "3333": "not_fetched"}
    assert "filing_not_found" in world.comps()["companies"]["3333"]["flags"]   # now we did
    world.asked.clear()
    assert world.run() == 0
    assert len(world.asked) <= 3          # 3333 has no filing, and we don't search the past for it again


# -- the client on its own ------------------------------------------------------
class Script:
    """Plays back a list of answers."""

    def __init__(self, *answers):
        self.answers, self.calls = list(answers), 0

    def get(self, url, params=None, timeout=None):
        self.calls += 1
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a


@pytest.fixture
def pauses(monkeypatch):
    out = []
    monkeypatch.setattr(ed.time, "sleep", out.append)
    return out


def client(tmp_path, *answers):
    return ed.Edinet(key=KEY, cache_dir=tmp_path, session=Script(*answers), min_interval=0, retries=3)


GOOD = Response({"metadata": {"status": "200", "resultset": {"count": 1}}, "results": [{"docID": "A"}]})
DAY = dt.date(2026, 6, 1)


@pytest.mark.parametrize("trouble", [
    Response(status=503), Response(status=429, headers={"Retry-After": "7"}), Response(),   # () = a maintenance page
    ed.requests.ConnectionError(f"https://x/?Subscription-Key={KEY}"),
    Response({"metadata": {"status": "200", "resultset": {"count": 2}}, "results": [{"docID": "A"}]}),  # cut short
])
def test_trouble_that_passes_is_retried(tmp_path, pauses, trouble):
    c = client(tmp_path, trouble, GOOD)
    assert c.documents(DAY) == [{"docID": "A"}]
    assert c.s.calls == 2 and len(pauses) == 1
    if getattr(trouble, "headers", {}).get("Retry-After"):
        assert pauses[0] >= 7


@pytest.mark.parametrize("page", [
    {"metadata": {"status": "200", "parameter": {"date": "2026-05-31", "type": "2"}, "resultset": {"count": 1}}, "results": [{"docID": "B"}]},
    {"metadata": {"status": "200"}, "results": None}, {"metadata": "x", "results": [{"docID": "B"}]},
    {"metadata": {"status": "200"}, "results": [{"docID": "A"}, {"docID": "A"}]}])
def test_the_page_of_another_day_or_of_no_day_is_asked_for_again_and_not_kept(tmp_path, pauses, page):
    """What stands in the cache is never asked for again, so a wrong list would hide a day's reports for good."""
    right = {"metadata": {"status": "200", "parameter": {"date": "2026-06-01", "type": "2"}, "resultset": {"count": 1}}, "results": [{"docID": "A"}]}
    c = client(tmp_path, Response(page), Response(right))
    c.today = dt.date(2026, 7, 1)
    assert c.documents(DAY) == [{"docID": "A"}] and c.s.calls == 2
    assert client(tmp_path).documents(DAY) == [{"docID": "A"}]


MANY = {"StatusCode": 429, "message": "Too Many Requests"}      # EDINET's specification: a page with status 200


@pytest.mark.parametrize("many", [Response(MANY), Response(status=429)])
def test_too_many_requests_costs_five_minutes_and_the_second_ends_the_asking(tmp_path, pauses, many):
    c = client(tmp_path, many, GOOD, many, GOOD)
    c.min_interval = 1.0
    assert c.documents(DAY) == [{"docID": "A"}] and c.s.calls == 2
    assert [p for p in pauses if p > 5] == [ed.COOL_DOWN] and c.min_interval == 2.0
    for day in (2, 3, 4):       # the second one ends it, and nothing is asked after that
        with pytest.raises(ed.EdinetError, match="429"):
            c.documents(dt.date(2026, 6, day))
    assert c.s.calls == 3 and [p for p in pauses if p > 5] == [ed.COOL_DOWN]


def test_a_server_that_wants_hours_is_left_alone(tmp_path, pauses):
    c = client(tmp_path, Response(MANY, headers={"Retry-After": "86400"}), GOOD)
    for _ in range(2):
        with pytest.raises(ed.EdinetError, match="429"):
            c.documents(DAY)
    assert c.s.calls == 1 and not [p for p in pauses if p > 5]


@pytest.mark.parametrize("no", [Response(status=401), Response({"StatusCode": 401, "message": "bad key " + KEY})])
def test_a_clear_no_is_not_asked_again_and_the_key_stays_secret(tmp_path, pauses, no):
    c = client(tmp_path, no)
    with pytest.raises(ed.EdinetError) as e:
        c.documents(DAY)
    assert c.s.calls == 1 and not pauses
    assert KEY not in str(e.value) and ed.quote(KEY, safe="") not in str(e.value)


def test_the_key_is_redacted_from_a_url_in_an_exception(tmp_path, pauses):
    url = f"https://x/?type=5&Subscription-Key={ed.quote(KEY, safe='')}&y=1"
    c = client(tmp_path, *[ed.requests.ConnectionError(url)] * 3)
    with pytest.raises(ed.EdinetError) as e:
        c.documents(DAY)
    assert "TOP" not in str(e.value) and "&y=1" in str(e.value)


def test_a_broken_zip_is_neither_used_nor_cached(tmp_path, pauses):
    good = zip_of(BASE)
    c = client(tmp_path, Response(content=good[:len(good) // 2]), Response(content=good))
    assert c.csv_zip("S1") == good
    path = tmp_path / "docs" / "S1.zip"
    path.write_bytes(b"rubbish")                  # a damaged cache heals itself
    c.s = Script(Response(content=good))
    assert c.csv_zip("S1") == good and path.read_bytes() == good


# -- prices -----------------------------------------------------------------------
def test_todays_row_counts_only_after_the_close():
    rows = [(dt.date(2027, 1, 4), 11.0, 9.0, 10.0), (dt.date(2027, 1, 5), 12.0, 9.0, 11.0)]
    during = dt.datetime(2027, 1, 5, 2, 17, tzinfo=dt.timezone.utc)      # 11:17 in Tokyo, when the job runs
    assert px.closed_days(rows, during) == rows[:1]
    assert px.closed_days(rows, during + dt.timedelta(hours=5)) == rows


def test_a_quote_without_splits_keeps_the_ones_we_know():
    last = {"1111": {"price": 1, "price_date": "2027-01-01", "splits": [["2026-10-01", 4.0]]},
            "2222": {"price": 2, "price_date": "2026-10-01"}}
    q = px.carry_over({"1111": {"price": 3, "price_date": "2027-01-04"}}, last, ["1111", "2222"], dt.date(2027, 1, 5))
    assert q["1111"]["price"] == 3 and q["1111"]["splits"] == [["2026-10-01", 4.0]] and q["1111"]["splits_unknown"]
    assert "2222" not in q                      # three months old: no price rather than that one


# -- the gate ----------------------------------------------------------------------
def test_accept_wants_a_reason():
    assert gate.parse_accept(["7203: spin-off"]) == {"7203": "spin-off"}
    assert gate.parse_accept(["7203: spin-off; 9432: merger;"]) == {"7203": "spin-off", "9432": "merger"}
    for vague in ("7203", "7203:", "7203: spin-off; 9432"):
        with pytest.raises(ValueError):
            gate.parse_accept([vague])


def test_a_problem_of_the_whole_file_cannot_be_accepted():
    f = [gate.Finding("stop", "", "no price for 20 of 24 companies"), gate.Finding("stop", "7203", "lost cash")]
    assert gate.stops(f, {"7203": "x"}) == f[:1]


def test_validate_notices_numbers_that_do_not_add_up(world):
    assert world.run() == 0
    comps = world.comps()
    assert gate.validate(comps, ["1111"]) == []
    for block, key, value in [("market", "enterprise_value", 1.0), ("market", "market_cap", 5.0),
                              ("financials", "ebitda", 1.0), ("financials", "revenue", -1.0),
                              ("financials", "cash", float("nan")), ("market", "price", 1e9)]:
        bad = json.loads(json.dumps(comps))
        bad["companies"]["1111"][block][key] = value
        assert gate.validate(bad, ["1111"]), (block, key)
    assert gate.validate({"companies": {}}, ["1111"])


def test_the_workflow_page_gets_a_summary(world, tmp_path, monkeypatch):
    page = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(page))
    world.universe("1111", "3333")
    assert world.run() == 0
    text = page.read_text()
    assert "ok: 1" in text and "not_fetched: 1 (3333)" in text


def test_a_stopped_run_says_what_to_type(world, tmp_path, monkeypatch):
    assert world.run() == 0
    page = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(page))
    world.file("1111", "S2", world.today.isoformat(),
               {**BASE, ("jppfs_cor:NetSales", "CurrentYearDuration"): 5_000}, "2027-03-31")
    assert world.run() == 3
    text = page.read_text()
    assert "Nothing was published" in text and "`1111: your reason`" in text


def test_a_refused_key_is_named_on_the_page_without_showing_it(world, tmp_path, monkeypatch):
    page = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(page))
    world.get = lambda *a, **k: Response({"StatusCode": 401, "message": "invalid subscription key " + KEY})
    assert world.run() == 2
    assert "invalid subscription key ***" in page.read_text() and KEY not in page.read_text()


def test_an_edinet_that_lists_nothing_at_all_is_not_believed(world, capfd):
    """Otherwise every new company would count as searched for, and never be looked for again."""
    hidden, world.days = world.days, {}
    assert world.run() == 2
    assert set(world.files()) == {"universe.json"}
    assert "can't be right" in capfd.readouterr().err
    world.days = hidden                          # and the empty lists were not cached
    assert world.run() == 0 and world.comps()["companies"]["1111"]["status"] == "ok"
