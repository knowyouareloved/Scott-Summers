#!/usr/bin/env python3
"""Does a key stand anywhere in this repository?

    python3 tools/find_keys.py               every tracked file, packed ones (.gz) too; exit 1 if one is found
    python3 tools/find_keys.py --history     every version of every file and every commit message on every branch

Says in which file or commit, and what kind; never the match itself, because the answer stands in a public log. A key
that was ever committed is spent: taking it out of the history does not help, it has to be replaced where it was given out."""
from __future__ import annotations

import gzip
import hashlib
import re
import subprocess
import sys
import zlib
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# A key may stand right behind an escape that ends in a letter or a digit: "\\n" in JSON, "%3D" in an address.
EDGE, END = r"(?:(?<![0-9A-Za-z])|(?<=\\[nrt])|(?<=\\u[0-9A-Fa-f]{4})|(?<=%[0-9A-Fa-f]{2}))", r"(?![0-9A-Za-z])"
KEYS = {
    "EDINET (32 hexadecimal digits)": rf"{EDGE}(?:[0-9a-f]{{32}}|[0-9A-F]{{32}}){END}",
    "a key in an address or a setting": r"(?i)(?:subscription[-_]?key|api[-_]?key|secret|token|passw(?:or)?d)[\"']?\s*[=:]\s*[\"']?(?=[A-Za-z0-9+/_-]*[0-9])(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{24,}",
    "GitHub": rf"{EDGE}(?:gh[pousr]_[A-Za-z0-9]{{36,}}|github_pat_[A-Za-z0-9_]{{40,}})",
    "Amazon": rf"{EDGE}(?:AKIA|ASIA)[0-9A-Z]{{16}}{END}",
    "Google": rf"{EDGE}AIza[0-9A-Za-z_-]{{35}}",
    "Slack": rf"{EDGE}xox[abprs]-[0-9A-Za-z-]{{10,}}",
    "a model provider": rf"{EDGE}sk-[A-Za-z0-9_-]{{32,}}",
    "a private key": r"-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----",
}
ANY = {kind: re.compile(pattern) for kind, pattern in KEYS.items()}
# What only looks like one, by the start of its SHA-256, so that another string in the same file is still seen.
KNOWN = {"e2c692e0": "the number of a paper at scilit.com (docs/FORECASTS.md)",
         "dbe70007": "the number of a paper at scilit.net (docs/FORECASTS.md, docs/METHODS.md)"}


def keys_in(text: str) -> list[str]:
    return [kind for kind, pattern in ANY.items()
            if any(hashlib.sha256(m[0].encode()).hexdigest()[:8] not in KNOWN for m in pattern.finditer(text))]


def look(name: str, data: bytes) -> list[str]:
    if name.endswith(".gz"):
        try:
            data = gzip.decompress(data)
        except (OSError, EOFError, zlib.error):
            pass
    return [f"{name}: {kind}" for kind in keys_in(data.decode("utf-8", "replace"))]


def git(root: Path, *args: str, data: bytes | None = None) -> bytes:
    return subprocess.run(["git", "-C", str(root), *args], input=data, check=True, stdout=subprocess.PIPE).stdout


def tree(root: Path) -> list[str]:
    names = [n for n in git(root, "ls-files", "-z").decode().split("\0") if n and (root / n).is_file()]
    return [line for n in names for line in look(n, (root / n).read_bytes())]


def objects(root: Path, listed: list[tuple[str, str]]) -> Iterator[tuple[str, str, bytes]]:
    """(object, path, content), read in one go of git."""
    with subprocess.Popen(["git", "-C", str(root), "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        assert p.stdin and p.stdout
        for oid, path in listed:
            p.stdin.write(f"{oid}\n".encode())
            p.stdin.flush()
            _, _, size = p.stdout.readline().split()
            yield oid, path, p.stdout.read(int(size))
            p.stdout.read(1)
        p.stdin.close()


def history(root: Path) -> list[str]:
    out = [f"message of commit {c}: {kind}" for c, _, text in (e.partition("\n") for e in git(root, "log", "--all", "--format=%h%n%B%x00").decode("utf-8", "replace").lstrip("\n").split("\0") if e.strip())
           for kind in keys_in(text)]
    lines = [line.split(" ", 1) for line in git(root, "rev-list", "--all", "--objects").decode().splitlines()]
    named = {x[0]: x[1] for x in lines if len(x) == 2 and x[1]}
    kinds = git(root, "cat-file", "--batch-check=%(objectname) %(objecttype)", data="\n".join(named).encode()).decode().split("\n")
    blobs = [(o, named[o]) for o, kind in (k.split() for k in kinds if k) if kind == "blob"]
    for oid, path, data in objects(root, blobs):
        for found in look(path, data):
            first = git(root, "log", "--all", "-m", "--format=%h", "--no-patch", "--find-object", oid, "--reverse").decode().split()
            out.append(f"commit {first[0] if first else 'unknown'}, {found}")
    return out


def main(argv: list[str]) -> int:
    found = history(ROOT) if "--history" in argv else tree(ROOT)
    for line in found:
        print(f"shaped like a key: {line}")
    print(f"{len(found)} places" if found else "no key found")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
