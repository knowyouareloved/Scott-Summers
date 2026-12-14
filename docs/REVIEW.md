# Review log

Before release the engine and the page went through four review rounds: fuzzing the engine
with overlapping and malformed files, a QA pass of the page in a browser (desktop and phone
width), a check of every claim in the docs together with hand-run mutation testing of the
test suites, and a second opinion on the fixes. This file lists what those rounds found and
what was done about each finding.

"Fixed" means the behaviour was corrected and checked again, by a test in the tree where the
row names one or says nothing else, by hand where the row says so. "Left" means the behaviour is still there and is written down, usually under
"Known limits" in [DESIGN.md](DESIGN.md).

## Engine

| Finding | Status |
|---|---|
| Overlapping exports of one account were read in different date orders (1 to 12 January day-first, 9 to 28 January month-first), so nothing de-duplicated and rows landed in December | Fixed. An undecided file borrows its reading from decided files, and is read again when a later import settles it (`tests/engine.test.js`) |
| A row query for the merchant with an empty key returned every row | Fixed |
| The header mapper could pick the wrong column (`Credit Card` as the credit column, `Account Name` as the description, `Value Date` as the amount) | Fixed. The engine has its own mapper, `src/engine/columns.js`, that scores header names and then checks the rows |
| The new mapper read `Amount in EUR` as a credit column, so expenses loaded as income | Fixed. "in" and "out" count as money words only at the end of a header (`tests/regressions.test.js`) |
| The new mapper preferred a constant `Memo` or an empty `Merchant Name` column over the real description | Fixed. The description column is probed like the money columns |
| Unknown sign markers (en dash, `DR`, `5%`) loaded as positive amounts | Fixed. Dash characters and `DR`/`CR` are signs; anything else next to a number is quarantined |
| A description with a very long run of digits made categorisation quadratic | Fixed |
| Amounts whose cents are not exact in a double were accepted | Fixed. Amounts above 100,000,000,000.00 are quarantined |
| The first version throws on a merchant whose key is `constructor`, so "the engine equals it" could not hold there | Left, documented. A test named `deliberate divergence` shows both |
| Re-importing a file listed its quarantined rows twice | Fixed. The list holds each rejected row once; the receipt still counts it once per import, and the heading gives both numbers when they differ |
| Every re-import kept another copy of the file's parsed rows | Fixed. Files are identified by name and a hash of the text, and a re-import shares the first copy |
| One undecided file made every later import rebuild the whole ledger | Fixed. A rebuild happens only when a reading changes |
| A later import could move an earlier file's rows to other months with nothing on the page saying so | The page now names the file and its new reading in a line above the dashboard (`run.reread`). The rule itself (files that disagree mean the default is used) is left, documented |
| A slice of an export with a `Type` column loaded rows the whole export quarantines | Fixed when both are in the ledger. A slice imported alone is still read as written: left, documented |
| Smaller items: a shared empty result object, `state()` returning live objects, paging with junk arguments, `reset()` returning nothing, file lineage limited to 65,535 files, two-digit years always read as 20xx, anomalies without `file` and `line`, the display currency kept in a module variable | Fixed |

## Page

| Finding | Status |
|---|---|
| A file with no loadable rows opened an empty dashboard with "€1 total spent" and a console error | Fixed. The landing page says why nothing loaded and lists the quarantined rows |
| The month-over-month insight compared a partial last month with full ones ("Housing fell 100%") | Fixed. A trailing partial month is left out |
| A good file was reported as "was not imported" when an earlier failed file had the same name | Fixed |
| A file dropped outside the dashed box made the browser open it | Fixed, checked by hand with synthetic drag events only |
| A legend click scrolled the table under the sticky top bar | Fixed, checked by hand; no automated test |
| The trace sheet could stay on "Loading rows…" when reopened in the same instant it was closed | Fixed, with a browser check in both engine modes |
| "Show all" quarantined rows was undone by the next redraw | Fixed |
| Ten years of data: unreadable month axis, every Range label "Dec", 120 tab stops | Fixed. Labels are thinned and carry the year; each chart is one tab stop with arrow keys inside |
| Phone width: chart text about 6 px, receipt format column one word per line, two-row top bar | Fixed, checked on screenshots at 390 px |
| Red text slightly under 4.5:1 contrast | Fixed for the cases measured in the review (the colours and their ratios are in `styles.css`); not re-measured since |
| Spreadsheet formulas in exported text cells | Fixed with a leading apostrophe. Side effect left, documented: such a row no longer matches its original on re-import |
| A double click imported the files twice | Fixed |
| Refunds count as income; the currency selector relabels and does not convert; search matches descriptions only; no progress bar | Left, documented |

## Claims and tests

| Finding | Status |
|---|---|
| A fuzz test was cited as evidence for an identity that holds by construction | Fixed. DESIGN section 5 names the independent counts that are the real evidence |
| "CI fails on a single request" and later "a policy forbids any connection": the content-security policy covers the page, not the worker | Fixed in the wording. The policy stops the page; the browser test covers the worker |
| The claim that only category corrections and the currency are stored was not enforced | Fixed. The browser test checks what is in `localStorage` |
| Stage timings in DESIGN disagreed with BENCH.md; the benchmark gate was described three ways | Fixed. One gate, 2×, in CI, `bench/check.mjs`, BENCH.md and the README |
| The README described the first version's pipeline as the current one | Fixed. One pipeline is described; the first version is named as the reference |
| "A person makes 400 to 2,000 bank rows a year", printed three times with no source | It is my estimate. It is now printed once, in BENCH.md, and marked as an estimate |
| 17 planted bugs survived the test suites (canonical order of equal rows, calendar validation, trimming, tie-breaks) | Fixed. `tests/regressions.test.js` was written for them |
| A second set of 13 planted bugs against the fixed code: 2 survived (one probably equivalent, one in the partial-month window) | Left. The partial-month window has no boundary test yet |
| The test harness treated `NaN` as equal to `null` | Fixed |
| `tests/index.html` reported "all passed" when no test ran | Fixed. Zero tests, or a suite that cannot be imported, is a failure |
| No `engines` field although Node 22 is required; no job timeouts or `permissions` in CI | Fixed |
| Real file upload, reset, currency change, search and export had no automated coverage | Partly. The browser test now uploads files, exports, and re-imports; reset, currency and search are still checked by hand only |
| GitHub Pages deploys `main` whatever CI says | Left, documented |

## What held up

Order and grouping independence after the ingest fix was attacked with 150 seeded sets of 3
to 8 overlapping slices in six formats, with conflicting evidence, duplicates, a failing
file, a reset and category overrides: one call, random one-by-one orders and random grouping
all gave the same checksum, receipts, quarantine and category totals. That run was done by
hand during the review and is not in the repository; the property suite
(`tests/properties.test.js`) is the part of it that is.
