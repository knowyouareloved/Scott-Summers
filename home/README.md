# The front door and "Beat the sum"

The first page of the site (`index.html` at the root), its Japanese twin, the 404 page and a small game played on real
half-year reports. No dependency, no build tool, no request to another site.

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
| `share.png` | the picture a shared link shows, written by `tools/share.mjs` |

The pages are committed as written, so they work without JavaScript. Only the game needs it. Change `text.mjs` or
`build.mjs`, never the HTML:

```sh
node home/build.mjs                    # write the pages
node --test home/tests/*.test.mjs      # rules, data, pages
python3 home/tools/cases.py --check    # the cases are what the frozen files give (needs pandas)
python3 home/tools/shape.py --check    # the same for the shape of a year (standard library and tokyo-comps/nowcast)
python3 home/tools/trace.py --check    # the records of "Follow one number" likewise; --replay reads four reports with the old readers
node home/tests/browser-trace.mjs      # that page in three browsers
node home/tests/browser.mjs            # three browsers, if Playwright is there (see the top of the file)
```

## Where the cases come from

`tools/cases.py` takes every scored forecast of full-year sales made after the half-year report from the second study's
frozen fold table (`tokyo-comps/nowcast/out/real/folds.csv.gz`), 825 of them, and looks up each figure in the filings the
study read (`tokyo-comps/data/inyear/facts.csv`). If a filing and the table disagree, it stops. 17 cases are left out by
two rules that never look at how far a forecast was off, because last year's and this year's figures would not be on one
basis: 6 where the accounting standard changed between the half-year report and the annual report, 11 where the
half-year report restated last year's first half by more than 1%. They are listed in `cases.json` under `left_out`.
That leaves 808, of 135 companies.

- **Last year** is the first half as this year's report states it again, and the full year from the last annual report
  on file that day. **This year** is the half-year report's own figure. **What happened** is the first annual report.
- **The sum** is this year's first half plus last year's second half. **The own-share rule** is this year's first half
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

## The score

Points gained in a round = the sum's miss − the player's miss. It is the size of the miss that counts, not the number of
rounds won: the full year ended above the sum in about three cases out of four, so "the sum plus a tenth" would win most
rounds and know nothing. With misses added up it gains next to nothing (a test checks that).

**What ten rounds can show: nothing about skill.** Over the 808 cases the own-share rule gains 1.96 points a round on the
sum, with a standard deviation of 5.53. A one-sided test at 5% sees such a player 8 times in 10 after
((1.645 + 0.842) × 5.53 / 1.96)² ≈ 50 rounds. That is about rounds drawn at random from this list; it says nothing about
years that are not in it, where companies share one economy and rounds would not be independent.

## What the game does not say

The two rules are arithmetic, not the forecasts companies publish, which are not in this data. A player who knows the
history of these years has an advantage the rules did not have; that is why the name and the year are hidden until after
the answer. The cases say nothing about share prices, and nothing here is investment advice.
