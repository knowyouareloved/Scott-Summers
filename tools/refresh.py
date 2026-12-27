#!/usr/bin/env python3
"""The refresh: new filings in, everything that follows from them, and nothing else touched.

    python3 tools/refresh.py --out DIR        run every stage; DIR gets refresh.patch and report.md
    python3 tools/refresh.py --apply DIR      put such a patch on a clean checkout, if it only changes what a refresh may

Used by .github/workflows/refresh.yml, one command per job. The first job has the EDINET key and no right to
write; the second may write and has no key. Between them passes one patch, and the second job believes nothing
about it: it looks at every path itself.

What it promises, and tools/test_refresh.py proves by making every single command fail:

* A stage is all or nothing. If any of its commands fails, or writes a file the stage does not own, every file
  it owns is again as it was, the reason goes into the report, and the next stage starts from good files.
* The frozen things are not in any stage's list: data/history, data/inyear, data/nowcast.json, the studies'
  results, the locked record. A run that touched one of them publishes nothing at all.
* The key is given to the commands that ask EDINET and to no other, and is struck out of everything they print.
* If nothing could be fetched the run fails, and there is no patch.

Standard library only; the stages' own commands need tokyo-comps/requirements.txt and lab/requirements.txt.
"""
from __future__ import annotations

import argparse
import gzip
import os
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
KEY = "EDINET_API_KEY"
T = "tokyo-comps/"


@dataclass(frozen=True)
class Run:
    """One command. `key`: it asks EDINET and may have the key. {work} is a scratch folder."""
    args: tuple[str, ...]
    key: bool = False
    folder: str = "tokyo-comps"


@dataclass(frozen=True)
class Stage:
    name: str
    says: str                       # what the report calls it
    owns: tuple[str, ...]           # files and folders (ending in /) this stage may change
    runs: tuple[Run, ...]
    fetches: bool = False           # does it bring something new from outside?
    after: tuple[str, ...] = ()     # only if one of these stages changed something
    needs: str = ""                 # skipped, and said so, while this file does not exist


def py(*args: str, key: bool = False) -> Run:
    return Run(("python", "-m", *args), key)


STAGES = (
    Stage("comps", "Comparison figures, prices and their checks",
          # (data/debug holds the first extracts; the comps replace them one by one with data/facts)
          (T + "data/comps.json", T + "data/debug/", T + "data/run.json", T + "data/filings.json", T + "data/quotes.json", T + "data/facts/",
           T + "data/provenance/", T + "data/quality.json", T + "data/QUALITY.md", T + "data/peers.json",
           T + "data/research/bridge.json", T + "data/history.json", T + "data/static.html"),
          (py("pipeline.build", "--report", "{accept}", key=True), py("pipeline.checks"), py("pipeline.peers"),
           py("research.bridge_items"), py("pipeline.history"), Run(("node", "tools/static.mjs")),
           py("pipeline.build", "--from-facts", "--check")), fetches=True),
    Stage("short-forecast", "The short forecasts beside the comparison", (T + "data/forecast.json",),
          (py("research.forecast"),), after=("comps",)),
    Stage("annual", "Annual reports since the freeze", (T + "data/live/history/",),
          (py("pipeline.extend", "--prepare", "{work}/annual"),
           py("pipeline.extend", "--fetch", "{work}/annual", "history", "--budget-minutes", "20", key=True),
           py("pipeline.extend", "--take", "{work}/annual", "history")), fetches=True),
    Stage("inyear", "Half-year reports since the freeze", (T + "data/live/inyear/",),
          (py("pipeline.extend", "--prepare", "{work}/inyear"),
           py("pipeline.extend", "--fetch", "{work}/inyear", "inyear", "--budget-minutes", "20", key=True),
           py("pipeline.extend", "--take", "{work}/inyear", "inyear")), fetches=True),
    Stage("ahead", "The ranges for next year and their record", (T + "data/forecasts.json",),
          (py("pipeline.extend", "--into", "{work}/whole"),
           py("lab.study", "--no-fade", "--publish", "--panel", "{work}/whole/history", "--out", "{work}/lab")),
          after=("annual",)),
    Stage("companies", "The company file and its copy in Spendscape",
          (T + "data/snapshot/companies.json", "spendscape/data/companies.json", "spendscape/data/companies.lock.json"),
          (py("tools.snapshot"), Run(("node", "tools/sync-companies.mjs"), folder="spendscape"),
           Run(("node", "tools/sync-companies.mjs", "--check"), folder="spendscape"),
           Run(("cmp", T + "data/snapshot/companies.json", "spendscape/data/companies.json"), folder=".")),
          after=("annual", "ahead")),
    Stage("record", "The locked forecasts against what has been reported", (T + "arena/record/live/",),
          (py("arena.score"), py("arena.score", "--check")), needs=T + "arena/score.py"),
    Stage("closer", "The page \"Who is closer?\" with the outcomes that have arrived",
          ("home/company/contest.json", "home/company/index.html", "home/company/ja.html"),
          (Run(("python", "home/tools/company.py"), folder="."), Run(("node", "home/build.mjs"), folder=".")), after=("record",)),
)


def owned(path: str, stages: tuple[Stage, ...] = STAGES) -> bool:
    return any(path == o or (o.endswith("/") and path.startswith(o)) for s in stages for o in s.owns)


def git(root: Path, *args: str, data: bytes | None = None) -> bytes:
    return subprocess.run(["git", *args], cwd=root, check=True, stdout=subprocess.PIPE, input=data).stdout


def changed(root: Path) -> list[str]:
    """Every path that differs from the checkout, new and deleted files too, ignored ones not."""
    out = git(root, "status", "--porcelain", "-z", "--untracked-files=all", "--no-renames").decode()
    return sorted(entry[3:] for entry in out.split("\0") if entry)


def restore(root: Path, paths: list[str]) -> None:
    """Put exactly these paths back as they were checked out."""
    for path in paths:
        known = subprocess.run(["git", "cat-file", "-e", f"HEAD:{path}"], cwd=root, stderr=subprocess.DEVNULL).returncode == 0
        if known:
            git(root, "checkout", "-q", "HEAD", "--", path)
        else:
            target = root / path
            target.unlink(missing_ok=True)
            for parent in target.parents:       # and the empty folders it stood in
                if parent == root or any(parent.iterdir()):
                    break
                parent.rmdir()


def scrub(text: str, key: str) -> str:
    for shape in {key, quote(key, safe=""), quote(key)} if key else ():
        text = text.replace(shape, "***")
    return text


def holds_key(path: Path, key: str) -> bool:
    if not path.is_file():
        return False
    content = path.read_bytes()
    if path.suffix == ".gz":
        content = gzip.decompress(content)
    return any(shape.encode() in content for shape in {key, quote(key, safe=""), quote(key)})


@dataclass
class Result:
    stage: Stage
    state: str                      # renewed | unchanged | failed | skipped
    why: str = ""
    last: str = ""                  # the last line the stage printed
    files: list[str] = field(default_factory=list)
    seconds: float = 0


def execute(run: Run, root: Path, work: Path, key: str, accept: str, say) -> tuple[int, str]:
    args: list[str] = []
    for a in run.args:
        if a == "{accept}":
            args += ["--accept", accept] if accept else []
        else:
            args.append(a.replace("{work}", str(work)))
    env = {k: v for k, v in os.environ.items() if k not in (KEY, "GITHUB_TOKEN", "GH_TOKEN")}
    if run.key:
        env[KEY] = key
    else:                           # the summary page is this script's; only a fetch's own report joins it
        env.pop("GITHUB_STEP_SUMMARY", None)
    say(f"$ {' '.join(run.args)}")
    try:
        # Read as it comes: a command that is killed or waits long still leaves its lines in the log.
        process = subprocess.Popen(args, cwd=root / run.folder, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, encoding="utf-8", errors="replace")
    except OSError as e:
        return 127, scrub(str(e), key)
    last = ""
    assert process.stdout is not None
    for line in process.stdout:
        line = scrub(line.rstrip("\n"), key)
        say(line)
        last = line.strip() or last
    return process.wait(), last


def refresh(root: Path, work: Path, key: str, accept: str = "", stages: tuple[Stage, ...] = STAGES, say=print) -> list[Result]:
    results: list[Result] = []
    moved: set[str] = set()         # stages that changed something
    if changed(root):
        raise SystemExit("refused: the checkout is not clean, so it could not be put back after a failure")
    for stage in stages:
        say(f"\n== {stage.name}: {stage.says}")
        if stage.needs and not (root / stage.needs).exists():
            results.append(Result(stage, "skipped", f"{stage.needs} is not there yet"))
            continue
        if stage.after and not moved & set(stage.after):
            results.append(Result(stage, "skipped", "nothing it depends on has changed"))
            continue
        before, start = set(changed(root)), time.monotonic()
        code, last, why = 0, "", ""
        for run in stage.runs:
            code, last = execute(run, root, work, key, accept, say)
            if code:
                why = f"`{' '.join(run.args)}` ended with code {code}" + (f": {last}" if last else "")
                break
        now = changed(root)
        # (a path an earlier stage changed is that stage's; a second change to it is seen because it is not owned here)
        strange = [p for p in now if p not in before and not owned(p, (stage,))]
        if strange and not why:
            why = f"it changed files that are not its own: {', '.join(strange[:3])}"
        mine = [p for p in now if owned(p, (stage,))]
        if why:
            restore(root, sorted({*mine, *strange}))
            say(f"-- failed, its old files are back. {why}")
            results.append(Result(stage, "failed", why, last, seconds=time.monotonic() - start))
        else:
            if mine:
                moved.add(stage.name)
            results.append(Result(stage, "renewed" if mine else "unchanged", "", last, mine, time.monotonic() - start))
    return results


def verdict(results: list[Result]) -> str:
    """'' if there is something worth proposing or nothing new at all; else why the run counts as failed."""
    fetches = [r for r in results if r.stage.fetches]
    if fetches and all(r.state == "failed" for r in fetches):
        return "nothing could be fetched"
    if any(r.state == "failed" for r in results) and not any(r.state == "renewed" for r in results):
        return "at least one stage failed and none brought anything new"
    return ""


def report(results: list[Result], bad: str) -> str:
    words = {"renewed": "renewed", "unchanged": "nothing new", "failed": "**failed, last month's files stay**", "skipped": "not run"}
    lines = ["## What this refresh did", "", "| Part | Result | Files | Remark |", "|---|---|---:|---|"]
    for r in results:
        remark = (r.why or (r.last if r.stage.name in ("annual", "inyear", "record") else "")).replace("|", "/").replace("\n", " ")
        lines.append(f"| {r.stage.says} | {words[r.state]} | {len(r.files) or ''} | {remark[:300]} |")
    lines += ["", "The studies' panels and results and the locked forecasts were not touched: a refresh cannot change them "
              "([how](docs/DATA-ROUTE.md))."]
    if bad:
        lines += ["", f"**This run failed: {bad}.** Nothing is proposed, and the site keeps the data it has. A busy EDINET or "
                  "price feed usually works again the next day: *Re-run all jobs*."]
    return "\n".join(lines) + "\n"


# -- the patch ----------------------------------------------------------------
def allowed(root: Path) -> list[str]:
    """What is wrong with the staged change: [] if a refresh may make it."""
    out: list[str] = []
    entries = git(root, "diff", "--cached", "--raw", "-z", "--no-renames").decode().split("\0")
    for head, path in zip(entries[0::2], entries[1::2]):
        mode, kind = head.split()[1], head.split()[4]
        if not owned(path):
            out.append(f"{path} is not a refresh's to change")
        elif kind != "D" and mode != "100644":
            out.append(f"{path} is not a plain file (mode {mode})")
    return out


def make_patch(root: Path) -> bytes:
    git(root, "add", "-A")
    problems = allowed(root)
    if problems:
        raise SystemExit("refused: " + "; ".join(problems[:5]))
    return git(root, "diff", "--cached", "--binary", "--no-renames")


def apply(root: Path, patch: Path) -> int:
    git(root, "apply", "--index", "--binary", str(patch.resolve()))
    problems = allowed(root)
    if problems:
        git(root, "reset", "-q", "--hard", "HEAD")
        print("refused, nothing applied: " + "; ".join(problems[:5]), file=sys.stderr)
        return 1
    print(f"applied: {len(git(root, 'diff', '--cached', '--name-only').splitlines())} files, all of them a refresh's own")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    what = ap.add_mutually_exclusive_group(required=True)
    what.add_argument("--out", type=Path, metavar="DIR")
    what.add_argument("--apply", type=Path, metavar="DIR")
    ap.add_argument("--root", type=Path, default=ROOT)
    args = ap.parse_args(argv)
    if args.apply:
        return apply(args.root, args.apply / "refresh.patch")
    key = os.environ.get(KEY, "")
    if not key.strip():
        print(f"The key is not here yet: this repository has no secret named {KEY}, so EDINET cannot be asked and nothing was "
              "done. The owner adds it under Settings, Secrets and variables, Actions, New repository secret.")
        return 2
    args.out.mkdir(parents=True, exist_ok=True)
    work = args.out.resolve() / "work"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir()
    results = refresh(args.root, work, key, os.environ.get("ACCEPT", "").strip())
    bad = verdict(results)
    text = scrub(report(results, bad), key)
    (args.out / "report.md").write_text(text, encoding="utf-8")
    if page := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(page, "a", encoding="utf-8") as fh:
            fh.write(text)
    print("\n" + text)
    shutil.rmtree(work, ignore_errors=True)
    if bad:
        return 1
    leaks = [p for p in changed(args.root) if holds_key(args.root / p, key)]
    if leaks:                       # the client never writes it anywhere; if that ever changes, it ends here
        print(f"refused: the key stands in {', '.join(leaks[:3])}", file=sys.stderr)
        return 1
    patch = make_patch(args.root)
    (args.out / "refresh.patch").write_bytes(patch)
    print(f"refresh.patch: {len(patch):,} bytes" if patch else "nothing new: no patch")
    return 0


if __name__ == "__main__":
    sys.exit(main())
