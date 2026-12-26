"""The boosted quantiles: what they must and must not find in made-up company-years."""
import datetime as dt

import numpy as np

from arena import config, trees
from arena.cases import Case, Finished, Known


def made_up(rule, companies=80, years=6, seed=1):
    """Company-years whose error around the carry line is `rule(y, rng)`; -> (known, season, open cases)."""
    rng = np.random.default_rng(seed)
    rows, open_cases, everything = [], [], []
    for i in range(companies):
        before = 0.1
        for t in range(years + 1):
            end, day = dt.date(2015 + t, 3, 31), dt.date(2014 + t, 11, 1)
            y = float(rng.normal(0, 0.1))
            w = before - 0.5 * y + rule(y, rng)
            case = Case("R", f"c{i:02d}", f"s{i % 4}", end, 2014 + t, day, t >= 4, before, y, 1e11, 1e11, 0.0, 2e11, "d")
            everything.append(case)
            if t < years:
                rows.append(Finished(case.code, case.sector, end, case.cohort, case.half, w, before, y))
            else:
                open_cases.append((case, w))
    return Known(dt.date(2020, 8, 1), tuple(rows)), trees.Season(everything, "R"), open_cases


def test_with_nothing_to_find_it_chooses_few_rounds_and_keeps_its_ranges():
    known, season, new = made_up(lambda y, rng: rng.normal(0, 0.03))
    fit = trees.fit(known, season)
    q = fit.quantiles([case for case, _ in new])
    truth = np.array([w for _, w in new])
    assert fit.rounds <= 25
    assert 0.68 < np.mean((truth >= q[:, 1]) & (truth <= q[:, 17])) < 0.92
    assert (np.diff(q, axis=1) >= 0).all()


def test_it_finds_a_spread_that_depends_on_the_change():
    known, season, new = made_up(lambda y, rng: rng.normal(0, 0.01 if y < 0 else 0.08), companies=150)
    fit = trees.fit(known, season)
    width = np.ptp(fit.quantiles([case for case, _ in new])[:, [1, 17]], axis=1)
    rise = np.array([case.y > 0.02 for case, _ in new])
    fall = np.array([case.y < -0.02 for case, _ in new])
    assert fit.rounds > 0 and np.median(width[rise]) > 2 * np.median(width[fall])


def test_a_companys_own_history_sets_its_width_and_ends_before_the_year():
    known, season, new = made_up(lambda y, rng: rng.normal(0, 0.02))
    wild = Known(known.day, tuple(Finished(r.code, r.sector, r.fy_end, r.cohort, r.half, r.w + (0.3 if r.cohort % 2 else -0.3), r.before, r.y)
                                  if r.code == "c00" else r for r in known.rows))
    fit = trees.fit(wild, season)
    calm, stirred = new[1][0], new[0][0]
    assert np.ptp(fit.quantiles([stirred])) > 2 * np.ptp(fit.quantiles([calm]))
    first = min(r.fy_end for r in wild.rows)
    assert fit._spread("c00", first) == (fit.common, 0)


def test_the_choice_is_made_on_later_years_than_it_was_fitted_on(monkeypatch):
    seen = []
    real = trees._boost

    class Spy:
        def __init__(self, level, rounds, depth):
            self.model = real(level, rounds, depth)

        def fit(self, x, ratio):
            seen.append(("fit", set(x[:, 8])))
            self.model.fit(x, ratio)
            return self

        def staged_predict(self, x):
            seen.append(("ask", set(x[:, 8])))
            return self.model.staged_predict(x)

    monkeypatch.setattr(trees, "_boost", Spy)
    rng = np.random.default_rng(1)
    cohorts = np.repeat(np.arange(5), 40)
    x = np.column_stack([rng.normal(size=(200, 8)), cohorts])
    trees.tune(x, rng.normal(size=200), cohorts)
    pairs = list(zip(seen[::2], seen[1::2]))
    assert len(pairs) == config.TREES_TUNE_YEARS * len(config.TREES_TUNE_LEVELS) * len(config.TREES_DEPTHS)
    assert all(max(fitted[1]) < min(asked[1]) for fitted, asked in pairs)
