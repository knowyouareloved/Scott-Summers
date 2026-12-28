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
    m.names = {"E1": [("2017-01-01", match.key("甲株式会社")), ("2020-04-01", match.key("甲ホールディングス株式会社"))]}
    m.by_number, m.numbered, m._by_name, m.settled = {"9" * 13: "E1"}, frozenset({"E1"}), {}, {}
    assert m.find("甲株式会社", 2015) == m.find("甲株式会社", 2018) == ("E1", "name")
    assert m.find("甲株式会社", 2019) == ("", "none")           # by July 2020 the name is a subsidiary's
    assert m.find("甲ホールディングス株式会社", 2019) == ("E1", "name")
    assert m.find("甲株式会社", 2018, "1" * 13) == ("", "other_number")
    m.names["E2"] = [("2017-01-01", match.key("甲株式会社"))]
    m._by_name = {}
    assert m.find("甲株式会社", 2018) == ("", "ambiguous")


def test_a_shared_name_is_not_guessed(real):
    assert real.find("株式会社マキタ(愛知県)", 2020) == ("", "shared_name")
    assert real.find("株式会社トーカイ（香川県）", 2020) == ("", "shared_name")


def test_the_sample_gives_what_the_document_says(real):
    assert match.judge(real) == {"read": 300, "companies": 43, "matched": 38, "wrong": 0, "missed": 5}
    low, high = match.wilson(0, 38)
    assert low == 0 and round(high, 3) == 0.092
    with match.SAMPLE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len({r["emitter_code"] for r in rows}) == 300 and all(len(r["emitter_code"]) == 9 for r in rows)


def test_corporate_numbers_are_whole_and_unique():
    with match.NUMBERS.open(encoding="utf-8", newline="") as f:
        numbers = [r["corporate_number"] for r in csv.DictReader(f) if r["corporate_number"]]
    assert len(numbers) == len(set(numbers)) == 4393 and all(len(n) == 13 and n.isdigit() for n in numbers)


def test_most_companies_have_group_accounts():
    from market import split
    assert sum(match.one_entity(c) for c in split.known_filers()) == 5
