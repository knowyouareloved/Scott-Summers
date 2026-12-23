"""Every constant the study depends on, in one place.

docs/RESEARCH.md (section 3, "Tuning") requires that these are fixed before the real panel is
read. `config_hash()` goes into every output file, so a result can be traced to the constants
that produced it; a change here after the first real run is a deviation and is listed in
Part II of the paper with both results.

Nothing in this file was chosen by looking at real outcomes. The values come from the
protocol where it names them, and otherwise from the synthetic panel and from convention;
each line says which.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

# ---- protocol (docs/RESEARCH.md, Part I) ----
HORIZONS = (1, 2)
QUANTILES = tuple(round(0.05 * k, 2) for k in range(1, 20))       # 0.05 ... 0.95, the 19 the CRPS is taken over
MIN_HISTORY = 3                 # usable observations of the target a company needs at an origin (section 3)
MIN_ERRORS = 20                 # past errors the range layer needs before it gives a range (section 3)
MIN_COHORTS = 4                 # scored cohorts below which there is no verdict (section 6)
MIN_COHORT_CELLS = 20           # a cohort with fewer scored forecasts of a target and horizon is left out (Part I-A, A8)
RECORD_MIN_FORECASTS = 20       # a sector's own record is shown from this many forecasts over MIN_COHORTS cohorts, else all companies'
BOOTSTRAP = 2000                # resamples of whole companies (section 6)
CONFIDENCE = 0.95
SHOW_RANGE_BETWEEN = (0.70, 0.90)   # the 80% range is shown only if it held this often (section 6)
ASBJ29_FROM = "2021-04-01"      # Japanese-GAAP revenue is not compared across the first fiscal year starting on or after this day
TRIM_SHARE = 0.01               # robustness row: the largest 1% of absolute outcomes left out
BASELINES = ("rw", "last", "own", "sector")
PRIMARY = "pool"
SEED = 20261223                 # the day the protocol was registered; every random stream derives from it

# ---- choices the protocol leaves to the lab (fixed on the synthetic panel, before real data) ----
SECTOR_MIN_COMPANIES = 3        # a sector with fewer companies, or fewer observations, at an origin uses all companies
SECTOR_MIN_OBSERVATIONS = 10
YEAR_DAYS = (350, 380)          # two fiscal year ends this many days apart are consecutive years
ERROR_WINDOW_COHORTS = 3        # conf-adapt: only errors whose target cohort is among the last three known
# pool: grids for the two parameters found by marginal likelihood (convention: wide enough to hold any plausible value)
POOL_PHI_GRID = tuple(round(-0.5 + 0.05 * k, 2) for k in range(30))            # -0.50 ... 0.95
POOL_RATIO_GRID = (0.0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0, 8.0, 12.0, 20.0)   # sd of company levels / sd of yearly news
POOL_SCALE_WEIGHT = 4.0         # native range: the common variance counts as this many observations of a company's own
# qreg: pooled linear quantile regression
QREG_MIN_ROWS = 60              # below this many training rows it gives no forecast (and is scored as "no change")
# fade: v2's sampler (research/forecast/model.py), unchanged, on each company's last unbroken run of years at the origin
FADE_YEARS = 8                  # at most this many years of a run
FADE_CHAINS = 2
FADE_BURN = 300
FADE_KEEP = 300
# Its priors: growth uses v2's own for sales growth. v2 has none for operating margin; this is v2's prior for net
# margin with the centre moved to a typical operating margin (convention, not data).
FADE_PRIOR_M = dict(centre=0.08, centre_sd=0.05, tau=0.05, omega=0.04, kappa=0.01, sigma=0.02)

# ---- households (docs/RESEARCH.md, section 10) ----
HOUSEHOLD_DEV_SEED = 11         # the seed of `npm run bench:forecast` in Spendscape: development only
HOUSEHOLD_CONFIRM_SEED = 4177   # fixed here before the confirmation run; used once
HOUSEHOLDS = 1800
HOUSEHOLD_REPLACE_BY = 0.05     # a candidate must miss at least 5% less (relative) on the everyday kinds
HOUSEHOLD_NOT_WORSE_BY = 0.02   # and on no kind more than 2% more
HOUSEHOLD_RANGE_BETWEEN = (0.75, 0.90)
SPARSE_RANGE_BETWEEN = (0.70, 0.90)
HOUSEHOLD_WINDOW = 6            # months the candidates look back over, as the shipped method does
SPARSE_MIN_ROWS = 6             # HQ2: a merchant is studied as "one company's rows" from this many charges in the history
SPARSE_GROUPS = ((0, 1), (2, 3), (4, 5), (6, 6))   # by how many of the last six complete months had a charge
TSB_ALPHA = 0.2                 # TSB smoothing of demand size and of demand probability (textbook defaults)
TSB_BETA = 0.1


_HOUSEHOLD = ("HOUSEHOLD", "SPARSE_", "TSB_")


def as_dict(households: bool = False) -> dict[str, Any]:
    """The constants of the company study, or (households=True) of the household study."""
    return {key: value for key, value in sorted(globals().items())
            if key.isupper() and not key.startswith("_") and key.startswith(_HOUSEHOLD) == households}


def config_hash(households: bool = False) -> str:
    """SHA-256 of the constants (names and values), independent of comments and order.

    Two hashes, so that the household study (simulation, section 10 of the paper) can be worked on without
    touching the hash the company study was frozen under before the real panel was read.
    """
    return hashlib.sha256(json.dumps(as_dict(households), sort_keys=True, default=list).encode("utf-8")).hexdigest()
