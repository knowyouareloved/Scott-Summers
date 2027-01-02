"""The frozen models of the whole market (docs/SCALE.md, Part III): the three checks that have to hold before the files count, on the 136."""
import dataclasses
import datetime as dt
import gzip
import io
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from guidance import opening, unseen
from guidance.scale import boost, frozen, study
from lab.study import sha256

ROOT = Path(__file__).resolve().parents[1]
YEAR = 2023
PLAN = dataclasses.replace(study.REAL, warmup=200, draws=300)


@pytest.fixture(scope="module")
def source():
    return study.frozen(ROOT / "data" / "inyear", ROOT / "nowcast" / "out" / "real")


@pytest.fixture(scope="module")
def hidden(source):
    day = dt.date(YEAR, *study.FIT_DAY)
    codes = sorted({c.code for c in study._open(source, "R", YEAR, day)})
    return set(codes[::6])


@pytest.fixture(scope="module", params=["R", "O"])
def asked(request, source, hidden, tmp_path_factory):
    """One figure: what run B's program says about the hidden companies, and what the files say, read back from disk."""
    target, day = request.param, dt.date(YEAR, *study.FIT_DAY)
    both = source.known(day)
    cases = [c for c in study._open(source, target, YEAR, day) if c.code in hidden]
    teachers = {row.code for row in (both.sales if target == "R" else both.profit).rows} - hidden
    theirs, _ = study.forecasts(both, target, teachers, cases, study._reported(source.cases, day, cases), PLAN, study.seed_of("test", target))
    path = tmp_path_factory.mktemp("frozen") / f"{target}.npz"
    frozen.write(path, frozen.learn(source, target, YEAR, "both", PLAN, hidden))
    return target, both, cases, theirs, frozen.read(path), {(c.target, c.code, c.fy_end): c for c in source.cases}


def own_of(both, code):
    return {"R": both.sales.by_code().get(code, []), "O": both.profit.by_code().get(code, [])}


def partner_of(everything, case):
    return {t: everything.get((t, case.code, case.fy_end)) for t in ("R", "O")}


def test_the_learner_through_the_file_gives_the_same_digits(asked):
    target, both, cases, theirs, known, everything = asked
    only = dataclasses.replace(known, tree=None)
    for k, case in enumerate(cases):
        assert np.allclose(only.ask(own_of(both, case.code), case, partner_of(everything, case)), theirs["boost"][k], rtol=0, atol=1e-10), case.code


def test_the_tree_through_the_file_is_the_same_forecast_up_to_the_samplers_noise(asked):
    target, both, cases, theirs, known, everything = asked
    only = dataclasses.replace(known, boost=None)
    ours = np.array([only.ask(own_of(both, c.code), c, partner_of(everything, c)) for c in cases])
    wide = theirs["tree"][:, 17] - theirs["tree"][:, 1]
    apart = np.abs(ours - theirs["tree"])[:, [1, 4, 9, 14, 17]] / wide[:, None]
    assert np.median(apart) < 0.05 and np.median(apart, axis=0).max() < 0.1, np.median(apart, axis=0)
    assert np.median((ours[:, 17] - ours[:, 1]) / wide) == pytest.approx(1, abs=0.07)


def test_nothing_of_another_company_and_nothing_later_moves_a_forecast(asked):
    target, both, cases, theirs, known, everything = asked
    case = cases[0]
    first = known.ask(own_of(both, case.code), case, partner_of(everything, case))
    for other in cases[1:4]:
        known.ask(own_of(both, other.code), other, partner_of(everything, other))
    assert np.array_equal(first, known.ask(own_of(both, case.code), case, partner_of(everything, case)))
    later = dataclasses.replace(case, truth=99.0, truth_filed_on=dt.date(2030, 1, 1))
    assert np.array_equal(first, known.ask(own_of(both, case.code), later, partner_of(everything, case)))


def test_an_industry_and_a_year_the_fit_has_not_met_are_drawn_from_their_population(asked):
    target, both, cases, theirs, known, everything = asked
    case = dataclasses.replace(cases[0], sector="an industry of its own", cohort=2040)
    own = {t: [dataclasses.replace(r, sector=case.sector) for r in rows] for t, rows in own_of(both, case.code).items()}
    q = known.ask(own, case, {t: None if c is None else dataclasses.replace(c, sector=case.sector, cohort=2040) for t, c in partner_of(everything, case).items()})
    assert np.isfinite(q).all() and (np.diff(q) >= 0).all()
    nobody = known.ask({}, case, {target: case, "O" if target == "R" else "R": None})
    assert np.isfinite(nobody).all() and nobody[17] - nobody[1] > 0


def test_the_trees_as_numbers_are_the_librarys_own(source, hidden):
    day = dt.date(YEAR, *study.FIT_DAY)
    both = source.known(day)
    learner = boost.fit(both, source.cases, {r.code for r in both.sales.rows}, ("O",))
    known = frozen.keep_boost(learner, "O")
    rng = np.random.default_rng(1)
    x = rng.normal(0, 2, (500, len(boost.FEATURES))).astype(np.float32)
    x[rng.random(x.shape) < 0.2] = np.nan
    assert np.array_equal(frozen.grow(known, x), np.stack([m.predict(x) for m in learner.models["O"]], axis=1))


def test_a_company_without_a_finished_year_is_news_too(source):
    """Found on the 1,734: left out, it moved the median of its industry, and with it other forecasts."""
    day = dt.date(YEAR, *study.FIT_DAY)
    code = study._open(source, "O", YEAR, day)[0].code
    both = source.known(day)
    bare = dataclasses.replace(both, sales=dataclasses.replace(both.sales, rows=tuple(r for r in both.sales.rows if r.code != code), _by_code={}),
                               profit=dataclasses.replace(both.profit, rows=tuple(r for r in both.profit.rows if r.code != code), _by_code={}))
    new = study.Source(source.at, source.cases, "without its past", {day: bare})
    count = lambda known: len(known.boost.news[("O", YEAR, None)][0])                                # noqa: E731
    assert count(frozen.learn(new, "O", YEAR, "boost", PLAN)) == count(frozen.learn(new, "O", YEAR, "boost", PLAN, {code})) + 1


def test_a_file_cannot_bring_a_program(tmp_path):
    bad = tmp_path / "bad.npz"
    np.savez(bad, model=np.array([print], dtype=object))
    with pytest.raises(ValueError):
        frozen.read(bad)


# ---------- in the one opening ----------

@pytest.fixture(scope="module")
def held(source, tmp_path_factory):
    """All seven years of both figures, learned from the 136 with few draws, as guidance/scale/frozen.py writes them."""
    folder, plan = tmp_path_factory.mktemp("held"), dataclasses.replace(PLAN, warmup=40, draws=40)
    figures = {}
    for target, model in (("O", "both"), ("R", "tree")):
        files = {}
        for year in unseen.YEARS:
            frozen.write(folder / f"{target}-{year}.npz", frozen.learn(source, target, year, model, plan))
            files[str(year)] = {"file": f"{target}-{year}.npz", "sha256": sha256(folder / f"{target}-{year}.npz")}
        figures[target] = {"model": model, "files": files}
    (folder / "index.json").write_text(json.dumps({"figures": figures, "code_sha256": {}}))
    return folder


def test_the_opening_with_new_models_and_the_old_claims_do_not_move(held, tmp_path):
    given = opening.prepare(tmp_path / "market")
    result = opening.run(**given, new=held, say=lambda *a: None)
    assert [c["id"] for c in result["claims"]] == ["U1", "U2", "N1", "N2"]
    f = pd.read_csv(io.BytesIO(gzip.decompress((given["out"] / "forecasts.csv.gz").read_bytes())), dtype={"code": str}, keep_default_na=False)
    old = f[f.entrant != "new"]
    assert unseen.report(old, set())["claims"] == [{**c} for c in result["claims"][:2]], "the old claims as they are without the new models"
    new, hier = f[f.entrant == "new"], f[f.entrant == "hier"]
    assert len(new) > 50 and set(zip(new.target, new.code, new.fy_end)) <= set(zip(hier.target, hier.code, hier.fy_end))
    assert (pd.to_datetime(new.day) > pd.to_datetime(new.year.astype(str) + "-10-20")).all()
    late = pd.to_datetime(hier.day) > pd.to_datetime(hier.year.astype(str) + "-10-20")
    lost = sum(n for k, n in result["company_years_missing"].items() if k.startswith("new model") and "no forecast" in k)
    assert len(new) + lost == late.sum(), "every company-year is forecast or counted"
    for c, first in zip(result["claims"][2:], result["claims"][:2]):
        assert (c["verdict"] == unseen.NOT_TESTED) == (first["verdict"] != unseen.HOLDS) and c["b"] == "hier" and c["found"]["n"] == (new.target == c["target"]).sum()
    with pytest.raises(opening.Refused, match="the one opening is over"):
        opening.run(**given, new=held)


def test_a_changed_file_or_one_nobody_named_is_refused(held, tmp_path):
    folder = tmp_path / "frozen"
    folder.mkdir()
    for file in held.iterdir():
        (folder / file.name).write_bytes(file.read_bytes())
    assert set(frozen.load(folder)) == {"R", "O"}
    (folder / "O-2023.npz").write_bytes((folder / "O-2022.npz").read_bytes())
    with pytest.raises(ValueError, match="O-2023.npz is not the file"):
        frozen.load(folder)
    index = json.loads((folder / "index.json").read_text())
    index["figures"]["O"]["files"]["2023"]["sha256"] = sha256(folder / "O-2023.npz")
    (folder / "index.json").write_text(json.dumps(index))
    with pytest.raises(ValueError, match="something else than its name"):
        frozen.load(folder)
    assert frozen.load(tmp_path / "nothing") == {}


def test_the_protocol_has_to_name_the_new_files_too(held, tmp_path, monkeypatch):
    monkeypatch.setattr(opening, "NEW", str(held))
    names = opening.hashes()
    assert sum(name.endswith(".npz") and "O-" in name for name in names) == 7
    text = "".join(f"{v}  {k}\n" for k, v in names.items())
    assert opening.as_it_was(text) == names
    with pytest.raises(opening.Refused, match="does not name: .*O-2024.npz"):
        opening.as_it_was("".join(line for line in text.splitlines(True) if "O-2024" not in line))
