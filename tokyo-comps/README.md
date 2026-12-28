# tokyo comps 東京コンプス

**Trading comparables and a football field for Japanese listed companies, built straight from EDINET filings.**

Pick a Tokyo-listed company, choose its peers, and see where it trades against them on EV/Sales, EV/EBITDA, P/E and P/B, how much of that rests on who you compare it with, and which line of which annual report each number came from. In English and Japanese.

🔗 **Live:** https://hiroyukisen.com/Scott-Summers/tokyo-comps/

## Why I built it

Comps are the first thing an analyst builds on a deal, and for Japanese companies the source of truth is EDINET, the Financial Services Agency's filing system (Japan's EDGAR). Most comps tools are paywalled and English-only. I wanted to see how far a student could get with public filings, a bit of Python and careful definitions, and to make every number traceable back to the exact line of the annual report it came from.

## What the page does

1. **The idea in four lines**, worked through with the company's own numbers.
2. **The football field.** One row per measure, one mark per peer, the price today as the yellow line. A bracket shows where the middle goes if one peer is left out.
3. **How much rests on the peers.** It tries every possible peer set and says in words whether the answer holds. Tick companies on and off, or add one from another sector.
4. **From market cap to EV**, step by step, with a switch for how EV is counted. Toyota is at 12.5x EBITDA with everything in, and at 6.5x without its finance arm and its stakes in other companies.
5. **P/B against ROE** for every company.
6. **What the price takes for granted.** Three sliders read the share price backwards: which long-run return on equity would it need?
7. **What next year may bring.** Margin and operating profit as a range, with the record of earlier ranges next to it, and EV over next year's operating profit. Sales, and EV over them, have no range for now because the record was too poor; the page says so. It does not forecast the share price.
8. **This year so far.** What the company has reported since its fiscal year began, and the full year by plain addition: reported so far plus what the rest of last year brought. A range stands beside it only where earlier ranges at that point of the year held often enough, with the count; elsewhere, as at the start of the year, there is a middle estimate and the reason. It has not been compared with the company's own forecast, and the page says so.
9. **On the record.** Forecasts of the year in progress by thirteen methods, locked on 25 December 2026, with the day each outcome is due. No outcome is in yet. [Open the page there](https://hiroyukisen.com/Scott-Summers/tokyo-comps/#at=record).
10. **The comps table**, which sorts, exports to CSV and fits a phone.
11. **How far off the method usually is**, and how old and how solid the numbers are.

Underlined numbers open their source: the formula, the XBRL element, the raw value and the filing. A link holds the whole view, for example [`#7203&ev=industrial`](https://hiroyukisen.com/Scott-Summers/tokyo-comps/#7203&ev=industrial).

## Can next year be forecast?

I tested that before putting a forecast on the page. The question, the methods and the rule for calling one of them better were written down before any result was seen: [docs/RESEARCH.md](docs/RESEARCH.md) has all of it, including what went against expectations.

**The data:** ten years of annual reports from EDINET, 1,612 filings of 136 companies, each figure with its document, XBRL element and filing date. A forecast "made" in June 2021 sees only what had been filed by that day, not the figures as they were corrected later.

**The answer:** no model could be shown to beat the simple rules.

| One year ahead | Forecasts tested | A model that learns from the sector, against "nothing changes" | 95% interval over the years |
|---|---:|---:|---:|
| Sales growth | 942, over 8 years | 0.8% worse | 8.5% worse to 6.2% better |
| Operating margin | 822, over 7 years | 3.0% better | 6.7% worse to 12.5% better |

- **That is not proof that models don't work.** With seven or eight years the test could only have seen an edge of about a tenth of the error.
- **So the page uses a simple rule,** the one with the best record on the day of the forecast. That choice did slightly worse than always saying "nothing changes" (3.9% for sales, 5.1% for margin). It stays because the plan said so beforehand.
- **The ranges ran too narrow.** They were built to hold 8 times in 10 and held about 7 in 10 (69% to 72% one year ahead), and 35% in the pandemic year for sales. Ranges were tested for three figures (sales, operating margin, operating profit), one and two years ahead. Three of those six fell below the limit of 70% set in advance and are not shown: sales one year ahead (68.8%), and margin and profit two years ahead. Sales two years ahead passed narrowly (70.6%) but is not shown either, because it would make no sense without the first year. Margin and operating profit one year ahead are shown, with a warning that they are somewhat too narrow.

## Can the year in progress be forecast?

The first study had one figure per company per year. A second one asks what the reports filed during the year add, with the same discipline: [docs/NOWCAST.md](docs/NOWCAST.md) holds the protocol as registered (before any in-year figure was read), its dated clarifications, the paper, and what went against expectation. The numbers were recomputed by a second program that shares no code with the first, and the text was checked against its output. Nobody outside the project has reviewed it.

**The data:** every quarterly and half-year report these 136 companies filed with EDINET in ten years, 3,459 documents, each figure with its document, element, context and filing day, and the first version of a figure kept apart from later restatements ([data/INYEAR.md](data/INYEAR.md)). A forecast "made" on the day a half-year report was filed sees that report and nothing filed later; a test plants absurd later values and checks that no earlier forecast moves.

**The answer:** no method tested could be shown to beat arithmetic on the reports filed so far.

| After the half-year report | Forecasts tested | The tested rule against "reported so far + the rest of last year" | Against "reported so far ÷ the company's usual share of the year" |
|---|---:|---:|---:|
| Full-year revenue | 825, over 7 fiscal years | saved 24% of the error (interval over years: 11% to 39%) | level (22% worse to 18% better) |
| Full-year operating profit | 843, over 7 fiscal years | 13% (2% worse to 28% better) | 10% (14% worse to 34% better) |

- **The rule for "better" was fixed beforehand**: the tested rule had to beat every one of five obvious rules. It did not, for either figure, so the verdict is "no clear difference" twice.
- **The page shows the plain sum, which for revenue is not the closest simple rule.** Dividing by the company's usual share of the year made the error 23% smaller at the half year (interval over years above zero). The plain sum was fixed before the data were read, and changing it after seeing which rule won is what the protocol forbids. The change is a proposal for the next registration.
- **About half of the change so far carries into the rest of the year** (revenue 0.43, 0.55, 0.64 after the first quarter, the half year and the third quarter; operating profit 0.34, 0.46, 0.40). That is what the tested rule estimates. It describes how these companies' years unfolded and is not a forecasting claim.
- **The ranges ran narrow.** Built to hold 8 times in 10, they held 74.9% (revenue) and 72.8% (profit) after the half-year report, and 60.4% and 65.7% after the first quarter, where the page therefore shows none. Nor does it at the start of the year (69.3% and 69.4%, limit 70%). The half-year figures average two stretches: 67% and 68% after quarterly reports (fiscal 2019 to 2024), 93% and 85% after half-year reports (fiscal 2024 and 2025).
- **For sales the plain sum is on the low side.** After the half-year report the full year ended above it in 610 of 825 cases (74%), and operating profit in 519 of 843 (62%), because adding last year's remaining months expects no growth and most of these years grew; this was found after the run and was not registered.
- **Why one section shows a start-of-year profit range and the other does not.** "What next year may bring" makes the same forecast on the same day, with a range drawn from a smaller set of past misses. Those ranges held 70.5%, just over the limit; these held 69.4%, just under it. Each section keeps the rule it was registered with. Read both as about 7 in 10, not 8.
- **Getting closer through the year is mostly arithmetic.** After the half-year report the error for revenue, by the plain sum, is 50% of the start-of-year error with 52% of the year unreported.
- **Not compared with the companies' own forecasts.** Most listed companies publish one outside EDINET. They are not in this data, so nothing here can say how the page's figure stands against them.
- **Quarterly reports ended.** For quarters starting on or after 1 April 2024 none is filed with EDINET; a company files one half-year report. The page can show two points for a year in progress; the quarter results describe the years to 2024.

## The forecasts on the record

Both studies used up the past: every year in the data has now been looked at. So thirteen forecasters, from plain addition to a hierarchical Bayesian model, have put forecasts for 123 company-years without an annual report yet (119 of them count) into [one locked file](arena/record/2026/), and the rule that will score them was written first ([docs/ARENA.md](docs/ARENA.md)). The first claim is about no model: that a company's usual share of the year is closer for sales than the plain sum. One year cannot decide it, because all companies share a year's luck. The first outcomes that count are due by the end of March 2027. What the models did on the years they were built on is exploratory: [arena/README.md](arena/README.md).

## All of them together, and all the others

Three exploratory pieces and one plan, of the end of December 2026. Each has its own page; none changes what the page above shows.

- **The total while reports arrive** ([docs/TIDE.md](docs/TIDE.md), [the page](https://hiroyukisen.com/Scott-Summers/home/tide/)). Is the sum of all our companies' sales and profits known long before the last report? No: November tells most, winter almost nothing, June the rest. For sales the ranges were too narrow: at the end of November they held 3 of 7 totals, where 8 in 10 was the aim.
- **The locked model and companies it never met** ([guidance/README.md](guidance/README.md)). Hidden from the fit, our own companies are forecast as well as before. With fewer companies in the fit it was not visibly worse; seven years cannot exclude a gain of some percent from more of them. The reason to read the whole market is an honest test, not accuracy.
- **The next model** ([docs/NEXT.md](docs/NEXT.md)). Three candidates, one rule written before any score, and none passed. The locked ones stay.
- **Every listed company** ([docs/MARKET.md](docs/MARKET.md)). The list is in: 4,478 companies and their 143,510 reports. None of the new reports has been fetched. Half of the new companies stay sealed until the test on them ([docs/UNSEEN.md](docs/UNSEEN.md), a draft) is public.

**The companies' own forecasts** are still not here. How they would be read and put to the same test is written ([docs/GUIDANCE.md](docs/GUIDANCE.md), a draft; [data/GUIDANCE.md](data/GUIDANCE.md)); whether they may be read is not settled. What others found: [docs/LITERATURE.md](docs/LITERATURE.md).

**The same words everywhere:**

| Word | In the code | Meaning |
|---|---|---|
| plain sum | `rest` | reported so far + what the rest of last year brought |
| usual share | `share` | reported so far ÷ the part of a year this company usually has by then |
| the model | `hier` | the hierarchical Bayesian model named before the lock for sales; for operating profit the lock names `pool`, a mixture of six forecasts |
| locked | `arena/record/` | public before the outcome, with a test that fails if a byte changes |
| workshop | | years, or companies, that were known when a method was made. What it does there is exploratory and proves nothing |
| sealed | `market/seal.py` | fetched but unread, until a public protocol names what will be asked |
| 8 in 10 | `held80` | what a range is made to hold; how often it did is printed beside it |
| CRPS | | the error of a whole range, in the unit of the figure; for a single number it is the distance |

## How it works

```
EDINET ─► which report ─► data/facts/<code>.tsv ─┐
price feed ───────────► data/quotes.json ────────┤
                        pipeline/elements.yaml ──┴─► data/comps.json ─► the page
                                                     data/provenance/<code>.json

ten years of reports ─► data/history/ ─► lab/ (forecasts, tested) ─► data/forecasts.json ─► the page
                                                                  └► data/snapshot/ ─► Spendscape

quarterly and half-year reports ─► data/inyear/ (frozen) ─► nowcast/ (tested) ─► data/nowcast.json ─► the page
```

- **Two halves.** The left half needs a key and a network. The right half is a pure function of committed files, so every number can be rebuilt from its commit with `python -m pipeline.build --from-facts`. CI checks that on every push.
- **Refresh by one click.** A GitHub Actions workflow reads the new filings and prices and proposes them as a pull request; it cannot write to `main`. If a company loses a number or something jumps more than a year can explain, that part keeps the data it had. It ran on GitHub for the first time on 26 December 2026.
- **What a study stood on stays as it was.** New reports go beside the frozen panels (`data/live/`), never into them. `pipeline/extend.py` gives the whole: the frozen rows byte for byte, plus the new documents' rows.
- **The forecasting study is one command,** `python -m lab.study`, and gives the same numbers every time. CI repeats it on made-up companies on every push.
- **The in-year study is one command too,** `python -m nowcast.study`. The panel it ran on is frozen with the hashes of the reader that made it (`python -m pipeline.inyear --frozen`), and the registered run refuses to run twice.
- **It feeds a second project.** [Spendscape](../spendscape/), a personal finance page, shows which listed companies your money went to. It gets the figures as [a file with a fixed format](docs/SNAPSHOT.md).
- **Checked against itself.** An annual report states most figures twice. `python -m pipeline.checks` compares the two places for every number; the result is in [data/QUALITY.md](data/QUALITY.md).
- **Three accounting standards.** The element mappings in `pipeline/elements.yaml` cover Japanese GAAP, IFRS and US GAAP. A missing number stays missing, with the reason. A debt-like line that no mapping knows blocks the debt figure instead of making it too small.
- **The page is static:** no build step, no dependencies, no requests to other servers, and [a plain version](https://hiroyukisen.com/Scott-Summers/tokyo-comps/data/static.html) without JavaScript.

## Definitions

| | |
|---|---|
| Enterprise value | market cap + total debt + non-controlling interests + bond-like class shares − cash |
| Total debt | loans, bonds, commercial paper and leases. A lease stays out when its rent is already deducted before EBITDA, as with US operating leases; otherwise it would count twice |
| EBITDA | operating income + depreciation & amortisation. Cars leased to customers are included for every maker; Japanese GAAP goodwill amortisation is added back where the report shows it as its own cash-flow line; impairment is not in it |
| P/E, P/B | on the profit and equity of the parent's ordinary shareholders. Class shares are taken out of equity |
| Shares | issued less the company's own, adjusted for splits since the year end |
| Price at a multiple | peer multiple × the company's figure; for EV measures the steps from market cap to EV are undone first; divided by the shares |
| Range | 25th to 75th percentile of the peers, median marked, linear interpolation |

Two more ways to count EV are one click away: *core business* (associates out, pension shortfall in) and *core, no finance arm*.

**Why no banks or insurers:** their debt is raw material, not financing, so enterprise-value multiples don't describe them. They're valued on P/B against ROE instead.

## Read with care

- **Carmakers.** The usual EV carries the debt of their finance arms, although the interest on it is already deducted from operating income. EV multiples run high and say little about making cars. Only Toyota publishes a full split.
- **Trading houses** and Hitachi don't report an operating income, so they have no EV/EBITDA here. For Hitachi the two sections on the coming and the current year use gross profit less selling and administrative costs from the same report, and "This year so far" says so.
- **Groups with a bank** (NTT, KDDI, SoftBank Corp., AEON). Deposits aren't counted as debt but the bank's cash is netted, so their EV runs low by an amount the filings don't show.
- **Shop rents.** Under Japanese GAAP most of them never reach the balance sheet; under IFRS they are debt. AEON's uncounted rent commitments are about 15% of its EV.
- **The multiples at the top use last year's figures**, with year ends from February to August. Sony's and Fujitsu's profit includes businesses they have left.
- **It doesn't say what a company is worth.** It says where it trades against a handful of others.

The reasoning, the tests of the method and its limits are in [docs/METHODS.md](docs/METHODS.md), the forecasting study in [docs/RESEARCH.md](docs/RESEARCH.md), an earlier one on return on equity in [docs/FORECASTS.md](docs/FORECASTS.md), the data format in [docs/SPEC.md](docs/SPEC.md).

## Coverage

58 companies in 8 sectors are listed in `data/universe.json`: autos, trading houses, electronics, telecom, retail, chip-making equipment, pharmaceuticals and railways. All have data since the refresh of 26 December 2026. How each figure compares with a second place in the same report is in [data/QUALITY.md](data/QUALITY.md); 10 companies have one that fails a check.

The history and the forecasting study cover 78 more, the companies people pay in daily life: shops, restaurants, utilities, railways, airlines, food makers (`data/universe_consumer.json`). They are not on the comps page. They were chosen in 2026, so companies that failed before then are missing, which makes the past look kinder than it was.

To add a company, put its TSE code under a sector:

```json
"7203": {"name_en": "Toyota Motor", "name_ja": "トヨタ自動車"}
```

Then run `python -m pipeline.build --from-facts && node tools/static.mjs` and commit; the next refresh looks through the past 400 days for its report. Codes are 4 characters and can hold letters since 2024 (`509A`), so treat them as strings. A malformed code fails the tests.

## Run it yourself

```bash
pip install -r requirements-dev.txt
python -m pipeline.build --from-facts   # rebuild the numbers: no key, no network
python -m http.server 8000              # open http://localhost:8000

pip install -r lab/requirements.txt
python -m lab.study --smoke --check     # the study on made-up companies, about a minute
python -m nowcast.study --smoke --check # the in-year study on a made-up panel, under a minute
python -m pipeline.inyear --check       # the real in-year panel rebuilt from the kept reports
python -m pipeline.extend --check       # both frozen panels rebuilt, and later reports only extend them
python -m pytest                        # tests use synthetic fixtures or the committed facts
node --test tests/*.test.mjs
```

A real refresh needs a free key from [EDINET](https://api.edinet-fsa.go.jp/):

```bash
export EDINET_API_KEY=...
python -m pipeline.build --report
```

On GitHub the key is the repository secret `EDINET_API_KEY`, and the job is **Actions → Refresh the data → Run workflow**. What it does, what it may write and what it cannot touch: [docs/DATA-ROUTE.md](../docs/DATA-ROUTE.md).

The three workflow files in this folder's `.github/` are those of the repository this project came from, kept for reference. They do not run here.

## Data and credits

出典：EDINET（金融庁）. Source: EDINET, Financial Services Agency of Japan, used under the Public Data License (PDL) 1.0. Processed by this project. Prices from a public quote feed, noted in `comps.json`. The font is Archivo, under the SIL Open Font License (`fonts/OFL.txt`).

For education only. Not investment advice.

Built by Hiroyuki Sen · [github.com/knowyouareloved](https://github.com/knowyouareloved) · [hiroyukisen.com](https://hiroyukisen.com)
