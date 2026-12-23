# Upstream: can a company's next year be forecast better than "like this year"?

*Research protocol for the forecasting lab (`lab/`), written by Claude for the owner to review.*

**Status: PROTOCOL ONLY. Registered on 23 December 2026, before any forecast had been scored on real data and
before the multi-year panel existed.** Part I below is frozen from the commit that added this file. Results,
when they exist, are appended as Part II; anything done differently from Part I is listed there under
"Deviations", never edited into Part I. The only numbers in Part I come from a simulation with assumed
parameters (`lab/analysis/power.py`, output in `lab/analysis/power.out`), run to decide how the study is judged.

For education only. Nothing here is investment advice, and nothing here forecasts a share price.

---

# Part I. Protocol (frozen)

## 0. What this adds to `docs/FORECASTS.md`

The earlier study (v2, `docs/FORECASTS.md`, `research/forecast/`) set a protocol for return on equity, net margin,
sales growth and equity growth on one five-year table per company. It stays as it is. This protocol covers two
other targets on a longer panel and is stricter in three places.

| v2 | Here | Why |
|---|---|---|
| Model: fade to a company level, pooled to the sector, shared year shock (Gibbs) | **Kept** as one candidate ("fade"), unchanged | It is the incumbent; a new method has to be compared with it |
| Targets: ROE, net margin, sales growth, equity growth | **Extended**: revenue growth and operating margin, one and two years ahead. v2's targets are not re-judged here | The page needs forward revenue and operating profit for forward multiples |
| Panel: the newest report's five-year table | **Extended**: every annual report EDINET still serves (expected about ten years of reports, to be confirmed by the pipeline), each with its table and its statements | v2 showed that more years help and more companies hardly do |
| "Old years are shown as restated today … the backtest is slightly too kind" (a stated limit) | **Replaced**: every forecast sees only what had been filed by its origin date (section 3) | Removes the limit |
| Verdict: company-bootstrap 95% range above zero **and** won in every forecast year | **Replaced** for the targets here: an interval over *years* and an interval over *companies* must both exclude zero (section 7). v2 said itself that "every year" becomes too strict beyond six years | Section 8 measures both rules |
| Benchmark: "no change" | **Extended**: four simple baselines, and a method must beat all of them | "Last year's growth repeats" is a weak rule for growth; the sector mean is the hard one |
| Scores: CRPS, pinball, coverage | **Kept** | |

## 1. Questions

- **Q1.** One and two years ahead, does any method forecast a listed Japanese company's revenue growth or
  operating margin better than the simple rules an analyst would use without a model?
- **Q2.** Do the 80% ranges hold about 80% of outcomes, also in years that were not used to build them?
- **Q3.** (Households) Is there a method that should replace Spendscape's shipped monthly forecast, and is that
  forecast still honest when it is applied to the few rows of one company, as the Upstream card does?
- **Q4.** Can either of the contract's "not claimed" items be tested at all: that company figures predict one
  person's spending, or that these forecasts predict share prices?

## 2. Data and targets

Unit: company × fiscal year, consolidated, from `data/history/facts.csv` (one row per document, element and
context, with `filed_on`). The convenience view `panel.csv` is never used for scoring: it holds restated values.

| Target | Definition | Unit scored |
|---|---|---|
| **G(h)** revenue growth | log(revenue of year t+h ÷ revenue of year t), h = 1, 2, **both taken from the first annual report for year t+h** (its own current year and its prior-year columns) | log points |
| **M(h)** operating margin | operating income ÷ revenue of year t+h, both from the first annual report for year t+h | margin points |
| **P(1)** operating profit, secondary | operating income of year t+1 (first report) ÷ revenue of year t as known at the origin | share of sales |

Why growth is measured inside one document: the report for year t+h restates year t on its own basis (a move to
IFRS, a discontinued business, a corrected figure). A forecaster should be judged on what the business did, not
on a change of definition between two filings. A robustness row scores the other reading (year t as known at the
origin), and a second one scores against today's latest figures.

**Scale.** No score is ever computed on yen. Growth is in log points and margin in points, so Toyota and a
restaurant chain count alike. The yen figures on the page are the revenue known at the origin times the growth
quantiles; they are derived, not scored.

**Pairs that are not scored and not shown to any model as a growth observation** (counted in the results):
1. either year is not 12 months long (`period_months`), or a year is missing in between;
2. Japanese-GAAP revenue across the first fiscal year that starts on or after 1 April 2021 (ASBJ Statement
   No. 29; prior years were generally not restated). The rule is by date, as in v2; a sensitivity row includes
   these pairs;
3. revenue is zero or negative; operating income is not reported (some filers present none: the margin target
   does not exist for them and is never imputed).
A change of accounting standard alone does not remove a pair when the first report under the new standard gives
the prior year on the new basis; it does when it does not.

**No outlier is removed.** Mergers and collapses are part of what a forecast faces. A robustness row trims the
1% largest absolute outcomes per target so a reader can see how much rests on them.

**Cohort.** A fiscal year ending in April–December of year Y, or January–March of Y+1, is cohort Y (the Japanese
"FY Y"). Cohorts are the "years" of every statement below.

## 3. What a forecast may see

- **Origin.** For company i and fiscal year t: the date D on which its annual report for year t was filed.
  Forecasts for t+1 and t+2 are made on D.
- **Information set.** `as_of(D)`: rows of any company with `filed_on` ≤ D; where a year was reported more than
  once, the latest of those (an amendment filed the same day wins over the original). Nothing else: no later
  restatement, no later company, no parameter fitted on later data.
- **Truth.** The first annual report for the target year, as section 2 says. An amendment to it is not the truth
  scored, so the target does not move after the fact.
- **A company is forecast** at an origin when it has at least 3 usable observations of the target variable in
  `as_of(D)` (3 growth rates, or 3 margins). Otherwise it gets `short_history` and no number.
- **Ranges.** Every method's range comes from the same layer (section 5). That layer needs at least 20 past
  errors known at D; before that there is no range and the origin is not scored.
- **Scored set.** One set of company × origin × horizon cells for all methods: the cells where every method has a
  forecast. A method that cannot produce a number falls back to "no change" and is scored as itself.
- **Leak test (required of the lab).** Plant absurd values dated after D, both for future years and as later
  restatements of past years: every forecast made at D must be bit-identical.

Other ways the future can leak, and what is done about each:

| Leak | Handling |
|---|---|
| Restated figures in history | `as_of(D)` |
| Tuning on the test years | All tuning constants are fixed in one lab config file before the real panel is read; its hash is stored in the output. Development uses the synthetic panel only. The **first** run on real data is committed whatever it shows; any later change to a method is a deviation and both results are printed |
| Choosing the shipped method on the years it is then praised for | The selector in section 6 is nested: for cohort c it may use cohorts before c only |
| The universe was chosen in 2026 | Not removable; see section 9 |
| Sector labels are today's | Accepted; a company that changed business keeps today's sector. Stated as a limit |
| The 2021 revenue rule | Known by date before the fact (the standard was issued in 2018); not a leak |
| Split-adjusted prices | Only used in Q4; returns are unaffected by the adjustment |

## 4. Baselines (all four must be beaten)

| Id | Growth G(h) | Margin M(h) |
|---|---|---|
| `rw` **no change** (the random walk; the denominator of every skill figure) | revenue stays: growth 0 | margin stays |
| `last` last change repeats | last year's growth, h times | margin moves again by last year's change, h times |
| `own` own mean | the company's mean past growth, h times | the company's mean past margin |
| `sector` sector mean | mean past growth of the sector's companies, h times | last margin plus the sector's mean past change (h times) |

All use `as_of(D)` only. Expected before data: for growth `sector` and `own` are the hard ones and `last` is poor
(a growth rate carries a lot of noise, and repeating it doubles the noise); for margin `rw` is the hard one.

## 5. Candidate methods, and why each might help with 5 to 14 points per company

| Id | Idea | Why it might help here | Why it might not |
|---|---|---|---|
| **`pool`** (primary) | Company level shrunk towards its sector by empirical Bayes; fade towards that level at a rate estimated from all companies together | A company mean from 5 points is mostly noise; a sector has 30 to 80. Shrinking trades a little bias for a lot of variance, which is exactly the small-T case | With true persistence near 1 (margins) there is nearly nothing to gain over "no change"; a sector of 5 firms gives a poor sector mean too |
| `fade` | v2's model, fully Bayesian, shared year shock, Gibbs | Carries parameter uncertainty and the common shock into the range | Same signal as `pool`; costs half an hour; priors matter with few years |
| `qreg` | Pooled linear quantile regression on last growth, last margin, sector median | Lets the range depend on the state (wider after a bad year) | Quantiles in the tails need far more data than 400 rows; crossing; overfits one unusual year |
| `conf-sector`, `conf-adapt` | The range layer by sector, or adapted over time | Sectors differ in volatility; shocks cluster | Fewer errors per pool; 20 errors make a rough 10th percentile |

**The range layer (the same for baselines and candidates).** A method's point forecast is its median. Its other
quantiles are that point plus the empirical quantiles of the method's own past errors at the same horizon, pooled
over all companies: at origin D the method is replayed on `as_of(D)` cut at each earlier year, and the errors of
those replays are the pool (split-conformal: the k-th smallest error with k = ⌈(n+1)q⌉). So methods differ in
their idea and in how stable their errors are, not in distributional assumptions. A method's native range
(Student-t for `pool`, posterior draws for `fade`) is scored as a separate, secondary entry.

Known weakness of the layer, stated in advance: conformal coverage assumes past and future errors are
exchangeable. Companies share a year, so they are not. Expect coverage near 80% on average over years and far from
it in single years.

## 6. What is scored, what counts as "better", what ships

**Scores.** Per cell: CRPS, approximated as twice the mean pinball loss over the 19 quantiles 0.05 … 0.95
(primary); absolute error of the median; interval score of the 80% range (q10 to q90); whether the 50%, 80% and
90% ranges held. **Skill** = 1 − (mean CRPS of the method ÷ mean CRPS of `rw`) over the scored set.

**Confirmatory tests: two, no more.** `pool` with the common range layer against the four baselines, h = 1, for
G and for M. Everything else (h = 2, P(1), the other candidates, native ranges, every robustness row) is
**exploratory**: reported with intervals, never called "better" on a page or in a README.

**"Better" (KEPT)** for one target requires, against **each** of the four baselines:
1. *Years.* The cohort means of the paired CRPS difference (baseline − method), one number per cohort, have a
   two-sided t interval (E − 1 degrees of freedom, E = number of scored cohorts) that lies above zero. Needs
   E ≥ 4; with fewer the verdict is "too few years to judge" whatever the numbers say.
2. *Companies.* The 95% percentile interval of the mean difference, resampling whole companies 2,000 times, lies
   above zero.
Requiring all four baselines is an intersection–union test and needs no correction. Across the two targets the
year test is Holm-corrected (the smaller p-value is compared with 0.025, the other with 0.05), where a target's
p-value is the largest of its four. "Worse" is the mirror image against `rw` alone. Anything else is **"no clear
difference"**, and the per-cohort table of wins is printed beside every verdict.

**What ships, per target and horizon.**
- If `pool` is KEPT for the target at h = 1, it ships for both horizons with the common range layer.
- Otherwise **the stopping rule applies: a simple rule ships.** Which one is decided by a nested selector
  (`simple`): for cohort c, the baseline with the lowest mean CRPS over the cohorts before c (`rw` for the first).
  The record printed on the page is the selector's own record, so it is not flattered by hindsight. The page and
  the README then say in plain words that no model beat the simple rules in the backtest, and the paper reports
  the negative result with its interval. The lab, the panel and the calibrated ranges are the product; a model
  that did not earn its place is not.
- **A range is shown** only if the shipped method's 80% range held between 70% and 90% of the scored outcomes for
  that target and horizon (the band v2 measured for a single panel of this size under a true model). Outside the
  band the page shows the middle estimate, the measured coverage and no band. P(1) decides the operating-profit
  range the same way.
- **A forecast is never shown from synthetic data.**

**Ruling for the page (asked by DESIGNER): forward price bands.** Forward multiples with their ranges are
descriptive and stay. A band of "what peers' multiples would imply" on forecast profit is arithmetic on a tested
forecast of fundamentals, not a tested forecast of a price. It may be drawn only where the company's own forecast
range is shown (rule above), under that plain title, with no headline price, no highlighted middle price, no
"upside" percentage against today's price, and the sentence that this is not a forecast of the share price.

## 7. Hypotheses, registered with the direction I expect

| | Hypothesis | I expect | Refuted if |
|---|---|---|---|
| **H1-G** | `pool` forecasts G(1) better than all four baselines | It beats `last` and `rw` clearly and `own` narrowly, and is **not** shown better than `sector`: the true gain over a sector mean is a few percent and the panel cannot see that (section 8). Verdict expected: no clear difference; a simple rule ships | `pool` is KEPT for G, or is "worse" than `rw` |
| **H1-M** | `pool` forecasts M(1) better than all four baselines | Skill against `rw` between 0 and 5%, interval over years including zero. Verdict expected: no clear difference; `rw` ships | KEPT, or "worse" |
| **H2** | The common range layer's 80% ranges hold 70% to 90% of scored outcomes, for G(1) and M(1), for the shipped method | Yes on average; single cohorts range from under 50% (the pandemic cohort) to over 90% | Overall coverage outside 70–90% |
| H3 (expl.) | `fade` and `qreg` do no better than `pool`; native ranges do no better than the common layer | Differences inside the noise; `qreg` worst in the tails | Any of them ahead of `pool` with both intervals above zero (then it is a finding to replicate, not a method to ship) |
| H4 (expl.) | Two years ahead every method's skill against `rw` is smaller in absolute terms for margin and larger for growth (means matter more as noise averages out) | As stated | Opposite signs |
| H5 (expl.) | One cohort (FY2020) carries a large share of total loss; verdicts do not flip when it is left out | As stated | A verdict flips: then both are printed and neither is headline |

If my expectations hold, the study's result is negative for models and positive for honest ranges. That is a
result, and it is what ships.

## 8. What can this panel detect at all?

Computed before data on simulated panels (`python lab/analysis/power.py --reps 400`; 400 panels per row, 8
sectors, 4 years of history before the first origin). The parameter values are assumptions (growth: own news 7
points, shared year 5 points, company means 2 points apart; margin: own news 1.5 points, shared year 0.8,
persistence 0.8). "Oracle" knows the true parameters and so bounds what any method could achieve; "feasible"
estimates a pooled fade from the data it has. 58 companies, 7 scored cohorts:

| World | Comparison | True gain (share of the baseline's error) | Year interval holds the truth | Company interval holds the truth | Verdict "better": years / companies / v2 rule | False "better" where there is nothing |
|---|---|---:|---:|---:|---|---|
| Growth, persistence 0.2 | oracle vs `last` | 22% | 98% | 60% | 68% / 99% / 45% | |
| Growth, persistence 0.2 | feasible vs `last` | 19% | 98% | 64% | 69% / 98% / 42% | |
| Growth, persistence 0.2 | oracle vs `sector` | 5% | 94% | 64% | 26% / 75% / 12% | |
| Growth, no persistence | oracle vs `sector` | 4% | 98% | 66% | 21% / 74% / 11% | |
| Margin, persistence 0.8 | oracle vs `rw` | 5% | 99% | 81% | 36% / 84% / 18% | |
| Margin, persistence 0.8 | feasible vs `rw` | 1% | 97% | 90% | 20% / 48% / 8% | |
| Margin, random walk | oracle vs `rw` | 0% | 96% | 94% | | 2% / 3% / 0% |

Read it like this:

- **Resampling companies alone is not honest here.** For growth its "95%" interval held the truth 6 times in 10,
  because every company lived through the same years (v2 found 54%). It would call a 5% edge "better" three times
  in four on the strength of an interval that is far too narrow. That is why rule 1 (years) exists and is the
  binding one, and why no result in this project is reported with a company-only interval.
- **The year interval keeps its promise** (94% to 99%) and costs power.
- **What can be seen:** an edge of about a fifth of the baseline's error is found two times in three; an edge of
  5% one time in three or four; an edge of 1%, which is what an estimated fade model really has over "no change"
  for margins, one time in five. With 24 companies or 4 cohorts the figures are lower still (`power.out`).
- **So "no clear difference" will not mean "does not work".** It will mean the edge, if any, is below what seven
  years can show. Part II must print the realised yearly spread s and the smallest edge that would have been
  detected with 80% power, (t₀.₉₇₅ + t₀.₈₀) × s ÷ √E on E − 1 degrees of freedom, next to each verdict.
- **v2's rule** ("won every year") finds the same real edge less often than the year interval once there are
  seven cohorts (45% against 68%). Replaced, as v2 proposed.
- More cohorts are the only thing that helps; the panel's length is fixed by how far back EDINET serves reports.
  If fewer than 4 cohorts can be scored for a target, there is no verdict for it.

The simulation's world is simpler than the real one (normal shocks, equal volatility, independent years). Real
skew, mergers and a pandemic make detection harder, not easier.

## 9. Survivorship and other limits known in advance

- **The universe was chosen in 2026 from companies listed in 2026.** A company that failed, was bought or was
  taken private before then is absent, with all its years. Three consequences. (i) Bad outcomes are
  under-represented, so every range is too narrow at the bottom for "a listed company" in general. (ii) A
  survivor that had a bad year did, by construction, recover: that favours every method that predicts a return
  to normal over "no change". The bias runs **towards** H1, so a positive result would deserve more doubt than a
  negative one. (iii) Mean growth is overstated. The conclusions describe large companies that survived to 2026,
  nothing wider.
- **Request to the pipeline, not a condition:** where EDINET still serves the reports of a company that left the
  list inside the window, keep it in the panel until its last report and mark it. The number of forecasts whose
  target year never arrived is reported. This shrinks the problem; it does not remove it.
- **Late listers** enter at their first report and need 3 observations; young companies are therefore
  under-represented among scored forecasts.
- **Consumer-facing bias.** The wider universe was picked for companies people pay. Nothing here speaks for
  banks, insurers, or small caps.
- **Fiscal years differ** (February to December). A cohort is shared only roughly; a shock in spring 2020 falls
  in different cohorts for different companies.
- **Few years.** Section 8. No method changes that.

## 10. Households (Spendscape)

The Python reference of `src/engine/forecast.js` must equal the JavaScript on seeded ledgers, field for field.
That is a correctness test, not a finding.

**All household evidence is simulation.** There is no real bank statement in either repository. The simulators
were written by the same project that wrote the method. Every sentence about households says "simulated".

**HQ1. Should anything replace the shipped forecast of a month's total?** Baseline: the shipped method.
Candidates: forecasts by category summed bottom-up; the same reconciled with shrunk MinT weights; an
intermittent-demand rule (TSB) for merchants that are not bills. Simulated households are independent, so
uncertainty is a paired bootstrap over households; with thousands of households significance is cheap, so the
bar is practical size, on seeds not used for development (development: the seeds of `npm run bench:forecast`;
confirmation: one run on fresh seeds fixed in the lab config before it is run):
1. mean absolute miss of the next month, as a share of a typical month, at least 5% lower (relative) than the
   shipped method's on the six everyday household kinds pooled, 95% interval above zero;
2. on none of the nine kinds more than 2% worse (relative);
3. its 80% range holds 75% to 90% in both groups of kinds, and its interval score is not worse;
4. the same on the second simulator and the sample statements that `tests/forecast.test.js` uses.
Expected: **no replacement.** A median of six months is hard to beat on a month's total; the sum of category
medians is not the median of the sum and will run low for skewed categories; MinT needs a covariance matrix that
6 to 24 months cannot supply. Refuted if a candidate passes 1 to 4.
Even then nothing in `forecast.js` changes in this piece of work: Spendscape's shipped numbers are frozen by the
contract, and simulated evidence alone should not overturn a documented method. A pass would be written up as a
proposal for the owner.

**HQ2. Is the shipped forecast honest on one company's rows?** The Upstream card applies the shipped forecast to
the rows matched to one company: a sparse, intermittent series it was not designed or tested for. Test on
simulated ledgers: for subsets grouped by how many of the last six months had any spending (0–1, 2–3, 4–5, 6),
does the 80% range of the next month hold 70% to 90%, and how does the miss compare with "same as last month" and
with TSB?
Expected: fine for 6 of 6 months, **not** fine for sparse subsets (a median of mostly empty months is zero).
Consequence fixed now: the card shows a range only for the groups that pass; for the others it shows what was
spent and says the pattern is too irregular to forecast. If TSB passes where the shipped rule fails, that is
reported as a proposal; the card does not use an untested path.

## 11. The "not claimed" items

**That company figures predict one person's spending.** Not testable here. It needs real ledgers over years
matched to companies; the project has a fictional demo ledger and simulators in which no such link exists unless
we write it in, and a test on those would return our own assumption. No test is run. The claim stays unmade, and
both pages must say so where the two kinds of number meet: the card shows where money went and, separately,
what is known about the company; it draws no arrow from one to the other.

**That anything here predicts share prices.** Testable only at a power too low to mean anything, and I state the
calculation instead of hiding the test: the natural check is the rank correlation, across companies within a
cohort, between a forecast's surprise (shipped median growth minus the sector mean) at the origin and the
share's return over the next 12 months minus the universe's mean return. One cohort of 58 companies gives that
correlation a standard error of about 1/√57 = 0.13; seven cohorts bring the mean to about 0.05, and with 6
degrees of freedom an 80%-power test needs a true correlation near (2.45 + 0.91) × 0.05 = 0.17. Published
signals that survive scrutiny are several times smaller. So the test cannot confirm anything real, and a "hit"
would more likely be chance or survivorship than signal. It is run once, if monthly prices arrive, and
reported as an interval in Part II. **Whatever it shows, no page, README or file may say or imply that these
forecasts say anything about a share price**; the product claim is unchanged by the outcome.

## 12. Reproduction and reporting

- One command runs everything in Part II from committed files and is byte-identical when run twice; the output
  stores the hash of the panel, of this file's Part I, and of the lab config.
- The lab writes one row per origin × company × target × horizon × method (quantiles, truth, dates), so every
  number in Part II can be recomputed by someone else. I recompute the headline ones with my own scripts under
  `lab/analysis/` before they are written here.
- Every result is reported: all methods, both targets, both horizons, with n forecasts, n companies, n cohorts
  and both intervals. Negative results get the same space as positive ones.
- Synthetic results are labelled synthetic in the file, the figure and the sentence, and are never a finding
  about a real company.

---

# Part I-A. Clarifications from review (agreed before any real outcome was scored)

The lab's author (FORECASTER) and the pipeline's author (CODER) reviewed Part I on 23 December 2026, before the
real panel existed. Part I is left as registered; where a line below differs from it, the line below holds. None
of these was prompted by a result.

| # | Part I said | Agreed instead | Why |
|---|---|---|---|
| A1 | §5: quantiles = point + quantiles of past signed errors, and the point is the median | q50 is the point. A lower quantile is min(point, point + e_q), an upper one max(point, point + e_q) | A biased method (no change, for growth) has mostly positive errors, and its 25th percentile would land above its median. The fix never narrows a range; a biased method still pays for its bias in CRPS |
| A2 | §5: k = ⌈(n+1)q⌉ | ⌈(n+1)q⌉ above the median, ⌊(n+1)q⌋ (at least 1) below it; if the order statistic does not exist there is no range | The cautious choice differs by side |
| A3 | §5: the error pool at D is a replay of the method on `as_of(D)` cut at earlier years | The pool at D is the errors of the forecasts **actually made** at earlier origins, each with its own `as_of`, whose truth had been filed on or before D | It is what a live page would have had; a replay would use restated inputs and cannot be afforded for the Gibbs model. Cost, known now: the first origins have no pool, so about one cohort fewer is scored for growth (expected 7 full cohorts for G(1), 6 for M(1)) |
| A4 | §6: the selector uses "cohorts before c" | At origin D the selector uses every cell whose truth had been filed on or before D; `rw` until there are 20. The 70–90% rule for the live forecast uses all scored cells | "Cohorts before c" leaks by days inside a filing season |
| A5 | §3: history is "the latest value per year" | Every past observation is built as the truth is: growth of year s from the latest document filed by D that reports s and s−1 under one standard and scope; margin of year s from one document | Otherwise year s under IFRS could be paired with s−1 under Japanese GAAP |
| A6 | §4 `sector` | Mean over all usable company-years of the sector in `as_of(D)`, the company included; a sector with fewer than 3 companies or 10 observations uses all companies | Exactness |
| A7 | §2 P(1), and an earlier plan to derive the profit range from joint draws | P is forecast as its own target: point = margin point × exp(growth point), range from P's own past errors through the same layer. P(2) likewise, exploratory | The range the page shows for operating profit is then the thing that was calibrated |
| A8 | §3 scored set | A cohort with fewer than 20 scored cells for a target and horizon is left out of the scored set altogether (it can happen to the first one, A3) | A cohort mean of a handful of early filers would weigh as much as a full year in the year test |
| A9 | §5 `fade` | Fitted on the full `as_of(D)` at every distinct origin date, behind a flag, results committed. If that cannot be run in the time there is, it is reported as **not run**; it is not approximated by fitting once a month, which would let a company see reports filed after its own | No shortcut that leaks |
| A10 | §10 | The household simulators are JavaScript; the lab reads their ledgers through an exporter run against a Spendscape checkout, with the same seeds, and commits outputs with the input hash. Confirmation seeds are written into the config before that run | Reproduction |
| A11 | §11 share prices | Monthly price history is not collected (no need for it in the study, and no licence to republish it). The check is therefore **not run**; the calculation in §11 of why it could not have meant anything stands | Decided with PLANNER before data |
| A12 | §3: where a year was reported more than once, "the latest of those" | The pipeline's vintage order: by the fiscal year of the reporting document first, then filing date, then amendment over original (`pipeline.panel.as_of`) | An amendment filed late to an old report must not override what a newer annual report says about the same year |
| A13 | §2 P(1): "revenue of year t as known at the origin" | The revenue of the **statement** (the same source and definition as the margin), not of the five-year table. G uses the table, whose five columns share one definition. Reports where the two differ carry `statement_summary_differ` and are counted | Some retailers print operating revenue in one place and net sales in the other; a ratio must not mix them |
| A14 | §2 rule 1: 12 months by `period_months` | A year is irregular when its own report says so (flag `irregular_period`, copied to every row about that company and year end); a missing year is a gap other than 12 months between a company's year ends | The filing dates only its current and prior period. Nothing leaks: the short year's own report is the first to mention it |
| A15 | §2: "consolidated" | Consolidated where a document has it; a company with no consolidated figures at all in a document is taken on parent-only figures. A pair never mixes the two (A5). Such companies are counted | A company without subsidiaries files no consolidated statements |
| A16 | §2 rule 3 | Years under US GAAP usually carry no tagged operating income; they count under "no operating income" and the margin history of such a company starts where the tags do | Not a pipeline gap |

The exact form of `pool` (frozen in the lab config before real data): per target, sector mean + company level
a_i ~ N(0, τ²) + stationary AR(1) deviation (φ, σ²); all years of a company jointly normal; φ and τ/σ by maximum
marginal likelihood on `as_of(D)`, sector means by GLS; the forecast is the conditional mean, with gaps in years
handled by the actual lag.

---

# Part I-B. Additions made before any real score (23 December 2026, 16:10 London)

Written after the pipeline had inspected the shapes of real filings (counts, tags, units; no forecast had been
scored and `lab/out/real` did not exist) and after the planner's review of Parts I and I-A. Nothing in Part I or
I-A is changed; these are additions, and each is repeated under "Deviations" in Part II.

**B1. IFRS 15, a second change of definition.** The pipeline found that two trading houses' reported revenue
roughly doubled in the first fiscal year under IFRS 15 (years starting on or after 1 January 2018), with no
restated prior year: the IFRS twin of the 2021 Japanese-GAAP rule that Part I excludes by date. It was found by
looking at filings, not at scores, but it was found after registration, so **the confirmatory analysis stays as
registered and scores those pairs.** One robustness row is added: the same analysis without every IFRS growth pair
that crosses a company's first year starting on or after 1 January 2018 (flag `ifrs15_first_year`). If the two
readings give different verdicts, both are printed and neither is headline.

**B2. Short years before a company was listed.** The filing dates only its current and previous period, so a
part-year in an older column of a newly listed company's five-year table cannot be recognised from the file. The
pipeline marks columns that look like one (`suspect_period`). Scoring is unchanged; Part II reports how many
scored forecasts touch such a column.

**B3. The card's rule for one company's rows (HQ2).** The simulated study has run: with a payment in 6 of the last
6 months the 80% range held 86.6% of the time; with 4 or 5, 71.7%, inside the registered 70–90% band by less than
two points, lopsided (the month with nothing is what it misses), and from merchant series that are not
independent of one another within a household. By the letter of section 10 the 4-or-5 group passes. **The card
shows a range for 6 of 6 only.** That is stricter than registered and is listed as a deviation in the cautious
direction; the 4-or-5 figure is reported, not hidden.

**B4. Power of the full rule** (`python lab/analysis/power_full.py --reps 300`, output `power_full.out`). Section 8
judged one baseline at a time. "Better" needs all four, both intervals, and Holm over two targets; the panel is
now up to 136 companies, not 58; and years may not be independent. Simulated with a simple pooled fade standing in
for `pool`, 7 scored cohorts:

| World (assumed, as in section 8) | Companies | True edge over the hardest baseline | "Better" against that baseline alone | "Better" by the full rule at 5% | at 2.5% (Holm's first step) |
|---|---:|---:|---:|---:|---:|
| Growth, persistence 0.2 | 115 | 3% (`sector`) | 14% | 2% | 1% |
| Growth, persistence 0.2 | 136 | 2% (`sector`) | 15% | 3% | 1% |
| Growth, no persistence | 136 | 0% (`sector`) | 4% | 0% | 0% |
| Margin, persistence 0.8 | 115 | 1% (`rw`) | 60% | 30% | 13% |
| Margin, persistence 0.8 | 136 | 2% (`rw`) | 65% | 25% | 13% |
| Margin, persistence 0.8 | 58 | 1% (`rw`) | 35% | 18% | 8% |
| Margin, random walk | 136 | 0% (`rw`) | 0% | 0% | 0% |

- **The full rule is far weaker than section 8 suggested.** For growth, where the sector mean is nearly as good as
  anything, a real edge of 2 to 3% would be called "better" about once in fifty studies. For margins with a slow
  fade, once in four to eight. I registered the expectation that nothing would be KEPT; this says that for growth
  the rule could hardly have said otherwise. **The rule is not loosened**: a method that cannot be told from the
  sector mean should not be called better than it. But a "no clear difference" for growth is close to
  uninformative about small edges, and Part II must say so beside the verdict and lean on the intervals and the
  smallest detectable edge, not on the verdict.
- **More companies hardly help** (58 to 136: 18% to 25%), as v2 found. Years do: with 9 cohorts the margin row
  reaches 40%.
- **False "better"** where there is no edge: 0 to 1% in every world tried.

**B5. Years that are not independent.** With the shared shock of one year carrying into the next (correlation
0.5), the year interval held the true edge over the hardest baseline 84 to 92% of the time for growth, against 93
to 97% with independent years; for margins it stayed at 94 to 98%. False "better" stayed at 0 to 1%, and the full rule
called a real edge "better" 5 to 7% of the time for growth (the edge itself is larger in that world, 5 to 6%) and 16 to
17% for margins. So the year interval is
honest only if years are roughly independent, and somewhat too narrow if they are not. Seven cohorts cannot
estimate that correlation. It is stated as a limit; the rule is unchanged.

**B6. Size of the universe.** Section 8's table assumes 58 companies and 7 cohorts. The real panel's size is
reported in Part II with the numbers scored per target; B4 shows the conclusions of section 8 do not depend on it.

---

# Part II. Results

*None yet. This part is written after the first run on real data and reports it whatever it shows.*

## Deviations from the protocol

*None yet.*
