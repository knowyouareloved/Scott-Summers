# The total, while the companies report

*What can be said about the sales and profits of all our companies together, day by day, while they report one after another: the method (`tide/`), written before its first table, and what came out.
The page to it: [When is the total known?](https://hiroyukisen.com/Scott-Summers/home/tide/)*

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

---

# Part II. What came out

***Workshop, exploratory, seven totals.** Every number is in [`tide/out/real/tables.md`](../tide/out/real/tables.md) (`python -m tide.study`), day by day in `path.csv` beside it. The fourteen
totals and the plain sums of 30 November were counted a second time by a throwaway program that shares no code with the package; they agree to five digits.*

## 1. The losses first

1. **For sales, sharing a year and an industry did not earn its place** by the rule of section 7. Against `apart` the interval score was 1.39 times (`together`), 1.27 times (`hearing`) and 1.44 times (`stretched`) as high, though
   lower in 4 of 7 years each. So `apart` is what the page shows, and **its 80% range is too narrow**: on 30 November it held 3 of 7 totals. If it were right, three or fewer would happen once in thirty times.
2. **That rule was a poor one, and I keep it.** It averages yearly ratios, and a ratio can grow without limit but never fall below zero: three calm years in which a narrow range happened to hold (ratios of about 2) outweigh four in which it failed.
   The ratio of the means over years, computed after the first table, is 0.74 for `hearing`, and 0.84 for the CRPS: it would have chosen `hearing` for sales too. Changing a rule because its answer is disliked would make every number here worthless, so
   the page shows `apart` for sales, says how close it was, and lets the reader switch.
3. **For profit `hearing` is kept** (interval score 0.77, CRPS 0.77, held 5 of 7 on 30 November against 3), but it was better in 4 years, level in fiscal 2023, and worse in 2024 and 2025. `stretched` was worse in every year but one, level there: one wild year, and
   all ranges of the following years are far too wide.
4. **Addition was closer where the model should shine.** Once every half-year report is in, the sum of plain sums missed the profit total by 6.0% of last year's on average, the model's middle by 6.7%; on 31 May 5.8% and 6.3%. For sales, growth carried was closer
   on 20 June (0.59% against 1.28%), no longer on 25 June (0.72% against 0.66%). The model's middle was closer than all three rules for profit on 31 August, 31 October, 10 November (8.2%; the best rule 9.9%) and on both days of June, and for sales on 1 July, 31 August, 31 October, 30 November and 31 March.
5. **The first voices mislead.** On 1 July the few half-year reports that are in come from companies whose year began in autumn; their half ended in spring. Listening to them made the sales forecast worse (mean miss 9.3% against 6.7%).
6. **The two judges disagree, in both figures.** The variogram within industries says yes to shared parts for sales (0.88 on the opening day and 0.93 on 30 November, better in 6 of 7 years each) and no for profit (0.98 and 1.04; 3 and 2 of 7): the opposite of what the total says.
   (`guidance/` found 0.97 for sales with another unit, widths in place of scores.) That is what seven years look like.

## 2. Is the total known long before the last report?

**No.** Mean width of the 80% range shown, in percent of last year's total, and in how many years it held:

| | 1 July (6 years) | 31 October | 30 November | 31 May | 25 June |
|---|---:|---:|---:|---:|---:|
| Sales, `apart` | 6.3, held 3 | 5.8, held 3 | 2.1, held 3 | 2.0, held 3 | 0.6, held 3 |
| Operating profit, `hearing` | 48, held 4 | 37, held 5 | 17, held 5 | 15, held 5 | 6, held 5 |
| Halves in, years in (of last year's sales, sales basket) | 3%, 0% | 18%, 1% | 100%, 2% | 100%, 16% | 100%, 82% |

- By the end of November about two thirds of the width of the opening day are gone. From December to the end of May almost nothing is learned. The rest comes in the second half of June.
- **As good as known** (section 1; the page says *narrow*, since a range that misses is no knowledge). Profit: in June in five years, on the day of the last report in one (2022), and on 29 November in fiscal 2019, when the range was wrong. Sales: in June in four years; before June in three, of which two (2019, 2020) then missed on most days.
- **A range is right or wrong for a whole year.** The sales range shown held what came on 8 of 1,031 days in fiscal 2020 to 2022 and on 1,110 of 1,118 in 2023 to 2025. Whoever counts days there counts one year several hundred times.

## 3. Known answers

[`tide/out/known/known.md`](../tide/out/known/known.md): 1,000 invented markets a world.

- **Where the model is right it works.** With shares drawn from the prior the 80% range of `hearing` held 77% to 81% on every named day (the pass mark was 77% to 83%). In the second world of D3, with shares a little above, it held 78% to 80% but for 76% on 1 July, which is below the pass mark. The draws given the reports agree with the exact conditional distribution from full matrices (`tests/test_guidance_tide.py`).
  Hearing the reporters cuts the CRPS of the total to 0.56 to 0.69 of `apart`'s on the days when some companies have reported and others have not, but only to 0.86 on 10 November; when all halves are in, there is nobody left to hear (0.91).
- **Without any dependence it costs nothing:** CRPS at most 1% higher.
- **`apart` in a world with dependence** holds 37% to 67%. That is the size of the mistake it makes there.
- **A shock three times the usual** breaks every range: `hearing` holds 31% to 50% until November, and recovers (62% to 78%) in spring, when the first annual reports show the shock.
- **Dependence that appears only in the year itself** is not learned from earlier ones: 39% to 72%.

So the gain of hearing is large where shared parts are real and steady. Our seven years show such a gain for profit and not for sales. Whether that is the world or the luck of seven draws cannot be told.

## 4. The stand-in

[`tide/out/standin/standin.md`](../tide/out/standin/standin.md): the published 19 quantiles against the model's own 199 levels, sampled again with the arena's seeds. The middle of the total hardly moves (median 0.1% to 1.7% of the range's width; at most 18%, for profit). **The range is 5% to 9% too narrow with the 19**, because
the far tails of a few large companies are cut. Both choices of section 7 stay the same; the sales range on 30 November holds 4 of 7 with the 199 and 3 of 7 with the 19. The tables and the page use the 19, because they can be checked in minutes from committed files.

## 5. Fiscal 2026 as of 24 December 2026

A nowcast from public reports, exploratory, not locked. All half-year reports are in, and 11 annual ones (3% of last year's sales).

| Change on last year | Shown: 80% range (middle) | The other way | Sum of plain sums | Sum of usual shares | Growth carried |
|---|---|---|---:|---:|---:|
| Sales, 133 companies | +10.2% to +12.1% (+11.2%), `apart` | +10.2% to +13.3%, `hearing` | +6.2% | +12.6% | +12.6% |
| Operating profit, 126 companies | +8% to +24% (+16%), `hearing` | +10% to +22%, `apart` | +10% | +20% | +20% |

For sales read this with section 1: ranges like this one held 3 of 7 times.

## 6. Limits found on the way

- Early closers of a year are partly known to the later fits of `hier`, and their surprises are heard here again: a small double count in autumn.
- News is counted in units of the start-of-year range. For profit those ranges were far too narrow (learned stretch 1.7 to 2.2), so one company with a tiny range can shout. Scores are held within 6.
- The shares ry and rs are learned from earlier years and not revised by the year itself. A year of a new kind (2020) is heard with the ears of the old ones.
- The day of filing is not the day of knowing (section 3 of Part I). For the exchange, the last two weeks of June happen weeks earlier.

# Part III. A proposal: the total of fiscal 2026 on the record

*For the owner and the keeper of the protocols. Nothing is locked by this page.*

- **What:** the 19 quantiles of the total of 24 December 2026, sales and operating profit, by all four ways, and the three simple rules, for the companies of the arena's lock whose year had not ended on the day of the lock.
- **What is new in it:** only how the companies are added up. Their own forecasts are locked and public since 25 December.
- **What decides:** nothing in one year. A total is one number. The use is to begin a series in which the choice of section 7 is made on new years, with the ratio of the means in place of the mean of the ratios, and that change is written down before.
- **When:** before 31 January 2027, or not for this year: the December companies announce in February. Outcomes by the rules of Part I, section 4, closing 31 July 2027.
- **My advice:** do it with the next lock that is made anyway, not alone. The page needs none of it.

# Deviations from Part I

| # | What | Why |
|---|---|---|
| D1 | The ratio of the means over years stands beside the registered mean of the yearly ratios. It decides nothing | Added after the first table, when the weakness of the registered one was seen (Part II, 1, point 2) |
| D2 | Fiscal 2026 is shown with all four ways in the tables and with two on the page, not only with the chosen one | The chosen one is known to be too narrow for sales |
| D3 | Section 9's "world as assumed" is two worlds: shares drawn from the prior, which is what "drawn from the model" means, and shares fixed a little above its mean | Written before the first invented table |
| D4 | The page opens with operating profit | More is open there, so the narrowing can be seen |
