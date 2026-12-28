"""The ministry's files, as they come, into a folder.

    python -m emissions.fetch --work DIR                              the files with an address in sources.csv; no key
    python -m emissions.fetch --work DIR --take FILE --year 2023      a file saved by hand from the ministry's page

One request at a time. The first refusal ends the run and nothing is asked twice. files.json says for every file where it
came from, its SHA-256, and the day from which its figures count as known: the day in the file's name, and for a file
without one, or one that changed at the same address, the day it was first taken."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import sys
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import requests

from pipeline.edinet import JST
from pipeline.facts import write_atomic

SOURCES = Path(__file__).with_name("sources.csv")
SUMMARY = Path(__file__).resolve().parents[1] / "data" / "emissions" / "summary.json"
PAGE = "https://eegs.env.go.jp/ghg-santeikohyo-result/aggregation"
HOST = "policies.env.go.jp"
REST = 5.0
MOST = 20_000_000       # bytes; the files are about 2 MB


def sources(path: Path = SOURCES) -> dict[int, dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return {int(r["fiscal_year"]): r for r in csv.DictReader(f)}


def known() -> list[dict[str, Any]]:
    """The files that are in the repository's table."""
    return json.loads(SUMMARY.read_text(encoding="utf-8"))["files"] if SUMMARY.exists() else []


def put(work: Path, year: int, data: bytes, url: str, day: str, today: str) -> None:
    if not data.startswith(b"PK\x03\x04") or len(data) > MOST:
        raise ValueError(f"FY{year}: not an Excel file of the expected size ({len(data)} bytes)")
    path = work / "files.json"
    held: list[dict[str, Any]] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    sha = hashlib.sha256(data).hexdigest()
    before = known()
    if same := next((f for f in before if f["sha256"] == sha and f["fiscal_year"] == year), None):
        day, today = same["known_from"], same.get("taken_on", today)       # taken again: known since the first time, and nothing new
    elif not day or any(f["url"] == url and f["fiscal_year"] == year for f in before):
        day = today
    name = f"FY{year}_{sha[:12]}.xlsx"
    write_atomic(work / name, data)
    held = [h for h in held if h["file"] != name]
    held.append({"fiscal_year": year, "file": name, "url": url, "known_from": day, "sha256": sha, "bytes": len(data), "taken_on": today})
    write_atomic(path, json.dumps(sorted(held, key=lambda h: (h["fiscal_year"], h["known_from"], h["file"])), indent=1) + "\n")


def ask(session: Any, url: str) -> bytes:
    if urlsplit(url).scheme != "https" or urlsplit(url).hostname != HOST:
        raise ValueError(f"not an address of {HOST}")
    r = session.get(url, timeout=90, allow_redirects=False)
    if r.status_code != 200:
        raise ValueError(f"HTTP {r.status_code}: {url}")
    return r.content


def main(argv: list[str] | None = None, session: Any = None, sleep: Any = time.sleep) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--take", type=Path)
    ap.add_argument("--year", type=int)
    args = ap.parse_args(argv)
    today, all_ = dt.datetime.now(JST).date().isoformat(), sources()
    if bool(args.take) != bool(args.year) or (args.year and args.year not in all_):
        ap.error("--take and --year go together, and the year is one of sources.csv")
    try:
        if args.take:
            put(args.work, args.year, args.take.read_bytes(), PAGE, "", today)
            return 0
        session = session or requests.Session()
        for i, (year, s) in enumerate((y, s) for y, s in all_.items() if s["url"]):
            if i:
                sleep(REST)
            put(args.work, year, ask(session, s["url"]), s["url"], s["file_day"], today)
            print(f"FY{year}: taken")
    except (ValueError, OSError, requests.RequestException) as e:
        print(f"stopped: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
