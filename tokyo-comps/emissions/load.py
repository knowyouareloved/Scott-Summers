"""The ministry's files -> data/emissions/emission.csv.gz and summary.json, or a refusal.

    python -m emissions.load --work DIR [--out data/emissions]       no network
    python -m emissions.load --work DIR --look                       sheets and headings only

The sheet is found by its headings, which change a little from year to year, and whatever does not fit ends the load. A message names the sheet, row and column, never a figure.

The table has the companies that may be looked at and nobody else: an emitter that is a company of the sealed group, or
that no company was found for, is a number in summary.json. A figure of an older file stays when a newer file says
something else; the newer one is a second row with its own `known_from`."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import statistics
import sys
import unicodedata
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any

import openpyxl

from market import split
from market.census import plain, to_csv
from pipeline.facts import write_atomic

from .fetch import sources
from .match import Matcher

OUT = Path(__file__).resolve().parents[1] / "data" / "emissions"
COLUMNS = ["edinet_code", "emitter_code", "corporate_number", "emitter_name", "fiscal_year", "scope", "basis", "t_co2e", "state",
           "method", "match", "known_from", "source_file", "source_sha256", "source_row"]
NEW_METHOD = 2023       # first fiscal year under the revised factors and warming potentials
GASES = {"エネルギー起源CO2": "energy_co2", "非エネルギー起源CO2": "non_energy_co2", "非エネルギー起源CO2(廃棄物の原燃料使用)": "waste_fuel_co2",
         "CH4": "ch4", "N2O": "n2o", "HFC": "hfc", "PFC": "pfc", "SF6": "sf6", "NF3": "nf3"}
HEADINGS = {"排出年度": "year", "特定排出者コード": "code", "特定排出者名": "name", "法人番号": "number", "合計": "total", **GASES,
            "エネルギー起源CO2(発電所等配分前)": "energy_co2_before_allocation", "調整後温室効果ガス排出量": "adjusted",
            "調整前温室効果ガス排出量": "before_adjustment",
            # FY2018 leaves the first gas without a name of its own. adds_up() would refuse the file if it were another gas.
            "温室効果ガス算定排出量(単位:tCO2)": "energy_co2"}
NEEDED = {"code", "name", "total", "energy_co2", "ch4"}
FIGURES = [*GASES.values(), "energy_co2_before_allocation", "total", "adjusted"]
UNPACKED = 300_000_000
FEWEST = 5_000          # emitters in a year; the ministry counts about 12,000
COUNTED = 0.02          # the ministry goes on correcting after it has announced a number
FAILED = 0.005          # share of emitters whose gases may miss the total; they are left out
TWICE = 3               # emitters with two rows, which are both left out: nothing says which one is right. FY2013 has one
STEADY = (0.8, 1.25)    # median change from one year to the next


class Refused(ValueError):
    pass


def heading(cell: Any) -> str:
    text = re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(cell or "")))
    return re.sub(r"<参考>|\(t-?CO2e?q?\)|\[t-?CO2\]|\(注[0-9]*\)", "", text)


def figure(cell: Any) -> tuple[float | None, str]:
    """(tonnes, state). An empty cell and a dash say nothing; they are not zero."""
    if isinstance(cell, (int, float)) and not isinstance(cell, bool):
        return float(cell), "stated"
    text = unicodedata.normalize("NFKC", str(cell if cell is not None else "")).strip()
    if text in ("", "-", "―", "—", "ー"):
        return None, "not_covered"
    if "非公表" in text or set(text) == {"*"}:
        return None, "withheld"
    if re.fullmatch(r"-?[0-9]{1,3}(,[0-9]{3})*(\.[0-9]+)?|-?[0-9]+(\.[0-9]+)?", text):
        return float(text.replace(",", "")), "stated"
    raise Refused("neither a number nor a known sign")


def emitter(cell: Any) -> str:
    """Nine digits. Excel drops leading zeros of a code it takes for a number."""
    if isinstance(cell, float) and cell.is_integer():
        cell = int(cell)
    text = f"{cell:09d}" if isinstance(cell, int) and not isinstance(cell, bool) else heading(cell)
    return text if re.fullmatch(r"[0-9]{9}", text) else ""


def columns(rows: list[tuple[Any, ...]]) -> tuple[int, dict[str, int], list[str]] | None:
    """(first row of data, field -> column, headings not known) of a sheet that has emitters in rows, or None."""
    for top, row in enumerate(rows[:40]):
        if (at := next((i for i, c in enumerate(row) if heading(c) == "特定排出者コード"), None)) is None:
            continue
        end = next((i for i in range(top + 1, len(rows)) if at < len(rows[i]) and emitter(rows[i][at])), None)
        if end is None or end - top > 4:
            return None
        found: dict[str, int] = {}
        other = []
        for i in range(max(map(len, rows[top:end]))):
            text = "".join(heading(r[i]) for r in rows[top:end] if i < len(r))
            known = max((h for h in HEADINGS if text.endswith(h)), key=len, default="")
            if not known:
                other += [text] if text else []
            elif HEADINGS[known] in found:
                raise Refused(f"two columns are headed {known}")
            else:
                found[HEADINGS[known]] = i
        if "total" not in found and "before_adjustment" in found:       # since FY2010 the sum of the gases goes by this name
            found["total"] = found.pop("before_adjustment")
        return (end, found, other) if found.keys() >= NEEDED else None
    return None


def sheets(data: bytes) -> dict[str, list[tuple[Any, ...]]]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > UNPACKED:
                raise Refused("unpacks to more than expected")
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        return {s.title: list(s.iter_rows(values_only=True)) for s in book.worksheets}
    except (zipfile.BadZipFile, KeyError, OSError) as e:
        raise Refused(f"not a readable workbook ({type(e).__name__})") from None


def read(data: bytes, year: int) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Every emitter of one file, and what was seen on the way."""
    fit = {title: (rows, c) for title, rows in sheets(data).items() if (c := columns(rows))}
    if len(fit) != 1:
        raise Refused(f"{len(fit)} sheets have the columns of the table of emitters, expected 1 (--look shows the headings)")
    ((title, (rows, (first, at, other))),) = fit.items()
    out: list[dict[str, Any]] = []
    seen: Counter[str] = Counter()
    for n, row in enumerate(rows[first:], first + 1):
        cell = {f: row[i] if i < len(row) else None for f, i in at.items()}
        code, name = emitter(cell["code"]), plain(cell["name"])
        if not code:
            if heading(cell["code"]) or (name and heading(name) not in ("合計", "総計", "計")):
                raise Refused(f"{title}, row {n}: no emitter code of nine digits")
            continue
        if not name:
            raise Refused(f"{title}, row {n}: no name")
        seen[code] += 1
        if "year" in at and heading(cell["year"]).removesuffix("年度") not in (str(year), f"{year}.0"):
            raise Refused(f"{title}, row {n}: another year than {year}")
        got: dict[str, tuple[float | None, str]] = {}
        for f in at.keys() & {*FIGURES, "before_adjustment"}:
            try:
                got[f] = figure(cell[f])
            except Refused as e:
                raise Refused(f"{title}, row {n}, {f}: {e}") from None
            if f != "adjusted" and (got[f][0] or 0) < 0:
                raise Refused(f"{title}, row {n}, {f}: below zero")
        number = heading(cell.get("number")).removesuffix(".0")
        out.append({"code": code, "name": name, "row": n, "figures": got, "number": number if re.fullmatch(r"[0-9]{13}", number) else ""})
    twice = {c for c, n in seen.items() if n > 1}
    if len(twice) > TWICE:
        raise Refused(f"{title}: {len(twice)} emitters are listed twice")
    return [e for e in out if e["code"] not in twice], {"listed_twice": len(twice), "sheet": title, "headings_not_used": sorted(set(other)), "fields": sorted(at)}


def adds_up(e: dict[str, Any]) -> bool | None:
    """The gases and the total, each rounded to a tonne. None: cannot be said."""
    got = e["figures"]
    parts = [got[g] for g in GASES.values() if g in got]
    if got["total"][1] != "stated" or any(state == "withheld" for _, state in parts):
        return None
    return abs(sum(v or 0 for v, _ in parts) - got["total"][0]) <= (len(parts) + 1) / 2


def check(emitters: list[dict[str, Any]], said: str, fewest: int) -> list[dict[str, Any]]:
    """The emitters that may be used. Raises when too much is wrong."""
    if len(emitters) < fewest or (said and abs(len(emitters) - int(said)) > COUNTED * int(said)):
        raise Refused(f"{len(emitters)} emitters, expected {f'about {said}' if said else f'at least {fewest}'}")
    good = [e for e in emitters if adds_up(e) is not False]
    if len(emitters) - len(good) > FAILED * len(emitters):
        raise Refused(f"the gases miss the total for {len(emitters) - len(good)} of {len(emitters)} emitters")
    return good


def steady(years: dict[int, dict[str, float]]) -> None:
    """A file in another unit or of another year moves the middle emitter."""
    for y in sorted(years):
        before, now = years.get(y - 1, {}), years[y]
        both = [now[c] / before[c] for c in now.keys() & before.keys() if before[c] > 0 and now[c] > 0]
        if y != NEW_METHOD and both and not STEADY[0] <= statistics.median(both) <= STEADY[1]:
            raise Refused(f"FY{y}: the middle emitter changed more than any year can")


def rows_of(e: dict[str, Any], code: str, how: str, f: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for scope in FIGURES:
        value, state = e["figures"].get(scope, (None, "not_covered"))
        if state == "not_covered" and scope != "total":
            continue
        out.append({"edinet_code": code, "emitter_code": e["code"], "corporate_number": e["number"], "emitter_name": e["name"],
                    "fiscal_year": f["fiscal_year"], "scope": "total" if scope == "adjusted" else scope,
                    "basis": "adjusted" if scope == "adjusted" else "basic", "t_co2e": "" if value is None else f"{value:.15g}", "state": state,
                    "method": "new" if f["fiscal_year"] >= NEW_METHOD else "old", "match": how, "known_from": f["known_from"],
                    "source_file": f["file"], "source_sha256": f["sha256"], "source_row": e["row"]})
    return out


def merge(former: list[dict[str, Any]], new: list[dict[str, Any]], loaded: set[str]) -> list[dict[str, Any]]:
    """Rows of files loaded now replace themselves; of the others all stay. A newer file that repeats a figure adds nothing."""
    out: list[dict[str, Any]] = []
    last: dict[tuple[str, ...], tuple[str, str]] = {}
    rows = [r for r in former if r["source_sha256"] not in loaded] + new
    for r in sorted(rows, key=lambda r: (int(r["fiscal_year"]), r["edinet_code"], r["emitter_code"], r["scope"], r["basis"], r["known_from"], r["source_file"])):
        k = (str(r["fiscal_year"]), r["edinet_code"], r["emitter_code"], r["scope"], r["basis"])
        if last.get(k) != (r["t_co2e"], r["state"]):
            out.append(r)
            last[k] = (r["t_co2e"], r["state"])
    return out


def build(work: Path, out: Path, matcher: Matcher | None = None, fewest: int = FEWEST) -> dict[str, Any]:
    files = json.loads((work / "files.json").read_text(encoding="utf-8"))
    matcher, said = matcher or Matcher(), sources()
    held: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    seen, totals = [], {}
    for f in files:
        data = (work / f["file"]).read_bytes()
        try:
            if hashlib.sha256(data).hexdigest() != f["sha256"]:
                raise Refused("the file is not the one that was taken")
            emitters, notes = read(data, f["fiscal_year"])
            good = check(emitters, said[f["fiscal_year"]]["emitters"], fewest)
        except Refused as problem:
            raise Refused(f"FY{f['fiscal_year']}: {problem}") from None
        matcher.twins({e["code"]: e["name"] for e in emitters})
        for e in good:
            matcher.settle(e["code"], e["name"], e["number"])
        held.append((f, good))
        totals[f["fiscal_year"]] = {e["code"]: e["figures"]["total"][0] or 0.0 for e in good}
        seen.append({**f, **notes, "emitters": len(emitters), "left_out_sum": len(emitters) - len(good),
                     "not_checkable_sum": sum(adds_up(e) is None for e in good),
                     "withheld": sum(e["figures"]["total"][1] == "withheld" for e in good)})
    steady(totals)
    new: list[dict[str, Any]] = []
    for (f, good), note in zip(held, seen, strict=True):
        how_many: Counter[str] = Counter()
        groups: Counter[str] = Counter()
        mine: Counter[str] = Counter()
        for e in good:
            code, how = matcher.find(e["name"], f["fiscal_year"], e["number"], e["code"])
            how_many[how if code else f"not matched: {how}"] += 1
            if code:
                groups[split.group(code)] += 1
                mine[code] += 1
                if split.group(code) != "sealed":
                    new += rows_of(e, code, how, f)
        note |= {"match": dict(sorted(how_many.items())), "groups": dict(sorted(groups.items())),
                 "companies_with_two_emitters": sum(n > 1 for n in mine.values())}
    path = out / "emission.csv.gz"
    former: list[dict[str, Any]] = []
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8", newline="") as t:
            former = list(csv.DictReader(t))
    rows = merge(former, new, {f["sha256"] for f in files})
    if any(split.group(r["edinet_code"]) == "sealed" for r in rows):
        raise Refused("a company of the sealed group is in the table")
    was = json.loads((out / "summary.json").read_text(encoding="utf-8"))["files"] if (out / "summary.json").exists() else []
    seen += [w for w in was if w["sha256"] not in {f["sha256"] for f in files}]
    summary = {"schema": "tokyo-comps/emissions@1", "rows": len(rows), "companies": len({r["edinet_code"] for r in rows}),
               "files": sorted(seen, key=lambda f: (f["fiscal_year"], f["known_from"], f["file"]))}
    write_atomic(path, gzip.compress(to_csv(rows, COLUMNS).encode(), 9, mtime=0))
    write_atomic(out / "summary.json", json.dumps(summary, ensure_ascii=False, indent=1) + "\n")
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--look", action="store_true")
    args = ap.parse_args(argv)
    try:
        if args.look:
            for path in sorted(args.work.glob("*.xlsx")):
                for title, rows in sheets(path.read_bytes()).items():
                    top = next((r for r in rows[:40] if any(heading(c) == "特定排出者コード" for c in r)), ())
                    print(path.name, "|", title, "|", len(rows), "rows |", " / ".join(heading(c) for c in top if c))
            return 0
        said = build(args.work, args.out)
    except (Refused, OSError) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    print(f"{said['rows']} rows, {said['companies']} companies, {len(said['files'])} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
