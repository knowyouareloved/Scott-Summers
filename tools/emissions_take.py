#!/usr/bin/env python3
"""The emissions table and the ministry's files, from the job that made them to the job that may write.

    python3 tools/emissions_take.py --apply DIR --tag TAG

DIR/table holds emission.csv.gz and summary.json, DIR/files the ministry's Excel files, and neither holds anything else. Every row
is looked at: a company of the census that is not in the sealed group, a year, a kind of gas, a number, a file that the summary
names. The Excel files are not opened, only compared with their checksums. Then the two files go into tokyo-comps/data/emissions/, and
DIR/body.md is the text of the pull request. Anything odd, and nothing is taken. Standard library only."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tokyo-comps"))
from market.split import group as group_of  # noqa: E402

LIMITS = {"emission.csv.gz": 20_000_000, "summary.json": 500_000}
UNPACKED, FILE, FILES = 300_000_000, 20_000_000, 40
PLAIN = r"[^\x00-\x1f\x7f<>]"
ROW = {"edinet_code": r"E\d{5}", "emitter_code": r"\d{9}", "corporate_number": r"(\d{13})?", "emitter_name": "(?![=+@])" + PLAIN + "{1,200}", "fiscal_year": r"20\d\d",
       "scope": r"[a-z0-9_]{3,40}", "basis": "basic|adjusted", "t_co2e": r"(-?\d+(\.\d+)?(e[+-]?\d+)?)?", "state": "stated|withheld|not_covered", "method": "old|new",
       "match": PLAIN + "{1,60}", "known_from": r"20\d\d-\d\d-\d\d", "source_file": r"FY20\d\d_[0-9a-f]{12}\.xlsx", "source_sha256": "[0-9a-f]{64}", "source_row": r"\d{1,7}"}


WORDS = ("file", "url", "known_from", "sha256", "taken_on", "sheet")
COUNTS = ("emitters", "left_out_sum", "not_checkable_sum", "withheld", "companies_with_two_emitters", "listed_twice")
TALLIES = {"match": "[a-z_: ]{3,40}", "groups": "known|reader|workshop|sealed"}


def need(ok: object, why: str) -> None:
    if not ok:
        raise ValueError(why)


def about(f: dict[str, Any]) -> bool:
    """What the summary says about one file: the fields known here, counts of its emitters and headings. A figure of a company has no place in it."""
    words = [f[k] for k in WORDS] + f["headings_not_used"] + f["fields"]
    tallies = [n for name, keys in TALLIES.items() for k, n in f[name].items() if re.fullmatch(keys, k) or need(False, f"summary.json: odd {name}")]
    return (set(f) == {*WORDS, *COUNTS, *TALLIES, "fiscal_year", "bytes", "headings_not_used", "fields"} and all(isinstance(w, str) and re.fullmatch(PLAIN + "{0,300}", w) for w in words)
            and all(type(n) is int and 0 <= n <= f["emitters"] for n in [*tallies, *(f[k] for k in COUNTS)]) and type(f["bytes"]) is int and type(f["fiscal_year"]) is int)


def look(folder: Path, census: Path) -> tuple[dict[str, bytes], dict[str, Any]]:
    table, files = folder / "table", folder / "files"
    need({p.name for p in folder.iterdir()} == {"table", "files"} and {p.name for p in table.iterdir()} == set(LIMITS), "expected the table, its summary and the ministry's files")
    for p in [*table.iterdir(), *files.iterdir()]:
        need(p.is_file() and not p.is_symlink() and p.stat().st_size <= LIMITS.get(p.name, FILE), f"{p.name} is not a plain file of the expected size")
    got = {n: (table / n).read_bytes() for n in LIMITS}
    said = json.loads(got["summary.json"])
    need(set(said) == {"schema", "rows", "companies", "files"} and said["schema"] == "tokyo-comps/emissions@1" and all(about(f) for f in said["files"]), "summary.json says other things")
    named = {f["file"]: f["sha256"] for f in said["files"]}
    taken = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files.iterdir()}
    need(0 < len(taken) <= FILES and all(re.fullmatch(ROW["source_file"], n) and named.get(n) == s and s.startswith(n[7:19]) for n, s in taken.items()),
         "the ministry's files are not those of the summary")
    with gzip.open(io.BytesIO(got["emission.csv.gz"])) as f:
        raw = f.read(UNPACKED + 1)
    need(len(raw) <= UNPACKED, "emission.csv.gz is too large unpacked")
    rows = csv.DictReader(io.StringIO(raw.decode("utf-8")))
    need(tuple(rows.fieldnames or ()) == tuple(ROW), "emission.csv.gz has other columns")
    with (census / "filers.csv").open(encoding="utf-8", newline="") as t:
        companies = {r["edinet_code"] for r in csv.DictReader(t)}
    seen: Counter[str] = Counter()
    for n, r in enumerate(rows, 2):
        odd = [c for c, p in ROW.items() if not isinstance(r[c], str) or not re.fullmatch(p, r[c])]
        need(None not in r and not odd, f"emission.csv.gz, line {n}: odd {', '.join(odd) or 'length'}")
        need(r["edinet_code"] in companies and group_of(r["edinet_code"]) != "sealed", f"emission.csv.gz, line {n}: a company that may not stand here")
        need(named.get(r["source_file"]) == r["source_sha256"], f"emission.csv.gz, line {n}: from a file the summary does not name")
        need((r["state"] == "stated") == bool(r["t_co2e"]), f"emission.csv.gz, line {n}: stated without a figure, or a figure without being stated")
        seen[r["edinet_code"]] += 1
    need((sum(seen.values()), len(seen)) == (said["rows"], said["companies"]) and seen, "summary.json does not count what the table holds")
    return got, said


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", type=Path, metavar="DIR", required=True)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--root", type=Path, default=ROOT)
    args = ap.parse_args(argv)
    data = args.root / "tokyo-comps" / "data"
    try:
        got, said = look(args.apply, data / "market" / "census")
    except (ValueError, KeyError, TypeError, OSError, EOFError, csv.Error) as e:
        print(f"nothing taken: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    into = data / "emissions"
    into.mkdir(parents=True, exist_ok=True)
    for name, content in got.items():
        (into / name).write_bytes(content)
    lines = [f"{said['rows']:,} rows of {said['companies']:,} companies. The ministry's files are in the release {args.tag}; the table names each by its SHA-256.", "",
             "| Fiscal year | Emitters in the file | Left out, gases miss the total | Known from |", "|---|---:|---:|---|"]
    lines += [f"| {f['fiscal_year']} | {f['emitters']:,} | {f['left_out_sum']:,} | {f['known_from']} |" for f in said["files"]]
    lines += ["", "出典：環境省 温室効果ガス排出量 算定・報告・公表制度. Processed by this project. Close and reopen this pull request to start the checks."]
    (args.apply / "body.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"taken: {said['rows']} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
