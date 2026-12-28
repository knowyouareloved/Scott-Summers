#!/usr/bin/env python3
"""The packages of others that this repository runs: is every one pinned by checksum, and is a weakness known in one?

    python3 tools/packages.py --offline      every package at one version with a checksum, and CI installs in no other way
    python3 tools/packages.py                the same, and then asks PyPI and npm about every version (needs the network)

Exit 1: something is wrong. Exit 2: the network did not answer, so nothing is known; that is not a pass.
Standard library only: a tool that looks at other people's packages should not begin by installing one."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
PYTHON = ("tokyo-comps/requirements-refresh.txt", "tokyo-comps/requirements-tools.txt")
NODE = ("spendscape/package-lock.json", "tools/browsers/package-lock.json")
# A known weakness somebody has looked at and lets stand: its number -> why it cannot hurt here, and the day. For a Python package it
# stands only as long as no version is mended.
ACCEPTED = {"CVE-2026-137940": "pillow comes with matplotlib. A crafted image can crash arithmetic on images (ImageMath); nothing here opens an "
                               "image or calculates with one. 28 December 2026"}


def pinned(text: str) -> dict[str, str]:
    """{package: version} of a requirements file; or ValueError if a line is not one version with a checksum."""
    out = {}
    for block in re.split(r"\n(?=\S)", "\n".join(x for x in text.splitlines() if x.strip() and not x.startswith("#"))):
        m = re.fullmatch(r"([A-Za-z0-9._-]+)==([A-Za-z0-9.+!-]+)((?: *\\\n +--hash=sha256:[0-9a-f]{64})+)", block)
        if not m:
            raise ValueError(f"not one version with a checksum: {block.split(chr(10))[0]}")
        out[m[1].lower()] = m[2]
    return out


def offline(root: Path) -> list[str]:
    out = []
    for name in PYTHON:
        try:
            pinned((root / name).read_text(encoding="utf-8"))
        except ValueError as e:
            out.append(f"{name}: {e}")
    for name in NODE:
        for path, p in json.loads((root / name).read_text(encoding="utf-8"))["packages"].items():
            if path and not p.get("link") and not (p.get("integrity", "").startswith("sha512-") and p.get("resolved", "").startswith("https://registry.npmjs.org/")):
                out.append(f"{name}: {path} has no checksum or another source")
    return out


def pypi(name: str, version: str) -> dict[str, Any]:
    with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/{version}/json", timeout=30) as answer:
        return json.loads(answer.read())


def weak_python(packages: dict[str, str], ask: Callable[[str, str], dict[str, Any]] = pypi) -> list[str]:
    out = []
    for name, version in sorted(packages.items()):
        seen: set[str] = set()
        for v in ask(name, version)["vulnerabilities"]:
            numbers = {v["id"], *v.get("aliases", [])}
            stands = numbers & ACCEPTED.keys() and not v.get("fixed_in")
            if not v.get("withdrawn") and not numbers & seen and not stands:
                out.append(f"{name} {version}: {v['id']}, mended in {', '.join(v.get('fixed_in') or ['no version yet'])}")
            seen |= numbers
    return out


def weak_node(folder: Path) -> list[str]:
    done = subprocess.run(["npm", "audit", "--json", "--package-lock-only"], cwd=folder, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False)
    said = json.loads(done.stdout or b"{}")
    if "vulnerabilities" not in said:
        raise OSError("npm audit gave no answer")
    out = []
    for name, v in said["vulnerabilities"].items():
        numbers = {x["url"].rsplit("/", 1)[1] for x in v["via"] if isinstance(x, dict)}
        if not numbers or numbers - ACCEPTED.keys():        # one that is weak only through another names no number of its own
            out.append(f"{name}: {v['severity']} {', '.join(sorted(numbers))}".rstrip())
    return out


def main(argv: list[str]) -> int:
    wrong = offline(ROOT)
    if not wrong and "--offline" not in argv:
        packages = {k: v for f in PYTHON for k, v in pinned((ROOT / f).read_text(encoding="utf-8")).items()}
        try:
            wrong = weak_python(packages) + [f"{f}: {line}" for f in NODE for line in weak_node((ROOT / f).parent)]
        except (OSError, ValueError, KeyError) as e:
            print(f"could not ask, so nothing is known: {type(e).__name__}: {e}")
            return 2
        print(f"asked about {len(packages)} Python packages and {len(NODE)} lists of npm")
    for line in wrong:
        print(line)
    print(f"{len(wrong)} to look at" if wrong else "nothing found")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
