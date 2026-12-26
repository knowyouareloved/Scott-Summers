"""Write home/trace/data/<code>.json: every record behind a company's sales and operating profit, for "Follow one number".

    python3 home/tools/trace.py            write the files
    python3 home/tools/trace.py --check    fail if a committed file is not what this script writes
    python3 home/tools/trace.py --replay   read the reports of the chosen walks with the code as it was BEFORE each fix, and
                                           fail if the wrong figure the page tells of does not come out (needs the git history)

Nothing is worked out here that the pipeline has not written down: the rows are those of data/inyear/facts.csv, the lines
those of the kept extracts, the dates those the reports state, the forecasts those of the second study's fold table and of
the locked file. The only new thing is the join, and it stops where a row does not find its line. home/tests/trace.test.mjs
reads the finished files back and compares every field with its source. Layout: home/trace/README.md.
"""
from __future__ import annotations

import csv
import datetime as dt
import gzip
import io
import json
import math
import re
import subprocess
import sys
import tarfile
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any

HOME = Path(__file__).resolve().parents[1]
REPO = HOME.parent
TOKYO = REPO / "tokyo-comps"
DATA = TOKYO / "data"
OUT = HOME / "trace" / "data"
sys.path.insert(0, str(TOKYO))

from nowcast import panel as nc                    # noqa: E402

METRIC = {"revenue": "R", "operating_income": "O"}
STANDARD = {"JGAAP": "J", "IFRS": "I", "USGAAP": "U"}
PERIODS = ("Q1", "H1", "Q3", "FY")
LOCKED = ("rest", "share", "hier")                 # of the locked entrants: the sum, the usual share, the Bayesian model
DATES = ("CurrentFiscalYearStartDateDEI", "CurrentFiscalYearEndDateDEI", "CurrentPeriodEndDateDEI", "TypeOfCurrentPeriodDEI",
         "AccountingStandardsDEI")
# Lines of a report that a reader could take for the company's sales or operating profit: pipeline/panel.py's own two
# patterns (REVENUE_LIKE, NOT_REVENUE), with the summary table let in, and the same idea for profit.
SALES = re.compile(r"Revenue|Sales")
NOT_SALES = re.compile(r"Ratio|Rate|Growth|Cost|Expense|Proceeds|Payments|Gain|Loss|Segment|Customers|Receivable|Promotion|Tax|Shares|Investment")
PROFIT = re.compile(r"(?<!Non)Operating(Profit|Income)")
NOT_PROFIT = re.compile(r"Segment|Profitability|Ratio|Margin|Other|Adjust|CFIFRS|OpeCF|InvCF|FinCF")
PARENT = "_NonConsolidatedMember"
Row = dict[str, str]


def read(path: Path) -> list[Row]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def number(text: str) -> int | float:
    v = float(text)
    return int(v) if v.is_integer() else v


class Words:
    """A list of the different texts of one file, so that a long element name stands in it once."""

    def __init__(self) -> None:
        self.at: dict[Any, int] = {}

    def __call__(self, text: Any) -> int:
        return self.at.setdefault(text, len(self.at))


def kept(folder: str, doc: str) -> list[list[str]]:
    with gzip.open(DATA / folder / "filings" / f"{doc}.tsv.gz", "rt", encoding="utf-8", newline="") as f:
        return [line.rstrip("\n").split("\t") for line in f][1:]


def million(v: float) -> int:
    return round(v / 1e6) * 1_000_000


def forecasts() -> dict[str, list[list[Any]]]:
    """The plain sum of the second study, each with its terms and the documents they were read from."""
    seen, root = defaultdict(list), nc.read(DATA / "inyear")
    with gzip.open(TOKYO / "nowcast" / "out" / "real" / "folds.csv.gz", "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["entry"] != "rest" or r["point"] == "start" or r["status"] != "ok" or not r["value"]:
                continue
            day, year_end = dt.date.fromisoformat(r["origin"]), dt.date.fromisoformat(r["fy_end"])
            view = root.as_of(day).view(r["code"])
            e = view.evidence(year_end, r["point"])
            assert isinstance(e, nc.Evidence), (r["code"], r["fy_end"], r["point"], e)
            annual = view.own(e.prev_end, "FY")
            assert annual is not None
            sales = r["target"] == "R"
            now, then, full = (e.ytd, e.ytd_prev, e.fy_prev) if sales else (e.op_ytd, e.op_ytd_prev, e.op_fy_prev)
            assert now is not None and then is not None and full is not None and e.doc_id == r["doc_id"]
            base = float(r["rev0"])
            yen = (lambda t: math.exp(float(t))) if sales else (lambda t: float(t) * base)
            # the sum is the study's sum: to a millionth of last year's sales
            assert abs(yen(r["value"]) - (now + full - then)) < 1e-6 * base, (r["code"], r["fy_end"], r["point"], r["target"])
            seen[r["code"]].append([r["target"], r["point"], r["fy_end"], r["origin"], e.doc_id, annual.doc_id, int(now), int(then),
                                    int(full), million(yen(r["q10"])) if r["q10"] else None, million(yen(r["q90"])) if r["q90"] else None,
                                    million(yen(r["truth"])) if r["truth"] else None, int(r["scored"] == "True")])
    return seen


def locked() -> dict[str, dict[str, Any]]:
    """The company's lines of the locked file as they stand in it, with their line numbers."""
    record = TOKYO / "arena" / "record" / "2026"
    lock = json.loads((record / "lock.json").read_text(encoding="utf-8"))
    out: dict[str, dict[str, Any]] = {c["code"]: {"fye": c["fy_end"], "day": lock["locked_on"], "due": c["due"], "set": c["set"], "why": c.get("why"),
                                                  "lines": []} for c in lock["companies"]}
    for n, line in enumerate((record / "forecasts.csv").read_text(encoding="utf-8").splitlines(), 1):
        cell = line.split(",")
        if cell[0] in LOCKED:
            out[cell[2]]["lines"].append([n, line])
    return out


def build() -> dict[str, str]:
    names = {r["code"]: r for r in read(DATA / "inyear" / "companies.csv")}
    index = {**{d: ("history", r) for d, r in json.loads((DATA / "history" / "filings.json").read_text(encoding="utf-8"))["filings"].items()},
             **{d: ("inyear", r) for d, r in json.loads((DATA / "inyear" / "filings.json").read_text(encoding="utf-8"))["filings"].items()}}
    states = json.loads((DATA / "inyear" / "run_report.json").read_text(encoding="utf-8"))["companies"]
    found = json.loads((DATA / "inyear" / "checks.json").read_text(encoding="utf-8"))["findings"]
    read_by_hand = json.loads((DATA / "inyear" / "reviewed.json").read_text(encoding="utf-8"))
    facts: dict[str, list[Row]] = defaultdict(list)
    for r in read(DATA / "inyear" / "facts.csv"):
        if r["metric"] in METRIC and r["basis"] == "ytd":
            facts[r["code"]].append(r)
    newest = {(r["code"], r["fiscal_year_end"], r["period"], r["metric"]): r for r in read(DATA / "inyear" / "panel.csv") if r["metric"] in METRIC}
    past, lock = forecasts(), locked()
    files: dict[str, str] = {}
    for code in sorted(names):
        rows, me = facts[code], names[code]
        element, context, word = Words(), Words(), Words()
        documents = sorted({(r["filed_on"], r["doc_id"]) for r in rows})
        place = {doc: i for i, (_, doc) in enumerate(documents)}
        by_doc: dict[str, list[Row]] = defaultdict(list)
        for r in rows:
            by_doc[r["doc_id"]].append(r)
        docs, lines, where = [], [], {}
        for filed, doc in documents:
            folder, listed = index[doc]
            assert listed["filing_date"] == filed and listed["status"] == "held"
            raw = kept(folder, doc)
            stated = {line[0].split(":")[-1]: line[4] for line in raw if line[0].startswith("jpdei_cor:")}
            first = by_doc[doc][0]
            docs.append([doc, listed["doc_type"], filed, listed["description"], listed["sha256"][:16], listed["rows"], int("matched_by" in listed),
                         listed["parent_doc_id"], first["doc_period"], first["doc_fiscal_year_end"], [stated.get(k) for k in DATES]])
            used = {(part, r["context"]) for r in by_doc[doc] for part in r["element"].split(" - ")}
            own = {r["context"] for r in by_doc[doc] if r["rel_year"] == "0"}
            own |= {c + PARENT for c in own if not c.endswith(PARENT)}
            for name, label, ctx, unit, value in raw:
                local = name.split(":")[-1]
                like = ctx in own and ((SALES.search(local) and not NOT_SALES.search(local)) or (PROFIT.search(local) and not NOT_PROFIT.search(local)))
                if (name, ctx) in used or like:
                    assert unit == "円" and (doc, name, ctx) not in where, (doc, name, ctx)
                    where[(doc, name, ctx)] = len(lines)
                    lines.append([place[doc], element((name, label)), context(ctx), value])
        told = []
        for target, point, year_end, day, doc, annual, *yen in past.get(code, []):
            i = place[doc]                         # the forecast's day is its report's, and so is its year: neither is written twice
            assert docs[i][2] == day and docs[i][8] == point and docs[i][9] == year_end, (code, doc)
            told.append([target, i, place[annual], *yen])
        figures: dict[str, dict[str, Any]] = {}
        for r in rows:
            year = figures.setdefault(r["fiscal_year_end"], {})
            spot = year.setdefault(r["period"], {"span": [r["period_start"], r["period_end"], int(r["months"])]})
            assert spot["span"] == [r["period_start"], r["period_end"], int(r["months"])] and r["unit"] == "JPY" and r["single_months"] == ""
            at = [where[(r["doc_id"], part, r["context"])] for part in r["element"].split(" - ")]
            spot.setdefault(METRIC[r["metric"]], []).append(
                [at[0] if len(at) == 1 else at, STANDARD[r["standard"]], int(r["scope"] == "consolidated"), int(r["primary"]),
                 *([[word(x) for x in r["flags"].split(";")]] if r["flags"] else [])])
        for year_end, periods in figures.items():
            for period, spot in periods.items():
                for metric, letter in METRIC.items():
                    row = newest.get((code, year_end, period, metric))
                    if row:
                        spot[f"{letter}p"] = [word(row["regime"]), number(row["single"]) if row["single"] else None, int(row["single_months"]) if row["single_months"] else None,
                                              word(row["single_how"]), int(row["n_reports"]), int(row["restated"]), [word(x) for x in row["flags"].split(";") if x]]
        mine = []
        for x in found:
            if x["code"] == code:
                key = f"{x['check']} {code} {x['fiscal_year_end']} {x['period']} {x['metric']}"
                mine.append([x["check"], x["fiscal_year_end"], x["period"], x["metric"], x["detail"], x["explained_by"], read_by_hand.get(key)])
        head = {"schema": "scott-summers/trace@1", "code": code, "en": me["name_en"], "ja": me["name_ja"], "sector": [me["sector_en"], me["sector_ja"]]}
        parts: list[tuple[str, Any]] = [*head.items(), ("elements", [list(k) for k in element.at]), ("contexts", list(context.at)), ("words", list(word.at)),
                                        ("docs", docs), ("lines", lines), ("figures", figures), ("states", states[code]["years"]), ("findings", mine),
                                        ("forecasts", told), ("lock", lock.get(code))]
        files[f"{code}.json"] = "{" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in parts) + "}\n"
    return files


# -- the walks that tell of a fault: the reader as it was before the fix, on the same kept report -------------------------
OLD = r'''
import gzip, json, sys
sys.path.insert(0, sys.argv[1])
data, part, code, docs = sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5].split(",")
from pipeline import panel as pn, parse as ps
index = json.load(open(f"{data}/{part}/filings.json", encoding="utf-8"))["filings"]
def facts(doc):
    with gzip.open(f"{data}/{part}/filings/{doc}.tsv.gz", "rt", encoding="utf-8", newline="") as f:
        cells = [line.rstrip("\n").split("\t") for line in f][1:]
    return [ps.Fact(element=c[0], label=c[1], context=c[2], unit=c[3], raw=c[4]) for c in cells]
filings = [(code, facts(doc), index[doc]) for doc in docs]
if part == "history":
    rows = pn.build_facts(filings)
else:
    from pipeline import inyear as iy
    rows = iy.build_facts(filings, [])
print(json.dumps([{k: r.get(k) for k in ("doc_id", "fiscal_year_end", "period", "rel_year", "metric", "value", "source", "primary", "element")} for r in rows]))
'''
REPLAYS = json.loads((HOME / "trace" / "walks.json").read_text(encoding="utf-8")) if (HOME / "trace" / "walks.json").exists() else []


def reader_at(commit: str, part: str, code: str, docs: list[str]) -> list[dict[str, Any]]:
    """What pipeline/ of one commit makes of these kept reports. Before the two repositories were joined it stood at the root."""
    tree = subprocess.run(["git", "-C", str(REPO), "ls-tree", "--name-only", commit], capture_output=True, text=True, check=True).stdout.split()
    folder = "tokyo-comps/pipeline" if "tokyo-comps" in tree else "pipeline"
    with tempfile.TemporaryDirectory() as t:
        made = subprocess.run(["git", "-C", str(REPO), "archive", commit, folder], capture_output=True, check=True).stdout
        tarfile.open(fileobj=io.BytesIO(made)).extractall(t, filter="data")
        script = Path(t) / "old.py"
        script.write_text(OLD, encoding="utf-8")
        root = Path(t) / Path(folder).parent
        return json.loads(subprocess.run([sys.executable, "-I", str(script), str(root), str(DATA), part, code, ",".join(docs)],
                                         capture_output=True, text=True, check=True).stdout)


def replay() -> int:
    bad = 0
    for walk in REPLAYS:
        old = walk.get("replay")
        if not old:
            continue
        for commit, want in ((f"{old['commit']}^", old["before"]), (old["commit"], old["after"])):
            rows = reader_at(commit, old["part"], walk["code"], old["docs"])
            for w in want:
                got = [r["value"] if w["say"] == "value" else r[w["say"]] for r in rows if all(r[k] == v for k, v in w["where"].items())]
                ok = len(got) == 1 and (abs(got[0] - w["is"]) < 1e-9 * abs(w["is"]) if isinstance(w["is"], (int, float)) else got[0] == w["is"])
                bad += not ok
                print(f"{'ok  ' if ok else 'BAD '} {walk['id']} at {commit}: {w['where']} {w['say']} = {got} (the page says {w['is']})")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--replay" in argv:
        return replay()
    files = build()
    if "--check" in argv:
        have = {p.name for p in OUT.glob("*.json")}
        stale = sorted((have ^ set(files)) | {n for n in have & set(files) if (OUT / n).read_text(encoding="utf-8") != files[n]})
        print(f"home/trace/data is NOT what the frozen files give: {', '.join(stale[:8])}" if stale else "home/trace/data is what the frozen files give")
        return 1 if stale else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    for name, text in files.items():
        (OUT / name).write_text(text, encoding="utf-8")
    print(f"{len(files)} companies, {sum(len(t.encode()) for t in files.values()) / 1e6:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
