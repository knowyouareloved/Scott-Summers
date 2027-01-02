# Every listed company: the program

What fetches, checks, seals and stores the reports of all companies that file with EDINET. The census has run, and the reports
of the reader and workshop groups are in, 41,413 of them; the sealed group has not been fetched. Why, in which order and by which day: [`docs/MARKET.md`](../docs/MARKET.md).

| File | What it does |
|---|---|
| `split.py` | puts every company into a group (reader, workshop, sealed) by its EDINET code alone |
| `census.py` | who filed what and when: EDINET's daily lists, no document |
| `polite.py` | one request at a time, a rest after each, the end at the second "too many requests" |
| `fetch.py` | the reports themselves, in parts of 200 with a ledger, so that a cut run goes on |
| `seal.py` | puts the sealed group away unread and opens it once, for a public protocol |
| `gates.py` | checks inside one report that need no second reader, and the rule for a whole group |
| `quality.py` | the list of gates between a fetch and a load, and the one before the sealed group |
| `sheet.py` | the 200 figures a person reads again |
| `release.py` | the lines out of a run as one file with checksums, and in again |
| `pairs.py` | the one check that needs two reports, as a count of the whole group, also while it is sealed |
| `panel.py` | from the kept lines to the table the models read |
| `industries.py` | the exchange's 33 industries beside our 17 sectors |
| `../warehouse/` | the lines and the panels as tables, and what was known on a day ([WAREHOUSE.md](../docs/WAREHOUSE.md); needs `requirements.txt`, nothing here does) |
| `rehearse.py` | all of it on invented companies with planted faults |

```
python -m market.rehearse --work /tmp/market      # no key, no network
python -m pytest tests/test_market.py
```
