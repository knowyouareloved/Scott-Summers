# What more companies are worth

*Protocol, and later the results, of the models for the whole market (`guidance/scale/`): sales and operating profit of the full year from the half-year report, for thousands of companies at once.*

**Status: Part I written on 28 December 2026, before any forecast of these models was scored on a real company.** Part I is carried out
twice: on the 136, whose years have been looked at many times (workshop, no evidence; done, Part II), and by one command on the 1,734 workshop companies of the
market, whose reports are here since 30 December. That run was made on 2 January 2027; its results are Part IV. Part III says how its choice is frozen; it was written while the run was going and none of its scores had been read. The sealed companies are not touched, and the claims of [`UNSEEN.md`](UNSEEN.md) are not changed here.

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

# Part II. Results on the 136

***Workshop: exploratory, all of it.** Computed on 28 December 2026 after Part I was public in the project's history. Tables: [`tables.md`](../guidance/scale/out/real/tables.md). Nothing here was tried on a new company.*

**In short.** More training companies like ours bring little: 1% to 5% in CRPS from 55 to about 105 companies, most of it for the learner without a formula. In an invented market where the model is exactly right, going from 109 to 1,387 companies brings 1.5% for sales and 0.9% for profit. Whether real small
companies bring more is the question for the workshop group. A missing industry cost nothing that could be seen, and the bar for "no loss" was not reached either. The shared shocks describe sales of an industry's companies better than independence does; for profit they do not.

## 1. Does the new sampler give the old model?

Yes. `tree-old` has 1.002 (revenue) and 1.000 (operating profit) of the locked `hier`'s CRPS, in every year within 2%; the bar was 1%. On one autumn's data all twelve shared numbers agreed within 0.08 of their own spread.
A second program that shares no code with this one gives the same CRPS for run A.

Known answers ([`known.md`](../guidance/scale/out/known/known.md)): over 300 invented panels none of 20 quantities is rejected after Holm's correction. The smallest p is 0.008, for the tails (log nu); 0.15 after correction. A colleague's separate 250 panels had the same quantity second lowest, 0.039 before
correction. It may be chance, or the tails lean slightly; the open years' forecasts are calibrated in both.

## 2. All methods, everybody in training

CRPS over that of the locked `hier`, mean of the seven years, with 95% intervals over years.

| | Revenue (825) | years below | 80% held | Operating profit (843) | years below | 80% held |
|---|---:|---:|---:|---:|---:|---:|
| plain sum | 1.545 (1.414 to 1.676) | 0 of 7 | 75% | 1.201 (1.085 to 1.317) | 0 of 7 | 73% |
| own share | 1.136 (0.950 to 1.323) | 2 | 77% | 1.174 (0.958 to 1.391) | 1 | 75% |
| `hier`, locked | 1 | | 76% | 1 | | 70% |
| `tree` | 0.982 (0.951 to 1.013) | 5 | 80% | 0.980 (0.922 to 1.037) | 4 | 76% |
| `boost` | 1.109 (1.022 to 1.196) | 1 | 67% | 0.955 (0.855 to 1.054) | 3 | 69% |
| `both` | 1.012 (0.979 to 1.046) | 3 | 75% | 0.940 (0.885 to 0.995) | 6 | 74% |

- **`tree`'s gain is fiscal 2020.** Without that year it stands at 0.994 and 1.001. Its ranges hold more often (lowest year 67% and 66%, against 59% and 56%).
- **`boost` loses for revenue,** as `trees` and `forest` did before it, and its ranges are too narrow for both figures.
- **`both` is the best row for profit.** It is one of three new rows, the years are used up, and against the locked `pool` it has 0.959 (0.854 to 1.064), which settles nothing. That last comparison was not in Part I.

## 3. Q1 and Q2: more training companies

Forecasts of hidden companies, CRPS over that with all (about 105) in training. Fiscal 2021 to 2025, the years in which every model could forecast at every size.

| Companies | Revenue: `tree` | `boost` | `both` | Profit: `tree` | `boost` | `both` |
|---:|---:|---:|---:|---:|---:|---:|
| 14 | 1.071 | 1.058 | 1.042 | 1.081 | 1.161 | 1.105 |
| 27 | 1.042 | 1.068 | 1.038 | 1.037 | 1.087 | 1.052 |
| 55 | 1.018 | 1.047 | 1.024 | 1.011 | 1.039 | 1.016 |

The words, each model on all of its own complete years (7 for `tree`, 5 for the others):

| | CRPS per doubling | last step, 55 to all | Q1 | Q2 |
|---|---:|---:|---|---|
| Revenue `tree` | −6.8% (−16.2% to +3.6%) | 0.970 (0.946 to 0.994) | *cannot tell* | *not more honest* |
| `boost` | −1.9% (−3.5% to −0.2%) | 0.955 (0.943 to 0.968) | *gain* | *not more honest* |
| `both` | −1.3% (−3.2% to +0.5%) | 0.977 (0.965 to 0.988) | *cannot tell* | *not more honest* |
| Profit `tree` | −6.4% (−14.4% to +2.4%) | 0.992 (0.969 to 1.014) | *cannot tell* | *not more honest* |
| `boost` | −5.0% (−7.4% to −2.5%) | 0.964 (0.916 to 1.012) | *gain* | *not more honest* |
| `both` | −3.4% (−4.6% to −2.2%) | 0.985 (0.965 to 1.005) | *gain* | *more honest* |

- **The words are fragile.** They turned for three of six when a fault in the comparison was mended (Deviations). Five years are few, and the learner's two missing years are the pandemic's first and the one before.
- **`tree`'s steep slope is one year.** In the autumn of 2019, 14 companies have fewer than 30 finished company-years, and its CRPS was 2.9 times that with all for revenue. From 2021 on the slope is small.
- **What I expected and what came.** For `tree` I had said under 1% per doubling from 55 on: 3.0% came for revenue, 0.8% for profit. For `boost` 2 to 5%: 4.5% and 3.6% came. It stays behind `tree` for revenue, as expected, and is ahead for profit with 27 companies or more, which I had not expected.
- **If the model were exactly right** ([`known.md`](../guidance/scale/out/known/known.md)): 14 companies cost 10% (sales) and 5% (profit), 109 cost 1.5% and 0.9%, from 400 on nothing is left to gain. In single worlds the 80% range held 65% to 93% even with 1,387 companies: that is the one shock of the year, and no number of companies teaches it.

## 4. Q3: an industry without a company

| | Revenue, 16 industries | Operating profit, 15 industries |
|---|---:|---:|
| `tree` | 1.005 (0.980 to 1.029) | 1.009 (0.974 to 1.043) |
| `boost` | 1.002 (0.947 to 1.057) | 1.020 (0.983 to 1.058) |
| `both` | 0.995 (0.957 to 1.033) | 1.018 (0.982 to 1.054) |

*Cannot tell*, six times: the middle is near 1, the intervals reach beyond 1.02. Our industries are consumer trades, makers and railways. Whether construction or steel behave like them is not in these numbers.

## 5. Totals

Ratios to the same company forecasts drawn independently; in brackets the years below 1, of seven.

| | Variogram within industries (decides) | CRPS of the industries' totals | their 80% range held | the whole basket's 80% range held |
|---|---:|---:|---:|---:|
| Revenue: independent | 1 | 1 | 76 of 115 | 3 of 7 |
| `tree` | 0.913 (7) | 0.997 (4) | 88 of 115 | 4 of 7 |
| factors | 0.912 (6) | 0.996 (4) | 94 of 115 | 6 of 7 |
| plain sums | 2.000 (0) | 1.664 (0) | 69 of 115 | 3 of 7 |
| Profit: independent | 1 | 1 | 79 of 111 | 4 of 7 |
| `tree` | 0.995 (3) | 0.993 (5) | 89 of 111 | 4 of 7 |
| factors | 1.002 (3) | 0.993 (4) | 95 of 111 | 4 of 7 |
| plain sums | 1.571 (1) | 1.194 (2) | 70 of 111 | 3 of 7 |

- By the rule of Part I the shared shocks of `tree` are *better than apart* for revenue and *not better* for profit. The older factors do as well, so a model of its own was not needed for this.
- Company, industry and basket add up in every draw. The ranges of the industries' totals are nearer to 80% with shared shocks (77% and 80% of them held, against 66% and 71%), and the middle of a total is no better.
- The whole basket gives seven outcomes. Four of seven inside an 80% range does not show that a range is right.

## 6. Emissions

No emissions file is held yet. The three rules and the join are written and tested by hand-worked cases and on made-up companies ([`carbon.py`](../guidance/scale/carbon.py)); on the empty table the command says that it is empty. When emissions are made to follow sales in the invented data the rule
with sales is ahead on all four days, and when they do not it is not.

**What others have done.** Searched on 28 December 2026 with a general search engine; no paper could be opened, so these are titles and nothing is said about what they found. The one request to Google Scholar was not completed. The titles that came up are about *estimating* what a company did not
report: "Greenhouse gases emissions: estimating corporate non-reported emissions using interpretable machine learning" ([arXiv 2212.10844](https://arxiv.org/pdf/2212.10844), not opened), "Estimating corporate carbon emissions using artificial intelligence"
([Banque de France](https://www.banque-france.fr/index.php/en/publications-and-statistics/publications/estimating-corporate-carbon-emissions-using-artificial-intelligence), not opened). On *forecasting* a company's next years, only FactSet's "Emissions trajectories versus targets"
([page](https://insight.factset.com/emissions-trajectories-versus-targets-a-forward-looking-signal-for-investors), not opened) came up. Five searches are no review.

For models learned from many series at once, the paper to read is Montero-Manso and Hyndman, "Principles and algorithms for forecasting groups of time series: locality and globality" ([arXiv 2008.00444](https://arxiv.org/abs/2008.00444v3), not opened today).

## 7. The program

- **One fit** of 1,734 invented companies with ten years, two chains on two idle cores: 11 seconds; with `boost` 22 seconds a figure; 250 MB. Beside other work 23 to 63 seconds. `guidance/market.py` took 14 minutes for 3,000 companies, four chains one after another.
- **The run on the 136:** 1,782 fits of `tree`, about 100 minutes on two shared cores. Six fits, four with 14 companies and two of run C, stayed outside the sampler's bars (worst R-hat 1.056, smallest effective size 58); they are named in the tables.
- **The run on the 1,734** is one command and not a matter of minutes: worked out from the times above, about 13 hours, most of it run C. It keeps every finished year and goes on where it was stopped. That estimate has not been tried.
- **The command was rehearsed** on the 136 out of the warehouse, with fewer sizes and years: 1,771 open years, none read differently because of a later report. For the 1,734 that number will not be zero.

## 8. Limits

- Everything above rests on seven fiscal years that were used to build the models before these.
- The hidden companies resemble those in training: large, long listed.
- `hier` in the table of section 2 is the arena's forecast. In the tables of run B it had the hidden company in its fit and newer reports, so "over `hier`" there is a comparison against a forecaster who knew more.
- Nobody outside the project has checked this.

## Deviations

- **28 December 2026, while run B was being computed and before any of its scores was seen.** With 14 companies in the autumn of 2019 fewer than 30 company-years are finished, the least that study 2 draws a line through (`CARRY_MIN_ROWS`). `boost` starts from that line, so it says nothing there, and `both`
  neither. Part I had not thought of it. The program stopped at that point; it now leaves the two out where this happens, and a year in which one size is missing for a model is left out of that model's slope.
- **After the look: sizes were compared on different companies.** Where only some of the hidden fifths or random choices lacked the 30 company-years, the program kept the year and compared half of its companies at one size with all of them at another (for revenue in 2020, 199 of 415 forecasts with 14 companies). Found by a
  second reader of the numbers; a test with a known answer shows it (`test_a_year_in_which_a_size_lacks_companies_is_left_out`). Now such a year is left out for that model, as the deviation above already said. No forecast was made again. Both results:

  | | Q1 before the mend | after | Q2 |
  |---|---|---|---|
  | Revenue `boost` | *cannot tell*: −1.2% (−3.3% to +1.0%), last step 0.963 | *gain* | unchanged |
  | Revenue `both` | *gain*: −1.5% (−2.9% to −0.1%), last step 0.978 | *cannot tell* | unchanged |
  | Profit `boost` | *gain*: −3.9% (−7.2% to −0.5%), last step 0.973 | *gain* | unchanged |
  | Profit `both` | *cannot tell*: −3.1% (−4.4% to −1.7%), last step 0.991 | *gain* | unchanged |

  `tree` is not touched. This counts as a second look.

---

# Part III. How the chosen models are frozen

*Written on 2 January 2027, after the run on the 1,734 was started and before any of its scores was read. What is settled here can therefore not lean on them. Which model it applies to, if any, is decided by section 5 of Part I.*

**The claims** N1 (operating profit) and N2 (revenue) are in [`UNSEEN.md`](UNSEEN.md), with their test. Nothing there changes.

| | Settled |
|---|---|
| Who teaches | all workshop companies except banks, insurers and brokers, and nobody else. Not the 136, not the reader group: the choice was made on workshop companies alone, and a model that learned from others would be a different one |
| From which day | one fit a fiscal year, on 20 October, from the panel as it stood that day; seven fits a figure, 2019 to 2025 |
| Which forecasts count | half-year reports filed after 20 October of the year, as in run B. Among the workshop companies that is a little over six in ten. Companies that close in December or so report earlier; no forecast is made for them, and a sentence beside the result says so |
| Against what | `hier` as it was frozen before, on the same company-years |
| A sealed company | brings its own earlier reports for its own level and spread. What companies share is taken from the files and never fitted again |
| Settings | those of `MARKET` in `study.py`, chains, draws and the rule for a second, longer run included. The seed is made of the words `frozen`, figure and year |
| A fit that did not mix | is used and named. There is no third try |

**What the files hold.** For `tree`: the draws of everything companies share (the 14 numbers, the years, the industries). For `boost`: the line, the common errors, the trees as numbers and not as a stored program, and the news of each day. For `both`: both.
They go to `guidance/scale/frozen/`, and `UNSEEN.md` names them by hash.

**Before they count**, the files have to pass three checks, whatever the scores say:

1. A workshop company taken out of the teachers and asked through the files gets the forecast that the program of run B gives it, up to the noise of the sampler: the typical difference under a tenth of the forecast's own 80% range.
2. Changing a later report of a company asked, or any figure of another company asked, moves no forecast.
3. The opening runs from start to end on invented companies, with the new models in it, and refuses a second time.

**The program** is `guidance/scale/frozen.py`, tested on the 136 before any model was chosen (`tests/test_guidance_frozen.py`): `boost` through the files gives the digits of run B's program, `tree` the same forecast up to the sampler's noise,
and the opening runs on invented companies with new models in it while U1 and U2 stay as they are without them. The same checks are made again on the files that are really frozen.

If one of the three is not met by 28 February, the opening goes ahead without the new models, as `UNSEEN.md` says.

---

# Part IV. Results on the 1,734

***Workshop: exploratory, all of it.** Computed on 2 January 2027 by the one command, seven and a half hours on two cores. Tables: [`tables.md`](../guidance/scale/out/market/tables.md). Companies without a finished year, banks, insurers and brokers fall away: 943 companies and 10,496 forecasts of hidden ones are left. The sealed companies were not touched.*

## 1. What was chosen

Error over that of the locked `hier`, the mean of seven yearly ratios, on hidden companies with all others teaching:

| | Revenue | Operating profit |
|---|---:|---:|
| `tree` | 1.051 (0.869 to 1.233) | 1.009 (0.982 to 1.035) |
| `boost` | 1.077 (0.818 to 1.335) | **0.929** (0.773 to 1.084) |
| `both` | 1.006 (0.865 to 1.147) | 0.945 (0.860 to 1.029) |
| Named by the rule of Part I | none | `boost` |

So N1 goes into the opening with `boost`, and there is no N2.

## 2. Why this is not an improvement yet

**One company-year made the choice.** The yearly ratios of `boost` for profit are 1.039, 1.047, 0.998, 0.953, 0.964, 0.943 and, in fiscal 2025, 0.559. That last one comes from Cuorips (4894), a young drug maker whose sales in the first half of the year before were 8 million yen. Its loss is
many times its sales, and the error of `hier` there is 1,044% of sales where the typical one is 0.7%. We read its figures again in the reports: they are right. Without this one company-year:

| Operating profit, over `hier` | `tree` | `boost` | `both` |
|---|---:|---:|---:|
| as the rule counts | 1.009 | 0.929 | 0.945 |
| without one company-year of 5,610 | 1.014 | 0.986 | 0.974 |

Then `both` would have been named. The rule was written before the look and stays: `boost` is frozen. But the rule was a poor one, because a mean of errors over sales lets a company with hardly any sales outweigh a thousand others. The next one will use a score with a bound.

**The claim N1 is counted in such a score** (z, between −1 and 1, `UNSEEN.md`), which one company cannot carry. There `boost` has a mean of 0.009 on these companies and is closer than `hier` in 51% of cases. What we expect from the opening is therefore *these years cannot tell them apart*.

**For revenue the old model stays ahead**, mostly because of fiscal 2021, where all three new models are far worse (1.34 to 1.70). In four or five of the other years they are a little better. We have not looked into why and name no cause.

## 3. What more companies are worth

| | Error per doubling of the training companies | Last step, 800 to about 1,130 | By Part I |
|---|---:|---:|---|
| Revenue `tree` | +0.5% (−1.0% to +2.1%) | 1.001 | *no gain worth having* |
| Revenue `boost` | −1.4% (−2.5% to −0.4%) | 0.993 | *no gain worth having* |
| Revenue `both` | −0.7% (−1.5% to +0.2%) | 0.993 | *no gain worth having* |
| Profit `tree` | −1.1% (−2.4% to +0.2%) | 0.991 | *cannot tell* |
| Profit `boost` | −2.3% (−2.7% to −1.8%) | 0.978 | *gain* |
| Profit `both` | −1.3% (−1.9% to −0.7%) | 0.999 | *no gain worth having* |

- For sales, 50 companies teach the hierarchical model as much as 1,133 do. Only the learner without a formula, and only for profit, still gains at the largest size. The 2025 company weighs on that number too.
- **Ranges** are *more honest* with more companies for `boost` on profit, *not more honest* elsewhere. 80% ranges held in 72% to 79% of cases.
- **An industry nobody has seen** costs nothing worth speaking of, for every model and both figures (28 industries). A company is mostly told by its own past and by its first half.

## 4. Totals

For revenue the shared shocks of `tree` are *better than apart* by the rule, for profit *not better*. The 80% range of the whole basket held in three and four of seven years. The older factors held in six of seven, with ranges twice as wide.

## 5. The program

1,885 fits of `tree`. Forty stayed outside the sampler's bars after the second, longer try (worst R-hat 1.288); none of them is among the fits with all companies, on which the choice rests. No half-year report was read differently because of a later one, where Part II expected some: the day-by-day panels differ from today's in labels only.

## 6. The files

`guidance/scale/frozen/` holds `boost` for operating profit, seven fits learned from all workshop companies. The checks of Part III on the real files:

1. The program of run B and the files give a hidden fifth of the companies the same scores in every year, to the last digit that was stored (1,123 company-years). The first try did not: the files had left out the news of companies without a finished year. That was a fault of the writing and not of the model; it is mended and has a test.
2. and 3. are tests: nothing of another company and nothing later moves a forecast, and the opening runs to its end on invented companies with new models in it.
