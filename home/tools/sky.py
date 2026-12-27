"""Write home/sky/sky.json: where every company-year stands on the map "The sky at half-year".

    python3 home/tools/sky.py            write the file
    python3 home/tools/sky.py --check    fail if the committed file is not what this script writes

A star is one company in one fiscal year. Across: how its sales of the first half changed on the first half before. Up: how the full
year then changed on the year before. Both as natural logarithms in thousandths, so that a doubling and a halving are equally far from
the middle. Its size: last year's sales, as a hundredth of the logarithm (base 10) of million yen.

Finished years come from home/cases.json (the second study's cases, with both years on one basis; home/tools/cases.py says what is left
out). In the year in progress a company has no star if its half-year report restates last year's first half by more than 1%, the same rule. For the year in progress nobody knows how high a star will stand: there the height is the middle of the forecast locked in
tokyo-comps/arena/record, and the year is named in "open".
"""
from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

HOME = Path(__file__).resolve().parents[1]
OUT = HOME / "sky" / "sky.json"
UNREAD = 0           # companies kept sealed for a registered test: the page counts them and draws none. None yet: only the 136 are here


def fiscal_year(end: str) -> int:
    """The project's rule (ARENA.md, section 3): fiscal year Y ends from April of Y to March of Y + 1."""
    return int(end[:4]) - (int(end[5:7]) < 4)


def restated(companies: list[dict[str, object]]) -> set[str]:
    """Companies whose newest half-year report states last year's first half more than 1% away from what was first reported."""
    first: dict[tuple[str, str], tuple[str, float]] = {}
    again: dict[str, tuple[str, float]] = {}
    documents = {c["doc_id"]: c["code"] for c in companies}
    with open(HOME.parent / "tokyo-comps" / "data" / "inyear" / "facts.csv", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if (r["metric"], r["basis"], r["period"], r["primary"]) != ("revenue", "ytd", "H1", "1"):
                continue
            year = (r["code"], r["fiscal_year_end"])
            if r["rel_year"] == "0" and (year not in first or r["filed_on"] < first[year][0]):
                first[year] = (r["filed_on"], float(r["value"]))
            if r["rel_year"] == "1" and r["doc_id"] in documents:
                again[r["code"]] = (r["fiscal_year_end"], float(r["value"]))
    return {str(code) for code, (end, value) in again.items() if (code, end) in first and abs(value / first[code, end][1] - 1) > 0.01}


def star(index: int, last_half: float, last_full: float, half: float, full: float) -> tuple[int, int, int, int]:
    return index, round(1000 * math.log(half / last_half)), round(1000 * math.log(full / last_full)), round(100 * math.log10(last_full))


def build() -> dict[str, object]:
    cases = json.loads((HOME / "cases.json").read_text(encoding="utf-8"))
    shape = json.loads((HOME / "shape.json").read_text(encoding="utf-8"))["companies"]
    sectors = sorted({c["sector"][0]: c["sector"] for c in shape}.values())
    place = {s[0]: i for i, s in enumerate(sectors)}
    companies = sorted(shape, key=lambda c: c["code"])
    index = {c["code"]: i for i, c in enumerate(companies)}
    years: dict[int, list[tuple[int, int, int, int]]] = {}
    at = {f: i for i, f in enumerate(cases["fields"])}
    for row in cases["cases"]:
        years.setdefault(fiscal_year(row[at["fy_end"]]), []).append(
            star(index[row[at["code"]]], *(row[at[k]] for k in ("last_half", "last_full", "half", "full"))))
    contest = json.loads((HOME / "company" / "contest.json").read_text(encoding="utf-8"))
    now = contest["fiscal_year"]
    lock = json.loads((HOME.parent / "tokyo-comps" / "arena" / "record" / str(now) / "lock.json").read_text(encoding="utf-8"))
    other_basis = restated(lock["companies"])
    for path in sorted((HOME / "machine" / "company").glob("*.json")):
        c = json.loads(path.read_text(encoding="utf-8"))
        if fiscal_year(c["fy_end"]) != now or c["code"] in other_basis:
            continue
        years.setdefault(now, []).append(star(index[c["code"]], c["last_half"] / 1e6, c["last"] / 1e6, c["half"] / 1e6, c["locked"][1] / 1e6))
    for y, found in years.items():
        if len({s[0] for s in found}) != len(found):
            raise SystemExit(f"fiscal {y}: a company with two stars")
    return {"schema": "scott-summers/sky@1", "test": False, "open": now, "locked_on": contest["locked_on"], "unread": UNREAD, "sectors": sectors,
            "companies": [[c["code"], c["en"], c["ja"], place[c["sector"][0]]] for c in companies],
            "years": {str(y): [list(column) for column in zip(*sorted(stars))] for y, stars in sorted(years.items())}}


def main(argv: list[str]) -> int:
    found = build()
    made = json.dumps(found, ensure_ascii=False, separators=(",", ":")) + "\n"
    if "--check" in argv:
        same = OUT.exists() and OUT.read_text(encoding="utf-8") == made
        print(f"home/sky/sky.json is {'' if same else 'NOT '}what the project's files give")
        return 0 if same else 1
    OUT.write_text(made, encoding="utf-8")
    print({y: len(c[0]) for y, c in found["years"].items()}, len(made), "bytes")                                      # type: ignore[attr-defined]
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
