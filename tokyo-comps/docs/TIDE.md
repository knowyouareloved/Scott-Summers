# The whole, while its parts report

*Method (`tide/`), written before its first table, and later what came out.*

**Status: a workshop piece of 27 December 2026.** Everything on past years here is exploratory: fiscal 2019 to 2025 have been looked at many times in this
project, and the forecasts used below were built on them. Nothing is locked. Part I was committed before the first total was computed with this program; what
was done differently afterwards stands under "Deviations", not in Part I.

For education only. Nothing here is investment advice, nothing forecasts a share price, and nothing is compared with the forecasts companies publish
themselves, which are not in our data. Nobody outside the project has reviewed this.

---

# Part I. Method

## 1. The question

All our companies together will sell some amount in a fiscal year. Their reports arrive one by one over twelve months. On a day D some companies have filed
their annual report, some only their half-year report, some neither. **What can be said on day D about the total, and how does that narrow?** The same for operating profit.

The one thing a reader should take away is whether the total is known long before the last report, or not. "As good as known" is fixed here, before looking:

- **sales:** from the first day after which the 80% range is never wider than 2% of last year's total;
- **operating profit:** from the first day after which it is never wider than 10% of last year's total.

A narrow range that is wrong is not knowledge. So beside each such day stands whether the ranges from that day on held.

## 2. What is known to me before the first table

| | |
|---|---|
| Totals once every half-year report is in | Looked at last night in this round (`guidance/`): over the seven years, 80% ranges built as if companies were independent held the total in 3 (sales) and 2 (profit) of 7; with a shared year and shared industries more often. For the profit total the plain sum's middle was closer on average than the model's |
| Whether companies of an industry miss together | By the score named to decide it (the variogram within industries) the shared factors did **not** beat independence on these companies. They repaired the ranges of industry totals |
| The start-of-year forecast alone | Its 80% ranges held 69.5% (sales) in the seven years, the locked model's 76.5%; for profit 70% (`ARENA.md`, Part II) |
| Fiscal 2020 | A shock no earlier year had. Every range made in the summer of 2020 rests on years without one, except that the reports of the summer itself are heard |

**What I expect:** the total is mostly settled by the half-year reports of November for sales and much less so for profit; the simple rules are hard to beat in the
middle; ranges as if companies were independent are too narrow; hearing the reporters helps before November and little after it.

## 3. The days, and what counts as a report

- **Two reports count: the half-year report and the annual report.** They are the two that every company still files with EDINET. First and third quarter reports
  existed there until 2024; they are left out in every year, so that the replayed years are read as today's have to be. Somebody who used them then knew more.
- **Day of knowledge = day of filing with EDINET.** A company announces its results at the exchange earlier: days earlier for a half year, some weeks for a full
  year. An observer of the exchange knows the total sooner than this replay does. Every day named here is a day of filing.
- **A fiscal year Y** is the project's usual one: all company-years that end from 1 April of Y to 31 March of Y + 1.
- **The season of year Y opens** on 1 July of Y, or on the day the last company of the basket filed its annual report for the year before, if that is later (after
  the spring of 2020 it was). From then on every company has a last year. It ends with the last annual report.
- **Named days**, the same every year, on which the scores are taken: 1 July, 31 August (halves of the December companies are in), 31 October (those of the February
  companies), 10 November (the middle of the March companies' halves), 30 November (all halves, but for stragglers), 31 March (years of the December companies), 31 May (of
  the February companies), 20 June and 25 June (the March companies' years are coming in). A named day before the opening is skipped and counted as missing.

## 4. The basket

A total can only be followed if the same companies stand in it from the first day to the last.

- **In the basket of year Y:** every company-year for which study 2 made a start-of-year forecast with a range. One basket for sales, one for profit (companies that
  state no operating income cannot be in the second).
- **Left out, with the reason and the share of last year's sales printed:**

| Reason | When |
|---|---|
| `new_revenue_standard` | sales only: the first year under a new revenue standard, by date, as in study 2 (many companies in fiscal 2021 and 2022) |
| `standard_changed` | the annual report states the figure under another accounting standard than last year's did |
| `not_comparable` | no figure for twelve months from the same place; the year end moved |
| `no_annual_report` | taken over, merged or delisted before the annual report |

- **This uses hindsight, and there is no way round it:** who will leave is not known in July. A total of companies that no longer report has no outcome. The forecast of a day is
  therefore the forecast of the companies that stayed. What a real observer could not know, which of them would leave, is counted, not modelled.
- A company without a usable half-year report stays at its start-of-year forecast until its annual report.
- **The basket is not Japan, and not the same from year to year.** Baskets of different years are never compared in yen. Every figure is a percentage of the same companies' last year.
- An annual report that restates last year's figure (a business sold, another way of counting sales) is scored as it stands. Every table of middles is printed a second time
  without the companies whose annual report restates last year by more than 1%.
- **Few companies carry the total.** Beside each basket stands how many equally large companies it is worth, 1 ÷ Σ (share of sales)².

## 5. The forecast

**Each company's own forecast is taken as it was published**, never fitted again here:

- nothing filed: the start-of-year forecast of study 1 (`start`), with the range it had on the day last year's annual report was filed;
- half-year report filed: the hierarchical model's forecast of that day (`hier`, the model locked for fiscal 2026), from the arena's frozen table;
- annual report filed: the figure itself.

Both forecasts are published as 19 quantiles. Between them, straight lines on the scale of a normal score; beyond the outer two, a straight line that goes on at the slope of the last
step, or at the mean slope from the middle if that is steeper. This stand-in is tested against the model's own 199 levels, sampled again.

**The total needs all of them at once.** Two things that happen to every company are given a common part:

- **its news:** how far the half-year report moves its forecast, in units of the start-of-year range;
- **its last surprise:** where the year ends within the half-year forecast's range.

Each is a normal score z = √ry · (year) + √rs · (industry in that year) + √(1 − ry − rs) · (its own), the factors of `guidance/together.py`. The shares ry and rs of both are learned from
**earlier years only**, on the opening day, with all their uncertainty; so is the part of a start-of-year range that a half-year report usually resolves. A silent company's score is
√v · news + √(1 − v) · surprise.

Four ways to add up, each containing the one before:

| | Way | What it adds |
|---|---|---|
| 1 | `apart` | companies are independent; a report says something about its own company only |
| 2 | `together` | news and surprises share a year and an industry. The total's range becomes wider; nobody's middle moves |
| 3 | `hearing` | the shared parts are worked out from the reports that are in, so the silent companies move with those that reported: with the news in autumn, with the surprises in spring |
| 4 | `stretched` | all ranges are as much wider or narrower as those of earlier years should have been |

A total is the sum over companies within one joint draw (4,000 draws, the same random numbers on every day of a year, so that a change from one day to the next is a report and not noise).

## 6. The simple rules it has to stand beside

| Rule | A company without a report | With a half-year report | With an annual report |
|---|---|---|---|
| **sum of plain sums** | last year | reported half + last year's other half | the figure |
| **sum of usual shares** | last year | reported half ÷ the company's own usual share of the year | the figure |
| **growth carried** | last year × growth of those that have reported (their plain sums against their last year) | its plain sum × (years filed ÷ the plain sums those companies had) | the figure |

For profit "growth" is a change in profit per yen of last year's sales, since profits can be near zero; the sum of usual shares uses study 2's rule for profit.

A rule gives a point. Points are compared with the middle of the model's range by the absolute miss. To compare ranges too, each rule gets one from its own misses at the same named day in
earlier years (Student's t with as many degrees of freedom as years, centred on the rule), from three earlier years on. That is a range with almost no data behind it, and it is what a person with these rules would really have.

## 7. The scores, and how one of the four ways is chosen

For each year, target and named day: the miss of the middle; the CRPS of the total; whether the 80% range held; the interval score of that range (its width plus ten times whatever the total lies outside
it). In percent of last year's total. A year's score is the mean over its named days, so the early, uncertain days weigh most. Years weigh alike.

**The page shows a range, so the range decides.** Starting from `apart`, a further way is taken if, against the last one taken, (a) the mean over years of the ratio of interval scores is below 1, (b) it is lower in
at least 4 of 7 years, and (c) the mean ratio of the CRPS is at most 1.02. Sales and profit are chosen separately. If no way is taken, `apart` is shown and said to be too narrow if it is. All four are printed whatever is chosen.
The variogram score within industries, which decides whether shared factors describe the companies, is printed too, with its verdict, first if they lose.

Choosing one of four on the same seven years flatters the one chosen. These numbers describe the past; they are no proof for the next year.

## 8. What seven years cannot show

- **There are seven totals, not 7 × 9 × 130 numbers.** The nine named days of a year look at one and the same total; companies share its shock; sales and profit of a year are not independent.
- A range that truly holds 80% holds in 4 to 7 of 7 years with a chance of 97%. Three or fewer would be a sign of ranges too narrow (3%); **no count can show that they are right.**
- "Closer than a rule" in 7 of 7 years has a chance of 1 in 64 if both are equally good (two-sided), 6 of 7 one of 1 in 8. A mean over seven years, one of them 2020, says less.
- The next year's shock is drawn from a spread learned from two to eight years. If it is of a new size, every range here is too narrow, as in 2020.
- The companies were chosen in 2026 among those listed then: survivors, large, many of them consumer names. Nothing here is an estimate for all listed companies or for the economy.

## 9. Known answers first

Before the real years are run: invented markets of 119 companies in 17 industries with sizes as unequal as the real ones, seven earlier years, the same calendar and the same code from learning to total. Truth is drawn from the
model, and from worlds it does not assume: no dependence at all; a year's shock three times the usual; companies with fat tails; another dependence in the last year than in the earlier ones. Printed per world
and named day: how often the 80% range of the total held, and the CRPS of each way against `apart`. **Pass:** in the world as assumed `hearing` holds 77% to 83% on every named day, and the draws
given what has been reported agree with the exact conditional normal distribution worked out with full matrices.

## 10. Fiscal 2026

The year in progress is shown as it stood on the last day the panel knows (24 December 2026): a nowcast from public reports, exploratory, **not locked**, no advice. It uses the way chosen above and
learns from fiscal 2025 and earlier. The few annual reports of fiscal 2026 already filed enter the total as figures; how well single companies were forecast is not printed, as everywhere in this project.
