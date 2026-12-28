"""The gates between a fetch and a load: may what was fetched be used?

    python -m market.quality --work DIR --census DIR --group reader --out FILE     exit 1 if a gate does not hold
    python -m market.quality --ours DIR                                            the same on the 5,071 reports of the 136
    python -m market.quality --may sealed                                          may this group be fetched at all?

CHECKS is the whole list. Every line counts something bad among something, and names the most that is let through. Some
stop the hand-over: what is not whole goes nowhere. The others stop the use: faults that are listed one by one, or a reader
that chokes on new companies, which only somebody who gets the lines can mend. Those are handed over, marked as not to be
used. The counts come from the ledgers and from market/pairs.py, so they can be made and published for the sealed group too:
no figure, no company, no report is in the answer. What the tables of the warehouse must hold is in warehouse/audit.py.

The sealed group is fetched only when docs/UNSEEN.md is no draft any more and the reader group has shown that filings are read
rightly (docs/MARKET.md): every check here held for it, with the reader as it is now, and of 200 figures drawn by lot (market/sheet.py)
and read by a person at most one was wrong. All of that has to be merged: a file on somebody's desk does not count."""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter
from collections.abc import Iterable
from pathlib import Path
from typing import Any, NamedTuple

from pipeline import archive as ar
from pipeline import inyear as iy
from pipeline import parse as ps
from pipeline.facts import write_atomic

from . import gates, industries, pairs, seal, sheet, split
from .fetch import ANNUAL, LINES, PART, Parts, as_lines, judge, lines_of, read_reports, wanted

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
READER = ("pipeline/parse.py", "pipeline/panel.py", "pipeline/inyear.py", "pipeline/history.py", "pipeline/archive.py", "pipeline/facts.py",
          "pipeline/elements.yaml", "market/gates.py", "market/panel.py")     # what decides how a figure is read
SCHEMA = "tokyo-comps/market-quality@1"
FULL_YEAR = 20      # annual reports in a year of filing; fewer say nothing about the year


class Check(NamedTuple):
    name: str
    bad: str            # what is counted
    of: str             # among what
    most: float         # it has to be less than this share; 0 lets nothing through
    stops: str          # "hand-over": nothing leaves the run; "use": the lines are handed over, but marked as not to be used


CHECKS = (
    Check("undamaged", "parts that are not what the ledger says", "parts", 0, "hand-over"),
    Check("complete", "reports the census names and nobody asked for", "reports the census names", 0, "hand-over"),
    Check("fetched", "reports that could not be fetched in three tries, or not read", "reports the census names", gates.SHARE, "use"),
    Check("not empty", "downloads without one line this project keeps", "reports the census names", 0.005, "use"),
    Check("not gone", "reports that have left EDINET's ten years", "reports the census names", 0.02, "use"),
    Check("known", "reports held that the census does not name", "reports held", 0.01, "hand-over"),
    Check("right group", "reports held of a company of another group", "reports held", 0, "hand-over"),
    Check("right filer", "reports that name another filer than EDINET's list", "reports held", 0, "use"),
    Check("lines", "reports held without a line in their part, or lines without a report", "reports held", 0, "hand-over"),
    Check("adds up", "reports that fail a check inside the report", "reports held", gates.SHARE, "use"),
    Check("companies", "companies with reports to fetch and none held", "companies with reports to fetch", 0.01, "use"),
    Check("sales", "annual reports without sales, banks, insurers and brokers left out", "annual reports held", 0.03, "use"),
    Check("sales every year", "the same in the worst year of filing", "annual reports of that year", 0.10, "use"),
    Check("next year", "figures that next year's report states otherwise by over 1%", "figures stated twice", 0.03, "use"),
)


def holds(check: Check, bad: int, of: int) -> bool:
    return gates.within(bad, of, check.most)


def judged(parts: Parts, census: dict[str, dict[str, str]]) -> tuple[dict[str, dict[str, Any]], int]:
    """(the last word on each report, reports without lines plus lines without a report). What the reader makes of a report is
    worked out from its lines now, so that a mended reader is judged and not the one that ran beside the download. The sealed
    group's lines are not read: there the ledger's word stands, and market/pairs.py counts a report without lines as not read."""
    got = parts.reports()
    if parts.group == "sealed":
        return got, 0
    cfg, seen, loose = ps.load_elements(), set(), 0
    for led in parts.ledgers():
        facts: dict[str, list[ps.Fact]] = {}
        for line in lines_of(parts, led):
            doc, element, context, unit, value = line.split("\t")
            facts.setdefault(doc, []).append(ps.Fact(element, context, unit, value))
        for doc, mine in facts.items():
            r = got.get(doc)
            if r is None or r["status"] != "held":
                loose += 1
            elif r["part"] == led["part"]:
                seen.add(doc)
                if doc in census:
                    now = judge(census[doc], mine, cfg, {k: r.get(k, "") for k in ("zip_bytes", "zip_sha256")})
                    got[doc] = {**now, "part": r["part"]}
    return got, loose + sum(r["status"] == "held" and d not in seen for d, r in got.items())


def counts(parts: Parts, census: list[dict[str, str]], invented: bool = False) -> dict[str, tuple[int, int]]:
    """{name of a check: (bad, of)}. `invented`: a market too small for pairs.py."""
    damaged = parts.damaged()
    if damaged or not parts.ledgers():      # nothing else can be said about parts that changed, or about none
        return {"undamaged": (len(damaged), len(parts.ledgers()))}
    named = {r["doc_id"]: r for r in census}
    whose = {(d, code) for d, r in parts.reports().items() if r["status"] == "held" for code in (r["edinet_code"], named.get(d, r)["edinet_code"])}   # by the ledger and by the census
    asked, (got, loose) = {r["doc_id"]: r for r in wanted(census, parts.group)}, judged(parts, named)
    held = {d: r for d, r in got.items() if r["status"] == "held"}
    found = {name: len(docs) for name, docs in gates.faults(got, asked).items()}
    finance = {e for e, r in industries.read().items() if r["industry"] in industries.FINANCE}
    annual = [r for r in held.values() if r["doc_type"] in ANNUAL and r["edinet_code"] not in finance and r.get("read") != "no"]
    years, without = Counter(r["listed_on"][:4] for r in annual), Counter(r["listed_on"][:4] for r in annual if "revenue" not in r["gives"])
    worst = max((y for y in years if years[y] >= FULL_YEAR), key=lambda y: without[y] / years[y], default="")
    who = {r["edinet_code"] for d, r in asked.items() if got.get(d, {}).get("status") != "gone"}
    n = len(held)
    out = {
        "undamaged": (0, len(parts.ledgers())),
        "complete": (found["missing"], len(asked)),
        "fetched": (found["not_got_or_read"], len(asked)),
        "not empty": (found["empty"], len(asked)),
        "not gone": (found["gone"], len(asked)),
        "known": (len(held.keys() - named.keys()), n),
        "right group": (len({d for d, code in whose if split.group(code) != parts.group}), n),
        "right filer": (found["other_filer"], n),
        "lines": (loose, n),
        "adds up": (found["wrong"], n),
        "companies": (len(who - {r["edinet_code"] for r in held.values()}), len(who)),
        "sales": (sum(without.values()), len(annual)),
        "sales every year": (without[worst], years[worst]) if worst else (0, len(annual)),
    }
    if not invented or len({r["edinet_code"] for r in held.values()}) >= pairs.LEAST:
        two = pairs.count(parts, census)
        out["next year"] = (two["different"], two["compared"])
        out["fetched"] = (max(found["not_got_or_read"], two["reports_not_read"]), len(asked))     # pairs.py reads again, and leaves out what it cannot read
    return out


def reader_sha() -> str:
    """One checksum of the programs that read a figure: a verdict holds for the reader it was made with, and for no other."""
    return hashlib.sha256("".join(hashlib.sha256((ROOT / f).read_bytes()).hexdigest() for f in READER).encode()).hexdigest()


def verdict(group: str, got: dict[str, tuple[int, int]]) -> dict[str, Any]:
    lines = [{"name": c.name, "bad": got[c.name][0], "of": got[c.name][1], "most": c.most, "holds": holds(c, *got[c.name])}
             for c in CHECKS if c.name in got]
    good = {x["name"] for x in lines if x["holds"]}
    return {"schema": SCHEMA, "group": group, "reader_sha256": reader_sha(), "hand_over": all(c.name in good for c in CHECKS if c.stops == "hand-over"),
            "holds": all(c.name in good for c in CHECKS), "checks": lines}


def table(said: dict[str, Any]) -> str:
    """As Markdown, for the page of the run."""
    what = {c.name: c for c in CHECKS}
    out = [f"### {said['group']}: {'every gate holds' if said['holds'] else 'NOT to be used'}", "", "| Gate | Counted | Found | Among | Less than | |", "|---|---|---:|---:|---:|---|"]
    for x in said["checks"]:
        out.append(f"| {x['name']} | {what[x['name']].bad} | {x['bad']:,} | {x['of']:,} | {x['most']:.1%} | {'holds' if x['holds'] else '**fails**: stops the ' + what[x['name']].stops} |")
    out += [f"| {c.name} | {c.bad} | not counted | | {c.most:.1%} | **fails** |" for c in CHECKS if c.name not in {x["name"] for x in said["checks"]}]
    return "\n".join(out) + "\n"


# -- may the sealed group be fetched? ----------------------------------------------------
def why_not_sealed(root: Path = seal.ROOT, trunk: str = "origin/main") -> list[str]:
    """What is still missing before the sealed group may be fetched; [] if nothing is. Every file it asks has to be merged as it stands."""
    folder, protocol = root / "tokyo-comps/data/market/reader", root / "tokyo-comps/docs/UNSEEN.md"
    if not (folder / "quality.json").is_file():
        return ["the reader group has not been fetched and checked (data/market/reader/quality.json)"]
    out = []
    for path in (folder / "quality.json", folder / sheet.NAME, folder / "manifest.json", protocol):
        try:
            seal.public(path, root, trunk)
        except seal.Sealed as e:
            out.append(str(e))
    if "**Status: draft" in protocol.read_text(encoding="utf-8"):
        out.append("docs/UNSEEN.md is still a draft")
    said = json.loads((folder / "quality.json").read_text(encoding="utf-8"))
    found = {x["name"]: (x["bad"], x["of"]) for x in said["checks"]}
    if said["schema"] != SCHEMA or said["group"] != "reader":
        out.append("quality.json is not the reader group's")
    if said.get("reader_sha256") != reader_sha():
        out.append("the programs that read filings have changed since the reader group was checked: check it again")
    out += [f"the reader group's gate '{c.name}' does not hold" for c in CHECKS if c.name not in found or not holds(c, *found[c.name])]
    return out + sheet.why_not(folder, said.get("sheet_sha256", ""))


# -- the 136 as parts --------------------------------------------------------------------
def ours(work: Path, census: Iterable[dict[str, str]]) -> Parts:
    """The kept reports of the 136 (data/history, data/inyear) as parts of the group `known`, as if fetched today. The
    downloads were not kept, so the ledger has no checksum of them."""
    entry = {r["doc_id"]: r for r in census}
    cfg, parts = ps.load_elements(), Parts(work, "known")
    docs = sorted(((m["filing_date"], m["doc_id"], m, facts) for archive in (ar.Archive(DATA / "history"), iy.archive_of(DATA / "inyear"))
                   for _, facts, m in archive.filings()), key=lambda d: d[:2])
    for i in range(0, len(docs), PART):
        lines, ledger = ["\t".join(LINES)], []
        for day, doc, m, facts in docs[i:i + PART]:
            row = entry.get(doc) or {"doc_id": doc, "doc_type": m["doc_type"], "edinet_code": m["edinet_code"], "sec_code": m["code"] + "0",
                                     "submitted": day, "listed_on": day, "period_start": m.get("period_start") or "", "period_end": m.get("period_end") or ""}
            lines += as_lines(doc, facts)
            ledger.append(judge(row, facts, cfg, {"zip_bytes": 0, "zip_sha256": ""}))
        if i + PART >= len(docs):       # annual reports of the years in which a company was not listed: the search went by securities code
            have = {d[1] for d in docs}
            ledger += [{"doc_id": r["doc_id"], "edinet_code": r["edinet_code"], "doc_type": r["doc_type"], "listed_on": r["listed_on"],
                        "status": "not_asked", "why": "no securities code"} for r in wanted(entry.values(), "known") if r["doc_id"] not in have and not r["sec_code"]]
        parts.write(i // PART + 1, "\n".join(lines) + "\n", {}, ledger)
    return parts


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path)
    ap.add_argument("--census", type=Path, default=DATA / "market" / "census")
    ap.add_argument("--group", choices=split.GROUPS)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--hand-over", action="store_true", help="exit 1 only if a gate of the hand-over does not hold")
    ap.add_argument("--ours", type=Path, metavar="DIR")
    ap.add_argument("--may", choices=split.GROUPS[1:])
    args = ap.parse_args(argv)
    rows = read_reports(args.census / "reports.csv.gz")
    if args.may:
        if args.may == "sealed" and (closed := why_not_sealed()):
            print("The sealed group is not fetched yet: " + "; ".join(closed) + ".")
            return 1
        n = len(wanted(rows, args.may))
        print(f"The group {args.may} may be fetched: {n:,} reports in all, about {n * 2.6 / 3600:.0f} hours if none is held yet.")
        return 0
    if args.ours:
        parts = ours(args.ours, rows)
    elif args.work and args.group:
        parts = Parts(args.work, args.group)
    else:
        ap.error("--work and --group, or --ours, or --may")
    said = verdict(parts.group, counts(parts, rows))
    if args.out:
        write_atomic(args.out, json.dumps(said, indent=1) + "\n")
    print(table(said))
    return 0 if said["hand_over" if args.hand_over else "holds"] else 1


if __name__ == "__main__":
    sys.exit(main())
