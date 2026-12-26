"""The yearly evidence of docs/ARENA.md, section 6: its arithmetic, its guarantee, and the numbers the protocol quotes."""
import json
import math
import re
from pathlib import Path

import numpy as np
import pytest
from scipy import integrate

from arena import sequential as sq
from arena import sequential_power as power

ROOT = Path(__file__).resolve().parents[1]
PAST = [0.1376, 0.0159, 0.2434, 0.2966, 0.1752, 0.1422, 0.1349]


def test_no_closed_year_is_no_evidence():
    assert sq.evidence([], PAST) == 1.0


def test_the_ratio_is_the_integral_it_claims_to_be():
    years = [0.2, 0.05]
    ss, df = sq.scatter(PAST)
    ss *= sq.INFLATE ** 2

    def likelihood(theta: float) -> float:
        f = lambda s: s ** -(df + len(years) + 1) * math.exp(-(ss + sum((x - theta * s) ** 2 for x in years)) / (2 * s * s))   # noqa: E731
        return integrate.quad(f, 1e-3, 5, points=[0.05, 0.1, 0.2], limit=400)[0]

    want = np.mean([likelihood(t) for t in sq.THETAS]) / likelihood(0.0)
    assert sq.evidence(years, PAST) == pytest.approx(want, rel=1e-6)


def test_units_do_not_matter_and_the_past_mean_is_not_used():
    base = sq.evidence([0.2, 0.1], PAST)
    assert sq.evidence([2.0, 1.0], [10 * x for x in PAST]) == pytest.approx(base, rel=1e-9)
    assert sq.evidence([0.2, 0.1], [x - 0.5 for x in PAST]) == pytest.approx(base, rel=1e-9)


def test_against_is_the_mirror():
    assert sq.evidence_against([-0.2, -0.1], PAST) == pytest.approx(sq.evidence([0.2, 0.1], PAST), rel=1e-9)
    assert sq.evidence([-0.2, -0.1], PAST) < 1


def test_under_the_null_the_ratio_averages_one_without_the_widening(monkeypatch):
    monkeypatch.setattr(sq, "INFLATE", 1.0)
    rng = np.random.default_rng(5)
    past, new = rng.normal(3.0, 2.0, (60_000, 7)), rng.normal(0.0, 2.0, (60_000, 2))
    ss = ((past - past.mean(1, keepdims=True)) ** 2).sum(1)
    for years in (1, 2):
        values = np.exp(power.many_log_evidence(new[:, :years], ss, 6))
        assert values.mean() == pytest.approx(1.0, abs=5 * values.std() / math.sqrt(len(values)))
        assert values.std() / math.sqrt(len(values)) < 0.05


def test_the_fast_version_equals_the_one_that_scores():
    rng = np.random.default_rng(6)
    years, past = rng.normal(0.1, 0.1, (50, 3)), rng.normal(0.1, 0.1, (50, 7))
    ss = np.array([sq.scatter(p)[0] for p in past])
    fast = power.many_log_evidence(years, ss, 6)
    assert fast == pytest.approx([sq.log_evidence(y, p) for y, p in zip(years, past)], abs=1e-6)


def test_a_company_cannot_outweigh_the_others():
    z = sq.relative_score(np.array([1.0, 0.0, 3.0, 0.0]), np.array([1.0, 2.0, 1.0, 0.0]))
    assert z.tolist() == [0.0, 1.0, -0.5, 0.0]


def test_the_committed_simulation_is_what_the_program_gives():
    kept = json.loads((ROOT / "arena" / "record" / "power.json").read_text(encoding="utf-8"))
    past = power.past_scores()
    assert [kept["past"]["mean_z_by_year"][str(y)] for y in range(2019, 2026)] == PAST
    assert (power.SEED, power.STUDIES, list(sq.THETAS), sq.INFLATE, sq.NEEDED) == (
        kept["seed"], kept["studies"], kept["thetas"], kept["inflate"], kept["needed"])
    row = kept["false_alarms"][4]
    assert power.simulate(row["world"], 0.0, row["selected"], past, power.stream(4)) == row     # one row of 19, exactly
    assert power.markdown(kept) == (ROOT / "arena" / "record" / "power.md").read_text(encoding="utf-8")


def test_the_protocol_quotes_the_simulation():
    text = (ROOT / "docs" / "ARENA.md").read_text(encoding="utf-8")
    kept = json.loads((ROOT / "arena" / "record" / "power.json").read_text(encoding="utf-8"))
    assert ", ".join(f"{x:.4f}" for x in PAST) in text
    names = {"normal": "luck is normal", "resampled": "luck is one of the seven", "break": "one year in five breaks",
             "persist": "luck carries over", "doubled": "the new years are twice"}
    for world, words in names.items():
        line = next(row for row in text.splitlines() if row.startswith("| " + words))
        quoted = [float(v) for v in re.findall(r"([\d.]+)%", line)]
        rows = {r["selected"]: r["reached_by_year"] for r in kept["false_alarms"] if r["world"] == world}
        assert quoted == [round(100 * rows[s][k], 1) for s in (False, True) for k in (2, 5)], world
    for mean in ("0.164", "0.123", "0.082"):
        line = next(row for row in text.splitlines() if row.startswith(f"| {mean}"))
        cells = [[float(v) for v in re.findall(r"\d+", cell)] for cell in line.split("|")[2:6]]
        rows = [r["reached_by_year"] for r in kept["power"] if f"{r['mean']:.3f}" == mean]
        for cell, year in zip(cells, (0, 1, 2, 5)):
            values = [round(100 * r[year]) for r in rows]
            assert (cell[0], cell[-1]) == (min(values), max(values)), (mean, year + 1)
