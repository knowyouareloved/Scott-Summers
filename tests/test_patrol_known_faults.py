"""Faults in the real panel that are PROVEN and NOT REPAIRED. Each test is an expected failure.

They are not repaired because every repair changes data/history/facts.csv, whose hash (738af94a...) the
registered study in lab/out/real was run on: a changed panel means a new run, which is the owner's decision.
docs/RESEARCH.md, Part II, section 8 lists them with the number of scored forecasts each one touches.
A test here starts to PASS when its fault is repaired, and `strict` then fails the suite: take the mark off.
"""
import csv
import gzip
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
HISTORY = ROOT / "data" / "history"
NOT_REPAIRED = "known fault, expected to fail: repairing it changes the panel the registered study was run on"


def rows(name: str) -> list[dict[str, str]]:
    with open(HISTORY / name, encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


@pytest.fixture(scope="module")
def facts():
    return rows("facts.csv")


def marked(row: dict[str, str]) -> bool:
    return bool({"irregular_period", "suspect_period"} & set(row["flags"].split(";")))


def test_the_evidence_holds_where_the_filing_dates_the_short_year(facts):
    """Why a sixth column is evidence: Shiseido, Ryohin Keikaku and Pigeon print six periods in exactly the reports
    whose table spans their short year, and those short years are dated by the filings themselves (and are marked)."""
    for code, short in {"4911": "2015-12-31", "7453": "2020-08-31", "7956": "2019-12-31"}.items():
        six = {r["doc_fiscal_year_end"] for r in facts if r["code"] == code and r["metric"] == "revenue" and r["rel_year"] == "5"}
        spans = {r["doc_fiscal_year_end"] for r in facts if r["code"] == code and r["metric"] == "revenue"
                 and r["fiscal_year_end"] == short and r["source"] == "summary"}
        assert six and six == spans, code
        assert all(marked(r) for r in facts if r["code"] == code and r["fiscal_year_end"] == short and r["metric"] == "revenue")


@pytest.mark.xfail(strict=True, reason=NOT_REPAIRED)
def test_a_table_with_six_periods_has_its_short_year_marked(facts):
    """A five-year table that prints six periods holds a year that is not twelve months long. Japan Tobacco and
    Otsuka (April to December 2014) and Kao (April to December 2012) have such tables and no marked year: their
    nine-month sales stand in the panel as a full year, and two growth rates of each company are wrong."""
    tables: dict[str, list[dict[str, str]]] = {}
    for r in facts:
        if r["metric"] == "revenue" and r["source"] == "summary":
            tables.setdefault(r["doc_id"], []).append(r)
    unmarked = [table[0]["code"] for table in tables.values()
                if any(r["rel_year"] == "5" for r in table) and not any(marked(r) for r in table)]
    assert sorted(set(unmarked)) == []          # observed: ['2914', '4452', '4578']


@pytest.mark.xfail(strict=True, reason=NOT_REPAIRED)
def test_last_years_end_is_the_day_the_filing_itself_states(facts):
    """SG Holdings' report for the year to 31 March 2018 dates the year before as ending on 20 March 2017
    (PreviousFiscalYearEndDateDEI). The panel counts twelve months back and says 31 March 2017."""
    wrong = []
    for doc in sorted({r["doc_id"] for r in facts if r["code"] == "9143"}):
        with gzip.open(HISTORY / "filings" / f"{doc}.tsv.gz", "rt", encoding="utf-8") as handle:
            stated = {r["element_id"]: r["value"] for r in csv.DictReader(handle, delimiter="\t", quoting=csv.QUOTE_NONE)
                      if r["element_id"].startswith("jpdei_cor:")}.get("jpdei_cor:PreviousFiscalYearEndDateDEI")
        ours = {r["fiscal_year_end"] for r in facts if r["doc_id"] == doc and r["rel_year"] == "1"}
        if stated and ours and ours != {stated}:
            wrong.append((doc, stated, sorted(ours)))
    assert wrong == []                          # observed: [('S100DJMM', '2017-03-20', ['2017-03-31'])]


@pytest.mark.xfail(strict=True, reason=NOT_REPAIRED)
def test_the_newest_view_keeps_a_mark_that_an_older_filing_gave(facts):
    """Welcia's half year to February 2015 is marked `suspect_period` in the filings where it has a neighbour on both
    sides. In the newest filing that still shows it, it is the oldest column, the test cannot run, and panel.csv
    shows the year without the mark."""
    once_marked = {(r["code"], r["fiscal_year_end"]) for r in facts if r["metric"] == "revenue" and marked(r)}
    lost = sorted({(p["code"], p["fiscal_year_end"]) for p in rows("panel.csv")
                   if p["metric"] == "revenue" and not marked(p) and (p["code"], p["fiscal_year_end"]) in once_marked})
    assert lost == []                           # observed: [('3141', '2015-02-28')]


@pytest.mark.xfail(strict=True, reason="known fault, expected to fail: how the monthly refresh should recover is the owner's decision")
def test_a_refresh_whose_history_step_failed_still_leaves_a_repository_that_passes_ci():
    """.github/workflows/refresh.yml: when 'Extend the history and the forward view' fails, data/history is put back
    and the run goes on to commit the comps, with the new filing in data/facts. CI then runs
    `python -m pipeline.panel --check`, which builds the panel from the archive AND data/facts: it finds the new
    filing, the committed panel lacks it, and main is red until a later refresh succeeds (the browser job, which
    needs `test`, does not run). The page itself is unharmed. Shown here for one company: Toyota's newest report
    is in data/facts; a history from before it is not what a rebuild gives."""
    from pipeline import archive as ar, facts as fs, panel as pn

    store, archive = fs.FactStore(ROOT / "data" / "facts"), ar.Archive(HISTORY)
    newest = store.get("7203").meta["doc_id"]

    class BeforeTheRefresh:                     # the archive as the restored data/history has it
        def filings(self):
            return (f for f in archive.filings() if f[0] == "7203" and f[2]["doc_id"] != newest)

    restored = pn.build_facts(BeforeTheRefresh().filings())
    rebuilt = pn.build_facts(f for f in pn.held_filings(store, BeforeTheRefresh()) if f[0] == "7203")
    assert pn.to_csv(rebuilt, pn.FACT_COLUMNS) == pn.to_csv(restored, pn.FACT_COLUMNS)
