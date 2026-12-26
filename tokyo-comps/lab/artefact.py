"""data/forecasts.json: what the pages read (schema "tokyo-comps/forecasts@1").

Per company: the forecast made on the day of its newest annual report, by the method that
ships (lab/report.py decides which: the simple rule chosen on the record so far, unless the
pooled model earned its place), as seven quantiles per horizon (each horizon with the `method` that made it: the simple rule is
chosen per horizon, and a target's own `method` is that of its first), in the units a reader thinks in:

    revenue            yen: the revenue just reported (five-year table) x exp(growth quantile)
    operating_margin   a fraction
    operating_income   yen: the revenue just reported (statements) x the profit-ratio quantile

and beside them the record of ranges made the same way (how many of how many landed inside,
over how many companies and years), because a range without its record is not shown. Where
there is no forecast the file says why, from a short closed list (REASONS).

The reported years shown next to a forecast come from the pipeline's panel.csv (today's
figures, with document and element for every number). That view is for display only; no
forecast and no score is computed from it.
"""
from __future__ import annotations

import csv
import datetime as dt
import math
from pathlib import Path
from typing import Any

import pandas as pd

from . import config
from .backtest import QCOLS
from .facts import Facts, cohort_of

SCHEMA = "tokyo-comps/forecasts@1"
TARGETS = {"G": "revenue", "M": "operating_margin", "P": "operating_income"}
SHOWN = ("q05", "q10", "q25", "q50", "q75", "q90", "q95")
REASONS = {
    "short_history": "fewer than three usable years of this figure had been filed",
    "no_base_year": "the year just reported has no usable figure to start from",
    "no_operating_income": "the company reports no operating income",
    "no_range": "too few earlier forecasts to build a range from",
    "stale": "the newest report in the panel is older than the newest fiscal year by more than a year",
}
METHODS = {
    "rw": ("No change", "前年並み", "Sales stay where they are; the margin stays where it is.",
           "売上高は前年と同じ、利益率も前年と同じと置く方法です。"),
    "last": ("Last change again", "前年の変化を繰り返す", "Last year's growth, or last year's change in margin, happens again.",
             "前年の伸び（または利益率の変化）がもう一度起きると置く方法です。"),
    "own": ("The company's own average", "自社の平均", "The company's average growth, or average margin, over the years on file.",
            "提出済みの年度の、その会社自身の平均成長率（または平均利益率）です。"),
    "sector": ("The sector's average", "業種の平均", "The sector's average growth; for margin, last year's margin plus the sector's average change.",
               "業種の平均成長率です。利益率は前年の値に業種の平均的な変化を足します。"),
    "pool": ("Company level pooled to its sector", "業種に寄せた会社ごとの水準",
             "A level per company, pulled towards its sector where the company's own years are few, and a fade towards it.",
             "会社ごとの水準を、年数が少ないほど業種の水準に寄せて推定し、そこへ戻る速さを加えた方法です。"),
}


def relabel(forecasts: dict[str, Any], table: pd.DataFrame) -> dict[str, Any]:
    """A copy of a forecast file in which every horizon names the rule that made it, read from the fold table.

    For a run written before steps carried a `method` (the first real run, lab/out/real, which is never rewritten):
    its file gave a target the rule of its LAST horizon. No number changes here, only the names."""
    label = {name: target for target, name in TARGETS.items()}
    rows = table[table.method != ""]
    made = {(r.code, r.base_year_end, r.target, int(r.h), r.method): (r.chosen if isinstance(r.chosen, str) and r.chosen else r.method)
            for r in rows[["code", "base_year_end", "target", "h", "method", "chosen"]].itertuples()}
    companies: dict[str, Any] = {}
    for code, company in forecasts["companies"].items():
        targets = {}
        for name, forecast in company["forecasts"].items():
            if forecast["status"] != "ok":
                targets[name] = forecast
                continue
            shipped = forecasts["record"]["all"][name]
            steps = [{**step, "method": made[(code, company["base_fy"], label[name], step["h"], shipped[str(step["h"])]["method"])]}
                     for step in forecast["horizons"]]
            targets[name] = {**forecast, "method": steps[0]["method"], "horizons": steps}
        companies[code] = {**company, "forecasts": targets}
    return {**forecasts, "companies": companies}


def with_every_name(forecasts: dict[str, Any]) -> dict[str, Any]:
    """A copy whose `methods` has words for every rule a horizon names. `build` lists the rule of each target's first
    horizon only, and its output is compared byte for byte, so what it leaves out is added where the page's file is written."""
    used = {step["method"] for company in forecasts["companies"].values() for forecast in company["forecasts"].values()
            if forecast["status"] == "ok" for step in forecast["horizons"] if "method" in step}
    more = {name: dict(zip(("name_en", "name_ja", "note_en", "note_ja"), METHODS[name])) | {"kept": False}
            for name in sorted(used - set(forecasts["methods"]))}
    return {**forecasts, "methods": {**forecasts["methods"], **more}}


def _later(year_end: dt.date, years: int) -> str:
    following = dt.date(year_end.year + years + (year_end.month == 12), year_end.month % 12 + 1, 1)
    return (following - dt.timedelta(days=1)).isoformat()


def history(directory: Path) -> dict[str, list[dict[str, Any]]]:
    """Reported years per company from panel.csv, for the page's plots: today's figures with their sources."""
    by_code: dict[str, dict[str, dict[str, Any]]] = {}
    path = directory / "panel.csv"
    if not path.exists():
        return {}
    with open(path, encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["metric"] not in ("revenue", "operating_income", "operating_margin") or row["value"] == "":
                continue
            year = by_code.setdefault(row["code"], {}).setdefault(row["fiscal_year_end"], {"fy_end": row["fiscal_year_end"], "element": {}})
            year[row["metric"]] = float(row["value"])
            if row["metric"] != "operating_margin":
                year["element"][row["metric"]] = row["element"]
            if row["metric"] == "revenue":
                year.update(standard=row["standard"], doc_id=row["doc_id"], restated=row.get("restated") == "1")
    return {code: [years[end] for end in sorted(years) if "revenue" in years[end]] for code, years in by_code.items()}


def build(table: pd.DataFrame, facts: Facts, ships: dict[str, Any], record: dict[str, Any], kept: dict[str, bool],
          panel_directory: Path, hashes: dict[str, str]) -> dict[str, Any]:
    newest = max(cohort_of(end) for code in facts.codes for end in facts.reported_years(code))
    shown_history = history(panel_directory)
    companies: dict[str, Any] = {}
    for code in facts.codes:
        years = facts.reported_years(code)
        if not years:
            continue
        base = years[-1]
        report = facts.first_report(code, base)
        assert report is not None
        mine = table[(table.code == code) & (table.base_year_end == base.isoformat())]
        forecasts: dict[str, Any] = {}
        for target, label in TARGETS.items():
            if cohort_of(base) < newest - 1:
                forecasts[label] = {"status": "none", "reason": "stale"}
                continue
            steps, reason, method = [], "short_history", ""
            for h in config.HORIZONS:
                rows = mine[(mine.target == target) & (mine.h == h)]
                made = rows[rows.method == ships.get(target, {}).get(str(h), {}).get("method", "simple")]
                if not len(rows) or rows.iloc[0].status != "ok" or not len(made):
                    reason = rows.iloc[0].status if len(rows) and rows.iloc[0].status != "ok" else reason
                    break
                row = made.iloc[0]
                if pd.isna(row["q50"]):
                    reason = "no_range"
                    break
                scale = 1.0 if target == "M" else float(row.base_revenue)
                if not math.isfinite(scale):        # the year just reported is not twelve months long
                    reason = "no_base_year"
                    break
                quantiles = {q: float(row[q]) for q in SHOWN}
                if target == "G":
                    quantiles = {q: scale * math.exp(v) for q, v in quantiles.items()}
                elif target == "P":
                    quantiles = {q: scale * v for q, v in quantiles.items()}
                # The simple rule is chosen per horizon, so each step names its own; the target's is that of its first.
                steps.append({"h": h, "fy_end": _later(base, h), "method": row.chosen or row.method, **quantiles})
                method = steps[0]["method"]
            if target != "G" and not facts.margin_history(code):
                reason = "no_operating_income"
            forecasts[label] = {"status": "ok", "method": method, "horizons": steps} if steps else {"status": "none", "reason": reason}
        companies[code] = {"base_fy": base.isoformat(), "as_of": report.filed_on.isoformat(), "doc_id": report.doc_id,
                           "sector": facts.sector_of(code), "history": shown_history.get(code, []), "forecasts": forecasts}
    used = sorted({f["method"] for c in companies.values() for f in c["forecasts"].values() if f["status"] == "ok"}
                  | {r["method"] for group in record.values() for target in group.values() for r in target.values()})
    methods = {}
    for name in used:
        if name == "simple":
            methods[name] = {"name_en": "The simple rule with the best record so far", "name_ja": "これまで最も当たった単純な方法",
                             "note_en": "On each filing day, the one of four simple rules (no change, last change again, own average, "
                                        "sector average) that had scored best on the forecasts whose outcome was known by then.",
                             "note_ja": "提出日ごとに、その時点で結果が分かっていた予測で最も成績の良かった単純な方法（前年並み、前年の変化、"
                                        "自社平均、業種平均）を使います。", "kept": False}
        else:
            name_en, name_ja, note_en, note_ja = METHODS[name]
            methods[name] = {"name_en": name_en, "name_ja": name_ja, "note_en": note_en, "note_ja": note_ja,
                             "kept": bool(kept.get(name, False))}
    return {"schema": SCHEMA, "synthetic": facts.synthetic, "level": 0.8, **hashes, "reasons": REASONS, "methods": methods,
            "companies": companies, "record": record}
