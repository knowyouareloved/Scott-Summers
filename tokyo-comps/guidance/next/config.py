"""Every constant of the new models, fixed before the first real table and hashed into every output (docs/NEXT.md, section 3).

Priors that `pair` shares with the arena's model are the arena's. The new ones are centred on "no effect".
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

from arena import config as arena

SEED = 20261228
QUANTILES = arena.QUANTILES
TARGETS = arena.TARGETS
WORKSHOP = arena.WORKSHOP
UNIT = arena.UNIT                               # sales 0.10 in logs, profit 0.02 of last year's sales

# ---- `pair`: what the arena's model does not have ----
PRIORS = {
    "state_sd": 0.5, "state_sector": 0.2,       # d: the log scale per unit of ln((1 + |y|) / 2); 0.7 would double the range between y = 1 and y = 4.4 units
    "loss_sd": 0.5,                             # delta: a first half with an operating loss
    "skew_sd": 0.3, "skew_slope_sd": 0.3,       # alpha0, alpha1: half the log of upper over lower spread
    "margin_mean": 0.2, "margin_sd": 0.2, "margin_sector": 0.15,    # lambda: the share of a change of sales that reaches the profit
}
CHAINS, WARMUP, DRAWS = arena.CHAINS, arena.WARMUP, arena.DRAWS
TARGET_ACCEPT, MAX_DEPTH = arena.TARGET_ACCEPT, arena.MAX_DEPTH
USE = 800                                       # posterior draws a forecast is mixed from
PER_DRAW = 5                                    # pairs drawn from each of them for the joint distribution
GROWTH = (-3.0, 1.5)                            # a drawn change of the rest's sales, in logs, is held inside this (a Student-t has no end, its exponential no mean)
RHAT, ESS, DIVERGED = 1.05, 100.0, 0.005        # health (docs/NEXT.md, section 5): the first two repeat the arena's rule

# ---- `forest` ----
TREES = 500
LEAF = 10
FEATURES = 1 / 3
SPREAD_YEARS = arena.SPREAD_YEARS               # a company's own usual error counts as much as this many years of the common one
FOREST_DRAWS = 4000

# ---- `stack` ----
EXPERTS = (*arena.EXPERTS, "pair", "forest")

# ---- judging ----
CANDIDATES = ("pair", "forest", "stack")
SIMPLER_FIRST = ("forest", "pair", "stack")
OLD = ("rest", "share", "hier", "trees", "pool")
CORRELATION_PRIOR = 20.0                        # `hier` with a learned correlation: a pull to zero worth this many company-years
RULE = {"K1_ratio": 0.98, "K1_years": 5, "K2_held": 0.65, "K3_ratio": 1.01, "K4_ratio": 1.00, "tie": 0.01}


def as_dict() -> dict[str, Any]:
    own = {key: value for key, value in sorted(globals().items()) if key.isupper()}
    return {"next": own, "arena": arena.as_dict()}


def config_hash() -> str:
    return hashlib.sha256(json.dumps(as_dict(), sort_keys=True, default=list).encode("utf-8")).hexdigest()
