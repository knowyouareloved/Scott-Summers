"""The loader of the ministry's files, on invented workbooks with the columns of the FY2020 report."""
import csv
import gzip
import io
import json

import pytest

openpyxl = pytest.importorskip("openpyxl")

from emissions import fetch, load, match     # noqa: E402
from market import split     # noqa: E402

TOP = ["排出\n年度", "特定排出者コード", "特定排出者名", "合計\n（tCO２）", "エネルギー起源CO₂", "非エネルギー起源CO₂", "非エネルギー起源CO₂（廃棄物の原燃料使用）",
       "CH₄", "N₂O", "HFC", "PFC", "SF₆", "NF₃", "＜参考＞エネルギー起源CO₂（発電所等配分前）", "調整後温室効果ガス排出量", "関連情報掲載頁"]


CODES = {g: next(c for c in (f"E{n:05d}" for n in range(1, 99999)) if split.group(c) == g) for g in split.GROUPS}


def code_of(group):
    return CODES[group]


class Names(match.Matcher):
    """Three real codes under invented names."""
    def __init__(self):
        self.names = {code: {match.key(name): "2026-11-13"} for code, name in
                      ((code_of("known"), "株式会社あか"), (code_of("reader"), "株式会社あお"), (code_of("sealed"), "株式会社ひみつ"))}
        self.by_number = {"1234567890123": code_of("reader")}
        self.numbered = frozenset(self.by_number.values())
        self._by_name, self.settled, self.shared = {}, {}, set()


def rows(year=2020, scale=1.0):
    names = ["株式会社あか", "株式会社　あお", "株式会社ひみつ", "株式会社だれか"]
    out = []
    for i, name in enumerate(names):
        a, b = round(7000 * (i + 1) * scale), round(3100 * scale)
        out.append([year, f"0{i}1234567", name, a + b, a, None, "-", b, None, None, None, None, None, None, a, ""])
    return out


def book(body, top=TOP, extra=True):
    b = openpyxl.Workbook()
    if extra:
        b.active.title = "業種別"
        b.active.append(["業種", "合計"])
    s = b.create_sheet("①－１")
    s.append(["①－１　特定事業所排出者"])
    s.append(top)
    for r in body:
        s.append(r)
    out = io.BytesIO()
    b.save(out)
    return out.getvalue()


def work(tmp_path, files):
    w = tmp_path / "work"
    for year, day, data in files:
        fetch.put(w, year, data, f"https://policies.env.go.jp/{year}/{day}", day, "2026-12-28")
    return w


def run(tmp_path, files, **more):
    out = tmp_path / "out"
    said = load.build(work(tmp_path, files), out, more.pop("matcher", Names()), fewest=1)
    with gzip.open(out / "emission.csv.gz", "rt", encoding="utf-8", newline="") as f:
        return said, list(csv.DictReader(f))


def test_only_companies_that_may_be_seen(tmp_path):
    said, got = run(tmp_path, [(2020, "2023-10-27", book(rows()))])
    assert {r["edinet_code"] for r in got} == {code_of("known"), code_of("reader")}
    text = json.dumps(got, ensure_ascii=False) + (tmp_path / "out" / "summary.json").read_text(encoding="utf-8")
    assert "ひみつ" not in text and "だれか" not in text and "24100" not in text and "31100" not in text
    note = said["files"][0]
    assert note["groups"] == {"known": 1, "reader": 1, "sealed": 1} and note["match"] == {"name": 3, "not matched: none": 1}
    assert note["headings_not_used"] == ["関連情報掲載頁"]
    one = {(r["scope"], r["basis"]): r for r in got if r["edinet_code"] == code_of("known")}
    assert one.keys() == {("total", "basic"), ("total", "adjusted"), ("energy_co2", "basic"), ("ch4", "basic")}
    total = one["total", "basic"]
    assert (total["t_co2e"], total["state"], total["method"], total["known_from"], total["source_row"]) == ("10100", "stated", "old", "2023-10-27", "3")
    assert list(total) == load.COLUMNS and total["emitter_code"] == "001234567"


def test_same_input_same_bytes_and_a_second_run_adds_nothing(tmp_path):
    files = [(2020, "2023-10-27", book(rows()))]
    run(tmp_path, files)
    a = (tmp_path / "out" / "emission.csv.gz").read_bytes()
    run(tmp_path, files)
    assert (tmp_path / "out" / "emission.csv.gz").read_bytes() == a


def test_a_corrected_file_is_a_second_row_and_the_first_stays(tmp_path):
    run(tmp_path, [(2020, "2023-10-27", book(rows()))])
    new = rows()
    new[0][3] += 500
    new[0][4] += 500
    (tmp_path / "work" / "files.json").unlink()         # the next run has only the new file
    _, got = run(tmp_path, [(2020, "2025-01-15", book(new))])
    total = [(r["known_from"], r["t_co2e"]) for r in got if r["edinet_code"] == code_of("known") and (r["scope"], r["basis"]) == ("total", "basic")]
    assert total == [("2023-10-27", "10100"), ("2025-01-15", "10600")]
    other = [r for r in got if r["edinet_code"] == code_of("reader") and r["scope"] == "total" and r["basis"] == "basic"]
    assert len(other) == 1          # repeated unchanged: known since the first file


def test_withheld_and_blank_are_not_zero(tmp_path):
    body = rows()
    for i in (3, 4, 7, 14):
        body[0][i] = "非公表"
    body[1][5] = 0
    _, got = run(tmp_path, [(2020, "2023-10-27", book(body))])
    mine = [r for r in got if r["edinet_code"] == code_of("known")]
    assert mine and all((r["t_co2e"], r["state"]) == ("", "withheld") for r in mine)
    zero = [r for r in got if r["edinet_code"] == code_of("reader") and r["scope"] == "non_energy_co2"]
    assert [(r["t_co2e"], r["state"]) for r in zero] == [("0", "stated")]


def test_codes_that_excel_took_for_numbers(tmp_path):
    body = rows()
    for r in body:
        r[1] = int(r[1])
    _, got = run(tmp_path, [(2020, "2023-10-27", book(body))])
    assert {len(r["emitter_code"]) for r in got} == {9}


def test_a_heading_over_two_rows(tmp_path):
    top = ["", "", "", "温室効果ガス算定排出量", *[""] * 12]
    body = [["排出年度", "特定排出者コード", "特定排出者名", "温室効果ガス算定排出量", *[""] * 12], ["", "", "", *TOP[3:]], *rows()]
    _, got = run(tmp_path, [(2020, "2023-10-27", book(body, top))])
    assert {r["scope"] for r in got} == {"total", "energy_co2", "ch4"}


def test_corporate_number_settles_a_shared_name_in_other_years(tmp_path):
    old, new = rows(), rows(2021)
    old[1][2] = new[1][2] = "株式会社よそ（愛知県）"
    top = [*TOP, "法人番号"]
    for r in new:
        r.append(None)
    new[1][-1] = 1234567890123
    _, got = run(tmp_path, [(2020, "2023-10-27", book(old)), (2021, "2024-06-01", book(new, top))])
    assert {(r["fiscal_year"], r["match"]) for r in got if r["edinet_code"] == code_of("reader")} == {("2020", "emitter_code"), ("2021", "corporate_number")}


def change(what):
    body, top = rows(), list(TOP)
    if what == "wrong year":
        body[2][0] = 2019
    elif what == "twice":
        body += [list(r) for r in body]
    elif what == "no code":
        body[2][1] = None
    elif what == "short code":
        body[2][1] = "12345"
    elif what == "unknown sign":
        body[2][4] = "約7001"
    elif what == "below zero":
        body[2][4] = -7001
    elif what == "sum":
        body[2][3] = 70010
    elif what == "column gone":
        top[7] = "メタン"
    elif what == "column twice":
        top[8] = "CH4"
    return book(body, top)


@pytest.mark.parametrize("what", ["wrong year", "twice", "no code", "short code", "unknown sign", "below zero", "sum", "column gone", "column twice"])
def test_a_fault_stops_the_load_and_the_message_holds_no_figure(tmp_path, what):
    with pytest.raises(load.Refused) as e:
        run(tmp_path, [(2020, "2023-10-27", change(what))])
    assert "7001" not in str(e.value) and "24100" not in str(e.value)
    assert not (tmp_path / "out" / "emission.csv.gz").exists()


def test_two_tables_of_emitters_are_not_guessed_between(tmp_path):
    b = openpyxl.load_workbook(io.BytesIO(book(rows())))
    b.copy_worksheet(b["①－１"])
    out = io.BytesIO()
    b.save(out)
    with pytest.raises(load.Refused, match="2 sheets"):
        run(tmp_path, [(2020, "2023-10-27", out.getvalue())])


def test_another_unit_is_seen_but_not_the_change_of_method(tmp_path):
    with pytest.raises(load.Refused, match="middle emitter"):
        run(tmp_path, [(2019, "2023-10-27", book(rows(2019))), (2020, "2023-10-27", book(rows(scale=0.1)))])
    load.steady({2022: {"a": 100.0}, 2023: {"a": 60.0}})


def test_the_number_of_emitters_is_held_against_the_ministrys():
    some = load.read(book(rows()), 2020)[0]
    with pytest.raises(load.Refused, match="4 emitters, expected about 11866"):
        load.check(some, "11866", 1)
    with pytest.raises(load.Refused, match="at least 5000"):
        load.check(some, "", load.FEWEST)


def test_a_changed_byte_is_seen(tmp_path):
    w = work(tmp_path, [(2020, "2023-10-27", book(rows()))])
    path = next(w.glob("*.xlsx"))
    path.write_bytes(path.read_bytes() + b"x")
    with pytest.raises(load.Refused, match="not the one that was taken"):
        load.build(w, tmp_path / "out", Names(), fewest=1)


# -- fetch ------------------------------------------------------------------------
class Answer:
    def __init__(self, status, content=b""):
        self.status_code, self.content = status, content


class Session:
    def __init__(self, *answers):
        self.answers, self.asked = list(answers), []

    def get(self, url, **more):
        assert more["allow_redirects"] is False
        self.asked.append(url)
        return self.answers.pop(0)


def test_fetch_stops_at_the_first_refusal(tmp_path, capsys):
    s, rests = Session(Answer(200, book(rows())), Answer(403), Answer(200)), []
    assert fetch.main(["--work", str(tmp_path)], s, rests.append) == 1
    assert len(s.asked) == 2 and rests == [fetch.REST] and "HTTP 403" in capsys.readouterr().err
    assert [f["fiscal_year"] for f in json.loads((tmp_path / "files.json").read_text())] == [2009]


def test_fetch_asks_only_the_ministry():
    with pytest.raises(ValueError):
        fetch.ask(Session(), "https://policies.env.go.jp.example.org/x.xlsx")
    assert all(s["url"].startswith(f"https://{fetch.HOST}/") for s in fetch.sources().values() if s["url"])


def test_a_file_changed_at_its_address_is_known_from_today(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch, "known", lambda: [{"url": "u", "fiscal_year": 2020, "sha256": "another", "known_from": "2023-10-27"}])
    fetch.put(tmp_path, 2020, book(rows()), "u", "2023-10-27", "2026-12-28")
    assert json.loads((tmp_path / "files.json").read_text())[0]["known_from"] == "2026-12-28"


def test_the_same_file_taken_again_keeps_its_day(tmp_path, monkeypatch):
    data, out = book(rows()), tmp_path / "out"
    monkeypatch.setattr(fetch, "SUMMARY", out / "summary.json")
    said = []
    for n, day in enumerate(("2026-12-28", "2027-02-01")):
        fetch.put(tmp_path / str(n), 2020, data, fetch.PAGE, "", day)
        said.append(load.build(tmp_path / str(n), out, Names(), fewest=1)["files"][0]["known_from"])
    assert said == ["2026-12-28"] * 2


def test_a_second_run_on_another_day_changes_no_byte(tmp_path, monkeypatch):
    """The workflow says "nothing new" and opens no pull request only if the two files are the same."""
    data, out, seen = book(rows()), tmp_path / "out", []
    monkeypatch.setattr(fetch, "SUMMARY", out / "summary.json")
    for n, day in enumerate(("2026-12-28", "2027-02-01")):
        fetch.put(tmp_path / str(n), 2020, data, "u", "2023-10-27", day)
        load.build(tmp_path / str(n), out, Names(), fewest=1)
        seen.append({p.name: p.read_bytes() for p in out.iterdir()})
    assert seen[0] == seen[1]


def test_a_page_in_place_of_a_file_is_refused(tmp_path):
    with pytest.raises(ValueError, match="not an Excel file"):
        fetch.put(tmp_path, 2020, b"<html>", "u", "2023-10-27", "2026-12-28")
    assert not (tmp_path / "files.json").exists()


# The ministry's own files, seen on 28 December 2026: two rows of headings, notes behind them, the total under another name after the gases.
ABOVE = ["排出\n年度", "特定排出\n者コード", "特定排出者名", "温室効果ガス算定排出量（単位：tCO2）", *[None] * 9, "合計(tCO2)", None, "関連\n情報\n提出の\n有無", "排出量関連情報"]
BELOW = [None, None, None, "ｴﾈﾙｷﾞｰ\n起源CO2", "非ｴﾈﾙｷﾞｰ\n起源CO2", "非ｴﾈﾙｷﾞｰ起源CO2\n(廃棄物の原燃料使用)\n(注１)", "CH4", "N2O", "HFC", "PFC", "SF6", "NF3",
         "＜参考＞\nｴﾈﾙｷﾞｰ\n起源CO2\n(発電所等配分前)(注２)", "調整前温室効果ガス排出量(注３)", "調整後温室効果ガス排出量(注４)", None, "１．増減の状況に関する情報"]


def real(body, below=BELOW):
    """Rows of rows() in the order of the ministry's files, codes as numbers."""
    return book([below] + [[y, int(code), name, *gases, before, total, adjusted, None, None] for y, code, name, total, *gases, before, adjusted, _ in body], top=ABOVE)


def test_the_ministrys_layout(tmp_path):
    _, former = run(tmp_path / "a", [(2020, "2023-10-27", book(rows()))])
    keep = [c for c in load.COLUMNS if c not in ("source_sha256", "source_file", "source_row")]
    for name, below in (("b", BELOW), ("c", [None, None, None, None, *BELOW[4:]])):     # FY2018 does not name the first gas
        said, got = run(tmp_path / name, [(2020, "2023-10-27", real(rows(), below))])
        assert [[r[c] for c in keep] for r in got] == [[r[c] for c in keep] for r in former]
        assert said["files"][0]["left_out_sum"] == said["files"][0]["listed_twice"] == 0


def test_a_first_column_that_is_no_gas_is_found_out(tmp_path):
    body = rows()
    for r in body:
        r[4] = r[3] + 500       # the unnamed column holds something else than the energy CO2
    with pytest.raises(load.Refused, match="miss the total for 4 of 4"):
        run(tmp_path, [(2020, "2023-10-27", real(body, [None, None, None, None, *BELOW[4:]]))])


def test_an_emitter_listed_twice_is_left_out_and_counted(tmp_path):
    body = rows()
    body.append([*body[0][:3], 1, 1, *body[0][5:]])
    said, got = run(tmp_path, [(2020, "2023-10-27", book(body))])
    assert said["files"][0]["listed_twice"] == 1 and {r["edinet_code"] for r in got} == {code_of("reader")}


def test_a_shared_name_without_its_mark_is_no_match(tmp_path):
    """FY2015 and FY2018 print two emitters of one name without the mark; and one of them alone is no better known."""
    marked, unmarked, alone = rows(2019), rows(2018), rows(2017)
    marked[0][2] = "株式会社あか（東京都）"
    unmarked.append([2018, "091234567", *rows()[1][2:]])        # a second あお
    _, got = run(tmp_path, [(y, "2023-10-27", book(b)) for y, b in ((2017, alone), (2018, unmarked), (2019, marked))])
    assert not got or {r["edinet_code"] for r in got} == set()
