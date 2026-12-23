# How fast does profitability fade?

*Draft written by Claude for the owner to review. Every number below comes from a committed file or a command
that is named next to it. No result about real companies' futures exists yet: see "Results so far".*

## In short

- **Question.** If a company earns 15% on equity this year, how much of the distance to its normal level is left
  next year? And does knowing that beat the simplest forecast there is, "next year is like this year"?
- **Data.** Every Japanese annual report opens with a five-year table. 58 filings give a panel of about 58
  companies by 5 years: many companies, very few years.
- **Method.** One line per year, `x(t+1) - a = phi * (x(t) - a) + common shock + own news`, with each company's
  normal level `a` pulled towards its sector. The output is a range, not a number.
- **Proven so far, on simulated panels of that exact size:** the method finds `phi` without bias, and its 80%
  ranges hold about 80% of outcomes.
- **Also proven, and less pleasant:** with five years of data, even the *true* model is expected to beat "no change"
  by only about 5% when phi is 0.6, and our backtest would notice that in 4 cases out of 10.
- **Not known yet:** anything about the real companies. The committed facts hold one year each. The next refresh
  brings the other four, and then one command fills in the results.
- **Works today:** the reverse reading. Given the P/B a share trades on, which long-run return on equity does the
  price take for granted?

What is forecast: return on equity, net margin, sales growth and equity growth. What is not: share prices.

## 1. Data (`pipeline/history.py` -> `data/history.json`)

The table is called 主要な経営指標等の推移. In EDINET's data its five columns are the same element in five contexts,
`CurrentYearDuration` back to `Prior4YearDuration`. Reading them is easy. Knowing which neighbours may be compared
is the work:

| Trap | What the code does |
|---|---|
| Move from Japanese GAAP to IFRS | Old years have element names without "IFRS". The two runs stay apart and only today's standard is used |
| 2021 revenue standard (ASBJ Statement No. 29, my knowledge, not looked up here) | Japanese GAAP sales are not compared across the first year that starts on or after 1 April 2021. Of a five-year table ending in 2026, that hits February year ends |
| Stock splits | Older per-share figures aren't always restated. A jump by a round factor in equity / book value per share is a split. Yen totals, which the models use, don't care |
| Japanese GAAP shows net assets, minorities included | Owners' equity = equity ratio x total assets, and the rounding error is stored |
| Restated years | The newest filing wins, older filings stay in the file, and the change is listed |
| A year that isn't 12 months, or a missing one | Nothing is computed across it |
| A column read from the wrong year | The printed ROE must equal profit / average equity within its rounding. Shift one row by a year and this fails (tested) |

One naming trap: under IFRS the element called `EquityToAssetRatioIFRS...` is book value **per share**.

**What really exists today:** 24 companies, one year each (`python -m pipeline.history`). The December 2026 run saved
no prior-year columns. The one thing that can be said about the year before is indirect: the printed ROE divides
profit by average equity, so opening equity is `2 x profit / ROE - closing equity`. For Toyota that gives 35.9 to
36.7 trillion yen. The width is the rounding of the printed "0.101". The models don't use it.

## 2. The model (`research/forecast/model.py`)

    x[i,t+1] - a[i]  =  phi * (x[i,t] - a[i])  +  lam[t+1]  +  eps[i,t+1]

**How I would say it in an interview.** "Every company has a normal level. Each year a fixed share phi of the
distance to it survives. Then comes news, part of it shared by everyone, part of it the company's own. With five
years I can't trust a company's own average, so I pull it towards its sector: a lot if companies in a sector are
alike, little if they aren't. How much is estimated from the data as well."

| Piece | Meaning | Form |
|---|---|---|
| `phi` | persistence; half-life of a gap = log(1/2)/log(phi) years | flat prior on -0.6 to 0.98 |
| `a[i]` | normal level of company i | N(sector level, tau²) |
| sector level | | N(overall level, omega²) |
| `lam[t]` | the year everybody shares: yen, demand | N(0, kappa²) |
| `eps` | own news, with a width per company | N(0, sigma[i]²), sigma[i]² from one inverse gamma: fat tails |
| `psi` | how unusual the first year's spread was | log-normal around 1 |

**Why not a regression?** Two simple ones exist and both are wrong here, in opposite directions. One line for all
companies confuses "good companies stay good" with "good years last". A separate average per company contains the
very year it should explain, which pushes phi down (Nickell bias). On 200 simulated panels per row, average estimate:

| True phi | One line for all | Own average per company | This model | Its 90% range holds the truth |
|---:|---:|---:|---:|---:|
| 0.00 | 0.51 | -0.25 | 0.01 | 93% |
| 0.30 | 0.65 | -0.04 | 0.32 | 91% |
| 0.60 | 0.76 | 0.15 | 0.60 | 94% |
| 0.80 | 0.84 | 0.27 | 0.76 | 95% |
| 0.95 | 0.95 | 0.36 | 0.90 | 94% |

The model isn't best everywhere. When phi really is 0.8 or more, the single line has the smaller typical error
(0.06 against 0.09 at 0.8), because its bias happens to point the right way. Nobody can know that in advance.

The fit is a Gibbs sampler of about 150 lines: draw each unknown given all the others, repeat. Four chains must agree
(R-hat below 1.1) or the variable is left out of the file.

## 3. Grading (`research/forecast/score.py`, `backtest.py`)

**Rolling origin.** Learn from years 1-3, forecast year 4. Learn from years 1-4, forecast year 5. Everything is
re-estimated each time.

**Competitors**, all as full distributions with the same fat tails and shared shocks, so only the idea differs:
*no change* (the random walk, the benchmark), *last year's change repeats*, *sector mean*.

**Scores.** CRPS is the main one: the absolute error, extended to a distribution. It rewards being close and being
honest about the width, in the units of the variable. Skill is the share of the benchmark's CRPS that a method saves.
Pinball loss (one quantile at a time) and coverage (did the 80% range hold 80%?) are reported next to it.

**The rule, fixed on 23 December 2026 before any five-year data had been downloaded.** The model is called better only if
the 95% range of its skill, resampling whole companies, lies above zero *and* it won in every forecast year.
Otherwise the page says there is no clear difference, or that it was worse. All four variables are reported, whatever
comes out.

### Few years: the part that matters most

58 companies and two forecast years are 116 forecasts, but not 116 independent facts. All companies lived through the
same two years. If the yen moves, all errors move together. Resampling companies can't see that, because it never
draws a different year. How much too narrow that makes the range can be measured by simulation:

| World (200 panels each) | True skill of the model | What one backtest shows (5th to 95th percentile) | "95%" range holds the true skill | Verdict "better" | Verdict "worse" |
|---|---:|---:|---:|---:|---:|
| ROE, random walk (phi = 1) | -2.3% | -7.2% to 1.8% | 84% | 0.5% | 21.5% |
| ROE, phi = 0.9 | 1.2% | -5.3% to 5.9% | 78% | 17% | 4% |
| ROE, phi = 0.6 | 5.2% | -2.0% to 11.6% | 82% | 40% | 1.5% |
| ROE, phi = 0.3 | 11.1% | 1.7% to 19.2% | 80% | 66% | 0% |
| Sales growth, phi = 0.2 | 8.4% | -15.0% to 26.2% | **54%** | 42% | 3.5% |

"True skill" is the average over all 200 panels. Read it like this:

- The "95%" range is really an 80% range for ROE, and hardly better than a coin toss for sales growth, where
  common shocks are large. The page therefore always says how few years were tested.
- The verdict rarely fools us: if ROE is a random walk, it says "better" in 1 of 200 cases.
- It often misses a real effect: at phi = 0.6 it stays silent in 58% of cases. **"No clear difference" will not mean
  "doesn't work".**
- More years help, more companies hardly do. With ten years the one-backtest range at phi = 0.6 shrinks to 4% to 11%.
  "Won in every year" is then too strict a rule (it says "better" in only 30% of cases) and should be loosened before
  the seventh year arrives.

## 4. Does the method work? (`python -m research.forecast.simulate`)

About half an hour on a shared core; results in `research/forecast/out/simulation.json`.

**Coverage** at phi = 0.6: one year ahead the 50/80/95% ranges held 52/81/96%, three years ahead 52/82/95%. In one single
panel the 80% range can hold anything from 69% to 91%, again because all companies share the year. So 70% on the real
data would not be proof of a mistake.

**Calibration of the sampler.** Draw parameters from the prior, simulate, fit, and see where the truth falls among the
draws. Over 500 panels it must fall anywhere with equal chance. All seven parameters pass (chi-square 4.6 to 15.0, 1% limit
21.7). An earlier version failed for the typical sigma (32.5 over 300 panels): its grid was too coarse. Finding that is
what the test is for.

**Broken assumptions** (true phi 0.6, 200 panels each):

| What is different | Mean estimate of phi | 90% range holds the truth | 80% forecast range held |
|---|---:|---:|---:|
| nothing | 0.61 | 90% | 81% |
| first year twice as spread out | 0.61 | 90% | 82% |
| first year half as spread out | 0.57 | 92% | 81% |
| fat tails per year, not per company | 0.60 | 94% | 82% |
| every company has its own phi | 0.65 | 86% | 81% |
| the forecast year brings a crisis (-4 points for everyone) | 0.60 | 94% | **61%** |

The first years here follow the pandemic, so the second row matters. Without `psi` the estimate there was 0.76 and the
range held the truth in 30% of 20 trial panels; that is why `psi` exists. The last row has no cure: a model that has
seen five years can't know how bad a bad year is.

## 5. What a price takes for granted (`src/forecast.js`, `research/forecast/required.py`)

Residual income: a share is worth its book value plus all future profit beyond what shareholders require. With
required return `r`, book value growing at `g`, and ROE fading from today's level to a long-run level `L`:

    P/B = (L - g) / (r - g)  +  phi * (ROE - L) / (1 + r - phi * (1 + g))

The first term is the long run, the second is what is left of today's gap. Both come from geometric series, and a test
adds up 4,000 years to check. The formula is linear in `L`, so it can be turned round: put in the P/B the shares trade
on, get out the `L` that the price requires.

Today's data, with r = 8%, g = 1%, phi = 0.6 (conventions, not estimates; the page lets you move them):

| Company | P/B | ROE last year | Long-run ROE the price requires | Range when an assumption moves |
|---|---:|---:|---:|---:|
| Toyota | 1.13 | 9.6% | 8.8% | 6.8% to 10.2% |
| NTT | 1.45 | 10.7% | 11.1% | 9.1% to 13.7% |
| Sumitomo Corp. | 1.70 | 13.0% | 12.7% | 10.1% to 15.4% |
| Hitachi | 3.89 | 12.2% | 29.5% | 24.4% to 44.8% |
| Fast Retailing | 8.51 | 19.1% | 63.9% | 52.3% to 100.9% |

ROE is profit over year-end equity. The range moves r or g by one point and phi between 0.3 and 0.9.

The last two rows show where the reading stops being useful. Nobody expects 64% for ever; a price like that rests on
many years of growth far above 1%, which one steady rate can't express. The page says so when P/B is above 3.

**Why only backwards.** The same formula run forwards would turn two guesses, r and g, into something that looks like a
price target. This project describes; it doesn't advise. Nothing on the page does it, and `forecast.json` has no price in it.

## Results so far

| | Status |
|---|---|
| Reading five-year tables | tested on synthetic filings in EDINET's format; on real filings only the current-year column could be checked |
| Sampler, ranges, backtest, verdict | proven on simulated panels |
| phi, forecasts, skill for real companies | **waiting for the next refresh** |
| Reverse reading | works on the 24 real companies with data |

After the refresh: `python -m pipeline.history && python -m research.forecast` (the workflow runs both). It prints one
line per variable, for example phi, skill and verdict, and writes `data/forecast.json`. This section should then be
rewritten with the real numbers, whatever they are.

## Limits

- Two forecast years. No amount of method changes that.
- Old years are shown as restated today, not as first published, so the backtest is slightly too kind.
- The companies were picked in 2026. Firms that failed or were taken over are missing, so the estimate describes survivors.
- One phi for all companies and sectors. A drug maker and a railway probably fade differently; 58 x 5 can't tell.
- A loss and a profit fade at the same speed here. Large losses probably reverse faster.
- Columns are "latest report, one before, ...". Year ends run from February to December, so the shared year is shared
  only roughly.
- Priors matter most for `kappa`, which rests on four or five years. The program refits with prior scales halved and doubled
  and stores what changed.
- Two and three years ahead: the fan is drawn, but only one forecast year can test it.

## Further reading

I checked by web search that these exist and **have not read any of them** for this work. The ideas are standard and
are derived or tested above; don't quote these papers on my word.

- Fama and French, "Forecasting Profitability and Earnings", *Journal of Business* 73(2), 2000: does profitability
  revert to a mean? [Listing](https://ideas.repec.org/a/ucp/jnlbus/v73y2000i2p161-75.html)
- Liu, Moon and Schorfheide, "Forecasting with Dynamic Panel Data Models", *Econometrica* 88(1), 2020: this very
  problem, many units and few years. [Listing](https://www.econometricsociety.org/doi/10.3982/ECTA14952)
- Nickell, "Biases in Dynamic Models with Fixed Effects", *Econometrica* 49, 1981.
  [Listing](https://www.econometricsociety.org/publications/econometrica/1981/11/01/biases-dynamic-models-fixed-effects)
- Gneiting and Raftery, "Strictly Proper Scoring Rules, Prediction, and Estimation", *JASA* 102, 2007.
  [Listing](https://scilit.com/publications/d9b5bf35d7b36a1d5797bb86067a03b0)
- Talts et al., "Validating Bayesian Inference Algorithms with Simulation-Based Calibration", 2018.
  [arXiv](https://arxiv.org/abs/1804.06788)
- Yu and Meng, "To Center or Not to Center: That Is Not the Question", 2011 (the interweaving step in the sampler).
  [PDF](https://statistics.fas.harvard.edu/file_url/1088)
- Ohlson, "Earnings, Book Values, and Dividends in Equity Valuation", 1995.
  [Listing](https://scilit.net/publications/64c8a99d2c4dc00bc4d99fd9e6f0506a)
