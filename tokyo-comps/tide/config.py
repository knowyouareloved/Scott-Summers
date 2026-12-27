"""What docs/TIDE.md, Part I, fixes, as constants. Written before the first table; a change is a deviation and is listed there."""
from __future__ import annotations

import datetime as dt

YEARS = tuple(range(2019, 2026))                # fiscal years replayed: the workshop
OPEN_YEAR = 2026                                # the year in progress: shown, never scored
PANEL_DAY = dt.date(2026, 12, 24)               # the last day the frozen panel knows
OPENS = (7, 1)                                  # 1 July of Y, unless the last base report came later
NAMED = {"1 Jul": (0, 7, 1), "31 Aug": (0, 8, 31), "31 Oct": (0, 10, 31), "10 Nov": (0, 11, 10), "30 Nov": (0, 11, 30),
         "31 Mar": (1, 3, 31), "31 May": (1, 5, 31), "20 Jun": (1, 6, 20), "25 Jun": (1, 6, 25)}      # (calendar year after Y, month, day)
WAYS = ("apart", "together", "hearing", "stretched")            # each contains the one before
RULES = ("sums", "shares", "carried")

DRAWS = 4000
SEED = 20261227
LEVELS = tuple(round(0.05 * k, 2) for k in range(1, 20))        # the published quantiles
SHOWN = {0.1: "low", 0.25: "q25", 0.5: "middle", 0.75: "q75", 0.9: "high"}      # quantiles of the total that are kept
FURTHEST = 6.0                                  # normal scores are held within this
RESOLVED = 0.8                                  # part of a start-of-year range a half-year report resolves, where fewer than ROWS were seen
RESOLVED_WITHIN = (0.05, 0.98)
ROWS = 20
PULL = 20                                       # the stretch starts at 1 with the weight of this many companies (guidance/together.py uses the same)

NARROW = {"R": 0.02, "O": 0.10}                 # "as good as known": width of the 80% range over last year's total
RESTATED_BY = 0.01                              # an annual report that restates last year by more is left out of the second table of middles
CRPS_ALLOWED = 1.02                             # section 7 (c)
BETTER_YEARS = 4                                # section 7 (b)
RULE_YEARS = 3                                  # earlier totals a rule needs before it gets a range


def named_days(year: int) -> dict[str, dt.date]:
    return {name: dt.date(year + after, month, day) for name, (after, month, day) in NAMED.items()}
