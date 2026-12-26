# lab: the forecasting study, reproducible

Everything behind `docs/RESEARCH.md`. Typed (`python -m mypy --config-file lab/mypy.ini`), tested
(`pytest tests/test_lab_*.py`), no network, no key.

```bash
pip install -r lab/requirements.txt
python -m lab.study --smoke --check     # CI: the synthetic panel, a minute; fails unless every output equals the committed bytes
python -m lab.study --smoke             # rewrite lab/out/smoke
python -m lab.study                     # the real panel (data/history), every method -> lab/out/real
python -m lab.study --publish           # ... and data/forecasts.json for the pages (refused for a synthetic panel)
```

| File | What it does |
|---|---|
| `config.py` | Every constant, hashed. The company study's hash was frozen before the real panel was read; a test pins it |
| `facts.py` | The panel as known on a day (`Facts.as_of`); growth measured inside one document; the truth = the first report |
| `methods.py` | The four simple rules, and `pool`: company levels shrunk to the sector, with a fade; closed-form forecast |
| `qreg.py` | Pooled quantile regression by linear programming |
| `fade.py` | The earlier study's sampler (`research/forecast/model.py`), unchanged, on the as-of panel |
| `ranges.py` | A point becomes 19 quantiles through the method's own earlier errors (split conformal) |
| `backtest.py` | Rolling origin: one forecast per company and filing day; writes the folds table |
| `scores.py` | CRPS, interval score, coverage; the interval over fiscal years and the one over companies; Holm |
| `report.py` | The folds table -> every number of the paper, the verdicts, what ships |
| `artefact.py` | `data/forecasts.json` for the pages |
| `figures.py` | The paper's three figures, from `results.json` |
| `study.py` | The one command |
| `synth.py` | A made-up panel with a known truth, for the lab's own tests |
| `spendscape_ref/` | A second implementation of Spendscape's spending forecast, and the seeded ledgers its engine must reproduce |
| `household/` | The household studies of section 10 (simulation) |
| `household/statement_day.py`, `household/plan_check.py` | Two later looks at Spendscape, also simulation: what telling its forecast the day changes, and a second count of its study of "Plan ahead" (`out/household/plan/`; the study is `spendscape/docs/PLAN-AHEAD.md`) |
| `analysis/` | The paper author's own scripts: the pre-data power analysis and the recomputation of headline numbers |

## Checking a number yourself

`lab/out/<run>/folds.csv.gz` has one row per filing day × company × target (G growth, M margin, P profit over
sales) × horizon × entry, with `q05 … q95`, `truth`, `origin` (the day the forecast was made), `truth_filed_on`,
`target_cohort` (the fiscal year forecast) and `scored`. Every number in `results.json` and `tables.md` is a
function of the rows with `scored == True`: CRPS is twice the mean pinball loss over the 19 quantiles.

## Why a forecast cannot see the future

Every method receives a `Snapshot` built from `facts.as_of(day)`, which holds only documents filed by that day.
`tests/test_lab_leak.py` replaces everything filed after a day with absurd values, adds late amendments that
restate every past year and a company that appears later, and requires every forecast made by that day to be
identical to the last bit; a control plants a value before the day and requires the forecasts to move.

## Spendscape's forecast, twice

```bash
python -m lab.spendscape_ref.oracle --write ../spendscape/tests/fixtures/forecast-oracle.json   # then update both pins
python -m lab.spendscape_ref.fuzz --seed 1 --count 1000 --write /tmp/fuzz.json
node lab/spendscape_ref/replay.mjs ../spendscape /tmp/fuzz.json
```
