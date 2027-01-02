# Models for many companies, and for a company's own number

This folder holds two things. **The comparison** with the forecasts companies publish themselves (`entry.py`, `compare.py`, `locking.py`, `score.py`, `unseen.py`: protocols in
[`docs/GUIDANCE.md`](../docs/GUIDANCE.md) and [`docs/UNSEEN.md`](../docs/UNSEEN.md)) and **the models** described here. No company's own forecast has been read into this repository, so
everything said about them below comes from invented companies and is marked so. Both protocols are drafts: nothing is locked and no unseen company has been opened.

Tables on real companies are **workshop**: fiscal 2019 to 2025, looked at many times before a line of this was written. They are exploratory and no evidence. Nobody outside the
project has reviewed this. Nothing here is investment advice, and nothing concerns share prices.

| File | What it is |
|---|---|
| `newcomer.py`, `frozen/` | the locked model asked about a company it never met; what it had learned by each day, on file |
| `strangers.py` | from a panel of strangers to the table [`docs/UNSEEN.md`](../docs/UNSEEN.md) scores: the model, and the two simple rules with the ranges they had |
| `unseen.py` | the two claims about unseen companies, the test, and the groups that are printed without a verdict |
| `opening.py` | the one command that opens the sealed companies: checks every named file, takes off the seal, scores and prints, once. `--rehearse DIR` runs it on invented companies |
| `leftout.py` | the same tried on our own companies, a fifth hidden at a time; what more companies are worth |
| `together.py` | from one forecast per company to one of all of them at once, and totals |
| `groups.py` | whose ranges held, group by group |
| `company.py` | a company's own number beside the model (invented companies only) |
| `market.py` | the hierarchical model for thousands of companies |
| `scale/` | the models for thousands of companies, and the runs of [`docs/SCALE.md`](../docs/SCALE.md): a faster sampler of the hierarchical model, one learner for all companies, totals, emissions by three rules, and `frozen.py`, which writes the chosen models down and asks them about companies they never met (section 9) |
| `known.py` | all of it against worlds with a known answer |
| `study.py`, `report.py` | the command and the tables |

```
python -m guidance.study --smoke --check     # made-up companies, byte for byte (CI)
python -m guidance.study --workshop          # the 136 -> guidance/out/real (hours, unless the fits are in the cache)
python -m guidance.study --freeze            # the old posteriors -> guidance/frozen
python -m guidance.known                     # known answers -> guidance/out/known (about an hour on one core)
```

## 1. What came out

1. **The locked model can be asked about companies it never met**, without fitting anything again. On our own companies, hidden from the fit a fifth at a time, it lost
   nothing that can be seen: 0.99 (revenue) and 1.00 (operating profit) of the CRPS it has when the company was in the fit. That makes the test on unseen companies possible ([`docs/UNSEEN.md`](../docs/UNSEEN.md)).
2. **More companies like ours did not visibly sharpen the forecasts** (section 3). The reason to read the whole market is an honest test and other kinds of company, not accuracy.
3. **Knowing that companies miss together did not make the joint forecast better** by the score that decides. It did repair the ranges of industry totals (section 4).
4. **The model does not know when it does not know** in one plain case: operating profit after a first half with an operating loss. Its 80% range held 41% of 76 outcomes (section 5); the mixture locked for profit, `pool`, held 67% of them ([`docs/NEXT.md`](../docs/NEXT.md)).
5. **Without past years of a company's own forecasts nothing about them can be learned**, and three years give most of what there is to get (section 6, invented companies).

## 2. A company the model never met

A draw of the locked model's posterior has shared numbers (how much of last year's shape counts, the industries, the years, the spreads) and two that belong to one company: its usual shape *a* and its own scale *ω*.
Given the shared ones, a company's two depend on its own filed years only:

> p(a, ω | shared, own years) ∝ N(a; industry) · N(ω; 0, τω²) · ∏ Student-t(own year)

Two dimensions, so the sum is taken on a grid (73 × 33), once per draw. The shared numbers do not move: what the newcomer could teach the model is left out on purpose, because the test is about the model **as it was**.

- **Its industry.** A stranger comes with one of the exchange's 33 industries, not one of our 17. It may be in each of ours where known companies of that industry stand, weighted by their number
  (`data/market/sectors.csv`), or in none of ours, with the weight of five companies. Five is a choice, not tuned. Its own years then move these weights, on the same grid. Eighteen of the 33 hold none of ours: there it is always "none".
- **On file.** `frozen/shared-R.npz` and `shared-O.npz` hold 300 draws of the shared numbers for each day the locked model was refitted, written by the locked code; `index.json` has their hashes. A test asks the file about the locked
  company-years as if they were strangers and gets the lock's forecasts back: the middle moves by less than 3% of the range for the typical company, under 15% for every one tried.
- **What it cannot do.** The industries, years and spreads are those of 136 large companies. A small young company gets their idea of how much companies differ. Whether that is good enough is exactly the question of the test.

CRPS over that of the same company-year forecast with the company in the fit; one fit a year on 20 October, fiscal 2019 to 2025, 544 company-years for revenue and 552 for operating profit.

**Revenue**

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | own years, only the exchange's industry known | industry alone, no own years |
|---|---:|---:|---:|---:|---:|---:|
| four fifths | 0.994 | 0.844 | 0.673 | 74% | 0.987 | 1.022 |

**Operating profit**

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | own years, only the exchange's industry known | industry alone, no own years |
|---|---:|---:|---:|---:|---:|---:|
| four fifths | 0.999 | 0.882 | 0.842 | 70% | 0.967 | 1.042 |

A hidden company is forecast as well as when it was in the fit, to the last visible percent, and knowing only the exchange's industry costs nothing here. Its own years are worth 3 to 4%: that is the difference to the
last column. Against the simple rules the model keeps its lead on hidden companies ("own share" in the tables is the usual share). These are our own large companies; the comparison says nothing about small ones.

## 3. What more companies are worth

The same hidden company-years, forecast by fits with fewer companies. Each arm with a number was drawn twice. The second row is the same fit with another seed: the sampler's own noise.

**Revenue**

| Companies in the fit | own filed years used | years worse | industry alone, no own years | years worse |
|---|---:|---:|---:|---:|
| four fifths, another seed | 1.002 (0.999 to 1.005) | 5 of 7 | 1.001 (0.995 to 1.006) | 5 of 7 |
| 55 | 1.024 (0.988 to 1.060) | 5 of 7 | 1.025 (0.989 to 1.062) | 5 of 7 |
| 27 | 1.028 (0.960 to 1.097) | 4 of 7 | 1.026 (0.963 to 1.089) | 4 of 7 |
| 14 | 1.047 (0.953 to 1.141) | 3 of 7 | 1.047 (0.954 to 1.141) | 5 of 7 |

**Operating profit**

| Companies in the fit | own filed years used | years worse | industry alone, no own years | years worse |
|---|---:|---:|---:|---:|
| four fifths, another seed | 1.001 (0.996 to 1.006) | 3 of 7 | 1.001 (0.996 to 1.006) | 3 of 7 |
| 55 | 1.000 (0.962 to 1.039) | 3 of 7 | 1.000 (0.959 to 1.041) | 3 of 7 |
| 27 | 1.010 (0.980 to 1.041) | 4 of 7 | 1.015 (0.986 to 1.044) | 4 of 7 |
| 14 | 0.962 (0.814 to 1.111) | 4 of 7 | 0.963 (0.823 to 1.103) | 5 of 7 |

Every interval contains 1. For revenue the middle values lean the expected way, 2 to 5% worse with fewer companies; the intervals still allow a loss of 14% with 14 companies. For profit not even the direction is clear. The unit is the
fiscal year and there are seven, so "not visible" is all this table can say, not "nothing". It says so about companies **like ours**, large and long listed. For small companies, new industries or loss-makers it says nothing. A likely reason:
what the model shares between companies is little more than a dozen numbers, and a few dozen company histories pin them well enough; what it does not know is next year.

## 4. All companies at once

Each company keeps its forecast. A Gaussian copula with one factor for the fiscal year and one for each industry and year says how they move together. Its two shares are learned from **earlier finished years only**, with
their whole uncertainty. Totals are sums within a draw, so companies, industries and the whole add up by construction and nothing has to be reconciled.

The score that decides is the variogram score over pairs of one industry. It was chosen in a check of this part from a simulation, when a first real table already existed; the choice rests on the simulation
alone, and it goes against the model. Two opponents: companies independent, companies all together.

Scores over those of independent companies, below 1 is better: sums over the seven years; in brackets the mean of the yearly ratios, and the years in which it was better.

**Revenue**

| | independent | factors | all together |
|---|---:|---:|---:|
| **variogram score, pairs of one industry (decides)** | 1 | 0.967 (0.947; 3 of 7) | 3.150 (3.267; 0 of 7) |
| variogram score, all pairs | 1 | 1.000 (0.991; 3 of 7) | 3.555 (3.627; 0 of 7) |
| energy score | 1 | 1.000 (1.000; 3 of 7) | 1.099 (1.092; 0 of 7) |
| CRPS of the total of all companies | 1 | 0.927 (1.187; 4 of 7) | 0.989 (1.680; 3 of 7) |
| CRPS of the industries' totals | 1 | 0.994 (1.013; 4 of 7) | 1.007 (1.043; 3 of 7) |
| 80% range of the total held | 4 of 7 | 4 of 7 | 7 of 7 |
| 80% range of an industry's total held | 67% of 114 | 80% of 114 | 85% of 114 |

**Operating profit**

| | independent | factors | all together |
|---|---:|---:|---:|
| **variogram score, pairs of one industry (decides)** | 1 | 1.052 (1.040; 2 of 7) | 3.507 (3.673; 0 of 7) |
| variogram score, all pairs | 1 | 1.015 (1.011; 2 of 7) | 3.397 (3.752; 0 of 7) |
| energy score | 1 | 1.001 (1.001; 3 of 7) | 1.104 (1.108; 0 of 7) |
| CRPS of the total of all companies | 1 | 0.944 (0.996; 4 of 7) | 1.184 (1.414; 3 of 7) |
| CRPS of the industries' totals | 1 | 0.985 (0.992; 5 of 7) | 0.988 (1.006; 5 of 7) |
| 80% range of the total held | 3 of 7 | 5 of 7 | 7 of 7 |
| 80% range of an industry's total held | 71% of 111 | 81% of 111 | 89% of 111 |

- **By that score the factors do not beat independence.** The errors of two companies of one industry do go together (the learned share is about 0.2), but a forecaster who says so in advance scores no better for it here.
- **What they do repair is the range of an industry's total.** As if independent, 80% ranges are too narrow. With the factors they hold about as often as they say.
- **The total of all companies has one outcome a year, seven in all.** Nothing about its range can be shown. The size of the *next* year's shock is drawn from a spread learned from at most seven years, and
  the simulation in [`out/known/known.md`](out/known/known.md) shows what thousands of companies change about that: the year's share is found no better with 3,000 companies than with 120. More years would help.
- For the profit total the plain sum's middle was, on average, closer than the model's (table by year in [`out/real/tables.md`](out/real/tables.md)).

The first version compared by the mean of the yearly ratios. A total that happens to fall near the middle in one year then rules the mean, so the ratio of sums was added after the first real table; both are printed.

**Hearing the first outcomes.** Companies that close their year by February file before the March companies do. Their misses move the forecasts of the rest by the conditional mean of the same factors: their CRPS over that before hearing is 0.962 (95% interval over years 0.914 to 1.011; below 1 in 6 of 7) for revenue and 1.024 (95% interval over years 0.977 to 1.071; below 1 in 2 of 7) for operating profit. A hint for revenue, nothing for profit, and shown for neither.

## 5. Whose ranges held

The groups were written into `groups.py` before the table was made. No test: there are about forty.

**Revenue**

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 825 | 48% | 76% | 61% | 1.99 | 8.02 |
| fiscal year: 2019 | 121 | 39% | 67% | 34% | 2.02 | 5.90 |
| fiscal year: 2020 | 129 | 41% | 71% | 70% | 3.03 | 10.09 |
| fiscal year: 2021 | 80 | 49% | 74% | 66% | 1.56 | 6.90 |
| fiscal year: 2022 | 101 | 29% | 59% | 76% | 3.42 | 8.72 |
| fiscal year: 2023 | 132 | 54% | 77% | 61% | 1.90 | 8.36 |
| fiscal year: 2024 | 130 | 68% | 95% | 65% | 1.34 | 9.10 |
| fiscal year: 2025 | 132 | 55% | 86% | 62% | 1.73 | 8.06 |
| size, by last year's sales: largest third | 273 | 43% | 70% | 59% | 2.42 | 9.21 |
| size, by last year's sales: middle third | 275 | 51% | 79% | 60% | 1.75 | 7.11 |
| size, by last year's sales: smallest third | 277 | 51% | 80% | 65% | 1.87 | 7.61 |

**Operating profit**

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 843 | 40% | 70% | 54% | 0.99 | 3.51 |
| first half: operating loss | 76 | 24% | 41% | 59% | 2.99 | 5.54 |
| first half: operating profit | 767 | 42% | 73% | 53% | 0.89 | 3.37 |
| fiscal year: 2019 | 102 | 36% | 64% | 38% | 0.64 | 2.31 |
| fiscal year: 2020 | 122 | 37% | 67% | 50% | 1.46 | 4.51 |
| fiscal year: 2021 | 124 | 33% | 56% | 50% | 1.20 | 3.30 |
| fiscal year: 2022 | 123 | 33% | 68% | 67% | 1.34 | 3.79 |
| fiscal year: 2023 | 124 | 35% | 66% | 60% | 1.05 | 3.44 |
| fiscal year: 2024 | 123 | 52% | 85% | 52% | 0.79 | 3.85 |
| fiscal year: 2025 | 125 | 54% | 82% | 56% | 0.70 | 3.60 |
| size, by last year's sales: largest third | 279 | 40% | 71% | 52% | 1.04 | 3.64 |
| size, by last year's sales: middle third | 281 | 42% | 72% | 53% | 0.81 | 3.07 |
| size, by last year's sales: smallest third | 283 | 39% | 68% | 57% | 1.05 | 3.69 |

By industry, by the width of the range and by the month of the year end: [`out/real/tables.md`](out/real/tables.md).

A wide range does go with a larger miss (rank correlation 0.32 for revenue, 0.53 for operating profit), so the model has *some* idea of its own uncertainty. The loss-makers are the clear failure, and a repair would be easy to fit and worth nothing: it would be fitted to the 76 company-years that
showed the fault. It belongs in the next model, to be tried on companies and years that did not suggest it.

## 6. A company's own number (invented companies only)

Let *y* be how far the model was off and *x* how far the company's number lies from the model's middle, both in the model's own scale. `half_and_half` moves the model's forecast half of the way: nothing is fitted. `fit` learns
*y = w x + own habit + the year + noise*, with one weight for numbers revised on the day and one for numbers standing from before, both leaning to one half. Its sampler passes simulation-based calibration.

119 companies, 100 worlds a row; CRPS over that of the model alone (standard error), below 1 is better.

| Company's own noise over the model's | past years | half and half | company, own past errors | company less its own mean error | learned | 80% range of the learned one held | weight found (sd between worlds) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.6 | 0 | 0.74 (0.01) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 0.6 | 1 | 0.73 (0.02) | 0.86 (0.03) | 0.91 (0.03) | 0.74 (0.02) | 85% | 0.63 (0.06) |
| 0.6 | 3 | 0.76 (0.01) | 0.88 (0.02) | 0.81 (0.03) | 0.71 (0.02) | 82% | 0.73 (0.05) |
| 0.6 | 7 | 0.74 (0.02) | 0.81 (0.02) | 0.70 (0.03) | 0.64 (0.02) | 80% | 0.81 (0.03) |
| 1.0 | 0 | 0.85 (0.01) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 1.0 | 1 | 0.86 (0.01) | 1.13 (0.02) | 1.39 (0.02) | 0.92 (0.02) | 81% | 0.42 (0.08) |
| 1.0 | 3 | 0.85 (0.01) | 1.08 (0.02) | 1.13 (0.02) | 0.86 (0.01) | 81% | 0.41 (0.05) |
| 1.0 | 7 | 0.87 (0.01) | 1.08 (0.02) | 1.03 (0.02) | 0.85 (0.01) | 81% | 0.42 (0.03) |
| 1.6 | 0 | 1.09 (0.02) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 1.6 | 1 | 1.07 (0.01) | 1.60 (0.02) | 2.16 (0.02) | 1.04 (0.02) | 81% | 0.16 (0.05) |
| 1.6 | 3 | 1.08 (0.01) | 1.58 (0.02) | 1.77 (0.02) | 1.00 (0.01) | 81% | 0.14 (0.04) |
| 1.6 | 7 | 1.07 (0.01) | 1.55 (0.02) | 1.60 (0.02) | 0.97 (0.01) | 81% | 0.13 (0.02) |

- **No past year: half and half.** It saves 15 to 26% where the company is as good as the model or better and costs 9% where its noise is 1.6 times the model's. Which of these is the case cannot be seen.
- **Why it cannot be seen.** Before any outcome only the disagreement *x* is known. If its spread equals the model's own error, the company's error may be anything from zero to twice that, and the best weight anything from 1 to −1. So without
  outcomes these must **not** be fitted: the weight, any bias, the company's spread, a difference between standing and revised numbers, a meaning of silence. The program refuses.
- **One past year** teaches a weight, mixed with the luck of that year, and beats half and half only where the company is poor. **Three years** match or beat it in every row. **Seven** help where the company is good and keeps its habits.
- **Subtracting a company's own average error** is far worse than half and half after one year, and never the best.
- **A range** counts by its middle. **Words, no number, another period:** the model alone. Nobody's silence is filled in.

Dropped after a simulation: treating the exchange's revision thresholds as censoring. A number that has not been revised is somewhere within a band, but for revenue the band is nearly three times as wide as the model's 80% range for the typical
company. Knowing the rule exactly gained at most 0.2 points of CRPS (as % of the model's) over two weights; that simulation was a sketch and is not in this folder. Also dropped: a weight per company, and weights learned as outcomes arrive.

The sizes put into these worlds (bias, habit, noise) are guesses. Others have found companies in Japan more accurate than several learning methods; what is known is in [`docs/LITERATURE.md`](../docs/LITERATURE.md).

## 7. One model for the whole market

The arena samples each effect as a standard normal times its spread. That is right for few data and slow for many: with 3,000 invented companies 600 draws were worth 11 independent ones. `market.py` keeps the model, the priors and the compiled
density and samples the effects of years, industries and companies directly.

| companies | company-years | numbers sampled | worst R-hat | smallest effective size | divergences | 80% range held | rho 0.45: found | year shock 0.15: found |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 300 | 2,400 | 694 | 1.015 | 298 | 0 | 91% | 0.457 (0.437 to 0.478) | 0.119 (0.079 to 0.170) |
| 1,000 | 8,000 | 2,094 | 1.023 | 227 | 0 | 76% | 0.461 (0.451 to 0.473) | 0.180 (0.123 to 0.248) |
| 3,000 | 24,000 | 6,094 | 1.048 | 114 | 0 | 69% | 0.452 (0.446 to 0.459) | 0.245 (0.170 to 0.341) |

On this machine 3,000 companies took 14 minutes for four chains one after another, with other work running. On small panels these coordinates are the wrong ones, and the program refuses them (under 200 companies or 10 industries). One world a row: the
80% column moves with the one shock of the year that all its companies share. With 3,000 companies the shock put in, 0.15, lies outside the range found. The cause is that world and not the sampler: the eight shocks that came had a
spread of 0.22, and somebody who had seen them without error would say the same. In twenty worlds of 400 companies the spread found was 0.16 on average, finished years' shocks lay in their 80% ranges in 76% of 160 cases, and the coming year's 80% range held
82%, from 66% to 97% in single worlds. It has not seen a real company: that waits for the workshop half of the market.

## 8. What was tried and changed

| What | Found by | |
|---|---|---|
| Factors fitted on the same seven years they were judged on | the first look, before the program | replaced by learning from earlier years; the gain in CRPS mostly went |
| Energy score as a judge of dependence | a simulation: a tie says nothing ([record/joint.md](record/joint.md)) | printed, does not decide |
| Only the 200 likeliest shares used when hearing first outcomes | a second reading of the code | the whole posterior is used |
| A total day by day while the reports arrive | a second reading: the start-of-year ranges it used carried errors known only later | withdrawn here, built anew in [`tide/`](../docs/TIDE.md) |
| Direct coordinates on a panel of 60 companies | a test: 235 divergences | refused below a size |

## 9. Thousands of companies (`scale/`)

What was asked, and what came out, stands in [`docs/SCALE.md`](../docs/SCALE.md). Here is how it is made.

| File | What it is |
|---|---|
| `tree.c`, `tree.py` | the hierarchical model with a shock for every industry in every year. Company levels are integrated out into their industry, industries into the market, in one pass; the effects are then drawn from the top down. rho and the spreads are drawn with all of them integrated out |
| `boost.py` | boosted quantiles, one learner for all companies |
| `study.py`, `report.py` | the runs, the scores, the tables and the words |
| `ready.py` | new companies from the warehouse, each fit from the reports filed by its day; refuses the sealed group |
| `world.py`, `known.py` | invented companies, calibration, whole markets |
| `carbon.py` | a company's emissions by three rules |

```
python -m guidance.scale.study --real --check                                   # the tables follow from the committed scores
python -m guidance.scale.study --smoke --check                                  # everything again on made-up companies (CI)
python -m guidance.scale.study --ready cache/warehouse --group workshop --out cache/scale      # new companies, once they are held
python -m guidance.scale.known                                                  # known answers
python -m guidance.scale.carbon --warehouse cache/warehouse                     # emissions, once the ministry's files are loaded
```

**Beside `market.py`.** Both sample the same old model for a large market. `market.py` follows the gradient; `tree.c` uses that everything but the spreads, the scales and rho is linear. It also works on small panels, which `market.py` refuses.
The program needs gcc: there is no second version in Python.

**A hidden company** learns its own level and scale from its own years while the shared numbers never see it. That is `newcomer.py`'s question asked inside the same run. It is exact only as far as the chain stays near while the shared numbers move
between two draws; hidden companies pass the calibration in [`scale/out/known/known.md`](scale/out/known/known.md) like the others.
