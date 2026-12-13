# Design notes

Why Spendscape's engine looks the way it does. Each section is a question, what I chose,
what I rejected, and the evidence. Numbers marked *(BENCH.md)* are produced by
`npm run bench`; the rest are one-off measurements I made while designing and are
described without precise figures unless a test in this repo pins them.

## 1. Why keep the old code at all?

v1 was ~1,500 lines of row objects on the main thread, and it was correct for one clean
file. I kept every v1 function untouched (`src/csv.js`, `src/categorize.js`,
`src/analyze.js`) and made it the **oracle**: the engine has to agree with it.

"Agree" means two different things, and mixing them up was the first mistake I avoided:

- **Compute parity is strict.** Given the same accepted rows, every kernel equals its v1
  function to the cent, in the same key and array order (`tests/kernels.test.js`,
  `tests/detect.test.js`, and `bench/check.mjs` at 100,000 rows).
- **Ingest parity holds only on clean input.** On messy input v1 is wrong, so the new
  parser deliberately disagrees, and each disagreement is a test named `divergence: …`
  that shows v1's answer next to the new one (`tests/ingest.test.js`). Examples: v1
  loads `31/02/2026`, reads `12,500` as 12.50, loses every row after a stray quote, and
  drops unusable rows without counting them.

Rejected: fixing v1 in place. That would have moved the oracle while building against it.

## 2. Why columns and a dictionary?

A bank statement repeats itself: the 1M-row benchmark input has far fewer distinct
descriptions than rows. Storing each description once and a `Uint32` code per row means
categorisation (eight regexes in `merchantKey`) runs once per distinct description, and a
category correction rewrites a few dictionary entries instead of re-categorising every row.
At 1M rows the engine finishes in about a fifth of v1's time and keeps about an eighth of
the memory; with the heap capped at 768 MB v1 runs out of memory and the engine finishes
*(BENCH.md)*.

## 3. Why integer cents in a Float64Array?

Floats of currency units give sums that depend on row order, which breaks any claim that
import order does not matter. Integer cents are exact. `Int32Array` was the obvious
container and it is wrong: a single ¥21.5M row overflows it silently. A `Float64Array`
holds integers exactly up to 2⁵³ and measured the same speed for the group-bys.

## 4. Why multiset de-dup with max-count semantics?

A CSV has no transaction ids, so de-dup has to work from content, and two identical
coffees on one day are real. The row key is (day, cents, description); if a key appears
k₁ times in the ledger and k₂ times in a new file, the ledger keeps max(k₁, k₂). That
single rule gives all three properties I wanted, and `tests/ledger.test.js` checks each:
`merge(A, A) = merge(A)`, `merge(A, B) = merge(B, A)`, and overlapping slices of a file in
any order rebuild exactly that file.

Order had to come from content too. My first idea was to sort by (day, file, line), but
"file" is an arrival index, so two import orders would disagree. Canonical order is day,
then description, then cents, and the ledger's dictionary is kept sorted so the merge is a
numeric two-pointer pass and the raw columns are identical for any import order. Lineage
(source file and line) is kept per row but is not part of the checksum.

## 5. Why does every rejected row get a reason?

The headline is an identity, not a speed: **rows read = loaded + duplicates + quarantined**,
for every file, always. A row that cannot be used is set aside with its line number, raw
text and one of eight reason codes, and the page shows them. A fuzz test feeds the parser
400 files of seeded junk and checks the identity on each.

## 6. Why one worker and not a pool?

Parsing a large file is the only thing slow enough to freeze the page, so the engine runs
in one worker. A pool for parallel aggregation would be theatre here: the aggregates over
a million rows take milliseconds on one thread, splitting them across workers was slower
because the columns have to be copied, and GitHub Pages cannot send the COOP/COEP headers
that SharedArrayBuffer needs. The worker is a ~25-line shell around `engine.handle`; if it
cannot start, the client runs the same engine in-process and replays what it has seen
(`?engine=sync` forces that path, and the browser test runs both).

## 7. Why monthly footers, and why no "pruning" claim?

Each month keeps a small rollup (rows, spend, per-day totals, min/max charge). The Range
chart is drawn from those footers and reads zero rows, and a test checks footer = scan
for every month. I do not claim footers make filters faster: for "one month" a binary
search on the sorted day column beats min/max checks. Footers earn their place on the
opposite query, every month by every day.

## 8. Why is nothing stored in the browser?

OPFS or IndexedDB would let the ledger survive a reload. I rejected it: the README's
promise is that only category corrections are stored; it cannot be unit-tested in Node;
and a persisted format on a site that deploys `main` as-is is a migration obligation from
the first visitor on.

## 9. What I decided not to build

- **A SQL console.** A blank prompt is a poor first screen, and a parser plus its error
  states is the largest bug surface on the list. The page shows the query behind each
  number instead (click any total).
- **Approximate quantile sketches.** Using a sketch for the anomaly baselines changed
  which charges were flagged, so it could not pass the oracle.
- **Budgets, forecasts, an ML categoriser.** None of them is about the ledger.

## 10. What is a million rows for?

A person makes roughly 400 to 2,000 bank rows a year, and at that size v1 was already
instant. The large runs are a stress test of the design: they show where the row-object
approach breaks and that the columnar one does not. They are not a use case.

## Known limits

- A column whose only separator-bearing amounts look like `1.005` is read as thousands.
- A stray opening quote later answered by a stray closing quote exactly at a cell boundary
  cannot be told apart from a legal multi-line cell.
- The parser keeps each row's raw text until the file ends, so peak memory during a parse
  is about the size of the file.
- The browser test runs in Chrome only; Safari and Firefox are untested.
