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
6. **What the price takes for granted.** Three sliders read the share price backwards: which long-run return on equity would it need? Forecasts of sales, margins and ROE, as ranges, wait for the next refresh: it brings the five years of history they need.
7. **The comps table**, which sorts, exports to CSV and fits a phone.
8. **How far off the method usually is**, and how old and how solid the numbers are.

Underlined numbers open their source: the formula, the XBRL element, the raw value and the filing. A link holds the whole view, for example [`#7203&ev=industrial`](https://hiroyukisen.com/tokyo-comps/#7203&ev=industrial).

## How it works

```
EDINET ─► which report ─► data/facts/<code>.tsv ─┐
price feed ───────────► data/quotes.json ────────┤
                        pipeline/elements.yaml ──┴─► data/comps.json ─► the page
                                                     data/provenance/<code>.json
```

- **Two halves.** The left half needs a key and a network. The right half is a pure function of committed files, so every number can be rebuilt from its commit with `python -m pipeline.build --from-facts`. CI checks that on every push.
- **Monthly refresh.** A GitHub Actions workflow reads the new filings and prices on the 3rd of each month, or on demand. If a company loses a number or something jumps more than a year can explain, it publishes nothing, and the page keeps the data it had.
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
- **Last year's figures only**, with year ends from February to August. Sony's and Fujitsu's profit includes businesses they have left.
- **It doesn't say what a company is worth.** It says where it trades against a handful of others.

The reasoning, the tests of the method and its limits are in [docs/METHODS.md](docs/METHODS.md), the forecasts in [docs/FORECASTS.md](docs/FORECASTS.md), the data format in [docs/SPEC.md](docs/SPEC.md).

## Coverage

58 companies in 8 sectors are listed in `data/universe.json`: autos, trading houses, electronics, telecom, retail, chip-making equipment, pharmaceuticals and railways. The first 24, in the first five sectors, have data. The other 34 show as "not fetched yet" until the next refresh.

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

python -m pytest                        # tests use synthetic fixtures or the committed facts
node --test tests/*.test.mjs
```

A real refresh needs a free key from [EDINET](https://api.edinet-fsa.go.jp/):

```bash
export EDINET_API_KEY=...
python -m pipeline.build --report
```

On GitHub the key is the repository secret `EDINET_API_KEY`, and the job is **Actions → Refresh comps data → Run workflow**.

## Data and credits

出典：EDINET（金融庁）. Source: EDINET, Financial Services Agency of Japan, used under the Public Data License (PDL) 1.0. Processed by this project. Prices from a public quote feed, noted in `comps.json`. The font is Archivo, under the SIL Open Font License (`fonts/OFL.txt`).

For education only. Not investment advice.

Built by Hiroyuki Sen · [github.com/knowyouareloved](https://github.com/knowyouareloved) · [hiroyukisen.com](https://hiroyukisen.com)
