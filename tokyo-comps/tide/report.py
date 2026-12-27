"""tide/out/<run>/tables.md: every number of docs/TIDE.md, Part II, from results.json alone."""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from . import config

LABEL = "WORKSHOP: exploratory. Fiscal 2019 to 2025 had been looked at many times before; seven years are seven totals."
TARGETS = {"R": "Sales", "O": "Operating profit"}
RULE_NAMES = {"sums": "sum of plain sums", "shares": "sum of usual shares", "carried": "growth carried"}


def _pct(value: float | None, digits: int = 1) -> str:
    return "" if value is None or not math.isfinite(value) else f"{100 * value:.{digits}f}"


def _cells(found: dict[str, Any], name: str) -> list[dict[str, Any]]:
    return [year["named"][name] for year in found["years"].values() if name in year["named"]]


def tables(results: dict[str, Any]) -> str:
    lines = ["# The total of all companies, day by day", "", f"*{results['label']}*" + (" **Invented companies: not a finding.**" if results["synthetic"] else ""), "",
             "Everything in percent of the same companies' last year. Written by `python -m tide.study`; the method is `docs/TIDE.md`, Part I.", ""]
    for target in TARGETS:
        found = results["targets"][target]
        years, digits = found["years"], 2 if target == "R" else 1
        lines += [f"# {TARGETS[target]}", "", "## The baskets", "",
                  "| Fiscal year | Companies | Worth equal ones | Last year, trillion yen | What came | Opens | Last report | Restated | Left out (share of sales) |", "|---|---:|---:|---:|---:|---|---|---:|---|"]
        for year, y in years.items():
            gone = "; ".join(f"{int(v['companies'])} {k} ({_pct(v['share_of_sales'])}%)" for k, v in y["left_out"].items()) or "none"
            lines.append(f"| {year} | {y['companies']} | {y['worth']:.0f} | {y['last_total'] / 1e12:.1f} | {_pct(y['truth'], digits)} | {y['opens']} | {y['ends']} | {y['restated']} | {gone} |")
        lines += ["", "## Which way to add up", "", "The rule reads the mean of the yearly ratios. The last two columns, the ratio of the means over years, decide nothing; they were added after the first table.", "",
                  "| Step | Interval score, mean ratio | Lower in years | CRPS, mean ratio | Taken | Ratio by year | Interval score, ratio of means | CRPS, ratio of means |", "|---|---:|---:|---:|---|---|---:|---:|"]
        for step in found["chosen"]["steps"]:
            by = ", ".join(f"{v:.2f}" for v in step["by_year"].values())
            lines.append(f"| `{step['way']}` against `{step['against']}` | {step['interval']:.3f} | {step['better_years']} of {len(years)} | {step['crps']:.3f} | {'yes' if step['taken'] else 'no'} | {by} | "
                         f"{step['of_means']['interval']:.3f} | {step['of_means']['crps']:.3f} |")
        lines += ["", f"Shown: **`{found['chosen']['way']}`**.", "", "## Held, and how wide", "",
                  "Of the years that had opened: in how many the 80% range held the total, and its mean width.", "",
                  "| Day | Halves in, of sales | Years in, of sales | " + " | ".join(f"`{w}`" for w in config.WAYS) + " |", "|---|---:|---:|" + "---|" * len(config.WAYS)]
        for name in config.NAMED:
            cells = _cells(found, name)
            if cells:
                part = [f"{sum(c['ways'][w]['held'] for c in cells)} of {len(cells)}, {_pct(float(np.mean([c['ways'][w]['high'] - c['ways'][w]['low'] for c in cells])), digits)}" for w in config.WAYS]
                lines.append(f"| {name} | {_pct(float(np.mean([c['halves_of_sales'] for c in cells])), 0)}% | {_pct(float(np.mean([c['years_of_sales'] for c in cells])), 0)}% | " + " | ".join(part) + " |")
        for title, get in (("## The miss of the middle", lambda c, k: c["ways"][k]["miss"] if k in config.WAYS else c["rules"][k]["miss"]),
                           ("## The same without the companies whose annual report restates last year", lambda c, k: c["not_restated"][k])):
            who = (*config.WAYS, *config.RULES)
            lines += ["", title, "", "Mean over years.", "", "| Day | " + " | ".join(f"`{w}`" if w in config.WAYS else RULE_NAMES[w] for w in who) + " |", "|---|" + "---:|" * len(who)]
            per_year = {w: [float(np.mean([get(c, w) for c in y["named"].values()])) for y in years.values()] for w in who}
            for name in config.NAMED:
                cells = _cells(found, name)
                if cells:
                    lines.append(f"| {name} | " + " | ".join(_pct(float(np.mean([get(c, w) for c in cells])), 2) for w in who) + " |")
            lines.append("| **Mean of the days, then of the years** | " + " | ".join(f"**{_pct(float(np.mean(per_year[w])), 2)}**" for w in who) + " |")
            for year, *values in zip(years, *(per_year[w] for w in who)):
                lines.append(f"| {year} | " + " | ".join(_pct(v, 2) for v in values) + " |")
        shown = found["chosen"]["way"]
        lines += ["", f"## Whole ranges: `{shown}` against rules with a range from their own past misses", "",
                  "Year-days on which the rule had at least three earlier totals. Mean over days, then over years.", "", "| | Years | CRPS | of the rule's | Held | the rule's held |", "|---|---:|---:|---:|---:|---:|"]
        for rule in config.RULES:
            ours, theirs, held, rules_held = [], [], [], []
            for y in years.values():
                cells = [c for c in y["named"].values() if "range" in c["rules"][rule]]
                if cells:
                    ours.append(float(np.mean([c["ways"][shown]["crps"] for c in cells])))
                    theirs.append(float(np.mean([c["rules"][rule]["range"]["crps"] for c in cells])))
                    held.append(float(np.mean([c["ways"][shown]["held"] for c in cells])))
                    rules_held.append(float(np.mean([c["rules"][rule]["range"]["held"] for c in cells])))
            if ours:
                ratio = float(np.mean(np.array(ours) / np.array(theirs)))
                lines.append(f"| {RULE_NAMES[rule]} | {len(ours)} | {_pct(float(np.mean(ours)), 2)} | {ratio:.2f} (lower in {int(np.sum(np.array(ours) < np.array(theirs)))}) | {_pct(float(np.mean(held)), 0)}% | {_pct(float(np.mean(rules_held)), 0)}% |")
        lines += ["", f"## As good as known: the 80% range never again wider than {_pct(config.NARROW[target], 0)}%", "",
                  "| Fiscal year | " + " | ".join(f"`{w}`: day, years in (of sales), held on later days" for w in config.WAYS) + " |", "|---|" + "---|" * len(config.WAYS)]
        for year, y in years.items():
            part = []
            for w in config.WAYS:
                n = y["narrow_from"][w]
                part.append("never" if n is None else f"{n['day']}, {n['years']} ({_pct(n['years_of_sales'], 0)}%), {_pct(n['days_it_held'], 0)}%")
            lines.append(f"| {year} | " + " | ".join(part) + " |")
        lines += ["", "## Do shared parts describe the companies?", "", "Variogram score within industries, `together` over `apart`: below 1 they do.", "",
                  "| Fiscal year | On the opening day | On 30 November | Learned: news, year / industry / stretch | surprise, year / industry / stretch | resolved by a half year |", "|---|---:|---:|---|---|---:|"]
        ratios: dict[str, list[float]] = {"opening": [], "30 Nov": []}
        for year, y in years.items():
            for when in ratios:
                ratios[when].append(y["variogram"][when]["together"] / y["variogram"][when]["apart"])
            learned = [f"{v['year']:.2f} / {v['industry']:.2f} / {v['stretch']:.2f} ({v['years']} years)" for v in (y["learned"]["news"], y["learned"]["surprise"])]
            lines.append(f"| {year} | {ratios['opening'][-1]:.3f} | {ratios['30 Nov'][-1]:.3f} | " + " | ".join(learned) + f" | {_pct(y['learned']['resolved'], 0)}% |")
        lines.append("| Mean, better in | " + " | ".join(f"{np.mean(v):.3f}, {int(np.sum(np.array(v) < 1))} of {len(v)}" for v in ratios.values()) + " | | | |")
        if "in_progress" in found:
            now = found["in_progress"]
            today = now["today"]
            lines += ["", f"## Fiscal {config.OPEN_YEAR}, as of {now['as_of']}: a nowcast, exploratory, not locked", "",
                      f"{now['companies']} companies, last year {now['last_total'] / 1e12:.1f} trillion yen; {today['halves']} half-year and {today['years']} annual reports in ({_pct(today['years_of_sales'])}% of sales). "
                      f"The way chosen above is `{now['way']}`.", "", "| | Middle | 80% range |", "|---|---:|---|"]
            lines += [f"| `{w}` | {_pct(today[w]['middle'], digits)} | {_pct(today[w]['low'], digits)} to {_pct(today[w]['high'], digits)} |" for w in config.WAYS]
            lines += [f"| {RULE_NAMES[k]} | {_pct(v, digits)} | |" for k, v in today["rules"].items()]
        lines.append("")
    return "\n".join(lines)
