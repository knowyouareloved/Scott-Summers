"""Two hundred figures for a person to read again on EDINET's own page, drawn by lot.

    python -m market.sheet --panel DIR --census DIR --seed TEXT --out FILE

The checks of a program share its blind spots, so docs/MARKET.md asks for this before the reader is trusted on companies
that nobody may look at. Fifty of them are operating profits under IFRS, where no check inside a report can see a wrong one
(docs/MARKET.md); the others may be any figure. The lot is the SHA-256 of the seed and the figure's place. The seed is made of the
fetched lines and of the reader's own code, so nobody can choose, and a mended reader gets new figures to be tried on.

Whoever reads the sheet writes `right`, `wrong` or `cannot tell` in the column `verdict` and may add a remark; the last counts as wrong.
Everything else must stay as drawn: the checksum of the drawn columns is in quality.json.

What it shows: with one wrong in 200, error rates above 2.4% are excluded (95%). A reader that is wrong in 1% of all figures still passes
in 40% of all draws."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import sys
from pathlib import Path

from pipeline.facts import write_atomic

SIZE, IFRS, WRONG = 200, 50, 1
VERDICTS = ("right", "wrong", "cannot tell")
NAME = "read_by_hand.csv"
DRAWN = ("no", "doc_id", "company", "period_end", "period", "what", "accounts", "yen")
COLUMNS = (*DRAWN, "verdict", "remark")
WHAT = {"revenue": "sales", "operating_income": "operating profit"}


def draw(panel: Path, census: Path, seed: str, size: int = SIZE) -> str:
    """The sheet as CSV: figures a report states for its own period, annual and in-year, each with the same chance."""
    with (census / "filers.csv").open(encoding="utf-8", newline="") as f:
        names = {r["edinet_code"]: r["filer_name"] for r in csv.DictReader(f)}
    with gzip.open(census / "reports.csv.gz", "rt", encoding="utf-8", newline="") as f:
        filer = {r["doc_id"]: names[r["edinet_code"]] for r in csv.DictReader(f)}
    pool: dict[str, tuple[str, ...]] = {}
    blind = set()
    for file in ("history", "inyear"):
        with gzip.open(panel / f"{file}.csv.gz", "rt", encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                if r["metric"] in WHAT and r["rel_year"] == "0" and r["primary"] == "1" and r.get("basis", "ytd") == "ytd":
                    period = r.get("period", "FY")
                    lot = hashlib.sha256(f"{seed}|{r['doc_id']}|{r['metric']}|{period}".encode()).hexdigest()
                    pool[lot] = (r["doc_id"], filer.get(r["doc_id"], ""), r["fiscal_year_end"], period, WHAT[r["metric"]], r["scope"], r["value"])
                    if r["metric"] == "operating_income" and r["standard"] == "IFRS":
                        blind.add(lot)
    drawn = sorted(blind)[: IFRS * size // SIZE]
    drawn += [x for x in sorted(pool) if x not in drawn][: size - len(drawn)]
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(COLUMNS)
    for i, lot in enumerate(sorted(drawn), 1):
        w.writerow((i, *pool[lot], "", ""))
    return out.getvalue()


def fingerprint(text: str) -> str:
    """The checksum of what was drawn, without the reader's two columns."""
    rows = [[r[c] or "" for c in DRAWN] for r in csv.DictReader(io.StringIO(text))]
    return hashlib.sha256("\n".join("\t".join(r) for r in rows).encode()).hexdigest()


def why_not(folder: Path, drawn: str) -> list[str]:
    """What is missing on the sheet of the reader group; [] if it has been read and at most one figure was wrong."""
    path = folder / NAME
    if not path.is_file():
        return [f"nobody has read the {SIZE} figures (data/market/reader/{NAME})"]
    text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")      # a spreadsheet program may have saved it
    rows = list(csv.DictReader(io.StringIO(text)))
    if len(rows) != SIZE or not drawn or any(c not in rows[0] for c in COLUMNS) or fingerprint(text) != drawn:
        return [f"{NAME} is not the sheet that was drawn"]
    said = [(r["verdict"] or "").strip().lower() for r in rows]
    if left := sum(v not in VERDICTS for v in said):
        return [f"{left} of the {SIZE} figures on {NAME} have no verdict yet"]
    wrong = len(said) - said.count("right")
    return [f"{wrong} of the {SIZE} figures are wrong or cannot be told, and {WRONG} is the most"] if wrong > WRONG else []


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--panel", type=Path, required=True)
    ap.add_argument("--census", type=Path, required=True)
    ap.add_argument("--seed", required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    text = draw(args.panel, args.census, args.seed)
    write_atomic(args.out, text)
    print(f"{text.count(chr(10)) - 1} figures drawn, sheet {fingerprint(text)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
