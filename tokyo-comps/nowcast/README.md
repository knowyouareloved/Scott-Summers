# nowcast: during a fiscal year, what do the reports filed so far add?

Everything behind `docs/NOWCAST.md`. Typed (`python -m mypy --config-file nowcast/mypy.ini`), tested
(`pytest tests/test_nowcast_*.py`), no network, no key. Versions: `lab/requirements.txt` (the same pins as
round 1's lab, whose scores, range layer and start-of-year forecasts this package imports and does not copy).

```bash
pip install -r lab/requirements.txt
python -m nowcast.study --smoke --check     # CI: the synthetic in-year panel, under a minute; fails unless every output equals the committed bytes
python -m nowcast.study --smoke             # rewrite nowcast/out/smoke
python -m nowcast.known                     # the three models against worlds with a known answer, and against worlds where they are wrong
python -m nowcast.study --registered        # the real panel (data/inyear) -> nowcast/out/real. THE registered run: once
python -m nowcast.study --registered --check     # repeat the registered run in a temporary folder and compare; writes nothing (about 90 seconds)
python -m nowcast.study --registered --publish   # ... and data/nowcast.json for the pages (refused for a synthetic panel)
```

`--registered` is refused before the protocol is on file, refused while the in-year panel is not frozen
(`data/inyear/FROZEN.json`) or differs from what was frozen, refused when the panel was not built beside the
annual panel round 1 forecast from, and refused a second time into the same directory: a second run is a
deviation and both results are printed (protocol, section 11).

| File | What it does |
|---|---|
| `config.py` | Every constant, hashed into every output. Fixed on synthetic panels before the real in-year panel is read |
| `panel.py` | The in-year panel as known on a day (`Panel.as_of`), the report of (fiscal year, period) and its latest version, one basis per ratio, the reasons a report is no evidence |
| `prior.py` | Round 1's start-of-year forecasts, read from round 1's own fold table (nothing of round 1 is recomputed) |
| `models.py` | `carry` (the confirmatory candidate), the Bayesian update and the pooled share: each written out, each with a closed-form predictive |
| `known.py` | Those three against simulated worlds: they recover what was put in and their ranges hold when the model is right; what happens when it is wrong |
| `engine.py` | From a task (one company-year at one information point) to every entry's forecast: the five baselines, the candidate, the exploratory entries |
| `backtest.py` | The rolling-origin backtest by filing day, the range layer per information point (round 1's `lab.ranges`), the coherence floor, the fold table |
| `report.py` | From the fold table to every number: scores with counts, both intervals, the registered verdicts, what ships, the carry with its interval, how much narrowing is arithmetic |
| `artefact.py` | `data/nowcast.json` for the pages: per company and point the forecast, the rule that made it, the mechanical rule beside it, the record as counts, or why there is none |
| `figures.py`, `study.py` | The figures (from results.json alone) and the one command |
| `synth.py` | A made-up in-year world built from quarters, for the package's own tests (the smoke run reads the pipeline's `data/inyear_synthetic` through the real reader) |
| `analysis/` | The second program that recomputes the paper's numbers and shares no code with this package, the findings made after the run, the FY2026 test and the power simulation |

## What a forecast may see

`start` is the day last year's annual report was filed; `Q1`, `H1`, `Q3` the day the ORIGINAL report of that
period was filed. On that day the backtest cuts the panel (`filed_on` <= day) and nothing else is in reach.
`tests/test_nowcast_leak.py` plants (1) absurd values in every document filed after a cut day, in the in-year
panel and in the annual panel round 1's rules read, (2) later amendments and later comparatives that restate
quarters filed before it, (3) late filings for periods that closed long before it; every forecast made on or
before the cut is compared bit for bit: point, 19 quantiles, the number of errors behind them, the fitted carry.

## The entries

At a point a company has reported `ytd` this year and, in the same report, `ytd_prev` for the same months of
last year; `rest_prev` = last year's full year - `ytd_prev`. With y the change so far and r the change of the
rest of the year, the full year is an exact identity (revenue: `ytd + rest_prev * exp(r)`; operating profit:
`op_ytd + op_rest_prev + rest_prev * r_op`). `rest` is r = 0, `carried` is r = y, and the candidate `carry`
is r = b y with b estimated per target and point, by sector, partially pooled, on the company-years whose
annual report had been filed by the day. A fitted entry makes no forecast until it can be fitted.

Ranges: every entry's own past errors at the same point and target, pooled over companies, from forecasts
actually made earlier whose outcome had been filed by the day (round 1's layer, at least 20 errors). Revenue
ranges of entries that use an in-year report are floored at what is already reported, by the function that
also writes the published file.

## Outputs (`nowcast/out/<run>/`)

`folds.csv.gz` (one row per day x company x target x point x entry: 19 quantiles, truth, dates, the evidence
`ytd`, `rest_prev`, `y`, the fitted carry and its row count), `results.json`, `tables.md`, `nowcast.json`,
four figures, `SHA256SUMS`. Every number in `results.json` can be recomputed from `folds.csv.gz` alone.

Reading `tables.md`: a share printed beside an interval over fiscal years weighs every forecast alike, while the
interval is centred on the mean of the yearly means (`cohort_mean` in `results.json`); the two can differ and, near
zero, differ in sign. In the registered run (`nowcast/out/real`, written once and never rewritten, so its `tables.md`
does not carry this note) `carry` against `share` for revenue at the half year is printed as +0.9% and its interval is
centred on -1.6%: read it as level.

Nothing computed from a synthetic panel is a finding about a real company, and every output of such a run says so.
