"""What docs/GUIDANCE.md, Part I, fixes, as constants: which claim, which day, which test. Read by the lock, the score and the simulation.

Nothing here may be chosen by a program at run time. The entrants of the claims are named by hand, so that a later workshop
cannot put another model under an old claim (docs/ARENA.md, "Known faults", F3).
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

COMPANY, HALF = "company", "half_and_half"      # the company's own number; the middle between it and the locked model


@dataclass(frozen=True)
class Claim:
    id: str
    target: str                 # R revenue, O operating profit
    a: str                      # the side the claim expects to be closer
    b: str
    after: str | None           # the claim that has to be shown first


# Every test is two-sided: a claim can also come out the other way. C2 is opened only by C1, so both may use the full level.
CLAIMS = (Claim("C1", "R", COMPANY, "rest", None), Claim("C2", "R", COMPANY, "hier", "C1"))
# Printed with their intervals, never with a verdict.
SHOWN = (("R", COMPANY, "share"), ("O", COMPANY, "rest"), ("O", COMPANY, "pool"), ("O", HALF, COMPANY), ("R", HALF, COMPANY))
PARTNER = {"R": "hier", "O": "pool"}            # the locked model that stands beside the company in HALF: the models of P2 and P3

LEVEL = 0.05                                    # two-sided
MIN_SCORED = 40                                 # company-years below which there is no verdict. The arena asks for 60; many companies' numbers will not be readable
MIN_INDUSTRIES = 10                             # industries below which there is none either

LOCK_BY = dt.date(2027, 1, 20)                  # the day aimed at
LOCK_UNTIL = dt.date(2027, 1, 31)               # after it no lock for fiscal 2026: nine-month releases have begun to move the numbers

# Yearly means of z on POINT errors, own usual share against the plain sum, revenue, fiscal 2019 to 2025: the widest scatter among the
# comparisons of the workshop. The company has no past here, so this one is BORROWED for the evidence over the years. guidance/power.py
# computes it from the arena's published table and a test holds the two together.
BORROWED = (-0.030664, 0.036278, 0.321282, 0.410234, 0.267140, 0.234438, 0.224485)
