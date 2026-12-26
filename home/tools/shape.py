"""Write home/shape.json: how each company's sales spread over its fiscal year, for "The shape of a year".

    python3 home/tools/shape.py            write the file
    python3 home/tools/shape.py --check    fail if the committed file is not what this script writes

The shares are the ones the own-share rule of the second study uses (tokyo-comps/nowcast/panel.py, View.shares):
sales reported by the end of the first quarter, the half year and the third quarter, as a part of the full year's
sales, for every year whose reports state both under one accounting standard. Read from the frozen in-year panel.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HOME = Path(__file__).resolve().parents[1]
TOKYO = HOME.parent / "tokyo-comps"
sys.path.insert(0, str(TOKYO))

import csv                                       # noqa: E402

from nowcast import panel                        # noqa: E402

OUT = HOME / "shape.json"
QUARTER_YEARS = 3                                # an average over fewer years with all three in-year reports is not drawn


def build() -> dict[str, object]:
    data = panel.read(TOKYO / "data" / "inyear")
    with open(TOKYO / "data" / "inyear" / "companies.csv", encoding="utf-8") as f:
        names = {row["code"]: row for row in csv.DictReader(f)}
    companies = []
    for code in sorted(data.by_code):
        view = data.view(code)
        q1, h1, q3 = (dict(view.shares(period)) for period in ("Q1", "H1", "Q3"))
        whole = [y for y in h1 if y in q1 and y in q3 and q1[y] < h1[y] < q3[y] < 1]
        quarters = None
        if len(whole) >= QUARTER_YEARS:
            parts = [(q1[y], h1[y] - q1[y], q3[y] - h1[y], 1 - q3[y]) for y in whole]
            quarters = [round(100 * sum(p[i] for p in parts) / len(parts), 1) for i in range(4)]
        row = names[code]
        companies.append({"code": code, "en": row["name_en"], "ja": row["name_ja"], "sector": [row["sector"], row["sector_en"], row["sector_ja"]],
                          "half": [[y.isoformat(), round(100 * share, 1)] for y, share in sorted(h1.items())], "quarters": quarters, "quarter_years": len(whole)})
    return {"schema": "scott-summers/shape@1", "companies": companies}


def main(argv: list[str]) -> int:
    found = build()
    rows = ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in found["companies"])       # type: ignore[attr-defined]
    made = f'{{"schema":{json.dumps(found["schema"])},"companies":[\n{rows}\n]}}\n'
    if "--check" in argv:
        same = OUT.exists() and OUT.read_text(encoding="utf-8") == made
        print("home/shape.json is what the frozen panel gives" if same else "home/shape.json is NOT what the frozen panel gives")
        return 0 if same else 1
    OUT.write_text(made, encoding="utf-8")
    print(f"{len(found['companies'])} companies")                                                                  # type: ignore[arg-type]
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
