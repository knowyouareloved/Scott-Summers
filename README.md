# Spendscape

**A small data engine in a browser tab, with a personal-finance dashboard on top.**

Drop in every bank export you have. Import a file twice, in any order, with overlapping
dates, and you get the same ledger: the same rows, in the same order, with the same checksum.
Every row is accounted for, every total can show the rows it came from, and nothing leaves
the tab.

```
460 rows read  =  379 loaded  +  68 duplicates  +  13 quarantined
```

That line is the demo: three overlapping, deliberately messy exports of one account (three
formats, 13 broken rows, three genuine same-day duplicates). It comes out the same in all six
import orders.

**Live demo:** https://hiroyukisen.com/spendscape/?demo

**Privacy.** There is no backend. Files are read in the tab and never leave it. A
content-security policy stops the page from connecting to any other origin. The engine's
worker is outside that policy (GitHub Pages cannot send the header it would need), so it is
covered by a test instead: CI loads the demo in headless Chrome and fails on any request that
leaves, from the page or the worker. The only thing stored (in `localStorage`) is your
category corrections and the display currency, and the same test checks that.

## What it does

- **Imports several files into one ledger.** Overlapping exports are de-duplicated as a
  multiset, so two identical coffees on one day survive and a re-import adds nothing.
- **Sets broken rows aside with a reason** (impossible date, unreadable amount, wrong column
  count, unterminated quote, and four more) instead of dropping them, and shows them.
- **Reads files consistently.** A file whose dates never pass the 12th cannot say whether it
  is day-first or month-first. It borrows the answer from the other files of the ledger, and
  says so on the receipt when nothing can decide. If a later import changes how an earlier
  file is read, a line above the dashboard names the file and the new reading.
- **Traces every total.** Click a KPI, a bar, a donut slice or a recurring charge and a sheet
  shows how it was computed and the rows behind it, each with its `file:line`.
- **Categorises, finds subscriptions, flags unusual charges and writes plain-language
  insights** (rules below).
- **Draws "the range"**: one ridge per month, drawn only from monthly rollups, zero rows read.

## How the engine works

```
files ─► ingest.js ─► ledger.js ─► batch.js ─► kernels.js + detect.js ─► page
         parse into    multiset     categorise   aggregates, recurring,     run strip,
         columns,      de-dup,      once per     anomalies, monthly         trace sheet,
         quarantine    canonical    distinct     footers                    the range
         bad rows      order        description
                 └──────────── src/engine/engine.js, inside one Web Worker ─────────┘
```

- **Columnar ledger.** Dates are `Int32` day numbers, amounts are integer cents in a
  `Float64Array`, descriptions are dictionary codes. Categorisation runs once per distinct
  description, not once per row, and a category correction rewrites dictionary entries.
- **Imports commute.** Row order is defined by content only and de-dup keeps
  `max(k₁, k₂)` copies of a row seen k₁ and k₂ times, so `import(A, A) = import(A)`,
  `import(A, B) = import(B, A)`, and overlapping slices rebuild the whole. A content
  checksum makes that checkable.
- **The first version is the reference.** The original row-by-row code is still in `src/`
  ([`csv.js`](src/csv.js), [`categorize.js`](src/categorize.js), [`analyze.js`](src/analyze.js)),
  unchanged. The engine reuses its category rules and formatting helpers; its parser and its
  analysis functions are run only by the tests and the benchmark, which require the engine to
  equal them to the cent on the same rows. Where the engine deliberately disagrees (the old
  parser loads `31/02/2026` and reads `12,500` as 12.50), a test named `divergence: …` shows
  both answers.
- **One worker, same engine as fallback.** If the worker cannot start, the page runs the
  identical engine in-process (`?engine=sync` forces it).

The analysis itself is deliberately simple and robust:

- **Merchants.** `"CARD PAYMENT NETFLIX.COM 4829*** 12/03"` and `"NETFLIX.COM 5521"` become
  one merchant key by stripping card boilerplate, masked numbers, dates and domains. Keyword
  rules assign a category; a correction is remembered per merchant.
- **Recurring charges.** For a merchant with 3+ charges: the median gap must match a cadence
  (weekly 7±2 days, monthly 30.4±5, quarterly 91±10, yearly 365±15), the amount must be stable
  (coefficient of variation ≤ 20%) and at least 60% of gaps on schedule. It notices price
  changes and charges that have stopped.
- **Unusual charges.** The modified z-score, `0.6745 × (x − median) / MAD`, above 3.5. Median
  and MAD are robust: a €1,299 laptop cannot inflate the baseline enough to hide itself. The
  baseline is the merchant's own history when it has 5+ charges, otherwise the category's.
- **Charts.** Hand-written SVG, no chart library; the calendar heatmap uses quantile colour
  buckets so one huge day does not wash out the year.

Why it is built this way, and what I decided not to build: [docs/DESIGN.md](docs/DESIGN.md).

## Evidence

| | |
|---|---|
| Unit and property tests | 245 tests in 11 suites, zero dependencies, `npm test` |
| Browser test | 51 checks in headless Chrome over the DevTools protocol, no install, `npm run test:browser` |
| Benchmark gate in CI | the first version and the engine on the same 100,000 generated rows: answers equal to the cent, row and reason counts equal to the generator's, engine at least 2× faster |
| Review log | fuzzing, a browser QA pass and hand-run mutation testing; what broke and what was done about it is in [docs/REVIEW.md](docs/REVIEW.md) |

Stress test from [BENCH.md](BENCH.md) (generated by `npm run bench -- --full`; 2 cores, Node 22):

| 1,000,000 rows | first version (row objects) | engine (columns) |
|---|---:|---:|
| total, median of 3 runs | 8,598 ms | 2,210 ms |
| memory retained after the run | 299.5 MB | 62.3 MB |
| heap capped at 768 MB | ran out of memory | finished in 2,356 ms |

At the size of one person's bank history both versions are instant (BENCH.md has a 1,000-row
table and my estimate of what "personal size" means). A million rows is a stress test of the
design, not a use case.

## Tech

- Vanilla JavaScript (ES modules), HTML and CSS. **Zero dependencies, zero build step.**
- Engine code is DOM-free, so the same modules run in the worker, in the page and under Node.
- Automatic light/dark theme, responsive down to phone width, keyboard access to every
  chart value.
- Deployed on GitHub Pages straight from `main`.

## Run it locally

```bash
git clone https://github.com/knowyouareloved/spendscape.git
cd spendscape
python3 -m http.server 8000   # any static server works
# open http://localhost:8000/?demo    (app, with the demo files)
# open http://localhost:8000/tests/   (test suites in the browser)

npm test                 # Node 22+, no install needed
npm run test:browser     # needs Chrome or Chromium on the machine
npm run bench            # rewrites BENCH.md; use -- --full to keep the 1M-row section
```

## Supported files

A CSV whose first row is a header with a date, a description and an amount (or debit and
credit) column, named in English or Spanish. Anything else is refused with the headers it
found, not guessed at. Examples:

```csv
Date,Description,Amount
2026-03-01,MERCADONA MADRID,-42.10
```

```csv
Fecha;Concepto;Importe
01/03/2026;NOMINA ACME SL;2.650,00
```

```csv
Transaction Date,Payee,Debit,Credit
03/15/2026,Starbucks,4.50,
```

## Project structure

```
index.html, styles.css, styles/v2.css   UI shell and styles
src/app.js           page state, rendering, trace triggers
src/client.js        promise RPC to the engine: worker first, in-process fallback
src/worker.js        thin shell around engine.handle
src/engine/
  columns.js         header row → which column is the date, the description, the amount
  ingest.js          parser → typed columns + quarantine with reasons
  ledger.js          multiset de-dup merge, canonical order, checksum, lineage
  batch.js           dictionary categorisation, overrides, toRows
  kernels.js         aggregates, monthly footers, row queries
  detect.js          recurring charges, anomalies, insights on columns
  engine.js          one entry point: files in, run manifest + results out
src/charts.js        SVG charts: stacked bars, donut, bar list, calendar heatmap
src/ui/              run strip + receipt, trace sheet and trace wording, the range,
                     tooltip, CSV and message helpers
src/demo.js          the three dirty demo files and what they must add up to
src/csv.js, categorize.js, analyze.js, sample.js
                     the first version: category rules and formatting the engine reuses,
                     and the parser and analysis the engine is tested against
bench/               scale generator, benchmark checked against the first version, CI gate
tests/               11 suites (tests/suites.js) + the browser test (tests/browser.mjs)
docs/DESIGN.md       decisions and rejected alternatives
docs/REVIEW.md       what was thrown at the engine, what broke, what was done about it
```

## Not built (on purpose, for now)

Budgets, forecasting and an on-device categoriser are still ideas. A snapshot file you can
export and re-import is the next thing I would add; storing the ledger in the browser is
not planned (see the design notes).

## How this was built

I used an AI coding assistant for much of the implementation and for the review rounds. The
design decisions and the reasoning behind them are in [docs/DESIGN.md](docs/DESIGN.md).

## License

MIT
