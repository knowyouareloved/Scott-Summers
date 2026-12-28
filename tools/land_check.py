#!/usr/bin/env python3
"""Quick checks of the whole repository, run before anything lands (land-check.sh) and in CI (job "together").

    python3 tools/land_check.py [ROOT]

Each rule guards something that was broken once or would be expensive to break. Standard library only, a
second or two. `tools/test_land_check.py` plants a fault for every rule and expects this script to see it.

1. A test that needs scipy, pandas, matplotlib, scikit-learn, the lab, the nowcast or the arena runs only
   where their pinned versions are installed: such a file under tokyo-comps/tests must be named
   test_lab_*.py, test_nowcast_*.py, test_arena_*.py or test_guidance_*.py (the plain test job skips the four patterns). Any
   import form, anywhere in the file, in any subfolder, conftest.py included.
2. Five workflows run here and no sixth. ci.yml only reads: no secret, no write permission, and it says so
   itself. The others are started by hand only, and none of their jobs has both the EDINET key
   and the right to write; the job with the key takes no write token along, and the one that writes names no push to
   main. With the key, market.yml runs the census (lists, no document) and nothing else, and reports.yml runs the fetch of
   one group and nothing else, behind a job without the key that asks whether the group may be fetched, in at most
   ten legs, one at a time. emissions.yml asks the environment ministry and names no secret at all. The writing jobs of
   these last two may also make one new release, each by one exact line. ci.yml installs packages by checksum only.
3. Spendscape ships nothing that loads a test file or a prototype.
4. The two copies of the company file are one file.
5. Synthetic data cannot pass for data: a folder of tokyo-comps/data that holds a panel has a manifest,
   read as JSON; "synthetic": true if and only if the folder's name says synthetic.
6. A link from one document of this repository to another leads to a file that is there.
7. A locked year of forecasts (tokyo-comps/arena/record/<year>) is, file by file, what it was on the day of
   the lock. Its checksum stands here as well, so nobody can change the record and its own checksums in one move
   without this file showing it.
"""
from __future__ import annotations

import ast
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

PINNED = {"scipy", "pandas", "matplotlib", "sklearn", "lab", "nowcast", "arena"}
PINNED_TESTS = ("test_lab_", "test_nowcast_", "test_arena_", "test_guidance_")
SHIPPED = ("index.html", "styles.css", "src", "styles")  # what a visitor's browser can be told to load
PANEL_FILES = ("facts.csv", "panel.csv")


def imports(path: Path) -> set[str]:
    """Top-level names of every module the file imports, wherever the import stands."""
    names: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"), str(path))):
        if isinstance(node, ast.Import):
            names |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names.add(node.module.split(".")[0])
        elif (isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", "")) in
              ("import_module", "__import__", "importorskip") and node.args and isinstance(node.args[0], ast.Constant)):
            names.add(str(node.args[0].value).split(".")[0])
    return names


def rule_test_names(root: Path) -> list[str]:
    out = []
    for path in sorted((root / "tokyo-comps" / "tests").rglob("*.py")):
        if path.name.startswith(PINNED_TESTS):
            continue
        try:
            needs = imports(path) & PINNED
        except SyntaxError as e:
            out.append(f"{path.relative_to(root)} cannot be read as Python: {e.msg}")
            continue
        if needs:
            out.append(f"{path.relative_to(root)} imports {', '.join(sorted(needs))}: only a file named "
                       "test_lab_*, test_nowcast_*, test_arena_* or test_guidance_* may (the plain test job has no pinned packages)")
    return out


def without_yaml_comments(text: str) -> str:
    return "\n".join(re.sub(r"(^|\s)#.*$", "", line) for line in text.splitlines())


EXPRESSION = r"\$\{\{((?:(?!\}\}).)*)\}\}"
WRITE = r""":\s*['"]?write(-all)?['"]?\s*(?=[,}\n]|$)"""
READS = r"^( *)permissions: *\n\1 +contents: read *(?=\n(?!\1 +\S)|\Z)"


def uses_secret(whole: str) -> bool:
    # an expression is filled in wherever it stands, also after a "#" inside a string, and in any case of letters
    return bool(re.search(r"\bsecrets\b", " ".join([without_yaml_comments(whole), *re.findall(EXPRESSION, whole, re.S)]), re.I))


def only_reads(name: str, whole: str) -> list[str]:
    out, text = [], without_yaml_comments(whole)
    if uses_secret(whole):
        out.append(f"{name} uses a secret")
    reads = re.findall(READS, text, re.M)
    if re.search(WRITE, text):
        out.append(f"{name} asks for a write permission")
    elif "" not in reads or len(reads) != len(re.findall(r"\bpermissions\b", text)):
        out.append(f"{name} does not say 'permissions: contents: read' at its top, and nothing wider "
                   "(without it GitHub's default rights apply, which can include writing)")
    return out


def names_secret(whole: str) -> bool:
    """As uses_secret, but the word may stand in a sentence: only an expression or a `secrets:` line counts."""
    return bool(re.search(r"\bsecrets\b", " ".join(re.findall(EXPRESSION, whole, re.S)), re.I)
                or re.search(r"^\s*secrets\s*:", without_yaml_comments(whole), re.M | re.I))


KEY_USE = "EDINET_API_KEY: ${{ secrets.EDINET_API_KEY }}"
INSTALLS = "pip install --require-hashes --only-binary :all: -r tokyo-comps/requirements-refresh.txt"
TAKES = {"refresh.yml": "tools/refresh.py --apply", "market.yml": "tools/market_take.py --apply",
         "reports.yml": "tools/reports_take.py --apply", "emissions.yml": "tools/emissions_take.py --apply"}     # what looks at a hand-over
CENSUS = "python -m market.census --work cache/market --budget-minutes 285"
REPORTS = 'python -m market.fetch --work cache/market --census data/market/census --group "$GROUP" --budget-minutes 285 --ask-again "$AGAIN"'
ONE_STEP = {"market.yml": CENSUS, "reports.yml": REPORTS}       # all that runs beside the key
MAY = 'python -m market.quality --may "$GROUP" | tee -a "$GITHUB_STEP_SUMMARY"'
LEGS = 10
# How ci.yml may install: from lists with checksums, and the browsers that a pinned Playwright names.
CI_INSTALLS = re.compile(r"pip install --require-hashes --only-binary :all:( -r (tokyo-comps/)?requirements-(refresh|tools)\.txt)+"
                         r"|npm ci( --ignore-scripts --prefix (\.\./)?tools/browsers)?|npm (test|run [^\n]*)|npx playwright install --with-deps chromium firefox webkit")
INSTALLERS = r"\b(?:pip3?|uv|pipx|conda|npm|npx|yarn|pnpm|apt|apt-get)\b +(?!--version)[^\n&|;]*"
VIEW = 'gh release view "$TAG" > /dev/null 2>&1 || gh release create "$TAG" '
RELEASE = {"reports.yml": VIEW + '"$RUNNER_TEMP/reports/$GROUP-parts.tar" --target "$GITHUB_SHA" --latest=false --title "Reports of the group $GROUP" '
                                 '--notes-file "$RUNNER_TEMP/reports/body.md"',
           "emissions.yml": VIEW + '"$RUNNER_TEMP"/emissions/files/*.xlsx --target "$GITHUB_SHA" --latest=false --title "The environment ministry\'s files" '
                                   '--notes-file "$RUNNER_TEMP/emissions/body.md"'}
# A key in quotes, before a space, in braces, or with its value on the next line is YAML and means the same, and the patterns below would pass over it.
# A container, a service or another shell brings in a program that nobody here has looked at.
ODD = (r"""^ *(?:- +\{|[^\n]*["'](?:uses|permissions|secrets|container)["'] *:|(?:- +)?(?:(["'])[^"'\n]*\1 *:(?= |$)|[\w-]+ +:(?= |$)|\? |<<|(?:container|services|image)\b *:|uses: *$|runs-on:(?! ubuntu-latest *$)|shell:(?! bash *$)))[^\n]*""")
MAY_WRITE = "    permissions:\n      contents: write\n      pull-requests: write\n"


def refresh_rules(name: str, whole: str) -> list[str]:
    out, text = [], without_yaml_comments(whole)
    take = TAKES[Path(name).name]
    head, _, jobs_text = text.partition("\njobs:\n")
    trigger = re.search(r"^on:[^\n]*\n((?: +[^\n]*\n|\n)*)", head + "\n", re.M)
    events = re.findall(r"^  (\S.*?) *$", trigger.group(1), re.M) if trigger else []     # whole lines: a name may stand in quotes
    if events != ["workflow_dispatch:"]:
        out.append(f"{name} may only be started by hand (on: workflow_dispatch), and it says {events or 'something else'}")
    if not re.search(READS, head + "\n", re.M):
        out.append(f"{name} does not say 'permissions: contents: read' at its top")
    if names_secret(head):
        out.append(f"{name} hands a secret to every job")
    jobs = re.split(r"^  (?=[\w-]+:\s*$)", jobs_text, flags=re.M)[1:]
    if not jobs:
        out.append(f"{name}: no jobs found, so nothing could be checked")
    for odd in re.finditer(ODD, text, re.M):
        out.append(f"{name} says in a form this check does not read, or runs somewhere else than on GitHub's own machine: {odd[0].strip()}")
    for job in jobs:
        which = f"{name}, job {job.split(':', 1)[0]}"
        writes, key = bool(re.search(WRITE, job)), names_secret(job)
        if writes and key:
            out.append(f"{which} has a secret and the right to write: that takes two jobs")
        if writes and (re.search(WRITE, job.replace(MAY_WRITE, "", 1)) or take not in job):
            out.append(f"{which} may write contents and pull requests, nothing more, and only what {take} let through")
        if key and names_secret(job.replace(KEY_USE, "")):
            out.append(f"{which} uses a secret in another way than as the variable EDINET_API_KEY of a step")
        if key and re.search(r"^    env:", job, re.M):
            out.append(f"{which} hands the key to every step")
        if key and ("persist-credentials: false" not in job or not re.search(READS.replace("^( *)", "^(    )"), job, re.M)):
            out.append(f"{which} has the key and must read only: permissions contents: read, and a checkout that keeps no token")
        if key and "\n    if: github.ref == 'refs/heads/main'\n" not in job:
            out.append(f"{which} has the key and must run only on main")
        for action in re.findall(r"\buses: *(\S+)", job):
            if not re.fullmatch(r"actions/[\w/-]+@v\d+", action):
                out.append(f"{which} uses {action}, which is not one of GitHub's own actions")
        joined = re.sub(r"\\\n\s*", "", job)
        if key and set(re.findall(r"\b(?:pip3?|uv|pipx|conda|npm|npx|apt|apt-get)\b +(?!--version)[^\n]*", joined)) - {INSTALLS}:
            out.append(f"{which} has the key and may install only what has a checksum: {INSTALLS}")
        installs = [x.strip() for x in re.findall(INSTALLERS, joined)]
        if writes and installs:
            out.append(f"{which} may write and must run no installed package: {installs[0]}")
        elif not key and [x for x in installs if not CI_INSTALLS.fullmatch(x)]:
            out.append(f"{which} may install only what has a checksum: {installs}")
        others = re.sub(r"\s+", " ", joined).replace(RELEASE.get(Path(name).name, "\0"), "", 1)
        if writes and (re.search(r"\bgh\s+(?!pr create\b)", others) or re.search(r"\b(curl|wget)\b", joined)):
            out.append(f"{which} may do nothing but open a pull request with gh")
        for push in re.findall(r"git\b[^\n]*\bpush\b[^\n]*", joined):
            if push.strip() != 'git push origin "HEAD:refs/heads/$BRANCH"' or not re.search(r"^ +BRANCH: refresh/", job, re.M):
                out.append(f"{which} pushes somewhere else than a branch refresh/...: {push.strip()}")
    return out


def steps_of(job: str) -> list[str]:
    return re.split(r"^    - ", job, flags=re.M)[1:]


def command(step: str) -> str:
    return re.sub(r"\s+", " ", step.partition("run:")[2]).strip(" |")


def one_step_rules(name: str, whole: str) -> list[str]:
    """The step that is given the key runs one command and no other."""
    alone, only = without_yaml_comments(whole), ONE_STEP[Path(name).name]
    if not re.search(r"^concurrency:\n  group: refresh\s*$", alone, re.M):
        return [f"{name} must share the concurrency group 'refresh': one key asks one question at a time"]
    runs = [command(s) for s in steps_of(alone) if KEY_USE in s]
    return [] if runs == [only] else [f"{name}: the key is for one step that runs '{only}', and it says {runs}"]


def reports_rules(name: str, whole: str) -> list[str]:
    """One press fetches one group: asked about first, without the key, and then in legs that follow one another."""
    out, jobs = [], {j.split(":", 1)[0]: j for j in re.split(r"^  (?=[\w-]+:\s*$)", without_yaml_comments(whole).partition("\njobs:\n")[2], flags=re.M)[1:]}
    if list(jobs) != ["may", "fetch", "load", "propose"]:
        return [f"{name} has the jobs {list(jobs)}, and they are may, fetch, load and propose"]
    asks = [s for s in steps_of(jobs["may"]) if command(s) == MAY]
    if len(asks) != 1 or "\n      shell: bash\n" not in asks[0] or re.search(r"^      if:", asks[0], re.M):
        out.append(f"{name}, job may must run '{MAY}' in bash (with pipefail, or a no would pass)")
    if re.search(r"\bcontinue-on-error\b", without_yaml_comments(whole)):
        out.append(f"{name} goes on after an error")
    for job, before in (("fetch", "may"), ("load", "fetch"), ("propose", "load")):
        if not re.search(rf"^    needs: {before}$", jobs[job], re.M) or re.search(r"^    if: (?!github\.ref == 'refs/heads/main'$)", jobs[job], re.M):
            out.append(f"{name}, job {job} may start only when {before} has ended well")
    legs = re.search(r"^    strategy:\n      max-parallel: 1\n      fail-fast: true\n      matrix:\n        leg: \[([\d, ]+)\]\n    steps:", jobs["fetch"], re.M)
    if not legs or len(legs[1].split(",")) > LEGS:
        out.append(f"{name}, job fetch: at most {LEGS} legs, one at a time, and the first that fails is the last")
    if [s for j in jobs.values() for s in steps_of(j) if "warehouse_page.py" in s and "\n      if: inputs.group != 'sealed'\n" not in s] or "warehouse_page.py" in jobs["propose"]:
        out.append(f"{name}: the page's tables are made in the job that only reads, and never when the sealed group is fetched")
    if set(re.findall(r"^ +GROUP: (.*)$", whole, re.M)) != {"${{ inputs.group }}"} or any("${{" in command(s) for j in jobs.values() for s in steps_of(j) if "run:" in s):
        out.append(f"{name}: the group comes from the press of the button, as a variable, and no expression stands inside a command")
    return out


def rule_workflow(root: Path) -> list[str]:
    folder = root / ".github" / "workflows"
    files = sorted(p.name for p in folder.iterdir()) if folder.is_dir() else []
    out = []
    if "ci.yml" not in files or set(files) - {"ci.yml", *TAKES}:
        out.append(f".github/workflows holds {files}: only ci.yml, {', '.join(list(TAKES)[:-1])} and {list(TAKES)[-1]} may run here")
    for name in files:
        whole = (folder / name).read_text(encoding="utf-8")
        where = f".github/workflows/{name}"
        for value in re.findall(r"^ *(?:- +)?[\w-]+: +([^\s'\"|>#&*\[{][^\n]*)$", whole, re.M):
            if re.search(r":( |$)", value.split(" #")[0]):     # YAML takes it for a second key, and GitHub refuses the whole file
                out.append(f"{where} is not valid: a value with a colon and a space in it needs quotes or 'run: |': {value}")
        out += refresh_rules(where, whole) if name in TAKES else only_reads(where, whole)
        if name == "ci.yml":
            out += [f"{where} installs what has no checksum: {x.strip()}" for x in re.findall(INSTALLERS, re.sub(r"\\\n\s*", "", re.sub(r"^ *(?:- )?(?:name|cache): .*$", "", without_yaml_comments(whole), flags=re.M)))
                    if not CI_INSTALLS.fullmatch(x.strip())]
        out += one_step_rules(where, whole) if name in ONE_STEP else []
        out += reports_rules(where, whole) if name == "reports.yml" else []
        if name == "emissions.yml" and uses_secret(whole):
            out.append(f"{where} uses a secret: the ministry's files need none")
        if re.search(r"\bpull_request_target\b", without_yaml_comments(whole)):
            out.append(f"{where} runs on pull_request_target (it would run a stranger's code with this repository's rights)")
    return out


def without_comments(text: str, suffix: str) -> str:
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    if suffix in (".html", ".htm"):
        text = re.sub(r"<!--.*?-->", " ", text, flags=re.S)
    if suffix in (".js", ".mjs", ".html", ".htm"):
        text = re.sub(r"(^|[\s;{}()])//[^\n]*", r"\1", text)
    return text


def rule_spendscape_ships_no_test(root: Path) -> list[str]:
    out = []
    base = root / "spendscape"
    paths: list[Path] = []
    for name in SHIPPED:
        p = base / name
        paths += [p] if p.is_file() else sorted(q for q in p.rglob("*") if q.is_file()) if p.is_dir() else []
    paths += sorted(q for q in base.glob("*") if q.is_file() and q.suffix in (".html", ".css", ".js", ".mjs")
                    and q not in paths)
    for path in paths:
        if path.suffix not in (".html", ".htm", ".css", ".js", ".mjs", ".json", ".webmanifest"):
            continue
        text = without_comments(path.read_text(encoding="utf-8", errors="replace"), path.suffix)
        for m in re.finditer(r"""(["'`])([^"'`\n]*\b(?:tests|proto)/[^"'`\n]*)\1|url\(\s*([^)\s]*\b(?:tests|proto)/[^)]*)\)""", text):
            out.append(f"{path.relative_to(root)} refers to {m.group(2) or m.group(3)!r}: a shipped file may not load "
                       "a test file or a prototype")
    return out


def rule_company_files(root: Path) -> list[str]:
    a, b = root / "tokyo-comps/data/snapshot/companies.json", root / "spendscape/data/companies.json"
    if not a.is_file() or not b.is_file():
        return [f"a company file is missing ({a.relative_to(root)} or {b.relative_to(root)})"]
    return [] if a.read_bytes() == b.read_bytes() else ["the two company files differ"]


def rule_synthetic(root: Path) -> list[str]:
    out = []
    data = root / "tokyo-comps" / "data"
    for folder in sorted(p for p in [*data.iterdir(), *(data / "live").glob("*")] if p.is_dir()):
        named = "synthetic" in folder.name
        panel = named or any((folder / f).exists() for f in PANEL_FILES)
        manifest = folder / "manifest.json"
        where = folder.relative_to(root)
        if not manifest.is_file():
            if panel:
                out.append(f"{where} holds a panel but no manifest.json saying whether it is synthetic")
            continue
        try:
            says = json.loads(manifest.read_text(encoding="utf-8")).get("synthetic")
        except ValueError:
            out.append(f"{where}/manifest.json is not JSON")
            continue
        if says is None and not panel:
            continue  # another kind of manifest (data/facts)
        if says is not True and says is not False:
            out.append(f"{where}/manifest.json must say \"synthetic\": true or false")
        elif says and not named:
            out.append(f"{where}/manifest.json says synthetic, but the folder's name does not")
        elif named and not says:
            out.append(f"{where} is called synthetic, but its manifest does not say \"synthetic\": true")
    return out


def rule_links(root: Path) -> list[str]:
    out = []
    for path in sorted(root.rglob("*.md")):
        inside = path.relative_to(root)
        if {"node_modules", ".git", "cache"} & set(inside.parts):
            continue
        text = re.sub(r"```.*?```", "", path.read_text(encoding="utf-8"), flags=re.S)
        for link in re.findall(r"\]\(([^)\s]+)\)", text):
            target = link.split("#")[0]
            if target and not re.match(r"[a-z]+:", target) and not (path.parent / unquote(target)).exists():
                out.append(f"{inside} links to {target}, which is not there")
    return out


# sha256 of record/<year>/SHA256SUMS on the day of the lock; a new lock adds a line, no line ever changes
LOCKED = {"2026": "36bb76df5998f3e44f47065a9782181543019ab10f099cacda30931d2d5d076f"}


def rule_locked_record(root: Path, locked: dict[str, str] | None = None) -> list[str]:
    locked = LOCKED if locked is None else locked
    record = root / "tokyo-comps" / "arena" / "record"
    if not record.is_dir():
        return []
    out = []
    for year in sorted({p.name for p in record.iterdir() if p.is_dir() and p.name.isdigit()} | set(locked)):
        folder, where = record / year, f"tokyo-comps/arena/record/{year}"
        sums = folder / "SHA256SUMS"
        if year not in locked:
            out.append(f"{where} is locked but not pinned: add its checksum to LOCKED in tools/land_check.py")
        elif not sums.is_file() or hashlib.sha256(sums.read_bytes()).hexdigest() != locked[year]:
            out.append(f"{where} is not the record that was locked (its SHA256SUMS changed or is gone)")
        else:
            named = dict(reversed(line.split(maxsplit=1)) for line in sums.read_text(encoding="utf-8").splitlines())
            there = {p.name for p in folder.iterdir()} - {"SHA256SUMS"}
            wrong = [n for n in sorted(there | set(named)) if n not in named or n not in there
                     or hashlib.sha256((folder / n).read_bytes()).hexdigest() != named[n]]
            out += [f"{where}/{n} is not what was locked" for n in wrong]
    return out


RULES = (rule_test_names, rule_workflow, rule_spendscape_ships_no_test, rule_company_files, rule_synthetic, rule_links, rule_locked_record)


def check(root: Path) -> list[str]:
    return [line for rule in RULES for line in rule(root)]


def main(argv: list[str]) -> int:
    root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[1]
    problems = check(root)
    for line in problems:
        print(f"land-check: {line}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
