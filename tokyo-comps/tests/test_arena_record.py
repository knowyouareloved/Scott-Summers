"""The public record (arena/record): what is locked stays as it was, only locked forecasts are scored, and every way a
company-year can fall out of the evidence. Made-up companies on a made-up calendar; the real files are only read."""
import csv
import datetime as dt
import json
import re
import shutil
from pathlib import Path

import numpy as np
import pytest

from arena import locking, score, sequential as sq
from nowcast.panel import Document, Fact, Panel

ROOT = Path(__file__).resolve().parents[1]
YEAR, LOCK_DAY = 2026, dt.date(2026, 12, 25)
LAST, THIS = dt.date(2026, 3, 31), dt.date(2027, 3, 31)
CLOSED, JUNE = dt.date(2027, 8, 1), dt.date(2027, 6, 30)


def document(code, kind, filed, year_end, period, figures, standard="JGAAP", scope="consolidated", flags=()):
    doc = Document(f"{code}-{period}-{year_end}", code, kind, False, filed, year_end, period)
    for (end, span, metric), value in figures.items():
        doc.add(end, span, metric, "statement", standard, scope, Fact(value, {"H1": 6, "FY": 12}[span], frozenset(flags)))
    return doc


def before(code, year_end=THIS):
    """Last year's annual report and this year's half-year report: what is on file on the day of the lock."""
    last = year_end.replace(year=year_end.year - 1)
    return [document(code, "annual", last + dt.timedelta(days=80), last, "FY", {(last, "FY", "revenue"): 1000.0, (last, "FY", "operating_income"): 100.0}),
            document(code, "half_year", year_end - dt.timedelta(days=140), year_end, "H1",
                     {(year_end, "H1", "revenue"): 550.0, (last, "H1", "revenue"): 500.0, (year_end, "H1", "operating_income"): 60.0, (last, "H1", "operating_income"): 50.0})]


def annual(code, revenue=1100.0, profit=115.0, filed=dt.date(2027, 6, 20), year_end=THIS, last=1000.0, **rest):
    return document(code, "annual", filed, year_end, "FY",
                    {(year_end, "FY", "revenue"): revenue, (LAST, "FY", "revenue"): last, (year_end, "FY", "operating_income"): profit}, **rest)


CODES = [f"0{k:03d}" for k in range(70)]
ENTRANTS = [{"id": name, "version": "1", "kind": "baseline", "name_en": name, "name_ja": name, "targets": ["R", "O"], "champion_of": ["R", "O"] if name == "new" else []}
            for name in ("rest", "share", "new")]
PASTS = {name: {str(2019 + k): x for k, x in enumerate((.14, .02, .24, .30, .18, .14, .13))} for name in ("P1", "P2", "P3")}
MIDDLE = {"rest": (1050.0, 110.0), "share": (1100.0, 115.0), "new": (1090.0, 112.0)}


def rows_text(companies, middle=MIDDLE):
    lines = [",".join(locking.COLUMNS)]
    for c in companies:
        for target in ("R", "O"):
            for name, (revenue, profit) in middle.items():
                centre = np.log(revenue) if target == "R" else profit / 1000.0
                q = centre + 0.02 * np.linspace(-1.6, 1.6, 19)
                lines.append(",".join([name, "1", c["code"], c["fy_end"], target, "H1", c["made"], "1000", f"{c[target]['ytd']:.0f}", *(f"{v:.6f}" for v in q)]))
    return "\n".join(lines) + "\n"


@pytest.fixture(scope="module")
def panel_then():
    return Panel([d for code in CODES for d in before(code)] + before("0900", dt.date(2026, 10, 31)) + before("0901", dt.date(2027, 4, 30)), {})


def make(folder, panel, text=None, **more):
    companies = locking.company_years(panel, YEAR, LOCK_DAY)
    return locking.create(folder, panel, YEAR, LOCK_DAY, LOCK_DAY, text or rows_text(companies), ENTRANTS, PASTS, more.pop("hashes", locking.hashes_now()), **more)


@pytest.fixture()
def lock(tmp_path, panel_then):
    return make(tmp_path / "2026", panel_then)


def later(panel, documents):
    everything = [d for code in panel.codes for d in panel.by_code[code]]
    return Panel(everything + list(documents), {})


def results(lock, panel, day):
    return json.loads(score.build([lock], panel.as_of(day), day)["results.json"])


# ---------- the lock ----------

def test_the_set_is_the_rule(lock):
    sets = {c["code"]: (c["set"], c["why"]) for c in lock.meta["companies"]}
    assert sets["0900"] == ("outside", "year_ended_before_lock_may_be_announced") and sets["0901"] == ("outside", "next_cohort")
    assert all(sets[code] == ("evidence", None) for code in CODES)


@pytest.mark.parametrize("year_end, day", [((2026, 12, 31), (2027, 3, 31)), ((2027, 2, 20), (2027, 5, 20)), ((2027, 2, 28), (2027, 5, 31)),
                                           ((2027, 3, 31), (2027, 6, 30)), ((2026, 10, 31), (2027, 1, 31)), ((2028, 2, 29), (2028, 5, 31))])
def test_the_day_a_report_is_due(year_end, day):
    assert locking.due(dt.date(*year_end)) == dt.date(*day)


def test_a_second_lock_is_refused(lock, panel_then):
    with pytest.raises(locking.LockError, match="locked once"):
        make(lock.folder, panel_then)


@pytest.mark.parametrize("name", ["forecasts.csv", "lock.json"])
def test_one_changed_digit_stops_everything(lock, name):
    path = lock.folder / name
    path.write_text(path.read_text().replace("0.1", "0.2", 1))
    with pytest.raises(locking.LockError, match="altered"):
        locking.read(lock.folder)


def test_a_changed_protocol_or_panel_stops_the_score(lock):
    assert locking.moved(lock) == ([], [])
    meta = {**lock.meta, "protocol": {**lock.meta["protocol"], "sha256": "0"}, "data": {**lock.meta["data"], "data/inyear/facts.csv": "0"}}
    assert set(locking.moved(locking.Lock(lock.folder, meta, lock.rows))[0]) == {"docs/ARENA.md, Part I", "data/inyear/facts.csv"}


@pytest.mark.parametrize("spoil, words", [
    (lambda t: t.replace("share,1,0005", "share,2,0005", 1), "version"),
    (lambda t: "\n".join(line for line in t.split("\n") if not line.startswith("share,1,0005,2027-03-31,R")), "no forecast for 1 companies"),
    (lambda t: t + t.split("\n")[1] + "\n", "twice"),
    (lambda t: t.replace("rest,1,0005", "rest,1,0999", 1), "not one of the company-years"),
    (lambda t: t.replace(",550,", ",551,", 1), "another year-to-date"),
    (lambda t: re.sub(r"\d\.\d+\n", "0.000001\n", t, count=1), "not in order"),
    (lambda t: t.replace("2026-11-11", "2026-11-12", 1), "not made on the day")])
def test_a_faulty_table_is_not_locked(tmp_path, panel_then, spoil, words):
    good = rows_text(locking.company_years(panel_then, YEAR, LOCK_DAY))
    assert spoil(good) != good
    with pytest.raises(locking.LockError, match=words):
        make(tmp_path / "x", panel_then, spoil(good))
    assert not (tmp_path / "x").exists()


# ---------- outcomes ----------

def test_no_outcome_yet(lock, panel_then):
    found = results(lock, panel_then, LOCK_DAY)
    assert found["sentence"] == "No outcome yet: 0 of 70 companies have filed their annual report for fiscal 2026; EDINET read until 25 December 2026."
    assert {c["state"] for c in found["claims"]} == {"no_outcome"} and all(c["evidence"] is None for c in found["claims"])
    assert all(e["crps"] is None and e["inside80"] is None and e["n"] == 0 for e in found["locks"][0]["entrants"])


CASES = {
    "standard_changed": annual("0001", standard="IFRS"),
    "scope_changed": annual("0001", scope="nonconsolidated"),
    "year_end_moved": annual("0001", flags=("irregular_period",)),
    "not_comparable": annual("0001", revenue=-5.0),
}


@pytest.mark.parametrize("reason", CASES)
def test_each_reason_for_leaving_a_company_out(lock, panel_then, reason):
    panel = later(panel_then, [CASES[reason]])
    company = next(c for c in lock.meta["companies"] if c["code"] == "0001")
    found = score.outcome(panel, company, "R", lock.closes, JUNE)
    assert (found.status, found.reason) == ("left_out", reason)


def test_a_year_that_ends_on_another_day_is_left_out(lock, panel_then):
    panel = later(panel_then, [annual("0001", year_end=dt.date(2026, 12, 31), filed=dt.date(2027, 3, 25))])
    company = next(c for c in lock.meta["companies"] if c["code"] == "0001")
    assert score.outcome(panel, company, "R", lock.closes, JUNE).reason == "year_end_moved"


def test_a_late_report_is_no_outcome_however_late_one_looks(lock, panel_then):
    panel = later(panel_then, [annual("0001", filed=dt.date(2027, 8, 1))])
    company = next(c for c in lock.meta["companies"] if c["code"] == "0001")
    assert score.outcome(panel.as_of(JUNE), company, "R", lock.closes, JUNE).status == "waiting"
    for day in (CLOSED, dt.date(2028, 1, 1)):
        found = score.outcome(panel.as_of(day), company, "R", lock.closes, day)
        assert (found.status, found.reason) == ("left_out", "no_report_by_close")


def test_the_score_is_the_crps_of_the_locked_row(lock, panel_then):
    panel = later(panel_then, [annual("0003", revenue=1234.0, profit=-20.0)])
    company = [c for c in lock.meta["companies"] if c["code"] == "0003"]
    table = score.score(lock, [score.outcome(panel, company[0], t, lock.closes, JUNE) for t in ("R", "O")])
    for target, truth in (("R", np.log(1234.0)), ("O", -0.02)):
        q = next(r["q"] for r in lock.rows if (r["entrant"], r["code"], r["target"]) == ("rest", "0003", target))
        by_hand = 2 * np.mean([(truth - x) * p if truth >= x else (x - truth) * (1 - p) for p, x in zip(np.arange(1, 20) / 20, q)])
        assert table[(table.entrant == "rest") & (table.target == target)].crps.item() == pytest.approx(by_hand, rel=1e-12)


def test_a_restated_base_is_scored_and_also_left_out(lock, panel_then):
    panel = later(panel_then, [annual(c, last=1100.0 if c == "0000" else 1000.0) for c in CODES])
    year = results(lock, panel, CLOSED)["claims"][0]["years"][0]
    assert (year["n_scored"], year["without_restated"]["n"]) == (70, 69)


# ---------- the evidence ----------

def test_outcomes_alone_decide_nothing_before_the_year_closes(lock, panel_then):
    panel = later(panel_then, [annual(c) for c in CODES])
    assert results(lock, panel, JUNE)["claims"][0]["evidence"] is None
    p1 = results(lock, panel, CLOSED)["claims"][0]
    assert p1["years"][0]["ahead"] == 70 and p1["evidence"] == pytest.approx(sq.evidence([p1["years"][0]["mean_z"]], list(PASTS["P1"].values())), abs=1e-3)


def test_a_year_with_too_few_outcomes_does_not_count(lock, panel_then):
    panel = later(panel_then, [annual(c) for c in CODES[:59]])
    p1 = results(lock, panel, CLOSED)["claims"][0]
    assert p1["years"][0]["closed"] and not p1["years"][0]["counts"] and p1["evidence"] is None


def test_companies_outside_the_evidence_never_enter_it(lock, panel_then):
    last = dt.date(2026, 10, 31)
    outsider = document("0900", "annual", dt.date(2027, 1, 28), last, "FY", {(last, "FY", "revenue"): 1100.0, (last, "FY", "operating_income"): 115.0})
    found = results(lock, later(panel_then, [outsider]), JUNE)
    assert found["claims"][0]["years"][0]["n_scored"] == 0 and found["locks"][0]["outcomes"]["outside"]["scored"] == 1
    assert "1 arrived for companies outside the evidence" in found["sentence"]


def year(fiscal, z, saved=0.01, n=100):
    return {"fiscal_year": fiscal, "counts": True, "closed": True, "n_scored": n, "mean_z": z, "crps_entrant": 0.03, "crps_reference": 0.03 + saved}


def claim(name="P1", needed=20.0, after=None):
    return {"id": name, "target": "R", "entrant": "a", "reference": "b", "needed": needed, "after": after, "past": PASTS["P1"]}


def test_shown_needs_the_evidence_and_the_lower_crps():
    years = [year(2026, 0.25), year(2027, 0.25), year(2028, 0.25)]
    good = score.judge(claim(), years, 0)
    assert good["state"] == "shown" and good["trail"][-1]["evidence"] >= 20
    assert score.judge(claim(), [{**y, "crps_reference": 0.02} for y in years], 0)["state"] == "open"
    assert score.judge(claim(), [year(y["fiscal_year"], -0.25, -0.01) for y in years], 0)["state"] == "other_way"


def test_shown_stays_shown_with_its_year():
    years = [year(2026, 0.3), year(2027, 0.3), year(2028, 0.3), year(2029, -0.6, 0.0)]
    judged = score.judge(claim(), years, 0)
    assert judged["state"] == "shown" and judged["since"] < 2029 and judged["evidence"] < judged["trail"][-2]["evidence"]


def test_the_gate_keeps_the_later_claims_shut():
    years = [year(2026, 0.3), year(2027, 0.3), year(2028, 0.3), year(2029, 0.3)]
    assert score.judge(claim("P2", 40.0, "P1"), years, None)["state"] == "open"
    assert score.judge(claim("P2", 40.0, "P1"), years, 2029)["since"] == 2029


# ---------- the real files ----------

def test_the_protocol_names_the_companies_the_rule_gives():
    from nowcast import panel as inyear
    companies = locking.company_years(inyear.read(ROOT / "data" / "inyear"), YEAR, LOCK_DAY)
    text = locking.protocol_text().split("## 3. ")[1].split("**Locked and shown")[0]
    named = dict(re.findall(r"\((\d{4})\)(\*?)", text))
    inside = [c for c in companies if c["set"] == "evidence"]
    assert named == {c["code"]: "" if c["O"] else "*" for c in inside}
    assert (len(inside), sum(c["O"] is not None for c in inside), len(companies)) == (119, 112, 123)


def test_the_rehearsal_repeats():
    assert score.main(["--rehearse", "--check"], say=lambda _: None) == 0
    text = (score.REHEARSAL / "README.md").read_text(encoding="utf-8")
    assert "Its outcomes were known" in text and json.loads((score.REHEARSAL / "lock" / "lock.json").read_text(encoding="utf-8"))["rehearsal"] is True


def test_what_is_on_the_record_is_what_was_locked():
    """Byte for byte, for ever: the sums below are written into this test at each lock."""
    held = {folder.name: (folder / "SHA256SUMS").read_text(encoding="utf-8") for folder in sorted(locking.RECORD.glob("20[0-9][0-9]"))}
    assert held == LOCKED
    for lock in score.locks_on_file():
        assert locking.moved(lock)[0] == []


LOCKED = {
    "2026": "643c2e303fa01f23f96c1a533863cf237f9ba1558ef8a71dca02d8815216f82e  forecasts.csv\n"
            "1aa7223a0df9f37db361e07231acc4fd734ed508372c8ec6b5b4e8a3a99a5488  lock.json\n",
}


def test_the_live_files_follow_from_the_committed_data():
    if not score.locks_on_file():
        pytest.skip("nothing is locked yet")
    assert score.main(["--check"], say=lambda _: None) == 0


def test_scoring_writes_only_its_own_folder(lock, panel_then, tmp_path, monkeypatch):
    monkeypatch.setattr(score, "LIVE", tmp_path / "live")
    monkeypatch.setattr(score, "locks_on_file", lambda: [lock])
    monkeypatch.setattr(score, "whole_panel", lambda: panel_then)
    monkeypatch.setattr(score, "read_until", lambda: LOCK_DAY)
    said: list[str] = []
    assert score.main([], say=said.append) == 0 and said[-1].startswith("No outcome yet")
    assert sorted(p.name for p in (tmp_path / "live").iterdir()) == sorted(score.FILES)
    assert score.main(["--check"], say=said.append) == 0
    (tmp_path / "live" / "page.json").write_text("{}")
    assert score.main(["--check"], say=said.append) == 1
    rows = list(csv.DictReader((tmp_path / "live" / "outcomes.csv").open()))
    assert len(rows) == 144 and {r["status"] for r in rows} == {"waiting"}
    shutil.rmtree(lock.folder)


# ---------- Part II quotes the workshop ----------

def _rows(text, head):
    part = text.split(head)[1].split("\n(New entrants")[0].split("\n## ")[0]
    return [[cell.strip().strip("*`") for cell in line.strip("|").split("|")] for line in part.splitlines() if line.startswith("| ") and "`" in line]


@pytest.mark.parametrize("target, head", [("R", "\n## 2. Revenue\n"), ("O", "\n## 3. Operating profit\n")])
def test_part_two_quotes_the_workshop(target, head):
    text = (ROOT / "docs" / "ARENA.md").read_text(encoding="utf-8").split("\n# Part II. ")[1]
    said = json.loads((ROOT / "arena" / "out" / "real" / "results.json").read_text(encoding="utf-8"))["targets"][target]
    rows = _rows(text, head)
    assert [row[0] for row in rows] == sorted(said["entries"], key=lambda name: said["entries"][name]["mean_yearly_ratio"])     # every entrant, losers included
    for name, crps, saved, ratio, held, years in rows:
        e = said["entries"][name]
        low, high = min(e["cov80_by_year"].values()), max(e["cov80_by_year"].values())
        assert (crps, ratio, held) == (f"{e['crps']:.4f}", f"{e['mean_yearly_ratio']:.3f}", f"{100 * e['cov80']:.1f}%")
        assert saved.replace("−", "-") in (f"{100 * e['skill']:+.1f}%", "0") and years == f"{100 * low:.0f}% to {100 * high:.0f}%"
    for entrant, reference in (("hier", "share"), ("hier", "rest"), ("pool", "rest"), ("pool", "carry")):
        line = next((row for row in text.splitlines() if f"`{entrant}` against `{reference}`" in row and row.startswith("| Revenue" if target == "R" else "| Operating")), None)
        if line:
            c = said["against"][entrant][reference]
            low, high = c["year_interval_skill"]
            assert line.replace("−", "-").endswith(f"| {100 * c['skill']:+.1f}% | {100 * low:+.1f}% to {100 * high:+.1f}% | {c['wins']} of 7 |")


def test_the_champions_and_their_past_stand_in_the_amendments():
    from arena import sequential_power
    text = locking.protocol_text()
    entrants = json.loads((ROOT / "arena" / "out" / "entries" / "entrants.json").read_text(encoding="utf-8"))
    champion = {t: next(e["id"] for e in entrants if t in e["champion_of"]) for t in ("R", "O")}
    assert f"**P2: `{champion['R']}` against `share` for revenue. P3: `{champion['O']}` against `rest` for operating profit.**" in text
    table = sequential_power.claims_now()
    assert table == (locking.RECORD / "power-claims.md").read_text(encoding="utf-8")
    quoted = text.split("| P2: ")[1].split(" (fiscal 2019")[0].replace("−", "-")
    for name, numbers in zip(("P2", "P3"), quoted.split(". P3: ")):
        assert f"| {name} | 40 | {numbers.rstrip('.')} |" in table
