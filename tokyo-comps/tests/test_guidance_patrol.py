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
