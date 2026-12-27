"""The test on unseen companies (guidance/unseen.py), on made-up markets: what it finds, what it does not, and what it refuses."""
import numpy as np
import pandas as pd
import pytest

from guidance import unseen


def market(edge=1.0, companies=300, industries=30, year_luck=0.0, seed=1, years=unseen.YEARS):
    """`edge`: hier's typical error as a share of the other side's. `year_luck`: how far that share swings from year to year, in logs."""
    rng = np.random.default_rng(seed)
    shape = np.linspace(-1.64, 1.64, 19)
    rows = []
    for y in years:
        swing = np.exp(rng.normal(0, year_luck))
        for k in range(companies):
            for target, other in (("O", "rest"), ("R", "share")):
                truth = rng.normal()
                for name, size in (("hier", edge * swing), (other, 1.0)):
                    q = truth + rng.normal(0, size) + size * shape
                    rows.append((y, f"c{k}", f"i{k % industries}", target, name, truth, *q))
    return pd.DataFrame(rows, columns=list(unseen.NEEDED))


@pytest.fixture(scope="module")
def equal():
    return market()


def test_an_edge_is_found_and_so_is_its_opposite():
    assert [c["verdict"] for c in unseen.report(market(edge=0.7, companies=120))["claims"]] == [unseen.HOLDS] * 2
    assert [c["verdict"] for c in unseen.report(market(edge=1.4, companies=120))["claims"]] == [unseen.OTHER] * 2


def test_two_equals_cannot_be_told_apart(equal):
    claims = unseen.report(equal)["claims"]
    assert [c["verdict"] for c in claims] == [unseen.CANNOT_TELL] * 2


def test_every_year_weighs_the_same_whatever_its_number_of_companies(equal):
    p = unseen.pairs(equal, "O", "hier", "rest")
    thin = p[(p.year != 2019) | p.code.isin([f"c{k}" for k in range(30)])]
    assert unseen.over_the_years(thin).mean_z == pytest.approx(float(np.mean([thin[thin.year == y].z.mean() for y in unseen.YEARS])))


def test_a_common_swing_of_a_year_does_not_widen_the_interval():
    """It must not: the claim is about these years. This is what the page has to say aloud."""
    calm, wild = (unseen.over_the_years(unseen.pairs(market(year_luck=s, companies=150), "O", "hier", "rest")) for s in (0.0, 0.6))
    assert (wild.high - wild.low) < 1.5 * (calm.high - calm.low)


def test_the_interval_is_the_text_book_one_with_one_year_and_every_company_its_own_industry():
    p = unseen.pairs(market(companies=40, industries=40, years=(2019,)), "O", "hier", "rest")
    f = unseen.over_the_years(p)
    assert (f.high - f.low) / 2 == pytest.approx(float(p.z.std(ddof=1) / np.sqrt(40) * unseen.stats.t.ppf(0.9875, 39)))


def test_too_few_years_or_industries_give_no_verdict():
    good = market(edge=0.5, companies=60)
    assert unseen.report(good[good.year > 2019])["claims"][0]["verdict"] == unseen.TOO_FEW
    assert unseen.report(market(edge=0.5, companies=60, industries=8))["claims"][0]["verdict"] == unseen.TOO_FEW


def test_what_is_refused(equal):
    with pytest.raises(ValueError, match="missing"):
        unseen.pairs(equal.drop(columns="industry"), "O", "hier", "rest")
    with pytest.raises(ValueError, match="twice"):
        unseen.pairs(pd.concat([equal, equal.head(4)]), "O", "hier", "rest")
    with pytest.raises(ValueError, match="not in order"):
        unseen.pairs(equal.assign(q50=99.0), "O", "hier", "rest")
    broken = equal.copy()
    broken.loc[broken.index[0], "truth"] += 1e-9
    with pytest.raises(ValueError, match="different outcomes"):
        unseen.pairs(broken, "O", "hier", "rest")


def test_the_groups_add_up_to_the_whole(equal):
    p = unseen.pairs(equal, "R", "hier", "share")
    for column in ("year", "industry"):
        rows = unseen.groups(p, [column])
        assert sum(r["n"] for r in rows) == len(p)
        assert sum(r["n"] * r["mean_z"] for r in rows) / len(p) == pytest.approx(p.z.mean(), abs=1e-4)
