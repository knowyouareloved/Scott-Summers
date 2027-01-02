# The front page and eight pages to try

Everything of the site that is neither Spendscape nor Tokyo Comps: the front page (`index.html` at the root), seven pages that each show one thing about
forecasting a company's year, one page to look up any company and ask the tables, and the 404 page, in English and Japanese. No dependency, no request to another site. This file says how they are
made, where their numbers come from and what they must not say.

**The order.** The front page goes from the question (a year to guess) to the two tools, then to what two studies found, then to the pages, then to the
test that is still open. Every page has its name at the top and at its end the next one: Beat the sum, The shape of a year, The sky at half-year,
Inside the forecaster, Who is closer?, When is the total known?, Follow one number, Look up a company. The order, the names and the sentence about each stand once,
in `text.mjs` (`TOUR`, `tour`), and are used on every page, on the front page and in the shared pictures.

**The words.** *Plain sum*: this first half plus last year's second half. *Usual share*: this first half divided by the share of a year it usually has.
*The model*: the hierarchical one locked in December. *Locked*: public before the outcome, with a test that fails if a byte changes. *Workshop*: years that
were known when a method was made; what a method does there proves nothing. *8 in 10*: what a range is made to hold.

| File | What it is |
|---|---|
| `text.mjs` | the words of the pages, English and Japanese (not read by a native speaker) |
| `build.mjs` | puts them into `../index.html`, `ja.html`, `play.html`, `play.ja.html`, `shape.html`, `shape.ja.html` and `../404.html`; `--check` compares |
| `home.css` | the look: yellow ground is what has been reported, open ground is what nobody knows yet |
| `game.js` | the rules of the game: which cases, the day's ten, the score, what is kept |
| `plot.js` | the picture of a year as a list of shapes, used by the page and by `build.mjs` |
| `play.js`, `words.js` | the game on a page, and its words |
| `cases.json`, `sources.json` | the cases and their filings, written by `tools/cases.py` |
| `shape.json`, `shape-page.js` | "The shape of a year" (`shape.html`, `shape.ja.html`): how each company's sales spread over its fiscal year, written by `tools/shape.py` from the frozen in-year panel; search and order for the cards |
| `trace/` | "Follow one number": the way of one figure from its report to the locked forecast ([its own page](trace/README.md)), records written by `tools/trace.py` |
| `machine/` | "Inside the forecaster": the locked model's arithmetic, running in the page (below) |
| `company/` | "Who is closer?": pull the end of a year and see which locked forecast is nearest (below) |
| `sky/` | "The sky at half-year": every company-year as a star (below) |
| `tide/` | "When is the total known?": pull the day through a year of reports and see the range of the total (below) |
| `warehouse/` | "Look up a company": search every company of the census, and query the tables in SQL (below) |
| `share.png`, `share-*.png` | the picture a shared link shows: one for the site, one each for three pages; written by `tools/share.mjs` |

The pages are committed as written, so they can be read without JavaScript. The game, the ruler, the map and the day need it. Change `text.mjs` or
`build.mjs`, never the HTML:

```sh
node home/build.mjs                    # write the pages
node --test home/tests/*.test.mjs      # rules, data, pages
node home/tools/share.mjs              # the shared pictures (needs Playwright's Chromium)
python3 home/tools/cases.py --check    # the cases are what the frozen files give (needs pandas)
python3 home/tools/shape.py --check    # the same for the shape of a year (standard library and tokyo-comps/nowcast)
python3 home/tools/trace.py --check    # the records of "Follow one number" likewise; --replay reads four reports with the old readers
node home/tests/browser-trace.mjs      # that page in three browsers
python3 home/tools/company.py --check  # the forecasts of "Who is closer?" are the locked ones (standard library)
python3 home/tools/sky.py --check      # the stars stand where the cases and the lock put them (standard library)
node home/tests/browser-company.mjs    # those two pages in three browsers
python3 home/tools/tide.py --check     # the seasons of "When is the total known?" are the committed ones (standard library)
node home/tests/browser-tide.mjs       # that page in three browsers
python3 home/tools/warehouse_page.py --check   # the tables of "Look up a company" are what the warehouse gives (needs the warehouse, below)
node home/tests/browser-warehouse.mjs  # that page in three browsers
node home/tests/browser.mjs            # three browsers, if Playwright is there (see the top of the file)
```

## Where the cases come from

`tools/cases.py` takes every scored forecast of full-year sales made after the half-year report from the second study's
frozen fold table (`tokyo-comps/nowcast/out/real/folds.csv.gz`), 825 of them, and looks up each figure in the filings the
study read (`tokyo-comps/data/inyear/facts.csv`). If a filing and the table disagree, it stops. 24 cases are left out by
three rules that never look at how far a forecast was off, because last year's and this year's figures would not be on one
basis: 6 where the accounting standard changed between the half-year report and the annual report, 11 where the
half-year report restated last year's first half by more than 1%, and 7 where the annual report restated last year's full
year by more than 1%. The third rule was added on 27 December 2026, when a second reading of every case found SoftBank's year
to March 2020 at +30%, where its own report says +4%. They are listed in `cases.json` under `left_out`.
That leaves 801, of 135 companies. Where the seven stood in the list is kept under `gone`: the day's ten are drawn as if they
were still there and a case that was left over stands in, so everybody's days stay the same but for those places.

- **Last year** is the first half as this year's report states it again, and the full year from the last annual report
  on file that day. **This year** is the half-year report's own figure. **What happened** is the first annual report.
- **The sum** is this year's first half plus last year's second half. **The usual-share rule** is this year's first half
  divided by the average share its first half had in earlier years known that day. **The range** is the one the study
  made around the sum that day, meant to hold 8 times in 10.
- Every figure is divided by last year's full year and rounded to a tenth before anything is subtracted, so what is
  printed adds up.

## Inside the forecaster (`machine/`)

One page (`machine/index.html`, `ja.html`) on the hierarchical model whose sales forecasts were locked in
`tokyo-comps/arena/record/2026`. Three pictures to touch, each running the real calculation:

| File | What it does | How it is held to the Python code |
|---|---|---|
| `model.js` | one company's distribution: a Student-t for each of 400 posterior draws, averaged, read at 199 levels | all 123 locked sales forecasts, 19 quantiles each: within 0.001% of the year's sales (largest difference seen: 0.00015%). A company the model has not met: the same |
| `nuts.js` | the No-U-Turn sampler on the model's own density of (ρ, c), every other number held at its mean | the same moves as `arena/nuts.py` from the same random numbers, to 1e-9; 4,000 stops against the Python chain and against a sum over a grid |
| `borrow.js` | one company's years put back into a fit made without it | four whole new fits: ends and middle of the belief within 0.2 points |

`page.mjs` and `text.mjs` write the pages (through `build.mjs`), `draw.js` draws them there and in the browser, `words.js` has
the sentences that change. The numbers come from `tools/machine.py`, which samples the locked fit again with the same seeds,
stops unless every locked forecast comes out again to six decimals, and touches no sealed file. `--check` runs in about a
minute and needs `tokyo-comps/arena/requirements.txt`; it allows one step in the last stored digit, because the exponential
function of numpy differs in its last bit between processors.

What the page simplifies, and says: only sales; the map shows two of 338 numbers, so its hill is narrower than the model's
real uncertainty and lies a little beside its middle; a stranger is judged by its sector alone. The numbers printed as locked
are the locked file's own; the page's arithmetic takes over when something is changed.

```sh
python3 home/tools/machine.py --check      # the numbers
node --test home/tests/machine.test.mjs    # the arithmetic
node home/tests/browser-machine.mjs        # the page, in three browsers
```

## Who is closer? (`company/`)

For each of the 123 company-years locked on 25 December 2026: what the plain sum, the company's usual share and the model named before
the lock say about the full year. The visitor pulls the end of the year along a ruler and sees whose forecast would be nearest. Nobody
has won: the end is the visitor's own, until the annual report is filed.

- `contest.json` is written by `tools/company.py` from `tokyo-comps/arena/record/2026` (read, never written). A test compares all of it
  with the lock again, in another language.
- **The company's own forecast is not in the file.** Each figure has a field for it, `said`, and it is null: no source has been found
  that clearly allows its use. The page says "has not been read here yet". `tools/company.py` fills it from the two readers' entries in
  `tokyo-comps/data/guidance/`, as the company's word stood on the day of the half-year report: `{value, on}` or `{low, high, on}`, with
  `since` and `before` if earlier releases were read too, or `{kind}` where there is no figure to use (`none`, `words`, `other_period`,
  `withdrawn`, and `not_used` for one that did not pass the checks of `tokyo-comps/guidance/entry.py`). Tests run all of these on invented numbers. A file marked `"test": true` is
  shown with a line that says so, and `build.mjs` refuses to make a page of it.
- "The middles" compares distances. "The whole ranges" is the CRPS over the 19 locked quantiles, in yen; for a single number the CRPS is
  the distance. The registered test uses other units (logarithms for sales), so close cases can come out in another order there.
- What the page must not say, held by a test: that somebody beats, wins, fails or is wrong. There is no table of companies by error.

## The sky at half-year (`sky/`)

One star is one company in one fiscal year: 801 finished ones (the game's cases, 2019 to 2025) and 116 of the 119 locked
ones of fiscal 2026 (three restated their last first half by more than 1%, so their two years are not on one basis).
Across stands the change of the first half's sales, up the change of the full year's, both as logarithms. On the dashed line a year went on as it
began. How widely the stars scatter around that line is what a forecast at the half year is up against, and the way the whole cloud
moves from year to year is the shock that all companies share.

- For the open year only the place across is known. The height is the middle of the locked model, so these stars are hollow, and they
  scatter less than real years do. The page says so and a test holds it.
- The radius follows the logarithm of last year's sales. Yellow is only what the visitor picked. A star outside the picture waits at
  its edge and is counted in words.
- "The middle" is the median of each direction, not one company.
- `sky.json` holds columns of whole numbers per year. The page was tried with 3,800 invented companies in ten years (about 720 KB, 280 KB
  packed). Those are made in the browser test and are nowhere on the site.
- `unread` counts companies whose figures are kept sealed for a registered test. The page says how many there are and draws none of them. It is 0 today.
- The search stands beside the years. A chosen company keeps its name and the line through its years while the years play.
- Keyboard: arrow keys step to the next star in that direction; a few stars are never the nearest one, so Page Down and Page Up go through all
  of them. A screen reader hears each star; the table below the map says the same by industry, down to the company.

## When is the total known? (`tide/`)

The total sales and operating profit of all our companies on every day of a fiscal year, from 1 July to the last annual report: seven finished years and the one in progress. The
method, the losing variants and the limits are in `tokyo-comps/docs/TIDE.md`; nothing is computed here.

- `tide.json` is written by `tools/tide.py` from `tokyo-comps/tide/out/real/path.csv`: per day with a report the counts, the largest company that filed, and the 80% range by both ways the page can show, in hundredths of a
  percent of last year. A test compares every number with the source.
- Yellow is the time that has passed, the band is the range as it stood on each of those days, and it moves in steps because it moves only when somebody files. What came is drawn only when the hand reaches the last report.
- The scale is the same for every year of a figure, so years can be compared and none gives its end away.
- The page opens with the newest finished year on 31 December, whatever that year looks like. `#2020` opens another.
- Every figure in the sentences is counted in `page.mjs` (`facts`), and `tests/tide.test.mjs` fails if a sentence such as "winter tells almost nothing" stops being true.
- Keyboard: arrow keys go from one day with a report to the next, Page Up and Page Down by thirty days, Home and End to the season's ends.

## Look up a company (`warehouse/`)

The 4,478 filers of the census by name or code: which reports exist, which are held here and, for those whose reports are held, the figures of each fiscal year
with the report and the label each stands under. Beside it seven ready questions and a box for SQL over the same tables. There is no server; the page loads files of this site and works on them itself.
The five years of Toyota under the search are written into the page by `build.mjs` from `data/years-00.json`, so they need no download.

| File | What it does |
|---|---|
| `../tools/warehouse_page.py` | takes the tables from the warehouse ([docs/WAREHOUSE.md](../tokyo-comps/docs/WAREHOUSE.md)) and from nowhere else, and writes `data/` |
| `data/` | columns as JSON, cut into parts by company; `index.json` has the rows and the SHA-256 of each file and of the committed files behind them |
| `tables.js` | unpacks the files and loads what is asked for, searches the names, puts a company's years together, finds the reports behind an answer, writes the CSV |
| `sql.js` | the query engine |
| `worker.js`, `page.js` | the work runs beside the page, which ends it after 10 seconds, when the visitor says so or when something else is asked. A file whose SHA-256 is not the one in `index.json` is not shown |

**New reports** of a group come with their page: the workflow "Reports of a group" makes these files and puts them into the same pull request ([MARKET.md](../tokyo-comps/docs/MARKET.md#fetching-a-group)). A group with a
gate that does not hold is `unchecked`: its reports are listed as read, and none of its figures is written. After a newer census, or a refresh that brought new reports of the 136, somebody runs these by hand and commits what they write:

```sh
cd tokyo-comps
python3 -m market.release --get reader --work cache/market && python3 -m market.release --get workshop --work cache/market   # the released reports of the two groups
python3 -m warehouse.build --out cache/warehouse --parts cache/market   # about ten minutes, and 7 GB of memory is enough
cd ..
python3 home/tools/warehouse_page.py
node home/build.mjs
```

`--check` demands the same bytes as long as the committed inputs are the ones `index.json` names. When a newer census or newer reports of the 136 are in the repository it says that the page
is older and passes, so that a census can be merged by itself.

**Why an engine of its own.** Measured on 28 December 2026 on the four tables of that day with six questions, in Chromium with the processor slowed six times and a line of 1.6 Mbit/s
with 150 ms delay, on the main thread, on a machine that was busy with other work: read them as sizes, not as a race. The middle column is sql.js 1.17.0, a build of SQLite. DuckDB was not run in the browser; its size decided.

| | This engine | SQLite | DuckDB (1.33.1-dev57.0) |
|---|---|---|---|
| Program, packed | 13 KB with `tables.js` | 336 KB | 8.1 MB, 40 seconds on that line |
| Ready for a first question | 1.6 s, names loaded | 2.6 s, then 11 s to fill the tables | not run |
| A question, tables loaded | 35 to 200 ms | 25 to 200 ms | not run |
| Memory of the scripts | 35 MB | 103 MB | not run |
| The page's security policy | stays as it is | has to allow `'wasm-unsafe-eval'` | the same |
| Says which reports a row was made of | yes | no | no |

The last line is the reason. The price is a part of SQL: one SELECT with joins on equal columns, no subqueries, no OVER.

**Where engines differ**, this one does the following. The random questions are written for each judge so that this table is all that separates them.

| | Here | SQLite | DuckDB |
|---|---|---|---|
| `5/2` | 2.5 | 2 | 2.5 |
| `x/0` | NULL | NULL | an error or infinity, by its setting |
| NULL when sorted | last, both ways | first, last with DESC | last |
| `LIKE` | capitals and full width make no difference | capitals of a to z make none | exact; `ILIKE` is not |
| a number and a text compared | an error | allowed | converted |
| rows that tie | no promised order, also under LIMIT | the same | the same |

**How it is checked.** `tests/warehouse.test.mjs` asks 2,000 random questions over small invented tables full of NULLs and ties; Node's own SQLite must give the same rows in the same order. SQLite is
then asked which rows of the tables belong to each row of the answer, and the engine has to name exactly those. On 28 December 40,000 further questions were compared with DuckDB 2.0.1:
156,004 rows, no difference; it refused some that divide by zero. `tokyo-comps/tests/test_warehouse_page.py` does the same with 300 (`QUESTIONS=40000` for all). Fourteen faults planted in the engine one by one were all caught. The page's figures are compared with the frozen panels, all of them, value, report and label.

**Smaller files.** Most figures of a row come from one report, so its number is stored once and only the exceptions beside it; the operating margin is stored only where it is not operating income over sales. On 2 January 2027
that took `years` from 2.7 to 1.7 MB packed and `periods` from 2.6 to 1.9. All 3.5 million values were compared with the files before, and none differs.

**Emissions** are the ministry's ([EMISSIONS.md](../tokyo-comps/docs/EMISSIONS.md)): one legal entity without its subsidiaries, April to March, before credits. They lead to a row of the ministry's file and to no report at EDINET.

**Sealed companies.** Their names, codes, first and last day and numbers of reports are in `companies`, which is the public census. The script stops if one is in any other table, and a test looks for their codes in the committed files.

**What a hostile question can do.** At most 4,000 characters, 500 operators, 60 brackets deep and 500,000 joined rows; `LIKE` has no regular expressions behind it; nothing is evaluated as code or written as HTML; in a CSV a text
that a spreadsheet would run as a formula gets an apostrophe. A link may carry a question and it is run on arrival, under the same limits.

**Limits.** `years` and `periods` show the newest report's figure; what was known on an earlier day is a question for the warehouse, except for the first figure of sales and operating income. EDINET's direct address of a
report has not been checked from here, so the page gives the document number. With 17 times as many companies (invented figures, which pack badly) the first question to `years` took 28 seconds on the slow line and the second 0.2;
before the reports of the workshop group are shown here, the report numbers and labels should go into files of their own, which only an opened row needs.

## The score

Points gained in a round = the sum's miss − the player's miss. It is the size of the miss that counts, not the number of
rounds won: the full year ended above the sum in about three cases out of four, so "the sum plus a tenth" would win most
rounds and know nothing. With misses added up it gains next to nothing (a test checks that).

**What ten rounds can show: nothing about skill.** Over the 801 cases the usual-share rule gains 1.97 points a round on the
sum, with a standard deviation of 5.55. A one-sided test at 5% sees such a player 8 times in 10 after
((1.645 + 0.842) × 5.55 / 1.97)² ≈ 50 rounds. That is about rounds drawn at random from this list; it says nothing about
years that are not in it, where companies share one economy and rounds would not be independent.

## What the game does not say

The two rules are arithmetic, not the forecasts companies publish, which are not in this data. A player who knows the
history of these years has an advantage the rules did not have; that is why the name and the year are hidden until after
the answer. The cases say nothing about share prices, and nothing here is investment advice.
