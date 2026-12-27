"""guidance/entry.py: two readers, one release, and no number that nobody can vouch for. Every company here is invented."""
from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path

import pytest

from guidance import entry as g

FYE = "2027-03-31"
HALF = {"R": 480_123_456_789, "O": 24_000_400_000}
WANTED = {(c, FYE): {"known_on": "2026-11-12", "half": dict(HALF)} for c in ("0001", "0002", "0003")}
YES = {"code": "0001", "robots": "open", "robots_read_on": "2026-12-27", "terms": "asks for the source", "terms_address": "https://example.com/terms",
       "terms_read_on": "2026-12-27", "verdict": "yes", "decided_by": "Somebody", "decided_on": "2026-12-28", "note": ""}
ROW = {
    "code": "0001", "fiscal_year_end": FYE, "release": "H1", "said_on": "2026-11-05", "period_end": FYE, "standard": "IFRS", "scope": "consolidated",
    "unit": "million", "revised": "no", "sales_label": "売上収益", "sales_kind": "point", "sales_low": "1,000,000", "sales_high": "",
    "sales_half": "480,123", "profit_label": "営業利益", "profit_kind": "point", "profit_low": "50,000", "profit_high": "", "profit_half": "24,000",
    "page": "1", "address": "https://example.com/a.pdf", "sha256": "a" * 64, "read_on": "2026-12-28",
    "watched_until": "2026-12-28", "note": ""}
NOTICE = {**ROW, "release": "N1", "said_on": "2026-11-20", "revised": "yes", "sales_low": "1,020,000", "sales_half": "", "profit_low": "45,000", "profit_half": ""}


def write(path: Path, columns, rows) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(g.as_csv(rows, columns), encoding="utf-8")


def folder(tmp: Path, a, b, sources=(YES,), decisions=()) -> Path:
    write(tmp / "sources.csv", g.SOURCE_COLUMNS, sources)
    write(tmp / "readings/A.csv", g.READING_COLUMNS, a)
    write(tmp / "readings/B.csv", g.READING_COLUMNS, b)
    write(tmp / "decisions.csv", g.DECISION_COLUMNS, decisions)
    return tmp


def decision(field: str, value: str, release: str = "H1") -> dict[str, str]:
    return {"code": "0001", "fiscal_year_end": FYE, "release": release, "field": field, "value": value,
            "decided_by": "Somebody", "decided_on": "2026-12-29", "reason": "looked at the page again"}


def merged(tmp, a, b=None, **k):
    return g.merge(folder(tmp, a, a if b is None else b, **k), WANTED)


def test_two_equal_entries_make_a_number_with_its_origin(tmp_path):
    numbers, disputes, cover = merged(tmp_path, [ROW], [{**ROW, "sales_low": "1000000", "note": "typed without commas", "read_on": "2026-12-29"}])
    assert not disputes
    sales, profit = numbers
    assert (sales["low"], sales["high"], sales["middle"], sales["usable"], sales["half_check"]) == (10**12, 10**12, 10**12, "yes", "match")
    assert (profit["middle"], profit["label"], profit["page"], profit["sha256"]) == (5 * 10**10, "営業利益", "1", "a" * 64)
    assert cover["states"] == {"agreed": 1, "no_decision_on_terms": 2}
    assert cover["two_readings"] == {"releases_read_twice": 1, "fields_compared": 18, "fields_that_differed": 0}


@pytest.mark.parametrize("source", [
    None, {**YES, "verdict": ""}, {**YES, "verdict": "unclear"}, {**YES, "verdict": "no"}, {**YES, "decided_by": ""}, {**YES, "terms_read_on": ""}])
def test_no_reading_without_a_yes_that_somebody_gave(tmp_path, source):
    with pytest.raises(g.EntryError):
        merged(tmp_path, [ROW], sources=[source] if source else [])


@pytest.mark.parametrize("change", [
    {"sales_low": "1,000,001"}, {"unit": "hundred_million", "sales_half": "4,801", "profit_half": "240"}, {"said_on": "2026-11-06"}, {"page": "2"},
    {"profit_label": "事業利益"}, {"sha256": "b" * 64}, {"scope": "nonconsolidated"}, {"revised": "yes"}])
def test_every_difference_is_open_until_a_person_decides(tmp_path, change):
    numbers, disputes, cover = merged(tmp_path, [ROW], [{**ROW, **change}])
    assert numbers == [] and {d["field"] for d in disputes} >= {next(iter(change))} - {"unit"}
    assert cover["states"]["open_dispute"] == 1


def test_a_decision_settles_and_says_so_and_an_idle_one_is_an_error(tmp_path):
    other = {**ROW, "sales_low": "1,100,000"}
    numbers, disputes, _ = merged(tmp_path, [ROW], [other], decisions=[decision("sales_low", "1,100,000")])
    assert not disputes and numbers[0]["middle"] == 11 * 10**11 and numbers[0]["settled_by_hand"] == "sales_low"
    with pytest.raises(g.EntryError, match="nothing to decide"):
        merged(tmp_path, [ROW], decisions=[decision("sales_low", "1,100,000")])
    with pytest.raises(g.EntryError, match="who decided"):
        merged(tmp_path, [ROW], [other], decisions=[{**decision("sales_low", "1,100,000"), "reason": ""}])


def test_what_one_reader_read_is_not_a_number(tmp_path):
    numbers, disputes, _ = merged(tmp_path, [ROW], [])
    assert numbers == [] and disputes[0]["what"] == "read by A only"


@pytest.mark.parametrize("change, usable, check", [
    ({"sales_half": "480,124"}, "yes", "match"),          # rounded up by the company
    ({"sales_half": "480,125"}, "no", "differs"),
    ({"sales_half": "470,000"}, "no", "differs")])
def test_a_number_counts_only_beside_the_half_year_we_hold(tmp_path, change, usable, check):
    sales, profit = merged(tmp_path, [{**ROW, **change}])[0]
    assert (sales["usable"], sales["half_check"]) == (usable, check)
    assert sales["why_not"] == ("" if usable == "yes" else "other_measure")
    assert profit["usable"] == "yes"


def test_nine_months_are_never_a_year(tmp_path):
    nine = {**ROW, "period_end": "2026-12-31", "sales_kind": "other_period", "profit_kind": "other_period", "sales_low": "", "profit_low": ""}
    numbers, _, cover = merged(tmp_path, [nine])
    assert [(r["kind"], r["middle"], r["usable"], r["why_not"]) for r in numbers] == [("other_period", "", "no", "other_period")] * 2
    assert cover["standing_on_the_filing_day"]["R"] == {"nothing_read": 2, "other_period": 1}
    with pytest.raises(g.EntryError, match="ends with the fiscal year"):
        merged(tmp_path, [{**ROW, "period_end": "2026-12-31"}])


def test_a_range_has_a_middle_and_words_have_no_number(tmp_path):
    r = {**ROW, "sales_kind": "range", "sales_low": "980,000", "sales_high": "1,000,000", "profit_kind": "words", "profit_low": ""}
    sales, profit = merged(tmp_path, [r])[0]
    assert (sales["low"], sales["high"], sales["middle"], sales["usable"]) == (98 * 10**10, 10**12, 99 * 10**10, "yes")
    assert (profit["middle"], profit["usable"], profit["why_not"]) == ("", "no", "words")


@pytest.mark.parametrize("change, says", [
    ({"sales_kind": "range"}, "both ends"), ({"sales_kind": "range", "sales_high": "900,000"}, "not below"), ({"sales_high": "1"}, "stays empty"),
    ({"profit_kind": "none"}, "carries no number"), ({"profit_half": ""}, "profit_half"), ({"sales_low": "about 5"}, "not a figure"),
    ({"unit": "oku"}, "unit"), ({"said_on": "2026-02-30"}, "no such day"), ({"said_on": "2027-01-05"}, "read before"), ({"watched_until": "2026-12-29"}, "watched_until"), ({"watched_until": "2026-11-04"}, "watched_until"), ({"page": "0"}, "page"),
    ({"address": "http://example.com"}, "https"), ({"sha256": "abc"}, "sha256"), ({"fiscal_year_end": "2026-03-31"}, "no such company-year"),
    ({"release": "FY"}, "release"), ({"sales_low": "0.0000001"}, "whole number of yen")])
def test_an_impossible_entry_is_refused_and_no_figure_is_printed(tmp_path, change, says):
    with pytest.raises(g.EntryError, match=says) as e:
        merged(tmp_path, [{**ROW, **change}])
    assert "1,000,000" not in str(e.value) and "50,000" not in str(e.value)


def test_an_odd_share_of_the_year_needs_a_second_look(tmp_path):
    odd = {**ROW, "sales_low": "10,000,000"}                    # both readers wrote one zero too many
    numbers, disputes, _ = merged(tmp_path, [odd])
    assert numbers == [] and disputes[0]["field"] == "sales_share"
    numbers, disputes, _ = merged(tmp_path, [odd], decisions=[decision("sales_share", "confirmed")])
    assert numbers[0]["usable"] == "yes" and not disputes


def test_the_last_word_by_a_day_counts_whatever_it_is(tmp_path):
    gone = {**NOTICE, "release": "N2", "said_on": "2026-12-01", "sales_kind": "withdrawn", "sales_low": "", "profit_kind": "withdrawn", "profit_low": ""}
    numbers, _, _ = merged(tmp_path, [gone, NOTICE, ROW])       # the order in the file does not matter
    on = lambda d: g.standing_on(numbers, "0001", FYE, "R", d)
    assert on("2026-11-04") is None
    assert on("2026-11-19")["middle"] == 10**12 and on("2026-11-20")["middle"] == 102 * 10**10
    assert on("2026-12-31")["kind"] == "withdrawn" and on("2026-12-31")["usable"] == "no"
    assert [r["change"] for r in numbers if r["target"] == "R"] == ["first_read", "raised", ""]
    assert [r["change"] for r in numbers if r["target"] == "O"] == ["first_read", "lowered", ""]


def test_a_notice_leans_on_the_release_whose_half_year_was_checked(tmp_path):
    assert {r["usable"] for r in merged(tmp_path, [ROW, NOTICE])[0]} == {"yes"}
    other = {**NOTICE, "profit_label": "コア営業利益"}
    last = [r for r in merged(tmp_path, [ROW, other])[0] if r["release"] == "N1" and r["target"] == "O"][0]
    assert (last["usable"], last["why_not"]) == ("no", "measure_not_checked")
    assert {r["why_not"] for r in merged(tmp_path, [NOTICE])[0]} == {"measure_not_checked"}


def test_an_open_newer_release_blocks_the_older_number(tmp_path):
    numbers, disputes, _ = merged(tmp_path, [ROW, NOTICE], [ROW, {**NOTICE, "sales_low": "1,030,000"}])
    assert len(disputes) == 1 and {(r["usable"], r["why_not"]) for r in numbers} == {("no", "open_dispute")}


@pytest.mark.parametrize("text, unit, yen", [("△1,234", "million", -1_234_000_000), ("▲5", "thousand", -5_000), ("−7", "yen", -7),
                                             ("１２３", "million", 123_000_000), ("4,801.5", "hundred_million", 480_150_000_000)])
def test_figures_as_companies_print_them(text, unit, yen):
    assert g.amount(text, unit) == yen


def record(tmp: Path) -> Path:
    path = tmp / "record/2026/forecasts.csv"
    path.parent.mkdir(parents=True)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(("entrant", "code", "fy_end", "target", "known_on", "ytd"))
        for (code, fye), c in WANTED.items():
            for t, v in c["half"].items():
                w.writerow(("rest", code, fye, t, c["known_on"], v))
    (path.parent / "SHA256SUMS").write_text(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  forecasts.csv\n")
    return tmp / "record"


def test_the_whole_way_from_the_form_to_the_check(tmp_path, capsys):
    where = folder(tmp_path / "g", [ROW], [ROW])
    run = lambda *a: g.main(["--folder", str(where), "--record", str(rec), *a])
    rec = record(tmp_path)
    assert run("sheet", "--reader", "A") == 1                    # an entry is never overwritten
    (where / "readings/A.csv").unlink()
    assert run("sheet", "--reader", "A") == 0
    form = (where / "readings/A.csv").read_text(encoding="utf-8")
    assert form.splitlines()[1].startswith(f"0001,{FYE},H1,,") and "480" not in form
    write(where / "readings/A.csv", g.READING_COLUMNS, [ROW])
    assert run("check") == 0 and run("compare", "--check") == 1
    assert run("compare") == 0 and run("compare", "--check") == 0
    assert json.loads((where / "coverage.json").read_text())["states"]["agreed"] == 1
    (rec / "2026/forecasts.csv").write_text("code\n")
    assert run("compare") == 1 and "not the locked file" in capsys.readouterr().err


def test_the_committed_folder():
    """What the repository holds: the files are what the entries give, and nobody was read without a yes."""
    wanted = g.locked(2026)
    assert len(wanted) == 123
    assert g.main(["compare", "--check"]) == 0
    yes = g.allowed(g.rows_of(g.FOLDER / "sources.csv", g.SOURCE_COLUMNS))
    read = {r["code"] for x in g.READERS for r in g.rows_of(g.FOLDER / f"readings/{x}.csv", g.READING_COLUMNS)}
    assert read <= yes


def test_small_print(tmp_path):
    """Each line here once passed with the rule it names taken out."""
    exact = {**ROW, "sales_half": "480,122.456789"}                                             # one whole unit away
    assert merged(tmp_path / "unit", [exact])[0][0]["half_check"] == "differs"
    assert merged(tmp_path / "today", [{**ROW, "read_on": ROW["said_on"], "watched_until": ROW["said_on"]}])[0][0]["usable"] == "yes"
    for name, change, says in (
            ("flat", {"sales_kind": "range", "sales_high": "1,000,000"}, "not below"),
            ("same end", {"sales_kind": "other_period", "sales_low": "", "profit_kind": "none", "profit_low": ""}, "that other period"),
            ("mixed", {"sales_kind": "other_period", "sales_low": "", "period_end": "2026-12-31"}, "one line is for the full year")):
        with pytest.raises(g.EntryError, match=says):
            merged(tmp_path / name, [{**ROW, **change}])
    _, disputes, _ = merged(tmp_path / "zero", [{**ROW, "sales_low": "0"}])
    assert [d["field"] for d in disputes] == ["sales_share"]


def test_nothing_stands_twice(tmp_path):
    with pytest.raises(g.EntryError, match="stands there twice"):
        merged(tmp_path / "source", [ROW], sources=[YES, YES])
    with pytest.raises(g.EntryError, match="entered twice"):
        merged(tmp_path / "entry", [ROW, ROW])
    d = decision("sales_low", "1,100,000")
    with pytest.raises(g.EntryError, match="decided twice"):
        merged(tmp_path / "decision", [ROW], [{**ROW, "sales_low": "1,100,000"}], decisions=[d, d])
    with pytest.raises(g.EntryError, match="not a day"):
        merged(tmp_path / "day", [ROW], [{**ROW, "sales_low": "1,100,000"}], decisions=[{**d, "decided_on": "yesterday"}])


def test_a_file_with_other_columns_or_a_torn_line_is_refused(tmp_path):
    where = folder(tmp_path, [ROW], [ROW])
    path = where / "readings/B.csv"
    whole = path.read_text(encoding="utf-8")
    path.write_text(whole.replace("sales_low,sales_high", "sales_high,sales_low", 1), encoding="utf-8")
    with pytest.raises(g.EntryError, match="columns are not"):
        g.merge(where, WANTED)
    path.write_text(whole.rstrip("\n")[:-8] + "\n", encoding="utf-8")
    with pytest.raises(g.EntryError, match="fewer fields"):
        g.merge(where, WANTED)


def test_ends_that_move_apart_are_neither_raised_nor_lowered(tmp_path):
    wide = {**NOTICE, "sales_kind": "range", "sales_low": "980,000", "sales_high": "1,020,000", "profit_low": "50,000"}
    changes = {r["target"]: r["change"] for r in merged(tmp_path, [ROW, wide])[0] if r["release"] == "N1"}
    assert changes == {"R": "other_ends", "O": "unchanged"}


def test_the_order_is_the_day_and_not_the_name_of_the_release(tmp_path):
    early = {**NOTICE, "said_on": "2026-08-20"}                # a notice before the half-year release
    numbers = merged(tmp_path, [ROW, early])[0]
    assert g.standing_on(numbers, "0001", FYE, "R", "2026-11-12")["release"] == "H1"
    assert g.standing_on(numbers, "0001", FYE, "R", "2026-11-04")["release"] == "N1"


def test_the_form_can_stop_after_the_first_ones(tmp_path):
    where = folder(tmp_path, [], [], sources=[{**YES, "code": c} for c in ("0001", "0002", "0003")])
    full, two = (g.sheet(where, WANTED, n).splitlines() for n in (None, 2))
    assert len(full) == 4 and two == full[:3]


def test_nobody_vouches_for_a_day_that_was_not_watched(tmp_path):
    """A notice both readers missed is the one mistake that two entries and the half-year check cannot see."""
    asked = lambda name, day_, a, b=None: g.standing_on(merged(tmp_path / name, a, b)[0], "0001", FYE, "R", day_)
    short = {**ROW, "watched_until": "2026-11-11"}
    said = asked("one", "2026-11-12", [ROW], [short])                           # the earlier of the two readers' days counts
    assert (said["usable"], said["why_not"], said["middle"]) == ("no", "later_notice_not_looked_for", 10**12)
    assert asked("until", "2026-11-11", [ROW], [short])["usable"] == "yes"
    never = {**ROW, "watched_until": ""}
    assert asked("never", "2026-11-05", [ROW], [never])["why_not"] == "later_notice_not_looked_for"
    assert asked("later", "2026-11-12", [never, NOTICE])["usable"] == "yes"     # whoever watched until December saw November too
    cover = merged(tmp_path / "count", [short])[2]
    assert cover["standing_on_the_filing_day"]["R"] == {"later_notice_not_looked_for": 1, "nothing_read": 2}
    words = {**never, "sales_kind": "words", "sales_low": ""}
    assert asked("words", "2026-11-12", [words])["why_not"] == "words"          # the plainer reason stays


def test_a_company_without_an_operating_profit_can_be_entered_as_it_prints(tmp_path):
    """Trading houses and others file none, and the locked record holds none for them: nobody has to type a figure that is not there."""
    wanted = {key: {**one, "half": {"R": HALF["R"]}} for key, one in WANTED.items()}
    bare = {**ROW, "profit_label": "", "profit_kind": "none", "profit_low": "", "profit_half": ""}
    numbers, disputes, _ = g.merge(folder(tmp_path / "a", [bare], [bare]), wanted)
    sales, profit = numbers
    assert not disputes and sales["usable"] == "yes" and profit["usable"] == "no" and profit["middle"] in ("", None)
    with pytest.raises(g.EntryError, match="profit_half"):                  # where the record holds one, it is asked for as before
        g.merge(folder(tmp_path / "b", [bare], [bare]), WANTED)
    with pytest.raises(g.EntryError, match="profit_half"):                  # and a forecast of it needs its half-year beside it
        some = {**bare, "profit_kind": "point", "profit_low": "50,000", "profit_label": "営業利益"}
        g.merge(folder(tmp_path / "c", [some], [some]), wanted)
