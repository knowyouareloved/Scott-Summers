# Follow one number

A page that shows how messy public filings became a table that forecasts can be tested on. Pick one of 136 companies and
one figure (sales or operating profit), and go its way in eight stations: the report, its lines, unit and dates, who said
what and when, the checks, the panel's row, the forecast, the lock. Every station prints the real record, says what was
hard about it and names the code that did it. In the yellow stands the number as it is at that station.

| File | What it is |
|---|---|
| `data/<code>.json` | the records of one company, written by `../tools/trace.py` from the frozen files; a visit loads one of them |
| `records.js` | opens such a file, and repeats three rules of the pipeline: what was known on a day, what was first reported, two of the checks |
| `walk.js`, `words.js` | the stations as a tree of elements, and their words in English and Japanese (no native reader has checked the Japanese) |
| `walks.json` | the four chosen walks: the figure, the commit, the test, and what the reader gave before and after |
| `page.mjs`, `text.mjs` | write `index.html` and `ja.html` (called by `../build.mjs`): the first walk without JavaScript, the health of the whole, the faults |
| `page.js`, `trace.css` | the page at work: the number that follows, the day that can be moved, two files checked in the browser |

## What a company's file holds

`docs` one line per report: id, type, day, title in EDINET's list, the first 16 digits of the SHA-256 of the kept extract,
lines kept, 1 if the list gave no securities code, the report it corrects, the period and fiscal year it is about, and the
dates it states itself. `lines` one per line of a report that is the figure or could be taken for it: report, element,
context, value as written (all in yen). `figures` per fiscal year and period: first day, last day, months; per metric (`R`
sales, `O` operating profit) the rows of `facts.csv` as line, standard, group or parent, whether it speaks for its report,
flags; and `Rp`, `Op` what the panel's row adds. `forecasts` the plain sums of the second study: metric, report, last
year's annual report, the three terms, the range, what came. `lock` the company's lines of the locked file. `states` and
`findings` are the pipeline's own. Texts that repeat stand once, in `elements`, `contexts` and `words`.

## What holds it

- `../tests/trace.test.mjs` compares every field with the file it came from: 34,167 rows with `facts.csv`, every line with
  its kept extract, every panel row in all columns, every sum with the study's fold table, every locked line. The checks
  the page repeats must come to the pipeline's own counts (3,232 and 3,217) and to the same exceptions.
- `python3 home/tools/trace.py --replay` takes the reader as it was before each fix out of the git history, gives it the
  same kept report, and expects the wrong figure the page tells of: 8,396,702 million for Sony, 29.0% for Lawson, two year
  ends for Nitori. KDDI's walk has no fault behind it. It shows a rule that was there from the start.

## Limits

The kept files are what EDINET served in December 2026. The page shows sales and operating profit only. A line is listed
as a candidate because of its name, so a figure under a name nobody thought of would be missing here as well. Nothing here
is a statement about why a company corrected a report.
