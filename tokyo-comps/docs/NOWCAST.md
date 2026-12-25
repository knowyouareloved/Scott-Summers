# Nowcast: during a fiscal year, what do the reports filed so far add?

*Research protocol and results of the in-year study (`nowcast/`).*

**The answer, in short: no method tested could be shown to beat arithmetic.** After a company's half-year
report, a rule that estimates how much of the change so far carries into the rest of the year could not be told from
"the year so far divided by the company's usual share of the year" and not clearly ahead of the other simple
rules; both registered verdicts are "no clear difference". About half of the change so far does carry.
The 80% ranges held too rarely after the first quarter to be shown. Nothing here was compared with the
forecasts companies publish themselves. Results, limits and what went against expectations are in
[Part II](#part-ii-results).

**Status: Part I was registered on 24 December 2026, before the in-year panel existed and before any
in-year outcome had been read by anyone on the project; the study was then run once.** Part I is frozen from the commit that added this
file. Additions made before the first real score are appended as Part I-A, I-B … with their time; results
come as Part II; anything done differently from Part I is listed under "Deviations", never edited into it.
Two further registrations stand in this file as separate dated parts: **Part R**, the FY2026 confirmation
test that round 1 proposed ([`RESEARCH.md`](RESEARCH.md), section 9), and **Part H**, the bar for the
household "month in progress" forecast. The only numbers in Part I come from simulation with assumed
parameters (`nowcast/analysis/power.py`).

For education only. Nothing here is investment advice, nothing here forecasts a share price, and **nothing
here has been compared with the forecast a company publishes for itself** (section 8).

---

# Part I. Protocol (frozen)

## 0. Where this starts

Round 1 ([`RESEARCH.md`](RESEARCH.md)) asked whether a model forecasts a company's next year better than
"no change", from annual reports alone. It could not be shown to, and the binding limit was information:
one observation per company per year. This round adds the information that arrives **inside** the year.
What is kept from round 1 without change: "as known on the day" for every input, cohorts as "years",
scores on scale-free units, the two intervals, one registered run, negative results in full.

What is new, and why:

| Round 1 | Here | Why |
|---|---|---|
| One origin per company-year: the day the annual report was filed | Up to four **information points** per company-year, each the day a report was filed | The question is about what each report adds |
| Baselines that need no model | The same, **plus the two mechanical rules that any reader can do on the back of the report** | A year-to-date figure is part of the answer. A method must be judged against arithmetic that already uses it |
| A chooser among simple rules shipped when no model won | **One fixed simple rule** ships when no model wins | Round 1's chooser was worse than a fixed rule (its section 5) |
| One confirmatory comparison per target | One comparison per target **at one information point at a time**: the half-year first, as a gate for the other two | The points of one company-year are not independent; section 6 |
| Power for one baseline at a time (corrected later) | Power for the **full decision rule** on the panel's real shape, before anything is called feasible | Round 1's deviation 9 |

## 1. The question, and the part of it that is not a finding

**Q.** At a given point of a company's fiscal year, with the reports filed so far, can the full-year revenue
and operating profit be predicted better than by the simple rules that use those same reports?

**The trivial part, stated first.** After the half-year report, half of the year (by what was sold, not by
months) is no longer a forecast: it is a reported figure. Every rule that uses it will miss the full year by
less than a rule made at the start of the year, and its range will be narrower. **"The nowcast improves as
the year goes on" is therefore arithmetic, and is never reported as a result of this study.** It will be
shown once, for the mechanical rule, labelled as arithmetic, so that a reader can see how much narrowing
costs nothing.

**What could be a finding**, each stated so that it can fail:

- **Q-a (skill).** A method that predicts the *rest* of the year better than both mechanical rules do. The
  two rules are the two ends of one question: of the change seen so far this year (against the same months
  of last year), how much will also show in the months still to come? "None of it" is the rule *year-to-date
  plus last year's remainder*. "All of it" is the rule *last year's total times the year-to-date change*.
  The quantity in between is called the **carry**, written b: 0 for the first rule, 1 for the second.
- **Q-b (how early).** At which information point, if any, that skill can be shown.
- **Q-c (honest ranges).** Whether 80% ranges made at each point hold about 80% of outcomes.
- **Q-d (the size of the carry).** What b is, for revenue and for operating profit, at each point, with an
  interval. This is a description of how the companies' years unfold, and stands whatever Q-a says.

## 2. Data, unit and targets

**Unit.** Company × fiscal year × information point. Source: the in-year panel
(`data/inyear/facts.csv`: one row per reported value with its document, element, context, period start and
end, and filing date) and the annual panel of round 1. The convenience views (`panel.csv`) are never used
for scoring: they hold restated values.

**Targets.** Two, both of the full fiscal year t, both read from **the first annual report for year t**:

| Target | Truth | Scored unit | Why this unit |
|---|---|---|---|
| **R** revenue | full-year revenue | **log of the full-year figure**: a forecast is 19 quantiles of log revenue | Scale-free (an error of 0.02 is 2% of the year for Toyota and for a restaurant chain). No denominator enters the score, so no question of which year's basis the denominator is on |
| **P** operating profit | full-year operating income | **operating income ÷ S**, where S is last year's revenue as known at the start-of-year point; S is fixed for the whole company-year | Profit can be zero or negative, so logs and growth rates do not exist. One fixed S makes the four points of a company-year comparable and keeps any forecast out of the denominator |

No score is ever computed on yen. Yen figures on a page are derived from the quantiles, not scored.
Operating margin is **not** a target here.

**One definition per company-year.** The truth, the year-to-date figures and last year's figures are taken
under the same source and the same scope: **the statements on both sides where the in-year report carries
statement figures, otherwise the summary table on both sides.** Round 1 found retailers whose five-year
table prints operating revenue where the statement prints net sales; a year-to-date figure under one and a
truth under the other would be an error at every point that no forecast made. The second branch is needed
because the pipeline's probe (names of elements only, no values) found that the in-year reports of IFRS
filers before about 2022 carry no statement elements at all, only the summary table. Which branch a
company-year used is recorded; filings whose two sources differ are flagged and counted.

**One basis per ratio** (the in-year twin of round 1's A5). Every ratio or difference a rule uses is built
from two figures that one document, or one year's own documents, put on one basis:

- the year-to-date change: this year's figure and last year's same period, **both from the in-year report
  of year t** (its own column and its comparative column);
- last year's remainder: last year's full year from the annual report of t−1, minus last year's same
  period **as the in-year report of year t prints it** (the comparative column). This is the arithmetic a
  reader does with the two documents in hand, it is one rule for every year, and it does not need last
  year's in-year report, which the first cohort of the window does not have (the probe: reports are served
  from December 2016);
- a past share of the year (year-to-date ÷ full year of year s): the year-to-date figure from year s's own
  report where the panel holds it on the day, otherwise from the comparative column of year s+1's report.

The remainder can therefore mix two bases when year t restates t−1. Two guards: where a comparative
column differs by more than 1% from the figure first reported (when the panel holds that), the
company-year carries the flag `comparative_restated`, is scored as registered, counted, and one sensitivity
row leaves it out; and a year in which the accounting standard changes is not scored at all (rule 2
below).

**Company-years that are not scored, and not shown to any method as an observation** (all counted, by
reason, in Part II):

1. the fiscal year t or t−1 is not 12 months long **by the dates in the documents' own contexts**, or an
   in-year report's cumulative span is not 3, 6 or 9 months from the start of that fiscal year. This is what
   removes a year with a moved year end and the year after it. In-year reports date their own periods, so a
   nine-month year cannot pass as twelve here, as three did in round 1's annual history (its section 8);
2. a change of definition between last year's full year and this year's reports. For both targets: the
   in-year report of year t names another accounting standard than the annual report of t−1 (by the
   documents' own cover data). For target R also: Japanese-GAAP revenue in the first fiscal year starting on
   or after 1 April 2021 (ASBJ Statement No. 29), and IFRS revenue in the first fiscal year starting on or
   after 1 January 2018 (IFRS 15). All three are known on the day from dates and cover data; round 1 saw
   revenue of two trading houses double across the last. In such a year the year-to-date figure is on the
   new definition and last year's remainder on the old, so the mechanical rule would be wrong by definition
   and a share-based rule would look clever for nothing. A sensitivity row includes these years;
3. revenue of year t−1 is zero or negative; for target P, operating income is not reported at the point or
   in the annual report (some filers present none; it is never imputed);
4. the annual report of year t−1 had not been filed by the point's day (then the simple rules have no last
   year to stand on), or the in-year report was filed on or after the day of the annual report it precedes.

**Operating profit is missing where it is not tagged, and not at random.** The probe found that IFRS
filers' in-year reports before about 2022 hold no operating profit (their summary table has revenue, profit
before tax and profit only). About 35 to 50 of the 136 companies reported under IFRS in those years, and
they are the largest. So target P is scored on roughly 90 companies in the early cohorts and on nearly all
in the late ones. Nothing is imputed and no other profit line stands in. Fixed now: every P result is
printed a second time on the **constant set** (companies with a scored P cell at that point in every scored
cohort); if the verdict on the constant set differs from the verdict on all cells, both are printed and
neither is headline; and Part II gives the count of P cells per cohort and accounting standard. Until
about 2022, what this study says about operating profit in-year is said about Japanese-GAAP reporters.

**No outlier is removed.** A robustness row leaves out the 1% largest absolute outcomes per target and point.

**Cohort.** As in round 1: a fiscal year ending in April–December of Y, or January–March of Y+1, is cohort
Y. Cohorts are the "years" of every statement below.

## 3. Information points, and what a forecast may see

**Points are defined by filing dates, never by the calendar.** For company i and fiscal year t:

| Point | The day D on which … was first filed | What is new on that day |
|---|---|---|
| **start** | the annual report for year t−1 | last year's full-year figures. For a March year end this is late June: **about a quarter of year t has already passed.** "Start of year" means "before any report about year t", not the first day of the year |
| **Q1** | the first-quarter report of year t | 3 months of year t, and the same 3 months of t−1 as restated |
| **H1** | the report on the first half of year t: the second-quarter report under the old rules, **the half-year report under the new ones** | 6 months |
| **Q3** | the third-quarter report of year t | 9 months |

A point exists for a company-year **only if that document exists in the panel with its filing date**. The
day is that of the original document; an amendment never moves a point, and becomes visible on its own
filing day.

**The change of regime.** Quarterly securities reports were abolished during the window of this study and
replaced by one half-year report per year; the exact first affected period per company is read from EDINET's
own lists by the pipeline and reported in Part II (it is not assumed here). The consequences are fixed now:

- The regime of a company-year is **a fact read from the documents it filed**, not a rule applied by date.
- Q1 and Q3 points exist only for company-years with quarterly reports. Nothing is imputed for the others.
- H1 exists in both regimes. The H1 comparison pools them; Part II prints every H1 number split by regime
  beside the pooled one, and if the two halves give opposite signs for the confirmatory difference, both
  are printed and neither is headline.
- **Q1 and Q3 results describe a regime that has ended.** After it, the statutory filings give two points a
  year, start and H1. Quarterly figures live on in the exchange's earnings summaries, which this project
  does not hold. A page for a current year can therefore show at most those two points.

**Information set at D.** Rows of any company, in-year or annual, with `filed_on` ≤ D; among versions of the
same figure, the pipeline's vintage order (`pipeline.inyear.as_of`), with the "one basis per ratio" rule of
section 2 on top. Nothing else: no later restatement, no later company, no parameter fitted on later data.

**Truth.** The first annual report for year t. An amendment to it is not the truth scored.

**Filing day is not publication day.** Companies publish an earnings summary at the exchange days to weeks
before the statutory report reaches EDINET, and the full-year result about six weeks before the annual
report. Our dates are therefore **later** than the day the market knew each figure. That makes every
forecast here safe against looking ahead, and it means that at each of our points an outsider already knew
more than our information set holds, including the company's own forecast (section 8).

**Leaks, and what is done about each:**

| Leak | Handling |
|---|---|
| A restated quarter in history (the next year's report restates last year's same period) | `as_of(D)`; a restated figure is visible only from the day it was filed. A share or remainder of a past year is built from that year's own documents |
| The comparative column is on a new basis | Used only together with its own document's current column (one basis per ratio) |
| Q4 = full year − nine months contains the truth | Only ever computed for years whose annual report was filed by D |
| Tuning on the test years | Every constant in `nowcast/config.py`, hashed into the output, fixed on the synthetic panel before the real in-year panel is read. The first real run is committed whatever it shows |
| Choosing the method on the years it is praised for | One primary candidate, named here. The simple rule that ships otherwise is named here. No chooser |
| Calibration: a range tuned on the outcomes it is checked against | The error pool of a forecast made on D holds only errors of forecasts **actually made** earlier at the same point whose truth had been filed by D (round 1's A3). The display rule (section 6) is measured on the scored set and printed as such |
| A shipped candidate's record is flattered by having been selected | Wherever a candidate's record is printed, the mechanical rule's record at the same point is printed beside it |
| A coherence rule that helps only some entries | The floor of section 5 is applied by one function to every entry that uses an in-year report |
| Parser fixes prompted by forecast errors | The parser is checked against reported values in real filings and frozen with the panel **before** any outcome is scored; the panel's hash is in the output |
| The universe was chosen in 2026; sectors are today's | Not removable; section 10 |
| Late or missing reports are not missing at random | Not removable; counted per cohort and point (section 10) |

**Leak test (required of the package).** Plant absurd values dated after D: a future quarter, a later
restatement of a past quarter, a late-filed report, a future annual report. Every forecast made at D must be
bit-identical.

## 4. Baselines (all must be beaten at a point)

Notation at point k of year t, everything as known on D: Y = year-to-date figure of year t, Y′ = the same
period of t−1 from the same report, F′ = full year t−1, R′ = F′ − (year-to-date of t−1 in t−1's own
documents) = last year's remainder.

| Id | Full-year forecast (middle) | In words | Carry |
|---|---|---|---|
| `rw` | F′ | no change: this year like last. Uses no in-year report | |
| `start` | round 1's shipped rule for the company-year, held unchanged through the year | the forecast a reader of the round 1 page had before any report about year t | |
| `rest` | Y + R′ | **the mechanical rule**: what is reported, plus what the rest of last year brought | 0 |
| `carried` | F′ × Y ÷ Y′ (revenue) | the change so far carries to the whole year; the same as dividing Y by last year's share of the year | 1 |
| `share` | Y ÷ (the company's mean past share of the year at this point) | the seasonal-share rule; with one past year it is `carried` | 1, averaged |

For profit, `carried` and `share` divide by a share of profit that can be near zero or of the wrong sign.
**Guard, fixed now:** a progress-rate rule is used only where every profit share it needs lies in
[0.10, 1.00] and last year's operating profit is above zero; otherwise the entry gives the `rest` forecast,
is scored under its own name, and Part II prints how often that happened.

At the start point only `rw` and `start` exist. **The skill figure printed for a point is against `rest` at
that same point**, never against the start of the year.

**Why a method that cannot beat `rest` and `carried` is worthless.** Both can be done by hand from one
report and last year's. A model that does no better adds parameters, a fitting step and a place for errors
to hide, and gives the reader nothing the report did not. Beating `rw` or `start` after a report is filed is
not evidence of anything: the mechanical rules do that too.

Expected before data: for revenue `carried` is the harder of the two mechanical rules and `rest` the
safer in a year with a break; for profit `rest` is the hard one and the progress-rate rules are poor
(profit shares are unstable). `rw` and `start` are far behind from Q1 on.

## 5. The candidate, the exploratory entries, and the ranges

**One primary candidate: `carry`.** As agreed with the package's author before any data:

- s = last year's share of the year reported by point k (revenue, one source); y = the year-to-date change,
  r = the change of the rest of the year.
- Revenue: y = log(Y ÷ Y′), r = log(R ÷ R′), where R is this year's remainder. Exact identity:
  full year ÷ last full year = s·eʸ + (1 − s)·eʳ.
- Operating profit (additive, since profit changes sign): y = (Y − Y′) ÷ (s·S), r = (R − R′) ÷ ((1 − s)·S).
  Identity: P = last year's P + s·y + (1 − s)·r.
- Model: **r = b·y + noise, with no intercept.** b is estimated per target and per point, on the
  company-years whose annual report had been filed by D, with a sector's b shrunk towards the all-company
  value (variance of the sector effects by marginal likelihood on a grid fixed in the config).
- The forecast is the identity at r = b̂·y. b = 0 **is** `rest` and b = 1 **is** `carried`: both mechanical
  rules are special cases, so the candidate can only earn its place by knowing b better than "0" and "1".
- **No fallback.** Where b cannot be fitted yet (no earlier company-year with a known outcome at that point)
  the candidate makes no forecast, the reason is `not_fitted`, and the cohort is not scored. A simulation
  showed why (section 9): errors made under a stand-in rule stay in the candidate's own error pool and
  distort its ranges for good.

Why it might help: growth within a year is persistent but not perfectly, so the truth should lie between
the two rules, and one number estimated from hundreds of company-years is cheap. Why it might not: b may
move from year to year more than seven cohorts can pin down (a shock in the second half makes every value of
b wrong in the same direction); and near b = 1 for revenue there is nothing to gain over `carried`.

**Exploratory entries** (reported with intervals, never called "better"): `bayes` (round 1's pooled
Student-t forecast as a prior on the year's change, updated with y: does the annual prior add anything to
the carry?); `share-pool` (a company's seasonal share shrunk to its sector's: does pooling help a company
with two to five years of shares?); `qreg` (quantiles of r linear in y: should the range widen after a large
change?); every entry's native range; `carry` with the all-company b only.

**The range layer (the same for every entry).** As in round 1 with A1 to A3: an entry's middle is its point
forecast; its other quantiles are the point plus the empirical quantiles of that entry's own past errors **at
the same information point and target**, pooled over companies, from forecasts actually made earlier whose
truth had been filed by D; order statistics ⌈(n+1)q⌉ above the middle and ⌊(n+1)q⌋ below; at least 20
errors, else no range and no score. H1 pools both regimes.

**Coherence floor (revenue only).** After a report, full-year revenue cannot be below what is already
reported unless a later quarter is negative. For a company with no negative single-quarter revenue in its
history as known at D, every quantile of every entry that uses an in-year report (`rest`, `carried`,
`share`, the candidate, the exploratory entries) is raised to the reported year-to-date figure where it
lies below it, by the same function that writes the published forecast. `rw` and `start` are not floored:
they are the rules as a reader without the report would state them. Profit has no floor: a later quarter
can lose money.

Known weakness of the layer, from round 1's result and stated in advance: it assumes this year's errors
look like earlier years'. They did not in the pandemic year, and round 1's ranges held 69 to 72% where they
were built for 80%. The same is expected here (section 7, N3).

## 6. Scores, uncertainty, the decision rule, and what ships

**Scores.** Per cell (company-year × point × target × entry): CRPS as twice the mean pinball loss over the
19 quantiles 0.05 … 0.95 (primary; proper for a distribution); absolute error of the middle; interval score
of the 80% range; whether the 50%, 80% and 90% ranges held. **Skill** = 1 − mean CRPS of the entry ÷ mean
CRPS of `rest`, on the scored set of that target and point.

**Scored set.** One set of company-years per target and point, on which **every** entry has a forecast and
a range. A cohort with fewer than 20 scored cells at a target and point is left out (round 1's A8).

**Dependence, and how each kind is treated.** The cells are not independent in three ways.

1. *Companies within a year share the year.* A t interval over **cohort means** of the paired CRPS
   difference (baseline − candidate), one number per cohort, E − 1 degrees of freedom. This is the binding
   interval, as in round 1. A percentile interval that resamples **whole companies** (2,000 times, each
   company with all its years) is required as well; alone it is known to be too narrow.
2. *Information points within a company-year share the year's outcome*: the same truth is scored four
   times and the errors at Q1, H1 and Q3 of one company-year are strongly correlated. **A confirmatory
   comparison is therefore made at one point at a time, where each company-year appears once.** Rows of
   different points are never pooled as if they were separate observations. Any statement that puts two
   points side by side (how much narrower, how much better) is computed **within the company-year first**
   (the difference between its two cells), on the company-years that have both points, and only then
   averaged by cohort; its n is printed. Any figure that summarises "the year" averages within the
   company-year first.
3. *Years are not independent of each other*, and the error pools carry one year's shock into later ranges.
   Not removable with this many cohorts. Section 9 measures what it does to the interval.

**"Better" (KEPT) at a point**, for one target, requires against **each** of the five baselines of section 4:

1. *Years.* The t interval over cohort means lies above zero. Needs E ≥ 4 scored cohorts at that point;
   with fewer the verdict is **"too few years to judge"**, whatever the numbers say.
2. *Companies.* The 95% company-bootstrap interval lies above zero.

Requiring all five is an intersection–union test and needs no correction across baselines. "Worse" is the
mirror image against `rest` alone. Anything else is **"no clear difference"**. Beside every verdict Part II
prints the per-cohort wins, the realised spread s of the cohort means, the smallest edge the year test would
have found 8 times in 10, (t₀.₉₇₅ + t₀.₈₀)·s ÷ √E, and the same comparison **without the cohorts of fiscal
years 2019, 2020 and 2021** (the pandemic's arrival, year and rebound). If leaving them out changes a
verdict, both are printed and neither is headline. For information only, an exact sign-flip test over the
cohort means is printed too; with E cohorts its smallest two-sided p-value is 2 ÷ 2ᴱ, so with five or fewer
it cannot reach 0.05 and decides nothing.

**Multiple comparisons.** Six comparisons could be called confirmatory (two targets × three in-year
points). They are organised so that no correction is spent where it buys nothing:

- **Within a target: H1 first, as a gate.** H1 is the only in-year point that exists in both regimes and so
  has the most cohorts. If `carry` is not KEPT at H1, Q1 and Q3 are reported with intervals and **no
  verdict**. If it is KEPT, Q1 and Q3 are tested **together under Holm** at the level the target holds (the
  smaller of their two p-values against half that level, then the other against the whole of it). A gate
  followed by Holm controls the error rate of the three without an order between Q1 and Q3 having to be
  chosen; section 9 shows that no order is better in every assumed world.
- **Across the two targets: Holm.** The H1 p-values of the two targets (each the largest of its five) are
  ordered; the smaller is compared with 0.025, the other with 0.05. A target's later points inherit the
  level at which its H1 passed.

So the most that this study can announce is six "better"; the least, and the expected, is none.

**The estimate of the carry (Q-d).** Not a test of a method: an estimate. For each target and point, b is
fitted without intercept on every scored company-year (figures as first reported), once for all cohorts
together and once per cohort; the interval is the t interval over the per-cohort estimates. Reported with
the all-cohort estimate, the per-cohort values and the value without fiscal years 2019 to 2021.

**What ships, per target and point.**

- If `carry` is KEPT at a point, it ships at that point, with the common range layer.
- Otherwise **the stopping rule applies: `rest` ships** (reported so far, plus what the rest of last year
  brought). It is fixed now for both targets and all three in-year points. There is no chooser. If the data
  then show that another simple rule did better, that is reported with its interval as a proposal for the
  next registration, and `rest` ships all the same.
- At the start point nothing new ships: the page repeats round 1's shipped figure from round 1's artefact.
- **A range is shown at a point** only if the shipped entry's 80% range held between 70% and 90% of the
  scored outcomes at that target and point, over at least 4 cohorts and 100 cells. Otherwise the page shows
  the middle, the counts, and no range. Where not even the counts exist (too few cohorts), the page may
  print the mechanical middle under the words that it is addition and not a tested forecast.
- A sector's own record is printed only from 20 cells over 4 cohorts, and never decides anything.
- **A forecast is never shown from synthetic data**, and a synthetic result is never a finding about a
  real company.

If nothing is KEPT, what ships is: the in-year panel with "as known on the day" for every figure, the
mechanical rule with a measured record at each point, the estimate of the carry with its interval, and this
paper with the negative result. A model that did not earn its place does not ship.

## 7. Hypotheses, registered with the direction I expect

| | Hypothesis | I expect | Refuted if |
|---|---|---|---|
| **N1-R** | `carry` forecasts full-year revenue better than all five baselines at H1 (then, if so, at Q1 and Q3) | Ahead of `rest` clearly and of `carried` by a few percent of CRPS at H1 and Q1, level with `carried` at Q3. **Verdict expected at H1: no clear difference**, because the edge over the nearer mechanical rule is small and the pandemic cohorts make the cohort means wide. `rest` ships | `carry` is KEPT at H1, or is "worse" than `rest` |
| **N1-P** | The same for operating profit | Ahead of `carried` and `share` clearly, of `rest` narrowly. **Verdict expected: no clear difference.** `rest` ships | KEPT at H1, or "worse" |
| **N2** | The carry lies strictly between the two mechanical rules | Revenue: b between 0.3 and 0.9 at every point, nearer 1 later in the year. Profit: b between 0 and 0.6 at every point (profit changes are more often one-offs) | The interval over cohorts for b lies wholly outside the stated band at a point. b ≤ 0 or b ≥ 1 on the all-cohort estimate would mean one mechanical rule is simply right |
| **N3** | The 80% ranges of the shipped rule hold 70% to 90% of outcomes at each in-year point | Inside the band but **below 80% at every point** (68 to 80%), with single cohorts under 50%: the third-quarter forecasts of fiscal 2019 (made weeks before the pandemic reached the last quarter) and the first-quarter forecasts of fiscal 2020 and 2021 | Coverage outside 70–90% at a point (then no range is shown there) |
| N4 (expl.) | The error left at Q3 is a larger share of the start-of-year error for profit than for revenue | `rest`'s CRPS at Q3 as a share of `rw`'s at the start, on company-years with both: revenue under 25%, profit over 35% (the last quarter holds the year-end write-downs) | The profit share is not larger than the revenue share |
| N5 (expl.) | No exploratory entry is ahead of `carry` on both intervals; native ranges do no worse than the common layer | Differences inside the noise; round 1's finding that a native range held better than the common layer repeats in direction | An exploratory entry ahead of `carry` on both intervals at H1 (a finding to replicate, not a method to ship) |
| N6 (expl.) | No verdict changes when fiscal years 2019 to 2021 are left out | As stated; the estimates of b move by less than 0.2 | A verdict flips (both printed, neither headline) |

If my expectations hold, the result is: the carry is a real, measurable quantity between 0 and 1; knowing it
does not pay enough to be shown against arithmetic in this many years; the ranges run a little narrow; and
the mechanical rule ships with its record. That would be a result, and it is what would ship.

## 8. The benchmark this study does not have: the company's own forecast

Listed companies in Japan publish their own forecast of the full year's revenue and profits with their
earnings summary, at the start of the year, and revise it during the year. (From general knowledge of the
exchange's disclosure practice; this project holds none of these documents and has verified no detail of
the rules.) That forecast is made by people who see the order book, and it is public **before every one of
our information points**. It is the benchmark a referee would ask for first. It is not in EDINET's
statutory filings and not in our data.

What its absence does to each claim:

| Claim | With guidance missing it means only this |
|---|---|
| `carry` is "better" at a point (N1) | Better **among forecasts built from statutory filings alone**. Nothing follows about whether it adds anything to what the company has already said. Our untested expectation is that the company's forecast would beat every entry here, most of all early in the year |
| "From point k on, skill can be shown" (Q-b) | Earliness among the same filing-only forecasts. The company's forecast exists before the start point |
| The size of the carry (N2) | Unaffected: it describes how reported years unfold |
| The ranges hold x% (N3) | Unaffected as a statement about these ranges. Whether a company's own forecast with a range around it would be narrower at the same coverage is unknown |
| "No clear difference" | A statement about models against arithmetic. It says nothing about models against guidance |
| Any page showing a nowcast | The figure is the project's arithmetic on filed reports. It is not the company's forecast, has not been compared with it, and does not stand for it |

**Rule for every page, README and file of this project:** no sentence may say or imply that a nowcast
beats, matches, confirms, corrects or stands for what the company itself forecasts. Wherever a nowcast range
is shown, this sentence stands directly under it, not in a footer:

> Worked out from the company's statutory filings only. The company publishes its own full-year forecast;
> it is not in our data, this range has not been compared with it and does not stand for it.

> 法定開示書類（有価証券報告書・四半期報告書・半期報告書）の数値だけから計算したものです。会社が公表している通期業績予想は本データに含まれておらず、この幅はそれと比較したものでも、それに代わるものでもありません。

(The Japanese sentence has not been read by a native reader; that limit is stated wherever round 1 states it.)

If guidance is ever added, the registered comparison is fixed now so that it cannot be shaped by the
result: the company's latest forecast published on or before D becomes a sixth baseline at every point, the
decision rule of section 6 is unchanged, and the expected verdict is that nothing here beats it.

## 9. What can the panel detect? (power, before data)

**The panel's shape, from the pipeline's probe** (EDINET's own lists for the 136 companies over ten years:
counts of documents by type, period and filing date; no reported value was read). Quarterly reports are
still served for the whole window: 2,951 of them, the oldest filed in December 2016, and 406 half-year
reports from 2024 on. About 130 companies hold all three quarterly reports in each of **seven cohorts**
(fiscal years ending 2018 to 2024); the next two cohorts hold a first-half report only, and their annual
reports are filed; the cohort after that is in progress. So, by the rules of this protocol:

| Point | Cohorts with reports and a filed outcome | Scored for rules that need no fit | **Scored for the confirmatory comparison** |
|---|---:|---:|---:|
| Q1 | 7 | 6 | **5** |
| H1 | 9 | 8 | **7** |
| Q3 | 7 | 6 | **5** |

(The candidate needs one earlier cohort to fit b, and every entry one earlier cohort of its own errors
before it has a range; every entry must have a range for a cell to be scored.) Every point clears the
minimum of 4. For operating profit about 90 companies are scored in the early cohorts (section 2).

**Power of the full rule** on that shape: `python nowcast/analysis/power.py --companies 130 --quarterly 7
--half 2 --reps 300`, and the same with 90 companies; output in `nowcast/analysis/power.out`. The simulation
has four baselines (`start` is `rw` there). All parameters are assumptions; "persistence" is how much of a
company's quarterly growth survives into the next quarter, and the carry b follows from it. With 300
simulated studies a share of 50% carries about ±6 points of noise.

| Assumed world | b at Q1 / H1 / Q3 | True edge over the **nearer** mechanical rule (share of its CRPS), Q1 / H1 / Q3 | "Better" at H1 by the full rule, at 5% / at 2.5% | … and then also at Q1 / at Q3 | Year interval held the truth |
|---|---|---|---|---|---|
| Growth has no memory (the carry is a company's mean growth only) | 0.08 / 0.16 / 0.21 | none | 1% / 1% | 0% / 0% | 94 to 96% |
| Low persistence (0.3) | 0.24 / 0.35 / 0.44 | 3% / 5% / 4% | 24% / 12% | 5% / 6% | 88 to 90% |
| **Middle persistence (0.6)** | 0.48 / 0.60 / 0.68 | 17% / 9% / 4% | **69% / 53%** | 30% / 26% | 86 to 89% |
| High persistence (0.85) | 0.74 / 0.81 / 0.86 | 8% / 4% / 2% | 73% / 66% | 58% / 29% | 86 to 88% |
| The carry is exactly 1 | 1.00 | none | 0% / 0% | 0% / 0% | 88 to 91% |
| Middle, shared shocks correlated 0.5 from year to year | 0.47 / 0.59 / 0.67 | 17% / 10% / 4% | 86% / 75% | 44% / 38% | 83 to 85% |
| **Middle, with a shock all companies share in the second half of one year in five** | 0.48 / 0.59 / 0.74 | 13% / 5% / none | **27% / 18%** | 9% / 8% | 74 to 87%; **wholly above the truth in 12 to 25% of studies** |
| Profit, middle persistence (130 companies; 90 gives the same within noise) | 0.36 / 0.48 / 0.58 | 11% / 14% / 12% | 71% / 54% | 22% / 31% | 78 to 85% |
| Profit, no memory | 0.00 | none | 0% / 0% | 0% / 0% | 85 to 92% |

Read it like this:

- **The study is feasible, and only just where it matters.** If the carry sits in the middle and years
  are ordinary, a real edge of about a tenth of the mechanical rules' error is found at H1 two times in
  three, and then at Q1 or Q3 one time in three or four. **In the world that most resembles the window we
  have, with a shared break in mid-year, the same edge is found about one time in four.** If persistence is
  low, the edge is 5% and is found one time in four or eight. A verdict of "no clear difference" will
  therefore **not** mean that the carry is not worth knowing; Part II must lean on the intervals, the
  estimate of b and the smallest detectable edge, as round 1 did.
- **False "better" where the candidate has no edge:** 0 to 1% of studies, in every world without one.
- **The candidate must not fall back to a mechanical rule under its own name.** In an earlier run with
  such a fallback in the candidate's first cohort, in the world where the carry is exactly 1 the candidate
  scored about three times worse than `carried`, which it equals, because the stand-in's errors stayed in its
  error pool; with high persistence the full rule found the edge at H1 in 18% of studies against 74%. Hence
  "no fallback" in section 5, at the cost of one scored cohort.
- **No order between Q1 and Q3 is better everywhere.** Testing Q1 before Q3 found an edge at Q1 in 65% of
  studies under high persistence, against 29% the other way round; for profit, Q3 before Q1 found Q3 in 47%
  against 25%. Hence the gate at H1 and Holm for the two (section 6), which loses a few points against the
  luckier order and never depends on a guess.
- **The year interval is not exact.** Built to hold the true mean difference 95% of the time, it held it in
  74 to 96% of studies (71% at worst with 90 companies). Without rare shocks its misses were mostly on the
  cautious side: the interval lay wholly above the truth in 0 to 7% of studies for revenue and in up to 11%
  for profit. **With a shock that all companies
  share and that arrives in the second half of one year in five, the interval lay wholly above the truth in
  12 to 25% of studies**: a sample of five to seven years that happens to hold no such year, or one, is
  honest about years like its own and says little about the long run. The window of this study holds at
  least one such year. This is the most important limit of every interval in Part II.
- **More companies would not help** (90 against 130 changes little beyond noise). Years would, and the
  quarterly regime has ended: there will be no eighth cohort of Q1 and Q3 reports. H1 gains one cohort a
  year.

The simulated world is simpler than the real one: normal shocks, one b for all companies and years, no
mergers. Real data make detection harder, not easier.

## 10. Limits known in advance

- **Survivorship.** The universe was chosen in 2026 from companies listed in 2026 (round 1, section 9).
  Failed and acquired companies are absent with all their years. In-year this bites in a specific way: a
  company in trouble files late, or files a report that is later amended, or stops filing. A point that
  does not exist is not scored, so **the hardest in-year forecasts are under-represented at every point**,
  and every range is too narrow for "a listed company" in general. Part II counts, per cohort and point,
  reports filed more than 45 days after the period's end and reports never filed.
- **The pandemic sits in the middle of the window.** Fiscal 2019's last quarter, all of fiscal 2020 and the
  rebound in fiscal 2021 are three of at most seven or so cohorts. In fiscal 2020 the first-quarter change
  was the largest of the year and did not carry (b far below its usual value); in fiscal 2021 the base was
  the collapse. Every estimate of b and every range is shaped by those years. They are kept (a forecast
  faces what happens), every verdict is printed with and without them, and no statement about "a normal
  year" is made from the without row alone.
- **The regime changed.** Section 3. Q1 and Q3 are history; H1 pools two kinds of report. The half-year
  report of a listed company may be less detailed than the quarterly report it replaced; if operating income
  is missing from it for some filers, target P loses those company-years at H1 and Part II says how many.
- **Changed year ends and short years.** Excluded by the documents' own dates (section 2, rule 1). The three
  nine-month years that stand in round 1's annual history as full years (Japan Tobacco and Otsuka 2014, Kao
  2012) lie before any in-year report this panel can hold; they can reach this study only through `start`
  (round 1's rule, used as it shipped) and through the annual prior of the exploratory `bayes`. Neither is
  repaired here; Part II counts the cells they touch.
- **Filing day, not publication day** (section 3): every point is later than the market's knowledge.
- **Accounting definitions move** (section 2, rule 2), and a comparative column can hide a restatement that
  the flag's 1% threshold does not catch.
- **Sectors are today's labels**, and a sector's b rests on a handful of companies.
- **Few years**, of which several are unusual. No method changes that. Section 9.
- **One country, large and consumer-facing companies, 2017 to 2026 at most.**

## 11. Reproduction and reporting

- One command (`python -m nowcast.study`) reproduces every table and figure of Part II from committed
  files, byte for byte; the output stores the hashes of the in-year panel, the annual panel, this file's
  Part I and the constants.
- The package writes one row per company-year × point × target × entry (19 quantiles, truth, dates, the
  fitted b, the number of errors behind the range, the reason where there is no forecast), so that every
  number can be recomputed by someone else.
- **Before any number is written into Part II it is recomputed from that table by code that shares nothing
  with the package** (`nowcast/analysis/`), and the count of agreeing numbers is reported.
- Everything is reported: every entry, both targets, every point, with n forecasts, n companies, n cohorts
  and both intervals. Negative results get the same space and the same place as positive ones.
- The real panel is frozen and the protocol landed **before** anyone scores a real outcome. Counts and gaps
  may be reported before that; values of outcomes may not be compared with forecasts.
- The study is run once. A second run for any reason is a deviation, and both results are printed.

---

# Part I-A. Clarifications from review (agreed before any real in-year value was read)

The pipeline's author (DATA) reviewed Part I on 24 December 2026 at the commit that registered it, when the
real in-year panel did not exist: only EDINET's lists had been counted and the names of elements in 29
reports looked at. Part I is left as registered; where a line below differs from it, the line below holds.
None was prompted by a result.

| # | Part I said | Agreed instead | Why |
|---|---|---|---|
| A1 | §2: statements on both sides where the in-year report carries statement figures, otherwise the summary table | The branch is chosen **per company-year and point**: statements if the in-year report at that point has the statement figure for the target, otherwise the summary table; the truth is read under the same branch. Where a company-year's two truths (table and statement) differ by more than 0.1%, it carries the flag `two_truths` and is left out of every statement that compares two points | An IFRS filer's first-quarter report can have the table only and its third-quarter report the statements; two points of one year must not be compared against two different outcomes without saying so |
| A2 | §2: last year's full year "from the annual report of t−1" | As known on D from year t−1's own documents: the annual report or its latest amendment filed by D. **The truth stays the first annual report** | An amendment is public; using a figure the company has withdrawn would be a choice to be wrong |
| A3 | §2 rule 1: twelve months by the documents' own dates | For the first cohort of the window the length of year t−1 comes from the in-year report's own statement of the previous fiscal year's dates | No earlier report is held |
| A4 | §2 rule 2: another accounting standard | Another accounting standard **or another scope** (a company that starts or stops presenting consolidated accounts). One more counted reason | The same break in definition |
| A5 | §3: the day of the original document | Where the original of a report is not held, the point is not dated by its amendment: it is dropped (`original_not_held`) and listed | An amendment's day is not the day the figures became known |
| A6 | §5 floor: "no negative single-quarter revenue in its history" | That history is built from each year's own documents only; a three-month figure obtained as the difference of a restated and an unrestated cumulative figure is ignored | Such a difference can be negative without any quarter having been |
| A7 | §3: Q1 and Q3 exist only for company-years with quarterly reports | They exist where a first-quarter or third-quarter **report** exists, by document. In the year of the change some companies filed a first-quarter report and then a half-year report. The "regime" printed beside an H1 number is the type of that H1 document. Half-year reports come on two forms (the quarterly form in 2024–25, then one of their own); both are read, and the form is never used to decide anything | From the probe's counts |
| A8 | §2: operating profit missing for IFRS filers before about 2022 | Also for US-GAAP filers that do not print it in their summary table, and the year in which IFRS detail begins differs by company. Part II prints the matrix (company × cohort: operating profit available at Q1, H1, Q3). The constant-set rule is unchanged | Sharper than Part I's wording |
| A9 | §3: the parser is frozen with the panel | The freeze covers, by hash stored in the run's output, the panel **and** the pipeline's code that makes it (`pipeline/inyear.py`, `panel.py`, `parse.py`, `history.py`, `archive.py`, `elements.yaml`) | A silent edit that reproduces today's panel could change tomorrow's |
| A10 | Part H, H2: `median6`, the median of the last six complete months | The start-of-month rule is **the shipped next-month forecast made at the end of the month before, held through the month** (it knows the bills; it ignores the rows so far). H5 and H6 read "`last`, `pace`" as before; this entry is reported beside them | Proposed by the package's author before anything was run; it is the harder and the truer "start of month" |

**Added the same day after the protocol's author had used the package's output on the synthetic panel**
(`nowcast/analysis/check.py`, which shares no code with the package, rebuilt every point forecast of the
simple rules and of the candidate and 14,207 ranges from the synthetic fold table: none differed). Still
before any real in-year value existed.

| # | Part I said | Agreed instead | Why |
|---|---|---|---|
| A11 | §4: `start` is round 1's shipped rule for the company-year | Where round 1's rule made no forecast for the company-year (fewer than three usable past observations), `start` gives the `rw` forecast, is scored under its own name and counted. **It never removes a cell.** The rule "no fallback" (§5) is for the candidate only | Round 1 could forecast margins only from fiscal 2019. Dropping every earlier company-year for the sake of a baseline that is far behind would have left operating profit with three scored cohorts at Q1 and Q3, below the minimum of four, for no reason of substance. Round 1's own precedent: a rule without a number is scored as "no change" under its name |
| A12 | §6: one scored set on which **every** entry has a forecast and a range | The scored set is defined by the entries a verdict rests on: the five baselines and the candidate (at the start: `rw` and `start`). An exploratory entry is scored where it has a range; every figure for it is on that subset, against `rest` on the same subset, with its n | An exploratory entry that needs more history must not shrink the set the confirmatory comparison is made on |
| A13 | §5: for profit, y and r are scaled by S, last year's revenue as at the start point | The package scales them by last year's revenue as known on D. The forecast is the same number either way (the scale cancels: of the yen change so far, b × (1 − s) ÷ s carries); only the weight of a restated company-year in the fit of b moves, by the size of its restatement. Accepted as implemented | No effect on any forecast |
| A14 | §5: how b is fitted is the package's choice, fixed in the config | Recorded here so that it is in the paper: least squares without intercept, a sector's b shrunk to the all-company b, a training row whose y or r lies more than 8 pooled median absolute deviations out is pulled in to that distance, and a point is fitted only from 30 completed company-years. Part II reports how many rows were pulled in | A choice made before data, visible to the reader |

---

# Part I-B. Clarifications from the package author's review (24 December 2026, before any real in-year value was read)

The package's author (FORECASTER) reviewed Part I and I-A at the commit that landed them. The real in-year
panel still did not exist. Where a line below differs from Part I, the line below holds.

| # | Part I said | Agreed instead | Why |
|---|---|---|---|
| B1 | §4, notation: R′ = F′ − "year-to-date of t−1 in t−1's own documents" | R′ = F′ − Y′, with Y′ **the comparative column of year t's report**, as §2 says. §4's notation line was left over from an earlier draft | §2 is the rule; the two lines contradicted each other |
| B2 | §1 Q-d and §7 N2 call b "how much of the change so far carries" | b is fitted **without intercept**, so growth that every company has every year counts as carry: in a made-up world with 3% growth a year and no other link between the two parts of a year, b at H1 is about 0.33, and 0.00 without the growth (the package's tests hold both). That is right for the forecasting question, because the two mechanical rules have no intercept either. The registered b and N2's bands stand as registered. **Part II also prints, beside every b, the slope of r on y with an intercept, and the intercept** (exploratory, called "carry about the average change") | Found by the package's author. A referee would ask which of the two a "carry of 0.6" is |
| B3 | §6: "the t interval lies above zero", then Holm compares p-values with 0.025 and 0.05 | The decision compares the year test's **p-value** with the level Holm gives (across targets at the gate: 0.025, then 0.05; then Q1 and Q3 at half and the whole of the level the target held), **and** requires the 95% company interval above zero against every baseline. A point where the candidate is behind any baseline has p = 1. The interval printed is always the 95% one | The two wordings differ only when p lies between the Holm level and 0.05; the p-value reading is the stricter and is the one meant |
| B4 | §5: "no fallback" for the candidate | The same holds for every exploratory entry that needs a fit (`bayes`, `qreg`, `share-pool`): no forecast under its name until it can be fitted. Years left out by date (§2 rule 2) are not training rows either. The sector spread of b is chosen by restricted likelihood on the grid in the config | Consistency |
| B5 | §4: `carried` and `share` for profit | As built: `carried` = profit to date ÷ last year's progress rate (the comparative column ÷ last year's full-year profit); `share` = profit to date ÷ the mean of the company's past progress rates; the guard of §4 as registered. For revenue, `share` with no past share on file equals `carried` and is counted as such | Exactness |
| B6 | §4 and A11: `start` | `start`'s middle is the point of round 1's shipped rule **read from round 1's frozen fold table** and turned into a level with last year's figure; where that table holds no forecast for the company-year it is `rw` (A11), and those are the same cells. Its **range** is this study's layer (errors of the level against the truth of §2), so it is close to but not the same as the range round 1 published for the same forecast. A page must not print two different start-of-year ranges without saying which is which, and must label a `start` that is in fact "no change" | Asked by the planner (drift between two rulings) and by the package's author |
| B7 | §6: robustness | The sensitivity rows printed for `carry` against `rest` at each point, never as a verdict: without fiscal 2019 to 2021; without restated comparatives; the constant set of companies; with the years left out by date; without the largest 1% of outcomes; at H1 by type of report. Tables across points leave out `two_truths` company-years (A1) and use only company-years scored at every point compared | The full list, fixed before data |
| B8 | Part H, H1: "the ledger is cut at the end of day d" | Two facts of the shipped engine: it gives a month-in-progress figure only while the last row's day is more than two days before the month's end, and its "day" is the day of the last row on or before d. The study cuts by rows dated on or before d and passes the ledger as it is. H5 and H6 are judged on the households for which the engine gives a figure at that day, **every entry on the same households**; the number without a figure is reported per day, and if it exceeds one household in ten at any day the bar is not met at that day | So that nobody is surprised by a count, and a rule cannot pass by not answering |

---

# Part I-C. Decisions on the real panel's coverage (24 December 2026, before the panel was frozen and before any outcome was read)

Made on counts of documents only.

**C1. Reports listed without a securities code.** The fetch found the in-year reports by securities code:
3,421 documents. A second probe by filer found 38 more that EDINET lists with no securities code: 25 of
Tokyo Metro (every quarterly report before it was listed in October 2024), 12 of FamilyMart, 1 of Kyushu
Electric. The same probe found that **round 1's annual panel lacks 12 annual reports and one amendment** for
the same reason (Tokyo Metro's eight years before listing; four of FamilyMart's). Decision: the 38 in-year
reports are fetched, so the in-year panel is complete against EDINET's lists by filer; **the annual panel
stays exactly as round 1 froze it.** Company-years whose annual report, or whose previous year's annual
report, that panel does not hold fall out by the rules already registered (§2 rule 4; no truth), and are
counted and named in Part II. A new annual panel that includes them is an item for the next registration,
not for this run: the registered run and Part R both stand on round 1's frozen files, and round 1's
start-of-year forecasts do not exist for those years in any case.

**C2. What the freeze is.** The files are as EDINET served them on 24 December 2026, not as on each filing
day. EDINET's lists show that 20 of the in-year documents were listed again later (a notice that listing
information was edited); for all 20 the day used is the first listing. Whether a document's content was
ever replaced in place cannot be seen from outside. Round 1 had the same limit without naming it.

**C3. Faults of the reader found before the freeze** (by the pipeline's own consistency checks on reported
values: order of cumulative figures, printed quarters against differences, comparatives against originals;
no forecast and no outcome was involved): a moved year end had marked the last regular year as irregular;
one report tagged nine months of sales as a quarter; one company's statement shows sales in two lines that
the annual statement tags as their sum; two companies' first-quarter reports in a changed year still name
the old year end. All four were corrected with a test before the freeze, and the freeze records the hashes
of the code that makes the panel (A9). Listed here because Part I's "frozen before any outcome is scored"
was kept, and because a reader should know the parser met real files and changed.

---

# Part R. The FY2026 confirmation test (registered 24 December 2026; to be run in July 2027)

Round 1 ended with an unexpected observation: the pooled model with its **own** Student-t range
(`pool+native`) held 84% and 89% where the shared layer held 69 to 72%, and scored best of twelve entries.
It was one of twelve looked at, in the years it would be praised for. Round 1's section 9 proposed to test
it on the one cohort nobody has seen. This part is that registration. **Nothing has been computed for it**:
for this text, rows and filing dates were counted in the frozen output; no outcome value was read.

**R1. The forecasts under test already exist and are frozen.** They are rows of
`tokyo-comps/lab/out/real/folds.csv.gz`, SHA-256
`8aa9b32fd0ae4a1587dc894695d0c5e5c32cded8f4e21f68cd08fce1736d3af4` (round 1's registered run), with
`target_cohort` = 2026, `h` = 1, `status` = ok, `target` G (revenue growth) or M (operating margin), and
`method` one of `pool+native`, `rw`, `simple`, `pool`. Their quantiles q05 … q95 are in that file and are
used as they stand. No forecast is recomputed. Counts: 133 company forecasts for G and 126 for M, made on
the days the FY2025 annual reports were filed (23 July 2025 to 27 July 2026).

**R2. Two sets.** In that frozen file 11 of those forecasts, for G and for M alike, already carry an outcome
(annual reports filed between 21 July and 21 December 2026, fiscal years ending April to September 2026).
They were not scored by round 1, and were not looked at for this registration, but they sit in a committed
file. So:

- the **confirmatory set** is the forecasts whose outcome is absent from the frozen file: 122 for G and 115
  for M at most, fewer if an outcome does not arrive or is not comparable;
- the 11 are reported separately, and the whole cohort beside both.

**R3. Outcomes.** Exactly round 1's definitions ([`RESEARCH.md`](RESEARCH.md) section 2 with A5, A13 to
A16): G = log(revenue of the FY2026 year ÷ revenue of the year before), both from the first annual report
for the FY2026 year; M = operating income ÷ revenue of that year from that report's statements; the same
rules for pairs that are not comparable. The outcome reader is checked first on cohorts up to 2025: it must
reproduce the `truth` column of the frozen file for every scored row of those cohorts (tolerance 1e-6); if
it does not, the test is not run until it does, and the cause is listed as a deviation.

**R4. When.** Once, on a panel fetched between 1 and 31 July 2027 (fiscal years of cohort 2026 end by
31 March 2027 and their reports are due by the end of June). An outcome not filed by the fetch day counts as
"no report" and is not scored. There is no second run; later arrivals are reported in a later note without
changing the verdict.

**R5. Scores.** As round 1 (`lab/scores.py` at the commit of the frozen run): CRPS over the 19 quantiles;
the 80% range is q10 to q90, bounds included.

**R6. The two predictions, as round 1 wrote them, on the confirmatory set:**

- **(a)** the 80% range of `pool+native` holds between 70% and 90% of outcomes, for G and for M;
- **(b)** the mean CRPS of `pool+native` is lower than the mean CRPS of `rw` with the shared layer, on the
  same forecasts, for G and for M.

**R7. Verdict.** "The native range has earned a registered confirmatory test of its own" if and only if (a)
and (b) hold for both targets. Otherwise it has not, and Part II of this file (or a note under this part)
says which of the four conditions failed and by how much. The four results are printed whatever they are.

**R8. What this test can and cannot carry, written before it is run.**

- It is **one cohort**. No interval over years exists for one year, and an interval over companies is known
  to be too narrow because all companies share the year (round 1: such an interval held the truth 6 times in
  10). A company-bootstrap interval is printed for (b) and labelled as too narrow.
- **A pass is weak evidence.** If the two ranges were equally good, (b) alone would hold for one target
  about half the time and for both between a quarter and a half of the time (the targets share companies and
  the year). And one year's coverage says little about calibration: under round 1's shared layer only 2 of
  the 8 yearly G(1) coverages lay between 70% and 90% (they ran from 35% to 93%).
- **A failure is weak evidence too**, for the same reason: a range that is right on average can hold 93% in
  a calm year and fail (a) from above.
- Therefore the only consequence of a pass is the one registered: the native range becomes the primary
  candidate of a later registered study over several new cohorts. **No sentence may say, from this test,
  that the native range "is better" or "is calibrated".** What may be written is what happened: in FY2026,
  a year used for nothing else, the range held x of n and scored y against z.
- Readings fixed now: (a) failed from above (over 90%) = "too wide in the year tested"; from below = "too
  narrow in the year tested"; (b) failed = "did not score better than no change in the year tested".

**R9. "No change" becomes the fixed simple rule.** From this registration on, `rw` with the shared layer is
the simple rule that comparisons are made against and that would ship from a future registered run. Round
1's nested chooser (`simple`) is reported beside it for FY2026 with one registered prediction: **the chooser
does not score better than `rw`** (mean CRPS of `simple` ≥ mean CRPS of `rw`, for G and for M, on the
confirmatory set); refuted if it is lower for both. What the live page shows for the start of the year
remains round 1's shipped figure until the owner decides otherwise: changing a published forecast is the
owner's decision, not a side effect of a registration.

**R10. Exploratory, reported and nothing more:** the two-year-ahead forecasts for cohort 2026 (made from
the FY2024 reports); `pool` with the shared layer; operating profit P (it has no native range); coverage at
50% and 90%; the 11 early outcomes.

**R11. How it is run.** `python nowcast/analysis/fy2026_test.py --facts <annual facts.csv of July 2027>`:
it checks the hash of the frozen file, refuses to read any cohort-2026 outcome before 1 July 2027, runs the
check of R3, and prints R6, R7, R9 and R10. The script is committed with this registration or directly
after it and is not changed afterwards except to repair a fault, which is then listed.

**Part R-A. Clarifications (24 December 2026, the day of registration; nothing computed on cohort 2026).**

- *R-A1, to R1.* The SHA-256 given in R1 is that of the **uncompressed** table, as round 1's own
  `lab/out/real/SHA256SUMS` records it (a gzip file's bytes depend on the tool that wrote it). The script
  checks that hash.
- *R-A2, to R3.* The outcome reader is round 1's own function (`lab.facts.truth`), because the registered
  definition of an outcome is that function. Run today on the cohorts before 2026 (`--selfcheck`, which
  asks for no outcome of cohort 2026), it reproduced 1,764 of 1,764 frozen outcomes. The scoring is written
  separately in the script and checked on made-up rows with a known answer (`--selftest`).
- *R-A3, to R4 and R11.* The script reads the panel's own `generated_at` and refuses a panel generated
  outside 1 to 31 July 2027, or any run before 1 July 2027. If the owner must run it later than July 2027,
  `--deviation "reason"` prints the reason at the head of the output; that reason is then listed as a
  deviation. Before 1 July 2027 nothing unlocks it.

---

# Part H. The household parallel: a month in progress (bar registered 24 December 2026)

**Everything in this part is simulation.** There is no real bank statement in the repository; the
households come from Spendscape's own simulator, written by the project that wrote the method. Every
sentence about households says "simulated".

**What is being asked.** Given a household's rows up to day d of a month, what will the month's total
spending be, with a range that narrows as days pass? Spendscape's engine already computes such a figure
(`currentMonth` in `src/engine/forecast.js`: spent so far, plus bills still due, plus the median of what the
last six months spent after their day d), and Spendscape's own bench measured it over mixed days of the month. What
has **not** been measured is the question of this round: at fixed days, against the obvious rules, with the
range judged at each day. The same trivial part applies: late in the month what is already spent is most of
the answer, so "it gets better as the month goes on" is not a finding.

**H1. Design.** Spendscape's simulator (`bench/forecast.mjs`), 1,800 simulated households, the nine kinds
in equal numbers (six everyday, three hard), 4 to 40 complete months of history. For each household the
month after its last complete month is the target, and the ledger is cut at the end of day d for
**d = 5, 10, 15, 20, 25**: the same households and the same month at every d. Truth: that month's total
spending. Unit of every miss: a share of the household's typical month (the median of its complete months,
as in round 1).

**H2. Entries.**

| Id | Forecast of the month's total at day d |
|---|---|
| `last` | last complete month's total |
| `pace` | spent so far × days in the month ÷ d |
| `median6` | the median of the last six complete months (the start-of-month figure, held) |
| `sofar+rest` | spent so far + the median of what the last six months spent after day d (the mechanical rule; bills not treated apart) |
| `shipped` | the engine's `currentMonth` as it ships, numbers unchanged |
| a **nominee** | at most one new method, named by the package's author with every constant fixed, **before the confirmation seed is run**; or none |

**H3. Seeds.** Development: seed 11 (the bench's), as often as needed. Confirmation: **seed 60227**, fixed
here, run **once**, after the nominee (or "none") is posted on the board.

**H4. Uncertainty.** Simulated households are independent of each other, so intervals resample whole
households (2,000 times). The five days of one household are not independent: **each day is judged on its
own**, and any figure across days is computed within the household first. With 1,800 households
significance is cheap, so the bar is practical size.

**H5. The bar for showing a month-in-progress view at all** (the entry shown is `shipped` unless H6
replaces it). All of the following, on the development seed **and** on the confirmation seed:

1. *Beats the two obvious rules, at every one of the five days.* Mean absolute miss on the six everyday
   kinds pooled at least 5% lower (relative) than `last` and than `pace`, each with its 95% interval above
   zero; and on none of the nine kinds worse than the better of those two.
2. *Is not worse than arithmetic.* At no day more than 2% worse (relative) than `sofar+rest` on the everyday
   kinds pooled. (It need not beat it: if it does not, that is said on the page and in the paper, and the
   skill beyond arithmetic is reported as none.)
3. *The range is honest at every day.* The 80% range holds between 75% and 90% of the simulated months at
   each of d = 5, 10, 15, 20, 25, for the everyday kinds pooled and for the hard kinds pooled (ten figures
   per seed). The shares missed below and above are printed for each.
4. *The range narrows, and is coherent.* The median width of the 80% range, as a share of a typical month,
   falls from each day to the next; and the lower end is never below what is already spent.

If 1 to 4 hold on both seeds, the view may ship, showing the record **by day** (the count at the nearest of
the five days) and saying in words how much of the narrowing is simply the days already spent. If any
fails on either seed, **nothing ships**: the result is written up with the same prominence, and the page
is not changed.

**H6. The bar for a nominee to replace the shipped numbers.** In addition to H5 for the nominee itself:
mean absolute miss at least 5% lower (relative) than `shipped` at three or more of the five days with the
interval above zero, at no day more than 2% worse, on no kind more than 2% worse at any day, and an 80%
interval score not worse at any day; on both seeds. Even then Spendscape's existing numbers are frozen by
the contract: a pass is a proposal to the owner with the evidence, and the month-in-progress view ships
with `shipped`.

**H7. Expected.** `shipped` passes 1 and 2 with room (`pace` extrapolates the rent paid on day 1; `last`
ignores everything). 4 holds. **3 is the open one**: the bench found 82.9% (everyday) and 80.4% (hard)
over mixed days, but a figure that is right on average can be too wide late in the month, when little is
left to spend and the prior on the size of a miss still speaks, or too narrow early for the hard kinds. I
expect 3 to hold for the everyday kinds at all five days and to fail for at least one day in the hard
kinds. If so, nothing ships, and that is the result. No nominee is expected to pass H6. Refuted if `shipped`
passes all of H5 on both seeds, or fails 1 or 2.

**H8. What is never claimed.** That any of this holds on a real statement; that a household's month says
anything about a company's year or the other way round. The two studies share a question and a discipline,
not data.

---

# Part II. Results

*Written on 24 December 2026 after the first and only run of the registered study on real data
(`nowcast/out/real`, run on the files of commit 9350033 and the panel frozen at 5c27b4e: in-year panel 946b719c…, round 1's
fold table 8aa9b32f…, constants 243d3ca4… as fixed at c5d1e51 before the panel was built, freeze record
332522ba… with no deviation). The numbers below were recomputed from the fold table by a second program,
`nowcast/analysis/check.py`, which shares no code with the package, and the text was checked against its output;
"Checks" names the few that were taken from the package. All of this was done inside the project: nobody outside it
has reviewed the study (section 9). Company figures are real; household figures are simulation and say so.*

## Abstract

**Question.** Once a company's in-year reports are filed, can its full-year revenue and operating profit be
predicted better than by arithmetic anyone can do on those reports? We used 136 companies listed in Tokyo and
their 3,459 quarterly and half-year reports filed from December 2016 to December 2026. Every forecast was made
on the day its report was filed, from what had been filed by then.

**Answer: it cannot be shown.** The one registered candidate estimates how much of the change seen so far this
year carries into the rest of it. At the half-year point it was not "better" than all five simple rules for
either target. Both registered verdicts are **"no clear difference"**, as expected in advance, and by the
registered order of tests the first- and third-quarter points get no verdict. For revenue the candidate was
clearly ahead of the mechanical rule, "reported so far plus what the rest of last year brought" (24% of its
error at the half year, both intervals above zero), and level with the seasonal-share rule, "reported so far
divided by the company's own usual share of the year" (interval over years from 22% worse to 18% better).

Three things were not expected or are worth knowing:

- **For revenue the hard rule to beat is the seasonal-share rule**, not the one named in advance.
- **About half of the change so far carries into the rest of the year.** For each point of year-to-date change,
  0.43 to 0.64 shows up in the rest of the year for revenue and 0.34 to 0.46 for operating profit, with
  intervals that exclude both 0 and 1.
- **The ranges held too rarely.** Built to hold 8 times in 10, the mechanical rule's ranges held 60% (revenue)
  and 66% (profit) after the first quarter and 68% for revenue after the third, outside the registered band. They
  are shown only after the half-year report (75% and 73%) and, for profit, after the third quarter (70%).

That the forecasts tighten through the year is arithmetic and is reported as such: after the half-year report
the mechanical rule's error is 50% of the start-of-year error for revenue, with 52% of the year still
unreported. What ships is the mechanical rule with its record. **None of this was compared with the forecasts
companies publish themselves, which this project does not hold.** On simulated households the shipped
month-in-progress figure failed the registered bar (it loses to arithmetic late in the month), so nothing was
added to Spendscape.

## 1. Data

| | |
|---|---|
| Companies | 136, as in round 1 |
| In-year reports | 3,459 documents: 2,979 quarterly reports and 84 amendments to them, 388 half-year reports and 8 amendments; every such document of these filers in ten years of EDINET's daily lists, by securities code (3,421) and by filer where the list carries no code (38; Part I-C). None failed, none without data |
| Annual reports | round 1's panel, unchanged: 1,332 reports and their amendments |
| Up to when | Reports filed up to 24 December 2026. The files carry `as_of` 2026-12-25 because it was already the 25th in Japan when they were built |
| Information points with a report | start 1,332; Q1 978; H1 1,339; Q3 1,050 |
| The change of regime, as found | No quarterly report was filed for a quarter starting on or after 1 April 2024. Scored H1 cells from quarterly reports: 577 (revenue), 609 (profit); from half-year reports: 248 and 234 |
| Late reports | Of 2,951 list entries of original quarterly reports found by securities code, 2,877 were filed within 45 days of the quarter's end, 62 within 60, 12 later (the probe's count; one of the 12 is a second listing of a report filed in time) |

What became of the information points (one company-year at one point counted once):

| | Revenue: start | Q1 | H1 | Q3 | Profit: start | Q1 | H1 | Q3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Points with a report | 1,332 | 978 | 1,339 | 1,050 | 1,332 | 978 | 1,339 | 1,050 |
| No forecast: no annual report of the year before on file | 6 | 12 | 19 | 120 | 6 | 12 | 19 | 120 |
| No forecast: the standard or scope changed against last year's annual report | | 14 | 15 | 13 | | 14 | 15 | 13 |
| No forecast: no comparative column (11 reports) or a moved year end seen by the package's reader (8) | | 6 | 6 | 7 | | 6 | 6 | 7 |
| No forecast: a year that is not twelve months | | 3 | 4 | 3 | | 3 | 4 | 3 |
| No forecast: no operating income at the point or last year | | | | | 130 | 111 | 130 | 108 |
| **Forecast made** | 1,326 | 943 | 1,295 | 907 | 1,196 | 832 | 1,165 | 799 |
| Outcome not there yet (the year in progress, the three companies that stopped filing) | 140 | 2 | 125 | | 131 | | 117 | |
| Outcome left out by date (ASBJ 29: 81; IFRS 15: 39 to 43) | 124 | 120 | 120 | 120 | | | | |
| Outcome not comparable | | 2 | 2 | 2 | 7 | 3 | 3 | 3 |
| Not scored: the candidate could not be fitted yet, or a range had fewer than 20 past errors, or a year had fewer than 20 cells | 148 | 231 | 223 | 219 | 127 | 200 | 202 | 196 |
| **Scored** | **914** | **588** | **825** | **566** | **931** | **629** | **843** | **600** |
| Companies / cohorts scored | 136 / 8 | 134 / 6 | 136 / 7 | 134 / 5 | 128 / 8 | 126 / 6 | 128 / 7 | 126 / 5 |

- **Late reports by fiscal year** (first filed more than 45 days after the period's end, of all held; quarterly and
  half-year reports, those found by filer included). Q1, fiscal 2017 to 2024: 1, 1, 3, 9, 5, 8, 0, 3 of 47 to 135 a
  year. H1, fiscal 2017 to 2026: 2, 1, 1, 4, 5, 0, 1, 4, 1, 6 of 131 to 135. Q3, fiscal 2016 to 2024: 2, 3, 4, 1,
  10, 0, 3, 3, 2 of 10 to 135. No report that was due is missing for a company that was still filing
  (`data/inyear/run_report.json`). Which reports give no operating income, by fiscal year, point and standard, is in
  `data/inyear/checks.json`.
- **Cohorts.** H1: fiscal 2019 to 2025. Q3: fiscal 2019 to 2023. Q1: fiscal 2019 to 2024, one more than
  section 9 counted: 43 to 44 companies with a year end other than March filed a first-quarter report for
  fiscal 2024 before the regime ended, enough to make a cohort by the registered minimum of 20.
- **The 120 third-quarter points without a base year** are mostly the first cohort of the window (reports
  filed in early 2017, whose previous annual report predates the archive), and Tokyo Metro's years before
  its listing, whose annual reports round 1's panel does not hold (I-C).
- **Operating profit is not missing at random**, as section 2 said, but less than feared: IFRS filers'
  in-year reports carry it from fiscal 2019 or 2020 for most companies. Scored H1 profit cells by cohort,
  Japanese GAAP / IFRS: 77/24, 83/38, 83/41, 81/42, 81/43, 79/44, 75/50, and one US-GAAP cell in each of the first two years. Seven companies present no
  operating income at all.
- Restated comparatives (more than 1% from the figure first reported) touch 8 to 11 scored cells per point.
  No company-year had two differing truths (A1). Revenue came from the summary table instead of the
  statements at 41 to 66 scored cells per in-year point (133 to 155 of the forecasts made).
- **Six company-years are scored although the accounting standard changed in them.** Shionogi (company-year ending
  March 2020), Kikkoman (March 2021), Lawson (February 2023), Nitori, Round One and Isuzu (March 2025) reported
  the year so far under Japanese GAAP and the full year under IFRS: 21 scored cells (12 of revenue, 9 of profit). Part I says that a year in which the standard changes is not scored; its detailed rule, and the package,
  look only for a change between last year's annual report and this year's in-year report. The largest case is Lawson,
  whose IFRS revenue is not the operating revenue of its earlier reports. Left out of the scores, `carry` saves 23.8%
  against `rest` for revenue at the half year (24.1% with them) and 13.1% for profit (unchanged); no verdict changes
  (Deviations, 11).
- `start` was "no change" under its own name (A11) in 2 scored revenue cells per in-year point and in 31 to
  36 scored profit cells. The profit progress-rate rules fell back to the mechanical rule under their own
  names (section 4's guard) in 108 to 129 scored cells (`carried`) and 203 to 264 (`share`) per point: a
  third of all profit cells for `share`. For profit, those two baselines are in part the mechanical rule.

## 2. Methods

As registered in Part I with the clarifications of Parts I-A to I-C. Choices of the package, fixed in its
constants before the real panel was built (A14): b by least squares without intercept, a sector's b shrunk
to the all-company value; a point is fitted from 30 completed company-years; training rows more than 8
pooled median absolute deviations out are pulled in to that distance (at most 15 to 46 rows in any one fit;
some row was pulled in for 207 to 309 of the fits per target and point, so this is routine here, not
rare: annual-report outcomes of the pandemic years are that far out).

Units: CRPS is in log points for revenue (0.031 = 3.1% of the year's revenue) and in shares of last year's
revenue for profit (0.018 = 1.8% of sales). "Skill" is the share of the mechanical rule's CRPS that an entry
saves on the same cells. `rest` = reported so far + last year's remaining months (the mechanical rule);
`carried` = last year × the change so far; `share` = reported so far ÷ the company's usual share of the year.

## 3. Results: the confirmatory tests

### Revenue after the half-year report (the gate)

**Revenue at H1**: 825 scored forecasts, 136 companies, 7 cohorts (fiscal 2019 to 2025)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0500 | +61.8% | +0.0254 to +0.0783 | 0.003 | +0.0422 to +0.0590 | 7 of 7 | 0.0362 |
| `start` | +0.0538 | +63.5% | +0.0321 to +0.0790 | 0.001 | +0.0457 to +0.0629 | 7 of 7 | 0.0321 |
| `rest` | +0.0098 | +24.1% | +0.0046 to +0.0160 | 0.005 | +0.0066 to +0.0133 | 7 of 7 | 0.0078 |
| `carried` | +0.0066 | +17.6% | -0.0010 to +0.0139 | 0.078 | +0.0048 to +0.0085 | 7 of 7 | 0.0102 |
| `share` | +0.0003 | +0.9% | -0.0067 to +0.0057 | 0.849 | -0.0018 to +0.0028 | 4 of 7 | 0.0085 |

**How to read the table (it applies to every table of this kind below).** "As a share" weighs every
forecast alike. The interval over years is centred on the mean of the yearly means, because years are what
the test counts, and years have different numbers of forecasts; so the share is not the middle of its
interval. The centres, as shares: +25.2% against `rest`, +17.2% against `carried` and **−1.6% against
`share`**, where the pooled share reads +0.9%. Against `share` the only honest word is "level".

As shares of each baseline's CRPS, the year interval runs from +11% to +39% against
`rest`, from −3% to +37% against `carried`, and from **−22% to +18% against `share`**. The smallest edge
the year test would have found 8 times in 10 is 19% of `rest`'s error, 27% of `carried`'s and 27% of
`share`'s.

**Verdict: no clear difference.** The rule needs all five; `carry` clears `rw`, `start` and `rest` on
both intervals, misses `carried` on the year interval (p = 0.078) though it was ahead in all seven years,
and cannot be told from `share` (ahead in 4 of 7 years; pooled +0.9%, mean of years −1.6%). Section 9 said a test of this shape finds an edge of a
tenth of the mechanical rules' error two times in three in an ordinary world and one time in four with a
shared break in the window; against `share` the realised spread means only an edge of a quarter could have
been seen. So this is **not** evidence that the carry adds nothing to the seasonal-share rule. It is
evidence that if it adds something, seven years cannot show it.

### Operating profit after the half-year report (the gate)

**Operating profit at H1**: 843 scored forecasts, 128 companies, 7 cohorts (fiscal 2019 to 2025)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0183 | +50.9% | +0.0072 to +0.0288 | 0.006 | +0.0139 to +0.0235 | 7 of 7 | 0.0148 |
| `start` | +0.0195 | +52.4% | +0.0089 to +0.0294 | 0.004 | +0.0145 to +0.0251 | 7 of 7 | 0.0140 |
| `rest` | +0.0027 | +13.1% | -0.0005 to +0.0057 | 0.084 | +0.0013 to +0.0042 | 6 of 7 | 0.0043 |
| `carried` | +0.0081 | +31.3% | +0.0022 to +0.0136 | 0.014 | +0.0056 to +0.0112 | 6 of 7 | 0.0078 |
| `share` | +0.0020 | +10.3% | -0.0028 to +0.0067 | 0.345 | +0.0008 to +0.0035 | 5 of 7 | 0.0065 |

As shares: from −2% to +28% against `rest`, +9% to +53% against `carried`, −14% to +34% against `share`
(centres +12.9%, +30.8%, +10.1%).

**Verdict: no clear difference.** Every company interval is above zero; the year interval includes zero
against `rest` (p = 0.084; ahead in 6 of 7 years) and against `share` (p = 0.35). On the constant set of 93
companies scored in every cohort the same comparison gives +14.6% against `rest` with a year interval that
again includes zero: the same reading. Reading the company column alone would have announced a model that
beats arithmetic for profit. That is the case the year interval exists for (round 1, section 8).

### The half-year point by kind of report

Part I (section 3) asked for every half-year number split by the kind of report, because the first half was
reported in a quarterly report until 2024 and in a half-year report since. The share of each rule's error that
`carry` saved, and what the shipped rule's 80% range held:

| | Kind of report | n | `rw` | `start` | `rest` | `carried` | `share` | Range held | b | Ended above the middle |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Revenue | quarterly (fiscal 2019 to 2024) | 577 | +62.1% | +64.0% | +23.4% | +18.7% | −0.8% | 388 of 577 = 67% | 0.53 | 396 of 577 = 69% |
| Revenue | half-year (fiscal 2024 and 2025) | 248 | +60.4% | +61.1% | +27.0% | +12.2% | +7.7% | 230 of 248 = 93% | 0.72 | 214 of 248 = 86% |
| Operating profit | quarterly (fiscal 2019 to 2024) | 609 | +54.2% | +54.9% | +15.3% | +32.3% | +13.4% | 414 of 609 = 68% | 0.47 | 359 of 609 = 59% |
| Operating profit | half-year (fiscal 2024 and 2025) | 234 | +35.8% | +41.7% | +5.1% | +28.2% | −1.4% | 200 of 234 = 85% | 0.36 | 160 of 234 = 68% |

Against `share` the two halves have opposite signs for both targets. For that case Part I says that both are
printed and neither is the headline. The verdicts stand: on quarterly reports alone the interval over years against
`share` includes zero too (p = 0.80 for revenue, 0.25 for profit), and two years of half-year reports are too few
for one. The ranges matter more to a reader of the page: **the pooled 75% and 73% are an average of a time when they held too rarely and two years when they held
93% and 85%.** Of the four halves only profit from half-year reports lies inside the band of 70% to 90%. All
half-year reports are from the two latest and calm years, so the kind of report and the years cannot be told apart.
The display rule of Part I uses the pooled count and stays as registered.

Beside each verdict Part I also asked for the spread of the yearly means and an exact sign-flip test over them
(information only; with seven years its smallest possible p is 0.016):

| At H1, `carry` against | `rw` | `start` | `rest` | `carried` | `share` |
|---|---:|---:|---:|---:|---:|
| Revenue: spread of the yearly means | 0.0286 | 0.0253 | 0.0062 | 0.0080 | 0.0067 |
| Revenue: sign-flip p | 0.016 | 0.016 | 0.016 | 0.016 | 0.781 |
| Operating profit: spread | 0.0117 | 0.0110 | 0.0034 | 0.0062 | 0.0051 |
| Operating profit: sign-flip p | 0.016 | 0.016 | 0.047 | 0.031 | 0.297 |

### The first and third quarter: reported, no verdict

By the registered order, with the gate not passed, these get intervals and no verdict.

**Revenue at Q1**: 588 scored forecasts, 134 companies, 6 cohorts (fiscal 2019 to 2024)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0364 | +38.5% | +0.0190 to +0.0528 | 0.003 | +0.0267 to +0.0474 | 6 of 6 | 0.0229 |
| `start` | +0.0417 | +41.8% | +0.0281 to +0.0541 | <0.001 | +0.0316 to +0.0530 | 6 of 6 | 0.0176 |
| `rest` | +0.0122 | +17.4% | +0.0014 to +0.0243 | 0.034 | +0.0045 to +0.0205 | 6 of 6 | 0.0155 |
| `carried` | +0.0185 | +24.2% | -0.0033 to +0.0382 | 0.083 | +0.0126 to +0.0248 | 5 of 6 | 0.0281 |
| `share` | +0.0031 | +5.0% | -0.0153 to +0.0192 | 0.784 | -0.0013 to +0.0080 | 3 of 6 | 0.0234 |

**Revenue at Q3**: 566 scored forecasts, 134 companies, 5 cohorts (fiscal 2019 to 2023)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0762 | +80.1% | +0.0328 to +0.1224 | 0.009 | +0.0648 to +0.0890 | 5 of 5 | 0.0600 |
| `start` | +0.0810 | +81.1% | +0.0460 to +0.1182 | 0.003 | +0.0689 to +0.0950 | 5 of 5 | 0.0483 |
| `rest` | +0.0063 | +24.8% | +0.0010 to +0.0113 | 0.030 | +0.0042 to +0.0085 | 5 of 5 | 0.0069 |
| `carried` | +0.0019 | +9.3% | -0.0022 to +0.0058 | 0.275 | +0.0011 to +0.0028 | 2 of 5 | 0.0053 |
| `share` | -0.0008 | -4.7% | -0.0041 to +0.0019 | 0.370 | -0.0022 to +0.0006 | 2 of 5 | 0.0040 |

**Operating profit at Q1**: 629 scored forecasts, 126 companies, 6 cohorts (fiscal 2019 to 2024)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0158 | +38.9% | +0.0041 to +0.0241 | 0.015 | +0.0111 to +0.0212 | 6 of 6 | 0.0136 |
| `start` | +0.0168 | +40.4% | +0.0067 to +0.0244 | 0.006 | +0.0114 to +0.0228 | 6 of 6 | 0.0121 |
| `rest` | +0.0055 | +18.2% | +0.0012 to +0.0084 | 0.019 | +0.0027 to +0.0087 | 6 of 6 | 0.0049 |
| `carried` | +0.0094 | +27.4% | +0.0020 to +0.0148 | 0.019 | +0.0066 to +0.0125 | 6 of 6 | 0.0087 |
| `share` | +0.0056 | +18.5% | +0.0012 to +0.0090 | 0.021 | +0.0034 to +0.0081 | 6 of 6 | 0.0053 |

**Operating profit at Q3**: 600 scored forecasts, 126 companies, 5 cohorts (fiscal 2019 to 2023)

| `carry` against | Mean CRPS saved | As a share | 95% interval over years | p | 95% interval over companies | Years ahead | Smallest edge found 8 times in 10 |
|---|---:|---:|---|---:|---|---:|---:|
| `rw` | +0.0298 | +72.8% | +0.0114 to +0.0471 | 0.010 | +0.0227 to +0.0378 | 5 of 5 | 0.0239 |
| `start` | +0.0304 | +73.2% | +0.0123 to +0.0474 | 0.009 | +0.0231 to +0.0389 | 5 of 5 | 0.0235 |
| `rest` | +0.0014 | +11.4% | -0.0010 to +0.0037 | 0.183 | +0.0003 to +0.0026 | 4 of 5 | 0.0031 |
| `carried` | +0.0033 | +23.0% | +0.0001 to +0.0065 | 0.048 | +0.0020 to +0.0049 | 5 of 5 | 0.0043 |
| `share` | +0.0013 | +10.2% | -0.0011 to +0.0035 | 0.227 | +0.0002 to +0.0025 | 4 of 5 | 0.0031 |

Two things a reader will notice and should not over-read. **For operating profit after the first quarter
every one of the five year intervals is above zero** (largest p = 0.021, ahead in 6 of 6 years, +18%
against the mechanical rule). Had Q1 been the gate, and had the level not been shared with a second
target, this would have been called "better". It was not the gate, for a reason fixed in advance (H1 has
the most years), and it is one cell of six looked at, three of whose six years are the pandemic's. It is a
finding to test on years to come, and there will be none: no first-quarter report has been filed since
2024. **For revenue after the third quarter `carry` is behind `share`** (−4.7%).

**Without fiscal 2019 to 2021** neither H1 verdict changes (four cohorts left). At Q1 three cohorts are
left and at Q3 two, below the minimum of four: **for the first and third quarter there is no "calm years"
reading at all.** Three of the five or six years those points were ever scored on are the pandemic's
arrival, year and rebound, and the regime has ended.

## 4. Results: the carry (Q-d, N2)

How much of the year-to-date change shows up in the rest of the year, fitted without intercept on the
scored company-years:

| | Point | n | b, all cohorts | Mean of the cohorts' b (95% interval over cohorts) | Without fiscal 2019–21 | Lowest and highest cohort | With an intercept: slope |
|---|---|---:|---:|---|---:|---|---:|
| Revenue | Q1 | 588 | **0.43** | 0.51 (0.36 to 0.67) | 0.60 | 0.33 (fiscal 2020), 0.77 (fiscal 2022) | 0.41 |
| Revenue | H1 | 825 | **0.55** | 0.58 (0.47 to 0.69) | 0.68 | 0.45 (fiscal 2020), 0.73 (fiscal 2022) | 0.52 |
| Revenue | Q3 | 566 | **0.64** | 0.63 (0.40 to 0.87) | 0.78 | 0.37 (fiscal 2021), 0.85 (fiscal 2023) | 0.61 |
| Operating profit | Q1 | 629 | **0.34** | 0.39 (0.31 to 0.47) | 0.37 | 0.27 (fiscal 2021), 0.47 (fiscal 2024) | 0.34 |
| Operating profit | H1 | 843 | **0.46** | 0.46 (0.30 to 0.61) | 0.36 | 0.25 (fiscal 2023), 0.71 (fiscal 2019) | 0.45 |
| Operating profit | Q3 | 600 | **0.40** | 0.40 (0.26 to 0.54) | 0.38 | 0.29 (fiscal 2020), 0.58 (fiscal 2021) | 0.38 |

**N2 holds.** Every interval lies inside the registered band (revenue 0.3 to 0.9; profit 0 to 0.6, the H1
profit interval touching 0.61 at its upper end) and excludes both 0 and 1: neither mechanical rule is
simply right. For revenue b rises through the year as expected (0.43, 0.55, 0.64). For profit it does not
(0.34, 0.46, 0.40). The pandemic years pull the revenue b down (0.55 with them at H1, 0.68 without): in
those years the first half said less than usual about the second. With an intercept the slope is within
about 0.03 of b at every point (B2): common growth is not what the carry is made of here.

This is the study's positive result, and it is a description, not a forecasting claim: **about half of
what the reports so far show, against the same months of last year, is still there in the months to come.**
The mechanical rule assumes none of it; the progress-rate rules assume all of it.

## 5. Results: the ranges (Q-c, N3)

The 80% range of the rule that ships (`rest`, the shared layer), by point; "held" of scored:

| | Point | Held | Below / above | By cohort, fiscal 2019 … | Registered band 70–90% | On the page |
|---|---|---:|---:|---|---|---|
| Revenue | Q1 | 355 of 588 = 60.4% | 138 / 95 | 46%, 44%, 66%, 52%, 79%, 93% | **outside** | middle, counts, no range |
| Revenue | H1 | 618 of 825 = 74.9% | 117 / 90 | 55%, 60%, 71%, 64%, 83%, 93%, 92% | inside | range |
| Revenue | Q3 | 386 of 566 = 68.2% | 96 / 84 | 55%, 60%, 80%, 64%, 84% | **outside** | no range |
| Profit | Q1 | 413 of 629 = 65.7% | 103 / 113 | 62%, 51%, 65%, 64%, 77%, 88% | **outside** | no range |
| Profit | H1 | 614 of 843 = 72.8% | 109 / 120 | 66%, 54%, 69%, 68%, 79%, 89%, 84% | inside | range |
| Profit | Q3 | 421 of 600 = 70.2% | 84 / 95 | 68%, 66%, 68%, 66%, 82% | inside, with one forecast to spare | range |

**N3 is refuted at three of six points.** I expected every point inside the band and below 80%; all six are
below 80%, and the first quarter (both targets) and revenue after the third quarter are outside. The
pattern is round 1's: a layer built from earlier years' errors is too narrow while a shock is arriving and
working through (fiscal 2019 to 2022 held 44% to 71%, with one cohort at 80%) and too wide once calm returns (fiscal 2024 and 2025
held 84% to 93%). Averaged, it lands near 70%, not 80%. The band was applied by the letter: profit after
the third quarter shows a range with one forecast to spare (420 of 600 is the limit itself, 70.0%), and nobody
should read 70.2% as a pass with room. Over all the years scored the ranges were somewhat too narrow; over the two
latest, whose half-year reports are what the page shows, they were too wide for revenue (section 3).

At the start of the year the page repeats round 1's forecast (section 6 of Part I). With this study's range layer
its ranges held 633 of 914 times for revenue (69.3%) and 646 of 931 for profit (69.4%), just outside the band
(`record` in `results.json`), so no range is shown there either. Round 1's own ranges for the same profit forecast
held 563 of 799 (70.5%), just inside, and stay on the page in the section on next year. The forecasts are the
same; the sets of past errors behind the ranges are not. Neither count should be read as better than the other.

The candidate's own range (`carry+native`, exploratory) held 81.9% and 80.0% at H1, 74.3% and 72.8% at Q1,
77.6% and 79.0% at Q3 (revenue, profit): closer to its claim at every point than the shared layer on the
same forecasts, as round 1 saw for its pooled model. Its CRPS was within 3% of the shared layer's and no
year interval excludes zero. Same reading as round 1: a finding to test, not a method to ship.

**The middle figure is on the low side** (found after the run; exploratory, not registered). How often the full
year ended above the middle of the rule that ships:

| | Start | Q1 | H1 | Q3 | At H1 by fiscal year, 2019 … 2025 |
|---|---:|---:|---:|---:|---|
| Revenue | 623 of 914 = 68% | 413 of 588 = 70% | 610 of 825 = 74% | 388 of 566 = 69% | 47%, 49%, 84%, 93%, 77%, 91%, 83% |
| Operating profit | 581 of 931 = 62% | 382 of 629 = 61% | 519 of 843 = 62% | 337 of 600 = 56% | 40%, 46%, 61%, 73%, 68%, 70%, 69% |

Adding last year's remaining months expects no growth in them, and in most of these years sales and profits grew;
in the two years the pandemic pulled down, fiscal 2019 and 2020, fewer than half ended above. So for revenue the
middle figure is a sum that has usually been passed, not a median with even chances on both sides. (At the start
of the year the rule is round 1's, whose record leans the same way.) The ranges are built from past misses, so
they already lean upwards; the middle does not. Counts: `nowcast/analysis/after_run.py`.

## 6. Results: what is arithmetic

On company-years scored at both points:

| | Point | Company-years | Mechanical rule's CRPS as a share of "no change" at the start | Share of the year still unreported (by last year's shares) | Median width of its 80% range as a share of the start's |
|---|---|---:|---:|---:|---:|
| Revenue | Q1 | 588 | 74.0% | 76.7% | 77.8% |
| Revenue | H1 | 825 | 50.0% | 51.8% | 51.3% |
| Revenue | Q3 | 566 | 26.2% | 26.1% | 30.2% |
| Profit | Q1 | 629 | 74.1% | 77.0% | 80.7% |
| Profit | H1 | 843 | 56.0% | 52.1% | 58.6% |
| Profit | Q3 | 600 | 30.3% | 26.3% | 41.6% |

**For revenue the error left is, almost to the point, the share of the year not yet reported.** The mechanical
rule learns nothing about the remaining months; the reported months have simply stopped being a forecast.
(Section 4 shows that the reports do say something about the months to come. This rule does not use it.) That is
the trivial part of section 1, measured. For profit the error left is a little more than the share of the year
left (56% against 52% at the half year, 30% against 26% after nine months): the rest of a year's profit is harder
to call than its share of sales suggests. N4 expected that direction and it holds, but both my figures were
wrong: I expected under 25% for revenue (26.2%) and over 35% for profit (30.3%). The last quarter moved profit
less than I expected.

## 7. What was expected, and what happened

| | Expected (section 7) | Happened |
|---|---|---|
| N1-R | `carry` ahead of `rest` clearly and of `carried` by a few percent; verdict "no clear difference"; `rest` ships | Verdict as expected. Ahead of `rest` by 24% (both intervals), of `carried` by 18% (not on the year interval). **Not expected: `share`, the company's own usual share of the year, is as good as `carry`** (level). I had named `carried` as the harder mechanical rule; it is `share`, by 17% of CRPS at H1 (both intervals above zero) |
| N1-P | Ahead of `carried` and `share` clearly, of `rest` narrowly; "no clear difference" | Verdict as expected. Ahead of `carried` by 31% (both intervals); of `rest` by 13% and of `share` by 10%, neither on the year interval |
| N2 | b strictly between the rules: revenue 0.3–0.9, nearer 1 later; profit 0–0.6 | Holds (section 4) |
| N3 | 80% ranges hold 70–90% at every in-year point, below 80% | **Refuted at three of six points** (section 5) |
| N4 (expl.) | Error left at Q3: revenue under 25% of the start's, profit over 35% | 26.2% and 30.3%: the direction, not the sizes |
| N5 (expl.) | No exploratory entry ahead of `carry` on both intervals; native ranges no worse | Holds. Nearest: quantile lines with their own range (`qreg+native`) 6.5% ahead for revenue at H1, company interval above zero, year interval not. The annual prior (`bayes`) added nothing for revenue (+1.4% at H1) and was **worse** for profit at every point (10% to 37% behind `carry`; both intervals below zero at Q3). Pooled shares were within a few points of own shares |
| N6 (expl.) | No verdict changes without fiscal 2019–21; b moves by less than 0.2 | Holds where it can be read (H1): verdicts unchanged, b moves by 0.13 (revenue) and 0.10 (profit). At Q1 and Q3 it cannot be read (section 3) |

**The simple rules among themselves** (exploratory; for the next registration). Revenue: `share` beat
`rest` by 23% at H1 and 28% at Q3 with both intervals above zero, and by 13% at Q1 without. `carried` did
not beat `rest` at Q1 or H1. Profit: `share` and `rest` are level at every point (−0.3%, +3.1%, +1.3%), and
`carried` is 13% to 27% **worse** than `rest` (both intervals below zero at H1). **So the rule that ships
for revenue, fixed in advance, is measurably not the best simple rule.** It ships because the protocol says
so and because changing the stopping rule after seeing which rule won is the hindsight the rule exists to
prevent. For profit the fixed choice was the right one.

**Robustness** of `carry` against `rest` (share of CRPS saved, interval over years in CRPS units); none is
a verdict:

| | Point | Reading | n | Share saved | Interval over years |
|---|---|---|---:|---:|---|
| Revenue | Q1 | as registered | 588 | +17.4% | +0.0014 to +0.0243 (6 cohorts) |
| Revenue | Q1 | without fiscal 2019 to 2021 | 277 | +25.3% | too few cohorts |
| Revenue | Q1 | without restated comparatives | 580 | +16.7% | +0.0010 to +0.0234 (6 cohorts) |
| Revenue | Q1 | without the largest 1% of outcomes | 582 | +15.4% | -0.0020 to +0.0227 (6 cohorts) |
| Revenue | H1 | as registered | 825 | +24.1% | +0.0046 to +0.0160 (7 cohorts) |
| Revenue | H1 | without fiscal 2019 to 2021 | 495 | +28.5% | -0.0027 to +0.0245 (4 cohorts) |
| Revenue | H1 | without restated comparatives | 814 | +23.8% | +0.0043 to +0.0158 (7 cohorts) |
| Revenue | H1 | without the largest 1% of outcomes | 816 | +21.2% | +0.0031 to +0.0135 (7 cohorts) |
| Revenue | H1 | half-year reports only | 248 | +27.0% | too few cohorts |
| Revenue | H1 | quarterly reports only | 577 | +23.4% | +0.0044 to +0.0178 (6 cohorts) |
| Revenue | Q3 | as registered | 566 | +24.8% | +0.0010 to +0.0113 (5 cohorts) |
| Revenue | Q3 | without fiscal 2019 to 2021 | 233 | +33.3% | too few cohorts |
| Revenue | Q3 | without restated comparatives | 558 | +24.4% | +0.0010 to +0.0110 (5 cohorts) |
| Revenue | Q3 | without the largest 1% of outcomes | 560 | +25.2% | +0.0008 to +0.0106 (5 cohorts) |
| Operating profit | Q1 | as registered | 629 | +18.2% | +0.0012 to +0.0084 (6 cohorts) |
| Operating profit | Q1 | without fiscal 2019 to 2021 | 290 | +20.1% | too few cohorts |
| Operating profit | Q1 | without restated comparatives | 620 | +18.1% | +0.0011 to +0.0084 (6 cohorts) |
| Operating profit | Q1 | without the largest 1% of outcomes | 622 | +15.5% | +0.0007 to +0.0065 (6 cohorts) |
| Operating profit | Q1 | constant set (13 companies) | 78 | +21.2% | -0.0047 to +0.0106 (6 cohorts) |
| Operating profit | H1 | as registered | 843 | +13.1% | -0.0005 to +0.0057 (7 cohorts) |
| Operating profit | H1 | without fiscal 2019 to 2021 | 495 | +12.5% | -0.0023 to +0.0070 (4 cohorts) |
| Operating profit | H1 | without restated comparatives | 832 | +13.0% | -0.0004 to +0.0057 (7 cohorts) |
| Operating profit | H1 | without the largest 1% of outcomes | 834 | +13.4% | -0.0006 to +0.0051 (7 cohorts) |
| Operating profit | H1 | constant set (93 companies) | 651 | +14.6% | -0.0002 to +0.0060 (7 cohorts) |
| Operating profit | H1 | half-year reports only | 234 | +5.1% | too few cohorts |
| Operating profit | H1 | quarterly reports only | 609 | +15.3% | -0.0021 to +0.0068 (6 cohorts) |
| Operating profit | Q3 | as registered | 600 | +11.4% | -0.0010 to +0.0037 (5 cohorts) |
| Operating profit | Q3 | without fiscal 2019 to 2021 | 247 | +11.6% | too few cohorts |
| Operating profit | Q3 | without restated comparatives | 591 | +11.2% | -0.0010 to +0.0037 (5 cohorts) |
| Operating profit | Q3 | without the largest 1% of outcomes | 594 | +12.3% | -0.0010 to +0.0036 (5 cohorts) |
| Operating profit | Q3 | constant set (101 companies) | 505 | +12.8% | -0.0010 to +0.0040 (5 cohorts) |

"The largest 1% of outcomes" are the forecasts whose outcome fell furthest from the mechanical rule's middle. A first
version of this table left out the companies with the largest and smallest revenue instead; the six rows were
corrected on the same day (Deviations, 9).

With the years left out by date scored as well (the package's figure, not recomputed here): revenue +15.2%,
+25.1%, +26.5% at Q1, H1, Q3. No reading changes a verdict.

## 7a. Households: the month in progress (simulated ledgers only)

Everything in this section is **simulation**: Spendscape's own household simulator, 1,800 households per
run, development on seed 11 and one confirmation run on seed 60227, fixed in Part H before either was run.
No real bank statement exists in the repository. Every figure was recomputed from the study's row files
(`nowcast/out/household/dev-rows.json.gz`, `confirm-rows.json.gz`) by `nowcast/analysis/household_check.py`,
which shares no code with the study; the figures below are that recomputation, on all 1,800 households of
each run (the study's own tables leave out the one and four households without a start-of-month figure;
the third decimal differs, no verdict does).

**The registered bar was not met. Nothing ships.** The shipped month-in-progress figure passed three of
the four conditions on both runs and failed the second, on both runs, on the same days.

Mean absolute miss of the month's total as a share of a typical month, six everyday kinds of household
(1,200 per run), confirmation run (development run in brackets):

| Rule | Day 5 | Day 10 | Day 15 | Day 20 | Day 25 |
|---|---:|---:|---:|---:|---:|
| last month's total | 0.195 (0.183) | 0.195 (0.183) | 0.195 (0.183) | 0.195 (0.183) | 0.195 (0.183) |
| pace so far × days in the month | 2.458 (2.430) | 1.150 (1.156) | 0.609 (0.604) | 0.324 (0.313) | 0.144 (0.141) |
| the forecast made at the end of the month before, held | 0.119 (0.119) | 0.119 (0.119) | 0.119 (0.119) | 0.119 (0.119) | 0.119 (0.119) |
| **spent so far + what the rest of a month usually brings** (arithmetic) | 0.130 (0.130) | 0.090 (0.084) | 0.073 (0.073) | 0.056 (0.060) | 0.040 (0.039) |
| **shipped** | 0.109 (0.107) | 0.089 (0.084) | 0.074 (0.073) | 0.058 (0.061) | 0.042 (0.042) |
| shipped, against arithmetic | 16.4% better (17.7%) | 1.0% better (0.6%) | 1.4% worse (0.5%) | **2.8% worse (2.4%)** | **5.3% worse (5.4%)** |
| nominee: shipped, told the day | 0.109 (0.107) | 0.087 (0.081) | 0.073 (0.072) | 0.056 (0.060) | 0.039 (0.039) |

| Condition of H5, for the shipped figure | Confirmation run | Development run | |
|---|---|---|---|
| 1. At least 5% better than "last month" and than "pace" at every day, interval above zero, no kind of household worse than the better of the two | holds at all five days | holds | **met** |
| 2. At no day more than 2% worse than arithmetic | 2.8% worse at day 20, 5.3% at day 25 | 2.4% and 5.4% | **not met**, on both runs |
| 3. 80% range holds 75% to 90% at every day, everyday and hard kinds | everyday 82.3 to 84.3%; hard 76.5 to 80.3% | everyday 82.1 to 85.3%; hard 79.5 to 81.8% | **met** |
| 4. The range narrows from each day to the next, and never starts below what is spent | median width 0.375, 0.306, 0.243, 0.193, 0.131 of a typical month; never below | 0.374, 0.301, 0.249, 0.192, 0.130; never | **met** |

What this supports, and no more:

- **Against the two obvious rules the shipped figure is far better at every day.** "Pace" is useless early
  in a month (the rent is paid on day 1 and gets multiplied by six) and still three times worse on day 25.
- **Its range is honest at every one of the five days**, for everyday and for hard households alike.
- **From the middle of the month on it adds nothing to arithmetic, and late in the month it loses to it.**
  The reason was measured in the study and is visible in the rows: the engine counts the month
  from the day of the last row in the file, not from the day the file was made. In three to four simulated
  households in ten the last row is before the day of the cut (27 to 29% at day 5, 36 to 45% from day 10
  on), and the days without a row are information the engine does not use. The arithmetic rule, as
  registered, knows the day.
- **Telling the engine the day removes the loss and is not a large enough gain to replace anything.** The
  one nominee allowed (the shipped method with a zero-amount row on the day of the cut; no new constant) was
  never more than 0.2% worse than arithmetic and its range held 77.2 to 86.2%; against the shipped figure it
  was 0.2% worse at day 5 and 2.5%, 1.4%, 2.6% and 5.6% better at days 10 to 25 (confirmation run), so 5%
  better on one day where H6 asks for three. H6 is not met on either run.
- **My registered expectation (H7) was wrong on both counts.** I expected the range to fail for the hard
  kinds at some day and the comparison with arithmetic to pass. The range held everywhere, and arithmetic
  is where the figure failed.

Consequences, as registered: no by-day view is added to Spendscape, `forecast.js` and every number on the
page are unchanged, and the finding goes to the owner as a proposal: give the forecast the statement's
date. The simulator's households are tidier than real ones and were written by the project that wrote
the method; none of this is a statement about a real ledger.

## 8. What ships

- **Tokyo Comps, "This year so far".** At every in-year point, for both targets: the mechanical rule
  (reported so far plus what the rest of last year brought), because nothing was KEPT. A range beside it
  only after the half-year report (both targets) and, for profit, after the third quarter; elsewhere the
  middle, the counts and the reason, as at the start of the year. For a current year the statutory filings give one in-year point, the
  half-year report. Under every range the registered sentence that this is not the company's forecast and
  has not been compared with it.
- **The in-year panel**, with what was known on each day, and the estimate of the carry.
- **Spendscape:** nothing. The bar of Part H was not met.
- **Not shipped:** `carry`, any exploratory entry, any range at a point outside the band.

## 9. What we do not know

- **Whether someone outside the project would agree.** Nobody outside it has reviewed the protocol, the data, the
  code or this text. Parts I-A to I-C speak of the package's author, the pipeline's author and reviews; those are
  roles inside one project, not independent people. What stands behind the numbers is that a second program sharing no
  code with the first gives the same ones, and that everything needed to repeat it is in the repository.
- **Whether anything here adds to what companies say themselves.** Section 8 of Part I. Most listed
  companies publish a full-year forecast before every one of our points; none is in our data. Every "ahead"
  and "level" above is among forecasts built from statutory filings alone. Nothing in this paper supports a
  sentence that a nowcast beats, matches or stands for a company's own forecast.
- **Whether the carry pays over the seasonal-share rule.** The interval allows `carry` to be 22% worse or
  18% better than `share` for revenue at the half year. Seven years cannot say more.
- **What share of companies will end above the middle figure next time.** After the half-year report 74% did for
  revenue and 62% for operating profit (section 5, found after the run). Years of growth put it there; a year of
  decline would turn it round.
- **Anything about a calm first or third quarter.** Three of the five or six scored years at those points
  are the pandemic's; the quarterly regime has ended; no eighth cohort will come from statutory filings.
- **Whether a year known from a half-year report is a year like the others.** The interval over years
  treats the two fiscal years scored from half-year reports and the five scored from quarterly reports as
  draws of one kind. That is an assumption; with two such years it cannot be checked (their figures are
  printed apart in section 7's table and no interval can be given for them).
- **How wide the intervals over years really are.** Section 9: with a shock that all companies share in
  mid-year, a 95% interval over five to seven years lay wholly above the truth in 12 to 25% of simulated
  studies. This window holds such a shock. Every interval here may therefore be too narrow.
- **How far restated figures blur the revenue results.** The mechanical rule adds last year's remaining months from
  last year's annual report to a comparative that the new report may have restated. The report itself prints last
  year's full year again, on its own basis; that column was not used. It differs from the annual report by more than
  1% in 15 scored revenue cells, and the registered flag for restated comparatives caught 7 of them. The largest it
  missed is SoftBank Corp. in fiscal 2019 (20%): its full year came out 24% to 28% above the sum. Going the other
  way, in 21 scored cells the annual report counts the year's sales on another basis than the reports filed during
  it, Mitsui & Co. in fiscal 2020 by 22%. Without all of these and the six
  company-years of section 1, `carry` saves 24.9% against `rest` at the half year for revenue, is still level with
  `share` (+2.5%), and no verdict changes. Among the years in progress in `data/nowcast.json` one is touched: Zensho
  (fiscal year to March 2027), whose sum is 3.9% higher than its half-year report's own basis would make it.
- **Companies in trouble.** The universe was chosen in 2026 from companies listed then. Eleven quarterly
  reports in ten years were filed more than 60 days after the quarter's end; a point without a report is
  not scored. The ranges are too narrow for "a listed company" in general.
- **Operating profit of IFRS filers before fiscal 2019**, and of the seven companies that present none.
- **What the documents said on the day they were filed.** The files are as EDINET served them on 24
  December 2026 (I-C, C2).
- **Tokyo Metro before its listing, and what round 1's annual panel lacks.** Twelve annual reports of two
  companies are listed by EDINET without a securities code and are in neither round's annual panel (I-C,
  C1). Round 1's published numbers stand as numbers about the panel it had; its limits should have said so.
- **Three nine-month years in round 1's annual history** (its section 8) reach this study only through
  `start`, a baseline far behind at every in-year point: at most the 135 scored cells of those three companies (72 for
  revenue, 63 for profit, the start of the year included). No in-year evidence touches them.
- **Whether quarterly figures published at the exchange would change any of this.** They exist after 2024
  (from general knowledge, not from our data); this project reads statutory reports only.
- **Households.** All of section 7a is simulation by the project that wrote the method.
- **Data errors no check caught.** The reader was corrected four times against real filings before the
  freeze (I-C, C3), by checks on reported values. There may be others.

## 10. What should happen next (for the owner)

1. **Run Part R in July 2027** (`python nowcast/analysis/fy2026_test.py --history data/history`). It refuses
   to run earlier, and to run twice.
2. **Register the half-year point forward.** Each November adds one cohort of half-year reports and each
   June its outcomes. A registration for the next three cohorts (fiscal 2026 to 2028) with `share` as the
   fixed simple rule for revenue and `rest` for profit, `carry` against both, and the candidate's own range
   against the shared layer, would test on new years the three things this run could only point at.
3. **The benchmark that matters is the company's own forecast.** It is published in earnings summaries at
   the exchange. With it, section 8 of Part I already fixes the comparison. Without it, this line of work
   answers a smaller question than a reader assumes.
4. **A new annual panel** that includes annual reports EDINET lists without a securities code (I-C).
5. **Spendscape: tell the forecast the statement's date.** Section 7a. A proposal with its counts, not a
   change.

## Checks

- `python nowcast/analysis/check.py nowcast/out/real/folds.csv.gz --facts data/inyear/facts.csv --results
  nowcast/out/real/results.json`. **The table:** 5,941 `rest`, 3,145 `carried`, 3,145 `rw` and 5,248 `carry`
  point forecasts rebuilt from the table's evidence columns, 0 differ; 48,989 ranges rebuilt from the
  table's own earlier errors at the same point, with the floor, 0 differ (largest gap 1e-6, the file's
  rounding); one scored set per target and point; every truth filed after its forecast. **The filings**
  (pandas on the frozen `facts.csv`): for 4,051 scored in-year cells the forecast's day is the report's
  first filing day, the year-to-date figure and the comparative are that report's, and the truth is the
  first annual report's: 4,051 of 4,051 on each count. **The package's own results** (`--results`): 502 numbers (every
  comparison of `carry` with the five baselines: mean, share, year interval, p, years ahead, n; every
  entry's CRPS and coverage; the seven figures of each carry; the robustness rows; the six verdicts): 502 agree
  to five decimals.
  Company-bootstrap bounds differ by random stream; none changes sign.
- **Not recomputed here**, taken from the package: the sensitivity row with the years left out by date, the
  count of pulled-in training rows, and the fall-back counts of the profit progress-rate rules.
- **A second plant of false figures**, apart from the package's own tests, on a copy of the synthetic panel (every figure in documents filed from 2023 made
  absurd, 300 late amendments and late annual rows added): of 15,265 forecast rows made before that day, 0
  cells differ. The package's loader and the pipeline's, which share no code, read the same figures from
  the frozen real panel.
- `python nowcast/analysis/household_check.py nowcast/out/household/dev-rows.json.gz
  nowcast/out/household/confirm-rows.json.gz`: section 7a.
- `python nowcast/analysis/fy2026_test.py --history data/history --selfcheck`: 1,764 of 1,764 frozen
  outcomes of earlier cohorts reproduced, and 2,551 of 2,551 of the kinds that only R10 uses; no outcome of cohort
  2026 read. `tests/test_nowcast_fy2026.py` rehearses the run on made-up outcomes and a made-up calendar.

## Deviations from the protocol

Part I is as registered. What was done differently, or in addition:

1. **A1 to A14, B1 to B8** (Parts I-A, I-B): clarifications from two readings of Part I inside the project and from using the
   package on the synthetic panel, all before any real in-year value existed. The ones with weight: the
   remainder is built from the comparative column (changed while Part I was still a draft, on the probe's
   counts); `start` falls back to "no change" instead of removing a cell (A11); the scored set is defined by
   the entries a verdict rests on (A12); the p-value against the Holm level decides (B3).
2. **C1 to C3** (Part I-C): the 38 reports listed without a securities code were added and the annual panel
   was left as round 1 froze it; the reader was corrected four times against real filings before the freeze.
3. **The sentence under every range** was reworded after registration and before any real figure stood
   under it: "Most listed companies publish their own full-year forecast; none of those are in our data, so
   this range has not been compared with the company's own and does not stand for it." Part I's sentence
   said "the company publishes", which asserts something about each company that we cannot check.
4. **Section 9 counted five scored cohorts at Q1; there are six** (fiscal 2024, 43 to 44 companies). By the
   registered rule it is a cohort. The power table was not rerun for it; Q1 carries no verdict.
5. **The package changed after its constants were fixed (c5d1e51) and before the freeze**, with no real
   outcome seen: the freeze guard; one profit scale per company-year (the protocol's S; before, two points
   of one company-year could divide by two different revenue figures); the funnel's reasons counted apart.
   The constants' hash in the run equals that of c5d1e51.
6. **Households:** the start-of-month rule is the shipped forecast held (A10); the study's own tables
   leave out one and four households without that figure, this paper's recomputation does not; the nominee
   was named before the confirmation seed was run, and that seed was run once.
7. **The constant-set reading** was registered for profit. For revenue it is printed by the package but
   means little (the years left out by date remove most Japanese-GAAP companies from one cohort), and is
   not used here.
8. **Part R** gained clarifications R-A1 to R-A3 on the day of registration (what the hash is of; how the
   script guards the date). Its script was repaired on the same day, before any outcome of cohort 2026 was read:
   it now prints what R2, R9 and R10 name (operating profit was missing), and it refuses a second run, so that no
   later day of July 2027 can be chosen after a result is seen. The option is `--history <folder>`, not `--facts`
   as R11 has it. The guard reads the computer's clock and the panel's own date: it stops haste, not intent.

9. **The robustness row "without the largest 1% of outcomes"** was first printed here with another meaning than the
   package gives it: the second program had dropped the forecasts with the largest and smallest log revenue, which
   are the largest and smallest companies. Part I does not say from where "largest" is measured. Both programs now
   measure it from the mechanical rule's middle, and the row is among the numbers compared. For revenue after the
   first quarter the share fell from 17.2% to 15.4% and its interval over years now includes zero. No verdict
   rests on it.

10. **Tables Part I asked for and the first version of this part did not print**, added after a clause-by-clause reading
   against Part I on the day of the run: every half-year number by kind of report, the spread of the yearly means
   and the sign-flip test beside each verdict (section 3), late reports by fiscal year, and the count of cells that
   round 1's three nine-month years can reach. The first of them matters: the pooled record of the half-year ranges
   hides two different stretches. No verdict or display rule rests on them.

11. **A year whose annual report changes the accounting standard was scored** in six cases (section 1). Section 2 of
   Part I excludes such years in one sentence and describes only the change from last year in its rule 2; the package
   follows the rule. Found after the run. The run stands as it is; a test marked as an expected failure holds the
   case open (`tests/test_nowcast_after_run.py`), and the next registration should exclude such years by name.

Nothing else. The study was run once.
