"""New reports beside the frozen panels, never in them (pipeline/extend.py).

A small world made of real kept reports of three companies: "the freeze" holds all but the newest documents,
and those arrive later, as a refresh would bring them. Whatever then goes wrong, the frozen folder must not move."""
import datetime as dt
import gzip
import hashlib
import io
import json
import shutil
import zipfile
from pathlib import Path

import pytest

from pipeline import archive as ar
from pipeline import extend as ex
from pipeline import facts as fs
from pipeline import inyear as iy
from pipeline import panel as pn

DATA = Path(__file__).resolve().parents[1] / "data"
CODES = ("2914", "3141", "7203")
LATER = "2026-01-01"            # documents filed from this day on are "new"


def files(root):
    return {str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def bring(scratch, part, docs):
    """What pipeline.archive does with a report it fetched."""
    index = fs.read_json(scratch / part / "filings.json")
    for doc, rec in docs.items():
        shutil.copyfile(DATA / part / "filings" / f"{doc}.tsv.gz", scratch / part / "filings" / f"{doc}.tsv.gz")
        index["filings"][doc] = rec
    index["scanned"] = [["2016-12-25", "2026-12-31"]]
    fs.write_json(scratch / part / "filings.json", index, sort_keys=True)


@pytest.fixture(scope="module")
def made(tmp_path_factory):
    data, new = tmp_path_factory.mktemp("made") / "data", {}
    data.mkdir()
    for name in ("universe.json", "universe_consumer.json"):
        shutil.copyfile(DATA / name, data / name)
    universe = ar.wide_universe(data)
    for part in ex.PARTS:
        index = json.loads((DATA / part / "filings.json").read_text(encoding="utf-8"))
        ours = {d: r for d, r in index["filings"].items() if r["code"] in CODES}
        new[part] = {d: r for d, r in ours.items() if r["filing_date"] >= LATER}
        (data / part / "filings").mkdir(parents=True)
        index["filings"] = {d: r for d, r in ours.items() if d not in new[part]}
        index["scanned"] = [["2016-12-25", "2025-12-31"]]
        for doc in index["filings"]:
            shutil.copyfile(DATA / part / "filings" / f"{doc}.tsv.gz", data / part / "filings" / f"{doc}.tsv.gz")
        fs.write_json(data / part / "filings.json", index, sort_keys=True)
        archive = ex._archive(part, data / part)
        rows = ex._rows(part, archive, pn.read_csv(data / "history/facts.csv") if part == "inyear" else [])
        text = pn.render(rows, universe, archive.filers(), synthetic=False, generated_at="then") if part == "history" else \
            iy.render(rows, universe, {}, synthetic=False, generated_at="then")
        pn.write(text, data / part)
    assert all(new.values())
    return data, new


@pytest.fixture
def world(made, tmp_path):
    return shutil.copytree(made[0], tmp_path / "data"), made[1], tmp_path / "scratch"


def refresh(world, docs=None):
    data, new, scratch = world
    shutil.rmtree(scratch, ignore_errors=True)
    ex.prepare(scratch, data)
    for part in ex.PARTS:
        bring(scratch, part, (docs or new)[part])
        ex.take(scratch, part, data, stamp="2027-01-10T00:00:00Z")


def test_with_nothing_new_the_whole_is_the_frozen_panel(world, tmp_path):
    data = world[0]
    for part in ex.PARTS:
        assert pn.to_csv(ex.facts(part, data), ex._columns(part)) == (data / part / "facts.csv").read_text(encoding="utf-8")
    ex.write_whole(tmp_path / "whole", data)
    for part in ex.PARTS:
        assert files(tmp_path / "whole" / part) == {n: b for n, b in files(data / part).items() if not n.startswith("filings/")}
    assert ex.check(data) == []


def test_new_reports_extend_the_panel_and_change_no_frozen_byte(world, tmp_path):
    data, new, _ = world
    before = {part: files(data / part) for part in ex.PARTS}
    refresh(world)
    assert {part: files(data / part) for part in ex.PARTS} == before
    assert ex.check(data) == []
    ex.write_whole(tmp_path / "whole", data)
    for part in ex.PARTS:
        frozen = ex._read(part, data / part / "facts.csv")
        whole = ex.facts(part, data)
        text = lambda rows: pn.to_csv(rows, ex._columns(part)).splitlines()[1:]      # noqa: B023, E731
        assert set(text(frozen)) <= set(text(whole))
        docs = {r["doc_id"] for r in whole} - {r["doc_id"] for r in frozen}
        assert docs == set(new[part]) | (set(new["history"]) if part == "inyear" else set())
        # the rows of the new documents are the ones a rebuild over everything gives, marks included
        both = ex._Both(ex._archive(part, data / part), ex._archive(part, data / "live" / part))
        again = [r for r in ex._rows(part, both, ex.annual_facts(data)) if r["doc_id"] in docs]
        assert sorted(text(again)) == sorted(text([r for r in whole if r["doc_id"] in docs]))
        assert pn.read_csv(tmp_path / "whole" / part / "facts.csv") if part == "history" else iy.read_csv(tmp_path / "whole" / part / "facts.csv")
        manifest = json.loads((tmp_path / "whole" / part / "manifest.json").read_text(encoding="utf-8"))
        assert manifest["generated_at"] == "2027-01-10T00:00:00Z"       # Part R's script reads this day


def test_what_was_known_on_an_old_day_does_not_change(world):
    data = world[0]
    before = pn.as_of(ex.annual_facts(data), "2025-12-31")
    refresh(world)
    assert pn.as_of(ex.annual_facts(data), "2025-12-31") == before


def test_a_second_refresh_keeps_what_the_first_brought(world):
    data, new, _ = world
    first = {part: dict(list(docs.items())[:1]) for part, docs in new.items()}
    refresh(world, first)
    assert set(ex.held(fs.read_json(data / "live/history/filings.json"))) == set(first["history"])
    refresh(world)
    for part in ex.PARTS:
        assert set(ex.held(fs.read_json(data / "live" / part / "filings.json"))) == set(new[part])
    assert ex.check(data) == []


def test_one_part_can_be_renewed_without_the_other(world):
    data, new, scratch = world
    ex.prepare(scratch, data)
    bring(scratch, "history", new["history"])
    ex.take(scratch, "history", data)
    assert ex.check(data) == []
    assert {r["doc_id"] for r in ex.inyear_facts(data)} >= set(new["history"])


@pytest.mark.parametrize("fault", ["a frozen report changed", "a frozen report gone", "one from last month gone"])
def test_a_scratch_copy_that_lost_something_is_refused_and_nothing_moves(world, fault):
    data, new, scratch = world
    refresh(world)
    before = files(data)
    shutil.rmtree(scratch)
    ex.prepare(scratch, data)
    index = fs.read_json(scratch / "history/filings.json")
    doc = min(new["history"] if "last month" in fault else ex.held(fs.read_json(data / "history/filings.json")))
    if "changed" in fault:
        index["filings"][doc]["sha256"] = "0" * 64
    else:
        del index["filings"][doc]
    fs.write_json(scratch / "history/filings.json", index)
    with pytest.raises(ValueError, match="missing or changed|taken earlier"):
        ex.take(scratch, "history", data)
    assert files(data) == before
    assert not [p for p in (data / "live").iterdir() if p.name.startswith(".")]     # and no half-built folder stays


def test_the_scratch_copy_never_leads_back_to_a_frozen_file(world):
    """pipeline.archive replaces a kept report (write to a new file, rename); through a link that must not reach data/."""
    data, _, scratch = world
    ex.prepare(scratch, data)
    before = files(data)
    archive = ar.Archive(scratch / "history")
    doc = min(archive.index["filings"])
    archive.put(doc, archive.facts(doc)[:50])
    archive.save()
    assert files(data) == before


def test_the_check_sees_every_kind_of_damage(world):
    data, new, _ = world
    refresh(world)
    live, doc = data / "live/history", min(world[1]["history"])
    good = files(data)

    def spoil(path, content):
        path.write_bytes(content)
        found = ex.check(data)
        path.write_bytes(good[str(path.relative_to(data))])
        return " ".join(found)
    table = (live / "facts.csv").read_bytes()
    assert "manifest vouches" in spoil(live / "facts.csv", table.replace(b"revenue", b"revenew", 1))
    assert "cannot be read" in spoil(live / "filings" / f"{doc}.tsv.gz", gzip.compress(b"other"))
    manifest = json.loads((live / "manifest.json").read_text(encoding="utf-8"))
    other = {**manifest, "extends": {"facts_sha256": hashlib.sha256(b"x").hexdigest()}}
    assert "extend another" in spoil(live / "manifest.json", json.dumps(other).encode())
    frozen = json.loads((data / "history/filings.json").read_text(encoding="utf-8"))["filings"]
    index = json.loads((live / "filings.json").read_text(encoding="utf-8"))
    index["filings"].update(dict([next(iter(frozen.items()))]))
    assert "stand among the new" in spoil(live / "filings.json", json.dumps(index).encode())
    # a row changed together with its checksum: only the rebuild can see it
    bad = table.replace(b",revenue,", b",net_sales,", 1)
    (live / "facts.csv").write_bytes(bad)
    vouched = {**manifest, "files": {"facts.csv": hashlib.sha256(bad).hexdigest()}}
    assert "not what its reports give" in spoil(live / "manifest.json", json.dumps(vouched).encode())
    (live / "facts.csv").write_bytes(table)
    first = (data / "history/facts.csv").read_bytes()
    assert "frozen data/history/facts.csv" in spoil(data / "history/facts.csv", first.replace(b",revenue,", b",net_sales,", 1))
    assert ex.check(data) == []


# -- finding what was filed since the freeze -----------------------------------
class Edinet:
    """EDINET as pipeline.edinet.Edinet answers, from kept reports. `spoil` changes a list entry; a report in `gone` has no download."""
    key = "k"

    def __init__(self, new, today, cache, part="history", spoil=lambda entry: entry, gone=()):
        self.today, self.cache, self.part, self.gone, self.asked = today, cache, part, set(gone), []
        self.days = {}
        for rec in new.values():
            entry = {"docID": rec["doc_id"], "secCode": rec["code"] + "0", "docTypeCode": rec["doc_type"], "edinetCode": rec["edinet_code"],
                     "filerName": rec["filer_name"], "submitDateTime": rec["filing_date"] + " 15:00", "periodEnd": rec["period_end"],
                     "csvFlag": "1", "withdrawalStatus": "0"}
            self.days.setdefault(rec["filing_date"], []).append(spoil(entry))

    def documents(self, day):
        self.asked.append(day)
        return [*self.days.get(day.isoformat(), []), {"docID": "S1OTHER", "secCode": None, "docTypeCode": "350"}]

    def csv_zip(self, doc):
        if doc in self.gone:
            raise RuntimeError("HTTP 404")
        archive = ar.Archive(DATA / self.part)
        lines = ["要素ID\t項目名\tコンテキストID\t相対年度\t連結・個別\t期間・時点\tユニットID\t単位\t値"]
        lines += ["\t".join((f.element, f.label, f.context, "", "", "", "", f.unit, f.raw)) for f in archive.facts(doc)]
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("XBRL_TO_CSV/jpcrp-kept.csv", ("\n".join(lines) + "\n").encode("utf-16"))
        return buf.getvalue()


def look(world, client, part="history"):
    data, _, scratch = world
    shutil.rmtree(scratch, ignore_errors=True)
    ex.prepare(scratch, data)
    ex.fetch(client, scratch, part, data, log=lambda *_: None)
    return ex.take(scratch, part, data, stamp="2027-01-10T00:00:00Z")


def test_a_report_listed_without_a_securities_code_is_found_by_its_filer(world, tmp_path):
    """FamilyMart after it left the market: EDINET lists the report with no code, and a search by code cannot see it.
    A locked company that is taken over would have been called 'no report by the closing day' although it filed."""
    data, new, _ = world
    client = Edinet(new["history"], dt.date(2026, 12, 30), tmp_path / "cache", spoil=lambda e: {**e, "secCode": None})
    look(world, client)
    assert set(ex.held(fs.read_json(data / "live/history/filings.json"))) == set(new["history"])


@pytest.mark.parametrize("part", ex.PARTS)
def test_the_search_goes_back_to_the_freeze_however_long_ago_that_was(world, tmp_path, part):
    """The key came late, or nobody pressed the button for more than a year: no day since the freeze may be skipped."""
    data, new, _ = world
    client = Edinet(new[part], dt.date(2027, 6, 1), tmp_path / "cache", part)
    look(world, client, part)
    index = fs.read_json(data / "live" / part / "filings.json")
    assert set(ex.held(index)) == set(new[part])
    assert index["scanned"][-1][0] <= "2026-01-01" and index["scanned"][-1][1] == "2027-05-29"     # one stretch, without a hole


def scan_end(data):
    """The last day up to which the lists were read without a hole, as arena.score works it out: this closes a fiscal year."""
    until = dt.date.fromisoformat(fs.read_json(data / "history/filings.json")["scanned"][-1][1])
    for first, last in fs.read_json(data / "live/history/filings.json")["scanned"]:
        if dt.date.fromisoformat(first) <= until + dt.timedelta(days=1):
            until = max(until, dt.date.fromisoformat(last))
    return until.isoformat()


@pytest.mark.parametrize("why", ["the download fails", "listed before its CSV is there"])
def test_a_year_cannot_close_over_a_report_that_is_listed_and_not_read(world, tmp_path, why):
    """Otherwise the record would say 'no report by the closing day' of a company that filed in time, and change its
    mind once the download works. The days before the report count as read, that day and the later ones do not."""
    data, new, _ = world
    first = min(new["history"].values(), key=lambda r: r["filing_date"])            # filed on 23 March 2026
    spoil = (lambda e: {**e, "csvFlag": "0"}) if "listed" in why else (lambda e: e)
    for month in range(6, 12):              # more often than pipeline.archive tries by itself
        client = Edinet(new["history"], dt.date(2026, month, 15), tmp_path / "cache", spoil=spoil, gone=[first["doc_id"]])
        manifest = look(world, client)
        assert first["doc_id"] in manifest["listed_but_not_read"]
        assert scan_end(data) == "2026-03-22"
        assert ex.check(data) == []
    look(world, Edinet(new["history"], dt.date(2026, 12, 15), tmp_path / "cache"))
    assert first["doc_id"] in ex.held(fs.read_json(data / "live/history/filings.json"))
    assert scan_end(data) == "2026-12-12"


def test_a_kept_list_that_said_there_is_no_csv_is_asked_for_again(world, tmp_path):
    """edinet.py keeps the lists of past days on disk, and GitHub's cache carries them from run to run."""
    data, new, _ = world
    first = min(new["history"].values(), key=lambda r: r["filing_date"])
    look(world, Edinet(new["history"], dt.date(2026, 6, 15), tmp_path / "cache", spoil=lambda e: {**e, "csvFlag": "0"}))
    kept = tmp_path / "cache/lists" / f"{first['filing_date']}.json"
    kept.parent.mkdir(parents=True)
    kept.write_text("[]")
    look(world, Edinet(new["history"], dt.date(2026, 7, 15), tmp_path / "cache"))
    assert not kept.exists() and first["doc_id"] in ex.held(fs.read_json(data / "live/history/filings.json"))


def test_a_working_day_with_an_empty_list_is_asked_again(world, tmp_path):
    """A holiday, or a fault on EDINET's side: edinet.py cannot tell, and says so. Read once as empty, a fault would hide its reports for good."""
    data, new, _ = world
    client = Edinet(new["history"], dt.date(2026, 7, 15), tmp_path / "cache")
    day = dt.date(2026, 6, 10)              # Toyota's report
    faulty = client.documents
    client.documents = lambda d: [] if d == day else faulty(d)
    look(world, client)
    assert "S100Y8NY" not in fs.read_json(data / "live/history/filings.json")["filings"]
    client = Edinet(new["history"], dt.date(2026, 8, 15), tmp_path / "cache")
    look(world, client)
    assert "S100Y8NY" in ex.held(fs.read_json(data / "live/history/filings.json"))
    assert len(client.asked) < 60           # that day and the new ones, not the whole window again
