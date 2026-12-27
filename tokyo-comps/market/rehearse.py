"""The whole route without EDINET and without a key: invented companies, a stand-in server, every fault we can think of.

    python -m market.rehearse --work DIR

The server speaks EDINET's two calls over the invented world of `pipeline/synthetic.py` and misbehaves on request:
it says 429, drops a line, sends half a zip, answers an error with status 200. The program under test is the real
one, client included; only the network and the clock are made up."""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import sys
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

import requests

from pipeline import parse as ps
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


def with_ordinary_income(world: dict[str, Any]) -> dict[str, bytes]:
    """The invented downloads, with what they lack beside a real statement: other income, other expenses and the
    ordinary income they add up to, so that the check on operating income has something to do. In one annual report
    of each group the sum is wrong on purpose."""
    if "with_ordinary_income" in world:
        return world["with_ordinary_income"]
    zips = {**world["zips"], **world["in_year"]["zips"]}
    annual = sorted((e["docID"], split.group(e["edinetCode"])) for entries in world["lists"].values() for e in entries if e["docTypeCode"] == "120" and e["docID"] in zips and e.get("withdrawalStatus", "0") == "0")
    out, planted = {}, set()
    for doc, group in [*annual, *((d, "") for d in sorted(zips.keys() - {d for d, _ in annual}))]:
        with zipfile.ZipFile(io.BytesIO(zips[doc])) as z:
            files = {n: z.read(n) for n in z.namelist()}
        name = next(n for n in files if "/jpcrp" in n)
        more, off = "", 0
        for f in ps.read_csv_bytes(files[name]):
            if f.element == "jppfs_cor:OperatingIncome" and (value := f.number()) is not None:
                if group and group not in planted and f.context == "CurrentYearDuration":
                    planted.add(group)
                    off = 10 ** 10
                for element, amount in (("NonOperatingIncome", 3e6), ("NonOperatingExpenses", 1e6), ("OrdinaryIncome", value + 2e6 + off)):
                    more += "\t".join(f'"{x}"' for x in (f"jppfs_cor:{element}", "SYNTHETIC", f.context, "", "", "", "JPY", "円", int(amount))) + "\n"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for n, data in files.items():
                z.writestr(n, data + more.encode("utf-16-le") if n == name else data)
        out[doc] = buf.getvalue()
    world["with_ordinary_income"] = out
    return out


class Server:
    """EDINET for the invented world. `faults[n]` is what happens at request number n (from 1) instead of the answer."""

    def __init__(self, world: dict[str, Any], clock: Clock, faults: dict[int, Callable[[Answer], Answer]] | None = None):
        self.clock, self.faults = clock, faults or {}
        self.zips = with_ordinary_income(world)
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


def expect(work: Path, world: dict[str, Any], say: Callable[..., None] = print) -> list[str]:
    """The whole route once. Returns what did not come out as it must; an empty list is the good answer."""
    clock = Clock()
    server = Server(world, clock, {40: too_many, 90: broken, 300: dropped, 3900: cut})
    today, wrong = world["today"], []
    days = ce.Days(work)
    if (got := ce.ask(client(server, today), days, float("inf"), clock, say)) != (0, ""):
        wrong.append(f"the census ended with {got}")
    said = ce.build(days, work / "census", today)
    there = {e["docID"] for entries in server.lists.values() for e in entries if e.get("secCode") and e.get("withdrawalStatus", "0") == "0"}
    if said["days_missing"] or said["reports"] < len(there):
        wrong.append(f"the census counts {said['reports']} reports, the lists hold {len(there)}, {said['days_missing']} days are missing")
    rows = fe.read_reports(work / "census" / "reports.csv.gz")
    for group in split.GROUPS[1:]:
        parts, mine = fe.Parts(work, group), fe.wanted(rows, group)
        got = fe.run(client(server, today), mine, parts, float("inf"), clock=clock, log=say)
        found = fe.summary(parts)
        if got != (0, "") or found["reports"] != {"held": len(mine)} or found["not_read"] or parts.damaged():
            wrong.append(f"{group}: ended with {got}, {found['reports']} of {len(mine)}, {found['not_read']} not read")
        fails = {c: n["fail"] for c, n in found["checks"].items() if n.get("fail")}
        if fails != {"profit": 1}:
            wrong.append(f"{group}: one wrong profit was planted, the checks saw {fails or 'nothing'}")
        say(f"{group}: {len(mine)} reports of {found['companies']} companies held; the checks found {fails}")
    say(f"{len(server.asked)} requests, {clock.now / 3600:.1f} hours if the clock had been real")
    return wrong


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", type=Path, required=True, help="an empty folder")
    args = ap.parse_args(argv)
    if args.work.exists() and any(args.work.iterdir()):
        ap.error(f"{args.work} is not empty")
    wrong = expect(args.work, sy.generate())
    print("\n".join(["NOT as expected:", *wrong]) if wrong else "ALL AS EXPECTED: every report held, one planted fault found in each group, nothing else")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
