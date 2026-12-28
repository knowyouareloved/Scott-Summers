"""The gate that needs two reports: does next year's annual report repeat what this year's said? Counts only.

    python -m market.pairs --work DIR --census DIR --group sealed --out FILE

An annual report prints last year's sales and operating income again. Where the two differ by more than 1%, the reader took a wrong
figure from one of them, or the company restated the year. docs/MARKET.md asks for at least 97% that agree before a group
is used, the sealed one too, and there nobody may see a figure yet. So this program reads the sealed parts itself and
lets out five numbers about the whole group:

    companies, reports it could not read or found no line of, pairs compared, pairs that differ, and whether the gate holds.

No company, year, amount or size of a difference is in the answer, in the log or in an error, and a group of fewer than LEAST
companies gets none, so that nobody can ask about a few. Everything that is held has to be in the census: a shorter list
would be a way to ask about a part. What lies on the disk in between is masked like the parts and gone at the end."""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

from pipeline import panel as pn
from pipeline import parse as ps
from pipeline.facts import write_atomic

from . import gates, split
from .fetch import ANNUAL, Parts, read_reports
from .panel import by_company, next_year
from .seal import Sealed

LEAST = 50          # companies
AGREE = 0.97
GONE = 0.01         # of the reports held, at most, may be missing from the census: withdrawn since


def count(parts: Parts, census: list[dict[str, str]]) -> dict[str, Any]:
    held = {d: r["edinet_code"] for d, r in parts.reports().items() if r["status"] == "held"}
    named = {r["doc_id"] for r in census}
    if parts.group == "sealed":
        if len(set(held.values())) < LEAST:
            raise Sealed(f"fewer than {LEAST} companies: a count of so few would speak of single ones")
        if sum(d not in named for d in held) > GONE * len(held):
            raise Sealed("the census given does not name what is held: a count of a part is not given")
    cfg = ps.load_elements()
    companies = read = not_read = compared = different = 0
    with tempfile.TemporaryDirectory(dir=parts.root) as tmp:
        for _, filings in by_company(parts, census, Path(tmp), counting=True):
            companies, read = companies + 1, read + len(filings)
            problems: list[dict[str, str]] = []
            try:
                got = next_year(pn.build_facts((f for f in filings if f[2]["doc_type"] in ANNUAL), cfg, problems))
            except Exception:       # its words could quote a report
                not_read += len(filings)
                continue
            not_read += sum(p["problem"] != "no panel rows in the filing" for p in problems)       # such a one was read and is silent
            compared, different = compared + got[0], different + got[1]
    not_read += sum(d in named for d in held) - read       # held by the ledger, and no line of it in the parts
    return {"schema": "tokyo-comps/market-pairs@1", "group": parts.group, "companies": companies, "reports_not_read": not_read,
            "compared": compared, "different": different, "holds": gates.within(not_read, len(held)) and compared > 0 and compared - different >= AGREE * compared}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--census", type=Path, required=True)
    ap.add_argument("--group", choices=split.GROUPS, required=True)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    try:
        said = count(Parts(args.work, args.group), read_reports(args.census / "reports.csv.gz"))
    except Sealed as e:
        print(f"stays sealed: {e}", file=sys.stderr)
        return 1
    if args.out:
        write_atomic(args.out, json.dumps(said, indent=1) + "\n")
    print(json.dumps(said))
    return 0 if said["holds"] else 1


if __name__ == "__main__":
    sys.exit(main())
