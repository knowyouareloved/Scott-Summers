"""Which EDINET filer an emitter is.

    python -m emissions.match --take Edinetcode.zip     EDINET's code list -> data/emissions/corporate_numbers.csv
    python -m emissions.match --sample                  the names read by hand against what the rule says

The ministry lists legal entities, and so does EDINET. The corporate number decides where both give it. Otherwise the
name does, as the filer had it when that year's emissions were reported. A company that turns itself into a holding
often leaves its old name to a new subsidiary, which then runs the factories: so a name counts only at its time, and
unlike in pipeline.archive.name_key the word for a holding is part of it. Two candidates are no match, and neither
is a name the ministry marks as shared by several emitters, unless a year with corporate numbers has settled that emitter."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import functools
import gzip
import io
import re
import sys
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

from market import industries
from pipeline.facts import write_atomic

ROOT = Path(__file__).resolve().parents[1] / "data"
NUMBERS = ROOT / "emissions" / "corporate_numbers.csv"
SAMPLE = ROOT / "emissions" / "match_sample.csv"
REPORTS = ROOT / "market" / "census" / "reports.csv.gz"
SHARED = re.compile(r"\((北海道|東京都|京都府|大阪府|[^()]{2,3}県)\)$")      # the ministry's mark behind a name that several emitters have


@functools.cache
def key(name: str) -> str:
    """A name without what varies between two honest spellings: width, case, spaces, dots, short forms of 株式会社. Whether
    that stands in front or behind stays: 株式会社ホットマン sells car parts, ホットマン株式会社 towels."""
    text = re.sub(r"\(株\)|㈱", "株式会社", unicodedata.normalize("NFKC", name).upper())
    return re.sub(r"[\s・･.,、&'’\-‐−]+", "", text)


def take(data: bytes, wanted: set[str]) -> str:
    """EDINET's code list -> corporate numbers of the companies of the census."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        text = z.read("EdinetcodeDlInfo.csv").decode("cp932")
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(["edinet_code", "corporate_number"])
    for r in sorted(csv.DictReader(io.StringIO(text.split("\n", 1)[1])), key=lambda r: r["ＥＤＩＮＥＴコード"]):
        if r["ＥＤＩＮＥＴコード"] in wanted and r["提出者種別"] in industries.COMPANIES:
            w.writerow([r["ＥＤＩＮＥＴコード"], r["提出者法人番号"].strip()])
    return out.getvalue()


@functools.cache
def one_entity(edinet_code: str) -> bool:
    """No group accounts: the emitter and the sales in the report are the same legal entity (the state of today's code list)."""
    return industries.read().get(edinet_code, {}).get("group_accounts") == "0"


class Matcher:
    def __init__(self, reports: Path = REPORTS, numbers: Path = NUMBERS):
        with numbers.open(encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        self.by_number = {r["corporate_number"]: r["edinet_code"] for r in rows if r["corporate_number"]}
        self.numbered = frozenset(self.by_number.values())
        self.names: dict[str, dict[str, str]] = defaultdict(dict)       # code -> name key -> the last day it is seen
        with gzip.open(reports, "rt", encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                if k := key(r["filer_name"]):
                    self.names[r["edinet_code"]][k] = max(r["listed_on"], self.names[r["edinet_code"]].get(k, ""))
        self._by_name: dict[int, dict[str, set[str]]] = {}
        self.shared: set[str] = set()       # emitters whose name several have, by the mark of any year or by standing twice in one file
        self.settled: dict[tuple[str, str], str] = {}       # (emitter code, name as printed) -> EDINET code, by corporate number

    def by_name(self, year: int) -> dict[str, set[str]]:
        """Names on 31 July after the fiscal year, when its emissions are due. EDINET's lists print a later name beside many
        older reports, so the first day of a name says nothing. The last one does: of the names still seen on that day or
        later, the filer had the one that went out of use first. Before the census begins (December 2016) that is its oldest."""
        if year not in self._by_name:
            day, out = dt.date(year + 1, 7, 31).isoformat(), defaultdict(set)
            for code, mine in self.names.items():
                _, k = min((d, k) for k, d in mine.items() if d >= day) if max(mine.values()) >= day else max((d, k) for k, d in mine.items())
                out[k].add(code)
            self._by_name[year] = out
        return self._by_name[year]

    def twins(self, names: dict[str, str]) -> None:
        """Every emitter of one file, code -> name. The ministry's files of FY2015 and FY2018 lack the mark behind a shared name."""
        same = defaultdict(list)
        for code, name in names.items():
            same[key(name)].append(code)
            if SHARED.search(unicodedata.normalize("NFKC", name).strip()):
                self.shared.add(code)
        self.shared.update(c for codes in same.values() if len(codes) > 1 for c in codes)

    def settle(self, emitter: str, name: str, number: str) -> None:
        if number in self.by_number:
            self.settled[emitter, key(name)] = self.by_number[number]

    def find(self, name: str, year: int, number: str = "", emitter: str = "") -> tuple[str, str]:
        """(EDINET code, how), or ("", why not)."""
        if number and number in self.by_number:
            return self.by_number[number], "corporate_number"
        if not number and (code := self.settled.get((emitter, key(name)))):
            return code, "emitter_code"
        plain = unicodedata.normalize("NFKC", name).strip()
        if emitter in self.shared or SHARED.search(plain):
            return "", "shared_name"
        found = self.by_name(year).get(key(plain), set())
        if len(found) != 1:
            return "", "ambiguous" if found else "none"
        (code,) = found
        if number and code in self.numbered:
            return "", "other_number"           # same name, another legal entity
        return code, "name"


def wilson(bad: int, n: int) -> tuple[float, float]:
    """95% interval of a share."""
    if not n:
        return 0.0, 1.0
    z, p = 1.959964, bad / n
    mid, half = p + z * z / (2 * n), z * (p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5
    return max(0.0, (mid - half) / (1 + z * z / n)), min(1.0, (mid + half) / (1 + z * z / n))


def judge(matcher: Matcher, path: Path = SAMPLE) -> dict[str, int]:
    """`truth` in the sample is the EDINET code a person found, or empty for none."""
    n = dict.fromkeys(("read", "companies", "matched", "wrong", "missed"), 0)
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            said = matcher.find(r["emitter_name"], int(r["fiscal_year"]))[0]
            n["read"] += 1
            n["companies"] += bool(r["truth"])
            n["matched"] += bool(said)
            n["wrong"] += bool(said) and said != r["truth"]
            n["missed"] += bool(r["truth"]) and said != r["truth"]
    return n


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    what = ap.add_mutually_exclusive_group(required=True)
    what.add_argument("--take", type=Path)
    what.add_argument("--sample", action="store_true")
    args = ap.parse_args(argv)
    if args.take:
        with (ROOT / "market" / "census" / "filers.csv").open(encoding="utf-8", newline="") as f:
            wanted = {r["edinet_code"] for r in csv.DictReader(f)}
        write_atomic(NUMBERS, take(args.take.read_bytes(), wanted))
        return 0
    n = judge(Matcher())
    for what_, bad, of in (("wrong among matched", n["wrong"], n["matched"]), ("missed among companies of the census", n["missed"], n["companies"])):
        low, high = wilson(bad, of)
        print(f"{what_}: {bad} of {of} (95% interval {low:.1%} to {high:.1%})")
    print(f"{n['read']} names read")
    return 0


if __name__ == "__main__":
    sys.exit(main())
