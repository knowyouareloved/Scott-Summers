"""Build arena/hier.c with gcc into a private cache and load it; without a compiler the numpy twin is used.

The object is named by the hash of its source and its flags, so an edited source is a new file and
an old one is never loaded by mistake. `-ffp-contract=off` and no fast-math: every machine with
IEEE doubles gives the same bits. ARENA_NO_C=1 forces the numpy version.
"""
from __future__ import annotations

import ctypes
import hashlib
import os
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

SOURCE = Path(__file__).with_name("hier.c")
FLAGS = ("-O2", "-fPIC", "-shared", "-std=c11", "-ffp-contract=off", "-fno-fast-math", "-Wall", "-Wextra", "-Werror")


def cache_directory() -> Path:
    given = os.environ.get("ARENA_CACHE")
    path = Path(given) if given else Path(tempfile.gettempdir()) / f"arena-{os.getuid()}"
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.stat().st_uid != os.getuid():
        raise RuntimeError(f"{path} belongs to someone else: set ARENA_CACHE to a directory of your own")
    return path


@lru_cache(maxsize=1)
def library() -> ctypes.CDLL | None:
    """The compiled density, or None where there is no gcc (or ARENA_NO_C is set)."""
    if os.environ.get("ARENA_NO_C"):
        return None
    name = hashlib.sha256(SOURCE.read_bytes() + " ".join(FLAGS).encode()).hexdigest()[:20]
    target = cache_directory() / f"hier-{name}.so"
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
            built = Path(scratch) / "hier.so"
            try:
                subprocess.run(["gcc", *FLAGS, str(SOURCE), "-o", str(built), "-lm"], check=True, capture_output=True, text=True)
            except FileNotFoundError:
                return None
            except subprocess.CalledProcessError as error:
                raise RuntimeError(f"gcc could not build {SOURCE.name}:\n{error.stderr}") from error
            os.replace(built, target)               # atomic: two processes may build at once
    loaded = ctypes.CDLL(str(target))
    loaded.hier_logp.restype = ctypes.c_double
    return loaded
