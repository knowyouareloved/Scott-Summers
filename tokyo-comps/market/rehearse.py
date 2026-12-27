"""The whole route without EDINET and without a key: invented companies, a stand-in server, every fault we can think of.

    python -m market.rehearse --work DIR

The server speaks EDINET's two calls over the invented world of `pipeline/synthetic.py` and misbehaves on request:
it says 429, drops a line, sends half a zip, answers an error with status 200. The program under test is the real
one, client included; only the network and the clock are made up."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import requests

from pipeline import synthetic as sy

from . import census as ce
from . import fetch as fe
from . import split
from .polite import Polite

KEY = "rehearsal-key-0123456789"


class Answer:
    def __init__(self, content: bytes, status: int = 200, headers: dict[str, str] | None = None):
        self.content, self.status_code, self.headers = content, status, headers or {}

    def json(self) -> Any:
        return json.loads(self.content)


def page(status: int, message: str) -> Answer:
    """How EDINET sends an error: a page with status 200 and the real one inside."""
    return Answer(json.dumps({"metadata": {"status": str(status), "message": message}}).encode())


class Clock:
    """Time that passes only when somebody waits, and a little with every request."""

    def __init__(self) -> None:
        self.now, self.slept = 0.0, 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds
        self.slept += seconds


class Server:
    """EDINET for the invented world. `faults[n]` is what happens at request number n (from 1) instead of the answer."""

    def __init__(self, world: dict[str, Any], clock: Clock, faults: dict[int, Callable[[Answer], Answer]] | None = None):
        self.clock, self.faults = clock, faults or {}
        self.zips = {**world["zips"], **world["in_year"]["zips"]}
        self.lists: dict[str, list[dict[str, Any]]] = {}
        for lists in (world["lists"], world["in_year"]["lists"]):
            for day, entries in lists.items():
                self.lists.setdefault(day, []).extend({"ordinanceCode": ce.COMPANIES, "fundCode": None, **e} for e in entries)
        self.asked: list[tuple[float, str]] = []      # when, what

    def get(self, url: str, params: dict[str, Any], timeout: float) -> Answer:
        self.clock.now += 0.6
        if params.get("Subscription-Key") != KEY:
            return page(401, "Access denied due to invalid subscription key.")
        what = params["date"] if url.endswith("documents.json") else url.rsplit("/", 1)[1]
        self.asked.append((self.clock.now, what))
        if url.endswith("documents.json"):
            found = self.lists.get(what, [])
            good = Answer(json.dumps({"metadata": {"status": "200", "resultset": {"count": len(found)}}, "results": found}).encode())
        else:
            good = Answer(self.zips[what]) if what in self.zips else page(404, "Not Found")
        fault = self.faults.get(len(self.asked))
        return fault(good) if fault else good


def too_many(_: Answer) -> Answer:
    return Answer(b"", 429, {"Retry-After": "20"})


def broken(_: Answer) -> Answer:
    return Answer(b"", 500)


def cut(good: Answer) -> Answer:
    return Answer(good.content[: len(good.content) // 2])


def dropped(_: Answer) -> Answer:
    raise requests.ConnectionError(f"dropped: /documents.json?Subscription-Key={KEY}")


def client(server: Server, today: dt.date, key: str = KEY) -> Polite:
    return Polite(key, session=server, sleep=server.clock.sleep, clock=server.clock, today=today)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True)
    args = ap.parse_args(argv)
    world, clock = sy.generate(), Clock()
    server = Server(world, clock, {40: too_many, 90: broken, 300: dropped, 3900: cut})
    days = ce.Days(args.work)
    print(ce.ask(client(server, world["today"]), days, float("inf"), clock))
    said = ce.build(days, args.work / "census", world["today"])
    print(json.dumps(said["by_group"]))
    rows = fe.read_reports(args.work / "census" / "reports.csv.gz")
    for group in split.GROUPS[1:]:
        parts = fe.Parts(args.work, group)
        print(fe.run(client(server, world["today"]), fe.wanted(rows, group), parts, float("inf"), clock=clock))
        print(json.dumps({k: v for k, v in fe.summary(parts).items() if k != "files"}))
    print(f"{len(server.asked)} requests in {clock.now / 3600:.1f} hours of rehearsal time")
    return 0


if __name__ == "__main__":
    sys.exit(main())
