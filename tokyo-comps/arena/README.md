# The arena: models built on the past, tested only on years that have not ended

Study 2 ([`docs/NOWCAST.md`](../docs/NOWCAST.md)) asked whether a company's full-year revenue and operating profit can be
predicted, once its half-year report is filed, better than by arithmetic. The answer was "it cannot be shown", and
finding that out used up every past year. This package builds the best forecasters we could think of for that
question and **treats the past as the workshop it now is**: fiscal 2019 to 2025 are used to build, compare and
choose, and nothing they say about a model counts as evidence. The test is [`docs/ARENA.md`](../docs/ARENA.md): the forecasts
for the years in progress, locked before those years end.

Nothing here is investment advice, nothing concerns share prices, and no comparison is made with the forecasts
companies publish themselves, which are not in our data. Nobody outside the project has reviewed this.

| File | What it is |
|---|---|
| `cases.py` | what was known on a day, through study 2's loaders only |
| `hier.py`, `hier.c`, `native.py` | the hierarchical model: density and gradient in numpy to read, in C to run, tested equal |
| `nuts.py` | the No-U-Turn sampler, R-hat, effective sample size |
| `known.py` | the model against worlds with a known answer |
| `trees.py` | gradient-boosted quantiles |
| `combine.py` | equal mean, CRPS-optimal pool, online pool with its bound |
| `adapt.py` | ranges that learn from their own misses |
| `entrants.py`, `report.py`, `figures.py`, `study.py` | the walk through time, the scores, the pictures, the command |
| `sequential*.py`, `score.py`, `record/` | the test on new years; described in `docs/ARENA.md` |

```
python -m arena.study --smoke --check      # made-up companies, about a minute, byte for byte (CI)
python -m arena.known                      # the model against known answers -> arena/out/known
python -m arena.study --workshop           # the real panel -> arena/out/real and arena/out/entries
```

Requirements: `arena/requirements.txt`. gcc is used where there is one; without it the numpy version answers, slower.

## 1. One regression that holds all the simple rules

Let w be the rest of the year relative to the part reported: for revenue log(rest ÷ reported), for operating profit the
margin of the rest minus the margin of the part reported, both over last year's revenue in the same months. Let w′ be last year's w, and y the change
of the reported part on a year before. If r is the change of the rest, then exactly

> w = w′ + r − y

and each rule of study 2 is a statement about w:

| Rule | says | as w = a + ρ (w′ − a) − c·y |
|---|---|---|
| plain sum | the rest repeats last year's (r = 0) | ρ = 1, c = 1 |
| change carried | the rest changes like the first part (r = y) | ρ = 1, c = 0 |
| own usual share | the year has its usual shape a | ρ = 0, c = 0 |
| study 2's candidate | a part b of the change carries (r = b·y) | ρ = 1, c = 1 − b |

(For profit the third rule is about margins, not about study 2's shares of profit, which break down near zero profit.) So the question
"which rule?" becomes "which ρ, c and a?", and those can be estimated, with their uncertainty, per company where the data
allow it.

## 2. The hierarchical model

For company i of sector s in fiscal year t, with w and y divided by a fixed unit (0.10 for revenue, 0.02 for profit) so that both
targets share one set of priors:

    w[i,t]  = a[i] + ρ (w'[i,t] − a[i]) − c[s] y[i,t] + u[t] + sd[i,t] · e,       e ~ Student-t(ν)
    log sd[i,t] = λ + ω[i] + h[t] + κ · (the report is a half-year report)
    first known w of a company, or one whose year before is not comparable:  a[i] + sd[i] / √(1 − ρ²) · e

    a[i] ~ N(m[s], τa²),  m[s] ~ N(m0, τm²),  c[s] ~ N(c0, τc²),  ω[i] ~ N(0, τω²),  u[t] ~ N(0, τu²),  h[t] ~ N(0, τh²)

    logit ρ ~ N(0, 1.5²)   c0 ~ N(0.5, 0.5²)   m0 ~ N(0, 3²)   λ ~ N(−0.5, 1)   κ ~ N(0, 0.35²)   log(ν − 2) ~ N(2, 1)
    τa ~ |N(0, 2²)|   τm ~ |N(0, 1.5²)|   τc ~ |N(0, 0.3²)|   τω ~ |N(0, 0.7²)|   τu ~ |N(0, 0.5²)|   τh ~ |N(0, 0.4²)|

| Part | Why it could help here |
|---|---|
| company level a[i], pooled by sector | the own-share rule was the hardest to beat for revenue; with two to eight known years a company's mean is noisy, and its sector says something |
| ρ and c between the rules | study 2 found that about half of a change carries on; no simple rule says "half" |
| company scale ω[i] | study 2 gave a railway and a trading house the same width. Uncertainty differs between companies far more than any rule differs from another |
| Student-t errors | mergers, disposals, a pandemic: errors several spreads out happen every year and must not drag the rest |
| common year shock u[t] and scale h[t] | all companies share a year. Next year's u and h are unknown and are drawn anew, which widens the range by what one year can do |
| κ | the change from quarterly to half-year reports in 2024, after which the ranges held 93% instead of 67% |

**Fitting.** The log density and its gradient are written by hand, once in numpy and once in C, and tested against each other,
against finite differences and against a third version built from scipy's distributions. The posterior (about 340 numbers) is
sampled by our own No-U-Turn sampler: four chains, step size by dual averaging, diagonal masses in growing windows. Every effect is
sampled as a standard normal times its spread, because the direct form is a funnel here (section 8). The model is refitted whenever ten more finished company-years are known, about 30
times over the window, always from what had been filed by that day.

**Forecast.** One Student-t per posterior draw, averaged; the quantiles of that mixture, mapped back to yen by the exact identity. A company,
sector or year the fit has not met is drawn from its population.

**What it cannot do.** It sees one number per year and half: no order books, no exchange rates, no company guidance. It cannot
foresee a common shock, only allow for one of the size it has seen (its prior and at most ten years). Companies share u[t] and nothing
else: two carmakers miss together more often than it believes. A merger is just a large error to it. κ
cannot be told from "the years since 2024 were calm", because every half-year report is from them.

### Checked against known answers

The calibration passed first with an earlier form of the sampler, before any real data. The way company levels are sampled was then changed on how well real panels mixed (section 8, 2 to 4), and
calibration and worlds were run in full with the locked form, alongside the first real run. The tables are of that second run; nothing was changed because of them.

Full tables: [`out/known/known.md`](out/known/known.md) (`python -m arena.known`).

*Is the sampler right?* 300 panels were drawn from the priors, fitted, and the rank of each true value among the posterior draws noted
(simulation-based calibration). For 17 quantities no rank distribution was rejected after Holm's correction (smallest p 0.008, for κ). 20 of the
300 fits had a divergence, 70 draws in all: these small panels (20 companies) include corners the real ones never come near.

*Do its ranges hold, and what if it is wrong?* 16 made-up panels of 60 companies a row; "held" is for a year not fitted. All companies share that year,
so the 80% figure moves by 4 to 13 points from one panel to the next:

| World | 50 / 80 / 90% range held |
|---|---:|
| as assumed | 56 / 83 / 92% |
| the plain sum is true; own share is true | 55 / 82 / 91%; 54 / 82 / 89% |
| wrong: company levels wander from year to year | 50 / 82 / 93% |
| wrong: errors have a long upper side | 57 / 86 / 94% |
| wrong: falls are given back half as much as rises | 50 / 81 / 92% |
| **wrong: the year being forecast has a shock five times the usual size** | **19 / 45 / 65%** |
| fitted without a year shock, where there is one | 41 / 76 / 89% |

Most wrong assumptions cost a little sharpness. One breaks the model: a common shock of a size no earlier year had. That is fiscal 2020, and nothing in this
package can forecast it.

## 3. Boosted quantiles

The hierarchical model can only bend in ways written into it. `trees.py` asks whether anything known on the day bends the picture
otherwise: the size and sign of the change, how far the company's usual shape is from last year's, its size, the month
its year ends, what the companies that reported earlier in the season showed, the kind of report. Around 100 to 1,000 finished
company-years are few for trees, so they are given little to do: they learn only the error of study 2's carry line, divided by the
company's own past error (three years' weight on the common one), for each of the 19 quantiles, in shallow trees with at least 20
company-years a leaf. How many rounds (0, 25, 75 or 150) and how deep (1 or 2) is chosen inside the training rows, by forecasting the two newest finished years
from the years before them. "0 rounds" is a real choice: it means the features say nothing. Quantiles are fitted one by one and sorted.

**What it cannot do.** Extrapolate: beyond the changes it has seen, the correction stays constant. Outer quantiles rest on a handful
of company-years. It does not know that companies share a year, so its ranges ignore what one year can do.

## 4. Combinations

Six experts: plain sum, change carried, own share, study 2's carry, and the two models above ("no change" and the start-of-year
forecast are left out: study 2 showed them far behind once a half-year is known).

- **`equal`**: the mean of the six forecasts, quantile by quantile. The yardstick for the other two.
- **`pool`**: a mixture Σ wₖFₖ. Its CRPS is Σ wₖ E|Xₖ − y| − ½ Σ wⱼwₖ E|Xⱼ − Xₖ|, a quadratic function of w, so the best past weights solve a
  small quadratic programme; with six experts all 63 supports are tried and the answer is exact. Weights are pulled to 1/6 by a penalty that
  fades with the number of finished years, because a season of 120 companies is closer to one observation than to 120.
- **`online`**: exponentiated gradient. After each outcome, expert k's odds are multiplied by exp(−η ℓₖ), with ℓₖ the slope of the pooled CRPS in
  wₖ. The pinball loss is convex, so the pool's loss against any fixed weights v is at most Σₜ (wₜ − v)·ℓₜ. If one outcome's ℓ spreads at most B
  between experts (wider ones are scaled down and counted):

  > regret ≤ ln K / η + η B² (T / 8 + M / 4)

  The first part is the textbook bound. The second is the price of waiting: M counts the pairs (forecast, earlier forecast whose outcome was still on its
  way). Each missing outcome tilts the weights by a factor within e^(ηB), which moves them by at most ηB/4 in total variation (Hoeffding, then Pinsker)
  and the loss by at most ηB²/4. The test plays random, turning and adversarial sequences against it. **For our data the bound is
  empty**: a whole season is forecast before its first outcome arrives, so M is in the tens of thousands. It is a check on the code, not a promise about companies.

**What they cannot do.** Six forecasts built from the same two documents err together. Weights learnt over seven seasons are seven
lessons, not eight hundred.

## 5. Ranges that learn from their misses

Study 2's ranges held 55 to 71% of revenue outcomes in fiscal 2019 to 2022 and 92 to 93% in the last two years: the pool of past
errors answers a change of weather years late. `adapt.py` steers each published level by itself. Let U be where an outcome fell in the
forecast's own distribution, and t(q) the level at which the q-quantile is read, starting at q. Every outcome that arrives moves it:

> t(q) ← t(q) + γ (q − 1[U ≤ t(q)])

This is adaptive conformal inference (Gibbs and Candès 2021, from memory) kept in the space of levels. γ = 0.004, so that a season of 125
outcomes repairs half of the miss it showed; it was set by that sentence and not tuned. Without any assumption on the data the share below t(q) differs from q
by at most (1 + γ(d + 1)) / (γT) after T outcomes with at most d on their way. With T = 800 and d = 130 that is 0.48: **an empty promise at our size**,
true only in the long run. What it does in seven years is measured, in a simulation of the very weakness (four wild years, then four calm ones) and in the workshop.

It is put around the simple rule (`simple+adapt`: own share for revenue, plain sum for profit) and around the hierarchical model (`hier+adapt`).

**What it cannot do.** It answers last year's miss. If each year misses in its own direction, it chases and does not catch; the
tests show both cases.

## 6. The walk through time, and leaks

Reports are taken in the order they were filed. On each day an entrant may use the panel cut at that day (`Panel.as_of`), other entrants' earlier forecasts and the outcomes
filed by then. A year in progress is never a row of a fit; its shock u[t] is known only through companies whose full year has already been filed (for a
March company in November: the few whose year ended in spring or summer), and that was so in every past season. `tests/test_arena_leak.py` makes every figure filed after a day absurd, adds later restatements,
and asks for bit-identical forecasts from all thirteen entrants.

All entrants are scored on study 2's scored company-years (825 for revenue, 843 for profit), the baselines with their frozen quantiles.
Fiscal 2026 outcomes that were on file by December 2026 are neither scored nor printed here; fits made after they were filed use them, as any forecaster would.
The forecasts for the open years come out of the same run by the same code.

## 7. What the workshop showed

**Exploratory.** These years were looked at in two studies before a line of this was written; the idea of section 1 comes from what they showed. A model
built that way should look good here. Full tables: [`out/real/tables.md`](out/real/tables.md). CRPS as a share of the plain sum's, each fiscal
year (2019 to 2025) counting once; lower is better:

| Entrant | Revenue | 80% range held (furthest year from 80%) | Operating profit | 80% range held (furthest year) |
|---|---:|---:|---:|---:|
| `hier` | **0.652** | 76% (21 points) | 0.840 | 70% (24) |
| `equal` | 0.669 | 81% (21) | 0.870 | 78% (15) |
| `hier+adapt` | 0.671 | 82% (16) | 0.846 | 80% (15) |
| `pool` | 0.677 | 85% (18) | **0.825** | 82% (13) |
| `trees` | 0.715 | 72% (29) | 0.825 | 73% (29) |
| own usual share | 0.745 | 77% (37) | 0.970 | 75% (23) |
| `online` | 0.752 | 77% (23) | 0.838 | 77% (13) |
| study 2's carry | 0.755 | 79% (31) | 0.886 | 77% (17) |
| `simple+adapt` | 0.834 | 80% (38) | 1.025 | 81% (13) |
| change carried | 0.890 | 73% (48) | 1.280 | 71% (23) |
| plain sum | 1 | 75% (25) | 1 | 73% (26) |

"No change" and the start-of-year forecast are at 1.7 to 2.1.

- **Champions**, by the rule written before the first table (lowest mean of years, ties within 0.001 to the simpler entrant): `hier` for revenue,
  `pool` for profit. For profit `trees` is level with `pool` to the third digit; the tie rule decided.
- **Against the best simple rule the lead is not clear even here.** For revenue `hier` saves 14% of own share's CRPS, was ahead in 5 of 7 years, and the
  interval over fiscal years runs from 11% worse to 36% better. For profit `pool` saves 19% of the plain sum's (interval +9% to +28%, ahead in all seven years).
- **Losers.** `simple+adapt` is worse than the rule it is built on (12% for revenue, 3% for profit): steering a range that is the same for every company makes it hold more often
  by making it very wide (median width 0.31 against 0.11 for revenue). `online` is 14% behind the plain mean of the same six for revenue: after fiscal 2020 it put 81% of its weight
  on the plain sum, one odd season taken for a lesson. The pool's penalty prevented the same.
- **Self-correcting ranges** did what they promise for the hierarchical model: held 82% and 80% instead of 76% and 70%, the furthest year 16 and 15 points from 80 instead of 21 and 24. The price is a CRPS 4% and 1%
  higher. They answer a year late: too wide in fiscal 2022 for profit (95%).
- **What the model says** (its newest posterior): for revenue ρ is 0.51 (80% range 0.45 to 0.56) and c 0.22, so the usual shape and last year's shape count about alike and about four fifths of a change carries on once the
  usual shape is known. For profit ρ is 0.71 and c 0.60, much nearer the plain sum (a plain robust regression on the same rows gives c between 0.39 and 0.55, so 0.60 is this model's
  number and no constant of nature). Companies differ in how predictable they are by a factor of about 1.8 (revenue) and 2.4 (profit) for one standard deviation.
  Error tails are fat (3.3 and 5.4 degrees of freedom). The factor for half-year reports is 0.91 (0.71 to 1.13) and 0.96 (0.78 to 1.16): **the data do not say whether the new reports made years easier to forecast.**
- **The sampler.** In the first run the worst fits reached an R-hat of 1.05 and 83 effective draws of 3,000. A fit beyond 1.05 or below 100 is now made again, twice as long (two of 59 were);
  after that the worst are 1.035 and 100, with 8 divergences in 183,000 draws.

**What each part of the hierarchical model is worth.** Fitted again without one part at a time, on the same company-years (`--ablation`, tables and picture in
[`out/ablation`](out/ablation/ablation.md)); positive means worse without it:

| Without | Revenue: CRPS worse by (95% interval over years) | years worse | Operating profit | years worse |
|---|---:|---:|---:|---:|
| own scale per company | +1.1% (-3.3% to +5.8%) | 5 of 7 | **+7.8%** (+2.2% to +13.1%) | 7 of 7 |
| own level per company | +3.0% (-0.1% to +5.9%) | 5 of 7 | -0.6% (-2.7% to +1.6%) | 5 of 7 |
| year shock and year scale | +4.3% (-1.8% to +10.7%) | 5 of 7 | -0.8% (-5.1% to +3.5%) | 3 of 7 |
| fat tails | +1.2% (-0.9% to +3.0%) | 4 of 7 | -0.7% (-2.4% to +1.0%) | 3 of 7 |
| factor for half-year reports | +0.5% (-0.8% to +1.8%) | 4 of 7 | -0.3% (-0.5% to -0.0%) | 1 of 7 |
| sectors | +1.1% (-6.6% to +8.5%) | 3 of 7 | -3.1% (-20.6% to +14.4%) | 5 of 7 |

**One part clearly earns its keep: a scale of its own for every company, for operating profit.** For revenue every part helps on average and none clearly; without the year shock the
80% range held 70% instead of 76%. For profit the other five parts could go without a visible loss, and the factor for half-year reports did nothing. The full model was locked
all the same, because it was written down before this table and choosing parts by it would be tuning on the workshop. A simpler profit model is the obvious entrant for the next lock.

**How much is the sampler's own noise?** The same model was sampled again with a second seed (`--seeds`, [`out/seeds`](out/seeds/seeds.md)). Its CRPS went from 0.02680 to
0.02699 for revenue (0.7%) and from 0.01702 to 0.01703 for profit. So parts of the table above that are worth less than about 1% cannot be told from noise, whatever their interval says,
and the note in `ablation.md` that only a few tenths are the sampler's is too kind. The **locked forecasts** carry the same noise. With another seed the ends of the 80% range of a typical company would have moved
by 1 to 2.4% of the range's width and its middle by less than 1%; for the company that moved most, 6.5% and 2.6%. The choice of `pool` over `trees` for profit rests on a gap far smaller than
all of this: read it as a coin that the rule written beforehand has tossed.

## 8. Every variant tried, and why it was kept or dropped

In order. "Before any score" means: before a CRPS of a new entrant on real data had been computed.

| # | What | Found on | Why, and what it changed | |
|---|---|---|---|---|
| 1 | Year effects sampled directly | made-up panels, before any score | a funnel: 18 of 20 small panels had divergent draws, R-hat to 1.45. As standard normals times their spread: R-hat 1.04 at most | dropped |
| 2 | Company levels sampled directly | R-hat and effective size on real panels, before any score | same funnel in the first years: R-hat 1.39, 251 divergences | dropped |
| 3 | Company levels halfway (weights ½ and ¼) | five real panels, mixing only, before any score | ½: R-hat still 1.20 in one; ¼: about as good as standard normals, with one more constant to explain | dropped |
| 4 | Company levels as standard normals; 500 + 750 draws a chain instead of 400 + 500 | the same five | R-hat at most 1.035 on them. The model is unchanged, only the way it is sampled | kept |
| 5 | Trees: rounds with the lowest tuning loss | made-up panel with nothing to find, before any score | chose 75 rounds there. Now more rounds must earn at least 1% (`TREES_MARGIN`). Its effect on real data was not measured | changed |
| 6 | Quantiles of the predictive mixture read off a coarser grid | a test, before any score | up to 0.0006 off in level; the grid now goes through the wanted levels | changed |
| 7 | Repeating fits that had not mixed | **after the first real table** | two fits of 59. Largest change of any entry in the table above: 0.0002. Champions unchanged | kept |
| 8 | Descriptions of entrants reworded | after the first real table | words only | |

Not tried on real data, so nobody can ask which of them was picked: other steps for the adaptive ranges, other rates and caps for the online pool, other penalties for the pool, other features,
other priors, other units. The model without each of its parts is a table, not a choice: whatever it shows, the entrant stays as it is.

## 9. References (from memory)

Hoffman and Gelman 2014 (NUTS); Betancourt 2017 (a conceptual introduction to HMC); Vehtari, Gelman, Simpson, Carpenter and Bürkner 2021 (rank-normalised R-hat);
Talts, Betancourt, Simpson, Vehtari and Gelman 2018 (simulation-based calibration); Gneiting and Raftery 2007 (proper scores); Kivinen and Warmuth 1997
(exponentiated gradient); Cesa-Bianchi and Lugosi 2006 (prediction with expert advice); Gibbs and Candès 2021 (adaptive conformal inference);
Chernozhukov, Fernández-Val and Galichon 2010 (sorting quantiles).
