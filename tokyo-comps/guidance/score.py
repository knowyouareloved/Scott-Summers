"""Scores the second lock: the companies' own numbers against the plain sum and the locked models (docs/GUIDANCE.md, Part I).

    python -m guidance.score            # -> guidance/record/live/results.json; its last line is for people
    python -m guidance.score --check    # exit 1 unless the committed file is what the committed data give

Outcomes, their closing day and the reasons for leaving a company-year out are the arena's, by the arena's own function. No clock is read. Before the
year is closed only the number of outcomes is given: the companies that report first are not a sample, and a running score would be read as a result.
Without a lock it says so and stops.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import numpy as np

from arena import locking as arena, score as arena_score
from arena.locking import LockError

from . import compare, config, locking

LIVE = locking.RECORD / "live"
WORDS = {compare.CLOSER: "the first side was closer in this fiscal year", compare.OTHER: "the second side was closer in this fiscal year",
         compare.CANNOT_TELL: "this year cannot tell them apart", compare.TOO_FEW: "too few outcomes for a verdict"}


def _round(values: Mapping[str, Any]) -> dict[str, Any]:
    return {k: round(v, 6) if isinstance(v, float) else v for k, v in values.items()}


def score(lock: locking.Lock, arena_lock: arena.Lock, outcomes: Sequence[arena_score.Outcome], industry: Callable[[str], str], closed: bool) -> dict[str, Any]:
    models = {(r["entrant"], r["code"], r["target"]): r for r in arena_lock.rows}
    inside = {(c["code"], c["target"]) for c in lock.meta["companies"] if c["why_not"] is None}
    truth = {(o.company["code"], o.target): o.value for o in outcomes if o.status == arena_score.SCORED and o.value is not None}
    left = [{"code": o.company["code"], "target": o.target, "reason": o.reason} for o in outcomes
            if o.status == arena_score.LEFT_OUT and (o.company["code"], o.target) in inside]

    def point(entrant: str, code: str, target: str) -> float:
        return lock.points[entrant, code, target] if entrant in (config.COMPANY, config.HALF) else float(models[entrant, code, target]["q"][locking.MIDDLE])

    def compared(target: str, a: str, b: str) -> dict[str, Any]:
        codes = sorted(code for code, t in inside if t == target and (code, t) in truth)
        row: dict[str, Any] = {"target": target, "a": a, "b": b, "locked": sum(t == target for _, t in inside), "scored": len(codes)}
        if not closed or len(codes) < 3 or len({industry(c) for c in codes}) < 2:
            return row
        y = np.array([arena_score.scaled(float(truth[c, target]), target, models[config.PARTNER[target], c, target]["scale"]) for c in codes])
        r = compare.one_year(compare.miss(np.array([point(a, c, target) for c in codes]), y), compare.miss(np.array([point(b, c, target) for c in codes]), y),
                             [industry(c) for c in codes])
        return {**row, **_round(asdict(r))}

    def weight(target: str) -> dict[str, Any] | None:
        partner = config.PARTNER[target]
        codes = sorted(code for code, t in inside if t == target and (code, t) in truth)
        if not closed or len(codes) < config.MIN_SCORED:
            return None
        rows = [models[partner, c, target] for c in codes]
        y = np.array([arena_score.scaled(float(truth[c, target]), target, r["scale"]) for c, r in zip(codes, rows)])
        w = compare.weight_of_model(y, np.array([point(config.COMPANY, c, target) for c in codes]), np.array([r["q"][locking.MIDDLE] for r in rows]),
                                    np.array([r["q"][17] - r["q"][1] for r in rows]), [industry(c) for c in codes])
        return {"model": partner, **_round(asdict(w))}

    def plain_sum(target: str) -> dict[str, Any]:
        """How far the plain sum missed for the companies in this record, and for the rest of the arena's evidence (section 2: who is missing is not chance)."""
        out = {}
        arenas = {c["code"] for c in arena_lock.meta["companies"] if c["set"] == "evidence" and c[target] is not None}
        ours = {code for code, t in inside if t == target}
        for name, group in (("counted", ours), ("not_counted", arenas - ours)):
            codes = sorted(c for c in group if (c, target) in truth)
            miss = [abs(point("rest", c, target) - arena_score.scaled(float(truth[c, target]), target, models["rest", c, target]["scale"])) for c in codes]
            out[name] = {"n": len(codes), "mean_miss": round(float(np.mean(miss)), 6) if miss else None, "median_miss": round(float(np.median(miss)), 6) if miss else None}
        return out

    claims: list[dict[str, Any]] = []
    for c in lock.meta["claims"]:
        row = {"id": c["id"], "after": c["after"], **compared(c["target"], c["a"], c["b"])}
        opened = c["after"] is None or any(d["id"] == c["after"] and d["verdict"] == compare.CLOSER for d in claims)
        if not row["scored"]:
            row["verdict"] = "no_outcome"
        elif not closed:
            row["verdict"] = "open"
        elif "mean_z" not in row:
            row["verdict"] = compare.TOO_FEW
        else:
            found = compare.verdict(compare.OneYear(**{k: row[k] for k in compare.OneYear.__dataclass_fields__}))
            row["verdict"] = found if opened else "not_opened"
            row["evidence_as_a_rule"] = [round(v, 3) for v in compare.over_years([row["mean_z"]])] if row["n"] >= config.MIN_SCORED else None
        claims.append(row)
    reasons: dict[str, dict[str, int]] = {}
    for company in lock.meta["companies"]:
        if company["why_not"]:
            by = reasons.setdefault(company["target"], {})
            by[company["why_not"]] = by.get(company["why_not"], 0) + 1
    return {"schema": "tokyo-comps/guidance-results@1", "rehearsal": lock.meta["rehearsal"], "fiscal_year": lock.meta["fiscal_year"], "locked_on": lock.meta["locked_on"],
            "closes": lock.meta["closes"], "closed": closed, "claims": claims, "shown_without_a_claim": [compared(*s) for s in lock.meta["shown"]],
            "weight_of_the_model": {t: weight(t) for t in ("R", "O")}, "plain_sum": {t: plain_sum(t) for t in ("R", "O")} if closed else None, "outside_the_evidence": reasons, "left_out": left}


def sentence(result: Mapping[str, Any]) -> str:
    c = result["claims"][0]
    head = "REHEARSAL. " if result["rehearsal"] else ""
    if c["verdict"] in ("no_outcome", "open"):
        return f"{head}Fiscal {result['fiscal_year']}: {c['scored']} of {c['locked']} outcomes; nothing is compared before the year closes on {result['closes']}."
    if "mean_z" not in c:
        return f"{head}Fiscal {result['fiscal_year']}: {WORDS[compare.TOO_FEW]}."
    return (f"{head}Fiscal {result['fiscal_year']}, revenue: the company's own number was closer than the plain sum for {c['a_closer']} of {c['n']}; mean z {c['mean_z']:.3f} "
            f"({c['low']:.3f} to {c['high']:.3f}): {WORDS[c['verdict']]}. One year says nothing about a rule.")


def now(folder: Path) -> str:
    lock, arena_lock = locking.read(folder), arena.read(arena.RECORD / folder.name)
    fatal, repaired = locking.moved(lock, arena_lock)
    if fatal:
        raise LockError("refused: changed since the lock: " + ", ".join(fatal))
    panel, read_until = arena_score.whole_panel(), arena_score.read_until()
    outcomes = [arena_score.outcome(panel, c, t, arena_lock.closes, read_until) for c in arena_lock.meta["companies"] for t in arena.TARGETS if c[t] is not None]
    result = score(lock, arena_lock, outcomes, panel.sector_of, read_until > dt.date.fromisoformat(lock.meta["closes"]))
    result.update(read_until=read_until.isoformat(), program_differs_from_lock=repaired)
    result["sentence"] = sentence(result)
    return json.dumps(result, ensure_ascii=False, indent=1) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    folders = sorted(p for p in locking.RECORD.glob("20[0-9][0-9]") if p.is_dir())
    if not folders:
        print("No lock yet: the companies' own numbers are not on the record, and nothing is scored.")
        return 0
    text, path = now(folders[-1]), LIVE / "results.json"
    if args.check:
        same = path.exists() and path.read_text(encoding="utf-8") == text
        print("the committed file is what the data give" if same else "differs: results.json", file=sys.stderr)
        return 0 if same else 1
    LIVE.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    print(json.loads(text)["sentence"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
