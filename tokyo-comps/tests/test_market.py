"""market/: census, split, fetch, seal, checks. Invented companies and a stand-in server (market/rehearse.py)."""
import contextlib
import datetime as dt
import functools
import gzip
import io
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from market import census as ce, fetch as fe, gates, industries as ind, pairs, panel as mp, rehearse as rh, seal, split, store
from market.polite import COOL_DOWN, REST, Stop
from pipeline import archive as ar, edinet as ed, inyear as iy, panel as pn, parse as ps, synthetic as sy

ROOT = Path(__file__).resolve().parents[1]
NEVER = float("inf")
quiet = lambda *a, **k: None  # noqa: E731


@pytest.fixture(scope="module")
def world():
    return sy.generate()


@pytest.fixture(scope="module")
def held(world, tmp_path_factory):
    """A census without a fault, and its reports."""
    work = tmp_path_factory.mktemp("census")
    clock = rh.Clock()
    server = rh.Server(world, clock)
    assert ce.ask(rh.client(server, world["today"]), ce.Days(work), NEVER, clock, quiet) == (0, "")
    ce.build(ce.Days(work), work / "out", world["today"])
    return work, server, fe.read_reports(work / "out" / "reports.csv.gz")


# -- the client -----------------------------------------------------------------
def one_day(world, faults, key=rh.KEY):
    clock = rh.Clock()
    server = rh.Server(world, clock, faults)
    return rh.client(server, world["today"], key), server, clock


def test_it_rests_after_every_answer(world):
    client, server, _ = one_day(world, {})
    for i in range(5):
        client.lists(dt.date(2020, 6, 1) + dt.timedelta(days=i))
    times = [t for t, _ in server.asked]
    assert min(b - a for a, b in zip(times, times[1:])) >= REST


def test_the_first_429_costs_five_minutes_and_doubles_the_rest_and_the_second_ends_the_run(world):
    client, server, _ = one_day(world, {1: rh.too_many, 5: rh.too_many})
    client.lists(dt.date(2020, 6, 1))
    assert server.asked[1][0] - server.asked[0][0] >= COOL_DOWN
    client.lists(dt.date(2020, 6, 2))
    assert server.asked[2][0] - server.asked[1][0] >= 2 * REST
    client.lists(dt.date(2020, 6, 3))
    with pytest.raises(Stop, match="429"):
        client.lists(dt.date(2020, 6, 4))
    assert len(server.asked) == 5


def test_a_refused_key_ends_the_run_with_one_question_and_is_not_repeated(world):
    client, server, _ = one_day(world, {}, key="wrong-key-value")
    with pytest.raises(Stop) as e:
        client.lists(dt.date(2020, 6, 1))
    assert client.asked == 1 and "wrong-key-value" not in str(e.value)


def test_five_requests_in_a_row_that_never_come_right_end_the_run(world):
    client, server, _ = one_day(world, {n: rh.broken for n in range(1, 100)})
    said = []
    with pytest.raises(Stop, match="in a row"):
        for i in range(9):
            try:
                client.lists(dt.date(2020, 6, 1) + dt.timedelta(days=i))
            except Stop:
                raise
            except Exception as e:
                said.append(str(e))
    assert len(said) == 4 and client.asked == 15


def test_a_shut_door_ends_the_run_and_five_clear_noes_in_a_row_too(world):
    client, _, _ = one_day(world, {1: lambda _: rh.Answer(b"", 403)})
    with pytest.raises(Stop, match="403"):
        client.lists(dt.date(2020, 6, 1))
    assert client.asked == 1
    client, _, _ = one_day(world, {n: lambda _: rh.page(404, "Not Found") for n in range(1, 99)})
    with pytest.raises(Stop, match="in a row"):
        for i in range(9):
            with contextlib.suppress(ed.EdinetError):
                client.lists(dt.date(2020, 6, 1) + dt.timedelta(days=i))
    assert client.asked == 5


def test_the_key_is_struck_out_of_a_dropped_line(world):
    client, _, _ = one_day(world, {n: rh.dropped for n in range(1, 9)})
    with pytest.raises(Exception) as e:
        client.lists(dt.date(2020, 6, 1))
    assert rh.KEY not in str(e.value) and "***" in str(e.value)


# -- the census -----------------------------------------------------------------
def test_every_day_once_and_the_oldest_first(world, held):
    _, server, _ = held
    asked = [what for _, what in server.asked]
    assert asked == sorted(set(asked)) and asked[0] == "2016-12-01" and asked[-1] == "2026-11-30"


def test_a_census_killed_twice_is_the_census_that_was_not(world, held, tmp_path):
    work, _, _ = held
    clock = rh.Clock()
    server = rh.Server(world, clock, {40: rh.too_many, 90: rh.broken, 300: rh.dropped})
    for minutes in (30, 60):
        left, why = ce.ask(rh.client(server, world["today"]), ce.Days(tmp_path), clock() + minutes * 60, clock, quiet)
        assert left and why == "time budget reached"
        assert ce.build(ce.Days(tmp_path), tmp_path / "part", world["today"])["days_missing"] > 1000
        half = next((tmp_path / "days").glob("*/*.gz"))
    half.write_bytes(half.read_bytes()[:20])          # a file cut short by a dying machine
    assert ce.ask(rh.client(server, world["today"]), ce.Days(tmp_path), NEVER, clock, quiet) == (0, "")
    ce.build(ce.Days(tmp_path), tmp_path / "out", world["today"])
    assert json.loads((tmp_path / "out" / "census.json").read_text())["days_missing"] == 0
    for name in ("reports.csv.gz", "filers.csv", "census.json"):
        assert (tmp_path / "out" / name).read_bytes() == (work / "out" / name).read_bytes(), name


def test_the_whole_rehearsal_comes_out_as_it_must(world, tmp_path):
    assert rh.expect(tmp_path, world, quiet) == []


def test_filers_that_may_be_one_business_are_linked():
    row = lambda code, sec, name: {"edinet_code": code, "sec_code": sec, "filer_name": name}  # noqa: E731
    got = ce.links([row("E1", "12340", "株式会社れい"), row("E2", "56780", "れいホールディングス株式会社"), row("E3", "12340", "別の会社"),
                    row("E4", "", "ひとり株式会社"), row("E5", "99990", "よそ")])
    assert got == {"E1": {"E2", "E3"}, "E2": {"E1"}, "E3": {"E1"}}


def test_a_day_that_never_answers_does_not_keep_the_others_waiting(world, tmp_path, monkeypatch):
    """At the edge of the ten years it is forgiven, in the middle it is missing (found by a reviewer)."""
    monkeypatch.setattr(ce, "YEARS", 1)     # one year shows it as well as ten
    for bad, missing in (("2025-12-01", 0), ("2026-06-01", 1)):
        clock = rh.Clock()
        server = rh.Server(world, clock)
        get = server.get
        server.get = lambda url, params, timeout, get=get, bad=bad: rh.page(404, "Not Found") if params.get("date") == bad else get(url, params, timeout)
        days = ce.Days(tmp_path / bad)
        assert ce.ask(rh.client(server, world["today"]), days, NEVER, clock, quiet) == (1, "")
        assert ce.build(days, tmp_path / bad / "out", world["today"])["days_missing"] == missing


def test_a_report_without_a_securities_code_belongs_to_a_filer_that_had_one(tmp_path):
    base = {"ordinanceCode": "010", "docTypeCode": "120", "csvFlag": "1", "withdrawalStatus": "0", "docDescription": "有価証券報告書"}
    entries = [{**base, "docID": "A1", "edinetCode": "E1", "secCode": None}, {**base, "docID": "A2", "edinetCode": "E1", "secCode": "12340"},
               {**base, "docID": "B1", "edinetCode": "E2", "secCode": None},                              # never listed
               {**base, "docID": "C1", "edinetCode": "E3", "secCode": "89510", "ordinanceCode": "030"},   # a REIT
               {**base, "docID": "D1", "edinetCode": "E4", "secCode": "55550", "withdrawalStatus": "1"},
               {**base, "docID": "A2", "edinetCode": "E1", "secCode": "12340"}]
    days = ce.Days(tmp_path)
    days.write(dt.date(2020, 1, 6), {**ce.extract(dt.date(2020, 1, 6), entries), "asked_on": "2026-12-27"})
    assert [r["doc_id"] for r in ce.reports(days)] == ["A1", "A2"]


@pytest.mark.parametrize("doc_type, said, kind", [
    ("140", "四半期報告書-第64期第3四半期(2016/08/21-2016/11/20)", "other_quarters"), ("140", "四半期報告書－第56期第２四半期", "half"),
    ("140", "四半期報告書", "quarter_unknown"), ("160", "半期報告書-第114期", "half"), ("120", "有価証券報告書", "annual"),
    ("150", "訂正四半期報告書-第83期第2四半期", "amendments")])
def test_what_the_list_says_a_report_is(doc_type, said, kind):
    assert ce.kind({"doc_type": doc_type, "description": said}) == kind


def test_the_writing_job_takes_what_the_asking_job_hands_over(held):
    """The two do not share code (the writing job runs no package), so here they meet."""
    sys.path.insert(0, str(ROOT.parent / "tools"))
    try:
        import market_take as mt
    finally:
        sys.path.pop(0)
    assert set(mt.look(held[0] / "out")) == {"reports.csv.gz", "filers.csv", "census.json"}
    assert (mt.REPORTS, mt.FILERS) == (ce.COLUMNS, ce.FILER_COLUMNS)


# -- the split --------------------------------------------------------------------
def test_the_split_is_fixed_for_good():
    """If this fails, somebody changed the text or the shares after the split was public."""
    assert [split.group(f"E{n:05d}") for n in range(1, 13)] == FIXED
    n = [split.group(f"X{i}") for i in range(20000)]
    assert abs(n.count("reader") / 20000 - 0.1) < 0.01 and abs(n.count("sealed") / 20000 - 0.5) < 0.015
    assert len(split.known_filers()) == 136 and split.group("E02144") == "known"


FIXED = ["sealed", "sealed", "reader", "sealed", "sealed", "workshop", "reader", "sealed", "sealed", "sealed", "sealed", "sealed"]


# -- the fetch ------------------------------------------------------------------------
def lines(folder: Path, sealed=False) -> list[str]:
    out = []
    for p in sorted(folder.glob("*.sealed" if sealed else "*.lines.gz")):
        data = p.read_bytes()
        out += gzip.decompress(seal._unwrap(data) if sealed else data).decode().split("\n")[1:-1]
    return sorted(out)


def test_a_fetch_that_dies_again_and_again_ends_with_the_same_lines(world, held, tmp_path):
    rows = fe.wanted(held[2], "reader")
    whole, broken = fe.Parts(tmp_path / "a", "reader"), fe.Parts(tmp_path / "b", "reader")
    clock = rh.Clock()
    assert fe.run(rh.client(rh.Server(world, clock), world["today"]), rows, whole, NEVER, 50, clock, quiet) == (0, "")
    clock = rh.Clock()
    server = rh.Server(world, clock, {3: rh.cut, 20: rh.dropped, 60: rh.broken})
    get, calls = server.get, []

    def dying(*a, **k):
        calls.append(1)
        if len(calls) in (70, 133):
            raise KeyboardInterrupt         # the machine goes away in the middle of a part
        return get(*a, **k)
    server.get = dying
    for _ in range(9):
        try:
            left, why = fe.run(rh.client(server, world["today"]), rows, broken, clock() + 200, 50, clock, quiet)
        except KeyboardInterrupt:
            continue
        if not left:
            break
    assert (left, why) == (0, "") and lines(whole.root) == lines(broken.root) and len(lines(whole.root)) > 5000
    assert len({r["doc_id"] for r in rows}) == len(broken.reports()) and not broken.damaged()
    # nothing held was asked for twice: at most two parts of 50 were lost, and three answers came broken
    assert len(server.asked) <= len(rows) + 2 * 50 + 3


def test_the_kept_lines_are_what_the_old_archive_keeps(world, held, tmp_path):
    rows = [r for r in fe.wanted(held[2], "reader")][:30]
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "reader")
    fe.run(rh.client(rh.Server(world, clock), world["today"]), rows, parts, NEVER, 50, clock, quiet)
    zips = rh.with_ordinary_income(world)
    want = sorted(x for r in rows for x in fe.as_lines(r["doc_id"], [
        f for f in ps.read_zip(zips[r["doc_id"]]) if (ar.keep if r["doc_type"] in fe.ANNUAL else iy.keep)(f)]))
    assert lines(parts.root) == want


def test_a_sealed_group_shows_no_figure_anywhere_but_in_the_seal(world, held, tmp_path, capsys):
    rows = fe.wanted(held[2], "sealed")[:80]
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "sealed")
    fe.run(rh.client(rh.Server(world, clock, {7: rh.cut, 11: rh.cut, 12: rh.cut, 13: rh.cut}), world["today"]), rows, parts, NEVER, 25, clock)
    fe.write_atomic(parts.root / "summary.json", json.dumps(fe.summary(parts)))
    figures = {v for x in lines(parts.root, sealed=True) if re.fullmatch(r"-?\d{5,}", v := x.split("\t")[4])}
    assert len(figures) > 1000
    shown = capsys.readouterr().out + "".join(p.read_text() for p in parts.root.glob("*.json"))
    # listing days, checksums and document numbers are not figures
    words = set(re.findall(r"-?\d{5,}", re.sub(r'"(zip_)?sha256": "[0-9a-f]+"|"[^"]*\.sealed": "[0-9a-f]+"|"doc_id": "\w+"|"(zip_)?bytes": \d+', "", shown)))
    assert not figures & words
    for p in parts.root.glob("*.sealed"):
        with pytest.raises(gzip.BadGzipFile):
            gzip.decompress(p.read_bytes())
        assert b"jppfs_cor" not in p.read_bytes()


def test_a_reader_that_chokes_says_the_kind_of_trouble_only(world, held, monkeypatch, tmp_path):
    def choke(*a):
        raise ValueError("sales of 123456789 yen")
    monkeypatch.setattr(pn, "filing_rows", choke)
    monkeypatch.setattr(iy, "filing_rows", choke)
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "sealed")
    fe.run(rh.client(rh.Server(world, clock), world["today"]), fe.wanted(held[2], "sealed")[:5], parts, NEVER, 25, clock, quiet)
    assert {(r["read"], r["why"]) for r in parts.reports().values()} == {("no", "ValueError")}
    assert "123456789" not in (parts.root / "00001.ledger.json").read_text()


def test_a_changed_part_is_seen(world, held, tmp_path):
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "reader")
    fe.run(rh.client(rh.Server(world, clock), world["today"]), fe.wanted(held[2], "reader")[:5], parts, NEVER, 25, clock, quiet)
    parts.lines_path(1).write_bytes(parts.lines_path(1).read_bytes() + b"x")
    assert parts.damaged() == ["00001.lines.gz"]


# -- the seal ----------------------------------------------------------------------------
@pytest.fixture
def sealed(tmp_path):
    folder = tmp_path / "work" / "parts" / "sealed"
    folder.mkdir(parents=True)
    (folder / "00001.sealed").write_bytes(seal.close(gzip.compress(b"doc_id\nX 1234567\n")))
    repo = tmp_path / "repo"
    repo.mkdir()
    git = lambda *a: subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *a], check=True, capture_output=True)  # noqa: E731
    git("init", "-q", "-b", "main")
    manifest = repo / "seal.json"
    manifest.write_text(json.dumps(seal.manifest(folder)))
    protocol = repo / "PROTOCOL.md"
    protocol.write_text(f"The seal: {seal.sha(manifest)}\n")
    git("add", ".")
    git("commit", "-qm", "protocol")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    go = lambda: seal.open_all(folder, manifest, protocol, tmp_path / "open", repo / "OPENED.json", repo)  # noqa: E731
    return go, folder, manifest, protocol, git, tmp_path / "open", repo


def test_the_seal_opens_once_for_a_public_protocol_that_names_it(sealed):
    go, _, _, _, _, out, repo = sealed
    assert go() == 1 and gzip.decompress((out / "00001.lines.gz").read_bytes()) == b"doc_id\nX 1234567\n"
    assert json.loads((repo / "OPENED.json").read_text())["parts"] == 1
    with pytest.raises(seal.Sealed, match="opened before"):
        go()


def test_the_seal_is_not_opened_without_the_test_it_is_for(sealed, capsys):
    _, folder, manifest, protocol, _, out, repo = sealed
    assert seal.main(["--open", "--work", str(folder.parents[1]), "--manifest", str(manifest)]) == 1
    assert "guidance.opening" in capsys.readouterr().err and not out.exists() and not (repo / "OPENED.json").exists()


@pytest.mark.parametrize("fault, says", [("edited", "not committed"), ("not pushed", "not public"), ("other seal", "does not name"), ("part changed", "not those of the manifest")])
def test_the_seal_stays_shut(sealed, fault, says):
    go, folder, manifest, protocol, git, out, _ = sealed
    if fault == "edited":
        protocol.write_text(protocol.read_text() + "one more word\n")
    elif fault == "not pushed":
        protocol.write_text(protocol.read_text() + "one more word\n")
        git("commit", "-qam", "later")
    elif fault == "other seal":
        manifest.write_text(manifest.read_text() + " ")
    else:
        (folder / "00001.sealed").write_bytes(seal.close(gzip.compress(b"other")))
    with pytest.raises(seal.Sealed, match=says):
        go()
    assert not out.exists()


# -- the checks, on real reports held here ---------------------------------------------------
def real(n: int):
    archive, cfg = ar.Archive(ROOT / "data" / "history"), ps.load_elements()
    for i, (code, facts, meta) in enumerate(archive.filings()):
        if i % n == 0:
            yield pn.filing_rows(code, facts, meta, cfg), facts, meta


def test_no_check_cries_wolf_and_planted_faults_are_seen():
    seen = {"JGAAP": [0, 0], "IFRS": [0, 0]}
    for rows, facts, meta in real(8):
        assert "fail" not in gates.check(rows, facts, meta).values(), meta["doc_id"]
        row = gates._stated(rows, "operating_income", "statement", 0)
        if row is None or row["standard"] not in seen:
            continue
        row["value"] *= 1.03
        seen[row["standard"]][0] += "fail" in gates.check(rows, facts, meta).values()
        seen[row["standard"]][1] += 1
    # Japanese GAAP: every one, by the sum down to ordinary income. IFRS has no such sum: nothing inside one
    # report shows it, which docs/MARKET.md says and next year's report has to show.
    assert seen["JGAAP"][0] == seen["JGAAP"][1] > 80 and seen["IFRS"][0] == 0


def test_a_report_filed_by_somebody_else_is_seen():
    rows, facts, meta = next(real(8))
    assert gates.check(rows, facts, {**meta, "edinet_code": "E99999"})["identity"] == "fail"


# -- the panels ---------------------------------------------------------------------------------
@functools.cache
def six_of_ours():
    """Read once: going through all 5,071 kept reports takes its time."""
    return [(code, facts, m) for archive in (ar.Archive(ROOT / "data" / "history"), iy.archive_of(ROOT / "data" / "inyear"))
            for code, facts, m in archive.filings() if code in {"6501", "7270", "3391", "2651", "2502", "2801"}]


def held_here(codes, tmp_path, group="known", change=lambda line: line):
    """Kept reports of ours, brought into the new parts, with their entries as a census would list them."""
    docs, census = [], []
    for code, facts, m in six_of_ours():
        if code in codes:
            docs.append((m["filing_date"], m["doc_id"], m, facts))
            census.append({"doc_id": m["doc_id"], "doc_type": m["doc_type"], "edinet_code": m["edinet_code"], "sec_code": code + "0",
                           "submitted": m["filing_date"], "listed_on": m["filing_date"], "period_start": m.get("period_start") or "",
                           "period_end": m.get("period_end") or ""})
    docs.sort(key=lambda d: d[:2])
    parts = fe.Parts(tmp_path / "work", group)
    for i in range(0, len(docs), 60):
        text, ledger = ["\t".join(fe.LINES)], []
        for day, doc, m, facts in docs[i:i + 60]:
            text += [change(line) for line in fe.as_lines(doc, facts)]
            ledger.append({"doc_id": doc, "edinet_code": m["edinet_code"], "doc_type": m["doc_type"], "listed_on": day, "status": "held"})
        parts.write(i // 60 + 1, "\n".join(text) + "\n", {}, ledger)
    return parts, census


def test_the_new_route_gives_the_frozen_panels_line_for_line(tmp_path):
    """Hitachi (a rule of its own), Subaru (the odd name for profit), Tsuruha (a short year), Lawson (left the market).
    Over all 136 it was done once, by hand, with the same end: 109,627 and 89,737 rows, none different."""
    codes = {"6501", "7270", "3391", "2651"}
    parts, census = held_here(codes, tmp_path)
    said = mp.build(parts, census, tmp_path / "out")
    assert said["companies"] == 4 and not said["unreadable"]
    for name, frozen in (("history", "history"), ("inyear", "inyear")):
        ours = gzip.decompress((tmp_path / "out" / f"{name}.csv.gz").read_bytes()).decode().split("\n")
        theirs = (ROOT / "data" / frozen / "facts.csv").read_text(encoding="utf-8").split("\n")
        assert ours[0] == theirs[0]
        assert sorted(ours[1:]) == sorted([x for x in theirs[1:] if x[:4] in codes] + [""])


def test_the_sealed_group_gives_one_count_and_it_is_the_true_one(tmp_path, monkeypatch, capsys):
    """Asahi, Kikkoman and Subaru stand in for sealed companies; one operating income under IFRS is made 3% wrong."""
    codes = {"2502", "2801", "7270"}
    wrong = []
    annual = {d for d, r in ar.Archive(ROOT / "data" / "history").index["filings"].items() if r["doc_type"] == "120"}

    def change(line):
        doc, element, context, unit, value = line.split("\t")
        if element == "jpigp_cor:OperatingProfitLossIFRS" and context == "CurrentYearDuration" and doc in annual and not wrong:
            wrong.append(doc)
            return "\t".join((doc, element, context, unit, str(round(int(value) * 1.03))))
        return line
    parts, census = held_here(codes, tmp_path / "sealed", "sealed", change)
    clean, _ = held_here(codes, tmp_path / "clean")
    with pytest.raises(seal.Sealed, match="fewer than"):
        pairs.count(parts, census)
    monkeypatch.setattr(pairs, "LEAST", 3)
    said = pairs.count(parts, census)
    true = mp.build(clean, census, tmp_path / "out")
    assert len(wrong) == 1 and (said["companies"], said["compared"], said["reports_not_read"]) == (3, true["next_year_compared"], 0)
    assert said["different"] == true["next_year_different"] + 1 and said["compared"] > 30
    assert set(said) == {"schema", "group", "companies", "reports_not_read", "compared", "different", "holds"}
    assert said["holds"] == (said["compared"] - said["different"] >= 0.97 * said["compared"])
    # a census of one company is a question about one company
    with pytest.raises(seal.Sealed, match="a part"):
        pairs.count(parts, [r for r in census if r["sec_code"] == "25020"])
    assert {p.name.split(".", 1)[1] for p in parts.root.iterdir()} == {"ledger.json", "sealed"}      # no scratch left behind
    assert capsys.readouterr() == ("", "")


def test_what_the_count_leaves_on_the_disk_cannot_be_read_by_accident(tmp_path):
    parts, census = held_here({"2502"}, tmp_path, "sealed")
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    assert next(mp.by_company(parts, census, scratch, counting=True))[1]
    left = b"".join(p.read_bytes() for p in scratch.iterdir())
    assert len(left) > 100_000 and b"jpcrp" not in left and b"CurrentYear" not in left
    with pytest.raises(seal.Sealed):
        next(mp.by_company(parts, census, scratch))


def test_a_count_that_fails_does_not_say_on_what(tmp_path, monkeypatch, capsys):
    parts, census = held_here({"2502"}, tmp_path, "sealed")

    def choke(*a):
        raise ValueError("sales of 123456789 yen")
    monkeypatch.setattr(pairs, "LEAST", 1)
    monkeypatch.setattr(pn, "build_facts", choke)
    said = pairs.count(parts, census)
    assert said["reports_not_read"] == len(census) and not said["holds"] and "123456789" not in json.dumps(said) + "".join(capsys.readouterr())


def test_a_bank_has_no_ordinary_profit_made_of_its_revenue():
    row = {"doc_id": "B1", "scope": "consolidated", "metric": "ordinary_income", "element": mp.ORDINARY_REVENUE}
    profit = {**row, "element": "jpcrp_cor:OrdinaryIncomeLossSummaryOfBusinessResults"}
    sales = {**row, "metric": "revenue", "element": "jpcrp_cor:NetSalesSummaryOfBusinessResults"}
    assert mp.drop_ordinary_revenue([row, profit]) == [profit]
    assert mp.drop_ordinary_revenue([row, sales]) == [row, sales]


def test_next_years_report_shows_a_wrong_profit_under_ifrs():
    """The fault no check inside one report can see (above)."""
    archive, cfg = ar.Archive(ROOT / "data" / "history"), ps.load_elements()
    filings = [(c, f, m) for c, f, m in archive.filings() if c == "2502"]      # Asahi
    rows = pn.build_facts(filings, cfg)
    compared, different = mp.next_year(rows)
    assert compared >= 14
    wrong = next(r for r in rows if r["metric"] == "operating_income" and r["rel_year"] == 0 and r["primary"] and r["doc_type"] == "120"
                 and r["fiscal_year_end"] == "2023-12-31")
    wrong["value"] *= 1.03
    assert mp.next_year(rows) == (compared, different + 1)


def test_nothing_reads_the_sealed_group(tmp_path):
    parts = fe.Parts(tmp_path, "sealed")
    with pytest.raises(seal.Sealed):
        mp.build(parts, [], tmp_path / "out")
    with pytest.raises(seal.Sealed):
        store.years(parts)


# -- industries --------------------------------------------------------------------------------------
def test_the_sectors_inside_an_industry_are_counted_not_drawn_by_hand(capsys):
    assert ind.main(["--check"]) == 0
    retail = ind.shares("小売業")
    assert set(retail) == {"daily_retail", "internet", "restaurants", "retail", "specialty_retail"} and abs(sum(retail.values()) - 1) < 1e-12
    assert ind.shares("医薬品") == {"pharma": 1.0} and ind.shares("建設業") == {} == ind.shares("no such industry")
    listed = [r for r in ind.read().values() if r["listed"] == "1"]
    assert len(listed) == 3818 and sum(r["industry"] in ind.FINANCE for r in listed) == 134
    assert split.known_filers() <= ind.read().keys()


def test_no_private_person_and_no_address_is_taken_from_the_code_list():
    head = "ＥＤＩＮＥＴコード,提出者種別,上場区分,連結の有無,資本金,決算日,提出者名,提出者名（英字）,提出者名（ヨミ）,所在地,提出者業種,証券コード,提出者法人番号"
    rows = ["E00002,個人（組合発行者を除く）,,,,,山田 太郎,Taro Yamada,,東京都,個人（組合発行者を除く）,,",
            "E00001,内国法人・組合,上場,有,1,3月31日,例株式会社,Example Co.,,東京都港区,建設業,12340,1"]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("EdinetcodeDlInfo.csv", "\n".join(["x,y", head, *rows]).encode("cp932"))
    got = ind.take(buf.getvalue())
    assert got == "edinet_code,sec_code,listed,group_accounts,industry,name_en\nE00001,12340,1,1,建設業,Example Co.\n"
