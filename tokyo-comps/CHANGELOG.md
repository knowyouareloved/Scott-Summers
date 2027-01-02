# What changed

## New models trained on 1,734 companies, 2 January 2027

- The run of [docs/SCALE.md](docs/SCALE.md) on the workshop companies: no new model beats the locked one for sales. For operating profit `boost` is named by the rule written before, and one company-year made the difference.
- It is frozen as files in `guidance/scale/frozen/` and goes into the one test on the sealed companies.

## The reports of 2,167 more companies, 2 January 2027

- The reader group (437 companies) and the workshop group (1,734) are fetched and passed every check: 41,413 reports. With the 136 that makes 46,484 reports of 2,303 companies. The 2,171 sealed companies are unread.
- The ministry's emissions are loaded, fiscal 2009 to 2020, 841 companies, and the look-up page shows them.
- The page's two large tables load about a third less, with every value the same.
- Its table no longer puts sales of a holding company alone beside figures of its group.

## The warehouse, 28 December 2026

The way from the 136 companies to all of them. The figures are still those of the 136; no report of another company has been fetched.

- The census ran: 4,478 companies, 143,510 reports, no day missing ([docs/MARKET.md](docs/MARKET.md)).
- `warehouse/` turns reports into tables that keep what was known on which day. For the 136 it gives the frozen panels again, 109,627 and 89,737 rows, none different ([docs/WAREHOUSE.md](docs/WAREHOUSE.md)).
- A workflow fetches the reports of a group of companies, and a list of checks decides whether they may be used. It is tested on invented companies and starts by hand.
- `emissions/` reads the environment ministry's figures by company. No file has been loaded yet ([docs/EMISSIONS.md](docs/EMISSIONS.md)).
- `guidance/scale/` has models for thousands of companies and a test written before the first score ([docs/SCALE.md](docs/SCALE.md)).
- A page to [look up a company](https://hiroyukisen.com/Scott-Summers/home/warehouse/) and query the tables.

Not touched: the locked record, both registered studies, the frozen data.

## Beat the company, end of December 2026

Started to answer one question: at the half year, who is closer to what the year becomes, the company or a rule? It cannot be answered yet, and this
entry says why first. What could be finished without the answer is finished.

- **The companies' own forecasts are not here.** No source was found that clearly allows their use, so no number was entered. The protocol
  ([docs/GUIDANCE.md](docs/GUIDANCE.md)), the forms for two readers, the lock and the score are written and tried on invented companies; the protocol is a
  draft. Others have asked the same and found the company ahead ([docs/LITERATURE.md](docs/LITERATURE.md)); that is what is expected here too.
- **What did not work.** Knowing that companies miss together did not make the joint forecast better by the score that decides, for sales or for profit. After a first
  half with an operating loss the 80% range of the hierarchical model (`hier`) held 41% of 76 outcomes; that of the mixture locked for profit (`pool`) held 67%. With fewer companies in the fit the forecasts were not visibly
  worse, so more companies like ours are no promise of better ones ([guidance/README.md](guidance/README.md)).
- **No better model yet** ([docs/NEXT.md](docs/NEXT.md), `guidance/next/`). Three candidates to follow `hier`, with the rule that decides written before any score. None passed: for
  profit each had a smaller average error, but was ahead in only 3 or 4 of 7 years where 5 were asked. Nothing is proposed for a lock.
- **The total while the reports arrive** ([docs/TIDE.md](docs/TIDE.md), `tide/`). Seven past seasons, day by day, method written first. For sales the ranges were too narrow: at
  the end of November they held 3 of 7 totals. For profit they held 5, and the plain sum's middle was closer than the model's. A page shows it:
  [When is the total known?](https://hiroyukisen.com/Scott-Summers/home/tide/)
- **The locked model and companies it never met** (`guidance/newcomer.py`, `strangers.py`). It can be asked about them without a new fit; on our own companies, hidden from it, nothing
  visible was lost. That makes a test on the rest of the market possible ([docs/UNSEEN.md](docs/UNSEEN.md), a draft).
- **The way to every listed company** ([docs/MARKET.md](docs/MARKET.md), `market/`). A census, a fetch that can be interrupted, checks that say how many planted faults they miss, and a
  sealed half. Rehearsed on invented companies. The first real request waits for the owner.
- **Two more pages** on the site: [Who is closer?](https://hiroyukisen.com/Scott-Summers/home/company/), the locked forecasts of 123 companies on a ruler, and
  [The sky at half-year](https://hiroyukisen.com/Scott-Summers/home/sky/), every company-year as a star.
- **Seven cases left the game.** Their annual reports had restated last year's sales by more than 1%, so the two years were not on one basis; SoftBank's year to March 2020 stood at
  +30% where its own report says +4%.

Not touched: the locked record, both registered studies, the frozen data.

## Arena, December 2026

Forecasts put on record before the annual reports that will answer them exist, with the rule that will score them.

- **Why.** Two studies could not show that a model beats simple arithmetic, and by now every past year has been
  looked at. A cleverer model that does well on those years proves nothing.
- **The record** ([docs/ARENA.md](docs/ARENA.md)). Thirteen forecasters (five simple rules, the second study's candidate, seven new ones)
  gave a range for the full year of 123 companies from their half-year reports. 119 of them count; the other four are kept and do not, three because
  their year had ended before the lock and one because it belongs to the next round. The forecasts are locked in one file with the hashes of
  the data, the code and the protocol; a test keeps every byte. `python -m arena.score` holds new annual reports
  against them and nothing else. Today it says that there is no outcome yet.
- **How it will be judged** was written before the lock. The first claim is not about a model at all: that a company's own usual share
  of the year forecasts sales better than the plain sum. The unit of evidence is the fiscal year, not the company,
  because all companies share a year's luck. In simulation three years show that claim about 3 times in 10, even if
  it is as true as it looked. One year cannot decide it.
- **The models** ([arena/README.md](arena/README.md)): a hierarchical Bayesian model with a sampler of its own,
  checked against known answers, its design fixed before any forecast was scored; boosted quantiles; three ways of combining forecasts; ranges that learn from their own misses.
  In the workshop, on the years they were built on, the best had errors 34% smaller than the plain sum's for sales and 19%
  for operating profit. For sales the lead over the best simple rule is not clear even there (interval over years:
  11% worse to 36% better).
- **What did not work** is listed beside it: weights that chase outcomes lost to equal weights for sales, and
  self-correcting ranges around a simple rule grew nearly three times as wide.
- **A section "On the record"** on the page, in both languages: the locked forecasts for the company you picked, when
  they were made, what is still to come. A link that ends in `#at=record` opens the page there.
- **A new home.** The page's address is now https://hiroyukisen.com/Scott-Summers/tokyo-comps/, and its links to the
  source and the papers lead to this repository.
- **The refresh, rebuilt.** Started by hand, it proposes new filings and prices as a pull request and cannot write to
  `main`. No job has both the EDINET key and the right to write. Every stage is all or nothing: each of its commands
  was made to fail in a test, and the old files were back each time ([docs/DATA-ROUTE.md](../docs/DATA-ROUTE.md)).
- **Reports filed after the freeze go beside the frozen panels, never into them** (`data/live/`,
  `pipeline/extend.py`). The old monthly job extended `data/history` in place. Two registered studies and the locked
  record stand on that folder by checksum, so the first refresh would have broken all three, and CI with them.

Known limits when this was written: the refresh had never run on GitHub and was rehearsed offline (`tools/rehearse_refresh.py` at the root). It
first ran on 26 December 2026.

## Nowcast, December 2026

The page can now say where a company's year in progress stands, and the study behind it says plainly that
nothing could be shown to beat arithmetic.

- **Every quarterly and half-year report of ten years.** 3,459 documents of the 136 companies (quarterly 2,979,
  half-year 388, amendments 92), read from EDINET into `data/inyear/`: year-to-date and three-month figures, each
  with its document, element, context and filing day; restatements kept beside what was first filed. The panel
  is checked against itself and against the annual panel, and frozen with the hashes of the code that reads it
  ([data/INYEAR.md](data/INYEAR.md)). `python -m pipeline.inyear --check` rebuilds it offline.
- **A second study, registered before its data existed** ([docs/NOWCAST.md](docs/NOWCAST.md)): during a year, can
  the full year be predicted better than by arithmetic on the reports filed so far? The protocol was written on
  counts of documents alone and clarified twice before the data were read, and the run was made once. Both verdicts are "no clear difference".
  The tested rule saved 24% of the plain sum's error for revenue at the half year (interval over years 11 to 39%)
  and was level with dividing by the company's own usual share of the year, so it did not earn its place. The page
  shows the plain sum, fixed in advance, although for revenue the usual-share rule came closer (error 23% smaller at
  the half year).
- **`nowcast/`**, the package that ran it: five obvious rules, one candidate, three exploratory entries, ranges
  per point of the year, tests that plant later values and check that no earlier forecast moves. One command,
  `python -m nowcast.study`; CI repeats it on a made-up panel.
- **A section "This year so far"** in English and Japanese: what is reported, the plain sum for the full year, a
  range only where earlier ranges held 70 to 90% at that point of the year (at the start of the
  year: no, 69.3% and 69.4%; after the first quarter: no; after the half-year report: yes; after the third quarter:
  profit yes, with one forecast of 600 to spare; revenue no). Where there is none it shows the middle estimate, the count and
  the reason. It also says how much of the year is already reported, that most of a range's narrowing is only the
  calendar, and that nothing was compared with the company's own forecast.
- **The household twin of the question** (a month in progress, on Spendscape's simulator) failed its bar on both
  runs. Nothing was built from it; the bar is Part H of the paper, the result its section 7a.
- **The probe** (`tools/probe_inyear.py`) counts what EDINET lists before anything is fetched. It is how the
  study's size was known before its protocol was registered, and how 38 reports listed with no securities code
  were found.

Found on the way, about the earlier work: twelve annual reports of two companies (Tokyo Metro before its
listing, FamilyMart around its delisting) are listed by EDINET with no securities code and are missing from the
ten-year history. That panel is frozen with its study and was not changed. A test of the refresh failed two days
in seven because its made-up filing could fall on a Saturday; fixed.

Found after the run and left in it, each with its size in the paper: for sales the plain sum is on the low side (the
full year ended above it in 610 of 825 half-year cases); six company-years were scored although their accounting
standard changed at the year end; the flag for restated comparatives misses some; `data/nowcast.json` gives last
year's newest report the day of the first. No verdict changes without the cells concerned.

Known limits: seven fiscal years at the half year, five or six at the quarters, three of them the pandemic's;
operating profit is missing in the early in-year reports of most IFRS filers, so the profit results lean on
Japanese-GAAP companies; the files are as EDINET serves them today, not as on the filing day; since April 2024
there is one in-year report a year, not three; none of the workflows' new parts has run in the joined repository.

## Upstream, December 2026

The page can now say something about next year, and it says how often such statements were right.

- **Ten years of history.** 1,612 annual reports and amendments of 136 companies, filed from 2017 to 2026, read from EDINET. Every
  figure keeps its document, XBRL element and filing date, and what was first reported stays apart from later
  corrections. `python -m pipeline.panel` rebuilds it offline.
- **78 more companies**, the ones people pay in daily life, for the study and for Spendscape. The comps page keeps
  its 58.
- **A forecasting study**, planned in writing before any result was seen ([docs/RESEARCH.md](docs/RESEARCH.md)). No
  model could be shown to beat the simple rules, so the page uses a simple rule. The ranges, built to hold 8 times
  in 10, held about 7 in 10; those below 70% are not shown.
- **A section on next year** in English and Japanese: for now ranges for margin and operating profit, each with its
  record, and the reason why sales has none. No forecast of the share price.
- **A file for [Spendscape](https://github.com/knowyouareloved/spendscape)** in a [fixed format](docs/SNAPSHOT.md).
- **Workflows.** The monthly refresh extends the history and the forecasts; if that part fails, the old files stay.
  CI also runs the study on made-up companies and the page in three browsers.

Known limits: seven or eight years of forecasts can only show large differences; the companies were chosen in 2026,
so those that failed earlier are missing; the new part of the monthly refresh has not run on GitHub yet.
