# The companies' own forecasts, put to the same test

*Protocol of a second record (`guidance/`), and later its results.*

**Status: draft of 27 December 2026. Nothing is locked, and no company's number is in the data.** Whether the numbers may be read and published
is not settled ([`data/GUIDANCE.md`](../data/GUIDANCE.md)). Part I becomes binding on the day of a lock, which freezes it by its hash; until then it may change,
and the history of this file shows how.

**In short.** Japanese companies say in their earnings releases what they expect of the year (会社予想). Halfway through the year, is the company's own number closer to
what the year becomes than simple arithmetic? Than a model? One year can answer that **for that year**. It cannot say who is closer as a rule.

For education only; nothing here is investment advice. A company's miss is a miss of a forecast: no judgement on a company follows from it. Nobody
outside the project has reviewed this protocol.

---

# Part I. Protocol

## 1. What is known before, and what is not

| | On the day of this draft |
|---|---|
| The forecasts of the arithmetic and the models | Locked and public since 25 December 2026 (`arena/record/2026/`). This record adds nothing to them and changes nothing in them |
| The companies' numbers for the years in progress | **Public, and known to anybody who looks.** Eight companies' releases were opened to learn whether they can be read (`data/GUIDANCE.md`); their numbers were seen by that reader and are in no file here |
| How far companies' numbers usually miss | Not measured here. No past year of companies' numbers is in the data, so nothing was fitted to them |
| Outcomes | None that counts. The first come in early 2027 |
| The comparison itself | Announced on 24 December 2026, before anybody here had opened a release: `NOWCAST.md`, Part I, section 8, says that the company's **latest forecast published on or before the day of the half-year report** is the one to compare, and expects that nothing here beats it |

## 2. Which number of the company counts

- **The day.** The latest number the company published on or before the day its half-year report was filed: the day `made` in the arena's lock, the day whose
  information the other forecasts stand on. Later revisions change nothing. They would compare a forecast made in November with one made in February.
- **The measure.** The number counts only if the half-year figure **printed in the same release** is the arena's half-year figure for that company, less than one unit of the
  release's rounding away. That one check catches another profit line ("core" or "business" profit), another standard, the parent company alone, a wrong company, year or unit.
- **A range** counts at its middle, in yen, and is marked. **Words** ("high single-digit growth"), a number for **another period** (nine months), a withdrawn number or none: no number.
  Nothing is filled in.
- **Two readers** write each number down without seeing the other's. Where they differ and the rule for disputes did not settle it before the lock, the number does not count.
- **Unit:** the company-year and figure in the evidence of the arena's lock (119 for revenue, 112 for operating profit), if its fiscal year has not ended on the day of this lock.
  If the lock comes after 31 December 2026, the 17 companies whose year ends that day are shown and carry no evidence.

Why a company-year is outside is written into the lock by the program, one of: `outside_the_arenas_evidence`; `not_read` (the site refused, or nobody said yes to its terms); `none`, `words`, `other_period`,
`withdrawn` (what the company said); `other_measure`, `measure_not_checked`; `open_dispute`; `not_comparable`; `year_ended_before_lock`. How the numbers are read stands in [`data/GUIDANCE.md`](../data/GUIDANCE.md).

**Who is missing is not chance.** Companies in trouble or in the middle of a merger give no number more often, and some large groups' sites refuse a program. Every claim is therefore
about **companies whose number could be read**. How far the plain sum missed for the others is printed beside it.

## 3. Who knew more

The company, always. It sees its order book, its prices and the weeks since the half-year ended; the arithmetic and the models see filed reports only. So being closer is what one should
expect of it, and is no feat. The interesting results would be the others: that it is *not* closer, or that its number leaves something out.

And the company did not agree to be scored. It may mean its number as a forecast, a target or a cautious commitment, and a point forecast can be judged fairly only against the aim it
was made for ([Gneiting 2011](https://ar5iv.arxiv.org/html/0912.0902); his absolute error asks for the middle of what is thought possible). The page says "closer", never "better forecaster".

## 4. The score

Numbers are compared with numbers: a model's is the locked middle of its distribution. The miss is absolute, on the arena's scale: of the logarithm for revenue, as a share of last
year's revenue for operating profit. Per company, for two forecasts A and B,

> z = (B's miss − A's miss) ÷ (B's miss + A's miss),

between −1 and 1, above zero where A was closer. A company's size does not enter, and one accident cannot outweigh the rest. A claim needs the mean of z **and** the mean miss on the same side.

Outcome, closing day (31 July 2027) and the reasons for leaving out a company-year after the lock are the arena's (`ARENA.md`, Part I, section 5), carried out by its own function.

## 5. The claims

| | Claim, for fiscal 2026 | Expected | Why this place |
|---|---|---|---|
| **C1** | Revenue: the company's number was closer than the **plain sum** | yes, mean z between 0.15 and 0.35 | The simplest question, and the only one a single year can answer with good odds |
| **C2**, opened only if C1 came out *closer that year* | Revenue: the company's number was closer than **`hier`**, the model locked for P2 | not clear; if anything the company | What one asks next. The likeliest answer is "cannot tell" |

**Why the company is expected ahead.** It knows more (section 3), and where the question was asked before it came out ahead: a 2025 working paper on listed Japanese firms, 2002 to 2023, found the companies' own earnings
forecasts more accurate than three machine learning methods ([Aoki, Ishida, Jin, Yoneda](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5365902), abstract read). This project does not claim to be the first to ask.

Both are tested on both sides at 5%, so each can come out the other way; the order keeps the chance of a false "closer that year" for the company, in either claim, at about 2.5%.

**Printed with their intervals, without a claim:** the company against `share` (revenue), against the plain sum and `pool` (operating profit); and whether a model **adds** something to the company's number:

- `half_and_half`, the middle between the company's number and the locked model (`hier`; `pool` for profit), against the company alone. It is written into the lock, so it is a forecast and
  not an afterthought.
- The weight λ in *outcome − company = common part + λ · (model − company)*: 0 if the model adds nothing, 1 if the company adds nothing to the model (the question of forecast encompassing:
  [Harvey, Leybourne, Newbold 1998](https://ideas.repec.org/a/bes/jnlbes/v16y1998i2p254-59.html), abstract read). Estimated afterwards.

This is the most interesting question here and the one a single year answers worst, so it carries no claim.

## 6. What decides, and what one year can show

Three sentences look alike and are not:

1. *"The company was closer for m of n."* A fact. Nothing to test.
2. *"The company was closer **in fiscal 2026**."* The year is taken as it was; the question is whether the companies we could read show it clearly. **This is what C1 and C2 say.**
3. *"Companies are closer **as a rule**."* The unit is the year. One year cannot say it.

**The test for sentence 2.** The mean of z, its standard error with all companies of an industry moving together, Student's t with one degree less than there are industries. It is read **once**, when the year is
closed. Before that only the number of outcomes is shown: those that report first are not a sample. A comparison on a single cross-section is possible on condition of that period's shocks
([Qu, Timmermann, Zhu](https://rady.ucsd.edu/_files/faculty-research/timmermann/Crosssectional%20Comparison%20Tests_January_27_2021.pdf)), and that condition is the words "in fiscal 2026".
The test itself is not theirs: they need units that are independent once the common shocks are given, and do not say how few industries are enough. That a t over so few industries keeps its level rests on our own simulation (below).
With fewer than 40 outcomes, or fewer than 10 industries, there is **no verdict**, only a table.

| Word | When, after the close |
|---|---|
| *closer that year* | the 95% interval of mean z lies above zero, and the company's mean miss is the smaller |
| *the other way that year* | it lies below zero, and the other's mean miss is the smaller |
| *cannot tell* | anything else |
| *too few* | under 40 outcomes or 10 industries |
| *not opened* | C2, if C1 did not come out *closer that year* |

The word *shown* is the arena's, for a claim about the years in general. It is never used here, and "that year" is part of the verdict on every page.

**Sentence 3** is followed with the arena's yearly evidence (`arena/sequential.py`: 1 is none, 20 is needed). It needs to know how much such a comparison swings from year to year, and the companies' numbers have no
past here. The swing is therefore **borrowed**: that of the usual share against the plain sum on point errors, the widest in the workshop (yearly means of z from −0.03 to 0.41). That is an assumption, not a measurement. If every year showed a mean z
of 0.3, the evidence would read 2.4, 6.3, 17.6 and 52 after one to four years; at 0.2 it would pass 20 in the sixth. It is a number to watch, and a page may not turn it into a sentence before it reaches 20.

### The odds

Simulated before any number was read (`python -m guidance.power`; all rows in [`guidance/record/power.md`](../guidance/record/power.md)). The misses of the arithmetic and the models are real ones; **everything about the companies' numbers is a guess.**
"Typical" below: the company misses by 1/1.6 of what `hier` misses by. "Cautious": its number also lies half a typical miss too low; "optimistic": as much too high.

| Outcomes scored | C1 comes out: as good as the model | C1: typical | C1: typical, cautious | C1: typical, optimistic | C2 comes out: typical | C2: typical, cautious |
|---:|---:|---:|---:|---:|---:|---:|
| 102 | 72% | 97% | 86% | 96% | 55% | 20% |
| 60 | 70% | 92% | 80% | 92% | 42% | 15% |
| 45 | 67% | 89% | 77% | 87% | 35% | 13% |
| 45, from 10 industries only | 62% | 85% | 71% | 84% | 31% | 12% |

- C1 loses little when fewer companies can be read, and more when companies are cautious. Optimism costs it next to nothing, because the plain sum itself is usually too low.
  C2 mostly ends "cannot tell".
- If there is nothing to find, "closer" is said in 3.0% of simulated years instead of 2.5%. Counting every company singly would say it in 4.8%.
- **Read as "as a rule", the same test is wrong in 6% to 29%** of years, depending on how much luck the companies of a year share.

## 7. The lock

- **In it:** what each company had said by that day, with day, address and document hash, also where it does not count and why; worked out again from both readers' forms, which are named by their hashes; the compared points; claims, test and borrowed scatter; the
  hash of Part I and of **every** file that was read to make it, the arena's lock among them. `python -m guidance.locking` does not exist on purpose: a lock is made by a person who has read this page.
- **When:** public by 20 January 2027. **Not after 31 January**: from then on nine-month releases move the companies' numbers. They could not change a number in the lock, since only numbers up to the half-year report count; they could change what we would like to claim.
  If it is late, fiscal 2026 is shown without a claim.
- **The proof of the date** is the public push, not the date in the file.
- **It is void** if a file in it changes; if a number is not in the document whose hash stands beside it; if a claim, the test or an exclusion changes after the push; or if somebody here read an outcome of an evidence company before the push.
- **Nobody repairs a number after the lock.** A misreading found later is listed under "Deviations", and the verdict is printed with and without it.

## 8. If past years are ever read

They are a **workshop**: their own folder, the word "exploratory" over every table, no change to a lock that exists. They would show how far companies miss and how cautious they are, and replace the borrowed scatter for *later* locks.
Without them this record still makes sense: C1 and C2 need no past.

## 9. Limits known in advance

- One year, one kind of year. If 2026 grows steadily, the plain sum, which expects no growth, loses to anybody.
- The companies were chosen in 2026 among companies listed then; large, many of them consumer names; and only those that can be read.
- Industries are taken as independent of each other *given the year*. If a shock hits several alike and differs from the year's common one, the interval is too narrow.
- Two readers remove slips of the hand, not a shared misunderstanding.
- The models were built without the companies' numbers. A model that uses them would be another entrant with a record of its own.

---

# Part II. What others have found

*Read on 27 December 2026; every paper, and how far it was read, in [`LITERATURE.md`](LITERATURE.md). The short of it:*

- **The question is old, and the company should be expected to win.** A working paper of 2025 found Japanese listed companies' own earnings forecasts more accurate than three machine learning methods, 2002 to 2023
  ([Aoki, Ishida, Jin, Yoneda 2025](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5365902), abstract). It does not say on which day of the year, nor by how much, nor whether for sales. That agrees with what C1 expects and is no evidence for it.
- **Adding a model to the company's number may give nothing.** For the sign of next year's change in profit, the company's first forecast was right in 69.4% of cases and a forest that was given the company's forecasts in 68.4%
  ([Jeong 2025](https://www.saa.or.jp/english/professional/pdf/2025_Jeong.pdf)). A paper of 2026 asks the question of this protocol's section 5 directly ([Peng 2026](https://doi.org/10.2139/ssrn.7292383)); it could not be opened.
- **Too high at the start, much less so by the half-year.** For sales, forecasts of 2003 to 2005 were on average 0.8% of total assets too high at the start of the year and 0.5% on days 181 to 270, with a median near zero, and the later ones were
  too low ([Kato, Skinner, Kunimura 2006](https://www.osaka-ue.ac.jp/file/general/7059)). The size changes from year to year. The odds in section 6 therefore cover companies without a lean, too low and too high.
- **About half of the sales numbers given on those days only repeat the older one** (same paper). A repeated number may be old news. Section 2 counts it all the same, and the lock keeps the day on which it was first said.
- **Not found:** the comparison at the half-year for sales or operating profit. The search was short, and three papers that may hold it were not read. So nothing here is called new. What this record adds is the public date before the outcome, and that every step can be repeated.

# Part III. Results

None. There is no lock.

## Deviations

None so far.
