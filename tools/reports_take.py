#!/usr/bin/env python3
"""The reports of a group, from the job that checked them to the job that may write.

    python3 tools/reports_take.py --apply DIR --group reader --tag TAG

The writing job believes nothing about what it was handed. It takes the files by name and no other, compares the tar file with its
manifest and every part with its checksum, holds the ledger against the census this checkout has, and looks for keys in every line.
Then it puts the small files into tokyo-comps/data/market/<group>/ and writes body.md, the text of the pull request, from numbers
it has looked at. The tar file stays in DIR for the release. Anything odd, and nothing is taken.
Standard library only: no installed package runs in a job with the right to write."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import sys
import tarfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tokyo-comps"), str(ROOT / "tools")]
from find_keys import keys_in  # noqa: E402
from market.release import LEDGER, SCHEMA  # noqa: E402  (standard library only, like this file)
from market.split import group as group_of  # noqa: E402

GROUPS = ("reader", "workshop", "sealed")
SMALL = {"manifest.json": 200_000, "ledger.csv.gz": 20_000_000, "quality.json": 20_000}
SHEET = {"read_by_hand.csv": 200_000}
TAR, UNPACKED = 1_000_000_000, 400_000_000      # bytes: all parts, and one part unpacked
SEAL = b"SEALED: not to be read"
SAID = {"schema", "group", "tag", "url", "bytes", "sha256", "files"}
ROW = {"doc_id": r"S[0-9A-Z]{7}", "status": "held|empty|failed|gone", "part": r"\d{1,5}", "zip_bytes": r"\d{0,9}", "zip_sha256": r"([0-9a-f]{64})?",
       "lines": r"\d{0,6}", "read": "(yes|no)?", "failed_checks": "[a-z_ ]{0,60}", "why": r"[A-Za-z ]{0,40}"}
# The same in the ledger of a part, which goes into the release as it is: of a sealed report, too, only what fetch.py may say about it.
ENTRY = {**{k: ROW[k] for k in ("doc_id", "status", "zip_bytes", "zip_sha256", "lines", "read", "why")}, "edinet_code": r"E\d{5}", "doc_type": r"\d{3}",
         "listed_on": r"20\d\d-\d\d-\d\d", "asked_on": r"20\d\d-\d\d-\d\d", "standard": "IFRS|USGAAP|JGAAP"}
LEDGER_OF_PART = {"part", "group", "file", "bytes", "sha256", "labels", "reports"}
HEAD = "doc_id\telement\tcontext\tunit\tvalue"


def need(ok: object, why: str) -> None:
    if not ok:
        raise ValueError(why)


def unzipped(data: bytes, most: int = UNPACKED) -> str:
    with gzip.open(io.BytesIO(data)) as f:
        raw = f.read(most + 1)
    need(len(raw) <= most, "a file is too large unpacked")
    return raw.decode("utf-8")


def plain(r: dict[str, Any]) -> bool:
    """One report in the ledger of a part: names, days, checksums, the names of checks and of what it gives. No figure."""
    checks, gives = r.get("checks", {}), r.get("gives", [])
    return (all(re.fullmatch(ENTRY[k], str(v)) if k in ENTRY else k in ("checks", "gives") for k, v in r.items())
            and all(re.fullmatch("[a-z_]{3,12}", k) and v in ("pass", "fail") for k, v in checks.items()) and set(gives) <= {"revenue", "operating_income"})


def parts(tar: Path, said: dict[str, Any], group: str) -> set[str]:
    """Every member by name and checksum; the lines have five columns. Returns the reports that have lines."""
    docs: set[str] = set()
    ending = r"\d{5}\.(ledger\.json|" + ("sealed" if group == "sealed" else r"lines\.gz") + ")"
    with tarfile.open(tar) as t:
        seen = []
        for m in t:
            need(m.isfile() and re.fullmatch(ending, m.name) and m.size <= TAR, f"{m.name!r} is not a part")
            data = t.extractfile(m).read()  # type: ignore[union-attr]
            need(hashlib.sha256(data).hexdigest() == said["files"].get(m.name), f"{m.name} is not what the manifest names")
            seen.append(m.name)
            if m.name.endswith(".sealed"):
                need(data.startswith(SEAL), f"{m.name} is not sealed")
                continue
            text = data.decode("utf-8") if m.name.endswith(".json") else unzipped(data)
            need(not keys_in(text), f"{m.name} holds something shaped like a key")
            if m.name.endswith(".json"):
                led = json.loads(text)
                need(set(led) == LEDGER_OF_PART and all(plain(r) for r in led["reports"]), f"{m.name} says more than a ledger does")
                need(led["group"] == group and all(group_of(r["edinet_code"]) == group for r in led["reports"]), f"{m.name} is of another group")
                continue
            need(text.startswith(HEAD + "\n"), f"{m.name} has other columns")
            for line in text.split("\n")[1:-1]:
                need(line.count("\t") == 4 and re.match(r"S[0-9A-Z]{7}\t", line), f"{m.name} has an odd line")
                docs.add(line[:8])
    need(sorted(seen) == sorted(said["files"]) and len(seen) >= 2, "the tar file does not hold what the manifest names")
    return docs


def ledger(data: bytes, group: str, census: Path) -> dict[str, dict[str, str]]:
    rows = csv.DictReader(io.StringIO(unzipped(data)))
    need(tuple(rows.fieldnames or ()) == LEDGER, "ledger.csv.gz has other columns")
    out = {}
    for r in rows:
        need(None not in r and all(isinstance(r[c], str) and re.fullmatch(p, r[c]) for c, p in ROW.items()), "ledger.csv.gz has an odd row")
        need(r["doc_id"] not in out, "ledger.csv.gz names a report twice")
        out[r["doc_id"]] = r
    named = {r["doc_id"]: r["edinet_code"] for r in csv.DictReader(io.StringIO(unzipped((census / "reports.csv.gz").read_bytes())))}
    need(all(group_of(named[d]) == group for d in out if d in named), "the ledger names a report of another group")
    need(out and sum(d not in named for d in out) <= 0.01 * len(out), "the ledger names reports that the census here does not")
    return out


def look(folder: Path, group: str, tag: str, census: Path) -> tuple[dict[str, bytes], dict[str, Any], dict[str, Any], dict[str, dict[str, str]]]:
    """The small files, the manifest, the gates and the ledger; or ValueError."""
    small = {**SMALL, **(SHEET if group == "reader" else {})}
    tar = folder / f"{group}-parts.tar"
    there = {p.name for p in folder.iterdir()}
    need(group in GROUPS and there == {*small, tar.name}, f"expected {sorted([*small, tar.name])}, was handed {sorted(there)}")
    for name, most in {**small, tar.name: TAR}.items():
        path = folder / name
        need(not path.is_symlink() and path.is_file() and path.stat().st_size <= most, f"{name} is not a plain file of at most {most} bytes")
    got = {name: (folder / name).read_bytes() for name in small}
    said = json.loads(got["manifest.json"])
    need(set(said) == SAID and said["schema"] == SCHEMA and said["group"] == group and said["tag"] == tag, "manifest.json says other things")
    need(re.fullmatch(rf"https://github\.com/[\w.-]+/[\w.-]+/releases/download/{re.escape(tag)}/{tar.name}", said["url"]), "an odd address in manifest.json")
    whole = hashlib.sha256()
    with tar.open("rb") as f:
        while block := f.read(1 << 20):
            whole.update(block)
    need((tar.stat().st_size, whole.hexdigest()) == (said["bytes"], said["sha256"]), "the tar file is not the manifest's")
    docs, rows = parts(tar, said, group), ledger(got["ledger.csv.gz"], group, census)
    if group != "sealed":
        need(docs == {d for d, r in rows.items() if r["status"] == "held"}, "the lines and the ledger do not name the same reports")
    gates = json.loads(got["quality.json"])
    need(set(gates) == {"schema", "group", "reader_sha256", "hand_over", "holds", "checks"} | ({"sheet_sha256"} if group == "reader" else set())
         and gates["group"] == group and re.fullmatch("[0-9a-f]{64}", gates["reader_sha256"]) and gates["hand_over"] is True and type(gates["holds"]) is bool, "quality.json does not let this group be handed over")
    for x in gates["checks"]:
        need(set(x) == {"name", "bad", "of", "most", "holds"} and re.fullmatch("[a-z ]{4,20}", x["name"]) and type(x["bad"]) is int
             and type(x["of"]) is int and type(x["holds"]) is bool and 0 <= x["most"] <= 1, "quality.json holds something else than counts")
    if group == "reader":
        cells = [c for row in csv.reader(io.StringIO(got["read_by_hand.csv"].decode("utf-8"))) for c in row]
        need(not any(re.search(r"[\x00-\x1f\x7f<>]", c) or re.match(r"[=+@]", c) for c in cells), "read_by_hand.csv holds more than text and numbers")
    return got, said, gates, rows


def body(group: str, said: dict[str, Any], gates: dict[str, Any], rows: dict[str, dict[str, str]]) -> str:
    held = sum(r["status"] == "held" for r in rows.values())
    lines = [f"Reports of the group {group}: {held:,} held, {len(rows) - held:,} listed with a reason, {said['bytes'] / 1e6:.1f} MB of lines in the release "
             f"[{said['tag']}]({said['url'].rsplit('/', 1)[0].replace('/download/', '/tag/')}). This pull request holds their checksums.", ""]
    if not gates["holds"]:
        lines += ["**Not to be used yet.** The gates that fail are marked below. Merging this is still right: it records what was fetched, and the reader "
                  "can only be mended with these lines at hand.", ""]
    lines += ["| Gate | Found | Among | Less than | |", "|---|---:|---:|---:|---|"]
    lines += [f"| {x['name']} | {x['bad']:,} | {x['of']:,} | {x['most']:.1%} | {'holds' if x['holds'] else '**fails**'} |" for x in gates["checks"]]
    lines += ["", "What each gate counts: `tokyo-comps/market/quality.py`. Close and reopen this pull request to start the checks."]
    if group == "reader":
        lines += ["", "Before the sealed group can be fetched, somebody has to read the 200 figures in `tokyo-comps/data/market/reader/read_by_hand.csv` "
                  "on EDINET's page and write `right`, `wrong` or `cannot tell` beside each."]
    return "\n".join(lines) + "\n"


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", type=Path, metavar="DIR", required=True)
    ap.add_argument("--group", choices=GROUPS, required=True)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--root", type=Path, default=ROOT)
    args = ap.parse_args(argv)
    market = args.root / "tokyo-comps" / "data" / "market"
    try:
        got, said, gates, rows = look(args.apply, args.group, args.tag, market / "census")
    except (ValueError, KeyError, TypeError, OSError, EOFError, csv.Error, tarfile.TarError) as e:
        print(f"nothing taken: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    into = market / args.group
    into.mkdir(parents=True, exist_ok=True)
    for name, data in got.items():
        (into / name).write_bytes(data)
    (args.apply / "body.md").write_text(body(args.group, said, gates, rows), encoding="utf-8")
    print(f"taken: {len(rows)} reports, {len(said['files'])} files in the tar")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
