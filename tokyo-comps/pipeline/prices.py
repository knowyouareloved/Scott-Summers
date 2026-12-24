"""Latest close and 52-week range for TSE codes. Fails soft per company.

Providers, tried in order for each code still missing a quote:
  1. Yahoo Finance via the `yfinance` package (handles Yahoo's cookie/crumb,
     which the bare chart endpoint now needs from cloud runners), one batched
     request for all codes.
  2. Google Finance quote page (https://www.google.com/finance/quote/7203:TYO):
     last price from data-last-price, 52-week range from "Year range".
  3. Stooq daily CSV.
Only the first knows about stock splits. A quote from the others keeps the
splits we already know of and is marked `splits_unknown`. If nobody has a
price, the last one we published stays for a while, marked `stale`.
Every failure is logged to stderr with the provider, code and reason, so a
missing price can be explained from the Actions log.
"""
from __future__ import annotations

import csv
import datetime as dt
import html
import io
import re
import sys
import time
from collections.abc import Callable

import requests

Row = tuple[dt.date, float, float, float]  # date, high, low, close

JST = dt.timezone(dt.timedelta(hours=9))
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")


def _log(msg: str) -> None:
    print(f"  [prices] {msg}", file=sys.stderr)


# -- parsers (pure, unit-tested) ---------------------------------------------
def closed_days(rows: list[Row], now: dt.datetime) -> list[Row]:
    """Drop today's row while Tokyo is still trading: until the close (15:30)
    its "close" is just the last trade."""
    now = now.astimezone(JST)
    if now.time() >= dt.time(15, 45):  # a little later, for the feed to settle
        return rows
    return [r for r in rows if r[0] < now.date()]


def from_yahoo_json(body: dict) -> dict | None:
    """Yahoo v8 chart JSON (kept for tests / manual use)."""
    res = (body.get("chart") or {}).get("result") or []
    if not res:
        return None
    r = res[0]
    ts = r.get("timestamp") or []
    q = ((r.get("indicators") or {}).get("quote") or [{}])[0]
    closes, highs, lows = q.get("close") or [], q.get("high") or [], q.get("low") or []
    rows = [(t, c) for t, c in zip(ts, closes) if c is not None]
    if not rows:
        return None
    t, close = rows[-1]
    hi = [h for h in highs if h is not None]
    lo = [x for x in lows if x is not None]
    return {
        "price": float(close),
        "price_date": dt.datetime.fromtimestamp(t, JST).date().isoformat(),
        "high_52w": float(max(hi)) if hi else None,
        "low_52w": float(min(lo)) if lo else None,
        "provider": "Yahoo Finance",
    }


def from_history_rows(rows: list[Row], provider: str) -> dict | None:
    """rows = [(date, high, low, close)] oldest first, any length; the 52-week
    range uses the last 365 days."""
    rows = [r for r in rows if r[3] is not None and r[3] == r[3]]  # drop None/NaN closes
    if not rows:
        return None
    last = rows[-1]
    cutoff = last[0] - dt.timedelta(days=365)
    year = [r for r in rows if r[0] >= cutoff]
    highs = [r[1] for r in year if r[1] is not None and r[1] == r[1]]
    lows = [r[2] for r in year if r[2] is not None and r[2] == r[2]]
    return {
        "price": float(last[3]),
        "price_date": last[0].isoformat(),
        "high_52w": float(max(highs)) if highs else None,
        "low_52w": float(min(lows)) if lows else None,
        "provider": provider,
    }


_NUM = r"[¥￥]?\s*([0-9][0-9,]*(?:\.[0-9]+)?)"


def from_google_html(text: str) -> dict | None:
    """Google Finance quote page. The main quote block carries
    data-last-price and data-last-normal-market-timestamp attributes; the
    stats table has a "Year range" row like "¥2,226.00 - ¥3,891.00"."""
    m = re.search(r'data-last-price="([0-9.]+)"', text)
    if not m:
        return None
    price = float(m.group(1))
    date = None
    ts = re.search(r'data-last-normal-market-timestamp="([0-9]+)"', text)
    if ts:
        date = dt.datetime.fromtimestamp(int(ts.group(1)), JST).date().isoformat()
    hi = lo = None
    plain = html.unescape(re.sub(r"<[^>]+>", " ", text))
    yr = re.search(r"Year range\s+" + _NUM + r"\s*[-–]\s*" + _NUM, plain)
    if yr:
        lo = float(yr.group(1).replace(",", ""))
        hi = float(yr.group(2).replace(",", ""))
    return {"price": price, "price_date": date, "high_52w": hi, "low_52w": lo,
            "provider": "Google Finance"}


def from_stooq_csv(text: str, today: dt.date | None = None) -> dict | None:
    rows = [r for r in csv.DictReader(io.StringIO(text)) if r.get("Close") not in (None, "", "N/D")]
    if not rows:
        return None
    today = today or dt.date.today()
    cutoff = (today - dt.timedelta(days=365)).isoformat()
    year = [r for r in rows if r["Date"] >= cutoff] or rows[-252:]
    last = rows[-1]
    return {
        "price": float(last["Close"]),
        "price_date": last["Date"],
        "high_52w": max(float(r["High"]) for r in year),
        "low_52w": min(float(r["Low"]) for r in year),
        "provider": "Stooq",
    }


# -- providers ---------------------------------------------------------------
def yfinance_batch(codes: list[str]) -> dict[str, dict]:
    """One batched yfinance download for all codes. Returns {code: quote}.

    Two years, although the range only needs one: a company's year end can lie
    14 months back just before its next report, and a split right after that
    year end has to be seen."""
    out: dict[str, dict] = {}
    try:
        import yfinance as yf  # optional at import time so tests run without it
    except ImportError as e:
        _log(f"yfinance unavailable: {e}")
        return out
    tickers = [f"{c}.T" for c in codes]
    try:
        df = yf.download(tickers, period="2y", interval="1d", group_by="ticker",
                         auto_adjust=False, actions=True, progress=False, threads=False)
    except Exception as e:  # network / rate limit / parsing
        _log(f"yfinance batch failed: {type(e).__name__}: {str(e)[:200]}")
        return out
    for c, t in zip(codes, tickers):
        try:
            cols = getattr(df.columns, "get_level_values", None)
            sub = df[t] if cols is not None and getattr(df.columns, "nlevels", 1) > 1 \
                and t in df.columns.get_level_values(0) else df
            sub = sub.dropna(subset=["Close"])
            rows = [(idx.date(), r["High"], r["Low"], r["Close"]) for idx, r in sub.iterrows()]
            q = from_history_rows(closed_days(rows, dt.datetime.now(JST)), "Yahoo Finance (yfinance)")
            if q:
                if "Stock Splits" in sub.columns:
                    q["splits"] = [[idx.date().isoformat(), float(v)]
                                   for idx, v in sub["Stock Splits"].items() if v and float(v) > 0]
                out[c] = q
            else:
                _log(f"yfinance {c}: no rows")
        except Exception as e:
            _log(f"yfinance {c}: {type(e).__name__}: {str(e)[:120]}")
    return out


def google(code: str, s: requests.Session) -> dict | None:
    url = f"https://www.google.com/finance/quote/{code}:TYO"
    try:
        r = s.get(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"},
                  params={"hl": "en"}, timeout=30)
    except requests.RequestException as e:
        _log(f"google {code}: {type(e).__name__}")
        return None
    if r.status_code != 200:
        _log(f"google {code}: HTTP {r.status_code}")
        return None
    q = from_google_html(r.text)
    if not q:
        _log(f"google {code}: price not found in page ({len(r.text)} bytes)")
    return q


def stooq(code: str, s: requests.Session) -> dict | None:
    try:
        r = s.get("https://stooq.com/q/d/l/", params={"s": f"{code}.jp", "i": "d"},
                  headers={"User-Agent": UA}, timeout=30)
    except requests.RequestException as e:
        _log(f"stooq {code}: {type(e).__name__}")
        return None
    if r.status_code != 200 or not r.text.startswith("Date"):
        _log(f"stooq {code}: HTTP {r.status_code} {r.text[:60]!r}")
        return None
    return from_stooq_csv(r.text)


def fetch_all(codes: list[str], session: requests.Session | None = None, pause: float = 1.0,
              batch: Callable[[list[str]], dict[str, dict]] = yfinance_batch) -> dict[str, dict]:
    """Quotes for all codes, each from the first provider that works."""
    s = session or requests.Session()
    quotes = batch(codes)
    _log(f"yfinance: {len(quotes)}/{len(codes)} codes")
    for c in codes:
        if c in quotes:
            continue
        for fn in (google, stooq):
            q = fn(c, s)
            time.sleep(pause)
            if q:
                quotes[c] = q
                break
    missing = [c for c in codes if c not in quotes]
    if missing:
        _log(f"no price for: {', '.join(missing)}")
    return quotes


SPLIT_KEYS = ("splits", "split_factor_since_year_end")


def carry_over(quotes: dict[str, dict], last: dict[str, dict], codes: list[str], today: dt.date,
               max_age: int = 45) -> dict[str, dict]:
    """Fill the gaps of this run from the last one, and say so."""
    out = {}
    for c in codes:
        q, old = quotes.get(c), last.get(c)
        if q is not None:
            q = dict(q)
            if "splits" not in q:
                q.update({k: old[k] for k in SPLIT_KEYS if old and k in old})
                q["splits_unknown"] = True
            out[c] = q
        elif old and old.get("price_date") and \
                (today - dt.date.fromisoformat(old["price_date"])).days <= max_age:
            out[c] = {**old, "stale": True}
    return out
