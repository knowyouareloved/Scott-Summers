"""data/QUALITY.md: the result of pipeline/checks.py, written for a reader."""
from __future__ import annotations

ICON = {"ok": "ok", "review": "look closer", "problem": "problem", "not_fetched": "not fetched yet"}


def markdown(q: dict, comps: dict, universe: dict) -> str:
    s = q["summary"]
    names = {c: (m["name_en"], sec["name_en"]) for sec in universe["sectors"].values()
             for c, m in sec["companies"].items()}
    out = [
        "# Is every number right?", "",
        "Written by `python -m pipeline.checks`. Do not edit by hand.", "",
        f"Data of {q.get('comps_generated_at') or 'unknown date'}. {s['checked']} of {s['companies']} companies "
        f"checked against their own annual report: {s['ok']} ok, {s['review']} to look at closer, "
        f"{s['problem']} with a problem. {s['passed']} checks passed, {s['warnings']} gave a warning, "
        f"{s['errors']} an error, {s['skipped']} were not possible because the second figure is not in the "
        "facts we hold.", "",
        "An annual report states most figures twice, in places that are tagged separately. Each check "
        "compares two of those places. A warning asks for an explanation. An error means the number is "
        "probably wrong, or measured on a different definition.", "",
        "## Open points", "",
    ]
    found = False
    for code, c in q["companies"].items():
        bad = [x for x in c["checks"] if x["status"] in ("warn", "error")]
        if not bad:
            continue
        found = True
        out += [f"### {code} {names[code][0]}", ""]
        for x in bad:
            ev = ", ".join(f"`{e.split(':', 1)[-1]}`" for e in x["evidence"][:3] if e)
            out.append(f"- **{x['status']}** {q['definitions'][x['id']]['en']}: {x['en']}"
                       + (f" Evidence: {ev}." if ev else ""))
            if x.get("note"):
                out.append(f"  - Read against the filing ({x['note']['kind'].replace('_', ' ')}): {x['note']['en']}")
        out.append("")
    if not found:
        out += ["None.", ""]
    out += ["## All companies", "", "| Code | Company | Sector | Verdict | Passed | Warnings | Errors | Not possible |",
            "|---|---|---|---|---|---|---|---|"]
    for code, c in q["companies"].items():
        n = {k: sum(x["status"] == k for x in c["checks"]) for k in ("pass", "warn", "error", "skip")}
        out.append(f"| {code} | {names[code][0]} | {names[code][1]} | {ICON[c['verdict']]} | "
                   f"{n['pass']} | {n['warn']} | {n['error']} | {n['skip']} |")
    out += ["", "## The checks", "", "| Check | What must hold |", "|---|---|"]
    out += [f"| `{k}` | {d['en']} |" for k, d in q["definitions"].items()]
    m = q.get("measurement")
    if m:
        out += ["", "## How good are the checks?", "", m["how_en"], "",
                f"**{m['caught']} of {m['planted']} planted mistakes were caught ({m['caught'] / m['planted']:.0%}).** "
                f"Of the {m['material']} that moved a multiple by 5% or more, {m['material_caught']} were caught "
                f"({m['material_caught'] / m['material']:.0%}).", "",
                "| Planted mistake | Planted | Caught | Moved a multiple by 5% or more | Of those, caught |",
                "|---|---|---|---|---|"]
        out += [f"| {t['en']} | {t['planted']} | {t['caught']} | {t['material']} | {t['material_caught']} |"
                for t in m["by_type"].values()]
        v = m.get("first_version")
        if v:
            out += ["", f"Read this as an upper bound. The first version of the checks caught {v['material_caught']} of "
                    f"{v['material']} mistakes that mattered ({v['material_caught'] / v['material']:.0%}); six checks were "
                    "then added for the ones it missed, and the table above is measured on the same mistakes. A kind of "
                    "mistake nobody thought of is in neither number. The largest blind spot is last year's column: "
                    "last year's income is a perfectly consistent number. The parser avoids it by reading only facts "
                    "tagged as the current year."]
        out += ["", m["false_alarms"]["en"]]
        if m.get("missed_material"):
            out += ["", "Material mistakes that got past every check:", ""]
            out += [f"- {x}" for x in m["missed_material"]]
    return "\n".join(out) + "\n"
