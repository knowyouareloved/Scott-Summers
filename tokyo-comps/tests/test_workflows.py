"""What the workflows may do, read from their files and tried out.

The step of refresh.yml that extends the history is run here for real, in a
throwaway repository, with stand-ins for `python` and `pip` that spoil the
files and then fail at a chosen point. Whatever fails, the old files must be
back and the job must go on.
"""
import os
import re
import subprocess
from pathlib import Path

import pytest
import yaml

WORKFLOWS = sorted((Path(__file__).resolve().parents[1] / ".github" / "workflows").glob("*.yml"))
STAGES = ["pip", "pipeline.archive", "pipeline.panel", "lab.study", "tools.snapshot"]
KEPT = {"data/history/panel.csv": "old panel", "data/history/filings/a.gz": "old report",
        "data/forecasts.json": "old forecasts", "data/snapshot/companies.json": "old snapshot"}

FAKE = """#!/bin/sh
# stands in for python and pip: spoils every file it could have written, then fails if it is its turn
name=$(basename "$0"); [ "$name" = python ] && name=$2
echo "$name" >> "$LOG"
echo spoiled > data/history/panel.csv; echo spoiled > data/history/filings/new.gz
echo spoiled > data/forecasts.json; echo spoiled > data/snapshot/companies.json; rm -f data/history/filings/a.gz
[ "$name" != "$FAILS" ]
"""


def steps(path):
    for job in yaml.safe_load(path.read_text(encoding="utf-8"))["jobs"].values():
        yield from job["steps"]


def forward_step():
    path = next(p for p in WORKFLOWS if p.name == "refresh.yml")
    return next(s["run"] for s in steps(path) if s.get("name") == "Extend the history and the forward view")


def run_forward_step(tmp_path, fails, tracked=KEPT):
    repo, bin_ = tmp_path / "repo", tmp_path / "bin"
    for name, text in {**tracked, "data/comps.json": "new comps"}.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(text)
    for name in ("data/history/filings", "data/snapshot"):
        (repo / name).mkdir(parents=True, exist_ok=True)
    bin_.mkdir()
    for name in ("python", "pip"):
        (bin_ / name).write_text(FAKE)
        (bin_ / name).chmod(0o755)

    def git(*args):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=repo,
                              check=True, capture_output=True, text=True).stdout
    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "before")
    (repo / "data/comps.json").write_text("this month's comps")  # written by the step before this one
    env = {**os.environ, "PATH": f"{bin_}:{os.environ['PATH']}", "FAILS": fails, "LOG": str(tmp_path / "log"),
           "RUNNER_TEMP": str(tmp_path), "GITHUB_STEP_SUMMARY": str(tmp_path / "summary"), "EDINET_API_KEY": "SECRET"}
    done = subprocess.run(["bash", "-e", "-c", forward_step()], cwd=repo, env=env, capture_output=True, text=True)
    changed = git("status", "--porcelain", "-uall").splitlines()
    return repo, done, changed, (tmp_path / "log").read_text().split()


@pytest.mark.parametrize("fails", STAGES)
def test_a_failed_extension_leaves_every_old_file(tmp_path, fails):
    repo, done, changed, called = run_forward_step(tmp_path, fails)
    assert done.returncode == 0, done.stderr
    assert called == STAGES[: STAGES.index(fails) + 1]  # nothing runs after the failure
    assert changed == [" M data/comps.json"]            # and the comps of this month still go out
    assert {n: (repo / n).read_text() for n in KEPT} == KEPT
    assert "::warning::" in done.stdout and "could not be updated" in (tmp_path / "summary").read_text()
    assert "SECRET" not in done.stdout + done.stderr


def test_a_failure_before_there_were_forecasts_leaves_none(tmp_path):
    first = {n: t for n, t in KEPT.items() if n != "data/forecasts.json"}
    repo, done, changed, _ = run_forward_step(tmp_path, "tools.snapshot", first)
    assert done.returncode == 0, done.stderr
    assert changed == [" M data/comps.json"] and not (repo / "data/forecasts.json").exists()


def test_a_good_extension_is_kept(tmp_path):
    repo, done, changed, called = run_forward_step(tmp_path, "nothing")
    assert done.returncode == 0 and called == STAGES
    assert (repo / "data/forecasts.json").read_text() == "spoiled\n"
    assert " M data/snapshot/companies.json" in changed


@pytest.mark.parametrize("path", WORKFLOWS, ids=lambda p: p.name)
def test_no_workflow_can_print_the_key(path):
    text = path.read_text(encoding="utf-8")
    assert not re.search(r"set -\w*x|xtrace|printenv|ACTIONS_STEP_DEBUG|^\s*env\s*$|\benv\s*\|", text, re.M)
    for step in steps(path):
        run = step.get("run", "")
        assert "secrets." not in run  # a secret written into a script would be in the log's copy of it
        # The one permitted use of the variable in a script: asking whether it is empty.
        assert "EDINET_API_KEY" not in re.sub(r'\[ -z "\$EDINET_API_KEY" \]|(secret|Repository secret) EDINET_API_KEY', "", run)
        assert "secrets." not in str(step.get("with", ""))
    config = yaml.safe_load(text)
    assert "env" not in config and not any("env" in job for job in config["jobs"].values())


def test_who_may_write():
    may = {p.name for p in WORKFLOWS if (yaml.safe_load(p.read_text(encoding="utf-8")).get("permissions") or {})
           .get("contents") == "write"}
    assert may <= {"refresh.yml", "history.yml"}
    history = next(p for p in WORKFLOWS if p.name == "history.yml").read_text(encoding="utf-8")
    pushes = re.findall(r"git push.*", history)
    assert pushes and all(p.endswith("origin HEAD:weave-data") for p in pushes)
