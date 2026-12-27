"""The kept lines of all parts as one table for questions: Parquet, one file per kind of report and year of filing.

    python -m market.store --work DIR --group reader --out DIR       parts -> <out>/<kind>/<year>.parquet, with a manifest
    python -m market.store --check DIR --manifest FILE               are these the files the manifest names?

The parts are the source and the table is made from them, so it can be thrown away. Sorted by document, element
and context, it takes less than half of the packed text (8.4 MB for 18.4 on the 5,071 reports of the 136), and DuckDB reads single columns of it:

    select element, count(*) from 'annual/*.parquet' group by 1 order by 2 desc

A sealed part is refused: it has to be opened first (market/seal.py). Needs market/requirements.txt (pyarrow)."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from pipeline.facts import write_atomic

from .fetch import ANNUAL, LINES, Parts
from .seal import Sealed

COLUMNS = ("doc_id", "edinet_code", "filed_year", "element", "context", "unit", "value")


def years(parts: Parts) -> list[tuple[str, str]]:
    """(annual | in_year, year of filing) of everything held."""
    if parts.group == "sealed":
        raise Sealed("the lines of sealed companies are not turned into a table")
    if bad := parts.damaged():
        raise ValueError(f"not what was written: {', '.join(bad)}")
    return sorted({(_kind(r), r["listed_on"][:4]) for r in parts.reports().values() if r["status"] == "held"})


def _kind(report: dict[str, Any]) -> str:
    return "annual" if report["doc_type"] in ANNUAL else "in_year"


def lines(parts: Parts, kind: str, year: str) -> list[tuple[str, ...]]:
    """The sorted lines of one kind of report and one year. One at a time: ten years of two thousand companies do
    not fit into the memory of a small machine."""
    out: list[tuple[str, ...]] = []
    latest = parts.reports()
    for led in parts.ledgers():
        mine = {r["doc_id"]: r for r in led["reports"] if r["status"] == "held" and _kind(r) == kind and r["listed_on"][:4] == year
                and latest[r["doc_id"]]["part"] == led["part"]}
        if not mine:
            continue
        text = gzip.decompress((parts.root / led["file"]).read_bytes()).decode("utf-8").split("\n")
        if tuple(text[0].split("\t")) != LINES:
            raise ValueError(f"{led['file']}: unknown columns {text[0]!r}")
        for line in text[1:-1]:
            doc, element, context, unit, value = line.split("\t")
            if doc in mine:
                out.append((doc, mine[doc]["edinet_code"], year, element, context, unit, value))
    return sorted(out)


def write(parts: Parts, out: Path) -> dict[str, Any]:
    import pyarrow as pa
    import pyarrow.parquet as pq

    files: dict[str, dict[str, Any]] = {}
    for kind, year in years(parts):
        rows = lines(parts, kind, year)
        path = out / kind / f"{year}.parquet"
        path.parent.mkdir(parents=True, exist_ok=True)
        table = pa.table({c: [r[i] for r in rows] for i, c in enumerate(COLUMNS)})
        pq.write_table(table, path, compression="zstd", compression_level=19, row_group_size=200_000)
        files[f"{kind}/{year}.parquet"] = {"rows": len(rows), "reports": len({r[0] for r in rows}), "bytes": path.stat().st_size,
                                           "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                                           # the bytes of a Parquet file hang on the version that wrote it, its lines do not
                                           "lines_sha256": hashlib.sha256("\n".join("\t".join(r) for r in rows).encode()).hexdigest()}
    said = {"schema": "tokyo-comps/market-store@1", "group": parts.group, "columns": list(COLUMNS), "files": files,
            "rows": sum(f["rows"] for f in files.values()), "bytes": sum(f["bytes"] for f in files.values())}
    write_atomic(out / "manifest.json", json.dumps(said, indent=1) + "\n")
    return said


def check(folder: Path, manifest: dict[str, Any]) -> list[str]:
    out = []
    for name, said in manifest["files"].items():
        path = folder / name
        if not path.is_file():
            out.append(f"{name} is not there")
        elif hashlib.sha256(path.read_bytes()).hexdigest() != said["sha256"]:
            out.append(f"{name} is not what the manifest names")
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path)
    ap.add_argument("--group", default="reader")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--check", type=Path)
    ap.add_argument("--manifest", type=Path)
    args = ap.parse_args(argv)
    if args.check:
        bad = check(args.check, json.loads((args.manifest or args.check / "manifest.json").read_text(encoding="utf-8")))
        print("\n".join(bad) or "the files are those of the manifest")
        return 1 if bad else 0
    if not args.work or not args.out:
        ap.error("--work and --out, or --check")
    said = write(Parts(args.work, args.group), args.out)
    print(f"{said['rows']} lines in {len(said['files'])} files, {said['bytes'] / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
