"""Read single rows out of the tables in a filing's notes.

Under IFRS, EDINET tags the main statements line by line, but a note arrives
as one block of text with its table flattened:

    …(単位：百万円) 前連結会計年度(2025年３月31日)当連結会計年度(2026年３月31日)…
    リース負債（流動）32,72754,509リース負債（非流動）98,117111,473合計162,010208,425

Two numbers per row, last year then this year, with nothing between them.
Thousands separators make the split unambiguous: a group after a comma always
has three digits, so 32,72754,509 can only be 32,727 and 54,509 (and in
4,8164,4553.37 the rest, 3.37, is the next column). A number below 1,000 has
no comma and the trick fails, so such a row is refused.

This is the only place where text is read, and it is used only for lines that
belong in debt and that no tag shows. Every guard below returns None instead
of a doubtful number.
"""
from __future__ import annotations

import re

NUM = r"△?\d{1,3}(?:,\d{3})+"
PAIR = rf"\s*(?:[（(]注\s*[\d０-９]*[)）])?\s*({NUM})\s*({NUM})"
LAST_YEAR = ("前連結会計年度", "当期首残高")
THIS_YEAR = ("当連結会計年度", "当期末残高")
MILLION = 1_000_000


def _number(text: str) -> float:
    value = float(text.replace("△", "").replace(",", "")) * MILLION
    return -value if text.startswith("△") else value


def _columns_are_last_then_this_year(before: str) -> bool:
    last = max(before.rfind(w) for w in LAST_YEAR)
    this = max(before.rfind(w) for w in THIS_YEAR)
    return 0 <= last < this


def table_rows(text: str, labels: list[str], column: int = 1) -> list[tuple[str, float]] | None:
    """The value of every row in `labels` (regexes without groups), in yen;
    column 0 is last year, 1 this year. All rows must be there, each with one
    value only."""
    if "百万円" not in text:
        return None
    out = []
    for label in labels:
        found: dict[tuple[str, str], str] = {}
        for m in re.finditer(rf"({label}){PAIR}", text):
            if _columns_are_last_then_this_year(text[:m.start()]):
                found[m.group(2), m.group(3)] = m.group(1)
        if len(found) != 1:
            return None
        (pair, name), = found.items()
        out.append((name, _number(pair[column])))
    return out


def has_total(text: str, total: float, column: int = 1) -> bool:
    """Does the table have a 合計 (total) row equal to `total`? Ties a note to
    the tagged balance-sheet lines it explains (within ¥2m of rounding)."""
    return any(abs(_number(m.group(column + 1)) - total) <= 2 * MILLION
               for m in re.finditer(rf"合計{PAIR}", text))


def class_share_prices(text: str) -> dict[int, float]:
    """Issue price per series from the capital history (発行済株式総数、資本金等の推移):
    "第１回社債型種類株式の発行による増加です。… 発行価格　　１株当たり4,000円"."""
    out = {}
    rx = r"第([\d０-９]+)回社債型種類株式の発行による増加.{0,120}?発行価格[\s　]*[１1]株当たり([\d,]+)円"
    for m in re.finditer(rx, text):
        out[int(m.group(1))] = float(m.group(2).replace(",", ""))
    return out
