# The next generation of the model

*Sales and operating profit of the full year, together, from the half-year report. Protocol and results of the search for a successor to `hier`.*

**Status: finished on 27 December 2026. None of the three candidates passed, so `hier` has no successor and nothing here is proposed for a lock (Part II).** Part I was committed before any
forecast of the new models was scored on a real company. It is not a lock and not a registration: every fiscal year used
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

---

# Part II. What came out

***Workshop: exploratory, all of it.** Tables: [`guidance/next/out/real/tables.md`](../guidance/next/out/real/tables.md). One look, on 27 December 2026.*

**In short.** Three new ways to forecast sales and profit, and none passed the rule written before. For operating profit all three had a lower mean CRPS than `hier` (4.5% to 5.6%), but each was ahead in only 3 or 4 of 7 years and the rule
asked for 5. After a first half with a loss their ranges held 61% to 67% instead of 41%. That is better and still not right. The likely reason is that a loss is less a trait of a company than an event of a year: 53 of the 76 fell in fiscal 2020 and 2021, and in 2021 nearly all were missed in the same direction.

## 1. The rule

| Candidate | K1 profit over `hier` (at most 0.98; 5 years) | K2 after a loss, 80% held (at least 65%); interval score (`hier`: 33.3) | K3 sales over `hier` (at most 1.01) | K4 together (at most 1.00) | |
|---|---:|---:|---:|---:|---|
| `forest` | 0.960, **3 of 7** | **61%**, 22.4 | **1.115** | **1.023** | dropped: fails all four |
| `pair` | 0.973, **3 of 7** | **62%**, 25.1 | 0.987 | 0.974 | dropped: fails K1, K2 |
| `stack` | 0.961, **4 of 7** | 67%, 19.1 | **1.033** | 0.986 | dropped: fails K1, K3 |

Bold is what failed. Two misses are narrow (`stack` lacks one year, `pair` three points of coverage). The bars stay where they were: moving them after the look would make them worthless.

## 2. Operating profit, 843 company-years

| | CRPS, % of sales | over the plain sum's, mean of years | 80% held | against `hier`: saved | 95% interval over years |
|---|---:|---:|---:|---:|---|
| `stack` | 1.61 | 0.802 | 81% | +5.6% | −7.3% to +18.3% |
| `forest` | 1.61 | 0.810 | 76% | +5.2% | −6.1% to +16.1% |
| `pair` | 1.63 | 0.810 | 74% | +4.5% | −13.4% to +22.2% |
| `pool` (locked) | 1.65 | 0.825 | 82% | | |
| `trees` (locked) | 1.64 | 0.825 | 73% | | |
| `hier` (locked) | 1.70 | 0.840 | 70% | | |
| own share | 1.97 | 0.970 | 75% | | |
| plain sum | 2.03 | 1.000 | 73% | | |

Every interval against `hier` contains zero. The gain is one year for each: fiscal 2020 for `pair` (0.68 of `hier`'s CRPS), 2021 for `forest` (0.76). Without that year `pair` would be worse than `hier` on average (1.02) and `forest` level with it (0.99).

## 3. After a first half with a loss

80% range held, and interval score in % of sales (lower is better):

| Fiscal year | company-years | `hier` | `pool` | `pair` | `forest` | `stack` |
|---|---:|---:|---:|---:|---:|---:|
| 2020 | 33 | 45%, 36.9 | 76%, 13.7 | 79%, 13.4 | 36%, 33.3 | 76%, 12.4 |
| 2021 | 20 | 10%, 43.7 | 55%, 29.3 | 20%, 54.3 | 85%, 16.1 | 55%, 32.0 |
| 2022 to 2025 | 23 | 61%, 19.1 | 65%, 19.4 | 74%, 16.7 | 74%, 12.4 | 65%, 17.4 |
| all | 76 | 41%, 33.3 | 67%, 19.5 | 62%, 25.1 | 61%, 22.4 | 67%, 19.1 |

- **2020.** No loss had been seen. `forest` can only repeat what it has seen and held 36%. `pair` knew that a large fall means a wide range and that lost sales take profit with them, and held 79%.
- **2021.** The year turned. Of the 20, 16 were already better than a year before, and the outcome lay **above** `hier`'s range in 17 and below it in 1. `pair` was as wrong (16 above). It had learned from 2020 what a slump does and met a rebound.
  A wider range for each company is the wrong tool for a miss that nearly all share. `forest` had just been given the 33 cases of 2020 and did well.
- **So the 76 are closer to two or three events than to 76 tests.** No percentage in this table deserves more trust than that.
- **`pool`, already locked for profit since 25 December, held 67% of them** with an interval score of 19.5, as good as anything new. That was not in the list of weaknesses, which looked at `hier` alone. Whoever wants a range after a loss should take `pool`'s.

## 4. Revenue, and the two together

- **Revenue:** `pair` 0.987 of `hier` (saved 0.9%, interval −2.3% to +4.4%), 80% held 77% against 76%, lowest year 69% instead of 59%. `forest` is 11.5% worse than `hier`, `stack` 3.3%.
- **Together** (762 company-years): `pair` 0.974 and `stack` 0.986 of `hier` with a learned correlation, below 1 in 3 of 7 years each; again fiscal 2020 makes the mean. Sales and profit do go together: `hier` learns a correlation of about 0.5 from its own past errors, and
  that alone improved its joint score in 6 of 7 years, by 0.9%. That needs no new model.

## 5. What the parts do

Made after the look, with fewer fits, so the rows are compared with each other ([`explain.md`](../guidance/next/out/explain/explain.md)). A second seed moves the CRPS by 0.3%.

| `pair` for profit | CRPS over that with all parts, mean of years | fiscal 2020 | 80% held after a loss |
|---|---:|---:|---:|
| all parts | 1 | 1 | 62% |
| without the link from sales to profit | 1.037 | 1.37 | 55% |
| without the state (size of the change, a loss) | 1.003 | 1.01 | 53% |
| without skew | **0.981** | 0.93 | 67% |

- **The link did the work,** and nearly all of it in fiscal 2020: a slump of sales that is carried into profit. About 20% of a change in sales reaches the profit (80% range 15% to 24%).
- **The state** widened the ranges where it should and left the CRPS as it was. The size of the change mattered. The loss itself added little once the size was known (delta 0.19, −0.03 to 0.39, at the end).
- **Skew was a mistake.** It learned from the first years that surprises are on the upper side after a fall, and paid for it. Without it the ranges after a loss would have held 67%. That is known only because the years were looked at, so this version is not a candidate either.

## 6. The program

- **Sampler of `pair`:** 49 fits that judged forecasts rest on, worst R-hat 1.038, smallest effective size 125, 1 of 150,000 draws diverged. One early fit does not mix (amendment A1).
- **Known answers** ([`known.md`](../guidance/next/out/known/known.md)): simulation-based calibration over 300 panels rejects none of 23 quantities after Holm's correction. The smallest p is 0.006, for d, whose
  true value ranks a little too often in the upper half: that may be chance, or the sampler puts the state's weight slightly too low. In invented worlds where the new parts are true, ranges after a loss hold 82% (old model 62%) with a CRPS 9% lower; where the old model is true
  the new parts cost 0.3%; and where no loss had been seen before, they still hold 78%. The model does what it was made for. The real years do something else.
- **`forest`:** finds a spread that is four times as wide after a loss, and the correlation that was put in, on invented companies (`tests/test_guidance_next.py`).
- **No look ahead:** false figures planted in later filings move no earlier forecast by a bit (same file).

## 7. What follows

- **Nothing here goes into the lock of March 2027 as a claim.** The old models stay.
- **Found afterwards, and so only an idea:** `stack` was ahead of `pool` for profit in 6 of 7 years (saved 2.8%, interval +0.6% to +4.9%). It is one of fifteen comparisons printed for profit and none of those that decide, and `stack` holds the same
  forecasts as `pool` and two more. It could be *locked without a claim* beside the others, and would then be tested at no extra cost.
- **What a next attempt should try is not a better range per company but the year:** what a slump does to all, and how it turns. Seven years hold one such event. The rest of the market adds companies to it and no second event (`UNSEEN.md`, section 1).
- **Should a lock want these forecasts:** for the 136, one command and about 3.5 minutes of one core give the open years. `forest` comes out as committed; `pair`, and `stack` through it, differ from the committed file by the sampler's noise (Deviations). **For the whole market `pair` is
  not ready.** On 1,000 invented companies one fit of both halves took 14 minutes of one core and had not mixed (R-hat 1.15 and 1.07; [`cost.md`](../guidance/next/record/cost.md)). It would need several times the draws, and three times as many companies about three times as long: hours
  per fitting day, not minutes. Neither model has been tried on 3,800.

```
python -m guidance.next.study --open DIRECTORY     # forecasts of the open years and the hashes they rest on
python -m guidance.next.study --check              # the tables follow from the committed forecasts, code and data have the committed hashes
python -m guidance.next.study --smoke --check      # everything again on made-up companies, byte for byte
```

  The open years of fiscal 2026 are written in [`forecasts.csv`](../guidance/next/out/real/forecasts.csv). They are **not a lock** and carry no claim.

## 8. Limits

- The features were chosen because these years showed the fault, and still the rule was not met. With other bars it would have been, which is why the bars had to stand first.
- 136 large companies that were alive in 2026. Two of the seven years are one pandemic.
- `pair` passes a fall of sales on to profit by one straight line per industry. A company with high fixed costs and a deep fall loses more.
- Everything was done inside one project; nobody outside has checked it.

## Deviations

- **The invented worlds, not the forecasts, had a fault:** one of 16 worlds drew a growth of sales without the band the forecasts keep it in, and its quantiles were read wrongly. Mended before the real table was read; the worlds were run again, the 300 calibration panels
  were kept after five of them, made again, came out equal. (All of it was sampled again after the next point.)
- **After the look: the sampler of `pair` depended on the processor.** numpy's logarithm ends in another last digit with and without the AVX-512 unit. The state, ln((1 + |y|) / 2), came from it, 11 of the 1,999 values used here differ, and a chain that starts from another digit ends as
  another chain. GitHub's machines showed it: every number of the run on made-up companies differed. The state is now worked out in `pair.c`; with numpy's AVX-512 or AVX2 code switched off, and with two compilers, the chains are equal bit for bit. A processor or C library without fused
  multiply-add can still differ. The rule, the model and its constants are untouched.
  **The committed real run was not replaced.** It keeps the hashes of the two files that made it. Sampled again with the mended program it gives the same verdict in every cell: `pair` K1 0.970 (0.973), 3 years, K2 62%, K3 0.984 (0.987), K4 0.973 (0.974); `stack` K1 0.960 (0.961),
  4 years, K2 68% (67%), K3 1.032 (1.033), K4 0.986; `forest` identical. In brackets the committed numbers. This counts as a second look, and nothing was chosen by it.
- **A test failed because a chain was caught.** In one short run on made-up companies a chain fell into a narrow corner, 59 of 250 draws diverged, and it left only after some 400 draws. The test now follows the rule of the real fits (four chains, again and twice as long where they disagree) at the
  same bar of 1.05; 40 of 40 seeds pass, 3 of them at the second try. In the real fits that count, no chain stood still for more than 4 draws and one draw diverged in all. The one fit left out by A1 has this trouble.
