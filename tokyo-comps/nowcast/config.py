"""Every constant the nowcast study depends on, in one place, hashed into every output.

docs/NOWCAST.md requires that these are fixed before a real in-year outcome is read; a change after
the first real run is a deviation and is listed in the paper with both results. Nothing here was
chosen by looking at real outcomes: the values come from the protocol where it names them, from
round 1's constants (lab/config.py, imported, not repeated) and otherwise from convention or the
synthetic panel; each line says which.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

from lab import config as round1

# ---- shared with round 1 (imported so that the two studies cannot drift apart) ----
QUANTILES = round1.QUANTILES            # 0.05 ... 0.95, the 19 levels the CRPS is taken over
MIN_ERRORS = round1.MIN_ERRORS          # past errors the range layer needs at an information point
MIN_COHORTS = round1.MIN_COHORTS        # scored fiscal years below which a point has no verdict
MIN_COHORT_CELLS = round1.MIN_COHORT_CELLS
BOOTSTRAP = round1.BOOTSTRAP
CONFIDENCE = round1.CONFIDENCE
SHOW_RANGE_BETWEEN = round1.SHOW_RANGE_BETWEEN
SEED = 20261224                         # the day the protocol was written; every random stream derives from it

# ---- protocol (docs/NOWCAST.md) ----
POINTS = ("start", "Q1", "H1", "Q3")    # information points, by filing day; "start" = last year's annual report is filed
IN_YEAR = ("Q1", "H1", "Q3")
MONTHS = {"Q1": 3, "H1": 6, "Q3": 9, "FY": 12}
TARGETS = ("R", "O")                    # R: log of the full year's revenue; O: operating profit / last year's revenue
BASELINES = ("rw", "start", "rest", "carried", "share")
MECHANICAL = "rest"                     # year-to-date + last year's rest: the denominator of the skill figure, and what ships if nothing is kept
PRIMARY = "carry"
GATE = "H1"                             # the confirmatory test that opens the other two, which are then tested together under Holm
AFTER_GATE = ("Q1", "Q3")
PANDEMIC_COHORTS = (2019, 2020, 2021)   # every verdict and every estimate of the carry is printed again without these fiscal years
LATE_AFTER_DAYS = 45
RECORD_MIN_CELLS = 100                  # a range is shown at a point only from this many scored forecasts (and MIN_COHORTS years)
PROGRESS_RATE_BETWEEN = (0.10, 1.00)    # profit: a progress-rate rule applies only if every share it uses lies in here
RESTATED_BY = 0.01                      # a comparative that differs from the original by more than this is flagged and counted
TWO_TRUTHS_BY = 0.001                   # a year whose statement and table revenue differ by more than this is out of every across-point statement
SOURCES = ("statement", "summary")      # one source on both sides of every ratio; the statements first

# ---- choices the protocol leaves to the package (fixed on synthetic panels, before real data) ----
CARRY_MIN_ROWS = 30                     # completed company-years a point needs before a model is fitted; below it the entry makes NO forecast (not_fitted)
CARRY_TAU_GRID = (0.0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.45, 0.7, 1.0, 1.5)   # sd of a sector's carry around the all-company one
CARRY_CLIP = 8.0                        # robustness of the fit: a training row whose |y| or |r| exceeds this many pooled MADs is winsorised to it
BAYES_GRID = tuple(round(0.25 * 1.3 ** k, 4) for k in range(16))   # multiples of a reference sd tried for each of the three sds
SHARE_MIN_YEARS = 1                     # own past shares a share rule needs
QREG_MIN_ROWS = 60                      # as round 1: below this many rows the quantile lines are not fitted
NONNEGATIVE_FLOOR = True                # revenue: the full year is never below the reported year-to-date (see ranges.coherent)

# ---- household month in progress (docs/NOWCAST.md, household section) ----
HOUSEHOLD_DAYS = (5, 10, 15, 20, 25)
HOUSEHOLD_DEV_SEED = 11                 # as round 1's development seed (Spendscape's `npm run bench:forecast`)
HOUSEHOLD_CONFIRM_SEED = 60227          # registered in docs/NOWCAST.md, Part H; run once, after the nominee (or none) is named
HOUSEHOLDS = 1800

_HOUSEHOLD = ("HOUSEHOLD",)


def as_dict(households: bool = False) -> dict[str, Any]:
    return {key: value for key, value in sorted(globals().items())
            if key.isupper() and not key.startswith("_") and key.startswith(_HOUSEHOLD) == households}


def config_hash(households: bool = False) -> str:
    """SHA-256 of the constants (names and values), independent of comments and order; two hashes as in round 1."""
    return hashlib.sha256(json.dumps(as_dict(households), sort_keys=True, default=list).encode("utf-8")).hexdigest()
