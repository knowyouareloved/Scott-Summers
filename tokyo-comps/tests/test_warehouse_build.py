"""warehouse/: four of our companies and reports passed off as those of others. Needs duckdb (market/requirements.txt), as test_market_store.py does."""
import csv
import gzip
import hashlib
import io
import json
import os
import re
import shutil
from pathlib import Path

import pytest

if os.environ.get("MARKET_REQUIRED"):
    import duckdb  # noqa: F401
else:
    pytest.importorskip("duckdb")

from market import census as ce, fetch as fe, rehearse, seal, split
from pipeline import archive as ar, inyear as iy, panel as pn, synthetic
from warehouse import build as wb, panel, raw, replay, tables

ROOT = Path(__file__).resolve().parents[1]
CODES = {"6501", "7270", "3391", "2651", "8227"}        # Shimamura (a report older than the census), Hitachi (a rule of its own), Subaru, Tsuruha (a short year), Lawson (left the market)
READER, SEALED, WORKSHOP = "E00007", "E00004", "E00006"
quiet = lambda *a, **k: None  # noqa: E731


def test_the_borrowed_codes_are_in_the_groups_the_tests_take_them_for():
    assert [split.group(c) for c in (READER, SEALED, WORKSHOP)] == ["reader", "sealed", "workshop"]


# -- a small world --------------------------------------------------------------------------------
@pytest.fixture(scope="session")
def four(tmp_path_factory):
    """(folders like data/history and data/inyear, a census) with four companies."""
    top = tmp_path_factory.mktemp("four")
    for name in ("history", "inyear"):
        index = json.loads((ROOT / "data" / name / "filings.json").read_text(encoding="utf-8"))
        index["filings"] = {d: r for d, r in index["filings"].items() if r["code"] in CODES}
        (top / name / "filings").mkdir(parents=True)
        (top / name / "filings.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
        for d in index["filings"]:
            shutil.copy(ROOT / "data" / name / "filings" / f"{d}.tsv.gz", top / name / "filings")
    ours = {r["edinet_code"] for r in index["filings"].values()}
    rows = [r for r in fe.read_reports(ce.HELD_HERE / "reports.csv.gz") if r["edinet_code"] in ours | {READER, SEALED, WORKSHOP}]
    write_census(top / "census", rows)
    return top


def write_census(folder, rows):
    folder.mkdir(parents=True, exist_ok=True)
    text = io.StringIO()
    w = csv.DictWriter(text, ce.COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    (folder / "reports.csv.gz").write_bytes(gzip.compress(text.getvalue().encode(), mtime=0))


def make(four, out, **more):
    return wb.build(out, **{"census": four / "census", "folders": (four / "history", four / "inyear"), "jobs": 1, "say": quiet, **more})


@pytest.fixture(scope="session")
def built(four, tmp_path_factory):
    out = tmp_path_factory.mktemp("built")
    return out, make(four, out)


@pytest.fixture
def copy(built, tmp_path):
    return Path(shutil.copytree(built[0], tmp_path / "w"))


def content(out, snap=None):
    con = tables.connect(out, snap)
    return {t: con.execute(f'select * from "{t}" order by all').fetchall() for t in (snap or tables.snapshot(out))["tables"] if t != "line"}


def passed_off(four, work, group, as_code, *, n=3, ledger_code=None, states=None, change=lambda line: line, census=True, checks=None):
    """`n` annual reports of Hitachi as parts of `group`, filed by `as_code`: what the ledger says and what the report says of itself can differ."""
    archive = ar.Archive(four / "history")
    mine = sorted((r["filing_date"], d) for d, r in archive.index["filings"].items() if r["code"] == "6501" and r["doc_type"] == "120")[-n:]
    text, ledger, rows = ["\t".join(fe.LINES)], [], []
    for day, d in mine:
        doc = "X" + hashlib.sha256(f"{as_code}{d}".encode()).hexdigest()[:7].upper()
        for line in fe.as_lines(doc, archive.facts(d)):
            text.append(change(line.replace("E01737", states or as_code)))
        ledger.append({"doc_id": doc, "edinet_code": ledger_code or as_code, "doc_type": "120", "listed_on": day, "status": "held", "zip_sha256": "ab" * 32, "checks": checks or {}})
        rows.append({**dict.fromkeys(ce.COLUMNS, ""), "listed_on": day, "submitted": f"{day} 15:01", "doc_id": doc, "doc_type": "120", "edinet_code": as_code, "sec_code": "99990",
                     "filer_name": "借り物株式会社", "period_end": archive.index["filings"][d]["period_end"], "csv": "1"})
    parts = fe.Parts(work, group)
    parts.write(len(parts.ledgers()) + 1, "\n".join(text) + "\n", {}, ledger)
    folder = work / "census"
    old = fe.read_reports((folder if folder.exists() else four / "census") / "reports.csv.gz")
    write_census(folder, sorted([*old, *(rows if census else ())], key=lambda r: (r["listed_on"], r["doc_id"])))
    return folder, [r["doc_id"] for r in rows]


# -- the panels, the days, the way back -----------------------------------------------------------
def test_the_frozen_panels_come_out_again_byte_for_byte(built):
    con = tables.connect(built[0])
    for table, name in (("annual", "history"), ("in_year", "inyear")):
        head, *lines = (ROOT / "data" / name / "facts.csv").read_text(encoding="utf-8").splitlines(keepends=True)
        assert tables.to_csv(con, table) == head + "".join(x for x in lines if x[:4] in CODES)


@pytest.mark.parametrize("table, reader, columns", [("annual", pn, pn.FACT_COLUMNS), ("in_year", iy, iy.FACT_COLUMNS)])
def test_what_was_known_on_a_day_is_what_the_reader_says(built, table, reader, columns):
    con = tables.connect(built[0])
    rows = list(tables.rows(con, f'select * from "{table}" order by code, row_no'))
    days = sorted({r["filed_on"] for r in rows})
    names = ["code" if c == "edinet_code" else c for c in tables.KEY[table]]
    for day in ["2016-01-01", *days[::9], days[-1]]:
        for source in (None, "statement", "summary"):
            want = {k: [r[c] for c in columns] for k, r in reader.as_of(rows, day, source=source).items()}
            answer = tables.as_of(con, table, day, source)
            got = [dict(zip(answer.columns, values)) for values in answer.fetchall()]
            got = {tuple(str(r[c]) for c in names): [as_read(c, r[c]) for c in columns] for r in got}
            assert got == want, (day, source)


def as_read(column, value):
    return (value.split(";") if value else []) if column == "flags" else str(value) if column in tables._DATES and value is not None else value


def test_every_figure_is_worked_out_again_from_the_printed_lines(built):
    con, n = tables.connect(built[0]), 0
    lines = {}
    for line in tables.rows(con, "select * from line order by doc_id, line_no"):
        lines.setdefault(line["doc_id"], []).append(line)
    lines = {d: tables.lines_of(ls) for d, ls in lines.items()}
    for table in tables.FIGURES:
        by = {}
        for r in tables.rows(con, f'select * from "{table}"'):
            by.setdefault(r["doc_id"], []).append(r)
        for doc, report in by.items():
            for r in report:
                value, used = tables.again(r, report, lines[doc])
                assert used and value == pytest.approx(r["value"], rel=1e-12), r
                n += 1
    assert n == built[1]["rows"]["annual"] + built[1]["rows"]["in_year"] > 5000


def test_a_margin_leads_to_its_two_lines_and_the_report(built):
    con = tables.connect(built[0])
    row = next(tables.rows(con, "select doc_id, metric, fiscal_year_end, source, scope, standard, element from annual where metric = 'operating_margin' and rel_year = 0 and code = '7270' limit 1"))
    found = tables.trace(con, "annual", row)
    assert len(found["lines"]) == 2 and found["worked_out_again"] == pytest.approx(found["value"]) and row["doc_id"] in found["download"]
    with pytest.raises(LookupError):
        tables.trace(con, "annual", {**row, "metric": "nothing"})


def test_a_replay_has_the_same_values_and_says_where_a_label_came_later(built):
    con = tables.connect(built[0])
    day = "2023-06-30"      # Tsuruha's short year is decided after this day
    said = replay.compare(con, day)
    assert all(n["other_value"] == 0 and n["figures"] > 300 for n in said.values())
    rows = replay.replay(con, day)
    assert max(r["filed_on"] for r in rows["annual"] + rows["in_year"]) <= day


def test_a_report_that_reaches_the_reader_in_another_order_would_be_read_otherwise(built):
    """Why `line` has a line number: the rows of a report, sorted by name, are not the report."""
    con = tables.connect(built[0])
    assert con.execute("select count(*) from (select line_no, row_number() over (partition by doc_id order by element, context) as k from line) where k <> line_no").fetchone()[0] > 0


# -- amendments -----------------------------------------------------------------------------------
def test_an_amendment_counts_from_its_day_and_a_late_one_to_an_old_report_does_not_come_back(four, tmp_path):
    archive = ar.Archive(four / "history")
    last, new = sorted((r["filing_date"], d) for d, r in archive.index["filings"].items() if r["code"] == "6501" and r["doc_type"] == "120")[-2:]
    folder = tmp_path / "history"
    shutil.copytree(four / "history", folder)
    index = json.loads((folder / "filings.json").read_text(encoding="utf-8"))
    after = lambda day: day[:8] + "28"  # noqa: E731
    for name, (day, doc) in (("S100AAA1", new), ("S100AAA2", last)):
        text = gzip.decompress((folder / "filings" / f"{doc}.tsv.gz").read_bytes()).decode()
        sales = next(x.split("\t")[-1] for x in text.split("\n") if x.startswith("jpcrp_cor:RevenueIFRSSummary") and "\tCurrentYearDuration\t" in x)
        lines = text.replace(f"\t{sales}\n", "\t12300000000000\n").split("\n")     # in the table and in the statement: it passes the checks
        (folder / "filings" / f"{name}.tsv.gz").write_bytes(gzip.compress("\n".join(lines).encode()))
        index["filings"][name] = {**index["filings"][doc], "doc_id": name, "doc_type": "130", "filing_date": after(new[0]), "parent_doc_id": doc,
                                   "sha256": hashlib.sha256("\n".join(lines).encode()).hexdigest()}
    (folder / "filings.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    make(four, tmp_path / "w", folders=(folder, four / "inyear"))
    con = tables.connect(tmp_path / "w")
    this_year = archive.index["filings"][new[1]]["period_end"]
    ask = lambda day: {str(r[0]): (r[1], r[2]) for r in tables.as_of(con, "annual", day).filter("metric = 'revenue' and code = '6501'").select("fiscal_year_end, value, doc_id").fetchall()}  # noqa: E731
    before, afterwards = ask(new[0]), ask(after(new[0]))
    assert before[this_year][1] == new[1] and afterwards[this_year] == (1.23e13, "S100AAA1")
    year_before = sorted(before)[-2]
    assert before[year_before][1] == new[1], "this year's report has the last word on last year"
    assert afterwards[year_before][1] == "S100AAA1" and afterwards[year_before][0] == before[year_before][0]
    assert con.execute("select count(*) from annual where doc_id in ($1, 'S100AAA1', 'S100AAA2')", [new[1]]).fetchone()[0] > 100, "nothing is overwritten"
    assert con.execute("select bool_and(known_to <= known_from) from annual where doc_id = 'S100AAA2' and \"primary\" = 1").fetchone()[0], "it is kept, and never the figure that speaks"


# -- builds ----------------------------------------------------------------------------------------
def test_a_second_build_finds_nothing_to_do_and_a_new_report_is_one_company(four, built, copy, tmp_path):
    said = []
    assert make(four, copy, say=said.append)["id"] == built[1]["id"] and "0 companies to read" in said[0]
    census, _ = passed_off(four, tmp_path / "work", "reader", READER, n=2)
    said.clear()
    grown = make(four, copy, census=census, work=tmp_path / "work", say=said.append)
    assert "1 companies to read in 1 of" in said[0] and set(grown["companies"]) - set(built[1]["companies"]) == {READER}
    whole = make(four, tmp_path / "whole", census=census, work=tmp_path / "work")
    assert whole["id"] == grown["id"] and content(copy) == content(tmp_path / "whole"), "step by step or at once: the same"


def test_two_companies_of_one_bucket_do_not_touch_each_other(four, tmp_path, monkeypatch):
    monkeypatch.setattr(wb, "BUCKETS", 1)
    out, work = tmp_path / "w", tmp_path / "work"
    first = make(four, out)
    census, _ = passed_off(four, work, "workshop", WORKSHOP, n=2)
    said = []
    second = make(four, out, census=census, work=work, say=said.append)
    assert "1 companies to read in 1 of 1" in said[0] and second["rows"]["annual"] > first["rows"]["annual"]
    assert content(out) == content_of_new(four, tmp_path / "whole", census, work)


def content_of_new(four, out, census, work):
    make(four, out, census=census, work=work)
    return content(out)


def test_cut_off_at_any_write_the_old_answer_stands_and_the_next_run_ends_the_same(four, built, copy, tmp_path, monkeypatch):
    census, _ = passed_off(four, tmp_path / "work", "reader", READER, n=1)
    more = {"census": census, "work": tmp_path / "work"}
    want = make(four, tmp_path / "whole", **more)["id"]
    old, real, cuts = built[1]["id"], os.replace, 0
    for n in range(60):
        out, count = Path(shutil.copytree(copy, tmp_path / f"cut{n}")), [0]

        def dies(a, b, count=count, n=n):
            if count[0] == n:
                raise KeyboardInterrupt
            count[0] += 1
            real(a, b)
        monkeypatch.setattr(os, "replace", dies)
        try:
            make(four, out, **more)
            done = True
        except KeyboardInterrupt:
            done = False
            cuts += 1
        monkeypatch.setattr(os, "replace", real)
        now = tables.snapshot(out)
        assert now["id"] == (want if done else old) and all((out / f["path"]).is_file() for fs in now["tables"].values() for f in fs)
        assert make(four, out, **more)["id"] == want
        shutil.rmtree(out)
        if done:
            break
    assert done and cuts > 8


def test_a_refused_snapshot_leaves_the_old_one(four, built, copy, tmp_path):
    census, _ = passed_off(four, tmp_path / "work", "reader", READER, n=1)
    seen = []

    def no(con, old):
        seen.append((con.execute("select count(*) from annual").fetchone()[0], con.execute("select count(*) from old.annual").fetchone()[0]))
        return ["not today"]
    with pytest.raises(wb.Refused, match="not today"):
        make(four, copy, census=census, work=tmp_path / "work", audits=[no])
    assert tables.snapshot(copy)["id"] == built[1]["id"] and seen[0][0] > seen[0][1] == built[1]["rows"]["annual"]


def test_two_builds_do_not_run_in_one_folder(four, copy):
    with wb.alone(copy), pytest.raises(wb.Refused, match="another build"):
        make(four, copy)


def test_a_changed_file_is_seen(four, copy, tmp_path):
    victim = copy / tables.snapshot(copy)["tables"]["annual"][0]["path"]
    victim.write_bytes(victim.read_bytes()[:-1] + b"x")
    assert any(victim.name in said for said in wb.check(copy))
    part = next((copy / "raw" / "parts" / "known").glob("*.lines.gz"))
    part.write_bytes(part.read_bytes()[:-3])
    with pytest.raises(ValueError, match="not what was written"):
        make(four, copy)


def test_a_report_that_fails_a_check_or_was_withdrawn_gives_no_figure_and_says_why(four, tmp_path):
    """The ledger calls both reports good: the check is made again, with the reader that is used."""
    ordinary = lambda line: line[:-1] if "\tCurrentYearDuration\t" in line and "RevenueIFRSSummary" in line else line  # noqa: E731
    census, docs = passed_off(four, tmp_path / "work", "reader", READER, n=2, checks={"sales": "pass"})
    bad, good = passed_off(four, tmp_path / "work2", "reader", READER, n=1, change=ordinary)[1], docs[:1]
    assert bad == docs[1:]
    shutil.copytree(tmp_path / "work2" / "parts" / "reader", tmp_path / "bad")
    parts, worse = fe.Parts(tmp_path / "work", "reader"), fe.Parts(tmp_path / "work2", "reader")
    first = [x for x in gzip.decompress(parts.lines_path(1).read_bytes()).decode().split("\n") if x[:8] not in bad]
    text = "\n".join([*first[:-1], *gzip.decompress(worse.lines_path(1).read_bytes()).decode().split("\n")[1:]])
    parts.write(1, text, {}, parts.ledgers()[0]["reports"])
    _, gone = passed_off(four, tmp_path / "work", "workshop", WORKSHOP, n=1, census=False)
    make(four, tmp_path / "w", census=census, work=tmp_path / "work")
    con = tables.connect(tmp_path / "w")
    assert con.execute("select doc_id, left_out, status from report where list_contains($1, doc_id) order by listed_on", [docs]).fetchall() == [(good[0], None, "held"), (bad[0], "check: sales", "held")]
    assert con.execute("select distinct doc_id from annual where list_contains($1, doc_id)", [docs + gone]).fetchall() == [(good[0],)]


# -- companies over time -----------------------------------------------------------------------------
def test_a_name_holds_from_the_day_it_was_first_seen_and_a_later_name_beside_an_old_report_is_not_believed(four, tmp_path):
    old, middle, new = "雪国株式会社", "雪国ホールディングス株式会社", "ＹＵＫＩ株式会社"
    told = [("2017-02-10", new), ("2018-06-20", old), ("2018-08-10", middle), ("2019-06-20", old), ("2019-06-20", new), ("2020-06-20", middle), ("2021-06-20", new), ("2022-06-20", new)]
    entry = lambda i, who, day, name, code: {**dict.fromkeys(ce.COLUMNS, ""), "listed_on": day, "submitted": f"{day} 09:00", "doc_id": f"T{who[-1]}{i}", "doc_type": "120",  # noqa: E731
                                             "edinet_code": who, "sec_code": code, "filer_name": name, "csv": "1"}
    rows = [r for r in fe.read_reports(four / "census" / "reports.csv.gz") if r["edinet_code"] not in (READER, WORKSHOP)]
    rows += [entry(i, READER, day, name, "137A0") for i, (day, name) in enumerate(told)] + [entry(1, WORKSHOP, "2020-01-10", "無番号株式会社", "00000")]
    write_census(tmp_path / "census", sorted(rows, key=lambda r: (r["listed_on"], r["doc_id"])))
    make(four, tmp_path / "w", census=tmp_path / "census")
    con = tables.connect(tmp_path / "w")
    got = [(str(a), str(b), n) for a, b, n in con.execute("select valid_from, valid_to, name_ja from company_name where edinet_code = $1 order by 1", [READER]).fetchall()]
    assert got == [("2018-06-20", "2020-06-20", old), ("2020-06-20", "2021-06-20", middle), ("2021-06-20", "None", new)]
    assert con.execute("select code, name_ja, grp, n_annual, n_held from company where edinet_code = $1", [READER]).fetchone() == ("137A", new, "reader", 8, 0)
    assert con.execute("select code from company where edinet_code = $1", [WORKSHOP]).fetchone() == (None,), "00000 is no code"


def test_the_company_table_counts_what_the_census_names(built):
    """Two of our reports are of the day before the census begins: they are reports, and no part of its counts."""
    con = tables.connect(built[0])
    told = {r["edinet_code"]: r for r in csv.DictReader((ce.HELD_HERE / "filers.csv").open(encoding="utf-8"))}
    for who, first, last, *n in con.execute("select edinet_code, first_filed::varchar, last_filed::varchar, n_annual, n_half, n_quarter, n_unknown, n_amendments from company").fetchall():
        r = told[who]
        assert (first, last, *map(str, n)) == tuple(r[k] for k in ("first_filed", "last_filed", "annual", "half", "other_quarters", "quarter_unknown", "amendments"))


def test_links_say_what_two_filers_share():
    row = lambda who, code, name: {"edinet_code": who, "sec_code": code, "filer_name": name}  # noqa: E731
    got = wb.links([row("E00001", "10000", "甲株式会社"), row("E00002", "10000", "乙株式会社"), row("E00003", "20000", "甲ホールディングス株式会社"), row("E00004", "30000", "丙株式会社"), row("E00005", "30000", "丙株式会社")])
    assert [(a, b, why) for a, b, why, _, _ in got] == [("E00001", "E00002", "code"), ("E00001", "E00003", "name"), ("E00002", "E00001", "code"), ("E00003", "E00001", "name"),
                                                       ("E00004", "E00005", "both"), ("E00005", "E00004", "both")]


# -- the sealed group ---------------------------------------------------------------------------------
def planted(line):
    """Every number of the report becomes one nobody else has."""
    *rest, value = line.split("\t")
    return "\t".join([*rest, "7" + value + "77" if value.isdigit() and len(value) > 6 else value])


def figures(work, group):
    parts, unwrap = fe.Parts(work, group), seal._unwrap if group == "sealed" else bytes
    text = b"".join(gzip.decompress(unwrap((parts.root / led["file"]).read_bytes())) for led in parts.ledgers()).decode()
    return {v for line in text.split("\n")[1:-1] if (v := line.split("\t")[4]).startswith("7") and v.endswith("77") and len(v) > 9}


def numbers(text):
    """Every number in a text, as printed and without a decimal point."""
    return {x for n in re.findall(r"[0-9][0-9.e+]*", text) for x in (n, n.removesuffix(".0"))} | {f"{float(n):.0f}" for n in re.findall(r"[0-9]\.[0-9]+e\+[0-9]+", text)}


def everything(out):
    """All text of all tables and of all other files of a warehouse."""
    con = tables.connect(out)
    said = [str(r) for t in tables.snapshot(out)["tables"] for r in con.execute(f'select * from "{t}"').fetchall()]
    raw_text = [gzip.decompress(p.read_bytes()).decode() for p in out.rglob("*.lines.gz")]
    return "\n".join([*said, *raw_text, *(p.read_text(encoding="utf-8") for p in out.rglob("*.json"))])


def test_sealed_reports_beside_the_open_ones_are_a_word_in_a_column_and_nothing_else(four, tmp_path, capsys):
    work = tmp_path / "work"
    passed_off(four, work, "reader", READER, n=1)
    census, docs = passed_off(four, work, "sealed", SEALED, n=3, change=planted, checks={"sales": "fail"})
    secret = figures(work, "sealed")
    assert len(secret) > 100
    make(four, tmp_path / "w", census=census, work=work, say=print)
    text = everything(tmp_path / "w") + "".join(capsys.readouterr())
    assert not secret & numbers(text) and len(numbers(text)) > 1000
    con = tables.connect(tmp_path / "w")
    assert con.execute("select distinct status, left_out, zip_sha256, part from report where list_contains($1, doc_id)", [docs]).fetchall() == [("sealed", None, None, None)]


@pytest.mark.parametrize("lie", ["ledger", "census", "both"])
def test_a_sealed_company_in_an_open_part_stops_the_build(four, tmp_path, lie):
    """The part says `reader`. The ledger names the sealed company, or only EDINET's list does, or both do."""
    work = tmp_path / "work"
    names = {"ledger": {"as_code": READER, "ledger_code": SEALED}, "census": {"as_code": SEALED, "ledger_code": READER}, "both": {"as_code": SEALED}}[lie]
    census, _ = passed_off(four, work, "reader", names.pop("as_code"), n=1, change=planted, **names)
    with pytest.raises(seal.Sealed, match="a sealed company"):
        make(four, tmp_path / "w", census=census, work=work)
    assert not (tmp_path / "w" / "current.json").exists() and not list((tmp_path / "w").rglob("cleaned/**/*.parquet"))


def test_a_report_that_names_a_sealed_company_on_its_own_first_page_is_not_taken_over(four, tmp_path):
    work = tmp_path / "work"
    census, docs = passed_off(four, work, "reader", READER, n=1, states=SEALED, change=planted)
    make(four, tmp_path / "w", census=census, work=work)
    text = everything(tmp_path / "w")
    assert not figures(work, "reader") & numbers(text)
    assert tables.connect(tmp_path / "w").execute("select left_out from report where doc_id = $1", docs).fetchone() == ("check: identity",)


def test_the_audit_sees_a_sealed_company_by_itself(four, tmp_path, monkeypatch):
    """With the first door taken out, the last one still holds."""
    monkeypatch.setattr(raw, "whose", quiet)
    census, _ = passed_off(four, tmp_path / "work", "reader", SEALED, n=1)
    with pytest.raises(wb.Refused, match="line: 1 sealed companies; annual: 1 sealed companies; in_year: 1 sealed"):
        make(four, tmp_path / "w", census=census, work=tmp_path / "work")
    assert not (tmp_path / "w" / "current.json").exists()


@pytest.mark.parametrize("who, says", [(SEALED, "emission: 1 sealed"), ("E99999", "does not name"), (READER, None)])
def test_emissions_pass_the_same_door(four, copy, tmp_path, who, says):
    path = tmp_path / "emission.csv"
    path.write_text(",".join(wb.EMISSION) + f"\n{who},000012345,,名前,2022,total,basic,,withheld,old,code,2024-03-01,a.xlsx,{'0' * 64},7\n", encoding="utf-8")
    assert tables.connect(copy).execute("select count(*) from emission").fetchone() == (0,), "no file yet: an empty table"
    if says:
        with pytest.raises(wb.Refused, match=says):
            make(four, copy, emissions=path)
    else:
        make(four, copy, emissions=path)
        assert tables.connect(copy).execute("select t_co2e, state from emission").fetchall() == [(None, "withheld")], "not stated is not zero"


def test_after_the_opening_only_the_very_lines_that_were_sealed(four, tmp_path):
    work, manifest = tmp_path / "work", tmp_path / "seal.json"
    census, docs = passed_off(four, work, "sealed", SEALED, n=1)
    manifest.write_text(json.dumps(seal.manifest(work / "parts" / "sealed")), encoding="utf-8")
    go = lambda: make(four, tmp_path / "w", census=census, work=work, manifest=manifest)  # noqa: E731
    with pytest.raises(seal.Sealed, match="not finished"):
        go()
    sealed, opened = fe.Parts(work, "sealed"), fe.Parts(work, "opened")
    lines = seal._unwrap((sealed.root / sealed.ledgers()[0]["file"]).read_bytes())
    opened.write(1, gzip.decompress(lines).decode(), {}, sealed.ledgers()[0]["reports"])
    manifest.with_name("OPENED.json").write_text(json.dumps({"manifest_sha256": seal.sha(manifest)}), encoding="utf-8")
    manifest.with_name("OPENING.json").write_text(json.dumps({"finished": None}), encoding="utf-8")
    with pytest.raises(seal.Sealed, match="not finished"):
        go()
    manifest.with_name("OPENING.json").write_text(json.dumps({"finished": {"at": "2027-02-28"}}), encoding="utf-8")
    assert go()["opened"] and tables.connect(tmp_path / "w").execute("select count(*) from annual where doc_id = $1", docs).fetchone()[0] > 0
    opened.write(1, gzip.decompress(lines).decode() + "more\ta\tb\tc\td\n", {}, sealed.ledgers()[0]["reports"])
    with pytest.raises(seal.Sealed, match="not those that were sealed"):
        go()


def test_a_folder_for_the_models_has_the_files_they_read(built, tmp_path):
    con, read = tables.connect(built[0]), lambda *name: tmp_path.joinpath(*name).read_text(encoding="utf-8")
    panel.write(con, "known", tmp_path / "p")
    assert read("p", "history", "facts.csv") == tables.to_csv(con, "annual")
    assert {r["code"] for r in csv.DictReader(io.StringIO(read("p", "companies.csv")))} == CODES
    panel.write(con, "reader", tmp_path / "none")
    assert read("none", "history", "facts.csv").count("\n") == 1
    panel.write(con, "known", tmp_path / "last", "2026-12-31")
    assert read("last", "inyear", "facts.csv") == tables.to_csv(con, "in_year"), "on the last day the replay is the table"
    panel.write(con, "known", tmp_path / "early", "2019-01-31")
    assert max(r["filed_on"] for r in csv.DictReader(io.StringIO(read("early", "inyear", "facts.csv")))) <= "2019-01-31"


def test_a_whole_invented_fetch_ends_in_tables(tmp_path):
    """What market/fetch.py leaves behind is what the build takes: ten invented years, one wrong profit planted in each group (market/rehearse.py)."""
    assert rehearse.expect(tmp_path / "work", synthetic.generate(), quiet) == []
    snap = wb.build(tmp_path / "w", census=tmp_path / "work" / "census", work=tmp_path / "work", folders=(), jobs=1, say=quiet)
    con = tables.connect(tmp_path / "w")
    said = con.execute("select grp, status, left_out, count(*) from report group by all order by all").fetchall()
    held = {g: len(fe.Parts(tmp_path / "work", g).reports()) for g in ("reader", "workshop", "sealed")}
    assert {(g, s, w): n for g, s, w, n in said if s != "not_fetched"} == {
        ("reader", "held", "check: profit"): 1, ("workshop", "held", "check: profit"): 1, ("sealed", "sealed", None): held["sealed"],
        ("reader", "held", None): held["reader"] - 1, ("workshop", "held", None): held["workshop"] - 1}
    assert snap["rows"]["annual"] > 1000 and not con.execute("select 1 from annual join report using (doc_id) where grp = 'sealed' or left_out is not null").fetchall()
