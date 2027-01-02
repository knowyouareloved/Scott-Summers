# Companies nobody here has looked at

*Protocol for testing the locked models on the rest of the market. The data for it do not exist here yet.*

**Status: draft of 27 December 2026. Nothing has been opened, and nothing here binds yet.** To be public before a figure of these companies is read. Then binding: sections 1 to 6 with the opening, section 7 with its lock.

**In short.** Every rule and model of this project was built on 136 large companies. About 3,800 are listed. If the models are tried **unchanged** on the others, we learn whether the findings
were an accident of 136 names. We do **not** learn whether they hold in other years: the years are the ones already looked at.

## 1. What this test can say

| Question | Can it answer? |
|---|---|
| Does it hold for companies that nobody chose or looked at? | **Yes**: an advantage as large as on the 136 is found in nearly every simulated market, half of it in about half of them or more |
| Does it hold for small companies, and in industries the 136 lack? | Yes, as a table by groups named below. This is where it can fail, and so where the test is worth something |
| Does it hold in years to come? | **No.** All companies share a year's luck |

Measured on the 136, half-year point, the pieces a company's score z is made of (standard deviations, rough, from seven years; `python -m guidance.unseen_power`,
all figures in [`guidance/record/unseen.md`](../guidance/record/unseen.md)):

| Pair | company | its industry that year | the whole year | a year's mean is known to ±, with 119 companies | with 3,500 |
|---|---:|---:|---:|---:|---:|
| usual share, plain sum; revenue | 0.30 | 0.10 | 0.08 | 0.09 | 0.08 |
| `hier`, usual share; revenue | 0.24 | 0.10 | 0.06 | 0.07 | 0.07 |
| `pool`, plain sum; operating profit | 0.20 | 0.07 | 0.01 | 0.03 | 0.02 |
| `hier`, plain sum; operating profit | 0.25 | 0.05 (and 0.10 in every year) | 0.04 | 0.05 | 0.04 |

So for revenue thousands of companies say hardly more about a year than a hundred do: together they are worth about twelve independent ones. For operating profit they help more: about 40 for `hier`, up to 150 for `pool`.
If our 136 are split in two by lot, 1,000 times, the second half agrees with the first every time, on all four pairs. For companies *like ours* the answer is known.

## 2. Who may be looked at

Each company is sorted by its EDINET code alone (`market/split.py`: SHA-256 of a fixed text and the code), before the list of its filings is fetched:

| Group | Share | What it is for |
|---|---:|---|
| reader | 10% | checking that filings are read rightly; any figure may be looked at |
| workshop | 40% | building, comparing and choosing models of the whole market |
| sealed | 50% | opened once |
| known | the 136 | outside; two studies have looked at them |

**On sealed companies, until they are opened, a program may print** counts of documents, of missing items and of failed sums inside *one* document. **It may not print** a figure, a growth, a share of the year, an error or a score, for one company or for a group.
Companies that have left the market belong in all groups; without them only survivors are tested. Listed parents, subsidiaries and affiliates of the 136 are printed apart where they are known.

**One business, two codes.** A company that turns into a holding company or merges may go on under a new EDINET code, so that one business could stand in the workshop with its early years and in the sealed group with its later ones. Before the opening
such pairs are looked for in the census, by name and securities code, and counted in public. A sealed company with a partner in another group is left out of the claims and printed apart. Partners that nobody notices remain possible.

## 3. The claims

For the sealed companies together, over fiscal 2019 to 2025, at the half-year point; the arena's CRPS and z; **each model as it was**.

| | Claim | Seen on the 136 |
|---|---|---:|
| **U1** | Operating profit: `hier` scores better than the plain sum | mean z 0.107 |
| **U2** | Revenue: `hier` scores better than `share` | mean z 0.066 |

Each at 2.5%, two-sided. **Test** (`guidance/unseen.py`): the mean over the seven years of the yearly mean z, every year with the same weight; each company against its year's mean, with industries as clusters (all years of an industry
together); t with one degree less than there are industries. The mean CRPS has to agree. Under 15 industries or without one of the seven years there is no verdict.
**Word:** "also holds for companies that were not used". Never "proven", never without "in the same years".
`share` against the plain sum is printed without a claim: for that rule the result is all but foregone. So is `pool`, the model of the arena's P3, if it can be
carried over: it is a mixture of six forecasts with weights and error pools of their own, all of which would have to be frozen, and each is a chance to let something through.

Both claims are about **all** sealed companies, also those in industries the 136 lack; the two groups are printed apart as well. Banks, insurers and brokers are outside: their reports have no such figures.

**Tables without a claim:** the same by size (thirds of last year's revenue), by industry, by year, for companies with an operating loss in the first half (on the 136 the model's ranges are far too narrow there), for industries that the 136 do not have; and whether the 80% ranges held, in each.

## 4. "As it was"

- The model's parameters come from the 136 alone, and for each forecast only from what had been filed by its day. A new company enters with its own earlier reports and the model's general idea of a company, nothing else.
- Those parameters, per day of a forecast, become **one file with a hash**, written by the locked code before any figure of an unseen company is read. The rule by which a new company's own level and spread are
  worked out from its reports is named with its hash too: it is an addition to the locked model, tried on companies left out of the 136.
- Fitting the model again with the new companies makes a **new model**. That may be a good idea, but it is not this test.
- A fit may know results of the same fiscal year only if they had been filed by the day of the forecast, as those of companies that close early in the year. A forecast from parameters that knew more is void.
- The 136 are sorted into 17 industries of our own, strangers only into the exchange's 33. So a new company may belong to each of our industries that holds known companies of its exchange industry, weighted by how many it holds, or to
  none of ours, with weight 5; then its own filed years shift these weights.
  Where the exchange's industry holds none of the 136, it belongs to none of ours, and the model draws from its idea of industries in general. The counts and the rule are files, named by
  their hashes with the parameters.
- **The files are there** and go into the protocol by hash when it becomes binding: `guidance/frozen/index.json` (names the two files of parameters and their hashes, 30 days for revenue and 29 for operating profit, July 2018 to July
  2026), `guidance/newcomer.py` (the rule), `data/market/sectors.csv` (the counts), `guidance/strangers.py` (from a panel to the table that is scored) and `nowcast/out/real/folds.csv.gz` (the errors of `rest` and `share` on the 136, by
  the day they became known: the ranges of the two rules come from these alone, never from the strangers' errors). Asked about 28 of our own companies as if they were strangers, the rules give study 2's numbers back to the digits printed, and
  `hier` moves by less than 4% of its range for the typical company-year (`tests/test_guidance_strangers.py`).

## 5. The opening

One command, once. It refuses without this page's hash in a public commit, writes which files it read with their hashes, and prints everything in section 3, whatever it says. New models of the whole market that are to be tested on the
sealed companies are frozen, with their hashes, before the same opening. There is no second one: afterwards the sealed companies are workshop like the rest.

**The order is fixed:** (1) this page public; (2) the reader has passed its gates on the reader group; (3) the same checks on the sealed group, by counts only, made public; (4) the opening.
**A fault of the reader found after the opening** is not mended for this test: the reports it touches are left out, the result is printed with and without them, and nothing is read again.

**What the seal is worth.** The filings are public and anybody can read them. The seal shows the order in which this project worked; it cannot show that nobody looked. The strongest test of any model here is still a forecast on record before the outcome.

## 6. Distributions of many companies at once, and totals

For models that forecast companies, industries and the market together:

- **Totals** are scored at each level by itself (company, industry, market), as growth on last year, against the plain sum at that level. No single number over the levels: the largest companies would decide it.
- **Dependence** is scored by the variogram score over pairs of companies **of the same industry**. The energy score is weak at noticing wrong correlations ([Scheuerer, Hamill 2015](https://repository.library.noaa.gov/view/noaa/22327), abstract read), and here it is close to useless: with 119
  companies it puts the exactly right model ahead of "independent" in 56% of simulated single years and 72% of seven-year means, where the variogram within industries does so in 90% and nearly always (`python -m guidance.joint_power`, [`guidance/record/joint.md`](../guidance/record/joint.md)).
  So a tie in the energy score says nothing. It is printed with that remark. Two opponents are fixed: the same forecasts for each company taken as *independent*, and taken as *moving together*. A model of dependence has to come closer than both.
- **Adding up:** forecasts that were made to add up are never compared with raw ones by the log score, which is not proper there ([Panagiotelis and others 2023](https://ideas.repec.org/a/eee/ejores/v306y2023i2p693-706.html), abstract read).
- **The market's total gives one outcome a year.** Whether its range is right cannot be shown with seven. A past year's shock can be estimated well from thousands of companies; the *next* one is drawn from a spread learned on seven to nine years, however many companies there are.

## 7. The whole market on record: fiscal 2026

After the opening, and before most fiscal years end on 31 March 2027, every company's forecast is locked like the 136 in December (`ARENA.md`, Part I), in a record of its own. The day aimed at is
15 March 2027 ([`MARKET.md`](MARKET.md)). Without the opening the lock covers the reader and workshop companies only and says so. **After 30 March 2027 there is no lock for the companies whose year ends on the 31st.**

- **Who:** companies outside the 136 whose half-year report is on file, whose annual report is not, and whose fiscal year ends after the day of the lock. Banks, insurers and brokers are shown without a forecast.
- **What:** `rest`, `share`, and `hier` as it was (section 4). A model of the whole market may stand beside them under a name of its own.
- **From which day:** each forecast uses what was on file on the day of that company's half-year report, as in the arena. Nine-month releases will be public by the time of the lock; we do not hold them and say so.
- **What decides:** once, when the year is closed (31 July 2027), the test of section 3 on that one year: U1 and U2 again, in this order, U2 only if U1 came out. The verdict is *closer that year*. It is read in July 2027, whatever the
  sealed companies said in February.
- **What it is not:** a second piece of evidence beside the arena's fiscal 2026. The same year's luck is in both, so the two records are never added up, and P1 to P3 of the arena go on by their own numbers alone.
- **As a rule**, over the years: the arena's yearly evidence, started new for these companies. The scatter it needs is that of their own seven past years, frozen at the opening. Its odds are worked out and printed before the lock.

One year stays one year, also with 3,000 companies: for revenue they are worth about twelve independent ones (section 1).

## Added on 27 December 2026: the command, and what it settles

The claims, the test and the groups above are unchanged. What follows says how the program carries them out where the text left room, and was written before any filing of these companies was fetched.

    python -m guidance.opening --hashes            # the lines this page has to hold when it becomes binding
    python -m guidance.opening --work DIR --census DIR --manifest FILE
    python -m guidance.opening --rehearse DIR      # the same command on invented companies, then a second time, which is refused

- **Named by hash:** the files of section 4, the industries of the exchange's list, and the programs between the sealed files and the verdict. The command compares every one of them each time it starts, the two files of parameters with their index, and the
  arena's code with the lock of 25 December 2026. One other byte, or a file this page does not name, and the seal stays on. Today it names none, so nothing can be opened.
- **Before the seal comes off** it also counts, from ledgers that hold no figure: every report the census names is held or listed with a reason, under 0.5% could not be got or read, under 0.5% fail a check inside the report, none stands under
  another filer's name, and next year's report states last year's figure again within 1% in at least 97% of the cases ([`MARKET.md`](MARKET.md)). Otherwise it refuses.
- **Reports that fail a check** are left out and counted, as `MARKET.md` says.
- **One business, two codes:** a sealed company that the census links to a filer of any other group, the 136 among them, is in no claim and in no group, and is printed by itself.
- **Thirds by size** are cut within each fiscal year, by last year's revenue, among the company-years of that comparison.
- **Two years that end in one fiscal year**, when a company moves its closing day, are two company-years.
- **Companies whose industry the exchange's list does not know**, most of them gone from the market, count together as one industry.
- **Once:** when the results stand, the command refuses for ever, also if somebody puts them away. If it dies after the seal is off and before anything is printed, it may be started again with the same files. If one of them has to be mended for that, its new hash
  stands on this page, in public, before the next start, and the mend under "Deviations". Every start is kept in `OPENING.json` beside the seal.
- **One count more may be printed before the opening** than section 2 lists: in how many cases, over all sealed companies together, next year's report states last year's figure again within 1%. It needs two documents of a company. It is a number of cases, never a figure or a company.

## Decided on 28 December 2026: new models in the same opening

Decided by the owner before any report of a new company had been read. The order of fetching and the two claims below are part of this page. Where sections 3 and 5 say otherwise, this section holds.

Models of the whole market ([`SCALE.md`](SCALE.md)) learn from the workshop companies. In the first plan those were to be fetched after the opening, and there is no second opening. So such
a model could never have been tried on the sealed companies. The census now says how long everything takes: about 6 hours for the reader group, 24 for the workshop, 30 for the sealed companies. The order is therefore:

1. reader group fetched, its gates passed;
2. workshop companies fetched; new models built and chosen on them;
3. new models frozen: code, settings and what they learned are files named by hash on this page, public;
4. sealed companies fetched (this may run beside 2 and 3: fetching opens nothing), their counts public;
5. one opening, for the old models and the new ones.

**The claims.** U1 and U2 stay as they are, each at 2.5%. At most one new model per figure is named, with one claim each, against `hier` and not against a simple rule:

| | Claim | Tested | At |
|---|---|---|---:|
| **N1** | Operating profit: the named new model scores better than `hier` | only if U1 came out as *also holds* | 2.5%, U1's own share passed on |
| **N2** | Revenue: the named new model scores better than `hier` | only if U2 came out as *also holds* | 2.5%, U2's own share passed on |

A share of the chance of error is passed on only when the claim that held it has been made, so the chance of any false claim among the four stays at 1 in 20 (a graph of tests that hand on their share; Bretz and others, 2009, Statistics in Medicine, not opened).
The test, the industries as clusters, the seven years and the words are those of section 3. "In the same years" holds for the new claims too.

**What it costs.** Nothing for U1 and U2. The other way, a quarter of the chance for each of four claims, would cost them: at half of the edge seen on the 136, U1 would be found in 50% of simulated markets instead of 60%, and with 0.04 in 27% instead of 35%
(`found` in `guidance/unseen_power.py`, 20,000 markets, 1.25% against 2.5%). For the new claims expect little. A new model differs from `hier` by less than `hier` does from the plain sum: with a true mean z of 0.02 to 0.03 and the scatter
borrowed from the old pairs, N1 would be found in 11% to 21% and N2 in 36% to 68%, and only where the gate before it opened. "These years cannot tell them apart" is a likely answer.

**One more cost.** The workshop companies have lived through the same seven years as the sealed ones. A model chosen on them knows how those years went in every industry. It learns only from what was filed by the day of a forecast, but whoever chose it had
seen the rest. A new model that comes out ahead in the opening has therefore been shown on other companies, in years its makers knew. The old models have the same weakness.

**The latest days.** The lock of the market is aimed at 15 March 2027 and is worthless for most companies after 30 March.

**Named on 2 January 2027**, by the rule of `SCALE.md`, Part I: for operating profit `boost`, for revenue no model. So there is N1 and no N2. The files are in `guidance/scale/frozen/`. Their hashes, and those of their programs, are among the lines that
`python -m guidance.opening --hashes` prints and that this page has to hold when it becomes binding. `SCALE.md`, Part IV, says why little is to be expected of N1.

| By | Must have happened | If not |
|---|---|---|
| 24 January | reader group fetched, gates passed | nothing else is fetched |
| 7 February | workshop companies fetched and through the same gates | new models are not in this opening |
| 21 February | sealed companies fetched, counts public | the opening moves, at most to 7 March |
| 28 February | new models frozen, this page binding and public | **the opening goes ahead with the old models only** |
| 7 March | the opening | no opening for this year's lock; the lock covers reader and workshop companies |

It fits, with one week to spare between the opening and the lock. If a date for the new models is missed, nobody waits for them: they are never tried on the sealed companies, and their test is a forecast on record for a year that has not ended, which is the
stronger one anyway.

## Deviations

None so far.
