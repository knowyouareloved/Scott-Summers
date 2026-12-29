#!/usr/bin/env python3
"""The workflows "Reports of a group" and "Emissions of the companies", every step, without GitHub, EDINET, the ministry or a key.

    python tools/rehearse_reports.py SCRATCH_DIR        (an empty folder; some minutes; needs requirements-refresh.txt and -tools.txt)

Reads the two files in .github/workflows as they are in the last commit and does what they say: each job in a fresh clone of depth 1, each `run:` as it
stands, by bash as GitHub calls it. Made up are the companies (pipeline/synthetic.py), the server that answers for EDINET
(market/rehearse.py), the clock (a request takes seven minutes, so that a leg of 285 minutes ends after some forty reports), `gh`,
and the folders that stand in for GitHub's cache, artifacts and releases. In turn:

    1  sealed is pressed             refused before any job with the key
    2  reader is pressed             EDINET says "too many requests" twice in the second leg: red, the later legs do not run
    3  reader is pressed again       goes on behind what was held; release and pull request; a planted wrong profit is marked
    4  merged, the cache is lost, pressed again    everything comes back from the release, nothing is asked twice
    5  without the planted fault, merged, the sheet read, the protocol final: sealed is pressed twice (ten legs are too few for it here) and goes through, unread
    6  emissions is pressed twice    twelve invented files, one more saved by hand; the second time there is nothing new

Only a real run can show how fast and how patient EDINET is, that GitHub's cache and artifacts behave like folders, what the ministry's
files look like inside, and that the
repository's settings let a workflow open a pull request."""
from __future__ import annotations

import csv
import gzip
import io
import json
import os
import pickle
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tokyo-comps"))
from market import census as ce  # noqa: E402
from market import rehearse as rh  # noqa: E402
from market import split  # noqa: E402
from market.fetch import read_reports  # noqa: E402
from pipeline import synthetic as sy  # noqa: E402

# Python runs a file of this name at every start.
STAND_IN = '''
import io, json, os, pickle, sys, urllib.request
from pathlib import Path
here = Path(os.environ["REHEARSAL"])
real = urllib.request.urlopen
def released(url, timeout=0):
    if not url.startswith("https://github.com/"):
        raise OSError("the rehearsal has no network")
    path = here / "releases" / url.split("/releases/download/")[1]
    return path.open("rb")
urllib.request.urlopen = released
if (here / "ministry").exists():
    import time
    time.sleep = lambda seconds: None
    try:
        import requests
    except ImportError:
        pass
    else:
        class Ministry:
            def get(self, url, timeout, allow_redirects):
                answer = requests.Response()
                answer.status_code, answer._content = 200, (here / "ministry" / url.rsplit("/", 1)[1]).read_bytes()
                return answer
        requests.Session = Ministry
if os.environ.get("EDINET_API_KEY"):
    sys.path.insert(0, "")
    import time, types
    clock = types.SimpleNamespace(now=0.0)      # set before anything is imported that keeps time.sleep as a default
    time.sleep, time.monotonic = lambda seconds: setattr(clock, "now", clock.now + seconds), lambda: clock.now
    import requests
    from market import rehearse as rh
    kinds = {"429": rh.too_many, "cut": rh.cut}
    faults = {int(n): kinds[k] for n, k in json.loads((here / "faults.json").read_text()).get(os.environ["LEG"], {}).items()}
    server = rh.Server(pickle.loads((here / "world").read_bytes()), clock, faults)
    get = server.get
    def slow(url, params, timeout):
        clock.now += 420
        with (here / "asked").open("a") as f:
            f.write(url.rsplit("/", 1)[1] + "\\n")
        return get(url, params, timeout)
    server.get = slow
    requests.Session = lambda: server
if os.environ.get("GROUP") == "sealed":     # an invented market has fewer companies than market/pairs.py speaks about
    sys.path.insert(0, "")
    try:
        from market import pairs
        pairs.LEAST = 1
    except ImportError:
        pass                                # the writing job: no installed package, and it needs none
'''
GH = '''#!/bin/sh
# gh release view TAG | gh release create TAG FILE ... | gh pr create ...
case "$1 $2" in
  "release view") [ -d "$REHEARSAL/releases/$3" ];;
  "release create") to="$REHEARSAL/releases/$3"; mkdir -p "$to"; shift 3; while [ -f "$1" ]; do cp "$1" "$to/" || exit 1; shift; done;;
  "pr create") while [ $# -gt 0 ]; do case "$1" in --head) echo "$2" > "$REHEARSAL/pr";; --body-file) cp "$2" "$REHEARSAL/pr.md";; esac; shift; done;;
  *) exit 1;;
esac
'''


def sh(*args: str, cwd: Path) -> str:
    return subprocess.run(args, cwd=cwd, check=True, stdout=subprocess.PIPE, text=True).stdout.strip()


class Github:
    """As much of it as this one workflow uses. An expression it does not know is an error."""

    def __init__(self, base: Path):
        self.base, self.run, self.log = base, 0, ""
        for name in ("cache", "artifacts", "releases", "bin", "python"):
            (base / name).mkdir(parents=True)
        (base / "bin" / "node").symlink_to(shutil.which("node") or "node")
        for name, text in (("gh", GH), ("pip", "#!/bin/sh\n"), ("python", f'#!/bin/sh\nexec "{sys.executable}" "$@"\n'), ("python3", f'#!/bin/sh\nexec "{sys.executable}" "$@"\n')):
            (base / "bin" / name).write_text(text)
            (base / "bin" / name).chmod(0o755)
        (base / "python" / "sitecustomize.py").write_text(STAND_IN)
        self.origin = base / "origin.git"
        sh("git", "clone", "-q", "--bare", "--no-hardlinks", str(ROOT), str(self.origin), cwd=base)
        sh("git", "update-ref", "refs/heads/main", sh("git", "rev-parse", "HEAD", cwd=ROOT), cwd=self.origin)

    def clone(self, name: str) -> Path:
        shutil.rmtree(self.base / name, ignore_errors=True)
        sh("git", "clone", "-q", "--depth", "1", "--branch", "main", f"file://{self.origin}", str(self.base / name), cwd=self.base)
        return self.base / name

    def commit(self, change: Any, message: str) -> None:
        """What the owner does: a change on main."""
        there = self.clone("owner")
        change(there)
        sh("git", "add", "-A", cwd=there)
        sh("git", "-c", "user.name=owner", "-c", "user.email=owner@example.invalid", "commit", "-qm", message, cwd=there)
        sh("git", "push", "-q", "origin", "HEAD:main", cwd=there)

    def page(self) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
        """On the branch of the pull request: {state: companies} and {table: companies with a row}. And the committed pages are what home/build.mjs writes."""
        there, out = self.base / "job", {}
        sh("node", "home/build.mjs", "--check", cwd=there)
        left = sh("git", "status", "--porcelain", "--", "index.html", "404.html", "home", cwd=there)
        expect(not left, "every page that home/build.mjs wrote is in the pull request" + (": left out " + left.replace("\n", ",") if left else ""))
        for file in sorted((there / "home/warehouse/data").glob("*-*.json")):
            table = {c: v if isinstance(v, list) else [None if i is None else v["of"][i] for i in v["at"]] for c, v in json.loads(file.read_text(encoding="utf-8")).items()}
            out.setdefault(file.name.split("-")[0], []).append(table)
        states: dict[str, set[str]] = {}
        for code, state in zip(out["companies"][0]["edinet"], out["companies"][0]["state"], strict=True):
            states.setdefault(state, set()).add(code)
        return states, {name: {e for t in tables for e in t["edinet"]} for name, tables in out.items()}

    def merge(self) -> None:
        sh("git", "update-ref", "refs/heads/main", "refs/heads/" + (self.base / "pr").read_text().strip(), cwd=self.origin)

    def value(self, expression: str, known: dict[str, Any]) -> Any:
        text = re.sub(r"\b(?:github|inputs|matrix|runner|secrets|steps)(?:\.\w+)+", lambda m: f"known[{m[0]!r}]", expression)
        return eval(text.replace("&&", " and ").replace("||", " or "), {"known": known, "always": lambda: True})     # our own file, read above

    def fill(self, value: Any, known: dict[str, Any]) -> str:
        return re.sub(r"\$\{\{\s*(.*?)\s*\}\}", lambda m: str(self.value(m[1], known)), str(value))

    def step(self, step: dict[str, Any], known: dict[str, Any], there: Path) -> bool:
        given = {k: self.fill(v, known) for k, v in step.get("with", {}).items()}
        action = step.get("uses", "").split("@")[0]
        path = there / given.get("path", "")
        if action in ("actions/checkout", "actions/setup-python"):
            return True
        if action == "actions/cache/restore":
            held = sorted((p for p in (self.base / "cache").iterdir() if p.name.startswith(given["restore-keys"])), key=lambda p: p.stat().st_mtime_ns)
            if held:
                shutil.copytree(held[-1], path)
            return True
        if action in ("actions/cache/save", "actions/upload-artifact"):
            into = self.base / ("cache/" + given["key"] if action.endswith("save") else f"artifacts/{self.run}-{given['name']}")
            shutil.rmtree(into, ignore_errors=True)
            if "*" in given["path"] or "\n" in given["path"]:       # single files: they come to lie beside each other
                into.mkdir()
                for pattern in given["path"].split():
                    for file in there.glob(pattern):
                        shutil.copy(file, into)
            else:
                shutil.copytree(path, into)
            os.utime(into)
            return True
        if action == "actions/download-artifact":
            shutil.copytree(self.base / f"artifacts/{self.run}-{given['name']}", path, dirs_exist_ok=True)
            return True
        if action:
            raise ValueError(f"the rehearsal does not know {action}")
        env = {k: self.fill(v, known) for k, v in step.get("env", {}).items()}
        shell = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"] if step.get("shell") == "bash" else ["bash", "-e", "-c"]
        done = subprocess.run([*shell, step["run"]], cwd=there / step.get("working-directory", "."), text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={
            "PATH": f"{self.base / 'bin'}:/usr/bin:/bin", "HOME": str(self.base), "PYTHONPATH": str(self.base / "python"), "REHEARSAL": str(self.base), "LEG": str(known.get("matrix.leg", "")),
            "RUNNER_TEMP": known["runner.temp"], "GITHUB_STEP_SUMMARY": str(self.base / "summary.md"), "GITHUB_RUN_ID": str(self.run),
            "GITHUB_SHA": sh("git", "rev-parse", "HEAD", cwd=there), **env})
        self.log += done.stdout
        print("\n".join("      " + x[:170] for x in done.stdout.splitlines()[-3:]))
        return done.returncode == 0

    def press(self, group: str, faults: dict[str, Any] | None = None, workflow: str = "reports.yml") -> str:
        """The button. Returns the job that failed, or ''."""
        self.run, self.log = self.run + 1, ""
        (self.base / "faults.json").write_text(json.dumps(faults or {}))
        (self.base / "asked").write_text("")
        jobs = yaml.safe_load(sh("git", "show", f"main:.github/workflows/{workflow}", cwd=self.origin))["jobs"]
        for name, job in jobs.items():
            for leg in job.get("strategy", {}).get("matrix", {}).get("leg", [None]):
                there, temp = self.clone("job"), self.base / "temp"
                shutil.rmtree(temp, ignore_errors=True)
                temp.mkdir()
                known: dict[str, Any] = {"github.ref": "refs/heads/main", "inputs.group": group, "github.run_id": self.run, "github.run_attempt": 1, "matrix.leg": leg,
                                         "github.token": "no-token", "runner.temp": str(temp), "secrets.EDINET_API_KEY": rh.KEY}
                print(f"    {name}{f' {leg}' if leg else ''}")
                assert "if" not in job or self.value(job["if"], known)
                good = True
                for step in job["steps"]:
                    condition = str(step.get("if", "True"))
                    if (good or "always()" in condition) and self.value(condition, known):
                        ok = self.step(step, known, there)
                        good = good and ok
                        if "id" in step:
                            known[f"steps.{step['id']}.outcome"] = "success" if ok else "failure"
                    elif "id" in step:
                        known[f"steps.{step['id']}.outcome"] = "skipped"
                if rh.KEY in self.log:
                    raise AssertionError("the key stands in the log")
                if not good:
                    return f"{name} {leg}" if leg else name
        return ""

    def asked(self) -> list[str]:
        return (self.base / "asked").read_text().split()


def expect(ok: object, what: str) -> None:
    print(("  as it must:  " if ok else "  NOT AS IT MUST: ") + what)
    if not ok:
        raise SystemExit(1)


def ministry(there: Path, into: Path) -> None:
    """Invented files in the layout emissions/load.py expects: 5,200 emitters, some under the names of real companies, no figure of theirs."""
    import openpyxl
    shutil.copytree(ROOT / "tokyo-comps/data/market/census", there / "tokyo-comps/data/market/census", dirs_exist_ok=True)
    top = ["排出年度", "特定排出者コード", "特定排出者名", "合計", "エネルギー起源CO2", "非エネルギー起源CO2", "非エネルギー起源CO2（廃棄物の原燃料使用）", "CH4", "N2O", "HFC", "PFC", "SF6", "NF3", "調整後温室効果ガス排出量"]
    with (ROOT / "tokyo-comps/data/market/census/filers.csv").open(encoding="utf-8", newline="") as f:
        names = [r["filer_name"] for r in csv.DictReader(f)][:400]
    names += [f"株式会社架空{n}" for n in range(5200 - len(names))]
    with (ROOT / "tokyo-comps/emissions/sources.csv").open(encoding="utf-8", newline="") as f:
        years = {int(r["fiscal_year"]): r["url"].rsplit("/", 1)[-1] for r in csv.DictReader(f)}
    into.mkdir()
    for year, name in years.items():
        if name or year == 2021:
            book = openpyxl.Workbook(write_only=True)
            page = book.create_sheet("排出者")
            page.append(top)
            for n, who in enumerate(names):
                page.append([year, f"{n:09d}", who, 5000 + n, 4000 + n, None, None, 1000, None, None, None, None, None, 5000 + n])
            by_hand = there / "tokyo-comps/data/emissions/by-hand"
            by_hand.mkdir(parents=True, exist_ok=True)
            book.save(into / name if name else by_hand / f"FY{year}.xlsx")


def main(argv: list[str]) -> int:
    if len(argv) != 1 or (Path(argv[0]).exists() and any(Path(argv[0]).iterdir())):
        print(__doc__)
        return 2
    base = Path(argv[0]).resolve()
    hub = Github(base)
    world = sy.generate()
    clean = {**world["zips"], **world["in_year"]["zips"]}
    lists = {"lists": world["lists"], "in_year": {"lists": world["in_year"]["lists"]}}
    (base / "world").write_bytes(pickle.dumps({**lists, "with_ordinary_income": rh.with_ordinary_income(world)}))
    clock, days = rh.Clock(), ce.Days(base / "census")
    ce.ask(rh.client(rh.Server(world, clock), world["today"]), days, float("inf"), clock, lambda *a: None)

    def begin(there: Path) -> None:
        """The invented companies beside three of ours, whose reports the page shows. What nothing in the two workflows reads goes: sixty clones take their time."""
        for name in ("spendscape", *(f"tokyo-comps/{x}" for x in ("lab", "tests", "data/facts", "data/provenance", "data/history_synthetic", "data/inyear_synthetic"))):
            shutil.rmtree(there / name, ignore_errors=True)
        for name in (*(f"market/{g}" for g in ("reader", "workshop", "sealed")), "emissions/emission.csv.gz", "emissions/summary.json"):    # what real runs brought: their releases are not here
            path = there / "tokyo-comps/data" / name
            shutil.rmtree(path) if path.is_dir() else path.unlink(missing_ok=True)
        for part in ("history", "inyear"):
            folder = there / "tokyo-comps/data" / part
            index = json.loads((folder / "filings.json").read_text(encoding="utf-8"))
            index["filings"] = {d: r for d, r in index["filings"].items() if r["code"] in ("7203", "6501", "2651")}
            (folder / "filings.json").write_text(json.dumps(index), encoding="utf-8")
            for path in (folder / "filings").iterdir():
                if path.name.split(".")[0] not in index["filings"]:
                    path.unlink()
        census = there / "tokyo-comps/data/market/census"
        ours = [r for r in read_reports(census / "reports.csv.gz") if r["edinet_code"] in split.known_filers()]
        said = ce.build(days, census, world["today"])
        rows = sorted([*ours, *read_reports(census / "reports.csv.gz")], key=lambda r: (r["listed_on"], r["doc_id"]))
        who = ce.filers(rows)
        (census / "reports.csv.gz").write_bytes(gzip.compress(ce.to_csv(rows, ce.COLUMNS).encode(), mtime=0))
        (census / "filers.csv").write_text(ce.to_csv(who, ce.FILER_COLUMNS), encoding="utf-8")
        (census / "census.json").write_text(json.dumps({**said, "reports": len(rows), "companies": len(who)}), encoding="utf-8")
    hub.commit(begin, "an invented census")
    data = "tokyo-comps/data/market/reader/"

    print("1  sealed is pressed")
    expect(hub.press("sealed") == "may" and not hub.asked(), "refused by the job without the key, nothing asked")

    print("2  reader is pressed, EDINET loses patience in the second leg")
    expect(hub.press("reader", {"2": {"5": "429", "9": "429"}}) == "fetch 2", "red in leg 2, and no leg after it")
    first = hub.asked()

    print("3  reader is pressed again")
    expect(hub.press("reader", {"2": {"7": "cut"}}) == "", "green to the end")
    second = hub.asked()
    print(f"      {len(first)} requests in the first run, {len(second)} in the second")
    expect("0 have other lines" in hub.log, "the reports held were compared with EDINET's before going on")
    again = set(first) & set(second)
    expect(len(again) <= 21, f"only the 20 drawn and the one refused were asked for twice ({len(again)})")
    body = (base / "pr.md").read_text()
    expect("Not to be used yet" in body and "| adds up | 1 |" in body, "the planted wrong profit is counted and the group is marked")
    states, tables = hub.page()
    expect(len(states["held"]) == 3 and states["unchecked"] <= tables["reports"] and not states["unchecked"] & (tables["years"] | tables["periods"]),
           f"the page names {len(states['unchecked'])} companies whose figures are being checked and shows none of them")
    hub.merge()

    print("4  merged, the cache is lost, and pressed again")
    shutil.rmtree(base / "cache")
    (base / "cache").mkdir()
    expect(hub.press("reader") == "" and len(hub.asked()) == 20, "everything came back from the release: 20 comparisons, no other request")

    print("5  a world without the fault, up to the sealed group")
    (base / "world").write_bytes(pickle.dumps({**lists, "with_ordinary_income": clean}))
    shutil.rmtree(base / "cache")
    (base / "cache").mkdir()
    hub.commit(lambda there: shutil.rmtree(there / data), "start again")
    expect(hub.press("reader") == "" and "Not to be used" not in (base / "pr.md").read_text(), "every gate holds")
    states, tables = hub.page()
    expect("unchecked" not in states and len(states["held"]) > 5 and states["held"] <= tables["years"] and not states["sealed"] & set().union(*(v for k, v in tables.items() if k != "companies")),
           f"the page shows {len(states['held'])} companies with their figures, and of the sealed ones their number of reports")
    hub.merge()
    expect(hub.press("sealed") == "may" and "have no verdict yet" in hub.log, "sealed stays shut: nobody has read the figures")

    def read_them(there: Path) -> None:
        rows = list(csv.DictReader(io.StringIO((there / data / "read_by_hand.csv").read_text())))
        with (there / data / "read_by_hand.csv").open("w", newline="") as f:
            w = csv.DictWriter(f, rows[0])
            w.writeheader()
            w.writerows({**r, "verdict": "right"} for r in rows)
    hub.commit(read_them, "the figures read")
    expect(hub.press("sealed") == "may" and "still a draft" in hub.log, "sealed stays shut: the protocol is a draft")
    unseen = "tokyo-comps/docs/UNSEEN.md"
    hub.commit(lambda there: (there / unseen).write_text((there / unseen).read_text().replace("**Status: draft", "**Status: final")), "the protocol")
    expect(hub.press("sealed") == "load" and "| complete |" in hub.log, "ten legs are too few here: the gate 'complete' stops it, nothing is released")
    page = sh("git", "rev-parse", "main:home/warehouse", cwd=hub.origin)
    expect(hub.press("sealed") == "" and sh("git", "rev-parse", "HEAD:home/warehouse", cwd=base / "job") == page, "one more press goes through, and the page stays as it is")
    tar = next((base / "releases").glob("reports-sealed-*/*.tar"))
    names = sh("tar", "-tf", str(tar), cwd=base).split()
    expect(names and all(n.endswith((".sealed", ".ledger.json")) for n in names) and "read_by_hand" not in (base / "pr.md").read_text(), "and what comes out is sealed")

    print("6  emissions is pressed")
    hub.commit(lambda there: ministry(there, base / "ministry"), "the real census again, and a file saved by hand")
    expect(hub.press("", workflow="emissions.yml") == "", "green to the end")
    table = gzip.decompress(subprocess.run(["git", "show", "HEAD:tokyo-comps/data/emissions/emission.csv.gz"], cwd=hub.base / "job", check=True, stdout=subprocess.PIPE).stdout).decode()
    codes = {r["edinet_code"] for r in csv.DictReader(io.StringIO(table))}
    expect(codes and not [c for c in codes if split.group(c) == "sealed"], f"{len(codes)} companies in the table, none of the sealed group")
    expect(len(list(next((base / "releases").glob("emissions-*")).iterdir())) == 13, "thirteen files in the release")
    hub.merge()
    expect(hub.press("", workflow="emissions.yml") == "" and "nothing to commit" not in hub.log and "[new branch]" not in hub.log and len(list((base / "releases").glob("emissions-*"))) == 1, "a second time: nothing new, no pull request, no release")
    print("ALL AS IT MUST BE")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
