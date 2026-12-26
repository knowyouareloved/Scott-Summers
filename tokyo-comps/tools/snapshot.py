"""The company file for Spendscape: data/snapshot/companies.json.

    python -m tools.snapshot            # write it
    python -m tools.snapshot --check    # fail if the committed one is out of date

Computed from committed files only, so the same inputs give the same bytes.
The format and its rules are in docs/SNAPSHOT.md.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import sys
from math import floor, log10
from pathlib import Path
from typing import Any

from pipeline import extend
from pipeline import panel as pn
from pipeline.facts import write_atomic

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = "upstream-snapshot@1"
BUDGET = 150_000
TARGETS = ("revenue", "operating_margin", "operating_income")
QUANTILES = ("q10", "q50", "q90")  # what the card shows; all seven are in data/forecasts.json
SOURCE = "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan"
LICENCE = "Public Data License (PDL) 1.0"
NOTICE = ("Figures were extracted and processed by the project tokyo-comps; forecasts are its own. "
          "Not published or endorsed by the FSA. Not investment advice.")


def significant(x: float, digits: int = 4) -> float | int:
    """12345678 -> 12350000. Whole numbers stay whole."""
    if x == 0:
        return 0
    y = round(x, digits - 1 - floor(log10(abs(x))))
    return int(y) if abs(y) >= 1000 else y


def rows(text: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text, newline="")))


def panel_files(data: Path) -> tuple[str, str]:
    """panel.csv and companies.csv as text: the frozen ones, or those of the whole panel once reports
    filed after the freeze are held (data/live, pipeline/extend.py)."""
    if extend.has_new("history", data):
        panel, companies = extend.annual_panel(data)
        return pn.to_csv(panel, pn.PANEL_COLUMNS), pn.to_csv(companies, pn.COMPANY_COLUMNS)
    return tuple((data / "history" / f).read_text(encoding="utf-8") for f in ("panel.csv", "companies.csv"))  # type: ignore[return-value]


def latest_facts(panel: list[dict[str, str]]) -> dict[str, dict[str, dict[str, str]]]:
    """{code: {metric: row}} for each company's newest fiscal year with revenue."""
    newest: dict[str, str] = {}
    for r in panel:
        if r["metric"] == "revenue" and r["value"]:
            newest[r["code"]] = max(newest.get(r["code"], ""), r["fiscal_year_end"])
    out: dict[str, dict[str, dict[str, str]]] = {}
    for r in panel:
        if r["value"] and r["fiscal_year_end"] == newest.get(r["code"]):
            out.setdefault(r["code"], {})[r["metric"]] = r
    return out


def still_filing(fy_end: str, as_of: str) -> bool:
    """A listed company files within three months of its year end, so its newest
    report covers a year that ended at most fifteen months ago. Older than that,
    it has left the market (Lawson, FamilyMart) or the pipeline missed a report;
    either way it is not shown as a listed company with current figures."""
    y, m, d = map(int, fy_end.split("-"))
    m += 15
    due = f"{y + (m - 1) // 12:04d}-{(m - 1) % 12 + 1:02d}-{d:02d}"
    return as_of <= due


def forecast_of(entry: dict[str, Any] | None, fy_end: str) -> dict[str, Any]:
    """One company's forecasts, or the reason there is none. A forecast made
    from another year than the facts beside it would mislead, so it is dropped."""
    if entry is None:
        return {t: {"status": "none", "reason": "not_forecast"} for t in TARGETS}
    out: dict[str, Any] = {}
    for t in TARGETS:
        f = entry.get("forecasts", {}).get(t)
        if f is None:
            out[t] = {"status": "none", "reason": "not_forecast"}
        elif f["status"] != "ok":
            out[t] = {"status": "none", "reason": f["reason"]}
        elif entry["base_fy"] != fy_end:
            out[t] = {"status": "none", "reason": "stale"}
        else:
            out[t] = {"status": "ok", "method": f["method"], "horizons": [
                {"h": h["h"], "fy_end": h["fy_end"], "q": {q: significant(h[q]) for q in QUANTILES}}
                for h in f["horizons"]]}
    return out


def record_of(record: dict[str, Any]) -> dict[str, Any]:
    """The counts a reader is shown ("589 of 820 over 7 years"); the scores stay in data/forecasts.json."""
    return {group: {t: {h: {k: r[k] for k in ("n", "companies", "years", "inside")} for h, r in steps.items()}
                    for t, steps in targets.items()} for group, targets in record.items()}


def build(panel: list[dict[str, str]], companies: list[dict[str, str]], forecasts: dict[str, Any],
          synthetic: bool, inputs: dict[str, str]) -> dict[str, Any]:
    if bool(forecasts.get("synthetic", False)) != synthetic:
        raise ValueError("the history and the forecasts disagree on whether the data is synthetic")
    facts = latest_facts(panel)
    today = max((f["revenue"]["filed_on"] for f in facts.values()), default="")
    out, sectors = [], {}
    for c in sorted(companies, key=lambda c: c["code"]):
        f = facts.get(c["code"])
        if not f or not still_filing(f["revenue"]["fiscal_year_end"], today):
            continue
        revenue, profit, margin = f["revenue"], f.get("operating_income"), f.get("operating_margin")
        # The margin comes from the income statement alone. For some shops its revenue is
        # not the one the summary table shows, so it is not recomputed here.
        # And a profit from another report than the one cited beside it is dropped.
        one_report = profit and margin and {profit["doc_id"], margin["doc_id"]} == {revenue["doc_id"]}
        income = int(float(profit["value"])) if profit and one_report else None
        sales = int(float(revenue["value"]))
        sectors[c["sector"]] = {"en": c["sector_en"], "ja": c["sector_ja"]}
        out.append({
            "code": c["code"], "name_en": c["name_en"], "name_ja": c["name_ja"], "sector": c["sector"],
            "fy_end": revenue["fiscal_year_end"], "filed": revenue["filed_on"], "doc_id": revenue["doc_id"],
            "standard": revenue["standard"],
            "facts": {"revenue": sales, "operating_income": income,
                      "operating_margin": round(float(margin["value"]), 5) if income is not None and margin else None},
            "forecast": forecast_of(forecasts.get("companies", {}).get(c["code"]), revenue["fiscal_year_end"]),
        })
    if not out:
        raise ValueError("no company with a revenue figure")
    return {
        "schema": SCHEMA, "synthetic": synthetic, "as_of": max(str(c["filed"]) for c in out), "inputs": inputs,
        "source": SOURCE, "licence": LICENCE, "notice": NOTICE,
        "sectors": dict(sorted(sectors.items())), "record": record_of(forecasts.get("record", {})), "companies": out,
    }


def render(snapshot: dict[str, Any]) -> str:
    """JSON with one company per line: small, and a new filing is a one-line diff."""
    def dump(x: Any) -> str:
        return json.dumps(x, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    head = [f"{dump(k)}:{dump(v)}" for k, v in snapshot.items() if k != "companies"]
    return "{" + ",\n".join(head) + ',\n"companies":[\n' + ",\n".join(map(dump, snapshot["companies"])) + "\n]}\n"


def main(argv: list[str] | None = None, root: Path = ROOT) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    data = root / "data"
    paths = {"panel": data / "history" / "panel.csv", "companies": data / "history" / "companies.csv",
             "forecasts": data / "forecasts.json"}
    # Until the forecasts exist the figures are still worth having; every forecast then says "not_forecast".
    if not paths["forecasts"].exists():
        del paths["forecasts"]
    missing = [str(p.relative_to(root)) for p in paths.values() if not p.exists()]
    if missing:
        print(f"no snapshot: {', '.join(missing)} not there yet", file=sys.stderr)
        return 0 if args.check and not (data / "snapshot" / "companies.json").exists() else 1
    manifest = json.loads((data / "history" / "manifest.json").read_text(encoding="utf-8"))
    synthetic = bool(manifest["synthetic"])
    forecasts = json.loads(paths["forecasts"].read_text(encoding="utf-8")) if "forecasts" in paths \
        else {"synthetic": synthetic}
    panel, companies = panel_files(data)
    inputs = {"panel": panel, "companies": companies}
    if "forecasts" in paths:
        inputs["forecasts"] = paths["forecasts"].read_text(encoding="utf-8")
    text = render(build(rows(panel), rows(companies), forecasts, synthetic,
                        {k: hashlib.sha256(t.encode("utf-8")).hexdigest() for k, t in inputs.items()}))
    size = len(text.encode())
    if size > BUDGET:
        print(f"error: {size:,} bytes, the budget is {BUDGET:,}", file=sys.stderr)
        return 1
    out = data / "snapshot" / "companies.json"
    if args.check:
        if not out.exists() or out.read_text(encoding="utf-8") != text:
            print("error: data/snapshot/companies.json is not what the data gives. Run python -m tools.snapshot",
                  file=sys.stderr)
            return 1
        print(f"the snapshot matches its inputs ({size:,} bytes)")
        return 0
    write_atomic(out, text)
    print(f"wrote {out.relative_to(root)}: {text.count(chr(10) + '{')} companies, {size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
