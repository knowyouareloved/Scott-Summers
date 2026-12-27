"""The EDINET client for long runs: slower than `pipeline.edinet`, and it stops where that one tries again.

EDINET's terms forbid "a large number of accesses in a short time" (短時間における大量のアクセス) and name no
number (https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0030.html, read on 27 December 2026).
Its specification answers 429 with: leave enough time, and reconsider the interval. So:

* one request at a time, and REST seconds of rest after every answer;
* the first 429 of a run: rest at least five minutes, and twice the rest from then on; the second one ends the run;
* a server that names a time to wait (Retry-After) is given that time, and one that names more than LONG ends the run;
* a refused key (401) or a closed door (403) ends the run at once; so do FAILURES questions in a row without a good answer.

A run that ends this way has lost nothing: what it holds is written, and the next run goes on from there."""
from __future__ import annotations

import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import requests

from pipeline import edinet as ed

REST = 2.0           # seconds between the end of one answer and the next question
COOL_DOWN = 300.0    # after the first 429
LONG = 1800.0        # a longer wait than this is a wish to be left alone
FAILURES = 5         # questions in a row that never got a good answer


class Stop(RuntimeError):
    """The run must end now. What was fetched before stays."""


class Polite(ed.Edinet):
    def __init__(self, key: str | None = None, cache_dir: str | Path = "cache", session: Any = None,
                 rest: float = REST, sleep: Callable[[float], None] = time.sleep,
                 clock: Callable[[], float] = time.monotonic, today: Any = None):
        super().__init__(key, cache_dir, session, min_interval=rest, retries=3, today=today)
        self.sleep, self.clock = sleep, clock
        self.asked = 0          # requests sent, whatever came back
        self.bytes = 0          # received, as unpacked by the HTTP library
        self.warned = 0         # answers 429
        self.failed_in_a_row = 0
        self._answered = -1e9

    def _get(self, url: str, params: dict[str, Any], read: Callable[[requests.Response], Any]) -> Any:
        params = {**params, "Subscription-Key": self.key}
        problem = ""
        for attempt in range(self.retries):
            wait = self.min_interval - (self.clock() - self._answered)
            if wait > 0:
                self.sleep(wait)
            self.asked += 1
            pause, must = 5.0 * 4 ** attempt, False      # 5, 20, 80 seconds; `must`: also before the next question of all
            try:
                r = self.s.get(url, params=params, timeout=90)
                self.bytes += len(r.content)
                status = _status(r)
                if status in (401, 403):
                    raise Stop(f"EDINET refused the key or shut the door ({status})")
                if status == 429:
                    self.warned += 1
                    if self.warned > 1:
                        raise Stop("EDINET said 'too many requests' (429) a second time")
                    self.min_interval *= 2
                    problem, pause, must = "HTTP 429", max(COOL_DOWN, _named(r)), True
                elif status == 404:
                    problem = "HTTP 404"
                    break       # a clear no: asking again does not help
                elif status == 200:
                    value = read(r)
                    self.failed_in_a_row = 0
                    return value
                else:
                    problem = f"HTTP {status}"
                    if named := _named(r):
                        pause, must = max(pause, named), True
                if must and pause > LONG:
                    raise Stop(f"EDINET asks for {pause:.0f} seconds of rest")
            except (requests.RequestException, ed.EdinetError, ValueError) as e:
                problem = f"{type(e).__name__}: {e}"
            finally:
                self._answered = self.clock()
            if must or attempt + 1 < self.retries:
                self.sleep(pause)
        self.failed_in_a_row += 1
        said = ed.redact(f"EDINET request failed ({problem}): {url}", self.key)
        if self.failed_in_a_row >= FAILURES:
            raise Stop(f"{FAILURES} requests in a row failed; the last: {said}")
        raise ed.EdinetError(said)

    def lists(self, day: Any) -> list[dict[str, Any]]:
        """All entries of one day, asked once and not kept as they came (the census keeps its own extract)."""
        entries = self._get(f"{ed.BASE}/documents.json", {"date": day.isoformat(), "type": 2}, lambda r: _list_of(day.isoformat(), r))
        # A server may repeat the question in its answer, and what the census keeps becomes a public file.
        return [{k: ed.redact(v, self.key) if isinstance(v, str) else v for k, v in e.items()} for e in entries]

    def zip(self, doc_id: str) -> bytes:
        """The CSV download of one document, not kept."""
        def read(r: requests.Response) -> bytes:
            if not ed._good_zip(r.content):
                raise ValueError(f"no usable zip for {doc_id} ({len(r.content)} bytes)")
            return r.content
        return self._get(f"{ed.BASE}/documents/{doc_id}", {"type": 5}, read)


def _list_of(day: str, r: requests.Response) -> list[dict[str, Any]]:
    """The entries of a page, or ValueError when it is not the whole list of this day: a day held is never asked for again."""
    try:
        entries = ed.Edinet._read_list(r)
        meta = r.json()["metadata"]
        about = str((meta.get("parameter") or {}).get("date") or "")
        count = (meta.get("resultset") or {}).get("count")
        numbers = [e["docID"] for e in entries if e.get("docID")]
    except (AttributeError, KeyError, TypeError):
        raise ValueError("a page of another shape than a list") from None
    if about and "".join(filter(str.isdigit, about)) != day.replace("-", ""):
        raise ValueError(f"asked for {day} and was given the list of another day")
    if not isinstance(r.json().get("results"), list) and str(count) != "0":
        raise ValueError("a page without a list, which does not say that there is nothing")
    if len(set(numbers)) < len(numbers):
        raise ValueError("a list that names a report twice")
    return entries


def _named(r: requests.Response) -> float:
    """The seconds the server asks to be left alone, 0 if it names none."""
    said = str(r.headers.get("Retry-After", "")).strip()
    return float(said) if said.isascii() and said.isdigit() else 0.0


def _status(r: requests.Response) -> int:
    """EDINET sends some errors as a page with status 200 and the real status inside."""
    if r.status_code != 200 or not r.content[:1] == b"{":
        return int(r.status_code)
    try:
        body = r.json()
    except ValueError:
        return 200          # the reader will refuse it
    meta = body.get("metadata")
    inside = str((meta if isinstance(meta, dict) else {}).get("status", body.get("StatusCode", "200")))
    return int(inside) if inside.isdigit() else 200
