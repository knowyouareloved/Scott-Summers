"""Month-end share prices for the panel, with splits handled both ways.

    data/history/prices.csv   code, month, date, close, close_raw, adj_factor, provider
    data/history/splits.csv   code, date, ratio

Two prices per month, because they answer different questions:

- `close` is on today's share count. A 5-for-1 split leaves no step in it, so
  returns computed from it are right. This is what the feed serves.
- `close_raw` is what the share cost on that day: close x adj_factor, where
  adj_factor is the product of the split ratios after that day. Market cap on
  a past day is close_raw x the shares outstanding on that day, which is the
  count an annual report of that time states.

A feed that has not adjusted for a split it reports would show a step of
exactly the split ratio at the split date; `unadjusted_splits` looks for that
and the row is flagged instead of trusted.

    python -m pipeline.monthly          # needs network (Yahoo via yfinance); fails soft per company
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from . import facts as fs
from .prices import JST, _log

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PRICE_COLUMNS = ["code", "month", "date", "close", "close_raw", "adj_factor", "provider", "flags"]
SPLIT_COLUMNS = ["code", "date", "ratio"]

Daily = list[tuple[dt.date, float]]      # (day, close on today's share count), oldest first
Splits = list[tuple[str, float]]         # (ISO day, ratio): 5.0 = five new shares for one old


def month_ends(daily: Daily, today: dt.date) -> Daily:
    """The last trading day of every finished month."""
    last: dict[str, tuple[dt.date, float]] = {}
    for day, close in daily:
        if close is None or close != close or close <= 0:  # None, NaN, nonsense
            continue
        if (day.year, day.month) >= (today.year, today.month):
            continue  # this month isn't over
        key = f"{day.year:04d}-{day.month:02d}"
        if key not in last or day > last[key][0]:
            last[key] = (day, float(close))
    return [last[k] for k in sorted(last)]


def adj_factor(day: dt.date, splits: Splits) -> float:
    """Product of the ratios of splits that took effect after `day`."""
    f = 1.0
    for when, ratio in splits:
        if when > day.isoformat() and ratio > 0:
            f *= ratio
    return f


def unadjusted_splits(daily: Daily, splits: Splits, tolerance: float = 0.12) -> list[str]:
    """Split days on which the adjusted close itself falls by about the split
    ratio: the feed reported the split but did not apply it."""
    out = []
    closes = [(d, c) for d, c in daily if c and c == c]
    for when, ratio in splits:
        before = [c for d, c in closes if d.isoformat() < when]
        after = [c for d, c in closes if d.isoformat() >= when]
        if before and after and ratio > 0 and abs(before[-1] / after[0] / ratio - 1) < tolerance and ratio != 1:
            out.append(when)
    return out


def monthly_rows(code: str, daily: Daily, splits: Splits, provider: str, today: dt.date) -> list[dict[str, Any]]:
    suspect = unadjusted_splits(daily, splits)
    rows = []
    for day, close in month_ends(daily, today):
        factor = adj_factor(day, splits)
        flags = ["split_not_applied_by_feed"] if any(s > day.isoformat() for s in suspect) else []
        rows.append({"code": code, "month": f"{day.year:04d}-{day.month:02d}", "date": day.isoformat(),
                     "close": round(close, 4), "close_raw": round(close if flags else close * factor, 4),
                     "adj_factor": round(factor, 6), "provider": provider, "flags": flags})
    return rows


def split_rows(code: str, splits: Splits) -> list[dict[str, Any]]:
    return [{"code": code, "date": d, "ratio": r} for d, r in sorted(splits) if r > 0 and r != 1]


# -- the feed -----------------------------------------------------------------
def yfinance_history(codes: list[str], start: str) -> dict[str, tuple[Daily, Splits]]:
    """Daily closes and splits since `start`, one batched request per 20 codes."""
    out: dict[str, tuple[Daily, Splits]] = {}
    try:
        import yfinance as yf
    except ImportError as e:
        _log(f"yfinance unavailable: {e}")
        return out
    for i in range(0, len(codes), 20):
        batch = codes[i:i + 20]
        tickers = [f"{c}.T" for c in batch]
        try:
            df = yf.download(tickers, start=start, interval="1d", group_by="ticker", auto_adjust=False,
                             actions=True, progress=False, threads=False)
        except Exception as e:
            _log(f"yfinance history failed for {batch[0]}..{batch[-1]}: {type(e).__name__}: {str(e)[:200]}")
            continue
        for c, t in zip(batch, tickers):
            try:
                many = getattr(df.columns, "nlevels", 1) > 1
                if many and t not in df.columns.get_level_values(0):
                    _log(f"yfinance {c}: not in the answer")
                    continue
                sub = (df[t] if many else df).dropna(subset=["Close"])
                daily = [(idx.date(), float(v)) for idx, v in sub["Close"].items()]
                splits = [(idx.date().isoformat(), float(v)) for idx, v in sub["Stock Splits"].items()
                          if v and float(v) > 0] if "Stock Splits" in sub.columns else []
                if daily:
                    out[c] = (daily, splits)
                else:
                    _log(f"yfinance {c}: no rows")
            except Exception as e:
                _log(f"yfinance {c}: {type(e).__name__}: {str(e)[:120]}")
    return out


def build(codes: list[str], start: str, today: dt.date,
          history: Callable[[list[str], str], dict[str, tuple[Daily, Splits]]] = yfinance_history,
          provider: str = "Yahoo Finance (yfinance)") -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """(price rows, split rows, codes without a price)."""
    got = history(codes, start)
    prices: list[dict[str, Any]] = []
    splits: list[dict[str, Any]] = []
    for code in sorted(got):
        daily, sp = got[code]
        prices += monthly_rows(code, sorted(daily), sp, provider, today)
        splits += split_rows(code, sp)
    return prices, splits, sorted(set(codes) - set(got))


def main(argv: list[str] | None = None) -> int:
    from . import archive as ar
    from . import panel as pn

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", type=float, default=11.0)
    ap.add_argument("--out", default=str(DATA / "history"))
    args = ap.parse_args(argv)
    out = Path(args.out)
    today = dt.datetime.now(JST).date()
    start = (today - dt.timedelta(days=round(args.years * 365.25))).replace(day=1).isoformat()
    codes = [c for sec in ar.wide_universe(DATA)["sectors"].values() for c in sec["companies"]]
    prices, splits, missing = build(codes, start, today)
    if not prices:
        print("no prices at all: the files stay as they are", file=sys.stderr)
        return 1
    fs.write_atomic(out / "prices.csv", pn.to_csv(prices, PRICE_COLUMNS))
    fs.write_atomic(out / "splits.csv", pn.to_csv(splits, SPLIT_COLUMNS))
    fs.write_json(out / "prices_report.json", {"from": start, "to": today.isoformat(), "codes": len(codes),
                                                "without_price": missing})
    print(f"prices: {len(prices)} month ends for {len(codes) - len(missing)} of {len(codes)} companies"
          + (f"; none for {', '.join(missing)}" if missing else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
