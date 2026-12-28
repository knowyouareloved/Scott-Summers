"""How long, how much memory and how many bytes at the size of the whole market, with invented companies.

    python -m warehouse.measure --work DIR --reports 100000

Each invented company files the reports of one of our 136 under a code of its own, every amount multiplied by a factor of its own, so lines
per report and years per company are those of real reports and no figure is anybody's. Codes start with E9 and belong to the groups that may be read. The
folder is kept: a second run measures without inventing again. Prints one JSON object, with the machine's load, since other work slows it."""
from __future__ import annotations

import argparse
import csv
import gzip
import io
import itertools
import json
import os
import platform
import random
import resource
import shutil
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

from market import census as ce
from market import split
from market.fetch import LINES, PART, Parts
from pipeline.facts import write_atomic

from . import build, raw, tables


def invent(work: Path, reports: int, seed: int = 20261228) -> int:
    """Parts and a census of about `reports` reports -> how many. The last part goes into `late`, for the measurement of one more part."""
    own, entries = raw.ours(work / "ours", raw.FROZEN)
    text: dict[str, list[str]] = defaultdict(list)
    for led in own.ledgers():
        for line in gzip.decompress((own.root / led["file"]).read_bytes()).decode().split("\n")[1:-1]:
            doc, rest = line.split("\t", 1)
            text[doc].append(rest)
    by: dict[str, list[dict[str, str]]] = defaultdict(list)
    for e in entries:
        by[e["edinet_code"]].append(e)
    models, rng = sorted(by), random.Random(seed)
    codes = (c for n in range(90000, 100000) if split.group(c := f"E{n}") in raw.OPEN)
    todo: dict[str, list[tuple[dict[str, str], str, float]]] = {g: [] for g in raw.OPEN}
    total = 0
    for model in itertools.cycle(models):
        if total >= reports:
            break
        code, factor = next(codes), 10 ** rng.uniform(-1.5, 0.5)
        for e in by[model]:
            doc = f"Z{total:07d}"
            total += 1
            todo[split.group(code)].append(({**dict.fromkeys(ce.COLUMNS, ""), **{k: v for k, v in e.items() if k in ce.COLUMNS}, "doc_id": doc, "edinet_code": code,
                                             "sec_code": code[1:], "filer_name": f"INVENTED {code}"}, e["doc_id"], factor))
    census = []
    for group, mine in todo.items():
        mine.sort(key=lambda t: (t[0]["listed_on"], t[0]["doc_id"]))
        starts = range(0, len(mine), PART)
        for n, start in enumerate(starts, 1):
            lines, ledger = ["\t".join(LINES)], []
            for e, model, factor in mine[start:start + PART]:
                census.append(e)
                ledger.append({"doc_id": e["doc_id"], "edinet_code": e["edinet_code"], "doc_type": e["doc_type"], "listed_on": e["listed_on"], "status": "held", "zip_sha256": "0" * 64})
                for rest in text[model]:
                    name, value = rest.rsplit("\t", 1)
                    if name.startswith("jpdei_cor:EDINETCodeDEI"):
                        value = e["edinet_code"]
                    elif len(value) > 6 and value.lstrip("-").isdigit():
                        value = str(int(int(value) * factor))
                    lines.append(f"{e['doc_id']}\t{name}\t{value}")
            last = group == "workshop" and n == len(starts)
            Parts(work / "late" if last else work, group).write(n, "\n".join(lines) + "\n", {}, ledger)
    out = io.StringIO()
    w = csv.DictWriter(out, ce.COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(sorted(census, key=lambda r: (r["listed_on"], r["doc_id"])))
    write_atomic(work / "census" / "reports.csv.gz", gzip.compress(out.getvalue().encode(), mtime=0))
    return total


def timed(*args: str) -> dict[str, Any]:
    """One build as a process of its own: clock, processor time, and the most memory any one of its processes held."""
    before, start = resource.getrusage(resource.RUSAGE_CHILDREN), time.perf_counter()
    said = subprocess.run([sys.executable, "-m", "warehouse.build", *args], check=True, capture_output=True, text=True).stdout.strip().split("\n")
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    return {"seconds": round(time.perf_counter() - start, 1), "processor_seconds": round(after.ru_utime + after.ru_stime - before.ru_utime - before.ru_stime, 1),
            "largest_process_mb": round(after.ru_maxrss / 1024), "said": said}


def size(folder: Path) -> float:
    return round(sum(p.stat().st_size for p in folder.rglob("*") if p.is_file()) / 1e6, 1)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--reports", type=int, default=100_000)
    ap.add_argument("--jobs", type=int, default=os.cpu_count())
    args = ap.parse_args(argv)
    work, out = args.work, args.work / "warehouse"
    if not (work / "census").exists():
        invent(work, args.reports)
    late, home = work / "late" / "parts" / "workshop", work / "parts" / "workshop"
    for p in late.glob("*"):                        # as it was before a first measurement
        (home / p.name).unlink(missing_ok=True)
    shutil.rmtree(out, ignore_errors=True)
    call = ["--out", str(out), "--census", str(work / "census"), "--parts", str(work), "--jobs", str(args.jobs)]
    said: dict[str, Any] = {"machine": {"cores": os.cpu_count(), "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2 ** 30, 1), "python": platform.python_version(),
                                        "jobs": args.jobs, "load_before": os.getloadavg()}}
    said["first"] = timed(*call)
    said["nothing_new"] = timed(*call)
    for p in late.glob("*"):
        shutil.copy(p, home)
    said["one_more_part"] = timed(*call)
    said["megabytes"] = {name: size(out / name) for name in ("cleaned", "ready", "snapshots")} | {"raw": size(work / "parts")}
    con = tables.connect(out)
    said["rows"] = tables.snapshot(out)["rows"]
    row = next(tables.rows(con, "select doc_id, metric, fiscal_year_end, source, scope, standard, element from annual where metric = 'operating_margin' and rel_year = 0 order by doc_id limit 1"))
    for name, ask in {"known_on_a_day": lambda: tables.as_of(con, "annual", "2022-06-30").aggregate("count(*), sum(value)").fetchall(),
                      "sales_of_one_company": lambda: con.execute("select * from annual where edinet_code = $1 and metric = 'revenue'", ["E90001"]).fetchall(),
                      "back_to_the_lines": lambda: tables.trace(con, "annual", row)}.items():
        start = time.perf_counter()
        ask()
        said.setdefault("questions_seconds", {})[name] = round(time.perf_counter() - start, 2)
    said["machine"]["load_after"] = os.getloadavg()
    print(json.dumps(said, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
