"""Who may be looked at: every company that files with EDINET, sorted into three groups by its code alone.

    reader      1 in 10    the reader of filings is checked on them; anybody may look at any figure
    workshop    4 in 10    models of the whole market are built, compared and chosen on them
    sealed      5 in 10    opened once, by one command, after the protocol is public

The group is the SHA-256 of a fixed text and the EDINET code: nobody chose it, and anybody can repeat it. It was written before the
list of their filings was fetched and before any of their figures was read. The companies of the arena are outside the split (`used`): two studies have looked at them.
"""
from __future__ import annotations

import hashlib
import re
from typing import Collection

TEXT = "scott-summers/unseen/1|"
READER, WORKSHOP, SEALED, USED = "reader", "workshop", "sealed", "used"


def group(edinet_code: str, used: Collection[str] = ()) -> str:
    if not re.fullmatch(r"E\d{5}", edinet_code):
        raise ValueError(f"not an EDINET code: {edinet_code!r}")
    if edinet_code in used:
        return USED
    place = int.from_bytes(hashlib.sha256((TEXT + edinet_code).encode("ascii")).digest()[:8], "big") / 2 ** 64
    return READER if place < 0.1 else WORKSHOP if place < 0.5 else SEALED
