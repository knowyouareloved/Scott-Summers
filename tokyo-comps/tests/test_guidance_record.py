"""The second lock and its score on MADE-UP company numbers: round values that no company said, beside the arena's real, locked forecasts."""
import datetime as dt
import json

import numpy as np
import pytest

from arena import locking as arena, score as arena_score
from arena.locking import LockError
from guidance import compare, config, entry, locking, score

DAY = dt.date(2027, 1, 15)
PART = "# Title\n\n# Part I. Protocol\n\nThe rule.\n\n---\n\n# Part II. Later\n\nWords.\n"


@pytest.fixture(scope="module")
def arena_lock():
    return arena.read(arena.RECORD / "2026")


LINE = {"R": "sales", "O": "profit"}


def rows_of(arena_lock, **changes):
    """One made-up release per company-year: the locked plain sum, one per cent higher, as if the company had said it on the day of its report."""
    middle = {(r["code"], r["target"]): (r["q"][locking.MIDDLE], r["scale"]) for r in arena_lock.rows if r["entrant"] == "rest"}
    out = []
    for c in arena_lock.meta["companies"]:
        row = dict.fromkeys(entry.READING_COLUMNS, "")
        row.update(code=c["code"], fiscal_year_end=c["fy_end"], release="H1", said_on=c["made"], period_end=c["fy_end"], standard=c["standard"], scope=c["scope"],
                   unit="million", revised="no", page="1", address="https://example.invalid/", sha256="0" * 64, read_on="2026-12-29", watched_until="2026-12-29", note="MADE UP")
        for t, line in LINE.items():
            if c[t] is None:
                row.update({f"{line}_kind": "none", f"{line}_half": "0"})
                continue
            q, scale = middle[c["code"], t]
            value = 1.01 * (float(np.exp(q)) if t == "R" else float(q * scale))
            row.update({f"{line}_label": "made up", f"{line}_kind": "point", f"{line}_low": str(round(value / 1e6)), f"{line}_half": str(int(c[t]["ytd"] // 1_000_000))})
        row.update(changes.get(f"c{c['code']}", {}))
        out.append(row)
    return out


def write(folder, name, columns, rows):
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(entry.as_csv(rows, columns), encoding="utf-8")


def make(tmp_path, arena_lock, rows, day=DAY, other=None, no=(), stale=False):
    """The two readers' forms, SOURCE's program over them, and the lock. `other`: what reader B wrote, if not the same; `no`: companies without a yes."""
    folder = tmp_path / "guidance"
    said = {"robots_read_on": "2026-12-28", "terms_read_on": "2026-12-28", "decided_by": "a test", "decided_on": "2026-12-28"}
    write(folder, "sources.csv", entry.SOURCE_COLUMNS, [{**dict.fromkeys(entry.SOURCE_COLUMNS, ""), "code": c["code"], **({"verdict": "no"} if c["code"] in no else {"verdict": "yes", **said})}
                                                        for c in arena_lock.meta["companies"]])
    write(folder, "readings/A.csv", entry.READING_COLUMNS, [r for r in rows if r["code"] not in no])
    write(folder, "readings/B.csv", entry.READING_COLUMNS, [r for r in other or rows if r["code"] not in no])
    write(folder, "decisions.csv", entry.DECISION_COLUMNS, [])
    for name, text in entry.build(folder, entry.locked(2026)).items():
        (folder / name).write_text(text + ("\n" if stale and name == "guidance.csv" else ""), encoding="utf-8")
    (tmp_path / "GUIDANCE.md").write_text(PART, encoding="utf-8")
    return locking.create(tmp_path / "2026", folder, day, protocol=tmp_path / "GUIDANCE.md", rehearsal=True)


NOTHING = {"sales_low": "", "sales_label": "", "profit_low": "", "profit_label": ""}


def test_who_is_in_and_who_is_not_and_why(tmp_path, arena_lock):
    half = {c["code"]: c["R"]["ytd"] for c in arena_lock.meta["companies"]}
    rows = rows_of(arena_lock, c7203={"sales_half": str(int(half["7203"] // 1_000_000) + 2)}, c7267={**NOTHING, "sales_kind": "none", "profit_kind": "none"},
                   c7202={**NOTHING, "sales_kind": "words", "profit_kind": "words"}, c7270={"said_on": "2026-12-20", "watched_until": "2026-12-20"},
                   c7261={"watched_until": ""})                          # nobody looked whether it said something later
    lock = make(tmp_path, arena_lock, rows, no=("7201",),
                other=[{**r, "sales_low": str(int(r["sales_low"]) + 1)} if r["code"] == "7269" else r for r in rows])
    why = {(c["code"], c["target"]): c["why_not"] for c in lock.meta["companies"]}
    assert [why[c, "R"] for c in ("7203", "7267", "7201", "7202", "7269", "7270", "7261")] == [
        "other_measure", "none", "not_read", "words", "open_dispute", "not_read", "later_notice_not_looked_for"]
    assert why["7203", "O"] is None                                      # its profit line is the lock's, whatever its sales line is
    assert why["2503", "R"] == "year_ended_before_lock"                  # Kirin: 31 December, and the lock is of 15 January
    assert why["2695", "R"] == "outside_the_arenas_evidence"
    assert sum(v is None for (_, t), v in why.items() if t == "R") == 119 - 17 - 7
    assert ("company", "7203", "R") not in lock.points and ("company", "6758", "R") in lock.points and ("company", "2503", "R") in lock.points


def test_a_december_company_counts_only_if_the_lock_is_made_before_its_year_ends(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock), day=dt.date(2026, 12, 30))
    assert [sum(c["why_not"] is None for c in lock.meta["companies"] if c["target"] == t) for t in "RO"] == [119, 112]


def test_a_range_is_taken_at_its_middle_in_yen_and_half_and_half_lies_between(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock, c6758={"sales_kind": "range", "sales_low": "10,000,000", "sales_high": "12,000,000"}))
    own = lock.points["company", "6758", "R"]
    model = next(r["q"][locking.MIDDLE] for r in arena_lock.rows if (r["entrant"], r["code"], r["target"]) == ("hier", "6758", "R"))
    assert own == pytest.approx(np.log(11e12)) and lock.points["half_and_half", "6758", "R"] == pytest.approx((own + model) / 2)


def test_the_number_of_the_day_counts_and_not_the_newest(tmp_path, arena_lock):
    rows = rows_of(arena_lock)
    toyota = next(r for r in rows if r["code"] == "7203")
    later = {**toyota, "release": "Q3", "said_on": "2027-01-08", "read_on": "2027-01-10", "watched_until": "2027-01-10", "sales_low": str(2 * int(toyota["sales_low"])), "sales_half": "", "profit_half": ""}
    lock = make(tmp_path, arena_lock, [*rows, later])
    assert lock.points["company", "7203", "R"] == pytest.approx(np.log(float(toyota["sales_low"]) * 1e6))


def test_the_lock_names_every_file_it_stands_on(tmp_path, arena_lock):
    named = make(tmp_path, arena_lock, rows_of(arena_lock)).meta["read"]
    assert {"guidance/sources.csv", "readings/A.csv", "readings/B.csv", "guidance/decisions.csv", "guidance/guidance.csv", "arena/record/2026/forecasts.csv",
            "arena/record/2026/lock.json", *locking.CODE} == {n for n in named if not n.endswith("GUIDANCE.md")}
    assert named["arena/record/2026/forecasts.csv"] == arena_lock.meta["forecasts_sha256"]


def test_what_is_refused(tmp_path, arena_lock):
    rows = rows_of(arena_lock)
    with pytest.raises(LockError, match="no lock after"):
        make(tmp_path, arena_lock, rows, day=dt.date(2027, 2, 1))
    with pytest.raises(LockError, match="is not what the two readers"):
        make(tmp_path, arena_lock, rows, stale=True)
    assert not (tmp_path / "2026").exists()
    make(tmp_path, arena_lock, rows)
    with pytest.raises(LockError, match="locked once"):
        make(tmp_path, arena_lock, rows)


@pytest.mark.parametrize("name", locking.FILES)
def test_a_changed_byte_is_noticed(tmp_path, arena_lock, name):
    make(tmp_path, arena_lock, rows_of(arena_lock))
    path = tmp_path / "2026" / name
    path.write_bytes(path.read_bytes().replace(b"0", b"1", 1))
    with pytest.raises(LockError, match="altered"):
        locking.read(tmp_path / "2026")


def test_a_changed_protocol_is_noticed_and_a_changed_second_part_is_not(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    protocol = tmp_path / "GUIDANCE.md"
    protocol.write_text(PART.replace("Words.", "Other words."), encoding="utf-8")
    assert locking.moved(lock, arena_lock, protocol) == ([], [])
    protocol.write_text(PART.replace("The rule.", "Another rule."), encoding="utf-8")
    assert locking.moved(lock, arena_lock, protocol)[0] == ["docs/GUIDANCE.md, Part I"]


# ---------- the score ----------

def outcomes_where(arena_lock, factor, n=None):
    """Made-up outcomes: the company's made-up number times `factor`."""
    middle = {(r["code"], r["target"]): (r["q"][locking.MIDDLE], r["scale"]) for r in arena_lock.rows if r["entrant"] == "rest"}
    out = []
    for c in arena_lock.meta["companies"]:
        for t in arena.TARGETS:
            if c[t] is None:
                continue
            q, scale = middle[c["code"], t]
            value = factor * 1.01 * (float(np.exp(q)) if t == "R" else float(q * scale))
            out.append(arena_score.Outcome(c, t, arena_score.SCORED, "", value, "2027-06-20", "X") if n is None or len(out) < n
                       else arena_score.Outcome(c, t, arena_score.WAITING))
    return out


def industry(code):
    return code[:2]


def test_before_the_close_only_the_count_is_given(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0, 60), industry, closed=False)
    assert [c["verdict"] for c in result["claims"]] == ["open", "open"] and result["claims"][0]["scored"] > 0
    assert "mean_z" not in json.dumps(result) and "nothing is compared before" in score.sentence(result)
    empty = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0, 0), industry, closed=False)
    assert empty["claims"][0]["verdict"] == "no_outcome"


def test_a_company_that_is_always_right_is_closer_that_year_and_opens_the_second_claim(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0), industry, closed=True)
    assert [c["verdict"] for c in result["claims"]] == [compare.CLOSER, compare.CLOSER]
    assert result["claims"][0]["mean_z"] == pytest.approx(1, abs=0.01) and result["claims"][0]["n"] == 102
    assert result["weight_of_the_model"]["R"]["weight"] == pytest.approx(0, abs=0.01)
    assert result["outside_the_evidence"]["R"] == {"year_ended_before_lock": 17, "outside_the_arenas_evidence": 4}


def test_the_second_claim_stays_shut_when_the_first_did_not_come_out(tmp_path, arena_lock):
    lock = make(tmp_path, arena_lock, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1 / 1.01), industry, closed=True)          # the plain sum is exactly right
    assert [c["verdict"] for c in result["claims"]] == [compare.OTHER, "not_opened"]
    assert "the second side was closer" in score.sentence(result)


def test_too_few_outcomes_give_no_verdict(tmp_path, arena_lock):
    result = score.score(make(tmp_path, arena_lock, rows_of(arena_lock)), arena_lock, outcomes_where(arena_lock, 1.0, 90), industry, closed=True)
    assert 3 < result["claims"][0]["n"] < config.MIN_SCORED
    assert result["claims"][0]["verdict"] == compare.TOO_FEW


def test_the_claims_are_named_by_hand_and_their_entrants_are_in_the_arenas_lock(arena_lock):
    named = {(c["target"], c["entrant"]) for c in arena_lock.meta["claims"]}
    assert ("R", "hier") in named and ("O", "pool") in named and config.PARTNER == {"R": "hier", "O": "pool"}
    assert not set(locking.CODE) - {p.relative_to(locking.ROOT).as_posix() for p in locking.ROOT.glob("*/*.py")}


def test_nothing_is_locked_yet():
    """Goes when the lock of fiscal 2026 is made, together with the word "draft" in docs/GUIDANCE.md."""
    assert not list(locking.RECORD.glob("20*")) and score.main([]) == 0
