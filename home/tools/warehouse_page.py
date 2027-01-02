"""Write home/warehouse/data/: the tables a visitor can look into and ask, taken from the warehouse and from nowhere else.

    cd tokyo-comps && python3 -m warehouse.build --out cache/warehouse     first, once
    python3 home/tools/warehouse_page.py                                       write the files
    python3 home/tools/warehouse_page.py --check                               fail if they are not what this script writes

`--warehouse DIR` names another warehouse. index.json holds the SHA-256 of the committed files the warehouse was built from. While they are
unchanged --check demands the same bytes; once a newer census or newer reports are in the repository it only says that the page is older.

companies  every filer of the census: names, codes and the census's own counts. The only file in which a sealed company may stand
reports    one row per report of the companies that are not sealed
years      one row per company and fiscal year, as the newest report states it, with that report beside every figure
periods    the same for the first quarter, the half, three quarters and the year, each counted from the start of the year
emissions  one row per company and fiscal year: the tonnes it reported to the environment ministry, with the ministry's file and the row in it

A group whose gates do not all hold (data/market/<group>/quality.json) is `unchecked`: its reports are listed as held, and no figure of theirs is written.

A column is a list. One that repeats itself is {"of": the different values, "at": which}. What can be worked out from other columns is not stored
twice: most figures of a row come from one report ("doc"), operating income and the first figures from another ("doc own"), since the five-year
table of a later report lacks it. So "doc sales" is {"of": "doc", "where": "sales", "but": [rows, reports]}: where sales has a figure, the report
of that row, except in the rows listed; and operating_margin is {"of": "operating_income", "by": "sales", "but": [rows, values]}. A table is cut into parts by company
(number of the EDINET code modulo the number of parts), so that one company needs one part and a question about all needs all of them.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import unicodedata
from pathlib import Path
from typing import Any

HOME = Path(__file__).resolve().parents[1]
COMPS = HOME.parent / "tokyo-comps"
OUT = HOME / "warehouse" / "data"
PART = 6000          # rows of a table per file, about
INPUTS = ["market/census/filers.csv", "market/census/reports.csv.gz", "market/industries.csv", "history/facts.csv", "inyear/facts.csv", "live/history/filings.json", "live/inyear/filings.json", "emissions/emission.csv.gz"]
MONEY = {"revenue": "sales", "operating_income": "operating_income", "ordinary_income": "ordinary_income", "pretax_income": "pretax_income", "net_income": "net_income"}
YEARS = {**MONEY, "total_assets": "total_assets", "net_assets": "net_assets", "equity": "equity", "op_cash_flow": "operating_cash_flow", "operating_margin": "operating_margin",
         "equity_ratio": "equity_ratio", "roe": "roe", "eps": "eps", "bps": "bps", "employees": "employees"}
PERIODS = {**MONEY, "operating_margin": "operating_margin"}
EMPTY = ("edinet", "year", "tonnes", "file", "row")      # emissions, before their workflow has run
FIRST = ("sales", "operating_income")    # beside these the figure of the first report that stated it
KINDS = {"annual": "annual", "half": "half-year", "other_quarters": "quarter", "quarter_unknown": "quarter", "amendments": "amendment"}
# the exchange's own English names of its 33 industries, and EDINET's word for filers from abroad
INDUSTRIES = {
    "水産・農林業": "Fishery, Agriculture & Forestry", "鉱業": "Mining", "建設業": "Construction", "食料品": "Foods", "繊維製品": "Textiles & Apparels", "パルプ・紙": "Pulp & Paper",
    "化学": "Chemicals", "医薬品": "Pharmaceutical", "石油・石炭製品": "Oil & Coal Products", "ゴム製品": "Rubber Products", "ガラス・土石製品": "Glass & Ceramics Products",
    "鉄鋼": "Iron & Steel", "非鉄金属": "Nonferrous Metals", "金属製品": "Metal Products", "機械": "Machinery", "電気機器": "Electric Appliances", "輸送用機器": "Transportation Equipment",
    "精密機器": "Precision Instruments", "その他製品": "Other Products", "電気・ガス業": "Electric Power & Gas", "陸運業": "Land Transportation", "海運業": "Marine Transportation",
    "空運業": "Air Transportation", "倉庫・運輸関連": "Warehousing & Harbor Transportation", "情報・通信業": "Information & Communication", "卸売業": "Wholesale Trade", "小売業": "Retail Trade",
    "銀行業": "Banks", "証券、商品先物取引業": "Securities & Commodity Futures", "保険業": "Insurance", "その他金融業": "Other Financing Business", "不動産業": "Real Estate", "サービス業": "Services",
    "外国法人・組合": "Foreign companies",
}
Row = dict[str, Any]


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fiscal_year(end: str) -> int:
    """The project's rule (ARENA.md, section 3): fiscal year Y ends from April of Y to March of Y + 1."""
    return int(end[:4]) - (int(end[5:7]) < 4)


def number(v: float | None) -> float | int | None:
    return int(v) if v is not None and float(v).is_integer() else v


def packed(values: list[Any]) -> Any:
    """A list, or the different values and which of them stands where, if that is shorter."""
    different = sorted({v for v in values if v is not None}, key=lambda v: (isinstance(v, str), v))
    if not different or isinstance(different[0], bool) or 3 * len(different) > len(values):
        return values
    place = {v: i for i, v in enumerate(different)}
    return {"of": different, "at": [None if v is None else place[v] for v in values]}


def usual(rows: list[Row]) -> dict[str, list[str | None]]:
    """For each row its report for operating income, and the one most of its other figures come from."""
    out: dict[str, list[str | None]] = {"doc": [], "doc own": []}
    for r in rows:
        own = next((r[c] for c in ("doc operating_income", "doc sales_first", "doc operating_income_first") if r[c] is not None), None)
        seen = [v for c, v in r.items() if c.startswith("doc ") and "operating" not in c and not c.endswith("_first") and v is not None]
        out["doc"].append(max(sorted(set(seen)), key=seen.count) if seen else own)
        out["doc own"].append(own)
    return out


def against(column: str, rows: list[Row], reports: dict[str, list[str | None]]) -> Row:
    """A column "doc X" as its differences from one of the two reports of each row, the one with fewer."""
    of = column.removeprefix("doc ")
    values = [r[column] for r in rows]
    if any((r[of] is None) != (v is None) for r, v in zip(rows, values, strict=True)):
        raise SystemExit(f"{column}: a figure without a report, or a report without a figure")
    other = {name: [i for i, (v, u) in enumerate(zip(values, by, strict=True)) if v is not None and v != u] for name, by in reports.items()}
    name = min(other, key=lambda n: len(other[n]))
    return {"of": name, "where": of, "but": [other[name], [values[i] for i in other[name]]]}


def margin(rows: list[Row]) -> Row:
    """operating_margin as its differences from operating income over sales."""
    worked = [r["operating_income"] / r["sales"] if r["operating_income"] is not None and r["sales"] else None for r in rows]
    other = [i for i, (r, w) in enumerate(zip(rows, worked, strict=True)) if number(r["operating_margin"]) != w]
    return {"of": "operating_income", "by": "sales", "but": [other, [rows[i]["operating_margin"] for i in other]]}


def query(con: Any, text: str) -> list[Row]:
    got = con.execute(text)
    names = [d[0] for d in got.description]
    return [dict(zip(names, r, strict=True)) for r in got.fetchall()]


def unchecked(comps: Path = COMPS) -> list[str]:
    """The groups whose figures stay out: every one but the 136, unless its gates are in the repository and all of them hold."""
    def good(group: str) -> bool:
        path = comps / "data" / "market" / group / "quality.json"
        return path.is_file() and json.loads(path.read_text(encoding="utf-8"))["holds"] is True
    return [g for g in ("reader", "workshop", "sealed") if not good(g) or g == "sealed"]


def companies(con: Any, closed: list[str]) -> list[Row]:
    former: dict[str, list[str]] = {}
    for r in query(con, "select edinet_code, name_ja from company_name group by all order by edinet_code, max(valid_from) desc, name_ja"):
        former.setdefault(r["edinet_code"], []).append(r["name_ja"])
    out = []
    for r in query(con, """select edinet_code, code, name_ja, name_en, industry, grp, n_annual, n_half, n_quarter + n_unknown as n_quarter, n_amendments, n_held,
                                  cast(first_filed as varchar) as first_filed, cast(last_filed as varchar) as last_filed from company order by edinet_code"""):
        if r["industry"] and r["industry"] not in INDUSTRIES:
            raise SystemExit(f"no English name for the industry {r['industry']}")
        if r["grp"] == "sealed" and r["n_held"]:
            raise SystemExit(f"{r['edinet_code']} is sealed and has reports here")
        plain = {unicodedata.normalize("NFKC", r["name_ja"]).replace(" ", "")}
        was = [n for n in former.get(r["edinet_code"], []) if (p := unicodedata.normalize("NFKC", n).replace(" ", "")) not in plain and not plain.add(p)]  # type: ignore[func-returns-value]
        out.append({"edinet": r["edinet_code"], "code": None if r["code"] == "0000" else r["code"], "name": r["name_ja"], "name_en": r["name_en"] or None, "other_names": " / ".join(was) or None,
                    "industry": INDUSTRIES.get(r["industry"]), "industry_ja": r["industry"], "state": "sealed" if r["grp"] == "sealed" else "not held" if not r["n_held"] else "unchecked" if r["grp"] in closed else "held",
                    "annual": r["n_annual"], "half_year": r["n_half"], "quarter": r["n_quarter"], "amendment": r["n_amendments"], "held": r["n_held"],
                    "first_filed": r["first_filed"], "last_filed": r["last_filed"]})
    return out


def month_number(day: str) -> int:
    return 12 * int(day[:4]) + int(day[5:7])


def reports(con: Any) -> list[Row]:
    """year_end is the end of the fiscal year a report belongs to: its own for an annual report, else the company's next year end within twelve months,
    else, for the year in progress, twelve months after the last one; for a correction without a period, that of the report it corrects. Empty where
    that gives nothing."""
    rows = query(con, """select edinet_code as edinet, doc_id as doc, kind, doc_type, cast(listed_on as varchar) as filed, cast(period_end as varchar) as period_end, status = 'held' as held, parent_doc_id as corrects
                         from report where grp <> 'sealed' order by edinet_code, listed_on, doc_id""")
    ends: dict[str, list[str]] = {}
    for r in rows:
        if r["kind"] == "annual" and r["period_end"]:
            ends.setdefault(r["edinet"], []).append(r["period_end"])
    known: dict[str, str | None] = {}
    for r in rows:
        own, day = sorted(set(ends.get(r["edinet"], []))), r["period_end"]
        end = None
        if day:
            end = next((e for e in own if e >= day), None)
            if end and month_number(end) - month_number(day) > 12:
                end = None
            if not end and own and own[-1] < day and month_number(day) - month_number(own[-1]) <= 12:
                later = str(int(own[-1][:4]) + 1) + own[-1][4:]
                end = later.replace("-02-29", "-02-28") if later >= day else None
        known[r["doc"]] = end = end or known.get(r["corrects"] or "")      # a report is listed before its correction
        r["year_end"], r["kind"], kind = end, KINDS[r["kind"]], r.pop("doc_type")
        del r["corrects"]
        if (r["kind"] == "annual") != (kind == "120"):
            raise SystemExit(f"{r['doc']}: document type {kind} is counted as {r['kind']}")
    return rows


def figures(con: Any, table: str, metrics: dict[str, str], closed: list[str] | None = None) -> list[Row]:
    """One row per company and year (and period): the figure the newest report states, that report, and the element it stands under. Group figures; the
    company's own only where it has never reported group figures of that kind, as in data/history/panel.csv, and nothing else of the group for that year:
    a bank's holding company states the sales of its own, some fees, and for the group none."""
    key = ("edinet_code", "fiscal_year_end") + (("period",) if table == "in_year" else ())
    where = '"primary" = 1' + (" and basis = 'ytd'" if table == "in_year" else "")
    names = ", ".join(f"'{m}'" for m in metrics)
    if closed:
        where += f""" and edinet_code not in (select edinet_code from company where grp in ({', '.join(f"'{g}'" for g in closed)}))"""
    rows = query(con, f"""
        with own as (select * from "{table}" where {where} and metric in ({names})),
             grouped as (select distinct edinet_code, metric from own where scope = 'consolidated'),
             of_group as (select distinct edinet_code, fiscal_year_end from own where scope = 'consolidated'),
             used as (select own.* from own left join grouped g on g.edinet_code = own.edinet_code and g.metric = own.metric
                      left join of_group y on y.edinet_code = own.edinet_code and y.fiscal_year_end = own.fiscal_year_end
                      where own.scope = 'consolidated' or (g.metric is null and y.edinet_code is null))
        select edinet_code, cast(fiscal_year_end as varchar) as fiscal_year_end, {'period, cast(period_end as varchar) as period_end, months,' if table == 'in_year' else 'period_months as months,'}
               metric, value, scope, standard, doc_id, element, cast(filed_on as varchar) as filed_on, known_to is null as newest
        from used order by edinet_code, used.fiscal_year_end, known_from, row_no""")
    out: dict[tuple[str, ...], Row] = {}
    for r in rows:
        name = metrics[r["metric"]]
        o = out.setdefault(tuple(r[k] for k in key), {"docs": {}, "elements": {}, "first": {}})
        if name in FIRST:
            o["first"].setdefault(name, r)
        if not r["newest"]:
            continue
        if name in o:
            raise SystemExit(f"{r['edinet_code']} {r['fiscal_year_end']} {name}: two figures that both speak")
        o[name], o["docs"][name], o["elements"][name] = number(r["value"]), r["doc_id"], r["element"]
        if r["months"]:
            o["months"] = r["months"]
        if name == "sales" or "standard" not in o:
            o["standard"], o["group_figures"] = r["standard"], r["scope"] == "consolidated"
    done = []
    for k, o in sorted(out.items()):
        row = {"edinet": k[0], "year": fiscal_year(k[1]), "year_end": k[1], **({"period": k[2]} if table == "in_year" else {}), "months": o.get("months"), "standard": o.get("standard"), "group_figures": o.get("group_figures"),
               **{c: o.get(c) for c in metrics.values()}, **{f"{c}_first": number(o["first"][c]["value"]) if c in o["first"] else None for c in FIRST}}
        for c in metrics.values():
            row[f"doc {c}"], row[f"element {c}"] = o["docs"].get(c), o["elements"].get(c)
        for c in FIRST:
            row[f"doc {c}_first"] = o["first"][c]["doc_id"] if c in o["first"] else None
        done.append(row)
    return done


def emissions(con: Any, closed: list[str]) -> list[Row]:
    """What a company reported to the environment ministry: one legal entity, April to March, before credits. Only figures the ministry prints."""
    rows = query(con, """select edinet_code as edinet, fiscal_year as year, t_co2e as tonnes, source_file as file, source_row as row from emission
                         where scope = 'total' and basis = 'basic' and state = 'stated' order by edinet_code, fiscal_year""")
    if len({(r["edinet"], r["year"]) for r in rows}) != len(rows):
        raise SystemExit("emissions: two figures of one company and year")
    shut = {r["edinet_code"] for r in query(con, "select edinet_code, grp from company") if r["grp"] in {"sealed", *closed}}
    return [{**r, "tonnes": number(r["tonnes"])} for r in rows if r["edinet"] not in shut]


def write(name: str, rows: list[Row], files: dict[str, bytes]) -> Row:
    parts = max(1, round(len(rows) / PART)) if name != "companies" else 1
    out: list[list[Row]] = [[] for _ in range(parts)]
    for r in rows:
        out[int(r["edinet"][1:]) % parts].append(r)
    listed = []
    for i, part in enumerate(out):
        reports = usual(part) if name in ("years", "periods") else {}
        columns = {c: against(c, part, reports) if reports and c.startswith("doc ") else margin(part) if c == "operating_margin" else packed([r[c] for r in part]) for c in (rows[0] if rows else EMPTY)}
        body = json.dumps({**reports, **columns}, ensure_ascii=False, separators=(",", ":")).encode()
        files[f"{name}-{i:02d}.json"] = body
        listed.append({"file": f"{name}-{i:02d}.json", "rows": len(part), "bytes": len(body), "sha256": sha(body)})
    return {"rows": len(rows), "parts": listed}


def build(warehouse: Path) -> dict[str, bytes]:
    sys.path.insert(0, str(COMPS))
    from warehouse import tables
    con = tables.connect(warehouse)
    files: dict[str, bytes] = {}
    closed = unchecked()
    who = companies(con, closed)
    data = {"companies": who, "reports": reports(con), "years": figures(con, "annual", YEARS, closed), "periods": figures(con, "in_year", PERIODS, closed),
            "emissions": emissions(con, closed)}
    sealed = {c["edinet"] for c in who if c["state"] == "sealed"}
    for name, rows in data.items():
        if name != "companies" and (seen := sealed & {r["edinet"] for r in rows}):
            raise SystemExit(f"{name}: {len(seen)} sealed companies")
    census = json.loads((COMPS / "data" / "market" / "census" / "census.json").read_text(encoding="utf-8"))
    index = {"schema": "scott-summers/warehouse-page@2", "source": "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan (PDL 1.0). Processed by this project.",
             "source_emissions": "出典：環境省 温室効果ガス排出量 算定・報告・公表制度 / Source: Ministry of the Environment, Japan (PDL 1.0). Processed by this project.",
             "census": {k: census[k] for k in ("first_day", "last_day", "reports")}, "inputs": inputs(), "emissions_to": max((r["year"] for r in data["emissions"]), default=None), "tables": {name: write(name, rows, files) for name, rows in data.items()}}
    files["index.json"] = (json.dumps(index, ensure_ascii=False, indent=1) + "\n").encode()
    return files


def inputs(comps: Path = COMPS) -> dict[str, str]:
    more = sorted(str(p.relative_to(comps / "data")) for name in ("manifest", "quality") for p in (comps / "data" / "market").glob(f"*/{name}.json"))
    return {name: sha(path.read_bytes()) for name in [*INPUTS, *more] if (path := comps / "data" / name).is_file() or name != "emissions/emission.csv.gz"}      # the emissions come by a workflow of their own


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--warehouse", type=Path, default=COMPS / "cache" / "warehouse")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.check and (made := json.loads((OUT / "index.json").read_text(encoding="utf-8"))["inputs"]) != (now := inputs()):
        print("the page is older than " + ", ".join(sorted(k for k in now if made.get(k) != now[k])) + ": build the warehouse and run this script again")
        return 0
    files, there = build(args.warehouse), {p.name for p in OUT.glob("*.json")}
    if args.check:
        if wrong := sorted((there ^ set(files)) | {n for n in there & set(files) if (OUT / n).read_bytes() != files[n]}):
            print("not what home/tools/warehouse_page.py writes: " + ", ".join(wrong), file=sys.stderr)
            return 1
        print(f"{len(files)} files are what the warehouse gives")
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name in there - set(files):
        (OUT / name).unlink()
    for name, body in files.items():
        (OUT / name).write_bytes(body)
    print(f"{len(files)} files, {sum(map(len, files.values())):,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
