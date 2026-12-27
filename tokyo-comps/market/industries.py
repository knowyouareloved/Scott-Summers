"""Which industry a filer is in, and how our 17 sectors lie inside the exchange's 33 industries.

    python -m market.industries --take Edinetcode.zip     the public code list -> data/market/industries.csv
    python -m market.industries                           industries.csv and our 136 -> data/market/sectors.csv
    python -m market.industries --check                   exit 1 if sectors.csv would change

A model fitted on the 136 knows 17 sectors of our own making. A new company comes with one of EDINET's industries, and
the two do not match one to one: our 38 retailers are of five sectors. So no hand draws lines here. `sectors.csv` counts how
many of the 136 of an industry are in each sector, and `shares` gives those counts as shares: a new company is one of
them with that probability. Eighteen industries hold none of ours; there `shares` is empty, and the model must take a
sector it has never seen.

The code list (https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip) also names private persons
with their addresses. Only companies are taken, and of them no address."""
from __future__ import annotations

import argparse
import csv
import io
import sys
import zipfile
from collections import Counter
from pathlib import Path

from pipeline.facts import write_atomic

ROOT = Path(__file__).resolve().parents[1]
INTO = ROOT / "data" / "market"
OURS = ROOT / "data" / "history" / "companies.csv"
COMPANIES = ("内国法人・組合", "外国法人・組合")      # who must file; no private person, no public body
FIELDS = {"ＥＤＩＮＥＴコード": "edinet_code", "証券コード": "sec_code", "上場区分": "listed", "連結の有無": "group_accounts",
          "提出者業種": "industry", "提出者名（英字）": "name_en"}
FINANCE = frozenset({"銀行業", "保険業", "証券、商品先物取引業"})     # shown, never scored (docs/MARKET.md)


def take(data: bytes) -> str:
    """The code list as EDINET sends it -> industries.csv: every company that must file, listed or not."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        text = z.read("EdinetcodeDlInfo.csv").decode("cp932")
    out = io.StringIO()
    w = csv.DictWriter(out, list(FIELDS.values()), lineterminator="\n")
    w.writeheader()
    for r in sorted(csv.DictReader(io.StringIO(text.split("\n", 1)[1])), key=lambda r: r["ＥＤＩＮＥＴコード"]):
        if r["提出者種別"] in COMPANIES:
            w.writerow({ours: " ".join(r[theirs].split()) for theirs, ours in FIELDS.items()}
                       | {"listed": int(r["上場区分"] == "上場"), "group_accounts": {"有": "1", "無": "0"}.get(r["連結の有無"], "")})
    return out.getvalue()


def read(path: Path = INTO / "industries.csv") -> dict[str, dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return {r["edinet_code"]: r for r in csv.DictReader(f)}


def count(industries: dict[str, dict[str, str]], ours: Path = OURS) -> str:
    with ours.open(encoding="utf-8", newline="") as f:
        mine = Counter((industries[r["edinet_code"]]["industry"], r["sector"]) for r in csv.DictReader(f))
    listed = Counter(r["industry"] for r in industries.values() if r["listed"] == "1")
    lines = ["industry,listed_companies,sector,ours"]
    for industry in sorted(listed.keys() | {i for i, _ in mine}):
        inside = sorted((s, n) for (i, s), n in mine.items() if i == industry) or [("", 0)]
        lines += [f'"{industry}",{listed[industry]},{s},{n}' for s, n in inside]
    return "\n".join(lines) + "\n"


def shares(industry: str, path: Path = INTO / "sectors.csv") -> dict[str, float]:
    """{our sector: share}, adding up to 1, or {} for an industry that none of the 136 is in (or an unknown one)."""
    with path.open(encoding="utf-8", newline="") as f:
        n = {r["sector"]: int(r["ours"]) for r in csv.DictReader(f) if r["industry"] == industry and r["sector"]}
    return {s: k / sum(n.values()) for s, k in n.items()}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--take", type=Path)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.take:
        write_atomic(INTO / "industries.csv", take(args.take.read_bytes()))
    text = count(read())
    path = INTO / "sectors.csv"
    if args.check:
        same = path.exists() and path.read_text(encoding="utf-8") == text
        print("sectors.csv is what the two lists give" if same else "sectors.csv would change", file=sys.stdout if same else sys.stderr)
        return 0 if same else 1
    write_atomic(path, text)
    print(text, end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
