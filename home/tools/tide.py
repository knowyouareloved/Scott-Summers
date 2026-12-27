#!/usr/bin/env python3
"""home/tide/tide.json: one season after another, day by day, from the committed output of tokyo-comps/tide (docs/TIDE.md).

    python3 home/tools/tide.py            # write it
    python3 home/tools/tide.py --check    # fail if it is not what the committed output gives

Standard library only. Nothing is computed here but differences from last year, in hundredths of a percent, with two decimals: a page
that rounds what was already rounded prints another last digit than the tables do.
"""
import csv
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "tokyo-comps" / "tide" / "out" / "real"
OUT = ROOT / "home" / "tide" / "tide.json"
WAYS = ("apart", "hearing")                     # the two the page can show; which one it opens with is the rule's choice
OPEN = "2026"


def change(value):
    figure = round(10000 * (float(value) - 1), 2)
    return int(figure) if figure == int(figure) else figure


def build():
    results = json.loads((SOURCE / "results.json").read_text(encoding="utf-8"))
    if results["synthetic"]:
        raise SystemExit("invented companies may not become a page")
    names = {}
    with open(ROOT / "tokyo-comps" / "data" / "inyear" / "companies.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            names[row["code"]] = [row["code"], row["name_en"], row["name_ja"]]
    path = {}
    with open(SOURCE / "path.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["way"] in WAYS:
                path.setdefault((row["target"], row["year"], row["day"]), {})[row["way"]] = row
    used, targets = [], {}
    for target in ("R", "O"):
        found = results["targets"][target]
        years = {}
        for year, about in [*sorted(found["years"].items()), (OPEN, found["in_progress"])]:
            days = []
            for (t, y, day), ways in sorted(path.items()):
                if (t, y) != (target, year):
                    continue
                first = ways[WAYS[0]]
                code = first["largest"]
                if code and code not in used:
                    used.append(code)
                days.append([day, int(first["halves"]), int(first["years"]), round(1000 * float(first["halves_of_sales"])), round(1000 * float(first["years_of_sales"])),
                             used.index(code) if code else -1, int(first["report"] == "year"), *([change(ways[w][k]) for k in ("low", "middle", "high")] for w in WAYS)])
            years[year] = {"companies": about["companies"], "worth": round(about["worth"]), "last": round(about["last_total"] / 1e9), "truth": days[-1][7][1] if "truth" in about else None, "days": days}
        targets[target] = {"way": found["chosen"]["way"], "years": years}
    return {"schema": "scott-summers/tide@1", "test": False, "source_sha256": hashlib.sha256((SOURCE / "path.csv").read_bytes()).hexdigest(), "panel_day": results["panel_day"],
            "ways": list(WAYS), "companies": [names[code] for code in used], "targets": targets}


def main():
    text = json.dumps(build(), ensure_ascii=False, separators=(",", ":")).replace('],["20', '],\n["20') + "\n"
    if "--check" in sys.argv:
        if text != OUT.read_text(encoding="utf-8"):
            raise SystemExit("home/tide/tide.json is not what tokyo-comps/tide/out/real gives: python3 home/tools/tide.py")
        print("ok: home/tide/tide.json is what the committed output gives")
        return
    OUT.write_text(text, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
