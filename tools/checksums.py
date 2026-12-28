#!/usr/bin/env python3
"""The SHA-256 of every data file of this repository, in one list.

    python3 tools/checksums.py               is every data file what SHA256SUMS says, none missing, none unnamed? exit 1 if not
    python3 tools/checksums.py --write       make the list again, after a change that was meant

The list is in the form of `sha256sum`, so anybody can check it without this program: sha256sum --quiet -c SHA256SUMS.
It finds a file that was damaged, cut short or changed by accident, and it makes every change of data a line somebody can
read in the pull request. Against a person who may write here it proves nothing: that person can write the list too."""
from __future__ import annotations

import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIST = "SHA256SUMS"
FOLDERS = ("tokyo-comps/data/", "tokyo-comps/arena/record/", "tokyo-comps/guidance/record/", "tokyo-comps/guidance/frozen/", "spendscape/data/", "home/warehouse/data/")


def data_files(root: Path) -> list[str]:
    """What git holds or would take in: ignored files are nobody's data."""
    out = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *FOLDERS],
                         check=True, stdout=subprocess.PIPE).stdout.decode()
    return sorted({n for n in out.split("\0") if n and (root / n).is_file()})


def sums(root: Path) -> dict[str, str]:
    return {n: hashlib.sha256((root / n).read_bytes()).hexdigest() for n in data_files(root)}


def compare(root: Path) -> list[str]:
    path = root / LIST
    if not path.is_file():
        return [f"{LIST} is not there"]
    said = {line[66:]: line[:64] for line in path.read_text(encoding="utf-8").splitlines()}
    have = sums(root)
    return [f"{n}: " + ("not there" if n not in have else "not in the list" if n not in said else "changed")
            for n in sorted(said.keys() | have.keys()) if said.get(n) != have.get(n)]


def main(argv: list[str]) -> int:
    if "--write" in argv:
        have = sums(ROOT)
        (ROOT / LIST).write_text("".join(f"{s}  {n}\n" for n, s in have.items()), encoding="utf-8")
        print(f"{len(have)} files")
        return 0
    wrong = compare(ROOT)
    for line in wrong[:20]:
        print(line)
    print(f"{len(wrong)} data files are not what {LIST} says. If the change was meant: python3 tools/checksums.py --write" if wrong
          else "every data file is what the list says")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
