"""Counts in the paper that describe the panel are what the committed panel gives.

Part II, section 1 said "revenue for 14 fiscal years for 115 companies (5 to 15 overall); operating margin for 9 to
15 years for 123; none for 7". 123 and 7 do not add up to 136; the panel has 118, 11 with fewer, and 7 with none.
"""
import csv
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def years_per_company(metric: str) -> Counter:
    with open(ROOT / "data" / "history" / "panel.csv", encoding="utf-8", newline="") as handle:
        return Counter(row["code"] for row in csv.DictReader(handle) if row["metric"] == metric and row["value"] != "")


def test_the_depth_row_of_the_paper_is_what_the_panel_holds():
    with open(ROOT / "data" / "history" / "companies.csv", encoding="utf-8", newline="") as handle:
        companies = sum(1 for _ in csv.DictReader(handle))
    revenue, margin = years_per_company("revenue"), years_per_company("operating_margin")
    paper = (ROOT / "docs" / "RESEARCH.md").read_text(encoding="utf-8")
    row = next(line for line in paper.splitlines() if line.startswith("| Depth |"))
    said = re.search(r"revenue for 14 fiscal years for (\d+) companies \((\d+) to (\d+) overall\); operating margin for 9 to 15 years "
                     r"for (\d+) and for (\d+) to (\d+) years for (\d+); none for (\d+)", row)
    assert said, row
    short = [n for n in margin.values() if n < 9]
    assert list(map(int, said.groups())) == [
        sum(1 for n in revenue.values() if n == 14), min(revenue.values()), max(revenue.values()),
        sum(1 for n in margin.values() if 9 <= n <= 15), min(short), max(short), len(short), companies - len(margin)]
    assert len(revenue) == companies == 136 and max(margin.values()) <= 15
