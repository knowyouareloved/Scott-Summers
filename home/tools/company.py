"""Write home/company/contest.json: the locked forecasts of the years in progress, for "Who is closer?".

    python3 home/tools/company.py            write the file
    python3 home/tools/company.py --check    fail if the committed file is not what this script writes

Reads the locked record of tokyo-comps/arena (never writes there): three forecasts per company-year and figure, in million yen.
"rest" is the plain sum, "share" the company's own usual share, "model" the one named before the lock (hier for sales, pool for
operating profit). The company's own forecast has a place of its own, "said": null as long as nobody has read it. It comes from the two
readers' entries in tokyo-comps/data/guidance/ and from nowhere else (guidance/entry.py decides what may be used): what the company had
said last by the day the half-year report was filed, the same day the locked forecasts stand on.
"""
from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path
from typing import Any, Iterable, Mapping

HOME = Path(__file__).resolve().parents[1]
ROOT = HOME.parent
sys.path.insert(0, str(ROOT / "tokyo-comps"))

from guidance import entry                       # noqa: E402

RECORD = ROOT / "tokyo-comps" / "arena" / "record"
OUT = HOME / "company" / "contest.json"
YEAR = "2026"
MODEL = {"R": "hier", "O": "pool"}
MILLION = 1e6


def rows(path: Path) -> list[dict[str, str]]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def own_word(numbers: Iterable[Mapping[str, Any]], disputes: Iterable[Mapping[str, str]], code: str, fy_end: str, target: str, day: str) -> dict[str, Any] | None:
    """The company's word as it stood on a day: a number only if entry.py calls it usable, and why there is none otherwise."""
    now = entry.standing_on(numbers, code, fy_end, target, day)
    if now is None:                                                # read, but the two readers have not agreed: that is not "not read"
        return {"kind": "not_used"} if any((d["code"], d["fiscal_year_end"]) == (code, fy_end) for d in disputes) else None
    if now["usable"] != "yes":
        return {"kind": now["kind"] if now["kind"] not in entry.NUMBERED else "not_used", "on": now["said_on"]}
    ends = (now["low"], now["high"])
    out: dict[str, Any] = {"value": round(ends[0] / MILLION)} if ends[0] == ends[1] else {"low": round(ends[0] / MILLION), "high": round(ends[1] / MILLION)}
    out["on"] = now["said_on"]
    # back through the earlier releases we hold: since when has it been this number, and what was it before?
    story = sorted((r for r in numbers if (r["code"], r["fiscal_year_end"], r["target"]) == (code, fy_end, target) and r["said_on"] < now["said_on"]),
                   key=lambda r: (r["said_on"], r["release"]), reverse=True)
    for r in story:
        if r["usable"] != "yes":
            break
        if (r["low"], r["high"]) == ends:
            out["since"] = r["said_on"]
            continue
        if r["middle"] != now["middle"]:
            out["before"] = round(r["middle"] / MILLION)
        break
    return out


def build(folder: Path = entry.FOLDER) -> dict[str, object]:
    lock = json.loads((RECORD / YEAR / "lock.json").read_text(encoding="utf-8"))
    levels = [f"q{round(100 * q):02d}" for q in lock["quantiles"]]
    names = {c["code"]: c for c in json.loads((HOME / "shape.json").read_text(encoding="utf-8"))["companies"]}
    said: dict[tuple[str, str, str], list[int]] = {}
    for r in rows(RECORD / YEAR / "forecasts.csv"):
        kind = "model" if r["entrant"] == MODEL[r["target"]] else r["entrant"]
        if kind not in ("rest", "share", "model"):
            continue
        # sales are kept as the logarithm of yen, operating profit as a part of last year's sales
        value = (lambda q: math.exp(q)) if r["target"] == "R" else (lambda q, s=float(r["scale"]): q * s)
        said[r["code"], r["target"], kind] = [round(value(float(r[k])) / MILLION) for k in levels]
    outcome = {(r["code"], r["fy_end"], r["target"]): r for r in rows(RECORD / "live" / "outcomes.csv")}
    numbers, disputes, _ = entry.merge(folder, entry.locked(int(YEAR)))
    found = []
    for c in sorted(lock["companies"], key=lambda c: c["code"]):
        who, row = names[c["code"]], {k: c[k] for k in ("code", "fy_end", "made", "due", "set", "why")}
        row.update(en=who["en"], ja=who["ja"], sector=who["sector"][0])
        for t in ("R", "O"):
            if (c["code"], t, "rest") not in said:
                row[t] = None                                      # the company files no operating profit
                continue
            end = outcome.get((c["code"], c["fy_end"], t))
            row[t] = {"last": round(c[t]["last_year"] / MILLION), "ytd": round(c[t]["ytd"] / MILLION),
                      **{k: said[c["code"], t, k] for k in ("rest", "share", "model")},
                      "said": own_word(numbers, disputes, c["code"], c["fy_end"], t, c["made"]), "outcome": result(end) if end else None}
        found.append(row)
    return {"schema": "scott-summers/contest@1", "test": folder.resolve() != entry.FOLDER.resolve(), "fiscal_year": lock["fiscal_year"], "locked_on": lock["locked_on"], "unit": "million yen",
            "levels": lock["quantiles"], "forecasts_sha256": lock["forecasts_sha256"], "companies": found}


def result(row: dict[str, str]) -> dict[str, object] | None:
    """An outcome the arena's scorer has read. One it left out is no outcome here either."""
    if row.get("reason") or not row.get("value"):
        return None
    return {"value": round(float(row["value"]) / MILLION), "on": row["filed_on"], "doc": row["doc_id"]}


def main(argv: list[str]) -> int:
    found = build()
    head = json.dumps({k: v for k, v in found.items() if k != "companies"}, ensure_ascii=False, separators=(",", ":"))[:-1]
    lines = ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in found["companies"])          # type: ignore[attr-defined]
    made = f'{head},"companies":[\n{lines}\n]}}\n'
    if "--check" in argv:
        same = OUT.exists() and OUT.read_text(encoding="utf-8") == made
        print(f"home/company/contest.json is {'' if same else 'NOT '}what the locked record gives")
        return 0 if same else 1
    OUT.write_text(made, encoding="utf-8")
    print(f"{len(found['companies'])} company-years, {len(made)} bytes")                                              # type: ignore[arg-type]
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
