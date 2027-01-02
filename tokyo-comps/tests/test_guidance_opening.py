"""The one opening (guidance/opening.py), end to end on SCALE's invented market: from sealed files to the printed verdict, once.

Every refusal is also a test that nothing was opened: the seal's log, the opened parts and the results must not exist."""
import dataclasses
import gzip
import io
import json
import shutil
import subprocess

import numpy as np
import pandas as pd
import pytest

from arena import sequential as sq
from guidance import opening, strangers, unseen
from market import fetch, pairs, seal, split


@pytest.fixture(scope="module", autouse=True)
def few_draws():
    """40 of the 300 draws of every posterior, for speed. CI runs `python -m guidance.opening --rehearse` with all of them."""
    whole = strangers.old()
    thin = strangers.Old({t: [dataclasses.replace(one, globals=one.globals[:40], effects={k: v[:40] for k, v in one.effects.items()}) for one in held]
                          for t, held in whole.posteriors.items()}, whole.pools)
    with pytest.MonkeyPatch.context() as m:
        m.setattr(strangers, "old", lambda: thin)
        yield


@pytest.fixture(scope="module")
def ready(tmp_path_factory):
    folder = tmp_path_factory.mktemp("ready") / "market"
    return folder, opening.prepare(folder)


@pytest.fixture()
def fresh(ready, tmp_path):
    """A copy of the prepared market, sealed."""
    folder, given = ready
    shutil.copytree(folder, tmp_path / "market")
    return {k: tmp_path / "market" / v.relative_to(folder) if hasattr(v, "relative_to") else v for k, v in given.items()}


@pytest.fixture(scope="module")
def opened(ready, tmp_path_factory):
    folder, given = ready
    base = tmp_path_factory.mktemp("opened") / "market"
    shutil.copytree(folder, base)
    given = {k: base / v.relative_to(folder) if hasattr(v, "relative_to") else v for k, v in given.items()}
    said = []
    return opening.run(**given, say=said.append), given, said


def commit(given, **files):
    for name, text in files.items():
        given[name].write_text(text, encoding="utf-8")
    git = lambda *a: subprocess.run(["git", "-C", str(given["repository"]), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *a], check=True, capture_output=True)  # noqa: E731
    git("commit", "-qam", "later")
    git("update-ref", "refs/remotes/origin/main", "HEAD")


def stays_shut(given, says):
    with pytest.raises(opening.Refused, match=says):
        opening.run(**given, say=lambda *a: None)
    assert not given["manifest"].with_name("OPENED.json").exists() and not (given["work"] / "parts" / "opened").exists() and not given["out"].exists()


def test_from_the_sealed_files_to_the_verdict_and_never_again(opened):
    result, given, said = opened
    assert [c["id"] for c in result["claims"]] == ["U1", "U2", "N1"] and all(c["verdict"] in unseen.SAID for c in result["claims"])
    assert result["claims"][0]["found"]["industries"] >= unseen.MIN_INDUSTRIES and result["claims"][0]["verdict"] != unseen.TOO_FEW     # a real verdict, not a way out
    assert "REHEARSAL" in said[-1] and unseen.SAID[result["claims"][0]["verdict"]] in said[-1] and "nothing here speaks about other years" in said[-1]
    assert {p.name for p in given["out"].iterdir()} == {"results.json", "results.md", "forecasts.csv.gz"}
    before = {p.name: p.read_bytes() for p in given["out"].iterdir()}
    with pytest.raises(opening.Refused, match="the one opening is over"):
        opening.run(**given)
    shutil.move(given["out"], given["out"].with_name("moved"))
    with pytest.raises(opening.Refused, match="the one opening is over"):       # also when the results were put away
        opening.run(**given)
    shutil.move(given["out"].with_name("moved"), given["out"])
    assert before == {p.name: p.read_bytes() for p in given["out"].iterdir()}


def test_the_printed_numbers_are_those_of_the_published_forecasts(opened):
    """Worked out again without guidance/unseen.py, from the file anybody can take."""
    result, given, _ = opened
    f = pd.read_csv(io.BytesIO(gzip.decompress((given["out"] / "forecasts.csv.gz").read_bytes())), dtype={"code": str}, keep_default_na=False)
    q = f[unseen.QCOLS].to_numpy(dtype=float)
    f["crps"] = sq.crps(q, np.arange(1, 20) / 20, f.truth.to_numpy(dtype=float))
    for c in result["claims"]:
        w = f[f.target == c["target"]].pivot(index=["year", "code", "fy_end"], columns="entrant", values="crps")
        z = ((w[c["b"]] - w[c["a"]]) / (w[c["b"]] + w[c["a"]])).dropna()                   # the new model is asked about fewer company-years
        assert c["found"]["mean_z"] == pytest.approx(z.groupby("year").mean().mean(), abs=1e-6) and c["found"]["n"] == len(z)


def test_everything_the_protocol_asks_for_is_printed(opened):
    result = opened[0]
    for c in [*result["claims"], *result["shown_without_a_claim"]]:
        by = {g["by"] for g in c["groups"]}
        assert by == set(unseen.GROUPS) and {g["group"] for g in c["groups"] if g["by"] == "size"} == set(unseen.THIRDS)
        for name in by:
            assert sum(g["n"] for g in c["groups"] if g["by"] == name) == c["found"]["n"]
    assert result["reports"]["left_out_for_a_failed_check"] == 1                # the wrong profit SCALE plants in every group
    assert set(opening.NAMED) <= set(result["read"]) and "arena/hier.py" in result["program"] and result["invented"]
    assert (result["shown_without_a_claim"][0]["a"], result["shown_without_a_claim"][0]["b"]) == ("share", "rest")


def test_a_report_that_fails_a_check_is_in_no_forecast(opened):
    result, given, _ = opened
    _, wrong = opening.gates(fetch.Parts(given["work"], "sealed"), fetch.wanted(fetch.read_reports(given["census"] / "reports.csv.gz"), "sealed"))
    row = next(r for r in fetch.read_reports(given["census"] / "reports.csv.gz") if r["doc_id"] in wrong)
    text = gzip.decompress((given["out"] / "forecasts.csv.gz").read_bytes()).decode()
    assert not [line for line in text.splitlines() if f",{row['sec_code'][:4]},{row['period_end']}," in line]


def test_a_company_with_a_partner_in_another_group_is_in_no_claim(fresh, opened):
    path = fresh["census"] / "filers.csv"
    rows = opening.table_of(path)
    mine, other, same = (next(r for r in rows if split.group(r["edinet_code"]) == g and not r["linked_to"] and r["edinet_code"] not in no)
                         for g, no in (("sealed", ()), ("workshop", ()), ("sealed", {next(r["edinet_code"] for r in rows if split.group(r["edinet_code"]) == "sealed" and not r["linked_to"])})))
    friend = next(r for r in rows if split.group(r["edinet_code"]) == "sealed" and r not in (mine, same))
    text = path.read_text(encoding="utf-8").splitlines()
    put = {mine["edinet_code"]: other["edinet_code"], same["edinet_code"]: friend["edinet_code"]}       # the second partner is in the same group: nothing happens
    path.write_text("\n".join(line + put.get(line[:6], "") for line in text) + "\n", encoding="utf-8")
    assert opening.linked_across(opening.table_of(path)) == {mine["edinet_code"]} | opening.linked_across(rows)
    result = opening.run(**fresh, say=lambda *a: None)
    for now, then in zip(result["claims"], opened[0]["claims"]):
        apart = sum(g["n"] for g in now["apart"])
        assert apart > 0 and now["found"]["n"] + apart == then["found"]["n"] and now["found"]["companies"] == then["found"]["companies"] - 1
        assert not then["apart"]


def test_it_stays_shut_unless_the_public_protocol_names_every_file(fresh):
    text = fresh["protocol"].read_text(encoding="utf-8")
    fresh["protocol"].write_text(text + "\n", encoding="utf-8")
    stays_shut(fresh, "not committed")
    commit(fresh, protocol="\n".join(line for line in text.splitlines() if "newcomer.py" not in line) + "\n")
    stays_shut(fresh, "does not name: guidance/newcomer.py")
    right = opening.hashes()["guidance/strangers.py"]
    commit(fresh, protocol=text.replace(right, "0" * 64))
    stays_shut(fresh, "not the file the protocol names: guidance/strangers.py")
    commit(fresh, protocol=text.replace(seal.sha(fresh["manifest"]), "1" * 64))
    stays_shut(fresh, "does not name this seal")
    commit(fresh, protocol=text)
    assert opening.run(**fresh, say=lambda *a: None)["claims"]


def test_the_page_as_it_stands_today_opens_nothing():
    """docs/UNSEEN.md is a draft. This goes when the protocol becomes binding and `--hashes` is copied into it."""
    with pytest.raises(opening.Refused, match="does not name"):
        opening.as_it_was(opening.PROTOCOL.read_text(encoding="utf-8"))


@pytest.mark.parametrize("name, says", [("guidance/frozen/shared-O.npz", "not the posteriors"), ("arena/hier.py", "arena's code"), ("nowcast/out/real/folds.csv.gz", "not the file the protocol names")])
def test_one_changed_byte_in_what_the_old_models_knew_is_noticed(tmp_path, name, says):
    root = tmp_path / "root"
    for part in (*opening.NAMED, "guidance/frozen/shared-R.npz", "guidance/frozen/shared-O.npz"):
        (root / part).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(opening.ROOT / part, root / part)
    shutil.copytree(opening.ROOT / "arena" / "record" / "2026", root / "arena" / "record" / "2026")
    for path in [*(opening.ROOT / "arena").glob("*.py"), *(opening.ROOT / "arena").glob("*.c")]:
        shutil.copy(path, root / "arena" / path.name)
    text = opening.lines_for_the_protocol()
    opening.as_it_was(text, root)
    data = bytearray((root / name).read_bytes())
    data[len(data) // 2] ^= 1
    (root / name).write_bytes(bytes(data))
    with pytest.raises(opening.Refused, match=says):
        opening.as_it_was(text, root)


def ledger(given, change):
    """Changes the first ledger of the sealed parts. The manifest names the sealed files, not their ledgers."""
    path = sorted((given["work"] / "parts" / "sealed").glob("*.ledger.json"))[0]
    held = json.loads(path.read_text(encoding="utf-8"))
    change(held["reports"])
    path.write_text(json.dumps(held), encoding="utf-8")


@pytest.mark.parametrize("change, says", [
    (lambda r: r.pop(), "never asked for"),
    (lambda r: [x.update(status="failed") for x in r[:5]], "could not be got or read"),
    (lambda r: [x.setdefault("checks", {}).update(sales="fail") for x in r[:5]], "fail a check"),
    (lambda r: r[0].setdefault("checks", {}).update(identity="fail"), "another filer's name")])
def test_a_group_that_was_not_fetched_or_read_well_is_not_opened(fresh, change, says):
    ledger(fresh, change)
    stays_shut(fresh, says)


def test_the_gate_of_next_years_report_is_asked_before_the_opening(fresh, monkeypatch):
    fresh["invented"] = False                                                   # as in a real opening
    stays_shut(fresh, "fewer than 50 companies")
    monkeypatch.setattr(pairs, "LEAST", 1)
    real = pairs.next_year
    monkeypatch.setattr(pairs, "next_year", lambda rows: (real(rows)[0], real(rows)[0] // 10))
    stays_shut(fresh, "more than 3%")
    monkeypatch.setattr(pairs, "next_year", real)
    monkeypatch.setattr(strangers, "table", lambda *a, **k: 1 / 0)              # far enough: the gate let it pass and the seal is off
    with pytest.raises(ZeroDivisionError):
        opening.run(**fresh, say=lambda *a: None)
    assert fresh["manifest"].with_name("OPENED.json").exists()


def test_a_seal_taken_off_by_hand_is_not_scored(fresh):
    seal.open_all(fresh["work"] / "parts" / "sealed", fresh["manifest"], fresh["protocol"], fresh["work"] / "parts" / "opened", fresh["manifest"].with_name("OPENED.json"), fresh["repository"])
    with pytest.raises(opening.Refused, match="by another command"):
        opening.run(**fresh)


@pytest.mark.parametrize("where", ["while the seal comes off", "in the forecasts"])
def test_a_run_that_dies_prints_nothing_and_goes_on_to_the_same_result(fresh, opened, monkeypatch, where):
    said = []
    with monkeypatch.context() as m:
        m.setattr(strangers, "table", lambda *a, **k: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            opening.run(**fresh, say=said.append)
    if where == "while the seal comes off":                                     # as a power cut leaves it: the log is written, half of the parts are out
        for path in sorted((fresh["work"] / "parts" / "opened").iterdir())[3:]:
            path.unlink()
    assert not fresh["out"].exists() and len(said) == 1 and "before the opening" in said[0]
    result = opening.run(**fresh, say=said.append)
    assert (fresh["out"] / "forecasts.csv.gz").read_bytes() == (opened[1]["out"] / "forecasts.csv.gz").read_bytes() and result["claims"] == opened[0]["claims"]
    log = json.loads(fresh["manifest"].with_name("OPENING.json").read_text(encoding="utf-8"))
    assert len(log["starts"]) == 2 and log["finished"]


def test_after_a_run_that_died_a_changed_file_still_has_to_be_named_in_public(fresh, monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(strangers, "table", lambda *a, **k: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            opening.run(**fresh, say=lambda *a: None)
    monkeypatch.setattr(opening, "hashes", lambda root=None: {**{n: seal.sha(opening.ROOT / n) for n in opening.NAMED}, "guidance/strangers.py": "2" * 64})
    with pytest.raises(opening.Refused, match="not the file the protocol names: guidance/strangers.py"):
        opening.run(**fresh)
    assert not fresh["out"].exists()


def test_killed_while_the_last_part_was_written_it_takes_the_seal_off_again(fresh, opened, monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(strangers, "table", lambda *a, **k: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            opening.run(**fresh, say=lambda *a: None)
    last = sorted((fresh["work"] / "parts" / "opened").glob("*.ledger.json"))[-1]
    last.write_bytes(last.read_bytes()[:100])                                   # as many files as there should be, and one of them half
    assert opening.run(**fresh, say=lambda *a: None)["claims"] == opened[0]["claims"]


def test_killed_after_the_results_and_before_the_log_it_ends_what_was_begun(fresh, opened, monkeypatch):
    real = opening.write_atomic

    def killed(path, content):
        if path.name == "OPENING.json" and json.loads(content)["finished"]:
            raise KeyboardInterrupt
        real(path, content)
    said = []
    with monkeypatch.context() as m:
        m.setattr(opening, "write_atomic", killed)
        with pytest.raises(KeyboardInterrupt):
            opening.run(**fresh, say=said.append)
    assert fresh["out"].exists() and len(said) == 1
    before = {p.name: p.read_bytes() for p in fresh["out"].iterdir()}
    assert opening.run(**fresh, say=said.append)["claims"] == opened[0]["claims"] and said[-1] == before["results.md"].decode()
    assert before == {p.name: p.read_bytes() for p in fresh["out"].iterdir()}
    with pytest.raises(opening.Refused, match="the one opening is over"):
        opening.run(**fresh)


def test_reports_that_cannot_be_read_again_keep_it_shut(fresh, monkeypatch):
    """Otherwise the panel would fail in the same way with the seal already off."""
    fresh["invented"] = False
    monkeypatch.setattr(pairs, "LEAST", 1)
    real, asked = pairs.pn.build_facts, []

    def dies(filings, *more):
        asked.append(1)
        return real(filings, *more) if len(asked) == 1 else 1 / 0
    monkeypatch.setattr(pairs.pn, "build_facts", dies)
    stays_shut(fresh, "could not be read again")
