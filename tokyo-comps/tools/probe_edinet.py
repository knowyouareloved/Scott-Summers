"""How far back does EDINET go? One filing list and one CSV per year.

    python -m tools.probe_edinet            # writes data/history/probe.json

About 25 requests at the client's usual pace. For a busy late-June weekday of
each year it counts annual reports by listed companies, how many offer the CSV
download (`csvFlag`), and opens one of them to see how many years its summary
table holds. The answers decide how long the panel can be, so they are written
down instead of remembered.
"""
from __future__ import annotations

import datetime as dt
import re
import sys
from pathlib import Path
from typing import Any

from pipeline import edinet as ed
from pipeline import parse as ps
from pipeline.facts import write_json

ROOT = Path(__file__).resolve().parents[1]
SUMMARY = re.compile(r"(SummaryOfBusinessResults|KeyFinancialData)$")


def busy_day(year: int) -> dt.date:
    """The last Wednesday on or before 26 June: annual reports for March year
    ends are due by the end of June, so that week is full of them."""
    d = dt.date(year, 6, 26)
    return d - dt.timedelta(days=(d.weekday() - 2) % 7)


def look(client: ed.Edinet, year: int) -> dict[str, Any]:
    day = busy_day(year)
    row: dict[str, Any] = {"year": year, "day": day.isoformat()}
    try:
        docs = client.documents(day)
    except ed.EdinetError as e:
        return {**row, "error": str(e)}
    annual = [d for d in docs if d.get("docTypeCode") == ed.ANNUAL_REPORT and d.get("secCode")]
    with_csv = [d for d in annual if str(d.get("csvFlag")) == "1"]
    row |= {"filings": len(docs), "annual_listed": len(annual), "with_csv": len(with_csv),
            "with_xbrl": sum(str(d.get("xbrlFlag")) == "1" for d in annual)}
    if with_csv:
        doc = with_csv[0]
        try:
            facts = ps.read_zip(client.csv_zip(doc["docID"]))
        except (ed.EdinetError, ValueError) as e:
            return {**row, "doc_id": doc["docID"], "csv_error": str(e)}
        summary = [f for f in facts if SUMMARY.search(f.local)]
        row |= {"doc_id": doc["docID"], "facts": len(facts), "summary_facts": len(summary),
                "contexts": sorted({f.context for f in summary if "_" not in f.context})}
    return row


def main() -> int:
    try:
        client = ed.Edinet(retries=2)
    except ed.EdinetError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    last = client.today.year if client.today >= dt.date(client.today.year, 7, 1) else client.today.year - 1
    rows = [look(client, y) for y in range(last, last - 13, -1)]
    for row in rows:
        print(row)
    write_json(ROOT / "data" / "history" / "probe.json",
               {"asked_on": client.today.isoformat(), "years": rows})
    return 0


if __name__ == "__main__":
    sys.exit(main())
