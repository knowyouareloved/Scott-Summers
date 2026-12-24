"""The whole chain on worlds whose answer is known: the registered rule says "better" where the pooled model truly
is, and does not where there is nothing to find. (Synthetic worlds from lab/synth.py; suggested by the paper's
author after doing the same by hand on twelve panels. One panel each here: about a minute.)"""
import pytest

from lab import backtest, methods, report, synth

POINTS = {**methods.BASELINES, "pool": methods.pool}


def verdicts(world: synth.World, seed: int) -> dict:
    facts, _ = synth.make(world, seed=seed)
    return report.build(backtest.run(facts, POINTS))


@pytest.fixture(scope="module")
def fading():
    # Margins that return quickly to a level of the company's own: "no change" and the sector are both wrong.
    return verdicts(synth.World(companies=120, sectors=6, first_cohort=2004, first_report=2008, phi_m=0.3, tau_m=0.04,
                                sigma_m=0.015, kappa_m=0.003, restate=0.0, ifrs=0.0, late=0.0, amend=0.0, asbj29_step=0.0,
                                no_margin_sector=False, filing_days=3), seed=3)


def test_where_the_pooled_model_truly_is_better_the_rule_says_so(fading):
    margin = fading["confirmatory"]["M"]
    assert margin["verdict"] == "better" and margin["passes_holm"]
    cell = fading["targets"]["M"]["1"]
    assert cell["methods"]["pool"]["skill"] > 0.08 and len(cell["cohorts"]) >= 10
    assert fading["ships"]["M"]["1"]["method"] == "pool" and fading["ships"]["M"]["1"]["kept"]
    assert fading["ships"]["P"]["1"]["method"] == "simple"          # profit needs growth to be kept as well


def test_where_there_is_nothing_to_find_it_does_not():
    walk = verdicts(synth.World(companies=120, sectors=6, first_cohort=2004, first_report=2008, phi_m=0.98, tau_m=0.0,
                                sigma_m=0.015, kappa_m=0.003, phi_g=0.0, tau_g=0.0, restate=0.0, ifrs=0.0, late=0.0, amend=0.0,
                                asbj29_step=0.0, no_margin_sector=False, filing_days=3), seed=4)
    assert walk["confirmatory"]["M"]["verdict"] != "better" and walk["confirmatory"]["G"]["verdict"] != "better"
    assert abs(walk["targets"]["M"]["1"]["methods"]["pool"]["skill"]) < 0.05
    assert walk["ships"]["M"]["1"]["method"] == "simple"
