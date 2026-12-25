# Plan ahead: what was tested before it was shown

The page can draw the months to come as a fan of simulated futures and say how likely it is to stay under an amount
(`src/engine/plan.js`). This document says how that was tested. Part 1, the question and the bar, was committed before
the confirmation run; Part 2 has the results, also the ones that failed.

**Everything here is simulation.** The households are made up by the project that wrote the method. No real bank statement
was used or available, and nothing below says how the method does on one.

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
