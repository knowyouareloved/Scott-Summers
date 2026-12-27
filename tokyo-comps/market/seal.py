"""The seal: what sealed companies reported stays unread until a public protocol says what will be done with it.

    python -m market.seal --work DIR --manifest FILE              the hash of every sealed part, before anybody reads one
    python -m market.seal --open --work DIR --manifest FILE --protocol docs/X.md --out DIR

This is a rule about the ORDER of work, kept by a program, and no secret. The filings are public and the seal has no
password: anybody can take it off. What it does: no tool here prints or reads a sealed part by accident (it is not
a gzip file, a table or text), and the one command that opens it refuses unless

* the protocol is in the public history: committed, unchanged since, and part of origin/main;
* the protocol names this seal, by the SHA-256 of the manifest;
* every part is, byte for byte, what the manifest says;
* the seal has not been opened before (one opening, whatever it shows).

With --out WORK/parts/opened, `python -m market.panel --work WORK --group opened` makes the panel of what came out.
It also writes a log (OPENED.json) with the day, the protocol and the hashes. Git keeps the order of the two."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import subprocess
import sys
from pathlib import Path

HEAD = b"SEALED: not to be read before the protocol that names its manifest is public. market/seal.py\n"
MASK = 0xA5     # so that no tool that guesses file types finds the packed lines behind the head
_TABLE = bytes(b ^ MASK for b in range(256))
ROOT = Path(__file__).resolve().parents[2]


class Sealed(RuntimeError):
    pass


def close(data: bytes) -> bytes:
    return HEAD + data.translate(_TABLE)


def _unwrap(data: bytes) -> bytes:
    if not data.startswith(HEAD):
        raise Sealed("this is not a sealed part")
    return data[len(HEAD):].translate(_TABLE)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(folder: Path) -> dict[str, object]:
    files = {p.name: sha(p) for p in sorted(folder.glob("*.sealed"))}
    return {"schema": "tokyo-comps/market-seal@1", "parts": len(files), "files": files}


def _git(root: Path, *args: str) -> tuple[int, str]:
    got = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=False)
    return got.returncode, got.stdout.strip()


def public(protocol: Path, root: Path = ROOT, trunk: str = "origin/main") -> str:
    """The commit that made the protocol public, or Sealed."""
    name = protocol.resolve().relative_to(root.resolve()).as_posix()
    if _git(root, "status", "--porcelain", "--", name)[1] or _git(root, "ls-files", "--error-unmatch", "--", name)[0]:
        raise Sealed(f"{name} is not committed as it stands")
    commit = _git(root, "log", "-1", "--format=%H", "--", name)[1]
    if not commit or _git(root, "merge-base", "--is-ancestor", commit, trunk)[0]:
        raise Sealed(f"{name} is not public yet: its last commit is not part of {trunk}")
    return commit


def open_all(folder: Path, manifest_path: Path, protocol: Path, out: Path, log: Path,
             root: Path = ROOT, trunk: str = "origin/main") -> int:
    commit = public(protocol, root, trunk)
    named = sha(manifest_path)
    if named not in protocol.read_text(encoding="utf-8"):
        raise Sealed(f"{protocol.name} does not name this seal ({named})")
    if log.exists():
        raise Sealed(f"opened before: {log}")
    files = json.loads(manifest_path.read_text(encoding="utf-8"))["files"]
    if files != manifest(folder)["files"]:
        raise Sealed("the parts are not those of the manifest")
    log.write_text(json.dumps({"opened_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                               "protocol": protocol.name, "protocol_commit": commit, "protocol_sha256": sha(protocol),
                               "manifest_sha256": named, "parts": len(files)}, indent=1) + "\n", encoding="utf-8")
    out.mkdir(parents=True, exist_ok=True)
    for name in files:
        lines = _unwrap((folder / name).read_bytes())
        (out / name.replace(".sealed", ".lines.gz")).write_bytes(lines)
        beside = folder / name.replace(".sealed", ".ledger.json")
        if beside.exists():     # what became of every report, now of an open part: market/panel.py reads the two together
            ledger = {**json.loads(beside.read_text(encoding="utf-8")), "group": out.name, "file": name.replace(".sealed", ".lines.gz"),
                      "bytes": len(lines), "sha256": hashlib.sha256(lines).hexdigest()}
            (out / beside.name).write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return len(files)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--open", action="store_true")
    ap.add_argument("--protocol", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    folder = args.work / "parts" / "sealed"
    if not args.open:
        args.manifest.write_text(json.dumps(manifest(folder), indent=1) + "\n", encoding="utf-8")
        print(f"sealed: {sha(args.manifest)}  (the protocol must name this)")
        return 0
    if not args.protocol or not args.out:
        ap.error("--open needs --protocol and --out")
    try:
        n = open_all(folder, args.manifest, args.protocol, args.out, args.manifest.with_name("OPENED.json"))
    except Sealed as e:
        print(f"stays sealed: {e}", file=sys.stderr)
        return 1
    print(f"opened {n} parts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
