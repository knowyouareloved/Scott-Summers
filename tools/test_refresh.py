"""The refresh (tools/refresh.py and .github/workflows/refresh.yml), with every one of its commands made to fail.

    python3 -m unittest tools/test_refresh.py        (standard library and git only)

A small repository stands in for this one, and stand-ins for python, node and cmp stand in for the pipeline: each
spoils every file its stage could have written and then fails when it is its turn. Whatever fails, the files of
that stage must be back, the other stages' work must stay, and the frozen things must never have moved.
"""
from __future__ import annotations

import io
import os
import re
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import refresh as rf  # noqa: E402

WORKFLOW = Path(__file__).resolve().parents[1] / ".github" / "workflows" / "refresh.yml"
KEY = "TOP/SECRET+123"
FROZEN = ("tokyo-comps/data/history/facts.csv", "tokyo-comps/data/inyear/FROZEN.json", "tokyo-comps/data/nowcast.json",
          "tokyo-comps/lab/out/real/results.json", "tokyo-comps/arena/record/2026/forecasts.csv", "README.md")

# Counts its calls; writes into the files of the stage it is called for; prints the key when it was given one.
FAKE = """#!{python}
import os, re, sys
from pathlib import Path
root = Path(os.environ["FAKE_ROOT"])
log = root.parent / "calls"
n = len(log.read_text().splitlines()) if log.exists() else 0
me = " ".join([Path(sys.argv[0]).name, *sys.argv[1:]])
with open(log, "a") as fh:
    fh.write(("KEY " if "EDINET_API_KEY" in os.environ else "    ") + me + "\\n")
print("asked https://edinet/?Subscription-Key=" + os.environ.get("EDINET_API_KEY", "none") + "&type=2")
fails, spoil = int(os.environ["FAILS"]), os.environ.get("SPOIL", "own").split(",")
if any(k in os.environ for k in ("GITHUB_TOKEN", "GH_TOKEN")):
    sys.exit("a token reached a command")
sys.path.insert(0, os.environ["FAKE_TOOLS"])
import refresh as rf
def shape(run):         # the command as the workflow gives it, with any scratch folder and any accepted reason
    words = [".*" if a == "{{accept}}" else re.escape(a).replace(re.escape("{{work}}"), "[^ ]+") for a in run.args]
    return " ".join(words).replace(" .*", "( .*)?")
stage = next(stage for stage in rf.STAGES for run in stage.runs if re.fullmatch(shape(run), me))
if "nothing" not in spoil:
    for own in stage.owns:
        path = root / (own + "new/one.tsv.gz" if own.endswith("/") else own)
        path.parent.mkdir(parents=True, exist_ok=True)
        import gzip
        path.write_bytes(gzip.compress(b"new " + me.encode()) if path.suffix == ".gz" else b"new\\n")
        if own.endswith("/"):
            for old in (root / own).glob("old*"):
                old.unlink()
if "strange" in spoil and n == fails:
    (root / os.environ["STRANGE"]).write_text("not its own")
    sys.exit(0)
sys.exit(3 if n == fails or "all" in spoil else 0)
"""


class World(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.root, self.bin, self.out = base / "repo", base / "bin", base / "out"
        self.log = base / "calls"
        for path in [*FROZEN, "tokyo-comps/arena/score.py", "tokyo-comps/tools/x", "spendscape/tools/x"]:
            self.write(path, "frozen")
        for stage in rf.STAGES:
            for own in stage.owns:
                self.write(own + "old.tsv" if own.endswith("/") else own, "old")
        self.write(".gitignore", "cache/\n")
        self.git("init", "-q", "-b", "main")
        self.git("add", "-A")
        self.git("commit", "-qm", "before")
        self.bin.mkdir()
        for name in ("python", "node", "cmp"):
            (self.bin / name).write_text(FAKE.format(python=sys.executable))
            (self.bin / name).chmod(0o755)
        self.before = self.files()

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def git(self, *args: str) -> str:
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=self.root, check=True,
                              capture_output=True, text=True).stdout

    def files(self) -> dict[str, bytes]:
        return {str(p.relative_to(self.root)): p.read_bytes() for p in self.root.rglob("*") if p.is_file() and ".git" not in p.parts}

    def run_it(self, fails: int = -1, spoil: str = "own", key: str | None = KEY, **more: str) -> tuple[int, str]:
        """refresh.py --out, as the workflow calls it. `fails`: the command that fails, counted from 0."""
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "FAILS": str(fails), "SPOIL": spoil, "FAKE_ROOT": str(self.root),
               "FAKE_TOOLS": str(Path(rf.__file__).parent), "GITHUB_STEP_SUMMARY": str(self.out.parent / "page"), "GH_TOKEN": "token", **more}
        env.pop(rf.KEY, None)
        if key is not None:
            env[rf.KEY] = key
        done = subprocess.run([sys.executable, rf.__file__, "--root", str(self.root), "--out", str(self.out)], env=env,
                              capture_output=True, text=True)
        return done.returncode, done.stdout + done.stderr

    def calls(self) -> list[str]:
        return self.log.read_text().splitlines() if self.log.exists() else []

    def patch(self) -> bytes:
        path = self.out / "refresh.patch"
        return path.read_bytes() if path.exists() else b""


class Refresh(World):
    def test_a_good_run_renews_every_stage_and_hands_over_one_patch(self) -> None:
        code, said = self.run_it()
        self.assertEqual(code, 0, said)
        self.assertEqual(len(self.calls()), sum(len(s.runs) for s in rf.STAGES), self.calls())
        self.assertTrue(self.patch())
        report = (self.out / "report.md").read_text()
        self.assertEqual(report.count("| renewed |"), len(rf.STAGES), report)
        self.assertNotIn("failed", report)
        for path in FROZEN:
            self.assertEqual((self.root / path).read_text(), "frozen")

    def test_each_command_failing_in_turn(self) -> None:
        """The heart of it: one run per command. The stage that failed has its old files, all of them, and only them."""
        order = [(s, r) for s in rf.STAGES for r in s.runs]
        for k, (stage, run) in enumerate(order):
            with self.subTest(command=" ".join(run.args)):
                self.git("reset", "-q", "--hard")
                self.git("clean", "-qfd")
                self.log.unlink(missing_ok=True)
                code, said = self.run_it(fails=k)
                self.assertEqual(code, 0, said)          # the other stages brought something
                now, still = self.files(), {stage.name}     # what the failed stage would have fed has nothing new either
                for other in rf.STAGES:
                    mine = {p: b for p, b in now.items() if rf.owned(p, (other,))}
                    old = {p: b for p, b in self.before.items() if rf.owned(p, (other,))}
                    if other is stage or (other.after and set(other.after) <= still):
                        still.add(other.name)
                        self.assertEqual(mine, old, other.name)
                    else:
                        self.assertNotEqual(mine, old, other.name)
                self.assertEqual({p: b for p, b in now.items() if not rf.owned(p)}, {p: b for p, b in self.before.items() if not rf.owned(p)})
                report = (self.out / "report.md").read_text()
                self.assertEqual(report.count("**failed"), 1)
                self.assertIn(f"| {stage.says} | **failed", report)
                self.assertNotIn(KEY, said + report)

    def test_when_nothing_can_be_fetched_the_run_fails_and_proposes_nothing(self) -> None:
        code, said = self.run_it(spoil="own,all")
        self.assertEqual(code, 1, said)
        self.assertFalse(self.patch())
        self.assertEqual(self.files(), self.before)
        self.assertIn("nothing could be fetched", said)

    def test_nothing_new_is_no_failure_and_no_patch(self) -> None:
        code, said = self.run_it(spoil="nothing")
        self.assertEqual((code, self.patch(), self.files()), (0, b"", self.before), said)

    def test_a_command_that_writes_where_it_should_not(self) -> None:
        for strange in (*FROZEN[:4], ".github/workflows/ci.yml", "tokyo-comps/data/live/other.csv"):
            with self.subTest(strange=strange):
                self.git("reset", "-q", "--hard")
                self.git("clean", "-qfd")
                self.log.unlink(missing_ok=True)
                (self.root / strange).parent.mkdir(parents=True, exist_ok=True)
                code, said = self.run_it(fails=1, spoil="own,strange", STRANGE=strange)
                self.assertIn("files that are not its own", said)
                now = self.files()
                self.assertEqual(now.get(strange), self.before.get(strange))
                self.assertEqual(now["tokyo-comps/data/comps.json"], b"old")

    def test_without_a_key_it_stops_at_once_and_says_what_to_do(self) -> None:
        for key in (None, "", "  "):
            code, said = self.run_it(key=key)
            self.assertEqual((code, self.calls(), self.files()), (2, [], self.before))
            self.assertIn("The key is not here yet", said)
            self.assertIn("Settings", said)

    def test_who_gets_the_key_and_what_is_printed(self) -> None:
        _, said = self.run_it()
        with_key = [c.split()[3] for c in self.calls() if c.startswith("KEY")]
        self.assertEqual(with_key, ["pipeline.build", "pipeline.extend", "pipeline.extend"])
        self.assertEqual(said.count("Subscription-Key=***&type=2"), 3)
        for shape in (KEY, "TOP%2FSECRET%2B123", "TOP/SECRET%2B123"):
            self.assertNotIn(shape, said + (self.out / "report.md").read_text() + (self.out.parent / "page").read_text())

    def test_a_key_that_got_into_a_file_ends_the_run(self) -> None:
        self.assertTrue(rf.holds_key(self.root / "README.md", "frozen"))
        code, said = self.run_it(key="new")           # the stand-ins write the word "new" into every file
        self.assertEqual((code, self.patch()), (1, b""))
        self.assertIn("the key stands in", said)

    def test_a_checkout_that_is_not_clean_is_refused(self) -> None:
        self.write("README.md", "edited")
        code, said = self.run_it()
        self.assertNotEqual(code, 0)
        self.assertEqual(self.calls(), [])

    def test_what_a_person_accepts_goes_to_the_gate_as_one_word(self) -> None:
        self.run_it(ACCEPT='7203: spun off; $(touch pwned) "x"')
        self.assertIn('--accept 7203: spun off; $(touch pwned) "x"', self.calls()[0])
        self.assertFalse(any("pwned" in p for p in self.files()))


class Patch(World):
    def fresh(self) -> None:
        self.git("reset", "-q", "--hard")
        self.git("clean", "-qfd")

    def apply(self) -> tuple[int, str]:
        err = io.StringIO()
        with redirect_stderr(err), redirect_stdout(err):
            code = rf.main(["--root", str(self.root), "--apply", str(self.out)])
        return code, err.getvalue()

    def test_the_patch_gives_the_same_files_on_a_clean_checkout(self) -> None:
        self.run_it()
        after = self.files()
        self.fresh()
        self.assertEqual(self.apply()[0], 0)
        self.assertEqual(self.files(), after)

    def test_a_patch_that_goes_further_is_refused_whole(self) -> None:
        """The second job can write to the repository, so it believes nothing about the file it is given."""
        for name, act in {
            "a frozen file": lambda: self.write(FROZEN[0], "x"),
            "the locked record": lambda: self.write(FROZEN[4], "x"),
            "a workflow": lambda: self.write(".github/workflows/ci.yml", "x"),
            "a script": lambda: self.write("tokyo-comps/arena/score.py", "x"),
            "a deleted frozen file": lambda: (self.root / FROZEN[1]).unlink(),
            "a look-alike folder": lambda: self.write("tokyo-comps/data/live/historyx/a", "x"),
            "an executable": lambda: (self.root / "tokyo-comps/data/comps.json").chmod(0o755),
            "a link": lambda: ((self.root / "tokyo-comps/data/comps.json").unlink(), (self.root / "tokyo-comps/data/comps.json").symlink_to("/etc/passwd")),
        }.items():
            with self.subTest(name):
                self.fresh()
                self.write("tokyo-comps/data/peers.json", "fine")
                act()
                self.git("add", "-A")
                self.out.mkdir(exist_ok=True)
                (self.out / "refresh.patch").write_bytes(rf.git(self.root, "diff", "--cached", "--binary", "--no-renames"))
                with self.assertRaises(SystemExit):     # the first job would not even hand it over
                    rf.make_patch(self.root)
                self.fresh()
                code, said = self.apply()
                self.assertEqual((code, self.files()), (1, self.before), said)


class Lists(unittest.TestCase):
    def test_no_stage_owns_a_frozen_thing_and_no_two_own_the_same(self) -> None:
        for path in (*FROZEN, "tokyo-comps/data/history/filings/a.tsv.gz", "tokyo-comps/data/inyear/panel.csv", "tokyo-comps/docs/ARENA.md",
                     "tokyo-comps/arena/record/2026/lock.json", "tokyo-comps/nowcast/out/real/results.json", "tools/refresh.py", "index.html"):
            self.assertFalse(rf.owned(path), path)
        owns = [o for s in rf.STAGES for o in s.owns]
        for a in owns:
            self.assertEqual([b for b in owns if a.startswith(b)], [a])

    def test_every_owned_file_is_there_or_can_come(self) -> None:
        """A list that names a file nobody writes any more would protect nothing."""
        root = Path(rf.__file__).resolve().parents[1]
        may_come = ("tokyo-comps/data/live/", "tokyo-comps/arena/", "tokyo-comps/data/run.json")
        if (root / "tokyo-comps/data/facts/7203.tsv").exists():     # the first extracts are gone once fuller ones took their place
            may_come += ("tokyo-comps/data/debug/",)
        gone = [o for s in rf.STAGES for o in s.owns if not (root / o).exists() and not o.startswith(may_come)]
        self.assertEqual(gone, [])


@unittest.skipUnless(WORKFLOW.exists(), "no refresh workflow")
class Rehearsal(unittest.TestCase):
    def test_it_runs_every_check_of_the_pages_data_that_the_pull_request_will_meet(self) -> None:
        import rehearse_refresh
        ci = (WORKFLOW.parent / "ci.yml").read_text(encoding="utf-8")
        asked = set(re.findall(r"home/tools/(\w+)\.py --check", ci))
        run = set(re.findall(r"home/tools/(\w+)\.py --check", "\n".join(command for _, command in rehearse_refresh.CHECKS)))
        self.assertGreaterEqual(len(asked), 7)
        self.assertEqual(asked, run)
        self.assertIn("python -m arena.score --check", " ".join(command for _, command in rehearse_refresh.CHECKS))


class Workflow(unittest.TestCase):
    """The file itself, by its text. (Who may write and where the key may stand is tools/land_check.py's to say.)"""

    def setUp(self) -> None:
        self.text = WORKFLOW.read_text(encoding="utf-8")

    def step(self, name: str) -> str:
        """The script of a step, with the workflow's own indentation taken off."""
        block = self.text.split(f"- name: {name}\n")[1].split("run: |\n")[1]
        lines = []
        for line in block.splitlines():
            if line.strip() and not line.startswith("        "):
                break
            lines.append(line[8:])
        return "\n".join(lines)

    def bash(self, script: str, **env: str) -> tuple[int, str, str]:
        with tempfile.TemporaryDirectory() as tmp:
            page = Path(tmp) / "page"
            page.touch()
            done = subprocess.run(["bash", "-e", "-c", script], cwd=tmp, capture_output=True, text=True,
                                  env={"PATH": os.environ["PATH"], "GITHUB_STEP_SUMMARY": str(page), "RUNNER_TEMP": tmp, **env})
            return done.returncode, done.stdout + done.stderr, page.read_text()

    def test_the_first_step_asks_for_the_key_and_stops_with_one_sentence(self) -> None:
        script = self.step("Is the key here?")
        code, said, page = self.bash(script, EDINET_API_KEY="")
        self.assertEqual(code, 1)
        self.assertIn("The key is not here yet", page)
        self.assertIn("New repository secret", page)
        self.assertEqual(self.bash(script, EDINET_API_KEY=KEY), (0, "", ""))
        self.assertLess(self.text.index("Is the key here?"), self.text.index("actions/checkout"))

    def test_nothing_can_print_the_key(self) -> None:
        self.assertIsNone(re.search(r"set -\w*x|xtrace|printenv|ACTIONS_STEP_DEBUG|^\s*env\s*$|\benv\s*\|", self.text, re.M))
        scripts = re.sub(r'\[ -z "\$EDINET_API_KEY" \]|named EDINET_API_KEY', "", "".join(self.text.split("run: |")[1:]))
        self.assertNotRegex(scripts, r"\$\{?EDINET_API_KEY")

    def publish(self, may_open: bool) -> tuple[str, str, str, str]:
        """The last step for real, against a bare repository on this disk."""
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            git = lambda *a, cwd=base / "repo": subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@e", *a], cwd=cwd, check=True,  # noqa: E731
                                                               capture_output=True, text=True).stdout
            (base / "repo").mkdir()
            (base / "bin").mkdir()
            (base / "refresh").mkdir()
            (base / "refresh/report.md").write_text("what it did\n")
            subprocess.run(["git", "init", "-q", "--bare", str(base / "origin")], check=True)
            git("init", "-q", "-b", "main")
            (base / "repo/a").write_text("old")
            git("add", "-A")
            git("commit", "-qm", "before")
            git("remote", "add", "origin", str(base / "origin"))
            git("push", "-q", "origin", "main")
            (base / "repo/a").write_text("new")
            git("add", "-A")
            gh = base / "bin/gh"
            gh.write_text(f'#!/bin/sh\necho "$@" > {base}/gh; [ {int(may_open)} = 1 ] && echo https://github.example/pull/1\n')
            gh.chmod(0o755)
            env = {**os.environ, "PATH": f"{base / 'bin'}:{os.environ['PATH']}", "BRANCH": "refresh/7-1", "RUNNER_TEMP": str(base),
                   "GITHUB_STEP_SUMMARY": str(base / "page"), "GITHUB_SERVER_URL": "https://github.example", "GITHUB_REPOSITORY": "o/r"}
            subprocess.run(["bash", "-e", "-c", self.step("A branch and a pull request")], cwd=base / "repo", env=env, check=True, capture_output=True)
            return (git("show", "main:a", cwd=base / "origin"), git("show", "refresh/7-1:a", cwd=base / "origin"),
                    (base / "page").read_text(), (base / "gh").read_text())

    def test_it_pushes_a_branch_opens_a_pull_request_and_leaves_main_alone(self) -> None:
        main, branch, page, asked = self.publish(may_open=True)
        self.assertEqual((main, branch), ("old", "new"))
        self.assertIn("pull/1", page)
        self.assertIn("--base main --head refresh/7-1", asked)

    def test_where_workflows_may_not_open_pull_requests_it_says_how_to(self) -> None:
        main, branch, page, _ = self.publish(may_open=False)
        self.assertEqual((main, branch), ("old", "new"))
        self.assertIn("https://github.example/o/r/compare/main...refresh/7-1?expand=1", page)
        self.assertIn("Allow GitHub Actions to create", page)


if __name__ == "__main__":
    unittest.main()
