# What changed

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
