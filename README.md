# tokyo comps 東京コンプス

**Trading comparables and a football field for Japanese listed companies, built straight from EDINET filings.**

Pick a Tokyo-listed company, choose its peers, and see where it trades against them on EV/Sales, EV/EBITDA, P/E and P/B, how much of that rests on who you compare it with, and which line of which annual report each number came from. In English and Japanese.

🔗 **Live:** https://hiroyukisen.com/tokyo-comps/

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
8. **The comps table**, which sorts, exports to CSV and fits a phone.
9. **How far off the method usually is**, and how old and how solid the numbers are.

Underlined numbers open their source: the formula, the XBRL element, the raw value and the filing. A link holds the whole view, for example [`#7203&ev=industrial`](https://hiroyukisen.com/tokyo-comps/#7203&ev=industrial).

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

## How it works

```
EDINET ─► which report ─► data/facts/<code>.tsv ─┐
price feed ───────────► data/quotes.json ────────┤
                        pipeline/elements.yaml ──┴─► data/comps.json ─► the page
                                                     data/provenance/<code>.json

ten years of reports ─► data/history/ ─► lab/ (forecasts, tested) ─► data/forecasts.json ─► the page
                                                                  └► data/snapshot/ ─► Spendscape
```

- **Two halves.** The left half needs a key and a network. The right half is a pure function of committed files, so every number can be rebuilt from its commit with `python -m pipeline.build --from-facts`. CI checks that on every push.
- **Monthly refresh.** A GitHub Actions workflow reads the new filings and prices on the 3rd of each month, or on demand. If a company loses a number or something jumps more than a year can explain, it publishes nothing, and the page keeps the data it had.
- **The forecasting study is one command,** `python -m lab.study`, and gives the same numbers every time. CI repeats it on made-up companies on every push.
- **It feeds a second project.** [Spendscape](https://github.com/knowyouareloved/spendscape), a personal finance page, shows which listed companies your money went to. It gets the figures as [a file with a fixed format](docs/SNAPSHOT.md).
- **Checked against itself.** An annual report states most figures twice. `python -m pipeline.checks` compares the two places for every number; the result is in [data/QUALITY.md](data/QUALITY.md).
- **Three accounting standards.** The element mappings in `pipeline/elements.yaml` cover Japanese GAAP, IFRS and US GAAP. A missing number stays missing, with the reason. A debt-like line that no mapping knows blocks the debt figure instead of making it too small.
- **The page is static:** no build step, no dependencies, no requests to other servers, and [a plain version](https://hiroyukisen.com/tokyo-comps/data/static.html) without JavaScript.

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
- **Trading houses** and Hitachi don't report an operating income, so they have no EV/EBITDA here.
- **Groups with a bank** (NTT, KDDI, SoftBank Corp., AEON). Deposits aren't counted as debt but the bank's cash is netted, so their EV runs low by an amount the filings don't show.
- **Shop rents.** Under Japanese GAAP most of them never reach the balance sheet; under IFRS they are debt. AEON's uncounted rent commitments are about 15% of its EV.
- **The multiples at the top use last year's figures**, with year ends from February to August. Sony's and Fujitsu's profit includes businesses they have left.
- **It doesn't say what a company is worth.** It says where it trades against a handful of others.

The reasoning, the tests of the method and its limits are in [docs/METHODS.md](docs/METHODS.md), the forecasting study in [docs/RESEARCH.md](docs/RESEARCH.md), an earlier one on return on equity in [docs/FORECASTS.md](docs/FORECASTS.md), the data format in [docs/SPEC.md](docs/SPEC.md).

## Coverage

58 companies in 8 sectors are listed in `data/universe.json`: autos, trading houses, electronics, telecom, retail, chip-making equipment, pharmaceuticals and railways. The first 24, in the first five sectors, have data. The other 34 show as "not fetched yet" until the next refresh.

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
python -m pytest                        # tests use synthetic fixtures or the committed facts
node --test tests/*.test.mjs
```

A real refresh needs a free key from [EDINET](https://api.edinet-fsa.go.jp/):

```bash
export EDINET_API_KEY=...
python -m pipeline.build --report
```

On GitHub the key is the repository secret `EDINET_API_KEY`, and the job is **Actions → Refresh comps data → Run workflow**.

### What the workflows may write

| Workflow | Starts | Writes |
|---|---|---|
| CI | every push and pull request | nothing |
| Refresh comps data | the 3rd of each month, or by hand | commits `data/` to the branch it runs on, normally `main`: first the comps, then the history, the forecasts and the snapshot. If the first part fails, nothing is committed. If only the second fails, its old files stay ([tested](tests/test_workflows.py)) |
| Fetch filing history | a push to the branch `weave-data`, or by hand there | `data/history/` on that branch only. It brought in the ten years |

Only the last two get the EDINET key. A test checks that no workflow prints it.

## Data and credits

出典：EDINET（金融庁）. Source: EDINET, Financial Services Agency of Japan, used under the Public Data License (PDL) 1.0. Processed by this project. Prices from a public quote feed, noted in `comps.json`. The font is Archivo, under the SIL Open Font License (`fonts/OFL.txt`).

For education only. Not investment advice.

Built by Hiroyuki Sen · [github.com/knowyouareloved](https://github.com/knowyouareloved) · [hiroyukisen.com](https://hiroyukisen.com)
