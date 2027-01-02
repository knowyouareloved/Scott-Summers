"""The one opening of the sealed companies (docs/UNSEEN.md, section 5): from the sealed files to the printed verdict, in one command, once.

    python -m guidance.opening --hashes                    the lines the protocol has to hold before anything can be opened
    python -m guidance.opening --work DIR --census DIR --manifest FILE [--out DIR]
    python -m guidance.opening --rehearse DIR              the same command on SCALE's invented market, in a repository of its own; no real company

BEFORE the seal is touched it refuses unless
    - docs/UNSEEN.md is committed as it stands and part of origin/main, and names the seal (market/seal.py);
    - every file in NAMED is, byte for byte, the one docs/UNSEEN.md names, the posteriors are those of guidance/frozen/index.json, and the arena's
      own code is what the lock of 25 December 2026 names: "as it was" (section 4);
    - every report the census names for these companies is held or listed with a reason, the checks inside single reports are within the
      limits of docs/MARKET.md, and at least 97% of the figures that next year's report states again are the same (market/pairs.py). All
      of this gives counts, no figure.
THEN it takes off the seal, makes the panel, leaves out reports that fail a check, asks the old models, scores, writes and prints everything.

It runs once. When its results stand it refuses for ever. If it dies between the two, nothing has been printed and it may be started again: then the
files must be the named ones as before. If one had to be mended, the protocol has to name the new hash in public first; every start is kept in OPENING.json.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Mapping

import pandas as pd

from arena import locking as arena
from market import fetch, gates as rule, pairs, panel as market_panel, seal, split
from market.industries import read as read_industries
from nowcast import panel as inyear
from pipeline.facts import write_atomic

from . import newcomer, strangers, unseen
from .scale import frozen

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = ROOT / "docs" / "UNSEEN.md"
OUT = ROOT / "guidance" / "record" / "unseen"
NAMED = ("guidance/frozen/index.json", "guidance/newcomer.py", "guidance/strangers.py", "guidance/unseen.py", "guidance/opening.py",
         "data/market/sectors.csv", "data/market/industries.csv", "nowcast/out/real/folds.csv.gz",
         "market/seal.py", "market/split.py", "market/gates.py", "market/panel.py", "market/pairs.py", "nowcast/panel.py", "nowcast/backtest.py", "nowcast/engine.py", "lab/ranges.py")
NEW = "guidance/scale/frozen"                    # the new models, if any was named by the day (docs/SCALE.md, Part III)
GROUP = "sealed"


class Refused(RuntimeError):
    """The sealed companies stay closed, or the one opening is over."""


# ---------- before ----------

def hashes(root: Path = ROOT) -> dict[str, str]:
    """The files the protocol names: those of the old models and, where new ones are frozen, theirs."""
    names, index = list(NAMED), root / NEW / "index.json"
    if index.is_file():
        said = json.loads(index.read_text(encoding="utf-8"))
        names += [f"{NEW}/index.json", *(f"{NEW}/{file['file']}" for figure in said["figures"].values() for file in figure["files"].values()), *(f"guidance/scale/{name}" for name in said["code_sha256"])]
    return {name: seal.sha(root / name) for name in names}


def named_in(text: str) -> dict[str, str]:
    """{file: hash} from the lines `hash  file` of the protocol."""
    found: dict[str, str] = {}
    for value, name in re.findall(r"^([0-9a-f]{64})  (\S+)$", text, re.M):
        if found.setdefault(name, value) != value:
            raise Refused(f"the protocol names {name} with two hashes")
    return found


def as_it_was(protocol_text: str, root: Path = ROOT) -> dict[str, str]:
    """The hashes of the named files, or Refused. Read again on every start, never remembered."""
    now, named = hashes(root), named_in(protocol_text)
    if missing := [name for name in now if name not in named]:
        raise Refused("the protocol does not name: " + ", ".join(missing))
    if other := [name for name in now if named[name] != now[name]]:
        raise Refused("not the file the protocol names: " + ", ".join(other))
    index = json.loads((root / "guidance" / "frozen" / "index.json").read_text(encoding="utf-8"))["files"]
    if other := [name for name, said in index.items() if seal.sha(root / "guidance" / "frozen" / name) != said["sha256"]]:
        raise Refused("not the posteriors of guidance/frozen/index.json: " + ", ".join(other))
    if set(index) != {f"shared-{target}.npz" for target in arena.TARGETS}:
        raise Refused("guidance/frozen/index.json does not list the two files of posteriors")
    locked = arena.read(root / "arena" / "record" / "2026").meta["code"]["files"]
    if other := [name for name, said in locked.items() if seal.sha(root / name) != said]:
        raise Refused("the arena's code is not what was locked: " + ", ".join(other))
    try:
        frozen.load(root / NEW)
    except (ValueError, KeyError, OSError) as error:
        raise Refused(f"the new models: {error}") from error
    return now


def linked_across(filers: list[dict[str, str]]) -> set[str]:
    """Sealed filers that may be one business with a filer of another group (market/census.py, `linked_to`)."""
    group = {f["edinet_code"]: split.group(f["edinet_code"]) for f in filers}
    return {f["edinet_code"] for f in filers if group[f["edinet_code"]] == GROUP
            and any(group.get(other, split.group(other)) != GROUP for other in f["linked_to"].split())}


def gates(parts: fetch.Parts, wanted: list[dict[str, str]]) -> tuple[dict[str, Any], set[str]]:
    """(counts, the reports that fail a check), or Refused. From the ledgers: they hold no figure. The rule is the one the group was loaded by."""
    if damaged := parts.damaged():
        raise Refused(f"{len(damaged)} parts are not what was written")
    found = rule.faults(parts.reports(), (r["doc_id"] for r in wanted))
    n = {name: len(docs) for name, docs in found.items()}
    if n["missing"]:
        raise Refused(f"{n['missing']} reports the census names were never asked for")
    if not n["held"]:
        raise Refused("no report is held")
    if n["other_filer"]:
        raise Refused("a report stands under another filer's name")
    if not rule.within(n["not_got_or_read"], len(wanted)):
        raise Refused(f"{n['not_got_or_read']} of {len(wanted)} reports could not be got or read: 0.5% or more")
    if not rule.within(n["wrong"], n["held"]):
        raise Refused(f"{n['wrong']} of {n['held']} reports fail a check: 0.5% or more")
    return {"reports": len(wanted), "held": n["held"], "empty": n["empty"], "gone": n["gone"], "not_got_or_read": n["not_got_or_read"],
            "left_out_for_a_failed_check": n["wrong"]}, found["wrong"]


def next_year(parts: fetch.Parts, census: list[dict[str, str]], invented: bool) -> dict[str, Any] | None:
    """The gate that needs two reports, or Refused. An invented market is smaller than the least group market/pairs.py speaks about: None."""
    if invented and len({r["edinet_code"] for r in parts.reports().values()}) < pairs.LEAST:
        return None
    try:
        said = pairs.count(parts, census)
    except seal.Sealed as error:
        raise Refused(str(error)) from error
    if not rule.within(said["reports_not_read"], sum(r["status"] == "held" for r in parts.reports().values())):
        raise Refused(f"{said['reports_not_read']} reports held could not be read again, company by company: 0.5% or more")
    if not said["holds"]:
        raise Refused(f"next year's report states another figure in {said['different']} of {said['compared']} cases: more than 3%")
    return {k: said[k] for k in ("compared", "different")}


def table_of(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


# ---------- the command ----------

def _now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=1) + "\n"


def _program() -> dict[str, str]:
    """Every file of this project's code that is loaded now, by its hash."""
    files = {Path(str(m.__file__)).resolve() for m in list(sys.modules.values()) if getattr(m, "__file__", None)}
    return {p.relative_to(ROOT).as_posix(): seal.sha(p) for p in sorted(files) if p.is_relative_to(ROOT) and p.suffix == ".py"}


def run(work: Path, census: Path, manifest: Path, out: Path = OUT, protocol: Path = PROTOCOL, repository: Path = seal.ROOT, trunk: str = "origin/main",
        listed: Mapping[str, Mapping[str, str]] | None = None, invented: bool = False, new: Path = ROOT / NEW, say: Callable[..., None] = print) -> dict[str, Any]:
    """`listed`: EDINET code -> its row of data/market/industries.csv, for a rehearsal only."""
    log, opened = manifest.with_name("OPENING.json"), manifest.with_name("OPENED.json")
    before: dict[str, Any] = json.loads(log.read_text(encoding="utf-8")) if log.exists() else {"schema": "tokyo-comps/unseen-opening@1", "starts": [], "finished": None}
    if before["finished"]:
        raise Refused(f"the one opening is over: finished {before['finished']['at']}, results in {before['finished']['results']}")
    if out.exists():
        if before["starts"] and (out / "results.json").is_file() and json.loads((out / "results.json").read_text(encoding="utf-8"))["read"].get(manifest.name) == seal.sha(manifest):
            return finish(before, log, out, say)        # it died after the results stood and before the log said so
        raise Refused(f"{out} exists")
    if opened.exists() and not before["starts"]:
        raise Refused("the seal was taken off by another command than this one")
    try:
        commit = seal.public(protocol, repository, trunk)
    except seal.Sealed as error:
        raise Refused(str(error)) from error
    text = protocol.read_text(encoding="utf-8")
    if seal.sha(manifest) not in text:
        raise Refused(f"{protocol.name} does not name this seal ({seal.sha(manifest)})")
    named = as_it_was(text)
    rows = fetch.read_reports(census / "reports.csv.gz")
    parts = fetch.Parts(work, GROUP)
    counts, wrong = gates(parts, fetch.wanted(rows, GROUP))
    again = next_year(parts, rows, invented)
    apart = linked_across(table_of(census / "filers.csv"))
    say(f"before the opening: {counts['held']} reports held, {counts['left_out_for_a_failed_check']} left out for a failed check, {len(apart)} companies with a partner in another group")

    before["starts"].append({"at": _now(), "protocol": protocol.name, "protocol_commit": commit, "protocol_sha256": seal.sha(protocol), "manifest_sha256": seal.sha(manifest),
                             "census": {name: seal.sha(census / name) for name in ("reports.csv.gz", "filers.csv")}, "named": named})
    if before["starts"][0]["manifest_sha256"] != before["starts"][-1]["manifest_sha256"] or before["starts"][0]["census"] != before["starts"][-1]["census"]:
        raise Refused("this is another seal or another census than at the first start")
    write_atomic(log, _dump(before))
    lines = work / "parts" / "opened"
    opened.unlink(missing_ok=True)                  # a start that died may have left half a file: the same parts once more, from the same sealed files
    shutil.rmtree(lines, ignore_errors=True)
    try:
        seal.open_all(parts.root, manifest, protocol, lines, opened, repository, trunk)
    except seal.Sealed as error:
        raise Refused(str(error)) from error

    with tempfile.TemporaryDirectory(dir=work) as scratch:
        built = Path(scratch)
        quality = market_panel.build(fetch.Parts(work, "opened"), [r for r in rows if r["doc_id"] not in wrong], built, listed)
        with gzip.open(built / "inyear.csv.gz") as packed, (built / "facts.csv").open("wb") as plain:
            shutil.copyfileobj(packed, plain)
        who = table_of(built / "companies.csv")
        panel = inyear.read(built)
        forecasts, why = strangers.table(panel, {r["code"]: r["industry"] for r in who}, years=unseen.YEARS)
        if forecasts.empty:
            forecasts = forecasts.reindex(columns=[*unseen.NEEDED])
        elif held := frozen.load(new):
            added, missed = frozen.strangers(panel, {r["code"]: r["industry"] for r in who}, forecasts, held)
            forecasts, why = pd.concat([forecasts, added], ignore_index=True), {**why, **{f"new model, {k}": n for k, n in missed.items()}}
    outside = {r["code"] for r in who if r["edinet_code"] in apart}
    result = {**unseen.report(forecasts, outside), "invented": invented, "protocol_commit": commit,
              "companies": {"in_the_panel": len({r["code"] for r in who}), "partner_in_another_group": len(outside), "industry_not_known": sum(not r["industry"] for r in who),
                            "banks_insurers_brokers": sum(r["financial"] == "1" for r in who)},
              "company_years_missing": why, "reports": counts,
              "next_year_states_it_again": {**{k: quality.get(f"next_year_{k}", 0) for k in ("compared", "different")}, "asked_before_the_opening": again is not None},
              "read": {**named, **{f"guidance/frozen/shared-{t}.npz": seal.sha(newcomer_file(t)) for t in arena.TARGETS}, manifest.name: seal.sha(manifest), **before["starts"][-1]["census"]},
              "program": _program()}
    page = heading(result) + unseen.tables(result)
    packed_forecasts = gzip.compress(forecasts.to_csv(index=False, lineterminator="\n").encode("utf-8"), 9, mtime=0)
    unfinished = out.with_name(out.name + ".unfinished")                   # the results stand all together or not at all
    shutil.rmtree(unfinished, ignore_errors=True)
    write_atomic(unfinished / "forecasts.csv.gz", packed_forecasts)
    write_atomic(unfinished / "results.md", page)
    write_atomic(unfinished / "results.json", _dump(result))
    unfinished.rename(out)
    finish(before, log, out, say)
    return result


def finish(before: dict[str, Any], log: Path, out: Path, say: Callable[..., None]) -> dict[str, Any]:
    """The results stand: say so in the log, for ever, and print them."""
    before["finished"] = {"at": _now(), "results": out.name, "results_sha256": seal.sha(out / "results.json"), "forecasts_sha256": seal.sha(out / "forecasts.csv.gz")}
    write_atomic(log, _dump(before))
    say((out / "results.md").read_text(encoding="utf-8"))
    return json.loads((out / "results.json").read_text(encoding="utf-8"))


def newcomer_file(target: str) -> Path:
    return strangers.FROZEN / f"shared-{target}.npz"


def heading(result: Mapping[str, Any]) -> str:
    c, r, y = result["companies"], result["reports"], result["next_year_states_it_again"]
    lines = ["# Companies nobody here had looked at", ""]
    if result["invented"]:
        lines += ["**REHEARSAL. Every company here is invented. This tests the program and says nothing about any model.**", ""]
    lines += ["The rule: `docs/UNSEEN.md`. The years are the ones the models were built on; nothing here speaks about other years.", "",
              f"- {c['in_the_panel']} companies in the panel; {c['partner_in_another_group']} with a partner in another group, in no claim and printed apart; {c['banks_insurers_brokers']} banks, insurers and brokers, not scored; "
              f"{c['industry_not_known']} whose industry EDINET's list does not know, taken as one industry.",
              f"- {r['held']} reports held of {r['reports']}; {r['left_out_for_a_failed_check']} left out because they fail a check inside the report; {r['not_got_or_read']} not got or read; {r['gone']} had left EDINET's ten years before they were asked for.",
              f"- The next year's report states last year's figure again in {y['compared']} cases, more than 1% away in {y['different']}"
              + ("." if y["asked_before_the_opening"] else "; too few companies here for the gate of `market/pairs.py`, which a real opening has to pass."),
              "- Company-years without a forecast or an outcome: " + ("; ".join(f"{k} {n}" for k, n in result["company_years_missing"].items()) or "none") + ".", "", ""]
    return "\n".join(lines)


# ---------- the rehearsal ----------

def prepare(folder: Path) -> dict[str, Any]:
    """SCALE's invented market, fetched from the stand-in server and sealed, and an invented protocol in a repository of its own -> what `run` needs."""
    from market import census as ce, rehearse as rh
    from pipeline import synthetic as sy
    quiet: Callable[..., None] = lambda *a: None                                                     # noqa: E731
    world, clock = sy.generate(), rh.Clock()
    server, work, repository = rh.Server(world, clock), folder / "work", folder / "repository"
    days, census = ce.Days(work), folder / "census"
    ce.ask(rh.client(server, world["today"]), days, float("inf"), clock, quiet)
    ce.build(days, census, world["today"])
    parts = fetch.Parts(work, GROUP)
    fetch.run(rh.client(server, world["today"]), fetch.wanted(fetch.read_reports(census / "reports.csv.gz"), GROUP), parts, float("inf"), 50, clock, quiet)
    repository.mkdir(parents=True)
    manifest, protocol = repository / "seal.json", repository / "UNSEEN.md"
    write_atomic(manifest, _dump(seal.manifest(parts.root)))
    write_atomic(protocol, f"# An invented protocol\n\nThe seal: {seal.sha(manifest)}\n\n{lines_for_the_protocol()}")
    git = lambda *a: subprocess.run(["git", "-C", str(repository), "-c", "user.name=rehearsal", "-c", "user.email=rehearsal@example.invalid", *a], check=True, capture_output=True)  # noqa: E731
    git("init", "-q", "-b", "main")
    git("add", "UNSEEN.md", "seal.json")
    git("commit", "-q", "-m", "protocol")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    codes = sorted({r["edinet_code"] for r in parts.reports().values()})
    industries = sorted({r["industry"] for r in read_industries().values()} - market_panel.FINANCE - {""})
    return {"work": work, "census": census, "manifest": manifest, "out": folder / "results", "protocol": protocol, "repository": repository, "invented": True,
             "listed": {code: {"industry": industries[k % len(industries)]} for k, code in enumerate(codes)}}


def lines_for_the_protocol() -> str:
    return "".join(f"{value}  {name}\n" for name, value in hashes().items())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--hashes", action="store_true")
    parser.add_argument("--rehearse", type=Path, metavar="DIR", help="an empty folder")
    parser.add_argument("--work", type=Path)
    parser.add_argument("--census", type=Path)
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args(argv)
    if args.hashes:
        print(lines_for_the_protocol(), end="")
        return 0
    try:
        if args.rehearse:
            if args.rehearse.exists() and any(args.rehearse.iterdir()):
                parser.error(f"{args.rehearse} is not empty")
            given = prepare(args.rehearse)
            run(**given)
            try:
                run(**given)
            except Refused as error:
                print(f"A second time, as it must be: refused. {error}")
                return 0
            print("NOT as it must be: it opened a second time", file=sys.stderr)
            return 1
        if not (args.work and args.census and args.manifest):
            parser.error("--work, --census and --manifest are needed")
        run(args.work, args.census, args.manifest, args.out)
    except Refused as error:
        print(f"refused: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
