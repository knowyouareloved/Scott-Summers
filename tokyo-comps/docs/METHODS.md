# What can 24 companies tell you about multiples?

*Not investment advice: nothing here says a share is cheap or dear.*

Every number below comes from `python -m research.study --simulate` or `node research/changes.mjs`, on the
filings and the 4 December 2026 prices committed in this repo. The website computes the same figures in
JavaScript, and a test checks that the two implementations agree.

## In short

1. **How you build EV matters more than which average you take.** Toyota trades at 12.5x EV/EBITDA on the usual
   formula and at 6.5x once its finance arm and its stakes in other companies are taken out of both sides.
2. **The answer often depends on who is in the peer set.** Of the 73 comparisons we can test, 16 change sides when
   a single peer is left out, and another 12 change for more than a tenth of the possible peer sets.
3. **This sample cannot say which multiple prices companies best.** No difference survives a fair test, and with
   five sectors none could.
4. **Companies with a higher return on equity do have a higher P/B here,** but one year of ROE explains only about
   a third of the differences.

## Data

There are 24 companies in 5 sectors: autos 6, trading houses 5, electronics 5, retail 5, telecom 3. Each has one
annual report from EDINET. The accounts are 3 to 9 months older than the prices. The extra items for the EV bridge
are in `data/research/bridge.json`, each with the XBRL element or the sentence it came from. The 34 companies
added to the universe have no data yet, so they are not in this study.

## 1. The EV bridge

**The rule.** The top and the bottom of a multiple must describe the same assets.

| Multiple | Left in | Taken out, and why |
|---|---|---|
| EV/Sales, EV/EBITDA | debt, leases whose cost sits in D&A, minorities, preferred shares, pension deficit | cash and short-term investments; associates, because their profit is in neither sales nor EBITDA |
| P/E, P/B | nothing to adjust | net income and equity already include associates |

An *associate* is a company held at roughly 20 to 50%. Its profit never reaches EBITDA, but the market cap includes
what the stake is worth.

**Three views** (`src/bridge.js`):

- **Simple:** market cap + debt + minorities + preferred shares − cash. This is the headline on the site.
- **Adjusted:** simple − associates + pension deficit − short-term investments, all at book value.
- **Industrial:** adjusted, with the finance arm out of both EV and EBITDA. A carmaker's finance arm borrows in
  order to lend to car buyers, so its debt is raw material, as a bank's is.

**The simple view breaks the rule for carmakers,** and we show it only because most tables do. Our test for a lease
is whether its cost was already deducted before EBITDA. Apply it to the finance arm. Toyota's note on borrowings says
the interest of the finance business is booked in the cost of financing operations (¥3,080bn), which sits above
operating income. So EBITDA is already after that interest, while the simple EV still carries the ¥40.9tn of debt it
is paid on: the same cost twice. The other side is inflated too, because ¥920bn of Toyota's D&A is the finance arm's,
mostly the wear of cars it leases out. That behaves more like a cost of goods than like a factory's depreciation.
Leaving it out for one maker and not for another would be worse, so every maker's EBITDA has it in the first two
views, and none in the third.

| EV/EBITDA | Simple | Adjusted | Industrial |
|---|---|---|---|
| Toyota | 12.5x | 11.8x | **6.5x** |
| Honda | 13.1x | 12.5x | n/m |
| Nissan | 11.6x | 9.8x | n/m |
| AEON | 11.3x | 11.3x | 10.8x (partial) |
| Seven & i | 7.4x | 7.2x | 7.4x (partial) |

Without their finance arms Honda and Nissan earned an EBITDA close to zero, so the multiple has no meaning and we
show n/m below 1% of sales. Only Toyota publishes a full split balance sheet. For the others some parts are
missing or estimated, and the code lists which:

- **Honda:** the finance arm's cash is unknown; its equity is estimated as loans and leased cars less debt.
- **Nissan:** the finance arm's equity is unknown and stays inside EV.
- **AEON and Seven & i:** the finance arm's cash and equity are both unknown.

**What each adjustment does on its own** (change in EV, simple view = 100%):

| Adjustment | Companies with a figure | Typical size | Where it is largest |
|---|---|---|---|
| Associates out | 23 | 4.6% | Mazda −73% (its EV is only ¥228bn), then Marubeni −35%, Mitsui −30%, Sumitomo −28% |
| Pension deficit in | 20 | 0.9% | Mazda +26%, NTT +2.4% |
| Minorities at the parent's P/E instead of book | 20 | 3.8% | AEON +18%, SoftBank Corp. +11%, Mitsubishi Corp. +8% |
| Finance arm out | 5 | 58% | Honda −101%, Nissan −98%, Toyota −58% |

The minorities row is an illustration, not a correction: a listed subsidiary deserves its own market value, which
the filing doesn't give. It does show that "minorities at book" is a real assumption. Short-term investments are
tagged in the committed facts for Fast Retailing only (−3.4%); the next data refresh should bring more.

## 2. Averages and ranges with four to six peers

**Median or harmonic mean?** The harmonic mean averages earnings yields (E/P) and turns the result back into a
multiple. For peers at 10x, 20x and 45x the plain mean is 25.0x, the median 20x and the harmonic mean 17.4x. We
simulated 40,000 peer sets around a true median of 1:

| Peers, spread | Median: bias | Harmonic: bias | Mean: bias | Median: error | Harmonic: error |
|---|---|---|---|---|---|
| 5, moderate (σ 0.4) | +2% | −5% | +8% | 0.21 | 0.20 |
| 5, wide (σ 0.8) | +10% | −15% | +38% | 0.43 | 0.46 |

*(σ is the spread of log multiples; the error is the typical log distance from the truth.)* The plain mean is the
one to avoid. Between the other two there is little to choose, so the site keeps the median, which people know and
which also works for multiples near zero.

**There is no 95% interval.** Each peer has an even chance of lying above the true median. So the whole range from
lowest to highest misses it with probability 2 × ½ⁿ, whatever the distribution:

| Peers | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|
| Confidence of the full range | 50% | 75% | 87.5% | 93.75% | 96.9% |

**The bootstrap does not help.** It redraws the same few peers. For five peers or fewer, its "95% interval" for
the median is exactly the lowest and highest peer (we check this over all resamples), so the label promises more
than the 93.75% or less it delivers.

**What we do instead.** With 5 peers there are 26 peer sets of two or more, so `src/fragility.js` tries them all
and says in words what happens. Results over 24 companies and 4 multiples:

| Result | Meaning | Count |
|---|---|---|
| Unanimous | same side of every single peer | 29 |
| Steady | at least 90% of peer sets agree | 16 |
| Fragile | no single peer flips it, but over 10% of peer sets do | 12 |
| Flips | leaving out one peer changes the answer | 16 |
| Too few or not usable | fewer than 3 peers, or no usable price | 23 |

The 90% line is our choice, not a statistical threshold. The check also covers only the listed peers: a different
list of candidates could change any of these.

## 3. Which multiple prices these companies best?

We price each company from the median multiple of the others in its sector and compare with the market. The error
is ln(implied price ÷ actual price), so twice and half are equally wrong. An error of 0.29 means off by a factor
of 1.34. If a method leaves no value for shareholders, it counts as the worst error instead of being dropped.

| Multiple | Companies | Failures | Typical error | 95%+ range for it |
|---|---|---|---|---|
| EV/Sales | 24 | 0 | 0.29 | 0.12 to 0.72 |
| EV/EBITDA | 18 | 2 | 0.33 | 0.09 to 0.88 |
| P/B | 24 | 0 | 0.35 | 0.18 to 0.74 |
| P/E | 21 | 0 | 0.44 | 0.24 to 0.63 |

**The sample can't tell them apart.** The clearest pair is EV/EBITDA against P/E: closer for 11 of 15 companies,
p = 0.12. That is before allowing for having looked at six pairs; after Holm's correction it is 0.71. Even that is
optimistic, because companies in a sector share peers and are not independent. Counting sectors is fairer, and
five sectors out of five would still only give p = 0.0625. No result could have passed.

**Better definitions did not measurably price better either.** The industrial view halves the typical EV/EBITDA
error (0.33 to 0.15), but partly because Honda and Nissan drop out of it. On the 16 companies both views can
price it is closer for 9 and further off for 7 (p = 0.80). The reason to prefer it is that it is consistent, not
that this sample proves it.

By sector, EV/EBITDA comes close in retail and electronics (0.09) and fails in autos (2.86), where the simple
EV of three companies is mostly car loans.

## 4. Fundamentals

**P/B and ROE.** If a company earned the same ROE forever, grew at *g*, and shareholders required *r*, then
P/B = (ROE − g) ÷ (r − g). So P/B above 1 goes with ROE above *r*. Across the 24 companies:

- The fitted line has a slope of 12.8, an R² of 0.34 and a rank correlation of 0.63.
- Leaving out one company moves the slope between 8.9 (without Fast Retailing) and 15.6 (without Sony, whose loss
  comes from spinning off its finance business).
- Leaving out a whole sector moves it between 8.7 and 16.3.

**Implied cost of equity.** The same formula can be solved for *r*. With g = 0 it is simply net income ÷ market
cap, the P/E upside down, so it adds nothing to the P/E. It runs from 2.2% (Fast Retailing, AEON) to 10.7%
(Suzuki). Those are not anyone's required returns: they mostly show where this year's profit is unusual or
growth is expected.

**EV/EBITDA and margin.** No relationship is visible (R² 0.07, 18 companies). Growth is not tested, because the
committed facts hold one year only.

## Next year, in plain words

The page has a section on the next fiscal year. The full protocol, with its hypotheses and results, is in
[RESEARCH.md](RESEARCH.md). This is what a reader of the page needs.

- **What is forecast.** Sales, operating margin and operating profit, one and two fiscal years ahead. Net profit and
  depreciation are not, so there is no forward P/E and no forward EV/EBITDA. Share prices are never forecast.
- **What the range means.** It is built to hold 8 times in 10. That is about many forecasts, not about this one: if it
  worked as built, 8 of 10 outcomes would land inside ranges made this way, and 2 would not.
- **How the promise is checked.** Go back to the day an old annual report was filed. Use only what had been filed by
  then, make the forecast, and look up what the next report said. Do this for every company and year there is, and
  count. That count is printed under every range. If it is under 7 or over 9 in 10, no range is shown.
- **Which count decides.** The one over all companies, by a rule set before the test. A sector's own count is printed
  beside it when the sector has at least 20 earlier forecasts over 4 years, but it does not decide: with a few dozen
  forecasts a sound range can look bad, or a poor one good, by luck. So a sector that held 47 of 49 still carries the
  warning that ranges ran somewhat too narrow. And a sector whose own count is under 7 in 10 (railways: 40 of 84)
  still gets its range, with the sentence that for this sector it should not be read as 8 in 10.
- **What came out in December 2026.** The ranges held about 7 times in 10, not 8, so the page calls them somewhat too
  narrow. For next year's sales it was just under 7, so the page gives no range there. And no model could be shown to beat simple rules
  such as "next year is like this year" over seven or eight years of tests, which could only have seen a large edge.
- **Why so many companies prove so little.** All of them live through the same year. If the yen moves, all forecasts
  miss together. Forty companies over four years are closer to four tests than to a hundred and sixty, so the page
  prints the years as well.
- **Where a range comes from.** From how far the same method missed before, not from a formula that assumes how the
  misses are shaped.
- **A forward multiple** is today's enterprise value divided by next year's figure. The figure is a range, so the
  multiple is one too, and the good year gives the low multiple.
- **Which doubt is bigger?** Two things are unsure when a company is priced on next year: which peer to compare with
  and what the year brings. The page moves one at a time. It is arithmetic on a multiple, not a guess at the price.

## This year so far, in plain words

The page has a section on the fiscal year that is running now. The full protocol, with its hypotheses, results and
limits, is in [NOWCAST.md](NOWCAST.md). This is what a reader of the page needs.

- **What is shown.** For sales and for operating profit: what the company has reported since the year began (the
  figures of its quarterly or half-year reports, each with the document it was read from), and a range for the full
  year. The range is made again each time a report is filed: on the day last year's annual report came out ("start
  of the year"), and after the first-quarter, half-year and third-quarter reports where they exist. No quarterly
  report has been filed with EDINET for quarters starting on or after 1 April 2024, so a year since then has one
  in-year report there, the half-year report, and the section has two rows.
- **Whose arithmetic it is.** Ours, from statutory filings alone. Most listed companies publish their own forecast for
  the year. None of those are in this project's data. The range has not been compared with
  the company's forecast and does not stand for it, and the page says so directly under the range.
- **What the count beside a range counts.** Ranges made the same way AT THE SAME POINT of earlier years, over all the
  companies tested: "618 of 825 held after the half-year report" (sales). Ranges made at different points of the year
  held differently often (for sales 60% after the first quarter, 75% after the half year), so one count for all of
  them would hide that. Each point has its own count, and where the count comes from two kinds of year (with quarterly reports, with a half-year report only)
  both are printed.
- **When no range is shown.** Where fewer than 100 earlier ranges, or fewer than 4 fiscal years, could be checked at
  that point, and where fewer than 7 or more than 9 in 10 held. These limits were set before the test. The reported
  figures stay; so does the plain sum "reported so far + what the remaining months brought last year", marked as
  addition and not as a tested forecast.
- **The start of the year has no range today.** Made on the day of last year's annual report, the ranges held 633 of
  914 times for sales and 646 of 931 for operating profit (69.3% and 69.4%), just under the limit. The page then
  shows the middle estimate, the count and the reason. For nearly every company that middle is last year's result,
  because the start-of-year rule expects no change.
- **Why the section above shows a profit range for the same year.** "What next year may bring" makes the same forecast
  on the same day. The range around it is drawn from past misses, and the two studies collected different sets of
  them: the second also counts the early years in which the first had no forecast yet. The first study's ranges held
  563 of 799 times (70.5%), just over the limit of 70%; the second's held 646 of 931 (69.4%), just under it. Each
  section keeps the limit it was registered with. A reader should take both the same way: such a range holds about
  7 times in 10, not 8.
- **Which count decides.** The one over all companies. A sector's own count is printed from 20 ranges over 4 years
  on, and never decides. If a sector's own count is under 7 in 10, the page says that for this sector the range
  should not be read as 8 in 10.
- **How much of a narrow range is only the calendar.** Any range for a full year narrows as the year goes on, because
  the months already reported are no longer guessed. The section takes that part out by subtraction, for sales: it
  asks how wide the range would be now if it were as wide, for each yen still to come, as it was at the start for each
  yen of the whole year. What is left over, if anything, is the range for the remaining months being tighter. While
  the start has no range there is nothing to subtract from: the page then says how much is reported and how wide the
  range is for what is still to come, and gives what the study measured over 825 company-years: after the half-year
  report the plain sum's error for sales was 50% of the error of "no change" at the start of the year, with 52% of the
  year still unreported. For profit the sum is not done, because profit reported so far is no floor: a later quarter can lose money.
- **The plainest rule stands beside it.** "Reported so far + the rest of last year" is addition. Its range at the
  same point, and its own count, are printed next to the range shown. Today the range shown IS that sum, because
  no method tested could be shown to beat all five simple rules, the bar set before the data were read. The sum is not
  the closest of the five for sales: dividing what is reported by the company's usual share of the year made the error
  23% smaller after the half-year report. The sum was fixed before that was known, so it stays, and the page says so.
  Adding last year's remaining months expects no growth, so the sum's middle is on the low side for sales: at the half
  year the full-year figure ended above it in 610 of 825 past cases (74%). The page says that beside the middle.
- **What not to conclude.** That the range is the company's guidance, or better than it (never compared). That a
  narrow range late in the year shows skill (most of it is reported months). That a count over a handful of years
  describes a year unlike any of them. That any of this says where a share price will go: nothing here forecasts
  prices, and nothing is advice.
- **Made-up and old data.** A file of test data is marked in a red frame in the section and inside each picture. The
  section prints the day its reports go up to, and flags the file once that day is more than two months back. Three
  months after a fiscal year has ended, or once its annual report is on the page, the year is no longer shown here.

## 5. Are the numbers comparable?

- **Goodwill.** Japanese GAAP writes goodwill off every year; IFRS doesn't. Adding it back moves Seven & i's P/E
  from 17.5x to 11.9x (¥137.9bn), AEON's from 44.6x to 35.1x and Pan Pacific's from 21.5x to 20.4x. We add back the
  full amount: the minorities' share isn't disclosed. EBITDA already has it added back.
- **Shop rents.** Under Japanese GAAP an ordinary lease stays off the balance sheet and its rent is deducted before
  EBITDA. Under IFRS nearly every lease is debt and its cost sits below EBITDA. Each multiple is consistent by itself,
  but the two are not the same measure. AEON's lease note lists ¥1,144bn of rent it can't cancel, 15% of its EV, which
  no line here counts; Pan Pacific's lists ¥71bn and Isetan Mitsukoshi's ¥65bn. Fast Retailing (IFRS) has its ¥588bn in
  debt. The notes give unpaid rent before discounting, so we state the size rather than add it.
- **Class shares and P/E.** SoftBank Corp.'s net income is before the dividends of its class shares, ¥9.4bn a year.
  Taking them off moves its P/E from 20.9x to 21.3x. We keep the reported profit.
- **Businesses that left.** Sony's reported loss includes the spin-off of its finance business. On continuing
  profit its P/E is 24.3x instead of n/m. Fujitsu's goes from 15.2x to 22.5x without the gain on a sale.
- **Year ends.** Reports end in February, March, June and August. Lining them up needs half-year figures we don't
  have, so we show how old each set of accounts is instead of pretending they match.
- **Negative or tiny denominators** give n/m, never a number.

## Limits

- One year, one price date, 24 large companies chosen by hand. Nothing here generalises to the Tokyo market.
- Associates, pensions and finance arms are at book value. Toyota's listed holdings are worth something else today.
- Pension deficits are before tax, and pension surpluses are not in the committed facts.
- NTT, SoftBank Corp. and AEON own banks, and KDDI takes deposits too. We don't count deposits as debt, but the cash
  behind them reduces EV, so their EV is probably too low by an amount we can't measure.
- The trading houses and Hitachi report no operating income, so they have no EV/EBITDA here.

## What changed on the site

Two causes: `v2/code` corrected line items in the data, and this branch fixed implied prices after stock splits.
The table compares each share price with one measure per company: the one the old page showed in its headline (P/E
first for carmakers and trading houses, EV/EBITDA for the rest). The new page has no such headline and shows all four.

**The split bug.** Implied prices were divided by the share count at the fiscal year end, although the price was
already per new share. Sumitomo (4 for 1) was shown 81% below its peers and Isetan Mitsukoshi (2 for 1) 47% below.

| Company | Implied at peer median | Price vs implied |
|---|---|---|
| 3099 Isetan Mitsukoshi Holdings | ¥3,437 → ¥1,682 | -46.7% → +8.8% |
| 3382 Seven & i Holdings | ¥2,695 → ¥4,009 | -17.8% → -44.7% |
| 6503 Mitsubishi Electric | ¥4,261 → ¥4,379 | +17.6% → +14.4% |
| 6702 Fujitsu | ¥3,770 → ¥3,785 | +4.3% → +3.9% |
| 6752 Panasonic Holdings | ¥3,326 → ¥3,315 | -4.7% → -4.4% |
| 6758 Sony Group | ¥6,090 → ¥6,095 |  |
| 7201 Nissan Motor | ¥934 → ¥935 |  |
| 7203 Toyota Motor | ¥5,501 → ¥5,491 | -36.8% → -36.7% |
| 7261 Mazda Motor | ¥653 → ¥654 | +58.4% → +58.1% |
| 7267 Honda Motor | ¥2,188 → ¥2,185 | -16.2% → -16.0% |
| 7269 Suzuki Motor | ¥4,235 → ¥4,234 |  |
| 7270 Subaru | ¥1,491 → ¥1,493 | +87.7% → +87.4% |
| 7532 Pan Pacific International | ¥844 → ¥834 | -6.1% → -5.0% |
| 8002 Marubeni | ¥5,742 → ¥5,743 |  |
| 8053 Sumitomo Corporation | ¥8,708 → ¥2,177 | -81.1% → -24.3% |
| 8267 AEON | ¥1,187 → ¥1,277 | -1.4% → -8.4% |
| 9432 NTT | ¥349 → ¥214 | -50.3% → -18.9% |
| 9433 KDDI | ¥2,313 → ¥3,112 | +21.2% → -9.9% |
| 9434 SoftBank Corp. | ¥124 → ¥180 | +93.9% → +34.1% |
| 9983 Fast Retailing | ¥37,862 → ¥36,856 | +108.4% → +114.1% |

| Company | EV, ¥bn | EV/Sales | EV/EBITDA | P/E | P/B |
|---|---|---|---|---|---|
| 3099 Isetan Mitsukoshi Holdings | 1,279 → 1,286 | 2.3x → 2.4x | 12.2x → 12.3x |  |  |
| 3382 Seven & i Holdings | 8,525 → 7,006 | 1.0x → 0.7x | 10.6x → 7.4x |  |  |
| 6702 Fujitsu | 6,521 → 6,522 |  | 13.3x → 13.6x |  |  |
| 6752 Panasonic Holdings | 8,170 → 8,402 |  | 12.8x → 13.1x | 38.8x → 39.0x |  |
| 6758 Sony Group | 24,121 → 24,945 | 1.9x → 2.0x | 9.2x → 9.5x |  |  |
| 7201 Nissan Motor |  |  | 24.8x → 11.6x |  |  |
| 7203 Toyota Motor | 76,841 → 76,927 |  |  | 11.7x → 11.8x |  |
| 7261 Mazda Motor | 248 → 228 | 0.1x → 0.0x | 1.4x → 1.3x |  |  |
| 7267 Honda Motor | 15,878 → 16,219 |  | 17.9x → 13.1x |  |  |
| 7269 Suzuki Motor | 4,669 → 4,709 |  |  |  |  |
| 7270 Subaru | 1,383 → 1,550 |  | 4.4x → 5.0x | 22.0x → 22.1x |  |
| 8002 Marubeni | 9,843 → 10,089 |  |  |  |  |
| 8031 Mitsui & Co. | 18,557 → 18,558 |  |  |  |  |
| 8058 Mitsubishi Corporation | 25,150 → 25,151 |  |  |  |  |
| 8267 AEON | 7,406 → 7,410 | 0.8x → 0.7x | 11.7x → 11.3x | 44.5x → 44.6x |  |
| 9432 NTT | 18,310 → 29,626 | 1.3x → 2.1x | 5.2x → 8.5x |  |  |
| 9434 SoftBank Corp. | 18,280 → 18,587 |  | 10.0x → 10.2x |  | 3.9x → 4.4x |
| 9983 Fast Retailing | 23,855 → 23,995 | 6.0x → 6.1x | 24.3x → 24.5x |  |  |

`node research/changes.mjs <old checkout> .` also lists every football-field median.

## Further reading

I found these through search and **have not read any of them**: I saw titles and listings only. Nothing above
relies on them; the methods are derived and checked in the code.

- Alford, "The Effect of the Set of Comparable Firms on the Accuracy of the Price-Earnings Valuation Method",
  *Journal of Accounting Research* 30(1), 1992. [Listing](https://ideas.repec.org/a/bla/joares/v30y1992i1p94-108.html)
- Liu, Nissim and Thomas, "Equity Valuation Using Multiples", *Journal of Accounting Research* 40(1), 2002.
  [PDF](https://business.columbia.edu/sites/default/files-efs/pubfiles/318/Equity_Valuation_Using_Multiples.pdf)
- Cooper (co-authors not checked), "Optimal equity valuation using multiples: The number of comparable firms", *European
  Financial Management*, 2022. [PDF](https://lbsresearch.london.edu/id/eprint/2712/1/Euro%20Fin%20Management%20-%202022%20-%20Cooper%20-%20Optimal%20equity%20valuation%20using%20multiples%20%20The%20number%20of%20comparable%20firms.pdf)
- Wilcox, "The P/B-ROE Valuation Model", *Financial Analysts Journal*, 1984.
  [Listing](https://rpc.cfainstitute.org/research/financial-analysts-journal/1984/the-pb-roe-valuation-model)
- Ohlson, "Earnings, Book Values, and Dividends in Equity Valuation", 1995.
  [Listing](https://scilit.net/publications/64c8a99d2c4dc00bc4d99fd9e6f0506a)
- Holm, "A Simple Sequentially Rejective Multiple Test Procedure", 1979.
  [Listing](https://bibbase.org/network/publication/holm-asimplesequentiallyrejectivemultipletestprocedure-1979)
- Penn State STAT 415, lesson 19.1, on intervals for a median. [Page](https://online.stat.psu.edu/stat415/lesson/19/19.1)
