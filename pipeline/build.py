"""Build data/comps.json from EDINET annual reports and market prices.

    python -m pipeline.build              # scan new filing days, download, price, write
    python -m pipeline.build --skip-scan  # reuse data/filings.json as is
    python -m pipeline.build --from-facts # rebuild from committed files: no key, no network
    python -m pipeline.build --from-facts --check  # ...and only compare with data/comps.json
    add --report to print what was found per company
    add --accept "7203: reason" when pipeline/gate.py stops a change that is real

Two halves. The first talks to the outside world and only fills data/facts/
and data/quotes.json. The second, `assemble()`, turns those files into
comps.json and touches nothing else, which is why a rebuild gives the same
bytes and why a mapping change can be reviewed as a diff of numbers.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
from pathlib import Path
from typing import Any

from . import edinet as ed
from . import facts as fs
from . import gate
from . import parse as ps
from . import prices as px

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

FIN_KEYS = ps.FIN_KEYS
CORE_KEYS = ["revenue", "net_income", "total_equity", "cash", "total_debt", "shares_outstanding"]
SCHEMA_VERSION = 2


def ratio(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0:
        return None
    return num / den


def split_factor(quote: dict | None, since: str | None) -> float:
    """Product of stock-split ratios after `since` (ISO date). Annual-report share
    counts are as of fiscal year end; prices are post-split, so shares must be too."""
    if not quote or not since:
        return 1.0
    if "split_factor_since_year_end" in quote:  # recovered quote: only the product is known
        return quote["split_factor_since_year_end"]
    f = 1.0
    for d, r in quote.get("splits") or []:
        if d > since and r > 0:
            f *= r
    return f


def compute_market(fin: dict, quote: dict | None, fy_end: str | None = None,
                   preferred: float | None = None) -> tuple[dict, dict, list]:
    flags: list[str] = []
    m: dict[str, Any] = {"price": None, "price_date": None, "high_52w": None, "low_52w": None,
                         "market_cap": None, "enterprise_value": None}
    if quote:
        for k in ("price", "price_date", "high_52w", "low_52w"):
            m[k] = quote.get(k)
        m["provider"] = quote.get("provider")
        if quote.get("stale"):
            flags.append("price_stale")
        if quote.get("splits_unknown"):
            flags.append("splits_unknown")
    else:
        flags.append("price_missing")
    sh = fin.get("shares_outstanding")
    sf = split_factor(quote, fy_end)
    if sh and sf != 1.0:
        sh = sh * sf
        m["split_adjustment"] = sf
        flags.append("shares_split_adjusted")
    if m["price"] is not None and sh:
        m["market_cap"] = m["price"] * sh
    if m["market_cap"] is not None and fin.get("total_debt") is not None and fin.get("cash") is not None:
        m["enterprise_value"] = (m["market_cap"] + fin["total_debt"]
                                 + (fin.get("non_controlling_interests") or 0)
                                 + (preferred or 0) - fin["cash"])
    elif m["market_cap"] is not None:
        flags.append("ev_missing")
    ev, mc = m["enterprise_value"], m["market_cap"]
    mult = {
        "ev_sales": ratio(ev, fin.get("revenue")),
        "ev_ebitda": ratio(ev, fin.get("ebitda")),
        "pe": ratio(mc, fin.get("net_income")),
        "pb": ratio(mc, fin.get("total_equity")),
    }
    for k, v in mult.items():
        if v is not None:
            mult[k] = round(v, 4)
    # sanity checks: numbers this far out usually mean a mapping problem
    if mult["ev_ebitda"] is not None and mult["ev_ebitda"] > 60:
        flags.append("ev_ebitda_outlier")
    if mult["ev_sales"] is not None and mult["ev_sales"] > 20:
        flags.append("ev_sales_outlier")
    if ev is not None and ev <= 0:
        flags.append("ev_non_positive")
    return m, mult, flags


def build_company(code: str, meta: dict, sector: str, filing: fs.Filing | None,
                  quote: dict | None, cfg: dict, searched: bool = True) -> dict:
    """One company's record. Pure: facts and quote in, numbers out."""
    rec: dict[str, Any] = {
        "code": code, "name_en": meta["name_en"], "name_ja": meta["name_ja"], "sector": sector,
        "edinet_code": None, "doc_id": None, "filing_date": None, "fiscal_year_end": None,
        "accounting": None, "units": "JPY",
        "financials": {k: None for k in FIN_KEYS},
        "market": {"price": None, "price_date": None, "high_52w": None, "low_52w": None,
                   "market_cap": None, "enterprise_value": None},
        "multiples": {"ev_sales": None, "ev_ebitda": None, "pe": None, "pb": None},
        "flags": [], "provenance": {},
        "status": "not_fetched",
        "bridge": None, "captive_finance": None, "one_offs": None, "per_share": None, "prior_year": None,
    }
    if filing:
        src = filing.meta
        rec.update(edinet_code=src.get("edinet_code"), doc_id=src["doc_id"],
                   filing_date=src["filing_date"], fiscal_year_end=src.get("period_end"))
        if src.get("doc_type") == ed.ANNUAL_REPORT_AMENDED:
            rec["flags"].append("amendment_used")
        try:
            parsed = ps.parse_facts(filing.facts, cfg, code, filing.complete)
            rec["accounting"] = parsed.accounting
            rec["fiscal_year_end"] = parsed.fiscal_year_end or rec["fiscal_year_end"]
            rec["financials"] = parsed.financials
            rec["provenance"] = parsed.provenance
            rec["flags"] += parsed.flags
            for k in ("bridge", "captive_finance", "one_offs", "per_share", "prior_year"):
                rec[k] = getattr(parsed, k)
            rec["sources"] = parsed.sources
        except Exception as e:  # keep going; the company shows as incomplete
            rec["flags"].append("parse_failed")
            print(f"  ! {code}: {type(e).__name__}: {e}", file=sys.stderr)
    elif not searched:  # new in universe.json: nothing is known, so nothing else to say
        rec["flags"].append("not_fetched")
        return rec
    else:
        rec["flags"].append("filing_not_found")
    rec["market"], rec["multiples"], mflags = compute_market(
        rec["financials"], quote, rec.get("fiscal_year_end"), (rec["bridge"] or {}).get("preferred_equity"))
    rec["flags"] += mflags
    fin = rec["financials"]
    if fin.get("revenue") and fin["revenue"] > 1e12 and not fin.get("total_debt"):
        rec["flags"].append("debt_zero_for_large_company")
    if filing:
        complete = rec["market"]["price"] is not None and all(fin[k] is not None for k in CORE_KEYS)
        rec["status"] = "ok" if complete else "partial"
    return rec


def assemble(universe: dict, store: fs.FactStore, quotes: dict, cfg: dict, searched: set[str]) -> dict:
    """comps.json as a function of the committed files, nothing else. Each
    record still carries its `sources`; `render` moves them to a file of their own."""
    companies = {}
    for sector, sec in universe["sectors"].items():
        for code, meta in sec["companies"].items():
            companies[code] = build_company(code, meta, sector, store.get(code),
                                            quotes["quotes"].get(code), cfg, code in searched)
    providers = sorted({q["provider"] for c, q in quotes["quotes"].items()
                        if c in companies and q.get("provider")}) or ["unavailable"]
    return {
        "generated_at": quotes["generated_at"],
        "source_note": "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan. "
                       f"Prices: {', '.join(providers)}",
        "currency": "JPY",
        "schema_version": SCHEMA_VERSION,
        "companies": companies,
    }


def fmt(v: float | None) -> str:
    if v is None:
        return "—"
    if abs(v) >= 1e12:
        return f"{v / 1e12:.2f}tn"
    if abs(v) >= 1e9:
        return f"{v / 1e9:.1f}bn"
    return f"{v:,.0f}"


def report(companies: dict) -> str:
    lines = []
    for code, c in companies.items():
        lines.append(f"\n{code} {c['name_en']} [{c.get('accounting') or '?'}] doc={c.get('doc_id')} "
                     f"fy={c.get('fiscal_year_end')}")
        for k in FIN_KEYS:
            el = c["provenance"].get(k, "")
            lines.append(f"   {k:26s} {fmt(c['financials'].get(k)):>12s}  {el}")
        mk = c["market"]
        lines.append(f"   price {mk.get('price')} ({mk.get('price_date')}, {mk.get('provider')})  "
                     f"mcap {fmt(mk.get('market_cap'))}  EV {fmt(mk.get('enterprise_value'))}  "
                     f"multiples {c['multiples']}")
        if c["flags"]:
            lines.append(f"   flags: {', '.join(c['flags'])}")
    return "\n".join(lines)


def render(comps: dict) -> dict[str, str]:
    """The files a build publishes, by path under data/. The site loads
    comps.json at once and a company's provenance only when somebody asks."""
    companies, files = {}, {}
    for code, rec in comps["companies"].items():
        rec = dict(rec)
        sources = rec.pop("sources", None)
        companies[code] = rec
        if sources:
            files[f"provenance/{code}.json"] = _dumps({
                "code": code, "doc_id": rec["doc_id"], "filing_date": rec["filing_date"], "sources": sources})
    files["comps.json"] = _dumps({**comps, "companies": companies})
    return files


def _dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=1) + "\n"


def stale_files(files: dict[str, str]) -> list[Path]:
    """Provenance of companies that are no longer built."""
    return [p for p in (DATA / "provenance").glob("*.json") if f"provenance/{p.name}" not in files]


def differences(files: dict[str, str]) -> list[str]:
    """Which committed files a rebuild would change."""
    out = [name for name, text in files.items()
           if not (DATA / name).exists() or (DATA / name).read_text(encoding="utf-8") != text]
    return sorted(out + [f"provenance/{p.name} (left over)" for p in stale_files(files)])


def codes_of(universe: dict) -> list[str]:
    return [c for sec in universe["sectors"].values() for c in sec["companies"]]


def download(client: ed.Edinet, codes: list[str], filings: dict, store: fs.FactStore, now: str) -> list[str]:
    """Bring the fact store up to date. A filing never changes once submitted,
    so only filings we don't hold in full are downloaded. If a download fails,
    the facts we already have stay in use. Returns the codes that failed."""
    failed = []
    for code in codes:
        filing = filings.get(code)
        held = store.manifest.get(code)
        if not filing or (held and held["doc_id"] == filing["doc_id"] and held["scope"] == "full"):
            continue
        try:
            store.put(code, ps.read_zip(client.csv_zip(filing["doc_id"])), filing, now)
            print(f"  {code}: read {filing['doc_id']}")
        except Exception as e:  # one bad filing must not lose the other companies
            failed.append(code)
            print(f"  ! {code}: {ed.redact(str(e), client.key)}", file=sys.stderr)
    return failed


def summary(out: dict, findings: list[gate.Finding], accepted: dict[str, str]) -> dict[str, Any]:
    """What this run found, for data/run.json and for the workflow's page."""
    status: dict[str, list[str]] = {}
    for code, rec in out["companies"].items():
        status.setdefault(rec["status"], []).append(code)
    missing = {code: gaps for code, rec in out["companies"].items() if rec["status"] == "partial"
               and (gaps := [k for k in CORE_KEYS if rec["financials"][k] is None]
                    + (["price"] if rec["market"]["price"] is None else []))}
    return {
        "generated_at": out["generated_at"],
        "companies": {k: status.get(k, []) for k in gate.STATUSES},
        "missing": missing,
        "stops": [f"{f.code}: {f.text}" if f.code else f.text for f in findings if f.level == "stop"],
        "notes": [f"{f.code}: {f.text}" if f.code else f.text for f in findings if f.level == "note"],
        "accepted": accepted,
    }


def to_page(lines: list[str]) -> None:
    """Add to the page GitHub shows for this run. Nothing happens anywhere else."""
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")


def how_to_accept(blocking: list[gate.Finding]) -> list[str]:
    """What a stopped refresh means and what to do, for somebody who has not read gate.py."""
    codes = sorted({f.code for f in blocking if f.code})
    lines = ["**Stopped. Nothing was published, and the site still shows the last good data.**", ""]
    lines += [f"- {f.code}: {f.text}" if f.code else f"- {f.text}" for f in blocking]
    if codes:
        example = "; ".join(f"{c}: your reason" for c in codes)
        lines += ["", "Look the change up in the company's annual report. If it is real, run this workflow again and type "
                  f"this in the *accept* box: `{example}`. If it isn't, the reading is wrong and the mapping needs a fix."]
    if any(not f.code for f in blocking):
        lines += ["", "A problem with the whole file can't be accepted by hand. Often it passes: try again tomorrow."]
    return lines


def publish_summary(run: dict[str, Any], blocking: list[gate.Finding]) -> None:
    """On GitHub, show the run as a short page instead of a log to dig through."""
    lines = [f"## Refresh of {run['generated_at']}", ""]
    if blocking:
        lines += how_to_accept(blocking) + [""]
    lines += [f"- {k}: {len(v)}" + (f" ({', '.join(v)})" if k != "ok" and v else "") for k, v in run["companies"].items()]
    lines += [f"- {code} has no {', '.join(gaps)}" for code, gaps in run["missing"].items()]
    for title in ("stops", "notes"):
        if run[title] and not (title == "stops" and blocking):
            lines += ["", f"### {title.capitalize()}", ""] + [f"- {x}" for x in run[title]]
    if run["accepted"]:
        lines += ["", "### Accepted by hand", ""] + [f"- {c}: {r}" for c, r in run["accepted"].items()]
    to_page(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--skip-scan", action="store_true")
    ap.add_argument("--days", type=int, default=400)
    ap.add_argument("--cache", default=str(ROOT / "cache"))
    ap.add_argument("--from-facts", action="store_true",
                    help="rebuild from data/facts and data/quotes.json, without key or network")
    ap.add_argument("--check", action="store_true",
                    help="with --from-facts: write nothing, exit 1 if data/comps.json differs")
    ap.add_argument("--accept", action="append", default=[], metavar="'CODE: REASON'",
                    help="publish this company's change although the gate stops it")
    args = ap.parse_args(argv)
    try:
        accepted = gate.parse_accept(args.accept)
    except ValueError as e:
        ap.error(str(e))
    if args.check and not args.from_facts:
        ap.error("--check needs --from-facts")

    universe = fs.read_json(DATA / "universe.json")
    codes = codes_of(universe)
    cfg = ps.load_elements()
    store = fs.FactStore(DATA / "facts")

    published = fs.read_json(DATA / "comps.json", {"companies": {}})
    state = fs.read_json(DATA / "filings.json", {})
    failed: list[str] = []
    if args.from_facts:
        quotes = fs.read_json(DATA / "quotes.json")
    else:
        try:
            client = ed.Edinet(cache_dir=args.cache)
            now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
            if not args.skip_scan:
                print(f"scanning EDINET filing lists (up to {args.days} days)…")
                state = ed.scan_filings(client, codes, state, max_days=args.days)
        except ed.EdinetError as e:
            print(f"error: {e}", file=sys.stderr)
            to_page([f"**EDINET did not answer as expected:** {e}"])
            return 2
        print("downloading new filings…")
        failed = download(client, codes, state.get("filings", {}), store, now)
        print("fetching prices…")
        last = fs.read_json(DATA / "quotes.json", {"quotes": {}})["quotes"]
        quotes = {"generated_at": now, "quotes": px.carry_over(px.fetch_all(codes), last, codes, client.today)}

    out = assemble(universe, store, quotes, cfg, ed.searched_codes(state))
    files = render(out)
    if args.check:
        changed = differences(files)
        print("data/comps.json and data/provenance match a rebuild from the committed facts" if not changed else
              f"a rebuild changes {', '.join(changed)}: run `python -m pipeline.build --from-facts`")
        return 1 if changed else 0
    findings = gate.validate(out, codes)
    if not args.from_facts:  # offline, the numbers move because the code did: the diff shows it
        findings += gate.compare(published, out, codes)
        findings += [gate.Finding("note", c, "could not be downloaded, the filing before it stays in use")
                     for c in failed]
        findings += [gate.Finding("note", c, "facts file is larger than expected") for c in store.oversized()]
    run = summary(out, findings, accepted)
    blocking = gate.stops(findings, accepted)
    publish_summary(run, blocking)
    if blocking:
        print("nothing written, the published data stays:", file=sys.stderr)
        for f in blocking:
            print(f"  {f}", file=sys.stderr)
        return 3
    if not args.from_facts:
        fs.write_json(DATA / "run.json", run)
        store.save()
        fs.write_json(DATA / "filings.json", state, indent=2, sort_keys=True)
        fs.write_json(DATA / "quotes.json", quotes)
    for path in stale_files(files):
        path.unlink()
    for name, text in files.items():  # comps.json is the last one, so it never points at missing files
        fs.write_atomic(DATA / name, text)
    companies = out["companies"]
    found = sum(1 for c in companies.values() if c["multiples"]["ev_ebitda"] is not None)
    print(f"wrote data/comps.json: {len(companies)} companies, {found} with EV/EBITDA")
    if args.report:
        print(report(companies))
    return 0


if __name__ == "__main__":
    sys.exit(main())
