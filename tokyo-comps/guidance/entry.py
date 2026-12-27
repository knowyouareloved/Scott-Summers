"""Numbers a person reads in a company's release, entered twice and believed only where both entries agree.

    python -m guidance.entry sheet --reader A [--first 20]   # an empty form: what is to be read, and nothing that is known
    python -m guidance.entry check                           # is every entry complete and possible? prints no figure
    python -m guidance.entry compare                         # both readers -> guidance.csv, disputes.csv, coverage.json
    python -m guidance.entry compare --check                 # exit 1 unless the committed files are what the entries give

data/GUIDANCE.md explains the files. Three rules are carried out here and not left to good will:

1. A company is read only after a named person has said yes to its site's terms (sources.csv). Anything else is refused.
2. No program fills in, corrects or prefers a number. Where the two readers differ, a person decides, with a reason (decisions.csv),
   and both entries stay as they were written.
3. A number is compared with a forecast only if the same release prints the half-year figure that the locked record stands on: then
   company, year, unit, scope and the meaning of the line are the same.

Standard library only; no network, no key, no clock.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import re
import sys
import unicodedata
from collections import Counter
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "data" / "guidance"
RECORD = ROOT / "arena" / "record"
READERS = ("A", "B")
TARGETS = {"R": "sales", "O": "profit"}
RELEASES = ("Q1", "H1", "Q3")                      # earnings releases; notices between them are N1, N2, ... by day
UNITS = {"yen": 1, "thousand": 10**3, "million": 10**6, "hundred_million": 10**8}
KINDS = {
    "point": "one number for the full year",
    "range": "a lowest and a highest number for the full year",
    "words": "a direction or an aim without a number for the year",
    "none": "says that it gives none, or leaves the table empty",
    "other_period": "a number, but for another period than the full year",
    "withdrawn": "takes an earlier number back and gives no new one",
}
NUMBERED = ("point", "range")
STANDARDS = ("JGAAP", "IFRS", "USGAAP")
SCOPES = ("consolidated", "nonconsolidated")
SHARE = (Decimal("0.28"), Decimal("0.70"))          # a half-year's share of the year's sales: the band of data/INYEAR.md
SOURCE_COLUMNS = ("code", "robots", "robots_read_on", "terms", "terms_address", "terms_read_on", "verdict", "decided_by", "decided_on", "note")
READING_COLUMNS = (
    "code", "fiscal_year_end", "release", "said_on", "period_end", "standard", "scope", "unit", "revised",
    "sales_label", "sales_kind", "sales_low", "sales_high", "sales_half",
    "profit_label", "profit_kind", "profit_low", "profit_high", "profit_half",
    "page", "address", "sha256", "read_on", "watched_until", "note")
NOT_COMPARED = ("address", "read_on", "watched_until", "note")
AMOUNTS = tuple(f"{t}_{x}" for t in TARGETS.values() for x in ("low", "high", "half"))
DECISION_COLUMNS = ("code", "fiscal_year_end", "release", "field", "value", "decided_by", "decided_on", "reason")
OUT_COLUMNS = (
    "code", "fiscal_year_end", "target", "release", "said_on", "kind", "low", "high", "middle", "change", "label", "standard", "scope",
    "half_check", "usable", "why_not", "settled_by_hand", "watched_until",
    "page", "address", "sha256")
DISPUTE_COLUMNS = ("code", "fiscal_year_end", "release", "field", "reader_a", "reader_b", "what")
OUT_FILES = ("guidance.csv", "disputes.csv", "coverage.json")
Key = tuple[str, str, str]                           # code, fiscal year end, release


class EntryError(ValueError):
    """An entry that cannot be used as it stands. The message names the row and never prints the figure."""


# ---- reading files ---------------------------------------------------------------------------------------------------

def rows_of(path: Path, columns: Sequence[str]) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f, strict=True)
        if tuple(reader.fieldnames or ()) != tuple(columns):
            raise EntryError(f"{path.name}: the columns are not {', '.join(columns)}")
        out = []
        for n, row in enumerate(reader, 2):
            if None in row or None in row.values():
                raise EntryError(f"{path.name}, line {n}: more or fewer fields than columns")
            out.append({k: plain(v) for k, v in row.items()})
    return out


def plain(text: str) -> str:
    """The text as typed on any keyboard: full-width digits and letters become plain ones, spaces at the ends go."""
    return unicodedata.normalize("NFKC", text).strip()


def amount(text: str, unit: str) -> int:
    """A figure as printed, in whole yen. A loss may carry the Japanese triangle or a minus."""
    t = plain(text).replace("−", "-")
    if "," in t:
        if not re.fullmatch(r"[-△▲]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?", t):
            raise EntryError("commas do not stand at every third digit")
        t = t.replace(",", "")
    if t[:1] in "△▲":
        t = "-" + t[1:]
    if not re.fullmatch(r"-?\d+(\.\d+)?", t):
        raise EntryError("not a figure as printed")
    try:
        yen = Decimal(t) * UNITS[unit]
    except (InvalidOperation, KeyError) as e:
        raise EntryError(f"unknown unit {unit!r}") from e
    if yen != yen.to_integral_value():
        raise EntryError("not a whole number of yen")
    return int(yen)


def in_unit(yen: int, unit: str) -> str:
    """Whole yen as `amount` reads them back."""
    return format(Decimal(yen) / UNITS[unit], "f")


def day(text: str) -> dt.date:
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", text):
        raise EntryError(f"not a day as YYYY-MM-DD: {text!r}")
    try:
        return dt.date.fromisoformat(text)
    except ValueError as e:
        raise EntryError(f"no such day: {text!r}") from e


def allowed(sources: Iterable[Mapping[str, str]]) -> set[str]:
    """The companies a named person has said yes to. 'unclear', 'no' and an empty verdict are all not yes."""
    seen: set[str] = set()
    yes: set[str] = set()
    for s in sources:
        code = s["code"]
        if code in seen:
            raise EntryError(f"sources.csv: {code} stands there twice")
        seen.add(code)
        if s["verdict"] not in ("", "yes", "no", "unclear"):
            raise EntryError(f"sources.csv: {code}: the verdict is yes, no, unclear or empty")
        if s["verdict"] == "yes":
            missing = [c for c in ("decided_by", "decided_on", "robots_read_on", "terms_read_on") if not s[c]]
            if missing:
                raise EntryError(f"sources.csv: {code}: a yes without {', '.join(missing)} is not a yes")
            for c in ("decided_on", "robots_read_on", "terms_read_on"):
                day(s[c])
            yes.add(code)
    return yes


def locked(year: int, record: Path = RECORD) -> dict[tuple[str, str], dict[str, Any]]:
    """The company-years of a locked record: the day its half-year report was filed, and the half-year figures it stands on.
    The file is held against the checksums beside it."""
    folder = record / str(year)
    raw = (folder / "forecasts.csv").read_bytes()
    sums = (folder / "SHA256SUMS").read_text(encoding="utf-8").split()
    if (hashlib.sha256(raw).hexdigest(), "forecasts.csv") not in zip(sums[::2], sums[1::2]):
        raise EntryError(f"{folder.name}/forecasts.csv is not the locked file")
    out: dict[tuple[str, str], dict[str, Any]] = {}
    for r in csv.DictReader(io.StringIO(raw.decode("utf-8"))):
        c = out.setdefault((r["code"], r["fy_end"]), {"known_on": r["known_on"], "half": {}})
        c["half"][r["target"]] = int(Decimal(r["ytd"]))
    return out


# ---- one entry -------------------------------------------------------------------------------------------------------

def problems(row: Mapping[str, str], wanted: Mapping[tuple[str, str], Any]) -> list[str]:
    """What is missing or impossible in one entry. Field names only, never a figure: a reader may see this list."""
    out: list[str] = []

    def need(ok: bool, what: str) -> None:
        if not ok:
            out.append(what)

    need((row["code"], row["fiscal_year_end"]) in wanted, "no such company-year in the record")
    need(row["release"] in RELEASES or re.fullmatch(r"N[1-9]\d?", row["release"]) is not None, "release: Q1, H1, Q3, or N1, N2 for a notice")
    need(row["standard"] in STANDARDS, "standard: " + ", ".join(STANDARDS))
    need(row["scope"] in SCOPES, "scope: " + ", ".join(SCOPES))
    need(row["unit"] in UNITS, "unit: " + ", ".join(UNITS))
    need(row["revised"] in ("yes", "no", "not_said"), "revised: yes, no, not_said")
    need(re.fullmatch(r"[1-9]\d*", row["page"]) is not None, "page: the page of the file, counted from 1")
    need(row["address"].startswith("https://"), "address: the company's own, with https")
    need(re.fullmatch(r"[0-9a-f]{64}", row["sha256"]) is not None, "sha256 of the file read")
    days: dict[str, dt.date] = {}
    for c in ("fiscal_year_end", "said_on", "period_end", "read_on", "watched_until"):
        if c in ("period_end", "watched_until") and not row[c]:
            continue
        try:
            days[c] = day(row[c])
        except EntryError as e:
            out.append(f"{c}: {e}")
    if "said_on" in days and "read_on" in days:
        need(days["said_on"] <= days["read_on"], "read before it was said")
    if {"said_on", "read_on", "watched_until"} <= days.keys():
        need(days["said_on"] <= days["watched_until"] <= days["read_on"], "watched_until: from the day of the release to the day of reading")
    kinds = {row[f"{t}_kind"] for t in TARGETS.values()}
    if kinds & set(NUMBERED):
        need(row["period_end"] == row["fiscal_year_end"], "period_end: a number for the full year ends with the fiscal year")
    if "other_period" in kinds:
        need(not kinds & set(NUMBERED), "one line is for the full year and one is not: say so in the note and enter the other as none")
        need("period_end" in days and row["period_end"] != row["fiscal_year_end"], "period_end: the last day of that other period")
    held = wanted.get((row["code"], row["fiscal_year_end"]), {"half": TARGETS})["half"]
    for target, t in TARGETS.items():
        kind = row[f"{t}_kind"]
        need(kind in KINDS, f"{t}_kind: " + ", ".join(KINDS))
        values: dict[str, int] = {}
        for x in ("low", "high", "half"):
            if row[f"{t}_{x}"]:
                try:
                    values[x] = amount(row[f"{t}_{x}"], row["unit"])
                except EntryError as e:
                    out.append(f"{t}_{x}: {e}")
        if kind == "point":
            need(bool(row[f"{t}_low"]) and not row[f"{t}_high"], f"{t}: a point goes into {t}_low, {t}_high stays empty")
        elif kind == "range":
            need(bool(row[f"{t}_low"] and row[f"{t}_high"]), f"{t}: a range needs both ends")
            if "low" in values and "high" in values:
                need(values["low"] < values["high"], f"{t}: the low end is not below the high end")
        elif kind in KINDS:
            need(not row[f"{t}_low"] and not row[f"{t}_high"], f"{t}: kind {kind} carries no number")
        if kind in NUMBERED:
            need(bool(row[f"{t}_label"]), f"{t}_label: the name of the line as printed")
        if row["release"] == "H1" and (target in held or kind in NUMBERED):      # some companies print no such line, and the record holds none
            need(bool(row[f"{t}_half"]), f"{t}_half: the half-year figure in the same release")
    return out


def entries(folder: Path, reader: str, wanted: Mapping[tuple[str, str], Any]) -> dict[Key, dict[str, str]]:
    """One reader's file, whole or not at all."""
    name = f"readings/{reader}.csv"
    rows = rows_of(folder / name, READING_COLUMNS)
    yes = allowed(rows_of(folder / "sources.csv", SOURCE_COLUMNS))
    out: dict[Key, dict[str, str]] = {}
    wrong: list[str] = []
    for n, row in enumerate(rows, 2):
        if row["code"] not in yes:
            raise EntryError(f"{name}, line {n}: {row['code']} has no yes in sources.csv, so its release is not read")
        key = (row["code"], row["fiscal_year_end"], row["release"])
        if key in out:
            wrong.append(f"{name}, line {n}: {' '.join(key)} is entered twice")
        wrong += [f"{name}, line {n}: {p}" for p in problems(row, wanted)]
        out[key] = row
    if wrong:
        raise EntryError("\n".join(wrong))
    return out


# ---- two entries -----------------------------------------------------------------------------------------------------

def same(field: str, a: Mapping[str, str], b: Mapping[str, str]) -> bool:
    if field in AMOUNTS and a[field] and b[field]:
        return amount(a[field], a["unit"]) == amount(b[field], b["unit"])
    if field.endswith("_label"):
        return re.sub(r"\s", "", a[field]) == re.sub(r"\s", "", b[field])
    return a[field] == b[field]


def when(row: Mapping[str, Any]) -> tuple[str, bool, int, str]:
    """The order in which a company spoke. Of one day the earnings release comes first, then the notices by number: N10 after N9."""
    notice = row["release"].startswith("N")
    return row["said_on"], notice, int(row["release"][1:]) if notice else 0, row["release"]


def half_check(row: Mapping[str, str], target: str, wanted: Mapping[tuple[str, str], Any]) -> str:
    """Is the half-year figure printed beside the forecast the one the locked record stands on? A release rounds or cuts to its
    unit, so anything less than one unit apart is the same figure."""
    if row["release"] != "H1":
        return "not_held"
    held = wanted[(row["code"], row["fiscal_year_end"])]["half"].get(target)
    if held is None:
        return "not_held"
    return "match" if abs(amount(row[f"{TARGETS[target]}_half"], row["unit"]) - held) < UNITS[row["unit"]] else "differs"


def odd_share(row: Mapping[str, str]) -> bool:
    """Sales forecasts that leave a second half no season produces: usually another year, unit or period, so a person looks again."""
    if row["release"] != "H1" or row["sales_kind"] not in NUMBERED:
        return False
    half = amount(row["sales_half"], row["unit"])
    ends = [amount(row[f"sales_{x}"], row["unit"]) for x in ("low", "high") if row[f"sales_{x}"]]
    return any(v <= 0 or not SHARE[0] <= Decimal(half) / v <= SHARE[1] for v in ends)


def merge(folder: Path, wanted: Mapping[tuple[str, str], Any]) -> tuple[list[dict[str, Any]], list[dict[str, str]], dict[str, Any]]:
    """Both files -> the numbers that stand, what is still open, and how many of the wanted company-years are where."""
    a, b = (entries(folder, r, wanted) for r in READERS)
    decided: dict[tuple[str, ...], dict[str, str]] = {}
    for d in rows_of(folder / "decisions.csv", DECISION_COLUMNS):
        name = tuple(d[c] for c in DECISION_COLUMNS[:4])
        if name in decided:
            raise EntryError(f"decisions.csv: {' '.join(name)} is decided twice")
        if not (d["decided_by"] and d["reason"]):
            raise EntryError(f"decisions.csv: {' '.join(name)}: who decided, and why?")
        day(d["decided_on"])
        decided[name] = d
    used: set[tuple[str, ...]] = set()
    disputes: list[dict[str, str]] = []
    agreed: dict[Key, dict[str, str]] = {}
    fields = [c for c in READING_COLUMNS[3:] if c not in NOT_COMPARED]
    compared = differing = 0
    for key in sorted(a.keys() | b.keys()):
        head = dict(zip(DISPUTE_COLUMNS, key))
        if key not in a or key not in b:
            disputes.append({**head, "field": "", "reader_a": "", "reader_b": "", "what": f"read by {'A' if key in a else 'B'} only"})
            continue
        row, settled, still = dict(a[key]), [], False
        for f in fields:
            compared += 1
            if same(f, a[key], b[key]):
                continue
            differing += 1
            ruling = decided.get((*key, f))
            if ruling is None:
                still = True
                disputes.append({**head, "field": f, "reader_a": a[key][f], "reader_b": b[key][f], "what": "the readers differ"})
            else:
                used.add((*key, f))
                if f == "unit" and ruling["value"] in UNITS:        # the figures typed in A's unit stay what they are worth
                    row.update({x: in_unit(amount(row[x], row["unit"]), ruling["value"]) for x in AMOUNTS if row[x]})
                row[f] = ruling["value"]
                settled.append(f)
        if still:
            continue
        wrong = problems(row, wanted)
        if wrong:
            raise EntryError(f"{' '.join(key)}, after the decisions: {'; '.join(wrong)}")
        if odd_share(row):
            if decided.get((*key, "sales_share"), {}).get("value") != "confirmed":
                disputes.append({**head, "field": "sales_share", "reader_a": "", "reader_b": "",
                                 "what": "the half-year is an odd share of this forecast: look again, then write 'confirmed'"})
                continue
            used.add((*key, "sales_share"))
            settled.append("sales_share")
        row["settled"] = " ".join(settled)
        row["watched_until"] = min(a[key]["watched_until"], b[key]["watched_until"])        # empty if one of them did not look
        agreed[key] = row
    idle = sorted(decided.keys() - used)
    if idle:
        raise EntryError("decisions.csv: nothing to decide at " + "; ".join(" ".join(k) for k in idle))
    numbers = [r for cy in sorted({k[:2] for k in agreed}) for t in TARGETS for r in _story(cy, t, agreed, wanted)]
    unsettled = {(d["code"], d["fiscal_year_end"]) for d in disputes}
    for r in numbers:                    # the release in dispute may be the newer one: until it is settled nobody knows what stood when
        if r["usable"] == "yes" and (r["code"], r["fiscal_year_end"]) in unsettled:
            r["usable"], r["why_not"] = "no", "open_dispute"
    return numbers, disputes, _coverage(folder, wanted, a, b, agreed, disputes, numbers, compared, differing)


def _story(cy: tuple[str, str], target: str, agreed: Mapping[Key, dict[str, str]], wanted: Mapping[tuple[str, str], Any]) -> list[dict[str, Any]]:
    """What one company said about one line of one year, in the order it said it."""
    t = TARGETS[target]
    rows = sorted((r for k, r in agreed.items() if k[:2] == cy), key=when)
    basis = {(r[f"{t}_label"], r["standard"], r["scope"]) for r in rows if half_check(r, target, wanted) == "match"}
    out: list[dict[str, Any]] = []
    before: tuple[int, int] | None = None
    for r in rows:
        kind, check = r[f"{t}_kind"], half_check(r, target, wanted)
        ends: tuple[int, int] | None = None
        change = ""
        if kind in NUMBERED:
            low = amount(r[f"{t}_low"], r["unit"])
            ends = (low, amount(r[f"{t}_high"], r["unit"]) if kind == "range" else low)
            if before is None:
                change = "first_read"
            else:
                now, then = sum(ends), sum(before)
                change = "unchanged" if ends == before else "raised" if now > then else "lowered" if now < then else "other_ends"
            before = ends
        why = ("" if kind in NUMBERED else kind) or ("other_measure" if check == "differs" else "") or (
            "" if (r[f"{t}_label"], r["standard"], r["scope"]) in basis else "measure_not_checked")
        out.append({
            "code": cy[0], "fiscal_year_end": cy[1], "target": target, "release": r["release"], "said_on": r["said_on"], "kind": kind,
            "low": ends[0] if ends else "", "high": ends[1] if ends else "", "middle": _middle(ends), "change": change,
            "label": r[f"{t}_label"], "standard": r["standard"], "scope": r["scope"], "half_check": check,
            "usable": "no" if why else "yes", "why_not": why, "settled_by_hand": r["settled"], "watched_until": r["watched_until"],
            "page": r["page"], "address": r["address"], "sha256": r["sha256"]})
    return out


def _middle(ends: tuple[int, int] | None) -> int | str:
    return "" if ends is None else (ends[0] + ends[1]) // 2


def _coverage(folder: Path, wanted: Mapping[tuple[str, str], Any], a: Mapping[Key, Any], b: Mapping[Key, Any], agreed: Mapping[Key, Any],
              disputes: Sequence[Mapping[str, str]], numbers: Sequence[Mapping[str, Any]], compared: int, differing: int) -> dict[str, Any]:
    verdict = {s["code"]: s["verdict"] for s in rows_of(folder / "sources.csv", SOURCE_COLUMNS)}
    open_ = {(d["code"], d["fiscal_year_end"]) for d in disputes}
    states: Counter[str] = Counter()
    for cy in wanted:
        v = verdict.get(cy[0], "")
        states["no_decision_on_terms" if v == "" else f"terms_{v}" if v != "yes" else
               "open_dispute" if cy in open_ else "agreed" if any(k[:2] == cy for k in agreed) else "not_read"] += 1
    standing: dict[str, Counter[str]] = {t: Counter() for t in TARGETS}
    for (code, fye), c in wanted.items():
        for t in TARGETS:
            r = standing_on(numbers, code, fye, t, c["known_on"])
            standing[t]["nothing_read" if r is None else "usable" if r["usable"] == "yes" else r["why_not"]] += 1
    return {"schema": "tokyo-comps/guidance@1", "company_years": len(wanted), "states": dict(sorted(states.items())),
            "standing_on_the_filing_day": {t: dict(sorted(c.items())) for t, c in standing.items()},
            "two_readings": {"releases_read_twice": len(a.keys() & b.keys()), "fields_compared": compared, "fields_that_differed": differing}}


def standing_on(numbers: Iterable[Mapping[str, Any]], code: str, fiscal_year_end: str, target: str, on: str) -> Mapping[str, Any] | None:
    """The last thing the company had said by the end of a day, whatever it was: a number taken back is not the number before it.
    Usable only if both readers looked for later notices up to that day: a notice both missed is a mistake no other check sees."""
    story = [r for r in numbers if (r["code"], r["fiscal_year_end"], r["target"]) == (code, fiscal_year_end, target)]
    said = max((r for r in story if r["said_on"] <= on), key=when, default=None)
    if said is not None and said["usable"] == "yes" and max(r["watched_until"] for r in story) < on:
        return {**said, "usable": "no", "why_not": "later_notice_not_looked_for"}
    return said


# ---- writing ---------------------------------------------------------------------------------------------------------

def as_csv(rows: Iterable[Mapping[str, Any]], columns: Sequence[str]) -> str:
    f = io.StringIO()
    w = csv.DictWriter(f, columns, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return f.getvalue()


def build(folder: Path, wanted: Mapping[tuple[str, str], Any]) -> dict[str, str]:
    numbers, disputes, coverage = merge(folder, wanted)
    return dict(zip(OUT_FILES, (as_csv(numbers, OUT_COLUMNS), as_csv(disputes, DISPUTE_COLUMNS),
                                json.dumps(coverage, ensure_ascii=False, indent=1) + "\n")))


def sheet(folder: Path, wanted: Mapping[tuple[str, str], Any], first: int | None = None) -> str:
    """An empty form for the companies with a yes, in an order nobody chose (a hash of the code), so that the first 20 are a fair
    sample of them. It carries no figure of ours: a reader who knows the answer reads it into the page."""
    yes = allowed(rows_of(folder / "sources.csv", SOURCE_COLUMNS))
    todo = sorted((cy for cy in wanted if cy[0] in yes), key=lambda cy: hashlib.sha256(f"guidance {cy[1]} {cy[0]}".encode()).hexdigest())
    empty = dict.fromkeys(READING_COLUMNS, "")
    return as_csv(({**empty, "code": c, "fiscal_year_end": f, "release": "H1"} for c, f in todo[:first]), READING_COLUMNS)


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m guidance.entry", description="Company forecasts read by hand, entered twice.")
    p.add_argument("--folder", type=Path, default=FOLDER)
    p.add_argument("--record", type=Path, default=RECORD)
    p.add_argument("--year", type=int, default=2026)
    sub = p.add_subparsers(dest="do", required=True)
    s = sub.add_parser("sheet")
    s.add_argument("--reader", choices=READERS, required=True)
    s.add_argument("--first", type=int)
    sub.add_parser("check").add_argument("--reader", choices=READERS)
    sub.add_parser("compare").add_argument("--check", action="store_true")
    a = p.parse_args(argv)
    try:
        wanted = locked(a.year, a.record)
        if a.do == "sheet":
            path = a.folder / "readings" / f"{a.reader}.csv"
            if rows_of(path, READING_COLUMNS):
                raise EntryError(f"{path.name} holds entries and is not overwritten")
            text = sheet(a.folder, wanted, a.first)
            if text.count("\n") == 1:
                raise EntryError("no company has a yes in sources.csv: there is nothing to read")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            print(f"{path.name}: {text.count(chr(10)) - 1} company-years to read")
        elif a.do == "check":
            for r in (a.reader,) if a.reader else READERS:
                print(f"reader {r}: {len(entries(a.folder, r, wanted))} releases, complete and possible")
        else:
            files = build(a.folder, wanted)
            if a.check:
                stale = [n for n, text in files.items() if not (a.folder / n).exists() or (a.folder / n).read_text(encoding="utf-8") != text]
                if stale:
                    raise EntryError("not what the entries give: " + ", ".join(stale))
            else:
                for n, text in files.items():
                    (a.folder / n).write_text(text, encoding="utf-8")
            print(json.dumps(json.loads(files["coverage.json"]), ensure_ascii=False))
    except EntryError as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
