"""The fetched lines of a group on their way out of a run, and back in from a release.

    python -m market.release --pack --work DIR --census DIR --group reader --quality FILE --tag TAG --out DIR
    python -m market.release --get reader --work DIR       download, compare, unpack to DIR/parts/reader (no key, no package needed)

The lines are too much for the repository, which is also the website and is cloned whole: about 190 MB for the
whole market. They go into a release as one tar file, and data/market/<group>/ keeps what makes it checkable:

    manifest.json       where the tar file is, its SHA-256, and that of every part in it
    ledger.csv.gz       one row a report: what became of it, and the SHA-256 of EDINET's download
    quality.json        the gates (market/quality.py)
    read_by_hand.csv    of the reader group: the figures for a person to read (market/sheet.py)

A release can be edited afterwards, a commit cannot: a tar file that is not the manifest's is refused. The same parts
give the same tar file, byte for byte."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import os
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path
from typing import Any

REPOSITORY = "knowyouareloved/scott-summer"
DATA = Path(__file__).resolve().parents[1] / "data" / "market"
SCHEMA = "tokyo-comps/market-release@1"
PART = (".ledger.json", ".lines.gz", ".sealed")     # what a part consists of; anything else in its folder is a run's own
LEDGER = ("doc_id", "status", "part", "zip_bytes", "zip_sha256", "lines", "read", "failed_checks", "why")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def ledger_csv(reports: dict[str, dict[str, Any]]) -> bytes:
    out = io.StringIO()
    w = csv.DictWriter(out, LEDGER, lineterminator="\n", extrasaction="ignore", restval="")
    w.writeheader()
    for _, r in sorted(reports.items()):
        w.writerow({**r, "failed_checks": " ".join(sorted(c for c, v in r.get("checks", {}).items() if v == "fail"))})
    return gzip.compress(out.getvalue().encode(), 9, mtime=0)


def pack(folder: Path, reports: dict[str, dict[str, Any]], group: str, tag: str, out: Path, repository: str = REPOSITORY) -> dict[str, Any]:
    """The parts in `folder` -> out/<group>-parts.tar, manifest.json and ledger.csv.gz."""
    out.mkdir(parents=True, exist_ok=True)
    names = sorted(p.name for p in folder.iterdir() if p.name.endswith(PART))
    tar, files = out / f"{group}-parts.tar", {}
    with tarfile.open(tar, "w", format=tarfile.USTAR_FORMAT) as t:
        for name in names:
            data = (folder / name).read_bytes()
            info = tarfile.TarInfo(name)        # no owner, no time: the same parts are the same file
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))
            files[name] = sha(data)
    said = {"schema": SCHEMA, "group": group, "tag": tag, "url": f"https://github.com/{repository}/releases/download/{tag}/{tar.name}",
            "bytes": tar.stat().st_size, "sha256": sha(tar.read_bytes()), "files": files}
    (out / "manifest.json").write_text(json.dumps(said, indent=1) + "\n", encoding="utf-8")
    (out / "ledger.csv.gz").write_bytes(ledger_csv(reports))
    return said


def unpack(tar: Path, said: dict[str, Any], into: Path) -> int:
    """All of it or nothing: only the names of the manifest, each compared, and the folder appears when it is whole."""
    if tar.stat().st_size != said["bytes"] or sha(tar.read_bytes()) != said["sha256"]:
        raise ValueError(f"{tar.name} is not the file the manifest names")
    into.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=into.parent) as tmp, tarfile.open(tar) as t:
        (whole := Path(tmp) / "whole").mkdir()
        members = t.getmembers()
        if sorted(m.name for m in members) != sorted(said["files"]) or not all(m.isfile() and Path(m.name).name == m.name for m in members):
            raise ValueError(f"{tar.name} holds other files than the manifest names")
        for m in members:
            data = t.extractfile(m).read()  # type: ignore[union-attr]
            if sha(data) != said["files"][m.name]:
                raise ValueError(f"{m.name} is not what the manifest names")
            (whole / m.name).write_bytes(data)
        if into.exists():
            into.rename(Path(tmp) / "former")
        whole.rename(into)
    return len(members)


def get(group: str, work: Path, data: Path = DATA, opener: Any = urllib.request.urlopen) -> str:
    """What is on the disk is compared too. Later parts may lie there beside those of the release (a run that is not finished); parts
    of an earlier release give way to the new one; parts that say something else are nobody's to throw away but the reader's."""
    into = work / "parts" / group
    if not (data / group / "manifest.json").is_file():
        return f"{group}: nothing has been released yet"
    said = json.loads((data / group / "manifest.json").read_text(encoding="utf-8"))
    here = {p.name: sha(p.read_bytes()) for p in into.iterdir() if p.name.endswith(PART)} if into.is_dir() else {}
    if other := [n for n, s in here.items() if said["files"].get(n, s) != s]:
        raise ValueError(f"{into} holds {len(other)} parts that are not those of the release, {min(other)} for one: put that folder away first (on GitHub: Actions, Caches, delete those named reports-{group}-)")
    if not said["files"].keys() - here.keys():
        return f"{group}: the parts of {said['tag']} are here already, each as the manifest names it, nothing downloaded"
    if here.keys() - said["files"].keys():
        raise ValueError(f"{into} lacks parts of the release and has others: put that folder away first")
    if not said["url"].startswith("https://github.com/"):
        raise ValueError("the manifest names an address that is not on github.com")
    with tempfile.TemporaryDirectory() as tmp:
        tar = Path(tmp) / f"{group}-parts.tar"
        with opener(said["url"], timeout=120) as answer, tar.open("wb") as f:
            shutil.copyfileobj(answer, f)
        n = unpack(tar, said, into)
    return f"{group}: {n} files from {said['tag']}, each as the manifest names it"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--get", metavar="GROUP", choices=("reader", "workshop", "sealed"))
    ap.add_argument("--pack", action="store_true")
    ap.add_argument("--work", type=Path, required=True)
    for name in ("census", "quality", "out"):
        ap.add_argument(f"--{name}", type=Path)
    for name in ("group", "tag"):
        ap.add_argument(f"--{name}")
    args = ap.parse_args(argv)
    if args.get:
        try:
            print(get(args.get, args.work))
        except (OSError, ValueError, tarfile.TarError) as e:
            print(f"nothing unpacked: {e}", file=sys.stderr)
            return 1
        return 0
    if not (args.pack and args.census and args.quality and args.out and args.group and args.tag):
        ap.error("--get, or --pack with --census, --quality, --group, --tag and --out")
    from . import panel, sheet          # need the packages of the pipeline; --get does not
    from .fetch import Parts, read_reports
    parts = Parts(args.work, args.group)
    said = pack(parts.root, parts.reports(), args.group, args.tag, args.out, os.environ.get("GITHUB_REPOSITORY", REPOSITORY))
    quality = json.loads(args.quality.read_text(encoding="utf-8"))
    if args.group == "reader":
        with tempfile.TemporaryDirectory() as tmp:
            panel.build(parts, read_reports(args.census / "reports.csv.gz"), Path(tmp))
            text = sheet.draw(Path(tmp), args.census, said["sha256"] + quality["reader_sha256"])
        (args.out / sheet.NAME).write_text(text, encoding="utf-8")
        quality["sheet_sha256"] = sheet.fingerprint(text)
    (args.out / "quality.json").write_text(json.dumps(quality, indent=1) + "\n", encoding="utf-8")
    print(f"{args.group}: {len(said['files'])} files in one of {said['bytes'] / 1e6:.1f} MB, {said['sha256']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
