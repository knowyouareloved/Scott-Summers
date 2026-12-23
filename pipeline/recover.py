"""One-off: make the December 2026 run rebuildable from committed files.

    git show 465cf3f:data/comps.json > /tmp/comps.json
    python -m pipeline.recover /tmp/comps.json

That run saved keyword-filtered dumps (data/debug/) and no quotes. What the
dumps miss is taken back from the comps.json the same run produced, which
recorded each value together with the XBRL element it came from:

- net income: value and element as recorded.
- fiscal year end: as recorded (it came from the filing's DEI block).
- net assets (Japanese GAAP only): comps.json holds owners' equity, computed
  as net assets - non-controlling interests - subscription rights. The two
  deductions are in the dump, so net assets follow. Checked against a second
  route that doesn't use comps.json at all: total liabilities and net assets
  - total liabilities, both in the dump. They must agree within ¥2m: the
  filings cut every line off at a whole million, so a difference of two
  lines can be off by one.
- quotes: price, date and range as recorded. Split dates were not recorded,
  only their combined ratio since the year end.

Once every company has been refreshed with full facts this file and
data/facts/recovered.tsv have no use left and can be deleted.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from . import facts as fs
from . import parse as ps

ROOT = Path(__file__).resolve().parents[1]
COLUMNS = ("code", "element_id", "context", "unit", "value", "how")


def recover_rows(code: str, rec: dict[str, Any], facts: list[ps.Fact]) -> list[tuple[str, ...]]:
    fin, prov = rec["financials"], rec["provenance"]
    rows: list[tuple[str, ...]] = [
        (code, "jpdei_cor:CurrentFiscalYearEndDateDEI", "FilingDateInstant", "", rec["fiscal_year_end"],
         "comps.json fiscal_year_end"),
        (code, prov["net_income"], "CurrentYearDuration", "円", str(int(fin["net_income"])),
         "comps.json financials.net_income"),
    ]
    if rec["accounting"] == "JGAAP":
        idx = ps.FactIndex(facts)

        def at(element: str) -> float:
            return idx.get(element, ["CurrentYearInstant"]) or 0

        net_assets = (fin["total_equity"] + at("jppfs_cor:NonControllingInterests")
                      + at("jppfs_cor:SubscriptionRightsToShares"))
        other_route = at("jppfs_cor:LiabilitiesAndNetAssets") - at("jppfs_cor:Liabilities")
        if abs(net_assets - other_route) > 2_000_000:
            raise SystemExit(f"{code}: net assets {net_assets} from comps.json, {other_route} from the balance sheet")
        rows.append((code, "jppfs_cor:NetAssets", "CurrentYearInstant", "円", str(int(net_assets)),
                     ("comps.json total_equity + dump non-controlling interests + dump subscription rights"
                      " = dump liabilities and net assets - dump liabilities")))
    return rows


def main(argv: list[str]) -> int:
    comps = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    filings = json.loads((ROOT / "data/filings.json").read_text(encoding="utf-8"))["filings"]
    out = ROOT / "data" / "facts"
    rows: list[tuple[str, ...]] = []
    manifest: dict[str, Any] = {}
    quotes: dict[str, Any] = {}
    for code, rec in comps["companies"].items():
        text = (ROOT / "data" / "debug" / f"{code}.tsv").read_text(encoding="utf-8")
        rows += recover_rows(code, rec, fs.from_tsv(text))
        filing = filings[code]
        if filing["doc_id"] != rec["doc_id"]:
            raise SystemExit(f"{code}: comps.json and filings.json name different filings")
        manifest[code] = {
            "doc_id": filing["doc_id"], "doc_type": filing["doc_type"], "edinet_code": filing["edinet_code"],
            "filing_date": filing["filing_date"], "period_end": filing["period_end"],
            "fetched_at": comps["generated_at"], "file": f"../debug/{code}.tsv", "scope": "keyword",
            "recovered": True, "rows": text.count("\n") - 1, "sha256": hashlib.sha256(text.encode()).hexdigest(),
        }
        m = rec["market"]
        quotes[code] = {k: m[k] for k in ("price", "price_date", "high_52w", "low_52w", "provider")}
        quotes[code]["split_factor_since_year_end"] = m.get("split_adjustment", 1.0)
    note = ("# Values the December 2026 keyword dump missed, taken back from the comps.json of the same run.\n"
            "# See pipeline/recover.py. Rows for a company are ignored once its full facts are committed.\n")
    body = "\n".join("\t".join(r) for r in [COLUMNS, *rows]) + "\n"
    fs.write_atomic(out / fs.RECOVERED, note + body)
    fs.write_json(out / fs.MANIFEST, manifest, sort_keys=True)
    fs.write_json(ROOT / "data" / "quotes.json", {
        "generated_at": comps["generated_at"],
        "note": "Prices of the last run. split_factor_since_year_end was taken back from comps.json by "
                "pipeline/recover.py: the dates of those splits were not recorded.",
        "quotes": quotes})
    print(f"recovered {len(rows)} facts for {len(manifest)} companies")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
