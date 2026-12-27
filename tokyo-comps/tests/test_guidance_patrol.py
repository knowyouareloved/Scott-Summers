"""What a patrol found in guidance/: entries, lock and score, on MADE-UP company numbers."""
import dataclasses
import datetime as dt
import json

import pytest

from arena import locking as arena
from arena.locking import LockError
from guidance import config, entry as g, locking
from test_guidance_entry import FYE, NOTICE, ROW, decision, merged
from test_guidance_record import arena_lock, make, rows_of  # noqa: F401


def test_a_settled_unit_does_not_turn_a_number_into_a_thousandth_of_itself(tmp_path):
    """Both say 1.02 trillion yen, one in millions and one in thousands. The person decides which unit is printed, and nothing else."""
    in_thousands = {**NOTICE, "unit": "thousand", "sales_low": "1,020,000,000", "profit_low": "45,000,000"}
    for printed in ("thousand", "million"):
        numbers, disputes, _ = merged(tmp_path / printed, [ROW, NOTICE], [ROW, in_thousands], decisions=[decision("unit", printed, "N1")])
        assert not disputes
        assert [r["middle"] for r in numbers if r["release"] == "N1"] == [1_020_000 * 10**6, 45_000 * 10**6]


@pytest.mark.parametrize("typed", ["1,23", "12,34,567", ",123", "1,,234", "0,123", "1.5.2", "(5)", "1 234", "1，23"])
def test_a_figure_with_its_commas_in_the_wrong_place_is_not_a_figure(typed):
    with pytest.raises(g.EntryError):
        g.amount(typed, "million")
    assert g.amount("１，２３４", "million") == 1234 * 10**6 and g.amount("△1,234,567", "thousand") == -1234567000 and g.amount("0", "yen") == 0


def test_notices_of_one_day_are_in_the_order_of_their_numbers(tmp_path):
    many = [{**NOTICE, "release": f"N{k}", "sales_low": str(1_000_000 + k)} for k in range(1, 11)]
    numbers, _, _ = merged(tmp_path, [ROW, *many])
    assert g.standing_on(numbers, "0001", FYE, "R", "2026-12-01")["release"] == "N10"


def test_a_lock_is_not_older_than_what_was_read_for_it(tmp_path, arena_lock):  # noqa: F811
    """A lock made in February and dated the 31st of January would give itself away here."""
    late = {"read_on": "2027-02-05", "watched_until": "2027-02-05"}
    with pytest.raises(LockError, match="after the day"):
        make(tmp_path, arena_lock, rows_of(arena_lock, c7203=late), day=dt.date(2027, 1, 31))


def test_the_last_day_is_the_31st_of_january(tmp_path, arena_lock):  # noqa: F811
    assert make(tmp_path / "a", arena_lock, rows_of(arena_lock), day=dt.date(2027, 1, 31)).meta["locked_on"] == "2027-01-31"
    with pytest.raises(LockError, match="no lock after"):
        make(tmp_path / "b", arena_lock, rows_of(arena_lock), day=dt.date(2027, 2, 1))


def test_an_arena_record_altered_together_with_its_own_checksums_is_noticed(tmp_path, arena_lock):  # noqa: F811
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    other = tmp_path / "arena"
    other.mkdir()
    for p in (arena.RECORD / "2026").iterdir():
        (other / p.name).write_bytes(p.read_bytes())
    meta = json.loads((other / "lock.json").read_text(encoding="utf-8"))
    meta["companies"][0]["set"] = "outside"
    (other / "lock.json").write_text(json.dumps(meta), encoding="utf-8")
    names = [line.split("  ", 1)[1] for line in (other / "SHA256SUMS").read_text().splitlines()]
    (other / "SHA256SUMS").write_text("".join(f"{arena.sha((other / n).read_bytes())}  {n}\n" for n in names))
    assert locking.moved(lock, arena.read(other), protocol=tmp_path / "GUIDANCE.md")[0]


@pytest.mark.parametrize("name, value", [("MIN_SCORED", 20), ("LEVEL", 0.10), ("MIN_INDUSTRIES", 5), ("BORROWED", (0.0, 0.01, 0.0, 0.01, 0.0))])
def test_a_rule_changed_after_the_lock_stops_the_score(tmp_path, arena_lock, monkeypatch, name, value):  # noqa: F811
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    assert locking.moved(lock, arena_lock, protocol=tmp_path / "GUIDANCE.md") == ([], [])
    monkeypatch.setattr(config, name, value)
    assert locking.moved(lock, arena_lock, protocol=tmp_path / "GUIDANCE.md")[0]


def test_how_the_plain_sum_did_for_the_companies_nobody_could_read_is_printed_beside_it(tmp_path, arena_lock):  # noqa: F811
    """docs/GUIDANCE.md, section 2: who is missing is not chance, so the reader is shown what was easy or hard about them."""
    from guidance import score
    from test_guidance_record import industry, outcomes_where
    unread = sorted(c["code"] for c in arena_lock.meta["companies"] if c["set"] == "evidence")[:30]
    lock = make(tmp_path, arena_lock, rows_of(arena_lock), no=unread)
    outcomes = outcomes_where(arena_lock, 1 / 1.01)                             # the plain sum is right for everybody ...
    outcomes = [dataclasses.replace(o, value=o.value * 1.1) if o.company["code"] in unread and o.target == "R" else o for o in outcomes]      # ... but for those
    beside = score.score(lock, arena_lock, outcomes, industry, closed=True)["plain_sum"]["R"]
    assert beside["counted"]["n"] == sum(c["why_not"] is None for c in lock.meta["companies"] if c["target"] == "R") and beside["not_counted"]["n"] == 119 - beside["counted"]["n"]
    assert beside["counted"]["mean_miss"] == pytest.approx(0, abs=1e-6) and beside["not_counted"]["mean_miss"] > 0.05
    assert score.score(lock, arena_lock, outcomes, industry, closed=False)["plain_sum"] is None
