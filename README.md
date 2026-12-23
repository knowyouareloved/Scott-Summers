# Spendscape

**A small data engine in a browser tab, with a personal-finance dashboard on top.**

Drop in the exports your bank gives you, overlapping, in any order, as often as you like, and
you get one ledger: every row accounted for, every sum able to show the rows it came from,
and nothing leaves the tab. Version 3 adds three things to that ledger, each with its
evidence beside it:

- **A forecast** of this month and the next three, as ranges, with how the same method did on
  the ledger's own past months.
- **Categories that learn** from your corrections, on the device, and say why.
- **A ledger you can keep**, if you ask: encrypted in the browser or as one file, and checked
  on every restore against what was saved.

**Live demo:** https://hiroyukisen.com/spendscape/?demo

```
460 rows read  =  379 loaded  +  68 duplicates  +  13 quarantined
```

That line is the demo: three overlapping, deliberately messy exports of one account (three
formats, 13 broken rows, three genuine same-day duplicates). It comes out the same in all six
import orders, to the same checksum.

**Privacy.** No backend: files are read in the tab and never leave it. By default nothing
outlives the tab except your settings (category corrections, currency, and whether learning
is off). With *Keep on this device* the files and those settings are stored in the browser,
encrypted with a passphrase only you have, and nothing readable is stored at all. None of
that is a promise: CI loads the demo in headless Chrome and fails on any request to another
origin, from the page or a worker; it then searches everything the site has stored and fails
if it finds more than those settings with the vault off, any cell of the demo files with it
on, or anything at all after erase.
([How that is enforced](docs/DESIGN.md#known-limits), and
[what the encryption does and does not protect against](docs/DESIGN.md#9-keeping-the-ledger-between-visits-the-vault-and-the-snapshot-file).)

## What it does

- **Imports several files into one ledger.** Overlapping exports are de-duplicated as a
  multiset, so two identical coffees on one day survive and a re-import adds nothing.
- **Sets broken rows aside with one of nine reasons** (impossible date, unreadable amount,
  wrong column count, unterminated quote, a row marked declined or reverted, and four more)
  instead of dropping them, and shows them: data quality is on the page, not in a log.
- **Reads files consistently.** A file whose dates never pass the 12th cannot say whether it
  is day-first or month-first, so it borrows the answer from the other files of the ledger.
  The receipt says when a reading was assumed, and a notice names any earlier file that a
  later import caused to be read again.
- **Traces every sum.** Click a KPI, a bar, a donut slice or a recurring charge and a sheet
  shows how it was computed and the rows behind it, each with its `file:line` (row-level
  lineage). Amounts are printed to the cent, so the figures on screen add up.
- **Categorises, finds subscriptions, flags unusual charges and writes plain-language
  insights** (rules below), and learns from your corrections: correct one branch of a shop
  and the others follow, marked as learned, with the reasons one click away.
- **Forecasts, and shows its own track record.** Each month is a range that should hold 8
  times in 10, with what it is made of (bills + everything else). Under it stands a replay on
  the ledger's earlier months: what the page would have said then, and what was spent. If the
  replay shows the ranges failing, the card says so first.
- **Answers "every month by every day" without reading a row**: the ridge chart is drawn
  from one small rollup per month.
- **Keeps the ledger between visits, if you ask it to**, and proves on every restore that it
  rebuilt exactly what was saved (below).

## How the engine works

```
files ─► ingest.js ─► ledger.js ─► batch.js ─► kernels.js + detect.js ─► page
         parse into    multiset     categorise   + forecast.js              run strip,
         columns,      de-dup,      once per     aggregates, recurring,     trace sheet,
         quarantine    canonical    distinct     anomalies, monthly         the ridges,
         bad rows      order        description  footers, forecast          the forecast
                 └──────────── src/engine/engine.js, inside one Web Worker ─────────┘
```

- **Columnar, dictionary-encoded ledger.** Dates are `Int32` day numbers, amounts are integer
  cents in a `Float64Array`, and each description is stored once with a code per row.
  Categorisation runs once per distinct description, not once per row, and a category
  correction rewrites dictionary entries.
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
  rules assign a category; a correction is remembered per merchant and can teach similar ones.
- **Recurring charges.** For a merchant with 3+ charges: the median gap must match a cadence
  (weekly 7±2 days, monthly 30.4±5, quarterly 91±10, yearly 365±15), the amount must be stable
  (coefficient of variation ≤ 20%) and at least 60% of gaps on schedule. It notices price
  changes and charges that have stopped.
- **Unusual charges.** The modified z-score, `0.6745 × (x − median) / MAD`, above 3.5. Median
  and MAD are robust: a €1,299 laptop cannot inflate the baseline enough to hide itself. The
  baseline is the merchant's own history when it has 5+ charges, otherwise the category's.
- **Forecast.** A bill (one merchant, three charges in a row a month or a quarter apart, or
  two a year apart, at about the same amount) is added in the months it falls due, at its
  latest amount; everything else at its median over the last six complete months. The month
  in progress is what is spent, plus the bills still due, plus the median of what those
  months spent after the same day. The range is built on what is still to come, from how far
  the same function missed when it forecast the ledger's past, using only what was known at
  each point.
  It is flat (no trend, no season), needs four complete months, and says so when it has fewer.
- **Charts.** Hand-written SVG, no chart library; the calendar heatmap uses quantile colour
  buckets so one huge day does not wash out the year.

Why it is built this way, and what I decided not to build: [docs/DESIGN.md](docs/DESIGN.md).

## Learning from corrections

A merchant the word list files wrongly is compared with the merchants you have corrected: words
weighted by how rare they are in your ledger, nearest corrections, and a threshold under which
nothing happens. A learned category is marked, says which corrections and which words led to it,
and is corrected in one action; *Learn from my corrections* turns all of it off. Nothing learned is stored. With no
corrections, every category is what the word list says.

On invented statements with vocabulary the threshold was not tuned on, scored on merchants
nobody corrected (`npm run bench:learn`, 60 people, 95% intervals):

| corrections | word list alone | with learning | changes that are right |
|---:|---:|---:|---:|
| 10 | 38.5% | 39.5% (+0.8 to +1.3 points) | 99.8% |
| 50 | 42.4% | 45.9% (+3.2 to +3.9) | 97.0% |
| 100 | 47.3% | 52.9% (+5.2 to +5.9) | 96.6% |

It is a modest gain and nearly all of it is other branches of a shop already corrected; it
does not learn what a trade is from a handful of examples. The assumptions behind those worlds,
three methods that did worse and the limits are in
[docs/DESIGN.md](docs/DESIGN.md#10-learning-categories-from-corrections).

## Keeping a ledger

Off by default. *Keep on this device* asks for a passphrase, and from then on the page asks
for it when it opens. *Export snapshot* writes the same thing
to a `.spendscape` file that opens in Spendscape on any device.

- **The files are saved, not the numbers.** The engine gives the same ledger for the same
  files, so the vault keeps each imported file (once, however often it was imported), your
  corrections, the currency and the learning switch. Unlocking replays the files through the
  engine and compares the result with the row count, checksum and receipt totals that were
  saved inside the encrypted part. The page then says `✓ 379 rows, checksum e9f65cda973fc88d: identical to
  what was saved`, or, if a newer version reads a file differently, says that as an error
  with both checksums. There is no stored ledger format to migrate.
- **WebCrypto only.** A random AES-256-GCM data key encrypts every record with a fresh
  nonce; the passphrase (PBKDF2-HMAC-SHA-256, 600,000 rounds, random salt) only wraps that
  key, so changing the passphrase rewrites 124 bytes. Keys are non-extractable and live in
  memory only. The format is documented byte by byte, and a test flips every byte of a file.
- **There is no recovery.** The passphrase is stored nowhere. The page says so before it
  saves anything.
- **A copy is proven before you rely on it.** A new vault and every exported snapshot are
  opened again and replayed in a second engine; only if that gives the ledger on screen is
  the file handed over.
- **It protects stored bytes**: a lost laptop, a copied browser profile. It does not protect
  against malware on the device, a weak passphrase or someone at the unlocked tab.
  [The whole list](docs/DESIGN.md#9-keeping-the-ledger-between-visits-the-vault-and-the-snapshot-file),
  and [its limits](docs/DESIGN.md#known-limits).

## Evidence

| | |
|---|---|
| Unit and property tests | 485 tests in 16 suites, zero dependencies, `npm test` |
| Browser test | 171 checks in headless Chrome over the DevTools protocol, no install, `npm run test:browser` |
| Firefox and WebKit | 46 checks per engine and the unit tests inside each (489 there: the storage tests also run against real IndexedDB), with Playwright when it is installed (optional, not in CI), `npm run test:xbrowser` |
| Forecast study | 1,800 simulated households cut at a random day and scored on the months held back: the method against five simpler rules, and how often its ranges hold, `npm run bench:forecast` ([results](docs/DESIGN.md#11-how-is-spending-forecast-and-why-so-simply)) |
| Benchmark gate in CI | the first version and the engine on the same 100,000 generated rows: answers equal to the cent, row and reason counts equal to the generator's, engine at least 2× faster; and after the same file again and 70 category corrections, the engine's results equal those of a new engine given everything from nothing |
| Where the time goes | five things a person does, profiled at 100,000 and 1,000,000 rows and in the browser, before and after tuning, with what was tried and left alone ([docs/DESIGN.md](docs/DESIGN.md#12-where-does-the-time-go), [numbers](BENCH.md#measured-outside-this-script)) |
| What is stored | everything the site stores is dumped and searched for every cell of the demo files: off, on and after erase (in the browser test above) |
| Do the tests notice a bug? | 90.2% (95% interval 84.0 to 94.2) of 133 randomly drawn small bugs planted in the engine and the vault make a unit test fail, `npm run mutate`; how it was drawn, and what survived, is in [docs/DESIGN.md](docs/DESIGN.md#14-how-correctness-is-checked) |
| Fuzz | 2,000 generated cases on every pull request and 20,000 by hand: every import order, bytes in UTF-8, UTF-16 and Windows-1252, the vault's round trip, the forecast and learning; no rule broken, `npm run fuzz` |
| Types | JSDoc types checked by `tsc --noEmit --checkJs`: 0 errors, no `@ts-ignore`, `npm run typecheck` |
| Accessibility | axe-core on ten states of the page, phone and laptop, light and dark: 0 violations, and the contrast of 736 elements it could not decide measured from pixels (lowest 4.78:1), `npm run test:a11y` |
| Review log | fuzzing, a browser QA pass and hand-run mutation testing; what broke and what was done about it is in [docs/REVIEW.md](docs/REVIEW.md) |

Stress test from [BENCH.md](BENCH.md) (generated by `npm run bench -- --full`; 2 cores, Node 22):

| 1,000,000 rows | first version (row objects) | engine (columns) |
|---|---:|---:|
| total, median of 3 runs | 11,881 ms | 2,689 ms |
| memory retained after the run | 299.4 MB | 70.3 MB |
| heap capped at 768 MB | ran out of memory | finished in 2,328 ms |

At the size of one person's bank history both versions are instant (BENCH.md has a 1,000-row
table). A million rows is a stress test of the design, not a use case.

Once a ledger is open, the same file chosen again costs 8 ms at 100,000 rows and one category
correction 9 ms, where version 2 took 116 and 23 (medians of runs taken in turn; BENCH.md has
the tables, and what version 3 does more slowly than version 2).

## Tech

- Vanilla JavaScript (ES modules), HTML and CSS. **Zero runtime dependencies, zero build step.** Three
  development tools (a type checker, a mutant generator, axe-core) are used by tests and CI only.
- Engine code is DOM-free, so the same modules run in the worker, in the page and under Node.
- Automatic light/dark theme, responsive down to a 360 px phone, keyboard access to every
  chart value.
- Deployed on GitHub Pages straight from `main`.

**Browsers.** Tested in three engines with Playwright 1.63.0 on Linux: Chromium 158.0.8127.107,
Firefox 155.0 and WebKit 26.6. The repeatable run (`tests/xbrowser.mjs`) is at 1280×800 in the
light theme; phone width and the dark theme were checked by hand in all three. WebKit under Playwright
on Linux is Safari's engine, not Safari itself: Safari on macOS and iOS has not been run. CI
runs Chrome only; the Firefox and WebKit run is a manual step (below).

## Run it locally

```bash
git clone https://github.com/knowyouareloved/spendscape.git
cd spendscape
python3 -m http.server 8000   # any static server works
# open http://localhost:8000/?demo    (app, with the demo files)
# open http://localhost:8000/tests/   (test suites in the browser)

npm test                 # Node 22+, no install needed
npm run test:browser     # needs Chrome or Chromium on the machine
npm run fuzz             # 2,000 generated cases; -- --long for 20,000

npm ci                   # dev tools only (type checker, mutant generator, axe-core); the page ships none of it
npm run typecheck        # tsc --noEmit --checkJs over the JSDoc types
npm run test:a11y        # axe-core on every state of the page, four ways
npm run mutate           # mutation score on a sample of 500, about an hour; -- --n=40 for a quick one

# optional: the same page in Firefox and WebKit. Playwright is not a dependency of the project.
npm install --no-save playwright && npx playwright install firefox webkit
npm run test:xbrowser    # without Playwright it says so and tests nothing
npm run test:vault      # attacks on the kept ledger in three browsers; needs Playwright too
npm run bench            # rewrites BENCH.md; use -- --full to keep the 1M-row section
npm run bench:vault      # what sealing and opening a vault costs; -- --full adds 1M rows
npm run bench:forecast   # the forecast study: prints the tables quoted in docs/DESIGN.md
npm run bench:learn      # does learning help; -- --calibrate shows how its threshold was chosen
```

## Supported files

A CSV (comma, semicolon, tab or pipe) with a header row that names a date, a description and
an amount (or debit and credit) column in English or Spanish; the plain German and French
exports are read too, and up to nine lines of title text above the header are skipped. Anything
else is refused with the headers it found, not guessed at. The file may be UTF-8, UTF-16,
Windows-1252 (what many European banks still write) or Shift-JIS; the receipt says when the encoding was a
guess. Examples:

```csv
Date,Description,Amount
2026-03-01,MERCADONA MADRID,-42.10
```

```csv
Fecha;Concepto;Importe
01/03/2026;NOMINA ACME SL;2.650,00
```

What is not read correctly yet is listed under
[Known limits](docs/DESIGN.md#known-limits).

## Project structure

```
index.html, styles.css, styles/         UI shell and styles (evidence.css, vault.css, forecast.css, learn.css)
src/app.js           page state, rendering, trace triggers
src/client.js        promise RPC to the engine: worker first, in-process fallback
src/worker.js        thin shell around engine.handle
src/prestart.js, engine-worker.js
                     start that worker while the page's own modules are still loading
src/engine/
  decode.js          a file's bytes → text: UTF-8, UTF-16, Shift-JIS or Windows-1252, and what was guessed
  ingest.js          the reader's public face: scan a file, resolve it, the reason sentences
  csv-scanner.js     text in chunks → lines → records of cells (quotes, line ends)
  columns.js         header row → which column is the date, the description, the amount
  date-cell.js       one date cell → its parts; parts + a date order → a day number
  amount-cell.js     one amount cell → digits and sign; digits + a decimal mark → cents
  file-scan.js       records → candidate rows in typed columns + quarantine with reasons
  format-evidence.js what a file's own rows prove about its format, and what they leave open
  sign-rule.js       how amounts are signed: as written, by a Type column, card statement
  resolve.js         candidate rows + one reading → days, cents and receipt notes
  text.js            character codes and small helpers the readers share
  calendar.js        day numbers ↔ calendar dates
  ledger.js          multiset de-dup merge, canonical order, checksum, lineage
  batch.js           dictionary categorisation, overrides, toRows
  learn.js           categories learned from the corrections, and why
  kernels.js         aggregates, monthly footers, row queries
  detect.js          recurring charges, anomalies, insights on columns
  forecast.js        the month in progress and the months ahead as ranges, and their replay
  engine.js          one entry point: files in, run manifest + results out
  types.js           every data shape as a JSDoc type; read by the type checker, never loaded
src/charts.js        SVG charts: stacked bars, donut, bar list, calendar heatmap
src/vault/
  container.js       the encrypted format: header, key wrapping, records, the snapshot file
  store.js           where the bytes are kept: IndexedDB, memory, or a snapshot file read in place
  vault.js           what is saved (files, settings, checksum) and the replay comparison
  words.js           every sentence the page says about it
src/ui/              run strip + receipt, trace sheet and trace wording, the ridge chart, the
                     forecast card, tooltip, money formatting, CSV and message helpers,
                     learned.js: the reasons for a learned category, and vault.js: the
                     status line, the unlock card and the vault's dialog
src/demo.js          the three dirty demo files and what they must add up to
src/csv.js, categorize.js, analyze.js, sample.js
                     the first version: category rules and formatting the engine reuses,
                     and the parser and analysis the engine is tested against
bench/               scale generator, benchmark checked against the first version, CI gate,
                     what the vault costs (vault.mjs), the forecast study (forecast.mjs), and
                     whether learning helps (learn.mjs, its invented people and the methods it
                     was compared with); measured.md is the dated record of what the
                     benchmark cannot measure itself (the page, the earlier versions)
tests/               16 suites (tests/suites.js), the browser test (tests/browser.mjs), the
                     accessibility test (tests/a11y.mjs; both use tests/chrome.mjs) and the
                     optional Firefox and WebKit run (tests/xbrowser.mjs)
tools/               mutate.mjs (mutation score on a seeded sample), fuzz.mjs and fuzz/ (generated
                     cases and the rules they must keep), typecheck.mjs (the two tsc passes)
docs/DESIGN.md       decisions and rejected alternatives
docs/REVIEW.md       what was thrown at the engine, what broke, what was done about it
```

## Not built (on purpose, for now)

Budgets are still an idea. The forecast is deliberately plain: it does not model trends or
seasons, it has been scored on simulated households only and never on a real statement, and its
ranges are honest at the 80% they are shown at and less so at other levels
([its limits](docs/DESIGN.md#known-limits)). Learning, too, has been scored on invented
statements only. Syncing a kept ledger between devices is not planned: the snapshot file is how
one moves, and nothing of yours has to pass through a server for that.

## How this was built

Most of the code in this version was written with an AI coding assistant (Claude); I set the
direction. The review rounds in [docs/REVIEW.md](docs/REVIEW.md) were also run by Claude, in
separate sessions that had not seen the code being written. The design decisions and their trade-offs are recorded in
[docs/DESIGN.md](docs/DESIGN.md).

## License

MIT
