"""The gates of a load (market/quality.py), each with the fault it is there for; the sheet, the release, the gate before the sealed group."""
import csv
import datetime as dt
import gzip
import io
import json
import shutil
import subprocess
import urllib.error
from collections import Counter

import pytest

from market import census as ce, fetch as fe, gates, pairs, panel, quality as qu, rehearse as rh, release, seal, sheet, split
from pipeline import synthetic as sy

quiet = lambda *a, **k: None  # noqa: E731
NEVER = float("inf")


@pytest.fixture(scope="module")
def market(tmp_path_factory):
    """An invented census and its reader group, fetched without a fault."""
    base = tmp_path_factory.mktemp("quality")
    world = sy.generate()
    world["with_ordinary_income"] = {**world["zips"], **world["in_year"]["zips"]}       # without the wrong profit market/rehearse.py plants
    clock = rh.Clock()
    client = rh.client(rh.Server(world, clock), world["today"])
    ce.ask(client, ce.Days(base), NEVER, clock, quiet)
    ce.build(ce.Days(base), base / "census", world["today"])
    rows = fe.read_reports(base / "census" / "reports.csv.gz")
    fe.run(client, fe.wanted(rows, "reader"), fe.Parts(base, "reader"), NEVER, 50, clock, quiet)
    return base, rows, world


@pytest.fixture
def loaded(market, tmp_path):
    base, rows, _ = market
    shutil.copytree(base / "parts", tmp_path / "parts")
    return fe.Parts(tmp_path, "reader"), rows


def rewrite(parts, line=lambda c: c, report=lambda r: r):
    """Every part once more with changed lines and entries, and with checksums that agree: only the content is wrong."""
    for led in parts.ledgers():
        lines = ["\t".join(c) for x in fe.lines_of(parts, led) if (c := line(x.split("\t")))]
        parts.write(led["part"], "\n".join(["\t".join(fe.LINES), *lines]) + "\n", led["labels"], [r for x in led["reports"] if (r := report(dict(x)))])


def times(factor, element, context, docs=None):
    def change(c):
        return [*c[:4], str(int(float(c[4]) * factor))] if c[1].endswith(element) and c[2] == context and (docs is None or c[0] in docs) and c[4].lstrip("-").isdigit() else c
    return change


def failing(parts, rows):
    said = qu.verdict("reader", qu.counts(parts, rows))
    assert len(said["checks"]) in (1, len(qu.CHECKS))
    return {x["name"] for x in said["checks"] if not x["holds"]}, said


def test_a_good_group_passes_every_gate(loaded):
    assert failing(*loaded)[0] == set() and failing(*loaded)[1]["holds"] and failing(*loaded)[1]["hand_over"]


def faults(parts, rows):
    got = parts.reports()
    docs = sorted(got)
    annual = [d for d in docs if got[d]["doc_type"] == "120"]
    year = Counter(got[d]["listed_on"][:4] for d in annual).most_common(1)[0][0]
    of_year = {d for d in annual if got[d]["listed_on"][:4] == year}
    firm = Counter(r["edinet_code"] for r in got.values()).most_common()[-1][0]
    other = next(r["doc_id"] for r in rows if split.group(r["edinet_code"]) == "workshop" and r["csv"] == "1" and r["doc_type"] == "120")
    status = lambda which, to: lambda r: {**{k: r[k] for k in ("doc_id", "edinet_code", "doc_type", "listed_on")}, "status": to} if r["doc_id"] in which else r  # noqa: E731
    without = lambda which: lambda c: None if c[0] in which else c  # noqa: E731
    sales = ("NetSales", "NetSalesSummaryOfBusinessResults", "Revenue", "RevenueIFRS", "RevenueIFRSSummaryOfBusinessResults", "OperatingRevenue1", "Revenues", "RevenuesUSGAAPSummaryOfBusinessResults")
    return {
        "complete": lambda: rewrite(parts, without({docs[0]}), lambda r: None if r["doc_id"] == docs[0] else r),
        "fetched": lambda: rewrite(parts, without({docs[0]}), status({docs[0]}, "failed")),
        "not empty": lambda: rewrite(parts, without({docs[0]}), status({docs[0]}, "empty")),
        "not gone": lambda: rewrite(parts, without(set(docs[:6])), status(set(docs[:6]), "gone")),
        "known": lambda: [rows.remove(r) for r in list(rows) if r["doc_id"] in docs[:3]],
        "right group": lambda: rewrite(parts, lambda c: [other, *c[1:]] if c[0] == docs[0] else c, lambda r: {**r, "doc_id": other} if r["doc_id"] == docs[0] else r),
        "right filer": lambda: rewrite(parts, lambda c: [*c[:4], "E99999"] if c[0] == docs[0] and c[1].endswith("EDINETCodeDEI") else c),
        "lines": lambda: rewrite(parts, without({docs[0]})),
        "adds up": lambda: rewrite(parts, times(1.3, ":NetSales", "CurrentYearDuration", {annual[0]})),
        "companies": lambda: rewrite(parts, lambda c: None if got[c[0]]["edinet_code"] == firm else c, lambda r: status({r["doc_id"]}, "failed")(r) if r["edinet_code"] == firm else r),
        "sales": lambda: rewrite(parts, lambda c: None if c[0] in annual[:6] and c[1].split(":")[1] in sales else c),
        "sales every year": lambda: rewrite(parts, lambda c: None if c[0] in sorted(of_year)[: len(of_year) // 5 + 1] and c[1].split(":")[1] in sales else c),
        "next year": lambda: rewrite(parts, times(1.02, "", "Prior1YearDuration", set(annual[::3]))),
    }


def test_a_ledger_that_names_a_sealed_company_is_not_talked_over_by_the_census(loaded):
    parts, rows = loaded
    doc, code = sorted(parts.reports())[0], next(r["edinet_code"] for r in rows if split.group(r["edinet_code"]) == "sealed")
    rewrite(parts, report=lambda r: {**r, "edinet_code": code} if r["doc_id"] == doc else r)
    seen, said = failing(parts, rows)
    assert "right group" in seen and not said["hand_over"]


@pytest.mark.parametrize("name", [c.name for c in qu.CHECKS if c.name != "undamaged"])
def test_each_gate_sees_its_fault(loaded, name, monkeypatch):
    monkeypatch.setattr(qu, "FULL_YEAR", 5)     # the invented group is small
    parts, rows = loaded
    rows = list(rows)
    faults(parts, rows)[name]()
    assert not parts.damaged()
    seen, said = failing(parts, rows)
    assert name in seen and not said["holds"]
    kind = next(c.stops for c in qu.CHECKS if c.name == name)
    assert kind == "use" or not said["hand_over"]
    assert "**fails**" in qu.table(said)


def test_a_part_that_changed_on_the_disk_stops_everything(loaded):
    parts, rows = loaded
    path = next(parts.root.glob("*.lines.gz"))
    path.write_bytes(path.read_bytes()[:-1] + b"x")
    seen, said = failing(parts, rows)
    assert seen == {"undamaged"} and not said["hand_over"]


def test_nothing_is_no_pass(tmp_path, market):
    said = qu.verdict("reader", qu.counts(fe.Parts(tmp_path, "reader"), market[1]))
    assert not said["hand_over"] and not said["holds"]


def test_a_mended_reader_is_judged_and_not_the_old_ledger(loaded):
    parts, rows = loaded
    rewrite(parts, report=lambda r: {**r, "checks": {"sales": "fail"}})       # what a reader with a fault wrote at the time
    assert failing(parts, rows)[0] == set()
    rewrite(parts, times(1.3, ":NetSales", "CurrentYearDuration"), lambda r: {**r, "checks": {"sales": "pass"}})
    assert "adds up" in failing(parts, rows)[0]


def test_one_rule_for_the_load_and_for_the_opening(loaded):
    """The same ledgers, the same answer: guidance/opening.py asks market/gates.py too."""
    opening = pytest.importorskip("guidance.opening")
    parts, rows = loaded
    asked = fe.wanted(rows, "reader")
    n = len(asked)
    assert opening.gates(parts, asked)[0]["held"] == n
    docs = [r["doc_id"] for r in asked]
    # three checks fail in three different reports: each alone is a third of the limit's worth on a large group, together they are not
    big = {f"S{i:07d}": {"status": "held", "checks": {("sales", "gross", "size")[i % 3]: "fail"} if i < 9 else {}} for i in range(1000)}
    assert not gates.within(len(gates.faults(big, big)["wrong"]), 1000) and all(gates.within(3, 1000) for _ in range(3))
    rewrite(parts, report=lambda r: {**r, "status": "gone"} if r["doc_id"] == docs[0] else {**r, "status": "failed"} if r["doc_id"] in docs[1:3] else r)
    with pytest.raises(opening.Refused, match="could not be got"):
        opening.gates(parts, asked)
    assert "fetched" in failing(parts, rows)[0]


# -- reports that have left EDINET's ten years, and what an earlier run left --------------------------
def test_a_report_older_than_ten_years_costs_no_question_and_no_run(market, tmp_path):
    _, rows, world = market
    asked = sorted(fe.wanted(rows, "reader"), key=lambda r: (r["listed_on"], r["doc_id"]))
    oldest = asked[8]["listed_on"]
    before = [r for r in asked if r["listed_on"] < oldest]
    edge = [r for r in asked if oldest <= r["listed_on"] < (dt.date.fromisoformat(oldest) + dt.timedelta(days=fe.MARGIN)).isoformat()]
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "reader")
    server = rh.Server({**world, "with_ordinary_income": {k: v for k, v in rh.with_ordinary_income(world).items() if k not in {r["doc_id"] for r in edge}}}, clock)
    assert fe.run(rh.client(server, world["today"]), asked, parts, NEVER, 50, clock, quiet, oldest) == (0, "")
    got = parts.reports()
    assert before and edge and {d for d, r in got.items() if r["status"] == "gone"} == {r["doc_id"] for r in before + edge}
    assert not {d for _, d in server.asked} & {r["doc_id"] for r in before} and all(got[r["doc_id"]]["asked_on"] == str(world["today"]) for r in before + edge)
    assert fe.run(rh.client(server, world["today"]), asked, parts, NEVER, 50, clock, quiet, oldest) == (0, "") and len(parts.reports()) == len(asked)


def test_a_missing_report_far_from_the_edge_is_a_failure_and_five_end_the_run(market, tmp_path):
    _, rows, world = market
    asked, clock = fe.wanted(rows, "reader"), rh.Clock()
    left, why = fe.run(rh.client(rh.Server({**world, "with_ordinary_income": {}}, clock), world["today"]), asked, fe.Parts(tmp_path, "reader"), NEVER, 50, clock, quiet, "2016-12-02")
    assert left == len(asked) - 4 and "5 requests in a row failed" in why


def test_a_forged_cache_is_seen_by_asking_again(loaded, market):
    parts, _ = loaded
    client = lambda: rh.client(rh.Server(market[2], rh.Clock()), market[2]["today"])  # noqa: E731
    assert fe.ask_again(client(), parts, 20) == (20, 0, 0)
    rewrite(parts, lambda c: [*c[:4], c[4] + "0"] if c[4].isdigit() else c)
    assert not parts.damaged()
    compared, other, _ = fe.ask_again(client(), parts, 20)
    assert compared == other == 20


# -- the sheet for a person ------------------------------------------------------------------------
@pytest.fixture
def drawn(loaded, market, tmp_path):
    panel.build(*loaded, tmp_path / "panel")
    return sheet.draw(tmp_path / "panel", market[0] / "census", "seed")


def filled(text, verdicts):
    rows = list(csv.DictReader(io.StringIO(text)))
    for r, v in zip(rows, verdicts, strict=True):
        r["verdict"] = v
    out = io.StringIO()
    w = csv.DictWriter(out, sheet.COLUMNS)
    w.writeheader()
    w.writerows(rows)
    return out.getvalue()


def test_two_hundred_figures_that_nobody_chose(drawn, loaded, market, tmp_path):
    rows = list(csv.DictReader(io.StringIO(drawn)))
    assert len(rows) == sheet.SIZE and len({(r["doc_id"], r["what"], r["period"]) for r in rows}) == sheet.SIZE
    assert drawn == sheet.draw(tmp_path / "panel", market[0] / "census", "seed") != sheet.draw(tmp_path / "panel", market[0] / "census", "another seed")
    with gzip.open(tmp_path / "panel" / "history.csv.gz", "rt", encoding="utf-8", newline="") as f:
        stated = {(r["doc_id"], r["metric"], r["value"]) for r in csv.DictReader(f)}
    assert all((r["doc_id"], {v: k for k, v in sheet.WHAT.items()}[r["what"]], r["yen"]) in stated for r in rows if r["period"] == "FY")


@pytest.mark.parametrize("change, says", [
    (lambda t: None, "nobody has read"),
    (lambda t: t, "have no verdict"),
    (lambda t: filled(t, ["right"] * 199 + [""]), "1 of the 200 figures"),
    (lambda t: filled(t, ["right"] * 198 + ["wrong", "cannot tell"]), "2 of the 200 figures are wrong or cannot be told"),
    (lambda t: filled(t, ["right"] * 200).replace("sales", "saless", 1), "not the sheet that was drawn"),
    (lambda t: "\n".join(filled(t, ["right"] * 200).splitlines()[:-1]), "not the sheet that was drawn")])
def test_a_sheet_that_does_not_let_the_sealed_group_start(drawn, tmp_path, change, says):
    if (text := change(drawn)) is not None:
        (tmp_path / sheet.NAME).write_text(text, encoding="utf-8")
    (why,) = sheet.why_not(tmp_path, sheet.fingerprint(drawn))
    assert says in why


def test_one_wrong_of_two_hundred_is_let_through_also_as_a_spreadsheet_saves_it(drawn, tmp_path):
    (tmp_path / sheet.NAME).write_text(filled(drawn, ["Right "] * 199 + ["wrong"]), encoding="utf-8-sig")
    assert sheet.why_not(tmp_path, sheet.fingerprint(drawn)) == []


# -- the gate before the sealed group -----------------------------------------------------------------
@pytest.fixture
def ready(loaded, drawn, tmp_path):
    """A repository in which everything the sealed group waits for is merged."""
    root = tmp_path / "repository"
    folder, protocol = root / "tokyo-comps/data/market/reader", root / "tokyo-comps/docs/UNSEEN.md"
    folder.mkdir(parents=True)
    protocol.parent.mkdir()
    (folder / "quality.json").write_text(json.dumps({**qu.verdict("reader", qu.counts(*loaded)), "sheet_sha256": sheet.fingerprint(drawn)}))
    (folder / sheet.NAME).write_text(filled(drawn, ["right"] * 200))
    (folder / "manifest.json").write_text("{}")
    protocol.write_text("**Status: final.**\n")

    def git(*args):
        subprocess.run(["git", "-C", str(root), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args], check=True, capture_output=True)

    def merge():
        git("add", "-A")
        git("commit", "-qm", "merged")
        git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("init", "-q", "-b", "main")
    merge()
    return root, folder, protocol, merge, git


def test_the_sealed_group_may_start_when_everything_is_merged_and_only_then(ready):
    root, folder, protocol, merge, git = ready
    why = lambda: " | ".join(qu.why_not_sealed(root))  # noqa: E731
    assert why() == ""
    good = (folder / "quality.json").read_text()
    said = json.loads(good)
    for change, word in ((dict(reader_sha256="0" * 64), "have changed since"), (dict(group="workshop"), "not the reader group's"), (dict(checks=said["checks"][1:]), "'undamaged' does not hold"),
                         (dict(checks=[{**x, "bad": x["of"], "holds": True} if x["name"] == "adds up" else x for x in said["checks"]]), "'adds up' does not hold")):
        (folder / "quality.json").write_text(json.dumps({**said, **change}))
        assert "is not committed" in why() and word in why()
        merge()
        assert word in why() and "is not committed" not in why()
    (folder / "quality.json").write_text(good)
    protocol.write_text("**Status: draft of today.**\n")
    merge()
    assert why() == "docs/UNSEEN.md is still a draft"
    protocol.write_text("**Status: final.**\n")
    git("commit", "-qam", "final, on a branch that is not merged")
    assert "is not public yet" in why()
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    assert why() == ""
    (folder / "quality.json").unlink()
    assert "has not been fetched" in why()


def test_the_fetch_itself_refuses_the_sealed_group_before_it_looks_for_the_key(market, tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("EDINET_API_KEY", rh.KEY)
    monkeypatch.setattr(fe, "Polite", lambda: 1 / 0)
    assert fe.main(["--work", str(tmp_path), "--census", str(market[0] / "census"), "--group", "sealed"]) == 1
    assert "not fetched yet" in capsys.readouterr().err and not (tmp_path / "parts").exists()
    assert qu.main(["--may", "sealed"]) == 1 and qu.main(["--may", "workshop"]) == 0


# -- out and in again --------------------------------------------------------------------------------
def released(loaded, tmp_path):
    parts, _ = loaded
    data = tmp_path / "data"
    said = release.pack(parts.root, parts.reports(), "reader", "reports-reader-1", tmp_path / "out")
    (data / "reader").mkdir(parents=True)
    shutil.copy(tmp_path / "out" / "manifest.json", data / "reader")
    return parts, said, data, tmp_path / "out" / "reader-parts.tar"


def test_a_release_gives_the_same_parts_back_and_the_same_file_each_time(loaded, tmp_path):
    parts, said, data, tar = released(loaded, tmp_path)
    assert release.pack(parts.root, parts.reports(), "reader", "reports-reader-1", tmp_path / "again") == said
    assert f"{len(said['files'])} files" in release.get("reader", tmp_path / "new", data, lambda url, timeout: tar.open("rb"))
    back = fe.Parts(tmp_path / "new", "reader")
    assert back.reports() == parts.reports() and {p.name: p.read_bytes() for p in back.root.iterdir()} == {n: (parts.root / n).read_bytes() for n in said["files"]}
    assert "nothing downloaded" in release.get("reader", tmp_path / "new", data, lambda *a, **k: 1 / 0)
    again = lambda: release.get("reader", tmp_path / "new", data, lambda url, timeout: tar.open("rb"))  # noqa: E731
    (back.root / "summary.json").write_text("{}")
    (back.root / "00099.ledger.json").write_text("{}")              # a later run is not finished: what it holds stays
    assert "nothing downloaded" in again() and (back.root / "00099.ledger.json").exists()
    (back.root / "00001.lines.gz").unlink()
    with pytest.raises(ValueError, match="lacks parts of the release and has others"):
        again()
    (back.root / "00099.ledger.json").unlink()                      # an earlier release: the new one takes its place
    assert f"{len(said['files'])} files" in again() and back.reports() == parts.reports()
    (back.root / "00001.lines.gz").write_bytes(b"x")
    with pytest.raises(ValueError, match="1 parts that are not those of the release"):
        again()
    assert "nothing has been released" in release.get("workshop", tmp_path / "new", data, lambda *a, **k: 1 / 0)


@pytest.mark.parametrize("change", [lambda b: b[:-1], lambda b: b.replace(b"00001", b"00009"), lambda b: b""])
def test_a_release_that_somebody_edited_is_refused_and_leaves_nothing(loaded, tmp_path, change):
    _, _, data, tar = released(loaded, tmp_path)
    tar.write_bytes(change(tar.read_bytes()))
    with pytest.raises(ValueError, match="not the file the manifest names"):
        release.get("reader", tmp_path / "new", data, lambda url, timeout: tar.open("rb"))
    assert not (tmp_path / "new" / "parts" / "reader").exists()


def test_no_network_is_said_and_not_a_trace(tmp_path, monkeypatch, capsys):
    (tmp_path / "reader").mkdir()
    (tmp_path / "reader" / "manifest.json").write_text(json.dumps({"url": "https://github.com/x", "tag": "t"}))

    def shut(*a, **k):
        raise urllib.error.URLError("no route")
    monkeypatch.setattr(release, "get", lambda g, w: shut())
    assert release.main(["--get", "reader", "--work", str(tmp_path)]) == 1 and "nothing unpacked" in capsys.readouterr().err


def test_the_sealed_group_goes_through_the_gates_unread(market, tmp_path, monkeypatch):
    base, rows, world = market
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "sealed")
    fe.run(rh.client(rh.Server(world, clock), world["today"]), fe.wanted(rows, "sealed"), parts, NEVER, 50, clock, quiet)
    monkeypatch.setattr(pairs, "LEAST", 1)
    monkeypatch.setattr(qu, "lines_of", lambda *a: 1 / 0)       # nobody opens a sealed part here
    said = qu.verdict("sealed", qu.counts(parts, rows))
    assert said["holds"], said
    release.pack(parts.root, parts.reports(), "sealed", "t", tmp_path / "out")
    assert (tmp_path / "out" / "sealed-parts.tar").read_bytes().count(seal.HEAD) == len(parts.ledgers())


def fetched_sealed(market, tmp_path):
    base, rows, world = market
    clock, parts = rh.Clock(), fe.Parts(tmp_path, "sealed")
    fe.run(rh.client(rh.Server(world, clock), world["today"]), fe.wanted(rows, "sealed"), parts, NEVER, 50, clock, quiet)
    return parts, rows


@pytest.mark.parametrize("fault", ["the reader dies on whole companies", "the lines of some reports are not there"])
def test_a_sealed_group_of_which_little_was_compared_does_not_pass(market, tmp_path, monkeypatch, fault):
    """The pairs that were left agreed, and the gate said yes with nearly every report unread."""
    parts, rows = fetched_sealed(market, tmp_path)
    monkeypatch.setattr(pairs, "LEAST", 1)
    real, asked = pairs.pn.build_facts, []

    def dies(filings, *more):
        asked.append(1)
        return real(filings, *more) if len(asked) == 1 else 1 / 0
    if fault.startswith("the reader"):
        monkeypatch.setattr(pairs.pn, "build_facts", dies)
    else:
        gone = set(sorted(parts.reports())[:20])
        rewrite(parts, lambda c: None if c[0] in gone else c)
    said = pairs.count(parts, rows)
    assert said["compared"] > 0 and said["different"] <= 0.03 * said["compared"] and said["reports_not_read"] >= 20 and not said["holds"]
    asked.clear()
    assert not qu.verdict("sealed", qu.counts(parts, rows))["holds"]


def test_what_a_killed_count_left_beside_the_parts_does_not_block_the_release(loaded, tmp_path):
    _, said, data, tar = released(loaded, tmp_path)
    get = lambda: release.get("reader", tmp_path / "new", data, lambda url, timeout: tar.open("rb"))  # noqa: E731
    get()
    root = tmp_path / "new" / "parts" / "reader"
    (root / "tmpabc").mkdir()                       # the folder of market/pairs.py, killed with SIGKILL
    (root / ".00002.lines.gz.x1").write_bytes(b"")  # and half a write
    assert "nothing downloaded" in get()
    (root / "00001.lines.gz").unlink()
    assert f"{len(said['files'])} files" in get() and not (root / "tmpabc").exists()
