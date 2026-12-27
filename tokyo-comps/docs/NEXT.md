# The next generation of the model

*Sales and operating profit of the full year, together, from the half-year report. Protocol and results of the search for a successor to `hier`.*

**Status: Part I was committed on 27 December 2026, before any forecast of the new models was scored on a real company.** It is not a lock and not a registration: every fiscal year used
here had been looked at many times. The locked models ([`ARENA.md`](ARENA.md)) stay as they are and stay in their contest. What passes here is a *candidate* for a later lock, nothing more.

For education only. Nothing here is investment advice or concerns a share price. Nobody outside the project has reviewed this. No company's own forecast is used.

---

# Part I. What will be done, and what would count

## 1. What is weak, from tables already published

| Weakness of `hier` | Where it stands |
|---|---|
| Operating profit after a first half with an operating loss: its 80% range held 41% of 76 outcomes, its 50% range 24%. The typical miss was 3.4 times that of the others (2.99 against 0.89 points of sales), its range only 1.6 times as wide | [`guidance/README.md`](../guidance/README.md), section 5 |
| Operating profit over all: the 80% range held 70% of 843, and 73% without the 76. So the loss-makers are a part of the fault and not all of it | the same |
| Revenue: 76% of 825, from 59% (fiscal 2022) to 95% (2024) | the same; `ARENA.md`, Part II |
| Sales and profit are forecast apart: nothing says what a poor second half of sales does to profit | `arena/README.md` |
| One scale per company, whatever its state | the same |
| Symmetric errors: the outcome was above the middle for 61% (revenue) and 54% (profit) | `guidance/README.md`, section 5 |

One correction to how this was handed to me: `hier` does **not** put profit on a logarithm. It forecasts the profit of the remaining months as a share of last year's sales, so a loss is an ordinary number to it. What it lacks is the
idea that a company in that state is harder to forecast.

**What the data cannot give.** Of the 76 first halves with a loss, 33 are of fiscal 2020, 20 of 2021, 12 of 2022, 11 of the three years after. **Before fiscal 2020 the panel held none that was scored.** So for the first 33 no model that keeps to
its day can have learned anything about losses as such. It can only have learned what a large change of the first half means.

## 2. What these years can prove

Little, and this decides how the rest is written.

- **The years are used up.** Two studies, thirteen locked entrants, and this round's tables have been read on them. The features tried below (a loss, the size of the change, skew) were chosen *because* these years showed the fault.
  Walking forward keeps the later years out of the parameters. It cannot keep them out of the idea.
- **So no p-value is printed.** A p-value is the chance of such a result under a plan fixed without the data. There is no such plan here, and correcting for the looks of this page alone would leave out all the earlier ones. Differences come with an interval over the seven fiscal
  years, as a description of how much the years disagree.
- **What to expect from luck.** A candidate exactly as good as `hier` is ahead in at least 5 of 7 years in 23% of cases (29 of 128), if years are coins. Three candidates that resemble each other push that up. The rule in section 5 asks for more than this, and still a success would be
  weak evidence. A gain found this way usually shrinks on new years.
- The test that counts is a forecast on file before its outcome (`UNSEEN.md`, section 7).

## 3. The candidates

Two new models and one mixture. Each has a reason, and a test against a known answer that has to pass before it meets a real table.

**`pair`: sales first, then profit given sales.** The model of the arena, written twice and joined.

    rest of the year's sales     w  = a + rho (w' - a) - c y                                       + year + sd e
    rest of the year's profit    w  = a + rho (w' - a) - c y + lambda (g2 - (1 - c) g1)            + year + sd e
    log sd = lam + own scale + year + half-year report + d ln((1 + |y|) / 2) + delta [operating loss in the first half]
    e: Student-t with another spread above than below,   log ratio = 2 (alpha0 + alpha1 tanh(y / 2))

*y* is the change of the first half on a year before, *w'* last year's shape, *g1* and *g2* the growth of sales in the first half and in the rest. Profits are shares of last year's sales in the same months.

- *Profit is sales times margin.* If sales move by *g* and a share lambda of that reaches the profit, the first half says *y = lambda g1 + e1* and the rest *lambda g2 + (1 - c) e1*. That gives the second line without a parameter of its own for the first half. Lambda differs by industry, pooled.
- *It is one joint model.* p(sales, profit) = p(sales) p(profit | sales), and the two halves share no parameter, so the posterior is the product of the two and each half can be sampled by itself: exact, not an approximation. A forecast draws sales first and puts that draw into the
  profit's line. Its two-dimensional distribution is the output.
- *The state.* d (one per industry, pooled) and delta start from **zero on average**: the priors do not know that losses are hard, although I do. delta is for profit only.
- *Skew.* Falls and rises of the first half may be followed by another shape of surprise. alpha0 and alpha1 start from zero as well.
- With d, delta, lambda, alpha at zero the model **is** `hier`, number for number. A test holds the two densities equal.

**`forest`: no formula.** Two random forests over the errors that a simple line leaves (half of the change carried on, by industry, as in study 2), each divided by the company's own usual error. A new company-year gets the past company-years
that fall into the same leaves, with their weights: a distribution, and for sales and profit a joint one. Inputs: what `pair` knows, and the margin's level, size, month, and the median change of the companies that have reported. 500 trees, leaves of at least 10, one input in three at each split. **Nothing is tuned.**
Reason: if the state matters in a way I did not write down, a learner that needs no form should find it. It is also the cheap one.

**`stack`: old and new.** The arena's `pool` with its rule unchanged (weights that would have done best on outcomes filed by the day, pulled to equal ones), over its six forecasts and the two new ones. Sales and profit are joined with the
dependence of `pair`. Reason: `pool` was the best for profit, and mixtures are hard to beat.

**Not tried, with the reason:**
- *A correction of the ranges by group from past misses.* The group that needs it had no past member before 2020 and few later, and the arena's self-correcting ranges came a year late (`ARENA.md`, Part II, section 5).
- *The margin's level inside the scale of `pair`.* A company's own scale already holds its usual size.
- *A tuned learner.* Tuning on seven years is one more look at them. `trees` of the arena is there for comparison.

**Fixed before the first real table:** all of the above, in `guidance/next/config.py`, whose hash goes into every output.

## 4. How they are judged

**Walking forward.** The arena's calendar and cases, unchanged: a half-year report is forecast on the day it was filed, from what anybody had filed by then; models are fitted again after every ten newly finished company-years; the weights of `stack` see
outcomes filed by the day. Nothing inside a model may see the year it is scored on. A test plants wrong figures in later filings and asks for the same forecasts.

**Cases.** Study 2's scored half-year points of fiscal 2019 to 2025, where every method has a forecast: 825 for sales, 843 for operating profit, 762 with both. All methods on the same cases, old ones as published.
**Beside them:** the plain sum (`rest`), own share (`share`), `hier`, `pool`, `trees`.

**Scores**
- *CRPS*, from the 19 quantiles, and *held*: how often the 50%, 80% and 90% ranges held. *Interval score* of the 80% range, which punishes a range that is wide and one that misses.
- *By group*, those of `guidance/groups.py` and thirds of the size of the first half's change.
- *Calibration*: the rank of the outcome in its forecast, in ten bins, per method.
- *Sales and profit together*: the CRPS of first + second and of first − second, averaged, with both figures measured from the plain sum's middle in units of its 80% range (known on the day, the same for every method). It is proper for what it looks at, and it notices dependence:
  in invented data with a correlation of 0.4 it puts the right forecaster ahead of "independent" in 96% of single years, the energy score in 92% ([`pair.md`](../guidance/next/record/pair.md)). The energy score is printed too. `hier` gets two versions: independent, and
  with a correlation learned from finished years, so that the new model does not win against a straw man.

**Intervals** are Student-t over the seven yearly means, as in the arena.

## 5. What decides

Four numbers per candidate, twelve in all, read **once**:

| | Asks for |
|---|---|
| **K1** profit | mean of the yearly CRPS ratios to `hier` at most **0.98**, and below 1 in at least **5 of 7** years |
| **K2** loss-makers | of the 76, the 80% range holds at least **65%**, and the mean interval score is lower than `hier`'s |
| **K3** sales | mean of the yearly CRPS ratios to `hier` at most **1.01** |
| **K4** together | mean of the yearly ratios of the joint score to `hier` *with a learned correlation* at most **1.00** |

- K1 to K4: **candidate for the lock**. K1 and K2 only: candidate **for operating profit only**. Otherwise: **dropped**, and said to be dropped.
- If several pass, the one with the lowest K1; within 0.01 the simpler one, in the order `forest`, `pair`, `stack`.
- A candidate whose profit CRPS is not below `pool`'s is a successor of `hier` and **not** the best model here. That is then said in the same sentence.
- If none passes, the old model stays and the page says so.
- `pair` may only stand if its sampler does: R-hat at most 1.05 and 100 effective draws in every fit (once more, twice as long, where not, as in the arena), at most 0.5% of draws diverging in any fit, and simulation-based calibration without a rejection after Holm's correction.

**After the look** nothing in a candidate is changed to score better. A fault in a program may be mended if a test with a known answer shows it; then both results are printed and it counts as a second look. Fits of `pair` without one of its parts, and with a second seed, are made to explain the
result. None of them can become a candidate.

## Amendments made before the first score

| # | Day | Part I said | Holds instead | Why |
|---|---|---|---|---|
| A1 | 27 Dec 2026 | Section 5: the sampler's rule holds for every fit | for every fit that a scored or an open forecast rests on; the others are named in the tables | Seen while the posteriors were being sampled, from the sampler's numbers alone: the second fit for profit (February 2019, 99 company-years, hardly more than one year a company) does not mix even four times as long (R-hat 1.055). Seven unscored company-years of fiscal 2018 rest on it. No forecast had been scored |
