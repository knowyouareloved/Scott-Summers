# Design notes

Why Spendscape's engine looks the way it does. Each section is a question, what I chose,
what I rejected, and the evidence. Numbers marked *(BENCH.md)* are produced by
`npm run bench`; the rest are one-off measurements I made while designing and are
described without precise figures unless a test in this repo pins them.

## 1. Why keep the old code at all?

v1 was about 950 lines of JavaScript working on row objects on the main thread, and it was correct for one clean
file. I kept every v1 function untouched (`src/csv.js`, `src/categorize.js`,
`src/analyze.js`) and made it the **oracle**: the engine has to agree with it.

"Agree" means two different things:

- **Compute parity is strict.** Given the same accepted rows, every kernel equals its v1
  function to the cent, in the same key and array order (`tests/kernels.test.js`,
  `tests/detect.test.js`, and `bench/check.mjs` at 100,000 rows).
- **Ingest parity holds only on clean input.** On messy input v1 is wrong, so the new
  parser deliberately disagrees, and each disagreement is a test named `divergence: …`
  that shows v1's answer next to the new one (`tests/ingest.test.js`). Examples: v1
  loads `31/02/2026`, reads `12,500` as 12.50, loses every row after a stray quote, and
  drops unusable rows without counting them.

Compute parity has a few named exceptions too, where v1 has a bug the kernels do not copy:
a merchant whose key is literally `constructor` makes v1 throw, override values that are not
categories are ignored, and the month-over-month insight leaves out a trailing partial month
(an export that stops on the 7th otherwise reports "Housing fell 100%"). Each has a test.

Rejected: fixing v1 in place. That would have moved the oracle while building against it.

## 2. Why columns and a dictionary?

A bank statement repeats itself. The 1M-row benchmark input has about 226,000 distinct
descriptions (a generator setting, and BENCH.md also sweeps it). Storing each description once and a `Uint32` code per row means
categorisation (eight regexes in `merchantKey`) runs once per distinct description, and a
category correction rewrites a few dictionary entries instead of re-categorising every row.
At 1M rows the engine finishes in about a fifth of v1's time and keeps about a fifth of
the memory; with the heap capped at 768 MB v1 runs out of memory and the engine finishes
*(BENCH.md)*.

## 3. Why integer cents in a Float64Array?

Floats of currency units give sums that depend on row order, which breaks any claim that
import order does not matter. Integer cents are exact. `Int32Array` was the obvious
container and it is wrong: amounts are stored ×100 for every currency, so a single ¥21.5M
row is 2.15 billion and overflows it silently. A `Float64Array`
holds integers exactly up to 2⁵³ and was as fast for the group-bys when I tried both. Ingest
refuses amounts above 100,000,000,000.00, so sums of cents stay exact in practice.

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
text and one of eight reason codes, and the page shows them.

`rows read` is defined as accepted plus quarantined, so the identity itself holds by
construction and asserting it proves nothing. The evidence is elsewhere: tests compare
`rows read` with an independent count of the data rows in the text (the generator's own count
for the demo's 460 rows and for a 100,000-row dirty benchmark file, and line by line for
fixtures), the benchmark gate compares the reasons with the kinds of dirt the generator
wrote, and a fuzz test over 400 files of seeded junk checks that chunking never changes the
result.

## 5b. What if a file cannot say how to read itself?

A file whose dates never pass the 12th does not show whether it is day-first or month-first,
and a column of `1,234` does not show whether the comma is a decimal mark. My first version
decided per file with a silent default, and a review found the hole: one export cut into
1–12 January and 9–28 January was read two ways, landed rows in December and de-duplicated
nothing, while both import orders agreed with each other, so the commutativity tests passed.

Now each file reports whether its date order and decimal mark were decided by its own rows.
An undecided file borrows from decided files (same header row first; date order also from
any decided day/month file), and when a later import settles an earlier file, that file is
re-read and the ledger rebuilt, so grouping and order still cannot change the result. If
nothing decides, the default is used and the receipt says so in amber. The cost is memory:
the engine keeps each file's parsed rows so it can re-read them.

## 6. Why one worker and not a pool?

At a million rows the whole pipeline takes about two seconds (parse 0.8 s, merge 0.6 s,
categorise 0.4 s, aggregates and detection 0.3 s; BENCH.md), which would freeze the page, so
all of it runs in one worker. A pool would not help: the aggregate stage is the smallest of
the four, splitting it was slower in a one-off trial because the columns have to be copied,
and GitHub Pages cannot send the COOP/COEP headers that SharedArrayBuffer needs. The worker
is a ~25-line shell around `engine.handle`; if it cannot start, the client runs the same
engine in-process and replays what it has seen (`?engine=sync` forces that path, and the
browser test runs both).

## 7. Why monthly footers, and why no "pruning" claim?

Each month keeps a small rollup (rows, spend, per-day totals, min/max charge). The Range
chart is drawn from those footers and reads zero rows, and a test checks footer = scan
for every month. I do not claim footers make filters faster: for "one month" the
stored partition offsets (or a binary search for a single day) already give the exact row range. Footers earn their place on the
opposite query, every month by every day.

## 8. Why is nothing stored in the browser?

OPFS or IndexedDB would let the ledger survive a reload. I rejected it: the README's
promise is that only category corrections and the display currency are stored; it cannot be unit-tested in Node;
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

- An ambiguous file that is the only thing imported so far is read with the default
  (day/month/year; `1,234` as 1234) and flagged; its numbers change if a later file proves the
  other reading.
- A stray opening quote later answered by a stray closing quote exactly at a cell boundary
  cannot be told apart from a legal multi-line cell.
- The page reads each file as one string (the parser can take chunks; the app does not use
  that yet), and the engine keeps every file's parsed rows for re-reading.
- Dates before 1900 or after 2199 and amounts above 100,000,000,000.00 are refused.
- The exported CSV puts a `'` before text cells that start with `= + - @` so a spreadsheet
  will not run them as formulas; such a row no longer matches its bank original on re-import.
- Refunds count as income. The currency selector relabels amounts; it does not convert.
- The browser test runs in Chrome only; Safari and Firefox are untested.
- GitHub Pages publishes `main` whatever CI says: the tests gate the pull request, not the deploy.
