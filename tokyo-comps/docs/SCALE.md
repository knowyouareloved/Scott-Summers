# What more companies are worth

*Protocol, and later the results, of the models for the whole market (`guidance/scale/`): sales and operating profit of the full year from the half-year report, for thousands of companies at once.*

**Status: Part I written on 28 December 2026, before any forecast of these models was scored on a real company.** No report of a new company is held yet, so
Part I is carried out twice: tonight on the 136, whose years have been looked at many times (workshop, no evidence), and by one command on the workshop
companies of the market once they are fetched. The sealed companies are not touched, and the claims of [`UNSEEN.md`](UNSEEN.md) are not changed here.

For education only. Nothing here is investment advice or concerns a share price. Nobody outside the project has reviewed this. No company's own forecast is used.

---

# Part I. Protocol

## 1. The question

On the 136, a model that had learned from 14 companies forecast nearly as well as one that had learned from 109 ([`guidance/README.md`](../guidance/README.md), section 3).
With two random choices of companies per size the intervals were wide. Three questions follow:

- **Q1.** By how much do forecasts of companies *not* used in training improve when the number of training companies doubles? For a model with a fixed form, and for a learner without one?
- **Q2.** Do the ranges become more honest?
- **Q3.** Is anything lost for a company whose industry had no company in training?

## 2. What is known beforehand

The years: all of them, many times. The answer for `hier` on the 136: not visible. `forest` and `trees`, learners without a formula, lost to `hier` for revenue on the 136 and were about level for profit
([`NEXT.md`](NEXT.md), [`ARENA.md`](ARENA.md)). For operating profit the 80% ranges of `hier` held 70%. Thousands of companies do not add a year: the size of the next year's common shock stays badly known whatever is done here.

**What I expect.** `tree`: under 1% better for a doubling from 55 on, nothing visible for profit. `boost`: 2 to 5% for a doubling, still behind `tree` for revenue with 109 companies. No loss for a missing industry above 2%. Ranges no better with more companies.

## 3. The models

| | |
|---|---|
| `tree` | `hier` with the same priors and two more parts: a shock for every industry in every year, and a range that grows with the size of the first half's change. Sampled in another way (`guidance/scale/tree.c`), which makes the size of the market possible |
| `tree-old` | the same program with both parts off. It is `hier`, and is here to show that the new sampler gives the old answer |
| `boost` | boosted trees for each of the 19 quantiles of the error that a simple line leaves, one model for all companies. It sees both figures, the margin, a loss, size, and what the company's industry and the market have reported so far. 100 rounds, rate 0.05, at most 8 leaves of at least 20 company-years. Nothing is tuned |
| `both` | the mean of the quantiles of `tree` and `boost` |

Beside them always: the plain sum (`rest`), own usual share (`share`) and the locked `hier`.

A company that is hidden from training still brings its own past years; the numbers that companies share never see them. A fit whose R-hat is above 1.05 or whose smallest effective size is under 100 is made once more, twice as long;
if it still fails it is used, and named in the tables.

## 4. The runs

**A. Walk.** The arena's calendar and cases, unchanged: 825 company-years for revenue, 843 for operating profit, fiscal 2019 to 2025. `tree-old` has to give the CRPS of the locked `hier` within 1% for each figure. If it does not, the
program is wrong and nothing else is read.

**B. More companies.** For each fiscal year one fit on 20 October; scored are the half-year reports filed after it. A fifth of the companies is hidden at a time, each once, by the same lot as before. Training companies: 14, 27, 55 (five random choices each) and
all that are not hidden (about 109). On the workshop companies of the market: 50, 100, 200, 400, 800 and four fifths.

**C. A missing industry.** For each industry with at least four companies, half of its companies are forecast by a fit without any company of the industry, and by a fit of the same size in which the other half stands in place of as many
companies of other industries drawn by lot. Then the halves change places.

**D. Totals.** One fit a year on 30 November, when nearly all half-year reports are in. All companies whose year is still open are drawn together; an industry's total and the market's are sums within a draw. In per cent of the same companies' last-year sales. Four ways:
`tree` (its own shared shocks), `apart` (the same company forecasts, drawn independently), `factors` (the same company forecasts with the shared factors of `guidance/together.py`, learned from the earlier years' misses), `rest` (plain sums with their old ranges, independently).

## 5. The scores, and what counts

CRPS from the 19 quantiles, and how often the 50% and 80% ranges held. The unit is the **fiscal year** for Q1 and Q2 and the **industry** (all its years together) for Q3. Intervals are Student-t over these units. Company-years are never counted as independent.

**Q1.** Per year, the slope of ln CRPS on log2 of the number of training companies, over all sizes; and the ratio of the largest size to the one before it.

| Word | When |
|---|---|
| *gain* | the 95% interval of the slope lies below zero, and the last step brings at least 1% |
| *no gain worth having* | the 95% interval of the last step's ratio lies between 0.98 and 1.02 |
| *cannot tell* | anything else |

**Q2.** Per year, the distance of the 80% range's share from 80%. *More honest* if the mean distance is at least 2 points smaller at the largest size than at the smallest and in at least 5 of 7 years; otherwise *not more honest*.

**Q3.** Per industry, the ratio of CRPS without its companies to CRPS with half of them. *Loss* if the 95% interval over industries lies above 1; *no loss worth speaking of* if it lies below 1.02; otherwise *cannot tell*. An interval that lies above 1 and below 1.02 is called *a small loss*.

**Totals.** As [`UNSEEN.md`](UNSEEN.md), section 6: the variogram score over pairs of one industry decides about dependence. `tree` describes dependence better than `apart` only if it is lower in at least 5 of 7 years and the CRPS of the industries' totals is not higher. The market's total gives seven outcomes and decides nothing.

Four verdicts for each of two models and two figures come out of Q1 and Q2 and Q3; no correction is made, because on the 136 none of them is evidence, and on the workshop companies they steer the choice of a model and are no claim.

**Nothing is changed after the look** in a model, its settings or these bars. A fault in the program may be mended if a test with a known answer shows it; then both results are printed.

**Which model would be frozen** for the opening, if the proposal in `UNSEEN.md` is accepted: per figure the one of `tree`, `boost`, `both` with the lowest mean over years of CRPS ÷ `hier`'s, on hidden workshop companies in the largest size of run B; within 0.005 the simpler, in the order
`tree`, `boost`, `both`. If none is below 1, none is named. The 136 do not decide this.

## 6. Known answers first

Before a real score: the density with all effects integrated out equals a dense normal density; the sampler gives NUTS's posterior on the same data; simulation-based calibration over 300 invented panels, Holm's correction over the shared numbers, no rejection
at 5%; and run B on invented markets of 1,734 companies in which `tree` is the truth, which shows what the curve looks like when the form of the model is right.

**No look ahead.** Forecasts of a year are made from a panel as it was on the day. Figures planted in later filings, and a closing day or a label changed by a later filing, may not move an earlier forecast. The frozen panels of the 136 carry labels that later reports put on old rows; how many
company-years that touches is counted. For new companies the panel of each day is read again from the reports filed by that day (`python -m warehouse.panel --day`).

## 7. Emissions beside sales

The environment ministry publishes a company's emissions of a year long after it. The files name the day they were put there; nothing is known before that day here, even if an earlier version was public.

- **Known on a day:** emission rows whose file is of that day or before, sales from annual reports filed by then. A year is forecast if its emissions were not known on that day and its sales were.
- **Rules:** last known figure; last known × (the company's sales in the year ÷ its sales in the last known year); last known × the industry's trend (the median yearly change of the industry's companies, or of all where fewer than five are known), once for each year between.
- **Ranges:** each rule's own errors in ln emissions at the same distance in years, known by that day; with fewer than 20 there is no range and only the miss is scored.
- **Not mixed:** figures of the old and the new method (from fiscal 2023), of different scope, or withheld ones. A year is compared only with a year of the same method.
- **No model.** There are four file days for all years up to 2020. That is enough to compare three rules and not enough to test a model. Emissions per yen of sales are shown only for a filer without group accounts: the ministry counts one legal entity, the sales reports the group.
- **What would count:** the rule with sales is better than "last known" if its CRPS (or its miss) is lower on at least three of the four days, all years of a day together. Otherwise no difference is claimed.

## 8. Limits known in advance

- Seven years, one pandemic. A difference between the sizes of a training set is a statement about these years.
- The 136 are large and long listed. What more of *them* are worth says little about small companies.
- Invented markets come from the model's own form, so they flatter it. They show what the program does, never what is true of companies.
- Industries are taken as independent of each other in Q3.

---

# Part II. Results

Not yet.

## Deviations

- **28 December 2026, while run B was being computed and before any of its scores was seen.** With 14 companies in the autumn of 2019 fewer than 30 company-years are finished, the least that study 2 draws a line through (`CARRY_MIN_ROWS`). `boost` starts from that line, so it says nothing there, and `both`
  neither. Part I had not thought of it. The program stopped at that point; it now leaves the two out where this happens, and a year in which one size is missing for a model is left out of that model's slope.
