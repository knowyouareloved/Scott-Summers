"""Emitter to EDINET code: the rule, and the names read by hand."""
import csv

import pytest

from emissions import match


@pytest.fixture(scope="module")
def real():
    return match.Matcher()


def test_what_is_the_same_name():
    assert match.key("株式会社　サカタのタネ") == match.key("（株）サカタのタネ") == match.key("㈱ｻｶﾀのタネ".replace("ｻｶﾀ", "サカタ"))
    assert match.key("株式会社ホットマン") != match.key("ホットマン株式会社")
    assert match.key("株式会社バロー") != match.key("株式会社バローホールディングス")


def test_a_name_counts_at_its_time(real):
    m = object.__new__(match.Matcher)
    m.names = {"E1": {match.key("甲株式会社"): "2020-02-14", match.key("甲ホールディングス株式会社"): "2026-11-13"}}
    m.by_number, m.numbered, m._by_name, m.settled, m.shared = {"9" * 13: "E1"}, frozenset({"E1"}), {}, {}, set()
    assert m.find("甲株式会社", 2015) == m.find("甲株式会社", 2018) == ("E1", "name")
    assert m.find("甲株式会社", 2019) == ("", "none")           # by July 2020 the name is a subsidiary's
    assert m.find("甲ホールディングス株式会社", 2019) == ("E1", "name")
    assert m.find("甲ホールディングス株式会社", 2030) == ("E1", "name")      # after the last report: its last name
    assert m.find("甲株式会社", 2018, "1" * 13) == ("", "other_number")
    m.names["E2"] = {match.key("甲株式会社"): "2026-11-13"}
    m._by_name = {}
    assert m.find("甲株式会社", 2018) == ("", "ambiguous")


def test_a_later_name_printed_beside_old_reports_does_not_count(real):
    """Inpex took its present name in April 2021; the lists show it from 2017 on."""
    assert real.find("国際石油開発帝石株式会社", 2018)[1] == "name"
    assert real.find("株式会社ＩＮＰＥＸ", 2018) == ("", "none")
    assert real.find("株式会社ＩＮＰＥＸ", 2021)[0] == real.find("国際石油開発帝石株式会社", 2018)[0]


def test_a_shared_name_is_not_guessed(real):
    assert real.find("株式会社マキタ(愛知県)", 2020) == ("", "shared_name")
    assert real.find("株式会社トーカイ（香川県）", 2020) == ("", "shared_name")


def test_the_sample_gives_what_the_document_says(real):
    assert match.judge(real) == {"read": 419, "companies": 50, "matched": 46, "wrong": 0, "missed": 4}
    low, high = match.wilson(0, 46)
    assert low == 0 and round(high, 3) == 0.077
    assert [round(x, 3) for x in match.wilson(4, 50)] == [0.032, 0.188]
    with match.SAMPLE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len({r["emitter_code"] for r in rows}) == 419 and all(len(r["emitter_code"]) == 9 for r in rows)


def test_corporate_numbers_are_whole_and_unique():
    with match.NUMBERS.open(encoding="utf-8", newline="") as f:
        numbers = [r["corporate_number"] for r in csv.DictReader(f) if r["corporate_number"]]
    assert len(numbers) == len(set(numbers)) == 4393 and all(len(n) == 13 and n.isdigit() for n in numbers)


def test_most_companies_have_group_accounts():
    from market import split
    assert sum(match.one_entity(c) for c in split.known_filers()) == 5
