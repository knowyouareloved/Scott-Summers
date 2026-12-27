#!/usr/bin/env python3
"""The census of the whole market, from the job that had the key to the job that may write.

    python3 tools/market_take.py --apply DIR

The writing job believes nothing about what it was handed. It takes three files by name and no other, looks at each
(size, columns, plain characters, counts that agree with each other, every company in the group that the public rule gives it), and puts them into
tokyo-comps/data/market/census/. Anything else in DIR, or anything odd in the three, and nothing is taken.
Standard library only: no installed package runs in a job with the right to write."""
from __future__ import annotations

import csv
import gzip
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tokyo-comps"))
from market.split import GROUPS, group  # noqa: E402  (standard library only, like this file)

INTO = "tokyo-comps/data/market/census"
LIMITS = {"reports.csv.gz": 45_000_000, "filers.csv": 5_000_000, "census.json": 200_000}     # bytes as handed over
UNPACKED = 200_000_000
REPORTS = ["listed_on", "doc_id", "doc_type", "edinet_code", "sec_code", "filer_name", "submitted", "period_start",
           "period_end", "description", "ordinance", "form", "fund_code", "parent_doc_id", "withdrawn", "edited", "disclosure", "csv"]
FILERS = ["edinet_code", "group", "sec_codes", "filer_name", "first_filed", "last_filed", "annual", "half",
          "other_quarters", "quarter_unknown", "amendments", "no_csv", "linked_to"]
SAID = {"schema", "first_day", "last_day", "days", "entries", "entries_by_type", "companies", "reports", "withdrawn", "linked_across_groups",
        "reports_by_year", "by_group", "note", "days_missing"}
KINDS = "annual|half|other_quarters|quarter_unknown|amendments|companies"
NOTE = "Counts of EDINET's daily lists. No document was opened and no figure of a statement was read."
DOC, DAY, EDINET = re.compile(r"S[0-9A-Z]{7}"), re.compile(r"20\d\d-\d\d-\d\d"), re.compile(r"E\d{5}")


def counts(said: dict[str, Any], filers: list[dict[str, str]]) -> None:
    """census.json holds counts under names known here, two days and one sentence; or ValueError."""
    def numbers(value: Any, names: str) -> bool:
        return isinstance(value, dict) and all(re.fullmatch(names, k) and type(n) is int and n >= 0 for k, n in value.items())
    ok = said["note"] == NOTE and all(type(said[k]) is int and said[k] >= 0 for k in SAID - {
        "schema", "note", "first_day", "last_day", "entries_by_type", "reports_by_year", "by_group"})
    ok = ok and all(isinstance(said[k], str) and DAY.fullmatch(said[k]) for k in ("first_day", "last_day"))
    ok = ok and numbers(said["entries_by_type"], "[0-9]{3}|none|other")
    for name, inside in (("reports_by_year", "20[0-9][0-9]"), ("by_group", "|".join(GROUPS))):
        ok = ok and isinstance(said[name], dict) and all(re.fullmatch(inside, k) and numbers(v, KINDS) for k, v in said[name].items())
    if not ok:
        raise ValueError("census.json holds something else than counts")
    if {g: v.get("companies") for g, v in said["by_group"].items()} != dict(Counter(f["group"] for f in filers)):
        raise ValueError("census.json counts other groups than the table of filers")


def table(text: str, columns: list[str], name: str) -> list[dict[str, str]]:
    if re.search(r"[\x00-\x08\x0b-\x1f\x7f<>]", text):
        raise ValueError(f"{name} holds control characters or angle brackets")
    rows = csv.DictReader(io.StringIO(text), strict=True)
    if rows.fieldnames != columns:
        raise ValueError(f"{name} has other columns: {rows.fieldnames}")
    out = list(rows)
    if any(None in r or None in r.values() for r in out):
        raise ValueError(f"{name} has a row of another length")
    return out


def look(folder: Path) -> dict[str, bytes]:
    """The three files, or ValueError."""
    there = {p.name for p in folder.iterdir()}
    if there != set(LIMITS):
        raise ValueError(f"expected {sorted(LIMITS)}, was handed {sorted(there)}")
    got = {}
    for name, limit in LIMITS.items():
        path = folder / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
            raise ValueError(f"{name} is not a plain file of at most {limit} bytes")
        got[name] = path.read_bytes()
    with gzip.open(io.BytesIO(got["reports.csv.gz"])) as f:
        raw = f.read(UNPACKED + 1)
    if len(raw) > UNPACKED:
        raise ValueError("reports.csv.gz is too large unpacked")
    reports = table(raw.decode("utf-8"), REPORTS, "reports.csv.gz")
    filers = table(got["filers.csv"].decode("utf-8"), FILERS, "filers.csv")
    if bad := [r["doc_id"] for r in reports if not (DOC.fullmatch(r["doc_id"]) and DAY.fullmatch(r["listed_on"]) and EDINET.fullmatch(r["edinet_code"]))]:
        raise ValueError(f"reports.csv.gz: {len(bad)} rows with an odd number, day or filer")
    said = json.loads(got["census.json"])
    if said.get("schema") != "tokyo-comps/market-census@1" or (said.get("reports"), said.get("companies")) != (len(reports), len(filers)):
        raise ValueError("census.json does not count what the tables hold")
    if set(said) != SAID:
        raise ValueError(f"census.json says other things: {sorted(set(said) ^ SAID)}")
    counts(said, filers)
    if wrong := [f["edinet_code"] for f in filers if f["group"] != group(f["edinet_code"])]:
        raise ValueError(f"{len(wrong)} companies are not in the group the public rule gives them")
    if said.get("days_missing") != 0:
        raise ValueError("the census is not complete")
    if {r["edinet_code"] for r in reports} != {f["edinet_code"] for f in filers} or len({r["doc_id"] for r in reports}) != len(reports):
        raise ValueError("the two tables do not name the same filers, or a report stands twice")
    return got


def main(argv: list[str]) -> int:
    if len(argv) != 3 or argv[1] != "--apply":
        print(__doc__)
        return 2
    try:
        got = look(Path(argv[2]))
    except (ValueError, OSError, EOFError, csv.Error) as e:
        print(f"nothing taken: {e}", file=sys.stderr)
        return 1
    into = ROOT / INTO
    into.mkdir(parents=True, exist_ok=True)
    for name, data in got.items():
        (into / name).write_bytes(data)
        print(f"{INTO}/{name}: {len(data)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
