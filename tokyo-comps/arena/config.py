"""Every constant of the arena's models, in one place, hashed into every output.

The priors and the design were written down before the models saw a real number. Whatever was changed
afterwards is listed, with its reason and both results, in arena/README.md, section 8.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

from nowcast import config as nowcast

QUANTILES = nowcast.QUANTILES                   # 0.05 ... 0.95: what every entrant publishes and is scored on
TARGETS = nowcast.TARGETS                       # R: log of the year's revenue; O: operating profit / last year's revenue
POINT = "H1"
WORKSHOP = tuple(range(2019, 2026))             # fiscal years scored in the workshop; later ones are never scored here
SEED = 20261225
FINE = tuple(round(k / 200, 3) for k in range(1, 200))      # levels a distribution is carried on between the models: 0.005 ... 0.995

# ---- the hierarchical model (README, section 2); w and y are divided by UNIT, so both targets share the priors ----
UNIT = {"R": 0.10, "O": 0.02}
PRIORS = {
    "logit_rho_sd": 1.5,                        # rho: nearly flat between 0 and 1
    "c_mean": 0.5, "c_sd": 0.5,                 # c: half given back, with 0 (carried) and 1 (rest) each one sd away
    "c_sector": 0.3,                            # half-normal scales of the spreads from here on
    "m_sd": 3.0, "m_sector": 1.5, "a_company": 2.0,
    "log_scale_mean": -0.5, "log_scale_sd": 1.0, "log_scale_company": 0.7,
    "regime_sd": 0.35,
    "year_level": 0.5, "year_scale": 0.4,
    "log_nu_mean": 2.0, "log_nu_sd": 1.0,       # degrees of freedom are 2 + exp(...): median 9, 2.5% to 97.5% about 3 to 54
}
CHAINS = 4
WARMUP = 500
DRAWS = 750                                     # per chain, kept
TARGET_ACCEPT = 0.9
MAX_DEPTH = 9
REFIT_AFTER = 10                                # a model is refitted when at least this many more finished company-years are known
MIN_ROWS = 60                                   # finished company-years below which no new model forecasts (as study 2's quantile lines)

# ---- boosted quantiles (README, section 3) ----
TREES_RATE = 0.05
TREES_ROUNDS = (0, 25, 75, 150)                 # tried by nested tuning; 0 is "the features say nothing": one distribution for everybody
TREES_DEPTHS = (1, 2)
TREES_MARGIN = 0.01                             # more rounds have to earn at least this share of the tuning loss
TREES_LEAF = 20                                 # company-years in a leaf at least
TREES_TUNE_LEVELS = (0.1, 0.3, 0.5, 0.7, 0.9)
TREES_TUNE_YEARS = 2                            # the newest finished fiscal years, each forecast from the years before it
SPREAD_YEARS = 3.0                              # a company's own past spread counts as much as this many years of the common one

# ---- combinations (README, section 4) ----
EXPERTS = ("rest", "carried", "share", "carry", "hier", "trees")
POOL_SHRINK = 1.0                               # pull of the pool's weights to equal ones, in mean CRPS / finished fiscal years
ONLINE_RATE = {"R": 2.0, "O": 3.0}              # a season of 120 outcomes with a tenth less CRPS about doubles an expert's odds
ONLINE_CAP = {"R": 0.10, "O": 0.02}             # largest spread of one outcome's linearised losses that counts in full

# ---- adaptive ranges (README, section 5) ----
SIMPLE = {"R": "share", "O": "rest"}            # the arithmetic rule each target's adaptive range is put around
ADAPT_STEP = 0.004                              # a season of 125 outcomes corrects half of the miss it showed
ADAPT_CLIP = 0.005                              # the furthest level a range is read at


def as_dict() -> dict[str, Any]:
    return {key: value for key, value in sorted(globals().items()) if key.isupper()}


def config_hash() -> str:
    return hashlib.sha256(json.dumps(as_dict(), sort_keys=True, default=list).encode("utf-8")).hexdigest()
