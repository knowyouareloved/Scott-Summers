"""Minimal EDINET API v2 client: filing lists by date, and the XBRL-to-CSV zip
for one document.

Polite: one request at a time, at least a second apart, and longer pauses when
the server says it is busy. Careful: an answer is checked before it is used or
cached, because EDINET reports some errors as a normal page with status 200.
The API key comes from the EDINET_API_KEY environment variable only and is
scrubbed from anything that could be logged."""
from __future__ import annotations

import datetime as dt
import io
import json
import os
import random
import re
import time
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote, quote_plus

import requests

from .facts import write_atomic

BASE = "https://api.edinet-fsa.go.jp/api/v2"
ANNUAL_REPORT = "120"       # 有価証券報告書
ANNUAL_REPORT_AMENDED = "130"  # 訂正有価証券報告書
# In-year reports. The four codes as EDINET's own lists use them (counted over ten
# years for our companies before anything was fetched by them).
QUARTERLY_REPORT = "140"          # 四半期報告書
QUARTERLY_REPORT_AMENDED = "150"  # 訂正四半期報告書
HALF_YEAR_REPORT = "160"          # 半期報告書
HALF_YEAR_REPORT_AMENDED = "170"  # 訂正半期報告書
IN_YEAR_REPORTS = (QUARTERLY_REPORT, QUARTERLY_REPORT_AMENDED, HALF_YEAR_REPORT, HALF_YEAR_REPORT_AMENDED)

JST = dt.timezone(dt.timedelta(hours=9))
MAX_PAUSE = 120.0  # seconds; also the most we wait on a Retry-After, but after a 429
COOL_DOWN = 300.0  # after the first "too many requests" (429)
LONG = 1800.0      # a longer wait than this is a wish to be left alone

_KEY_RE = re.compile(r"(Subscription-Key=)[^&\s'\"]+", re.I)


class EdinetError(RuntimeError):
    pass


def sec_code(code: str) -> str:
    """EDINET `secCode` for a TSE code: the 4-character code plus a trailing
    "0". TSE codes can be alphanumeric since 2024 (e.g. 509A -> "509A0").
    Case-insensitive; 5-character input is returned as is. Anything else
    raises, so a typo in universe.json fails loudly instead of never matching."""
    code = str(code).strip().upper()
    if len(code) == 5 and code.isalnum():
        return code
    if len(code) != 4 or not code.isalnum():
        raise ValueError(f"not a TSE code: {code!r}")
    return code + "0"


def redact(text: str, key: str | None = None) -> str:
    text = _KEY_RE.sub(r"\1***", str(text))
    if key:  # as typed, and as it looks inside a URL
        for form in {key, quote(key, safe=""), quote_plus(key)}:
            text = text.replace(form, "***")
    return text


class Edinet:
    def __init__(self, key: str | None = None, cache_dir: str | Path = "cache",
                 session: requests.Session | None = None, min_interval: float = 1.0,
                 retries: int = 4, today: dt.date | None = None):
        self.key = key if key is not None else os.environ.get("EDINET_API_KEY", "")
        if not self.key:
            raise EdinetError("EDINET_API_KEY is not set. Get a free key at "
                              "https://api.edinet-fsa.go.jp/api/auth/index.aspx?mode=1")
        self.cache = Path(cache_dir)
        self.s = session or requests.Session()
        self.min_interval = min_interval
        self.retries = retries
        self._last = 0.0
        self.warned = 0  # answers 429
        # EDINET's days are Japanese days; the runner's clock is UTC
        self.today = today or dt.datetime.now(JST).date()

    # -- HTTP ---------------------------------------------------------------
    def _get(self, url: str, params: dict[str, Any], read: Callable[[requests.Response], Any]) -> Any:
        """GET and `read` the answer. A busy server, a dropped line and an
        answer that `read` rejects with ValueError are tried again, with a
        growing pause; a clear no (bad key, no such document) is not. "Too many
        requests" costs five minutes and doubles the rest between questions; after a
        second one this client asks nothing more (as market/polite.py)."""
        if self.warned > 1:
            raise EdinetError("EDINET said 'too many requests' (429) twice: nothing more is asked in this run")
        params = {**params, "Subscription-Key": self.key}
        problem = ""
        for attempt in range(self.retries):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            pause, must = min(2.0 ** attempt * 2, 30), False
            try:
                r = self.s.get(url, params=params, timeout=60)
                if status_of(r) == 429:     # also as a page with status 200, the form of EDINET's specification
                    self.warned += 1
                    problem, pause, must = "HTTP 429", max(COOL_DOWN, named_wait(r)), True
                    if self.warned > 1 or pause > LONG:
                        self.warned = max(self.warned, 2)
                        raise EdinetError("EDINET said 'too many requests' (429) and is left alone")
                    self.min_interval *= 2
                    continue
                if r.status_code == 200:
                    return read(r)
                problem = f"HTTP {r.status_code}"
                if r.status_code in (400, 401, 403, 404):
                    break
                pause = max(pause, self._retry_after(r))
            except EdinetError as e:  # a clear no, sent as a normal page
                raise EdinetError(redact(str(e), self.key)) from None
            except (requests.RequestException, ValueError) as e:
                problem = f"{type(e).__name__}: {e}"
            finally:
                self._last = time.monotonic()
                if must and self.warned < 2:
                    time.sleep(pause)
            if attempt + 1 < self.retries:
                time.sleep(pause + random.uniform(0, 1))  # don't come back in step with everyone else
        raise EdinetError(redact(f"EDINET request failed ({problem}): {url}", self.key))

    @staticmethod
    def _retry_after(r: requests.Response) -> float:
        value = str(getattr(r, "headers", {}).get("Retry-After", ""))
        return min(float(value), MAX_PAUSE) if value.isdigit() else 0.0

    def documents(self, date: dt.date) -> list[dict[str, Any]]:
        """All filings submitted on `date`. Days older than 2 days are cached,
        unless a working day came back empty."""
        path = self.cache / "lists" / f"{date.isoformat()}.json"
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        results = self._get(f"{BASE}/documents.json", {"date": date.isoformat(), "type": 2}, list_of(date))
        # An empty working day is a public holiday or a fault on their side. We
        # can't tell which, so it is asked for again next time.
        if (self.today - date).days > 2 and (results or date.weekday() >= 5):
            write_atomic(path, json.dumps(results, ensure_ascii=False))
        return results

    @staticmethod
    def _read_list(r: requests.Response) -> list[dict[str, Any]]:
        body = r.json()  # a maintenance page raises ValueError here
        meta = body.get("metadata") or {}
        status = str(meta.get("status", body.get("StatusCode", "200")))
        if status in ("400", "401", "403", "404"):  # sent with HTTP status 200
            raise EdinetError(f"EDINET list error {status}: {meta.get('message') or body.get('message')}")
        if status != "200":
            raise ValueError(f"list status {status}")
        results = body.get("results") or []
        count = (meta.get("resultset") or {}).get("count")
        if count is not None and int(count) > len(results):
            raise ValueError(f"list says {count} filings but holds {len(results)}")
        return results

    def csv_zip(self, doc_id: str) -> bytes:
        path = self.cache / "docs" / f"{doc_id}.zip"
        if path.exists() and _good_zip(data := path.read_bytes()):
            return data

        def read(r: requests.Response) -> bytes:
            if not _good_zip(r.content):
                raise ValueError(f"no usable zip for {doc_id}: {r.content[:120]!r}")
            return r.content

        data = self._get(f"{BASE}/documents/{doc_id}", {"type": 5}, read)
        write_atomic(path, data)
        return data


RECORDS = {"docInfoEditStatus": ("1",), "disclosureStatus": ("1", "3"), "withdrawalStatus": ("1",)}


def list_of(day: dt.date) -> Callable[[requests.Response], list[dict[str, Any]]]:
    """A reader of one day's list, which raises ValueError when the page is not the whole list of this day: a day that is
    held is not asked for again, so a wrong page would stay. The page's form is that of EDINET's specification of June 2026
    (https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/download/ESE140206.pdf, 3-1-2): `parameter.date` is the day asked for, as YYYY-MM-DD.

    A report may stand in a list more than once: every later correction of its entry, and the start and the end of its being
    withheld, is a record of its own under the same number (S100WUWE stands three times in the list of 4 December 2025). The report
    itself stands there once. A page that names one twice is asked for again, and believed when the same page comes back."""
    before: list[list[dict[str, Any]]] = []

    def read(r: requests.Response) -> list[dict[str, Any]]:
        try:
            entries = Edinet._read_list(r)
            body = r.json()
            meta = body.get("metadata") or {}
            about = str((meta.get("parameter") or {}).get("date") or "")
            count = (meta.get("resultset") or {}).get("count")
            plain = [e["docID"] for e in entries if e.get("docID") and not any(str(e.get(k)) in v for k, v in RECORDS.items())]
        except (AttributeError, KeyError, TypeError):
            raise ValueError("a page of another shape than a list") from None
        if about and "".join(filter(str.isdigit, about)) != f"{day:%Y%m%d}":
            raise ValueError(f"asked for {day} and was given the list of another day")
        if not isinstance(body.get("results"), list) and str(count) != "0":
            raise ValueError("a page without a list, which does not say that there is nothing")
        if len(set(plain)) < len(plain) and entries not in before:
            before.append(entries)
            raise ValueError("a list that names a report twice")
        return entries
    return read


def named_wait(r: requests.Response) -> float:
    """The seconds the server asks to be left alone, 0 if it names none."""
    said = str(r.headers.get("Retry-After", "")).strip()
    return float(said) if said.isascii() and said.isdigit() else 0.0


def status_of(r: requests.Response) -> int:
    """EDINET sends some errors as a page with status 200 and the real status inside."""
    if r.status_code != 200 or r.content.lstrip(b"\xef\xbb\xbf \r\n\t")[:1] != b"{":
        return int(r.status_code)
    try:
        body = r.json()
    except ValueError:
        return 200          # the reader will refuse it
    meta = body.get("metadata")
    inside = str((meta if isinstance(meta, dict) else {}).get("status", body.get("StatusCode", "200")))
    return int(inside) if inside.isdigit() else 200


def _good_zip(data: bytes) -> bool:
    """Complete, checksums right, and with a CSV of the annual report inside."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            return zf.testzip() is None and any(n.lower().endswith(".csv") for n in zf.namelist())
    except zipfile.BadZipFile:
        return False


# -- filing discovery -------------------------------------------------------
STATE_SCHEMA = 2
QUIET_DAYS = 10  # longer than any holiday: hundreds of filings arrive on a normal day


def _rank(rec: dict[str, Any]) -> tuple[str, str, str]:
    # latest fiscal period first, then the later filing
    return (rec.get("period_end") or "", rec["filing_date"], rec["doc_id"])


def choose(original: dict | None, amendment: dict | None) -> dict | None:
    """The filing to parse for one company. An amendment (130) never replaces an
    original annual report (120): amendments are partial re-filings and are
    often for an older fiscal year. It is used only when no original exists."""
    return original or amendment


def _migrate(state: dict[str, Any], log: Callable[..., None] = print) -> dict[str, Any]:
    """Old states kept one record per company, so an amendment could clobber
    the original. Start those over (cached day lists make the rescan cheap)."""
    if state.get("schema") == STATE_SCHEMA:
        return state
    if state:
        log("  filings.json predates schema 2: rescanning the full window")
    return {"schema": STATE_SCHEMA, "originals": {}, "amendments": {}, "filings": {}}


def searched_codes(state: dict[str, Any]) -> set[str]:
    """Codes we have looked for in the full window. Files written before
    "searched" existed: a code with a filing was looked for."""
    return set(state.get("searched") or {**state.get("originals", {}), **state.get("amendments", {})})


def scan_filings(client: Edinet, codes: list[str], state: dict[str, Any], max_days: int = 400,
                 log: Callable[..., None] = print) -> dict[str, Any]:
    """Update `state` (contents of data/filings.json) with the latest annual
    report per TSE code (4 characters, alphanumeric allowed), scanning only days not
    scanned before. A code that was not in the universe at the last scan sends
    us through the full window again: its report is somewhere in the past.

    state = {"schema": 2, "scanned_through": "YYYY-MM-DD",
             "searched": [codes looked for so far],
             "originals": {code: rec}, "amendments": {code: rec},
             "filings": {code: rec}}   # filings = the one chosen for parsing
    """
    state = _migrate(state, log)
    today = client.today
    floor = today - dt.timedelta(days=max_days)
    scanned = state.get("scanned_through")
    start = max(floor, dt.date.fromisoformat(scanned) + dt.timedelta(days=1)) if scanned else floor
    new = sorted(set(codes) - searched_codes(state))
    if new and scanned:
        log(f"  {len(new)} new companies: scanning the full {max_days} days for {', '.join(new)}")
        scanned, start = None, floor
    # re-check the last 2 days every run: same-day lists can still grow
    if scanned:
        start = min(start, dt.date.fromisoformat(scanned) - dt.timedelta(days=1))
        start = max(start, floor)
    wanted = {sec_code(c): c for c in codes}
    originals = state.setdefault("originals", {})
    amendments = state.setdefault("amendments", {})
    day, n, seen = start, 0, 0
    while day <= today:
        for doc in client.documents(day):
            seen += 1
            sec = (doc.get("secCode") or "").strip().upper()
            if sec not in wanted or doc.get("docTypeCode") not in (ANNUAL_REPORT, ANNUAL_REPORT_AMENDED):
                continue
            if str(doc.get("withdrawalStatus", "0")) != "0":
                continue
            rec = {
                "doc_id": doc["docID"],
                "doc_type": doc["docTypeCode"],
                "edinet_code": doc.get("edinetCode"),
                "filer_name": doc.get("filerName"),
                "filing_date": (doc.get("submitDateTime") or day.isoformat())[:10],
                "period_end": doc.get("periodEnd"),
                "csv": str(doc.get("csvFlag", "1")) == "1",
            }
            code = wanted[sec]
            bucket = originals if rec["doc_type"] == ANNUAL_REPORT else amendments
            old = bucket.get(code)
            if old is None or _rank(rec) > _rank(old):
                bucket[code] = rec
        day += dt.timedelta(days=1)
        n += 1
        if n % 50 == 0:
            log(f"  scanned {n} days (up to {day - dt.timedelta(days=1)})")
    if not seen and n >= QUIET_DAYS:  # believing this would mark every new company as searched for
        raise EdinetError(f"EDINET lists no filing by anybody in {n} days, which can't be right")
    state["filings"] = {c: choose(originals.get(c), amendments.get(c))
                        for c in sorted(set(originals) | set(amendments))}
    state["scanned_through"] = today.isoformat()
    state["searched"] = sorted(codes)
    state["schema"] = STATE_SCHEMA
    return state
