"""The second lock and its score on MADE-UP company numbers: round values that no company said, beside the arena's real, locked forecasts."""
import csv
import datetime as dt
import io
import json

import numpy as np
import pytest

from arena import locking as arena, score as arena_score
from arena.locking import LockError
from guidance import compare, config, locking, score

DAY = dt.date(2027, 1, 15)
PART = "# Title\n\n# Part I. Protocol\n\nThe rule.\n\n---\n\n# Part II. Later\n\nWords.\n"


@pytest.fixture(scope="module")
def arena_lock():
    return arena.read(arena.RECORD / "2026")


def rows_of(arena_lock, **changes):
    """One made-up row per company-year: the locked plain sum, one per cent higher, as if the company had said it on the day of its report."""
    middle = {(r["code"], r["target"]): (r["q"][locking.MIDDLE], r["scale"]) for r in arena_lock.rows if r["entrant"] == "rest"}
    out = []
    for c in arena_lock.meta["companies"]:
        for t in arena.TARGETS:
            if c[t] is None:
                continue
            q, scale = middle[c["code"], t]
            value = round(1.01 * (float(np.exp(q)) if t == "R" else float(q * scale)), -6)
            row = dict(code=c["code"], fy_end=c["fy_end"], target=t, kind="point", low=value, high=value, unit=1_000_000, ytd_actual=c[t]["ytd"], label="made up",
                       standard=c["standard"], said_on=c["made"], first_on=c["made"], url="https://example.invalid/", document_sha256="0" * 64, agreed="yes", note="MADE UP")
            row.update(changes.get(f"{t}{c['code']}", {}))
            out.append(row)
    return out


def text_of(rows):
    held = io.StringIO()
    writer = csv.DictWriter(held, locking.COLUMNS, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return held.getvalue()


def make(tmp_path, rows, day=DAY, name="2026"):
    (tmp_path / "numbers.csv").write_text(text_of(rows), encoding="utf-8")
    (tmp_path / "GUIDANCE.md").write_text(PART, encoding="utf-8")
    return locking.create(tmp_path / name, tmp_path / "numbers.csv", day, protocol=tmp_path / "GUIDANCE.md", rehearsal=True)


NOTHING = dict(low="", high="", ytd_actual="", said_on="", first_on="", url="", document_sha256="", unit="")


def test_who_is_in_and_who_is_not_and_why(tmp_path, arena_lock):
    ytd = next(c for c in arena_lock.meta["companies"] if c["code"] == "7203")["R"]["ytd"]
    lock = make(tmp_path, rows_of(arena_lock, R7203={"ytd_actual": ytd + 2_000_000}, R7267={"kind": "none", **NOTHING}, R7201={"kind": "not_reached", **NOTHING}, R7202={"kind": "words", **NOTHING},
                                  R7269={"agreed": "no"}, R7270={"said_on": "2026-12-20"}, R7261={"ytd_actual": ""}))
    why = {(c["code"], c["target"]): c["why_not"] for c in lock.meta["companies"]}
    assert [why[c, "R"] for c in ("7203", "7267", "7201", "7202", "7269", "7270", "7261")] == \
        ["another_measure", "company_gives_none", "not_read", "words_only", "readers_differ", "said_after_the_day", "another_measure"]
    assert why["2503", "R"] == "year_ended_before_lock"                  # Kirin: 31 December, and the lock is of 15 January
    assert why["2695", "R"] == "outside_the_arenas_evidence"
    assert why["6758", "R"] is None
    assert sum(v is None for (_, t), v in why.items() if t == "R") == 119 - 17 - 7
    assert ("company", "7203", "R") not in lock.points and ("company", "6758", "R") in lock.points


def test_a_december_company_counts_only_if_the_lock_is_made_before_its_year_ends(tmp_path, arena_lock):
    lock = make(tmp_path, rows_of(arena_lock), day=dt.date(2026, 12, 30))
    assert sum(c["why_not"] is None for c in lock.meta["companies"] if c["target"] == "R") == 119
    assert sum(c["why_not"] is None for c in lock.meta["companies"] if c["target"] == "O") == 112


def test_a_range_is_taken_at_its_middle_in_yen_and_half_and_half_lies_between(tmp_path, arena_lock):
    lock = make(tmp_path, rows_of(arena_lock, R6758={"kind": "range", "low": 10e12, "high": 12e12}))
    own = lock.points["company", "6758", "R"]
    model = next(r["q"][locking.MIDDLE] for r in arena_lock.rows if (r["entrant"], r["code"], r["target"]) == ("hier", "6758", "R"))
    assert own == pytest.approx(np.log(11e12)) and lock.points["half_and_half", "6758", "R"] == pytest.approx((own + model) / 2)


def test_the_lock_names_every_file_it_stands_on(tmp_path, arena_lock):
    named = make(tmp_path, rows_of(arena_lock)).meta["read"]
    assert {"numbers.csv", "GUIDANCE.md", "arena/record/2026/forecasts.csv", "arena/record/2026/lock.json", *locking.CODE} == set(named)
    assert named["arena/record/2026/forecasts.csv"] == arena_lock.meta["forecasts_sha256"]


def test_what_is_refused(tmp_path, arena_lock):
    rows = rows_of(arena_lock)
    for wrong in (rows[1:], rows + rows[:1], [{**rows[0], "code": "0000"}, *rows[1:]], [{**rows[0], "fy_end": "2025-12-31"}, *rows[1:]],
                  [{**rows[0], "url": ""}, *rows[1:]], [{**rows[0], "high": 9e15}, *rows[1:]], [{**rows[0], "kind": "none"}, *rows[1:]]):
        with pytest.raises(LockError):
            make(tmp_path, wrong)
        assert not (tmp_path / "2026").exists()
    with pytest.raises(LockError, match="no lock after"):
        make(tmp_path, rows, day=dt.date(2027, 2, 1))
    make(tmp_path, rows)
    with pytest.raises(LockError, match="locked once"):
        make(tmp_path, rows)


@pytest.mark.parametrize("name", locking.FILES)
def test_a_changed_byte_is_noticed(tmp_path, arena_lock, name):
    make(tmp_path, rows_of(arena_lock))
    path = tmp_path / "2026" / name
    path.write_bytes(path.read_bytes().replace(b"0", b"1", 1))
    with pytest.raises(LockError, match="altered"):
        locking.read(tmp_path / "2026")


def test_a_changed_protocol_is_noticed_and_a_changed_second_part_is_not(tmp_path, arena_lock):
    lock = make(tmp_path, rows_of(arena_lock))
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
    lock = make(tmp_path, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0, 60), industry, closed=False)
    assert [c["verdict"] for c in result["claims"]] == ["open", "open"] and result["claims"][0]["scored"] > 0
    assert "mean_z" not in json.dumps(result) and "nothing is compared before" in score.sentence(result)
    empty = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0, 0), industry, closed=False)
    assert empty["claims"][0]["verdict"] == "no_outcome"


def test_a_company_that_is_always_right_is_closer_that_year_and_opens_the_second_claim(tmp_path, arena_lock):
    lock = make(tmp_path, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1.0), industry, closed=True)
    assert [c["verdict"] for c in result["claims"]] == [compare.CLOSER, compare.CLOSER]
    assert result["claims"][0]["mean_z"] == pytest.approx(1, abs=0.01) and result["claims"][0]["n"] == 102
    assert result["weight_of_the_model"]["R"]["weight"] == pytest.approx(0, abs=0.01)
    assert result["outside_the_evidence"]["R"] == {"year_ended_before_lock": 17, "outside_the_arenas_evidence": 4}


def test_the_second_claim_stays_shut_when_the_first_did_not_come_out(tmp_path, arena_lock):
    lock = make(tmp_path, rows_of(arena_lock))
    result = score.score(lock, arena_lock, outcomes_where(arena_lock, 1 / 1.01), industry, closed=True)          # the plain sum is exactly right
    assert [c["verdict"] for c in result["claims"]] == [compare.OTHER, "not_opened"]
    assert "the second side was closer" in score.sentence(result)


def test_too_few_outcomes_give_no_verdict(tmp_path, arena_lock):
    result = score.score(make(tmp_path, rows_of(arena_lock)), arena_lock, outcomes_where(arena_lock, 1.0, 90), industry, closed=True)
    assert 3 < result["claims"][0]["n"] < config.MIN_SCORED
    assert result["claims"][0]["verdict"] == compare.TOO_FEW


def test_the_claims_are_named_by_hand_and_their_entrants_are_in_the_arenas_lock(arena_lock):
    named = {(c["target"], c["entrant"]) for c in arena_lock.meta["claims"]}
    assert ("R", "hier") in named and ("O", "pool") in named and config.PARTNER == {"R": "hier", "O": "pool"}
    assert not set(locking.CODE) - {p.relative_to(locking.ROOT).as_posix() for p in locking.ROOT.glob("*/*.py")}


def test_nothing_is_locked_yet():
    """Goes when the lock of fiscal 2026 is made, together with the word "draft" in docs/GUIDANCE.md."""
    assert not list(locking.RECORD.glob("20*")) and score.main([]) == 0
