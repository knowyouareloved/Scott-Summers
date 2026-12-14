# Design notes

Why Spendscape's engine looks the way it does. Each section is a question, what I chose,
what I rejected, and the evidence. Numbers marked *(BENCH.md)* are produced by
`npm run bench`; the rest are one-off measurements I made while designing and are
described without precise figures unless a test in this repo pins them.

## 1. Why keep the old code at all?

v1 was about 950 lines of JavaScript working on row objects on the main thread, and it was
correct for one clean file. I kept every v1 function unchanged (`src/csv.js`,
`src/categorize.js`, `src/analyze.js`) and made it the **oracle**: the engine has to agree
with it. The engine still calls v1's category rules, merchant key and formatting helpers, so
there is one copy of those; v1's parser and analysis functions are run only by the tests and
the benchmark.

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

A bank statement repeats itself. The 1M-row benchmark input has 225,771 distinct
descriptions (a generator setting, and BENCH.md also sweeps it). Storing each description
once and a `Uint32` code per row means categorisation (the regexes in `merchantKey`) runs
once per distinct description, and a category correction rewrites a few dictionary entries
instead of re-categorising every row.
At 1M rows the engine finishes in about a quarter of v1's time and keeps about a fifth of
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
and a column of `1,234` does not show whether the comma is a decimal mark. Deciding per file
with a silent default is wrong: one export cut into 1–12 January and 9–28 January is then
read two ways, lands rows in December and de-duplicates nothing, while both import orders
still agree with each other, so a commutativity test passes.

Now each file reports whether its date order and decimal mark were decided by its own rows.
An undecided file borrows from decided files (same header row first; date order also from
any decided day/month file), and when a later import settles an earlier file, that file is
re-read and the ledger rebuilt, so grouping and order still cannot change the result. If
nothing decides, the default is used and the receipt says so in amber. When a re-read changes
an earlier file's reading, the page says so in a line above the dashboard, because numbers
already on screen have moved. A rebuild happens only when a reading really changes, not on
every import. The cost is memory: the engine keeps each distinct file's parsed rows so it can
re-read them (a re-import of the same content shares them).

## 6. Why one worker and not a pool?

At a million rows the whole pipeline takes about two seconds (parse 895 ms, merge 609 ms,
categorise 425 ms, aggregates and detection 270 ms; BENCH.md), which would freeze the page, so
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
stored partition offsets (or a binary search for a single day) already give the exact row
range. Footers earn their place on the opposite query, every month by every day.

## 8. Why is nothing stored in the browser?

OPFS or IndexedDB would let the ledger survive a reload. I rejected it: the README's
promise is that only category corrections and the display currency are stored; it cannot be
unit-tested in Node; and a persisted format on a site that deploys `main` as-is is a migration obligation from
the first visitor on.

## 9. What I decided not to build

- **A SQL console.** A blank prompt is a poor first screen, and a parser plus its error
  states is the largest bug surface on the list. The page shows the query behind each
  number instead (click any total).
- **Approximate quantile sketches.** Using a sketch for the anomaly baselines changed
  which charges were flagged, so it could not pass the oracle.
- **Budgets, forecasts, an ML categoriser.** None of them is about the ledger.

## 10. What is a million rows for?

At the size of one person's bank history (BENCH.md gives my estimate of that size) v1 was
already instant. The large runs are a stress test of the design: they show where the row-object
approach breaks and that the columnar one does not. They are not a use case.

## Known limits

Reading files:

- Supported input is a CSV whose first row is a header with a date, a description and an
  amount (or debit and credit) column, named in English or Spanish; a plain German export is
  also in the tests. French headers, files with title lines above the header and files with
  no header row are refused with the headers that were found.
- An ambiguous file that is the only thing imported so far is read with the default
  (day/month/year; `1,234` as 1234) and flagged on its receipt. Its numbers change if a later
  file proves the other reading; the page then says which file was read again.
- When decided files disagree (a month-first export from one bank, a day-first one from
  another, same header row), an undecided file falls back to the default, so importing the
  second bank can move rows of an earlier file to other months. The receipt and the notice
  line say so; nothing picks the "closer" lender.
- A `Type` column signs the amounts only when its words are known (debit/credit). With other
  words (`Purchase`/`Payment`) amounts are read as written, so unsigned card exports load as
  money in. A slice of a typed export that has no debit row, imported alone, is also read as
  written, with no note; it is corrected once a file with the same header settles the rule.
- A stray opening quote later answered by a stray closing quote exactly at a cell boundary
  cannot be told apart from a legal multi-line cell.
- Dates before 1900 or after 2199 and amounts above 100,000,000,000.00 are refused.

Size and memory:

- The page reads each file as one string (the parser can take chunks; the app does not use
  that yet).
- The engine keeps the parsed rows of every distinct file so it can read them again, and for
  an undecided file its scan as well. Importing the same content again adds a receipt and no
  second copy. The measured cost per row is in the header comment of `src/engine/engine.js`.

The page:

- The `file:line` shown for a row that is in two overlapping files is the one from whichever
  file was imported first; the checksum and every total do not depend on that.
- The exported CSV puts a `'` before text cells that start with `= + - @` so a spreadsheet
  will not run them as formulas; such a row no longer matches its bank original on re-import.
- Refunds count as income. The currency selector relabels amounts; it does not convert.
- The transactions search matches descriptions only, not dates or amounts.
- A long import shows "Reading N files…" and no progress bar.
- The browser test runs in Chrome only; Safari and Firefox are untested.
- GitHub Pages publishes `main` whatever CI says: the tests gate the pull request, not the deploy.
