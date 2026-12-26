"""Would we notice a wrong mapping? Break the mapping on purpose and look.

Every line used for the core numbers of the 24 real filings is taken out of
elements.yaml in turn (a "mutation"). That is what a filing does to us when it
uses a name we don't know. The parser then finds the next best line, or none.
Three things can happen:

  same      another line gives the same number: harmless
  noticed   the number becomes null, or a warning flag appears
  silent    a different number and no word about it: how NTT's debt went wrong

The committed comps.json would catch all of them for filings we already have
(any change is a diff). The point here is the next filing, for which there is
nothing to compare with."""
import copy
import re
from collections import Counter
from pathlib import Path

import pytest

from pipeline import facts as fs
from pipeline import parse as ps
from tests.reviewed import DOCS, alarms, reviewed

ROOT = Path(__file__).resolve().parents[1]
CORE = ["revenue", "operating_income", "d_and_a", "net_income", "total_equity", "cash", "total_debt",
        "non_controlling_interests"]
ALARM = re.compile("^debt_(unmapped_line|incomplete|leases_only|missing|possible_double_count)$|_differs_from_|"
                   "^leases_not_found$|^nci_assumed_zero$|^d_and_a_includes_impairment$|^facts_conflict$")


def without(cfg, idx, element):
    """The mapping as if `element` had never been thought of."""
    cfg = copy.deepcopy(cfg)

    def uses(cand):
        if isinstance(cand, dict):
            parts = cand.get("sum") or ["re:" + cand["all"]]
            return any(uses(p) for p in parts)
        name = cand.removeprefix("-")
        return element in (idx.names(name[3:]) if name.startswith("re:") else [name])

    for spec in cfg["metrics"].values():
        spec["candidates"] = [c for c in spec["candidates"] if not uses(c)]
    for block in ("debt_components", "lease_components"):
        cfg[block] = {k: v for k, v in ((k, [c for c in v if not uses(c)]) for k, v in cfg[block].items()) if v}
    return cfg


@pytest.fixture(scope="module")
def outcomes():
    cfg = ps.load_elements()
    store = fs.FactStore(ROOT / "data" / "facts")
    out = []
    for code in reviewed(store):
        facts = store.get(code).facts
        idx = ps.FactIndex(facts)
        good = ps.parse_facts(facts, cfg, code)
        for metric in CORE:
            for src in good.sources.get(f"financials.{metric}", []):
                if "row" in src or src["value"] == 0:
                    continue
                bad = ps.parse_facts(facts, without(cfg, idx, src["element"]), code)
                before, after = good.financials[metric], bad.financials[metric]
                if after == before:
                    kind = "same"
                elif after is None or any(ALARM.search(f) for f in set(bad.flags) - set(good.flags)):
                    kind = "noticed"
                else:
                    kind = "silent"
                error = abs(after - before) / abs(before) if after is not None else None
                out.append((kind, code, metric, src["element"].split(":")[-1], error))
    return out


def test_the_real_filings_raise_no_alarm():
    """An alarm that always rings is no alarm."""
    store, cfg = fs.FactStore(ROOT / "data" / "facts"), ps.load_elements()
    for code in reviewed(store):
        flags = ps.parse_facts(store.get(code).facts, cfg, code).flags
        assert not [f for f in alarms(code, flags) if ALARM.search(f)], code


def test_no_missing_debt_line_goes_unnoticed(outcomes):
    debt = [o for o in outcomes if o[2] == "total_debt"]
    assert len(debt) > 60 or len({o[1] for o in outcomes}) < len(DOCS)      # fewer once newer reports arrive
    assert not [o for o in debt if o[0] == "silent"]


def test_no_large_mistake_goes_unnoticed(outcomes):
    print(Counter((o[2], o[0]) for o in outcomes))        # pytest -s shows the table
    print([o for o in outcomes if o[0] == "silent"])
    assert not [o for o in outcomes if o[0] == "silent" and o[4] > 0.10]
