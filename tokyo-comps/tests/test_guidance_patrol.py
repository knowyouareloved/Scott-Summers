"""What a patrol found in guidance/: entries, lock and score, on MADE-UP company numbers."""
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
