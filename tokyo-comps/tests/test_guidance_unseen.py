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
                    rows.append((y, f"c{k}", f"{y + 1}-03-31", f"i{k % industries}", target, name, 1e9 * (1 + k), k % 9 == 0, k % 2 == 0, truth, *q))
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


def test_each_third_holds_a_third_of_every_year_by_last_years_sales(equal):
    p = unseen.pairs(equal, "O", "hier", "rest")
    assert p.groupby(["year", "size"]).size().unique().tolist() == [100]
    sales = p.groupby("size").last_sales.agg(["min", "max"])
    assert sales.loc["smallest third", "max"] < sales.loc["middle third", "min"] and sales.loc["middle third", "max"] < sales.loc["largest third", "min"]


def test_two_years_that_end_in_one_fiscal_year_are_two_and_stop_nothing(equal):
    """A company that moves its closing day; before, the whole report ended in an error, after the one opening."""
    more = equal[(equal.year == 2020) & (equal.code == "c1")].assign(fy_end="2020-12-31")
    assert len(unseen.pairs(pd.concat([equal, more]), "O", "hier", "rest")) == len(unseen.pairs(equal, "O", "hier", "rest")) + 1


def test_a_market_too_thin_for_a_verdict_gives_one_all_the_same():
    thin = market(companies=20, industries=1)
    claim = unseen.report(thin)["claims"][0]
    assert claim["verdict"] == unseen.TOO_FEW and claim["found"]["low"] is None and "no interval" in unseen.tables(unseen.report(thin))
    none = unseen.report(thin[thin.target == "R"])
    assert none["claims"][0]["found"] is None and "No company-year." in unseen.tables(none)
    assert unseen.report(thin.iloc[:0])["claims"][1]["verdict"] == unseen.TOO_FEW


def test_companies_set_apart_are_in_no_claim_and_no_group(equal):
    whole, less = unseen.report(equal)["claims"][0], unseen.report(equal, apart={"c1", "c2"})["claims"][0]
    assert less["found"]["companies"] == whole["found"]["companies"] - 2 and less["apart"][0]["companies"] == 2 and not whole["apart"]
    assert sum(g["n"] for g in less["groups"] if g["by"] == "size") == less["found"]["n"]


def test_the_groups_add_up_to_the_whole(equal):
    p = unseen.pairs(equal, "R", "hier", "share")
    for column in ("year", "industry"):
        rows = unseen.groups(p, [column])
        assert sum(r["n"] for r in rows) == len(p)
        assert sum(r["n"] * r["mean_z"] for r in rows) / len(p) == pytest.approx(p.z.mean(), abs=1e-4)


def test_a_new_model_is_tested_only_where_the_old_claim_came_out():
    def with_new(frame, size):
        """The new model beside `hier`: as far off as `size` times the other side's typical error."""
        rng, shape = np.random.default_rng(9), np.linspace(-1.64, 1.64, 19)
        new = frame[frame.entrant == "hier"].assign(entrant="new")
        new[unseen.QCOLS] = new.truth.to_numpy()[:, None] + rng.normal(0, size, len(new))[:, None] + size * shape
        return pd.concat([frame, new], ignore_index=True)
    good = market(edge=0.7, companies=120)
    found = lambda frame: {c["id"]: c["verdict"] for c in unseen.report(frame)["claims"]}              # noqa: E731
    assert found(with_new(good, 0.4)) == {"U1": unseen.HOLDS, "U2": unseen.HOLDS, "N1": unseen.BETTER, "N2": unseen.BETTER}
    assert found(with_new(good, 1.4))["N1"] == unseen.WORSE and found(with_new(good, 0.7))["N2"] == unseen.CANNOT_TELL
    shut = unseen.report(with_new(market(edge=1.4, companies=120), 0.4))
    assert [c["verdict"] for c in shut["claims"]] == [unseen.OTHER, unseen.OTHER, unseen.NOT_TESTED, unseen.NOT_TESTED]
    assert shut["claims"][2]["found"]["mean_z"] > 0 and "not tested" in unseen.tables(shut)
    one = with_new(good, 0.4)
    assert set(found(one[(one.entrant != "new") | (one.target == "O")])) == {"U1", "U2", "N1"}, "at most one figure may have a new model"
