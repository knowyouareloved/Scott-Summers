"""From kept lines to the two panels, for one group of companies, with the sealed studies' own reader.

    python -m market.panel --work DIR --census DIR --group reader --out DIR

Writes companies.csv, and history.csv.gz and inyear.csv.gz in the columns of data/history/facts.csv and data/inyear/facts.csv, so that
whatever reads those reads these, and quality.json: the checks, and one more that needs two reports. The reader is
`pipeline/panel.py` and `pipeline/inyear.py` as they were frozen, imported and not changed. What it was not made for is
kept away from it here:

* Banks, insurers and brokers have no sales and no operating income in the sense of the others. Their table of key
  figures calls their income OrdinaryIncome, 経常収益, and the frozen reader would take that for an ordinary PROFIT.
  Every such row goes, unless the company also states sales in the same report (then it uses the name for its
  profit, as three of the 136 do).
* A company of these industries is marked `financial` in companies.csv (1, 0, or nothing where EDINET's code list does not know the
  company any more). It is shown and never scored.

One company at a time, so that two thousand of them need no more memory than one."""
from __future__ import annotations

import argparse
import gzip
import json
import sys
import tempfile
from collections import Counter, defaultdict
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

from pipeline import inyear as iy
from pipeline import panel as pn
from pipeline import parse as ps
from pipeline.facts import write_atomic

from . import seal
from .fetch import ANNUAL, Parts, read_reports
from .industries import FINANCE
from .industries import read as read_industries
from .seal import Sealed

Row = dict[str, Any]
Filing = tuple[str, list[ps.Fact], dict[str, Any]]
ORDINARY_REVENUE = "jpcrp_cor:OrdinaryIncomeSummaryOfBusinessResults"
BUCKETS = 64


def by_company(parts: Parts, census: list[dict[str, str]], scratch: Path, counting: bool = False) -> Iterator[tuple[str, list[Filing]]]:
    """(EDINET code, its reports), one company after another. The parts are in the order of filing days, so the
    lines are first dealt into BUCKETS files by company, and then one bucket at a time is read. `counting` is for
    market/pairs.py alone: it lets the sealed group through, and the files in between are masked as the parts are."""
    sealed = parts.group == "sealed"
    if sealed and not counting:
        raise Sealed("the reports of sealed companies are not read")
    if bad := parts.damaged():
        raise ValueError(f"not what was written: {', '.join(bad)}")
    entry = {r["doc_id"]: r for r in census}
    # A report that a newer census does not name any more was withdrawn after it was fetched.
    held = {d: r for d, r in parts.reports().items() if r["status"] == "held" and d in entry}
    code_of = {}        # the newest securities code a filer had in the lists
    for r in census:
        if r["sec_code"]:
            code_of[r["edinet_code"]] = r["sec_code"][:4]
    files = [(scratch / f"{i}.tsv").open("wb") for i in range(BUCKETS)]
    mask, unmask = (seal.mask, seal._unwrap) if sealed else (bytes, bytes)
    for led in parts.ledgers():
        for line in gzip.decompress(unmask((parts.root / led["file"]).read_bytes())).decode("utf-8").split("\n")[1:-1]:
            doc = line[: line.index("\t")]
            if doc in held and held[doc]["part"] == led["part"]:
                who = held[doc]["edinet_code"]
                files[int(who[1:]) % BUCKETS].write(mask(f"{who}\t{line}\n".encode()))
    for f in files:
        f.close()
    for i in range(BUCKETS):
        facts: dict[str, dict[str, list[ps.Fact]]] = defaultdict(lambda: defaultdict(list))
        for line in mask((scratch / f"{i}.tsv").read_bytes()).decode("utf-8").split("\n")[:-1]:
            who, doc, element, context, unit, value = line.split("\t")
            facts[who][doc].append(ps.Fact(element, context, unit, value))
        for who, docs in sorted(facts.items()):
            yield who, [(code_of.get(who, who), docs[d], meta(entry[d])) for d in sorted(docs)]


def meta(r: dict[str, str]) -> dict[str, Any]:
    return {"doc_id": r["doc_id"], "doc_type": r["doc_type"], "edinet_code": r["edinet_code"],
            "filing_date": (r["submitted"] or r["listed_on"])[:10], "period_start": r["period_start"] or None,
            "period_end": r["period_end"] or None}


def drop_ordinary_revenue(rows: list[Row]) -> list[Row]:
    sales = {(r["doc_id"], r["scope"]) for r in rows if r["metric"] == "revenue"}
    return [r for r in rows if r["element"] != ORDINARY_REVENUE or (r["doc_id"], r["scope"]) in sales]


def next_year(rows: list[Row], tolerance: float = 0.01) -> tuple[int, int]:
    """(compared, different): the year's sales and operating income as its own annual report states them and as the
    next one states them again. A reader's fault in one of the two shows here, and so does a true restatement; rows
    that a flag explains (another standard, a short year) are not compared."""
    own: dict[tuple[str, str, str, str], float] = {}
    again: dict[tuple[str, str, str, str], float] = {}
    for r in rows:
        if r["metric"] in ("revenue", "operating_income") and int(r["primary"]) and r["doc_type"] == "120" \
                and not {"irregular_period", "other_standard"} & set(r["flags"]):
            key = (r["fiscal_year_end"], r["metric"], r["scope"], r["standard"])
            if int(r["rel_year"]) == 0:
                own[key] = r["value"]
            elif int(r["rel_year"]) == 1:
                again[key] = r["value"]
    both = own.keys() & again.keys()
    return len(both), sum(abs(own[k] - again[k]) > tolerance * max(abs(own[k]), abs(again[k])) for k in both)


def companies(who: list[tuple[str, str]], listed: Mapping[str, Mapping[str, str]]) -> str:
    """Who is in the panel, and which industry the exchange puts it in. `sector` is empty: ours are for the 136 (guidance/newcomer.py)."""
    lines = ["code,edinet_code,industry,financial,sector"]
    for code, edinet_code in sorted(who):
        industry = listed.get(edinet_code, {}).get("industry", "")
        lines.append(f'{code},{edinet_code},"{industry}",{int(industry in FINANCE) if industry else ""},')
    return "\n".join(lines) + "\n"


def build(parts: Parts, census: list[dict[str, str]], out: Path, listed: Mapping[str, Mapping[str, str]] | None = None) -> dict[str, Any]:
    """`listed`: EDINET code -> its row in data/market/industries.csv, read from there if not given."""
    cfg = ps.load_elements()
    problems: list[dict[str, str]] = []
    count: Counter[str] = Counter()
    who: list[tuple[str, str]] = []
    write_atomic(out / ".keep", "")     # makes the folder
    (out / ".keep").unlink()
    with tempfile.TemporaryDirectory(dir=out) as tmp, \
            gzip.GzipFile(out / "history.csv.gz", "wb", mtime=0) as a, gzip.GzipFile(out / "inyear.csv.gz", "wb", mtime=0) as b:
        for i, (edinet_code, filings) in enumerate(by_company(parts, census, Path(tmp))):
            who.append((filings[0][0], edinet_code))
            annual = drop_ordinary_revenue(pn.build_facts((f for f in filings if f[2]["doc_type"] in ANNUAL), cfg, problems))
            in_year = drop_ordinary_revenue(iy.build_facts((f for f in filings if f[2]["doc_type"] not in ANNUAL), annual, cfg, problems))
            for file, rows, columns in ((a, annual, pn.FACT_COLUMNS), (b, in_year, iy.FACT_COLUMNS)):
                text = pn.to_csv(rows, columns)
                file.write((text if i == 0 else text.split("\n", 1)[1]).encode())
            compared, different = next_year(annual)
            count.update(companies=1, annual_rows=len(annual), in_year_rows=len(in_year), next_year_compared=compared,
                         next_year_different=different)
            years = {(r["period"], r["fiscal_year_end"]) for r in in_year if r["metric"] == "revenue" and int(r["primary"])
                     and int(r["rel_year"]) == 0 and r["basis"] == "ytd"}
            count["half_and_full_year"] += sum(("H1", y) in years for p, y in years if p == "FY")
    write_atomic(out / "companies.csv", companies(who, read_industries() if listed is None else listed))
    said = {"schema": "tokyo-comps/market-panel@1", "group": parts.group, **dict(sorted(count.items())), "unreadable": problems}
    write_atomic(out / "quality.json", json.dumps(said, ensure_ascii=False, indent=1) + "\n")
    return said


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--census", type=Path, required=True)
    ap.add_argument("--group", default="reader")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    said = build(Parts(args.work, args.group), read_reports(args.census / "reports.csv.gz"), args.out)
    print(json.dumps({k: v if k != "unreadable" else len(v) for k, v in said.items()}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
