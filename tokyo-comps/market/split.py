"""Which companies may be looked at, and which not before a protocol is public.

    known    the 136 companies the studies and the locked record stand on
    reader   one new company in ten: the reader of filings may be tried, looked at and mended on these
    workshop four in ten: models may be trained and compared on these
    sealed   five in ten: what their reports say is kept sealed until a protocol names the seal (market/seal.py)

The group hangs on the filer's EDINET code and on the text in SALT alone. Both are public before the first
download, so nobody can choose afterwards. All documents of a company, of every year, are in one group."""
from __future__ import annotations

import csv
import functools
import hashlib
from pathlib import Path

SALT = "Scott Summers, the whole market, 27 December 2026"
UP_TO = (("reader", 0.10), ("workshop", 0.50), ("sealed", 1.0))
GROUPS = ("known", *(name for name, _ in UP_TO))
KNOWN = Path(__file__).resolve().parents[1] / "data" / "history" / "companies.csv"


@functools.cache
def known_filers() -> frozenset[str]:
    with KNOWN.open(encoding="utf-8", newline="") as f:
        return frozenset(r["edinet_code"] for r in csv.DictReader(f))


def draw(edinet_code: str) -> float:
    """A number from 0 to 1 that anybody can work out again."""
    return int.from_bytes(hashlib.sha256(f"{SALT}|{edinet_code}".encode()).digest()[:8], "big") / 2 ** 64


def group(edinet_code: str) -> str:
    if edinet_code in known_filers():
        return "known"
    return next(name for name, end in UP_TO if draw(edinet_code) < end)
