# The companies' own forecasts

Listed companies in Japan say in their earnings releases what sales and operating profit they expect for the year. This folder is
where those numbers will stand once they may be read, with the release, page and day of each.

**On 27 December 2026 it holds no number.** The program, the forms and the rules are here. For no company has anybody yet decided
that its release may be read for this project, and without that decision the program refuses an entry.

```
python -m guidance.entry sheet --reader A --first 20   # an empty form for reader A; the same for B
python -m guidance.entry check                         # are the entries complete and possible? prints no figure
python -m guidance.entry compare                       # both forms -> the three files a program writes
python -m guidance.entry compare --check               # exit 1 unless those files are what the forms give
```

## Where the numbers may come from

Read on 27 December 2026, by somebody who is not a lawyer.

| Source | Has them? | May we? |
|---|---|---|
| The company's own release, on its investor pages | yes, on the first or second page | undecided, company by company: `sources.csv` |
| EDINET | hardly. Of 59 annual reports held here as text, 2 give both numbers for the year ahead, as of the start of the year. None of the 3,459 in-year extracts mentions a forecast (they hold figures, not whole texts) | yes, the licence is open |
| J-Quants, the exchange's data service | yes | no: [private use only](https://jpx-jquants.com/ja/termsofservice), and passing on edited data or academic use is not private |
| The exchange's own pages of releases | yes | no: [no second use without permission](https://www.jpx.co.jp/term-of-use/index.html) |
| Pages that copy releases | yes | no: a copy is not a source |

A single fact or figure is not a work under Japanese copyright law, says the textbook of the
[Agency for Cultural Affairs](https://www.bunka.go.jp/seisaku/chosakuken/seidokaisetsu/pdf/94387501_01.pdf) (2026, page 5). Several companies ask for more
than that in the terms of their sites, for instance consent before any use, or before a link. Whether such terms bind a
reader who writes down one number is not decided here.

## Files

| File | Written by | What it is |
|---|---|---|
| `sources.csv` | a person | per company: what its robots file and its terms say, on which day, and the verdict: `yes`, `no`, `unclear` or empty. A `yes` counts only with the name of the person who gave it and the day |
| `readings/A.csv`, `readings/B.csv` | one reader each | what stands in the release, as printed. The readers do not look at each other's file; the form shows no figure this project already holds |
| `decisions.csv` | a person | where the two differ: the field, the value that holds, who decided, why. The entries stay as they were written |
| `guidance.csv` | the program | one row per company, year, line and release: the numbers on which both agree |
| `disputes.csv` | the program | what is open |
| `coverage.json` | the program | where each of the 123 company-years of the [locked record](../docs/ARENA.md) stands, what stood on the day its half-year report was filed, and how often the two readers differed |

No release is stored, only its SHA-256. A page address is written as text, because some companies do not want links to single pages.

## What an entry says

One row per release: `H1`, `Q1`, `Q3` for earnings releases, `N1`, `N2`, … for notices in between. For sales and for operating profit each:

| `kind` | Meaning |
|---|---|
| `point` | one number for the full year, in `…_low` |
| `range` | both ends. The exchange allows it. The middle is worked out by the program, and the ends stay |
| `words` | an aim or a direction without a number |
| `none` | it says that it gives none, or the table is empty |
| `other_period` | a number, but not for the full year. One company forecasts nine months; that is never taken for a year |
| `withdrawn` | an earlier number taken back |

`…_half` is the half-year figure printed in the same release. `…_label` is the name of the line as printed: "operating profit", "core
operating profit" and "business profit" are different things.

## What makes a number usable

- Both readers agree on every field, or a person has decided.
- The half-year figure in the same release is the one the locked record stands on, to less than one printed unit. That catches a wrong
  company, year, unit or scope, and a profit that is measured another way. A later release has no half-year figure to hold
  against ours; it counts if its line has the same name, standard and scope as one that was checked.
- The first half is 28% to 70% of the forecast year's sales, the band of [INYEAR.md](INYEAR.md). Outside it, a person looks again and writes `confirmed`.
- Nothing about that company-year is in dispute. The open release may be the newer one.
- Both readers looked at the company's news for anything later, up to the day asked about (`watched_until`; the earlier of their two days counts). A
  notice that both missed is the one mistake neither the two entries nor the half-year check can see.

`standing_on(rows, code, year, line, day)` gives the last thing a company had said by the end of a day, whatever it was. A forecast
taken back is not the forecast before it.

## Limits

- Two readings remove slips. They do not remove a mistake both readers make, except where the half-year check sees it. `watched_until` says that
  somebody looked, not that nothing was overlooked.
- In a trial, 8 of 17 companies' releases could be opened by a program. Four sites refused, and they were left alone. The 17 were not drawn at
  random, so the share is a hint. Who can be read is not a random part of who gives a forecast.
- A company's number may be meant as a forecast, a target or a cautious promise. The files record what was said, not what was meant.
- One company in the trial changed the meaning of its operating profit this year (early use of IFRS 18). The half-year check covers that only
  if the year's outcome is measured the same way.
