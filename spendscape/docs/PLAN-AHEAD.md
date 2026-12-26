# Plan ahead: what was tested before it was shown

The page can draw the months to come as a fan of simulated futures and say how likely it is to stay under an amount
(`src/engine/plan.js`). This document says how that was tested. Part 1, the question and the bar, was committed before
the confirmation run; Part 2 has the results, also the ones that failed.

**Everything here is simulation.** The households are made up by the project that wrote the method. No real bank statement
was used or available, and nothing below says how the method does on one.

The statistician named here is a role inside this project, not an outside reviewer.

# Part 1. The bar (written before the confirmation run)

## 1. The question

At the end of some day of a month, from the rows a ledger has by then:

- **Do the fans hold?** Does the 80% fan of what will have been spent by the end of this month, and of 1, 3, 6 and 11 months after it,
  contain the truth about 8 times in 10?
- **Do the chances mean what they say?** Of the times the page says "7 in 10" that an amount will not be passed, is it kept 7 times in 10?
- **Is it worth having?** Is its middle no worse, and its fan better, than what the page could already
  do (the month forecasts of `forecast.js` added up) and than a rule anybody can apply (the median month times the months)?
- **Does "what if" mean what it says?** When a bill is cancelled, is the difference the page states the one that comes?

The horizons are judged one by one. One that fails is not on the page. 11 months ahead from January is the end of the year.

## 2. The households

Two simulators, 1,800 households each per seed, 4 to 40 whole months of history, cut on a random day (one time in five the last day of
a month).

1. **The first** is `bench/forecast.mjs`, which the forecast of this page was built on: nine kinds in equal numbers. *Everyday* are
   the six it calls so (steady, trend, seasonal, shift, lumpy, mixed). *Hard* are the three meant to hurt (big
   shift, strong trend, strong season).
2. **The second** (`bench/lives.mjs`) was written for this study to differ from the first and to break the method's
   assumptions: spending follows the payday, good and bad stretches last for weeks, trips are booked weeks ahead, electricity follows the
   season, rent and subscriptions go up in January, large amounts have a heavy tail. Half of its households are
   undisturbed. A quarter had a change of life three to eight months **before** the cut, a quarter have one in the six months **after** it: a job is lost,
   somebody moves, a child arrives.

The first simulator shares ideas with the method (bills on their days, regular weeks), which flatters it. The confirmation seed
draws new households from the same two simulators. It can catch a method tuned to two seeds; it cannot catch a wrong
simulator.

**What nobody can know is counted apart.** When a life changes after the day of the plan and inside its horizon, no method
that reads the past can have it inside a fan of honest width. Those cases are left out of the bar, counted, and
said on the page: the second simulator's breaks after the cut ("broken after"), and in the first simulator the
"big shift" households whose rent moves within the horizon, in the month of the cut or in the two months before it ("unseen"; a household whose shift
comes after the horizon is still a hard one there). In the first simulator this cut was made after the development seeds had been
seen, where the fan held for one in five of these cases or fewer. It is defined by what the simulator did and not by how the plan did.
Its price is printed with the results: the hard kinds with the unseen cases left in, the share of households that fall out at each horizon, and
how often the fan held for them. The sentence on the page covers both cases, a change still to come and one of the last two months.

## 3. What is compared

- **The plan:** `planView` and `simulate` as they ship, 1,000 paths, told the day of the cut.
- **The shipped forecast, added up:** for the month in progress and each month ahead, `forecastSpend`'s points added and its range ends
  added, told the same day. Adding range ends makes a range that is too wide on purpose of nobody: it is what a reader of the
  existing card can do.
- **The plain rule:** the median of the last six complete months times the months ahead, plus the usual rest of this month; its range is
  1.28 times the spread of the last twelve complete months times the square root of the months.

Units are shares of the household's typical month (the median of its last six complete ones). The interval score is Gneiting and
Raftery's (2007, from memory) at 80%, divided by the number of months.

## 4. The bar

A horizon ships only if all of these hold on the development seeds **and** on the confirmation seed:

| | |
|---|---|
| **a. The fan holds** | 75% to 90% of truths inside the 80% fan, for the everyday kinds, the hard kinds and the second simulator's undisturbed households, each on its own; **no single one of the nine kinds below 65%** ("unseen" cases left out as above), because a pooled share can hide a kind the fan fails on; and for **this month**, everyday kinds: at least 70% each for plans made on days 1 to 10, 11 to 20 and 21 to the end, because the study before this one failed late in the month |
| **b. The chances are true** | everyday kinds, for an amount drawn without looking at the plan (0.7 to 1.4 times the typical month × months): in each fifth of stated chance with 100 cases or more, what happened is within 8 points of what was stated; on average over the fifths, weighted by cases, within 5 |
| **c. The middle is no worse** | everyday kinds: mean miss at most 2% above the better of the shipped forecast and the plain rule |
| **d. The fan is worth its width** | everyday kinds: interval score not above the better of the two |
| **e. It recovers** | second simulator, a change of life three to eight months before the cut: at least 65% inside |
| **f. What if** | a monthly bill of steady price, chosen at random, cancelled: the true difference (what that merchant really went on to charge) inside the stated 80% range at least 75% of the time, all undisturbed households |

The bar stands on the point estimates. Printed beside them, with no bar: 95% intervals for every share in (a), (e) and (f), households drawn again 2,000
times; for (b) also the hard kinds and the second simulator; for (f) how often the stated range is a single number (a bill paid
already this month, a difference of 0) and the share held without those, since a point that is right by construction is no evidence.

If a horizon fails, it is not shown, and the page says which were tested and failed. Horizons between two that pass (2, 4 and 5
months) are shown; nothing beyond the longest that passes is.

**Seeds.** Development: 11 and 12, as often as needed; every constant of the method was settled on them. Confirmation: nobody chooses it.
It is the first seven hexadecimal digits, read as a number, of the commit on the round's trunk that lands the method, the study and this bar
(afde4c4 would be 184411332). Run **once**, with 1,000 paths. The study's code and the method's are identified by the hashes in the
result files, the row files by theirs in Part 2, and a second program that shares no code with the study counts them again
(`tokyo-comps/lab/household/plan_check.py`).

Signed by the round's statistician (STATS), 25 December 2026, before the confirmation run.

**What I expect.** This month and 1, 3 and 6 months pass; 11 months fails (a), because one width cannot serve both simulators that far out: on the development seeds the
fan was already too wide for the second simulator there while it was right for the hard kinds. Most in doubt: (a) for the hard kinds at 6 months, about two points
above its limit.

## 5. What is never claimed

That any of this holds on a real ledger; that a fan can see a change of life coming; that the record the page prints for one
person (a dozen or two overlapping plans) proves anything about that person. It is shown because it is what there is.

# Part 2. Results

## 6. The confirmation run

Seed 171224718, read from trunk commit a34ae8e, run once on 25 December 2026 with 1,000 paths, from a clean export of that commit. 3,600 households,
none without a plan. **This month and 1, 3 and 6 months ahead pass all six conditions. 11 months ahead fails (a):** its fan held for
94.2% of the second simulator's undisturbed households, above the 90% the bar allows, while it was right for the others. So the page
shows six months after the month in progress and nothing beyond.

| to the end of |  | a held | b chances | c middle | d score | e after a break | f one bill | passes |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| this month | bill: 99.1% of 2257 | yes | yes | yes | yes | yes | yes | **yes** |
| 1 ahead | bill: 96.8% of 3036 | yes | yes | yes | yes | yes | yes | **yes** |
| 3 ahead | bill: 93.9% of 2863 | yes | yes | yes | yes | yes | yes | **yes** |
| 6 ahead | bill: 91.9% of 2606 | yes | yes | yes | yes | yes | yes | **yes** |
| 11 ahead | bill: 89.1% of 2546 | NO | yes | yes | yes | yes | yes | **NO** |

Every row of the first table is one group of households; the shares in bold are those of the bar, with 95% intervals. Misses are shares
of a typical month, interval scores are per month of the horizon, and for both smaller is better.

| to the end of | households | n | 80% fan held | below / above | shipped, added up | plain rule | miss: plan | shipped | plain | interval score: plan | shipped | plain |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| this month | everyday | 866 | **84.8%** (82.3% to 87.1%) | 5.5% / 9.7% | 84.3% | 83.4% | 0.074 | 0.081 | 0.087 | 0.431 | 0.482 | 0.552 |
| this month | hard | 428 | **80.1%** (76.4% to 83.9%) | 9.1% / 10.7% | 81.5% | 84.8% | 0.077 | 0.082 | 0.091 | 0.425 | 0.472 | 0.541 |
| this month | second | 963 | **80.6%** (78.0% to 83.0%) | 12.4% / 7.1% | 76.9% | 80.4% | 0.126 | 0.131 | 0.134 | 0.673 | 0.708 | 0.734 |
| this month | broken before | 322 | **84.2%** (80.1% to 88.2%) | 13.7% / 2.2% | 77.3% | 92.5% | 0.101 | 0.105 | 0.111 | 0.487 | 0.528 | 0.648 |
| this month | unseen | 13 | **69.2%** (46.2% to 92.3%) | 23.1% / 7.7% | 61.5% | 84.6% | 0.118 | 0.149 | 0.149 | 0.850 | 0.938 | 0.985 |
| 1 ahead | everyday | 1200 | **85.0%** (83.0% to 86.9%) | 5.4% / 9.6% | 90.3% | 78.4% | 0.151 | 0.158 | 0.170 | 0.613 | 0.716 | 0.773 |
| 1 ahead | hard | 568 | **81.5%** (78.3% to 84.5%) | 8.3% / 10.2% | 90.0% | 74.5% | 0.167 | 0.188 | 0.206 | 0.644 | 0.749 | 0.832 |
| 1 ahead | second | 1268 | **83.2%** (81.2% to 85.3%) | 8.8% / 8.0% | 83.7% | 72.6% | 0.221 | 0.233 | 0.240 | 0.765 | 0.852 | 0.874 |
| 1 ahead | broken before | 450 | **82.7%** (79.1% to 86.0%) | 11.3% / 6.0% | 88.4% | 87.1% | 0.215 | 0.220 | 0.234 | 0.755 | 0.893 | 0.954 |
| 1 ahead | unseen | 32 | **40.6%** (21.9% to 59.4%) | 31.3% / 28.1% | 28.1% | 40.6% | 0.390 | 0.496 | 0.478 | 1.846 | 2.161 | 2.241 |
| 1 ahead | broken after | 82 | **40.2%** (29.3% to 51.2%) | 4.9% / 54.9% | 42.7% | 31.7% | 0.968 | 0.972 | 0.974 | 4.875 | 4.767 | 5.448 |
| 3 ahead | everyday | 1200 | **82.7%** (80.6% to 84.9%) | 6.3% / 11.0% | 94.1% | 67.9% | 0.292 | 0.319 | 0.333 | 0.438 | 0.589 | 0.577 |
| 3 ahead | hard | 551 | **80.4%** (77.1% to 83.7%) | 9.8% / 9.8% | 93.3% | 59.9% | 0.301 | 0.395 | 0.446 | 0.444 | 0.619 | 0.737 |
| 3 ahead | second | 1112 | **84.8%** (82.6% to 86.9%) | 7.5% / 7.7% | 91.6% | 61.3% | 0.406 | 0.446 | 0.459 | 0.565 | 0.697 | 0.683 |
| 3 ahead | broken before | 450 | **80.7%** (77.1% to 84.2%) | 12.4% / 6.9% | 94.4% | 74.4% | 0.462 | 0.463 | 0.477 | 0.637 | 0.834 | 0.771 |
| 3 ahead | unseen | 49 | **14.3%** (6.1% to 24.5%) | 40.8% / 44.9% | 30.6% | 10.2% | 1.088 | 1.279 | 1.269 | 2.146 | 2.106 | 2.811 |
| 3 ahead | broken after | 238 | **52.1%** (45.8% to 58.4%) | 9.2% / 38.7% | 63.0% | 38.2% | 1.021 | 1.058 | 1.055 | 1.715 | 1.668 | 2.248 |
| 6 ahead | everyday | 1200 | **82.3%** (80.1% to 84.4%) | 6.0% / 11.7% | 95.5% | 55.6% | 0.478 | 0.556 | 0.578 | 0.364 | 0.562 | 0.524 |
| 6 ahead | hard | 506 | **79.4%** (75.9% to 83.0%) | 8.9% / 11.7% | 95.3% | 49.8% | 0.514 | 0.816 | 0.917 | 0.377 | 0.623 | 0.919 |
| 6 ahead | second | 900 | **88.1%** (86.0% to 90.2%) | 6.6% / 5.3% | 95.0% | 54.2% | 0.639 | 0.702 | 0.723 | 0.488 | 0.654 | 0.592 |
| 6 ahead | broken before | 450 | **83.6%** (80.0% to 86.9%) | 10.2% / 6.2% | 95.6% | 68.0% | 0.815 | 0.810 | 0.836 | 0.587 | 0.820 | 0.717 |
| 6 ahead | unseen | 94 | **20.2%** (12.8% to 28.7%) | 36.2% / 43.6% | 46.8% | 12.8% | 1.704 | 1.912 | 1.917 | 1.778 | 1.533 | 2.370 |
| 6 ahead | broken after | 450 | **55.3%** (50.7% to 60.0%) | 13.6% / 31.1% | 76.2% | 26.4% | 1.317 | 1.432 | 1.438 | 1.019 | 0.976 | 1.532 |
| 11 ahead | everyday | 1200 | **83.8%** (81.7% to 85.8%) | 4.8% / 11.3% | 96.5% | 46.6% | 0.762 | 0.938 | 0.973 | 0.323 | 0.547 | 0.525 |
| 11 ahead | hard | 446 | **78.3%** (74.2% to 82.1%) | 11.4% / 10.3% | 95.3% | 39.2% | 0.977 | 1.882 | 2.095 | 0.398 | 0.709 | 1.381 |
| 11 ahead | second | 900 | **94.2%** (92.8% to 95.7%) | 3.1% / 2.7% | 96.3% | 47.7% | 1.004 | 1.091 | 1.113 | 0.470 | 0.632 | 0.542 |
| 11 ahead | broken before | 450 | **82.9%** (79.3% to 86.2%) | 10.7% / 6.4% | 96.9% | 58.7% | 1.405 | 1.388 | 1.423 | 0.581 | 0.806 | 0.731 |
| 11 ahead | unseen | 154 | **13.0%** (7.8% to 18.2%) | 42.9% / 44.2% | 50.0% | 3.9% | 3.091 | 3.308 | 3.309 | 1.859 | 1.386 | 2.452 |
| 11 ahead | broken after | 450 | **55.3%** (50.7% to 59.6%) | 20.4% / 24.2% | 76.4% | 17.8% | 2.187 | 2.323 | 2.337 | 0.873 | 0.826 | 1.466 |

What can be read off it:

- **The fan holds a little more often than it says.** 79% to 88% inside the 80% fan over the three pools up to six months ahead.
- **Its middle is closer than what the page could do before**, in every pool and at every horizon that ships: 4% (this month, second simulator) to 37% (six months, hard
  kinds) less than the shipped forecast added up. On simulated households, by the project that wrote both.
- **After a change of life it is no closer than the shipped forecast** (0.815 against 0.810 of a typical month at six months), though its fan still held.
- **From one month ahead on, adding up the ends of month ranges is too cautious and the plain rule too bold:** they held 84% to 96% and 50% to 78% of the time over the same pools.

## 7. By kind, by part of the month, and what fell out

| 80% fan held, by kind | this month | 1 ahead | 3 ahead | 6 ahead | 11 ahead |
|---|---|---:|---:|---:|---:|
| steady | 84.7% (78.1% to 90.5%) of 137 | 87.0% (82.0% to 91.5%) of 200 | 87.0% (82.0% to 91.5%) of 200 | 86.0% (81.0% to 90.5%) of 200 | 87.5% (83.0% to 92.0%) of 200 |
| trend | 84.9% (79.1% to 90.6%) of 139 | 88.5% (84.0% to 92.5%) of 200 | 81.5% (76.0% to 86.5%) of 200 | 82.0% (76.5% to 87.0%) of 200 | 82.5% (77.0% to 87.5%) of 200 |
| seasonal | 87.4% (81.8% to 92.3%) of 143 | 85.5% (80.5% to 90.5%) of 200 | 83.0% (77.5% to 88.5%) of 200 | 85.5% (80.5% to 90.5%) of 200 | 89.5% (85.0% to 93.5%) of 200 |
| shift | 86.5% (80.4% to 91.9%) of 148 | 82.5% (77.5% to 87.5%) of 200 | 86.5% (81.5% to 91.0%) of 200 | 83.0% (77.5% to 88.0%) of 200 | 78.5% (72.5% to 84.0%) of 200 |
| lumpy | 83.3% (77.3% to 89.3%) of 150 | 80.5% (75.0% to 86.0%) of 200 | 76.0% (69.5% to 81.5%) of 200 | 77.0% (70.5% to 82.5%) of 200 | 82.0% (77.0% to 87.5%) of 200 |
| mixed | 81.9% (75.2% to 87.9%) of 149 | 86.0% (81.5% to 90.5%) of 200 | 82.0% (76.5% to 87.0%) of 200 | 80.5% (75.0% to 86.0%) of 200 | 83.0% (78.0% to 88.0%) of 200 |
| big shift | 84.2% (77.4% to 90.2%) of 133 | 86.9% (81.5% to 91.7%) of 168 | 81.5% (74.8% to 87.4%) of 151 | 80.2% (72.6% to 86.8%) of 106 | 87.0% (76.1% to 95.7%) of 46 |
| strong trend | 78.8% (72.2% to 84.8%) of 151 | 84.5% (79.5% to 89.5%) of 200 | 78.0% (72.0% to 83.5%) of 200 | 77.0% (71.0% to 83.0%) of 200 | 66.0% (59.5% to 72.5%) of 200 |
| strong season | 77.8% (70.8% to 84.0%) of 144 | 74.0% (68.0% to 80.0%) of 200 | 82.0% (76.0% to 87.0%) of 200 | 81.5% (76.0% to 86.5%) of 200 | 88.5% (83.5% to 92.5%) of 200 |
| the hard kinds with the unseen | 79.8% (76.2% to 83.4%) of 441 | 79.3% (75.8% to 82.5%) of 600 | 75.0% (71.5% to 78.3%) of 600 | 70.2% (66.3% to 74.0%) of 600 | 61.5% (57.7% to 65.3%) of 600 |
| left out as unseen: first simulator (of big shift) | 1.0% (8.9%) | 1.8% (16.0%) | 2.7% (24.5%) | 5.2% (47.0%) | 8.6% (77.0%) |
| left out as broken after: second simulator | 0.0% | 4.6% | 13.2% | 25.0% | 25.0% |

| this month, everyday kinds, made on day | 80% fan held |
|---|---|
| 1 to 10 | 85.6% (81.3% to 89.5%) of 305 |
| 11 to 20 | 86.6% (82.7% to 90.0%) of 329 |
| 21 to the end | 81.0% (75.9% to 86.2%) of 232 |

**Nobody could know.** Up to six months ahead 958 cases were left out of (a) because a life changed inside the horizon, or in the last months before the
cut in the first simulator. The fan held for 454 of them (47%): 406 of 770 (53%) where a job was lost, somebody moved or a child
arrived, and 48 of 188 (26%) where spending halved or doubled. Leaving out the plans for this month, the last is 39 of 175 (22%). The page prints 53% and 22%.

## 8. The chances

| to the end of | households | stated under 20%: happened (n) | stated 20 to 40%: happened (n) | stated 40 to 60%: happened (n) | stated 60 to 80%: happened (n) | stated over 80%: happened (n) | apart on average |
|---|---|---:|---:|---:|---:|---:|---:|
| this month | everyday | 5.6% → 7.1% (14) | 30.8% → 11.1% (9) | 50.5% → 61.1% (18) | 73.1% → 82.1% (39) | 95.5% → 95.9% (786) | 1.3% |
| this month | hard | 2.4% → 0.0% (10) | 30.4% → 66.7% (3) | 45.4% → 50.0% (2) | 71.3% → 88.2% (17) | 95.8% → 93.7% (396) | 3.0% |
| this month | second | 6.6% → 66.7% (3) | 31.5% → 36.4% (11) | 53.0% → 66.2% (65) | 71.5% → 78.8% (236) | 91.0% → 93.2% (648) | 4.4% |
| 1 ahead | everyday | 5.9% → 1.9% (206) | 30.7% → 30.6% (72) | 50.1% → 53.8% (104) | 71.2% → 75.2% (153) | 93.5% → 94.0% (665) | 1.8% |
| 1 ahead | hard | 4.6% → 4.7% (107) | 30.2% → 33.3% (36) | 49.2% → 45.7% (46) | 69.8% → 71.3% (87) | 93.9% → 90.1% (292) | 2.7% |
| 1 ahead | second | 11.0% → 11.1% (144) | 30.4% → 30.7% (176) | 49.4% → 45.7% (184) | 70.7% → 73.0% (256) | 90.8% → 93.1% (508) | 2.0% |
| 3 ahead | everyday | 3.3% → 1.8% (334) | 30.1% → 22.6% (93) | 49.8% → 53.8% (106) | 70.4% → 73.4% (124) | 94.6% → 93.0% (543) | 2.4% |
| 3 ahead | hard | 3.7% → 4.6% (175) | 29.8% → 30.8% (39) | 51.2% → 54.0% (50) | 71.7% → 72.1% (61) | 93.7% → 94.2% (226) | 0.9% |
| 3 ahead | second | 6.7% → 2.7% (263) | 28.7% → 28.3% (145) | 51.0% → 56.8% (125) | 70.5% → 72.8% (169) | 91.7% → 91.5% (410) | 2.1% |
| 6 ahead | everyday | 2.9% → 1.8% (434) | 29.6% → 22.0% (82) | 50.8% → 48.8% (84) | 69.6% → 73.6% (110) | 94.8% → 93.9% (490) | 1.8% |
| 6 ahead | hard | 3.2% → 1.6% (186) | 29.9% → 18.8% (32) | 51.3% → 35.7% (42) | 70.8% → 74.5% (47) | 94.7% → 96.0% (199) | 3.4% |
| 6 ahead | second | 6.2% → 2.4% (245) | 29.8% → 30.7% (114) | 50.1% → 52.3% (88) | 69.9% → 81.5% (151) | 92.2% → 95.4% (302) | 4.3% |
| 11 ahead | everyday | 3.1% → 2.3% (443) | 29.8% → 33.7% (83) | 51.1% → 55.6% (81) | 70.9% → 74.7% (99) | 95.0% → 94.5% (494) | 1.4% |
| 11 ahead | hard | 2.9% → 4.1% (194) | 29.2% → 37.1% (35) | 48.4% → 50.0% (38) | 70.1% → 75.6% (41) | 94.2% → 97.8% (138) | 2.9% |
| 11 ahead | second | 6.5% → 3.6% (275) | 29.8% → 25.2% (103) | 50.8% → 57.0% (107) | 70.8% → 85.3% (143) | 91.4% → 98.5% (272) | 6.6% |

With at least 100 cases in a fifth, everyday kinds, the largest distance is 4 points, and the average is 1 to 2. For the second simulator, on
which there was no bar, chances between 60% and 80% are understated at six months: when the page says 7 in 10, 8 in 10 happened.

## 9. What if

| one bill cancelled | held | the range is one number | held without those |
|---|---|---:|---:|
| this month | 99.1% (98.7% to 99.4%) of 2257 | 98.8% | 92.6% (81.5% to 100.0%) of 27 |
| 1 ahead | 96.8% (96.2% to 97.5%) of 3036 | 93.8% | 92.6% (88.9% to 96.3%) of 189 |
| 3 ahead | 93.9% (93.0% to 94.8%) of 2863 | 79.7% | 92.4% (90.4% to 94.5%) of 582 |
| 6 ahead | 91.9% (90.8% to 92.9%) of 2606 | 64.3% | 89.8% (87.8% to 91.5%) of 931 |
| 11 ahead | 89.1% (87.9% to 90.3%) of 2546 | 54.5% | 88.3% (86.5% to 90.2%) of 1158 |

Most stated ranges are a single number, because most prices do not move and a bill paid already cannot. They are right by construction
wherever the simulator does not end the subscription. The last column is the evidence: 90% to 93% where the range has a width, up to six months ahead.

## 10. The development seeds

| to the end of | everyday: seed 11 / 12 | hard | second, undisturbed | worst single kind | chances apart, everyday | passes: 11 / 12 |
|---|---:|---:|---:|---:|---:|---:|
| this month | 85.1% / 82.8% | 81.6% / 84.5% | 83.1% / 81.6% | 78.3% / 77.0% | 0.9% / 1.6% | yes / yes |
| 1 ahead | 83.3% / 84.9% | 81.7% / 80.3% | 83.3% / 83.0% | 77.0% / 75.0% | 1.4% / 2.9% | yes / yes |
| 3 ahead | 83.1% / 83.0% | 79.0% / 79.9% | 85.3% / 84.3% | 76.5% / 78.2% | 2.1% / 1.1% | yes / yes |
| 6 ahead | 83.5% / 84.0% | 79.4% / 77.4% | 88.6% / 86.6% | 74.5% / 73.4% | 1.3% / 1.1% | yes / yes |
| 11 ahead | 85.2% / 84.7% | 79.1% / 77.9% | 92.0% / 91.6% | 66.5% / 63.8% | 3.0% / 2.3% | NO / NO |

The same code. Every constant was chosen on these, so they show what the method was tuned to and nothing more.

## 11. Counted twice

`tokyo-comps/lab/household/plan_check.py` shares no code with the study and works out every share and verdict again from the row file; a
test holds the two to each other. The row files (SHA-256):

| seed | rows |
|---|---|
| 171224718 | `85888ed5f89f99595d17c5ed89a895254290f889db1e686d36da15b62689af18` (in the repository, `tokyo-comps/lab/out/household/plan/`) |
| 11 | `72344cdabdfb868dfc32f5a701fe49c707ced92b63c6df2498e97b3ace8ecbfb` |
| 12 | `d2d550cd74afdc52cf61200d8d1f282b483d057def3f1a771404607c6abce5e1` |

`node bench/plan-study.mjs --households=1 --seed=… --n=1800 --out=DIR` makes any of them again in some minutes.

The code that makes the futures (`planView`, `simulate`) is that of the confirmation run; a test pins some of its futures, so that a change of the
method cannot pass for the tested one. What the page draws around them has changed since, after a colleague used it.

## 12. What this does not show

- **That it holds on a real ledger.** Both simulators were written here. Real statements have merchants with changing names, several accounts, cash and
  refunds; none was tested.
- That the first simulator is a hard test: it shares ideas with the method. The second is the better witness, and its author is the same.
- That a chance is right for one person. It is right on average over made-up people.
- That the fan is as narrow as it could be. No other simulator of paths was tried against it.
