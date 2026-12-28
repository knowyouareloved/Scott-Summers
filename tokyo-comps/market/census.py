"""The census: what exists, before anything is read. Lists only, no document.

    python -m market.census --work DIR [--budget-minutes 285]     needs EDINET_API_KEY; one request per calendar day
    python -m market.census --work DIR --build OUT                no key, no network: the days held -> OUT

EDINET answers "what was filed on day D". Ten years are 3,653 such questions, asked OLDEST FIRST: EDINET shows a
report for ten years, so the oldest day of the window is the only one that can be lost by waiting.

A day becomes one file, written whole or not at all, and a day held is not asked again (the last three days are:
their lists can still grow). Of each entry only the fields in FIELDS are kept, and only for annual, quarterly and
half-year reports; every other document is a number in a count. A list says who filed what and when. It holds no
figure of a statement, so the census can be read by everybody, the companies kept sealed among them."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import io
import json
import re
import sys
import time
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any

from pipeline import edinet as ed
from pipeline.archive import name_key
from pipeline.facts import write_atomic

from . import split
from .polite import Polite, Stop

YEARS = 10
REPORTS = (ed.ANNUAL_REPORT, ed.ANNUAL_REPORT_AMENDED, *ed.IN_YEAR_REPORTS)
FIELDS = {"docID": "doc_id", "docTypeCode": "doc_type", "edinetCode": "edinet_code", "secCode": "sec_code",
          "filerName": "filer_name", "submitDateTime": "submitted", "periodStart": "period_start",
          "periodEnd": "period_end", "docDescription": "description", "ordinanceCode": "ordinance",
          "formCode": "form", "fundCode": "fund_code", "parentDocID": "parent_doc_id",
          "withdrawalStatus": "withdrawn", "docInfoEditStatus": "edited", "disclosureStatus": "disclosure",
          "csvFlag": "csv"}
HELD_HERE = Path(__file__).resolve().parents[1] / "data" / "market" / "census"
COLUMNS = ["listed_on", *FIELDS.values()]
FILER_COLUMNS = ["edinet_code", "group", "sec_codes", "filer_name", "first_filed", "last_filed",
                 "annual", "half", "other_quarters", "quarter_unknown", "amendments", "no_csv", "linked_to"]
NOTE = "Counts of EDINET's daily lists. No document was opened and no figure of a statement was read."
COMPANIES = "010"       # the ordinance on companies' disclosure; funds and REITs file under another one


def window(today: dt.date) -> list[dt.date]:
    """Every day EDINET still serves, oldest first, up to yesterday (today's list is still growing)."""
    first = today.replace(year=today.year - YEARS) if (today.month, today.day) != (2, 29) else dt.date(today.year - YEARS, 3, 1)
    return [first + dt.timedelta(days=i) for i in range((today - first).days)]


def plain(value: Any) -> str:
    """One line without control characters or angle brackets: what tools/market_take.py lets through. Written wide, a bracket stays readable."""
    text = "" if value is None else str(value).replace("<", "＜").replace(">", "＞")
    return re.sub(r"[\x00-\x1f\x7f]+", " ", text).strip()


def extract(day: dt.date, entries: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """`taken_back`: the numbers of withdrawn documents. EDINET empties the entry of a withdrawn one, its type included, so
    that it is no report on its own day any more; the notice of the withdrawal stands on a later list and names it as its parent."""
    kinds: Counter[str] = Counter()
    rows, back = [], set()
    for e in entries:
        state = str(e.get("withdrawalStatus") or "0")
        if state != "0" and (doc := plain(e.get("parentDocID" if state == "1" else "docID"))):
            back.add(doc)
        kind = str(e.get("docTypeCode") or "none")
        kind = kind if kind == "none" or re.fullmatch(r"[0-9]{3}", kind) else "other"
        kinds[kind] += 1
        if kind in REPORTS:
            rows.append([plain(e.get(k)) for k in FIELDS])
    return {"day": day.isoformat(), "entries": sum(kinds.values()), "types": dict(sorted(kinds.items())), "reports": rows,
            "taken_back": sorted(back)}


class Days:
    """The days held, one file each."""

    def __init__(self, work: Path):
        self.root = work / "days"

    def path(self, day: dt.date) -> Path:
        return self.root / str(day.year) / f"{day.isoformat()}.json.gz"

    def read(self, day: dt.date) -> dict[str, Any] | None:
        try:
            held = json.loads(gzip.decompress(self.path(day).read_bytes()))
        except (OSError, EOFError, ValueError):
            return None         # not there, or damaged: ask again
        return held if held.get("day") == day.isoformat() else None

    def write(self, day: dt.date, held: dict[str, Any]) -> None:
        text = json.dumps(held, ensure_ascii=False, separators=(",", ":"))
        write_atomic(self.path(day), gzip.compress(text.encode(), mtime=0))

    def settled(self, day: dt.date, today: dt.date) -> bool:
        """Held, and nothing can still be added. A working day without any entry is a holiday or a fault on the
        other side: it counts as settled only when the answer was read three days later or more."""
        held = self.read(day)
        return held is not None and held.get("asked_on", "") >= (day + dt.timedelta(days=3)).isoformat()

    def all(self) -> Iterator[dict[str, Any]]:
        for path in sorted(self.root.glob("*/*.json.gz")):
            held = self.read(dt.date.fromisoformat(path.name[:10]))
            if held is None:
                raise ValueError(f"{path} is damaged: delete it and ask again")
            yield held


def ask(client: Any, days: Days, deadline: float, clock: Callable[[], float] = time.monotonic,
        log: Callable[..., None] = print) -> tuple[int, str]:
    """Ask for every day not settled. Returns (days left, why it ended early, or ""). A single day without a good
    answer does not end the run: whether a day is missing is for `build` to say, which forgives the edges."""
    todo = [d for d in window(client.today) if not days.settled(d, client.today)]
    log(f"census: {len(todo)} days to ask for, oldest first")
    failed = 0
    for i, day in enumerate(todo):
        if clock() >= deadline:
            return len(todo) - i + failed, "time budget reached"
        try:
            held = extract(day, client.lists(day))
        except Stop as e:
            return len(todo) - i + failed, str(e)
        except ed.EdinetError as e:
            failed += 1
            log(f"  {day}: {e}")
            continue
        days.write(day, {**held, "asked_on": client.today.isoformat()})
        if (i + 1) % 200 == 0:
            log(f"  {i + 1} of {len(todo)} days, up to {day}")
    return failed, ""


# -- what the days say ----------------------------------------------------------
QUARTER = re.compile(r"第([1-4１-４])四半期")


def kind(row: dict[str, str]) -> str:
    """annual, half, other_quarters (first and third), quarter_unknown (the list does not say), amendments."""
    if row["doc_type"] in (ed.ANNUAL_REPORT_AMENDED, ed.QUARTERLY_REPORT_AMENDED, ed.HALF_YEAR_REPORT_AMENDED):
        return "amendments"
    if row["doc_type"] == ed.ANNUAL_REPORT:
        return "annual"
    if row["doc_type"] == ed.HALF_YEAR_REPORT:
        return "half"
    said = QUARTER.search(row["description"])
    return "quarter_unknown" if not said else "half" if said[1] in "2２" else "other_quarters"


def taken_back(days: Days) -> set[str]:
    return {doc for held in days.all() for doc in held.get("taken_back", ())}


def reports(days: Days, listed_before: Iterable[str] = ()) -> list[dict[str, str]]:
    """Every report of a company once, by the first day it was listed; withdrawn ones and funds are out. A company
    is a filer that had a securities code on ANY of its reports in the window: some of its reports are
    listed without one (docs/DATA-ROUTE.md), and a company that has left the market keeps its past.
    `listed_before`: filers whose code stood on a report from before the window."""
    seen: dict[str, dict[str, str]] = {}
    gone = taken_back(days)        # on any list, also on a later one than the report's
    for held in days.all():
        for values in held["reports"]:
            row = dict(zip(COLUMNS, [held["day"], *values], strict=True))
            if row["withdrawn"] in ("", "0") and row["ordinance"] == COMPANIES and not row["fund_code"] and row["edinet_code"]:
                old = seen.setdefault(row["doc_id"], row)
                old["sec_code"] = old["sec_code"] or row["sec_code"]
    for doc in gone & seen.keys():
        del seen[doc]
    listed = {r["edinet_code"] for r in seen.values() if r["sec_code"]} | set(listed_before)
    return sorted((r for r in seen.values() if r["edinet_code"] in listed), key=lambda r: (r["listed_on"], r["doc_id"]))


def links(rows: Iterable[dict[str, str]]) -> dict[str, set[str]]:
    """Filers that may be one business: they filed under the same securities code, or under names that are equal
    without the legal form and the word for a holding. A company that turns itself into a holding company files under a
    new EDINET code from then on, and the split, which hangs on that code, can put its two halves into two groups.
    Two strangers of one name are linked as well: this is for leaving out, where too much is better than too little."""
    same: dict[tuple[str, str], set[str]] = defaultdict(set)
    for r in rows:
        if r["sec_code"]:
            same["code", r["sec_code"]].add(r["edinet_code"])
        if key := name_key(r["filer_name"]):
            same["name", key].add(r["edinet_code"])
    out: dict[str, set[str]] = defaultdict(set)
    for who in same.values():
        for code in who if len(who) > 1 else ():
            out[code] |= who - {code}
    return out


def filers(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    by: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in rows:
        by[r["edinet_code"]].append(r)
    linked = links(rows)
    out = []
    for code, mine in sorted(by.items()):
        n = Counter(kind(r) for r in mine)
        out.append({"edinet_code": code, "group": split.group(code),
                    "sec_codes": " ".join(dict.fromkeys(r["sec_code"] for r in mine if r["sec_code"])),
                    "filer_name": mine[-1]["filer_name"], "first_filed": mine[0]["listed_on"], "last_filed": mine[-1]["listed_on"],
                    **{k: n[k] for k in ("annual", "half", "other_quarters", "quarter_unknown", "amendments")},
                    "no_csv": sum(r["csv"] == "0" for r in mine), "linked_to": " ".join(sorted(linked.get(code, ())))})
    return out


def summary(days: Days, rows: list[dict[str, str]], who: list[dict[str, Any]]) -> dict[str, Any]:
    held = list(days.all())
    types: Counter[str] = Counter()
    for h in held:
        types.update(h["types"])
    by_year: dict[str, Counter[str]] = defaultdict(Counter)
    by_group: dict[str, Counter[str]] = defaultdict(Counter)
    group = {f["edinet_code"]: f["group"] for f in who}
    for r in rows:
        by_year[r["listed_on"][:4]][kind(r)] += 1
        by_group[group[r["edinet_code"]]][kind(r)] += 1
    for f in who:
        by_group[f["group"]]["companies"] += 1
    return {"schema": "tokyo-comps/market-census@1", "first_day": held[0]["day"] if held else None,
            "last_day": held[-1]["day"] if held else None, "days": len(held), "entries": sum(h["entries"] for h in held),
            "entries_by_type": dict(sorted(types.items())), "companies": len(who), "reports": len(rows),
            "withdrawn": len(taken_back(days)),       # of every kind and filer: a withdrawn entry says no more than its number
            "linked_across_groups": sum(any(group[o] != f["group"] for o in f["linked_to"].split()) for f in who),
            "reports_by_year": {y: dict(sorted(c.items())) for y, c in sorted(by_year.items())},
            "by_group": {g: dict(sorted(by_group[g].items())) for g in split.GROUPS if g in by_group},
            "note": NOTE}


def missing(held: list[str], today: dt.date) -> int:
    """Days of the ten years that are not held. One or two at either end may be the turn of the day during a run."""
    have = set(held)
    gone = [d for d in window(today) if d.isoformat() not in have]
    return len([d for d in gone if window(today)[0] + dt.timedelta(days=2) <= d <= today - dt.timedelta(days=3)])


def to_csv(rows: Iterable[dict[str, Any]], columns: list[str]) -> str:
    out = io.StringIO()
    w = csv.DictWriter(out, columns, lineterminator="\n", extrasaction="ignore")
    w.writeheader()
    w.writerows(rows)
    return out.getvalue()


def no_longer_shown(former: Path, first_day: str) -> list[dict[str, str]]:
    """The reports of the census before this one from days that EDINET has stopped showing since."""
    path = former / "reports.csv.gz"
    if not path.exists():
        return []
    rows = csv.DictReader(io.StringIO(gzip.decompress(path.read_bytes()).decode("utf-8")))
    if rows.fieldnames != COLUMNS:
        raise ValueError(f"{path} has other columns")
    return [r for r in rows if r["listed_on"] < first_day]


def build(days: Days, out: Path, today: dt.date, former: Path | None = None) -> dict[str, Any]:
    """`former`: the folder of the census before this one. The ten years move on by a day every day: without it a census
    of a month later would lose the oldest month."""
    first = next((held["day"] for held in days.all()), None)
    older = no_longer_shown(former, first) if former and first else []
    rows = reports(days, {r["edinet_code"] for r in older})
    have = {r["doc_id"] for r in rows} | taken_back(days)
    rows = [r for r in older if r["doc_id"] not in have] + rows
    who = filers(rows)
    said = {**summary(days, rows, who), "days_missing": missing([h["day"] for h in days.all()], today)}
    write_atomic(out / "reports.csv.gz", gzip.compress(to_csv(rows, COLUMNS).encode(), 9, mtime=0))
    write_atomic(out / "filers.csv", to_csv(who, FILER_COLUMNS))
    write_atomic(out / "census.json", json.dumps(said, ensure_ascii=False, indent=1) + "\n")
    return said


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--budget-minutes", type=float, default=285.0)
    ap.add_argument("--build", type=Path)
    args = ap.parse_args(argv)
    days = Days(args.work)
    if args.build:
        said = build(days, args.build, dt.datetime.now(ed.JST).date(), HELD_HERE)
        print(json.dumps({k: said[k] for k in ("first_day", "last_day", "days", "entries", "companies", "reports", "days_missing", "by_group")}, indent=1))
        if said["days_missing"]:
            print(f"not complete: {said['days_missing']} days are missing. Run it again: it goes on behind the days it has.", file=sys.stderr)
        return 1 if said["days_missing"] else 0
    try:
        client = Polite()
    except ed.EdinetError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    left, why = ask(client, days, time.monotonic() + args.budget_minutes * 60)
    print(f"census: {client.asked} requests, {client.bytes / 1e6:.0f} MB, {client.warned} answers 429, {left} days left"
          + (f" ({why})" if why else ""))
    return 0 if why in ("", "time budget reached") else 1


if __name__ == "__main__":
    sys.exit(main())
