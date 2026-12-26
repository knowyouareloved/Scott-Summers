# Is every number right?

Written by `python -m pipeline.checks`. Do not edit by hand.

Data of 2026-12-26T22:16:40Z. 58 of 58 companies checked against their own annual report: 38 ok, 10 to look at closer, 10 with a problem. 1372 checks passed, 14 gave a warning, 12 an error, 206 were not possible because the second figure is not in the facts we hold.

An annual report states most figures twice, in places that are tagged separately. Each check compares two of those places. A warning asks for an explanation. An error means the number is probably wrong, or measured on a different definition.

## Open points

### 7267 Honda Motor

- **warn** Cash agrees with the summary table: We use ¥5.07tn; the second route gives ¥5.12tn (-1.0%). Cash held by a business that is up for sale can explain a small gap. Evidence: `CashAndCashEquivalentsIFRSSummaryOfBusinessResults`.
  - Read against the filing (explained): The filing's cash note reconciles it: 5,066,828m on the balance sheet plus 51,649m inside assets held for sale is the 5,118,477m of the summary table. We use the balance-sheet figure.

### 7201 Nissan Motor

- **warn** Share count agrees with equity divided by the stated book value per share: We use 3,699m; the second route gives 3,496m (+5.8%). Shares held by affiliates or a staff share trust explain a small gap; preferred shares inside equity explain a large one. Evidence: `NetAssetsPerShareSummaryOfBusinessResults`.
  - Read against the filing (explained): Renault, which owns Nissan shares, is itself an equity-method affiliate of Nissan. Per-share figures leave out Nissan's own indirect share of that stake. The legal share count we use is the right one for market value.

### 7269 Suzuki Motor

- **warn** Depreciation agrees with the segment or expense note: We use ¥277.8bn; the second route gives ¥257.3bn (+8.0%). The two notes may cover different assets. Evidence: `DepreciationAndAmortizationOperatingExpensesIFRS`.
  - Read against the filing (definition): The cash-flow statement says 277,781m, the segment note 257,285m, and the facts we hold do not say what the 20bn between them is. We use the cash-flow figure, as for the other companies. With the lower one EV/EBITDA would be 5.4x, not 5.2x.

### 7202 Isuzu Motors

- **error** Cash agrees with the summary table: We use ¥376.2bn; the second route gives ¥385.4bn (-2.4%). Cash held by a business that is up for sale can explain a small gap. Evidence: `CashAndCashEquivalentsIFRSSummaryOfBusinessResults`.

### 6758 Sony Group

- **warn** Net income contains no large result from businesses that were sold or spun off: Net income includes a business the company has sold or spun off, so P/E is not about the business that remains. Evidence: `ProfitLossFromDiscontinuedOperationsIFRS`, `ProfitLossFromDiscontinuedOperationsProfitLossAttributableToOwnersOfParentIFRS`, `DiscontinuedOperationsBasicEarningsLossPerShareIFRS`.
  - Read against the filing (definition): The loss of 326,865m includes the spin-off of the financial services business. The filing puts profit from continuing operations at about 1,030.9bn, so P/E on the remaining business would be about 24x.

### 6501 Hitachi

- **warn** The operating income is the one management discusses in the report's text: The text discusses this figure, but never as ¥1.20tn.

### 6702 Fujitsu

- **warn** Net income contains no large result from businesses that were sold or spun off: Net income includes a business the company has sold or spun off, so P/E is not about the business that remains. Evidence: `ProfitLossFromDiscontinuedOperationsIFRS`, `ProfitLossBeforeTaxFromDiscontinuedOperationsIFRS`, `ManagementAnalysisOfFinancialPositionOperatingResultsAndCashFlowsTextBlock`.
  - Read against the filing (definition): Group profit of 454.6bn (before minorities) includes 146.3bn from businesses that were sold. On continuing profit of 308.2bn the P/E would be about 22x, not 15x.

### 6753 Sharp

- **warn** Net income agrees with the stated return on equity: Stated ROE 21.9% implies equity a year earlier of ¥153.2bn, 55% of today's: a large move, look closer. Evidence: `RateOfReturnOnEquitySummaryOfBusinessResults`.
- **warn** Depreciation agrees with the segment or expense note: We use ¥36.6bn; the second route gives ¥35.6bn (+2.8%). The two notes may cover different assets. Evidence: `DepreciationSegmentInformation`.
- **error** Debt agrees with the company's own borrowings table: We use ¥437.0bn; the second route gives ¥471.8bn (-7.4%). Overseas operating leases or instalment payables are the usual reason. Evidence: `AnnexedConsolidatedDetailedScheduleOfBorrowingsTextBlock`, `CurrentPortionOfBonds`, `BondsPayable`.

### 9843 Nitori Holdings

- **error** Lease liabilities are part of debt: ¥32.9bn of lease liabilities is only printed in a note and is not counted. Evidence: `NotesOtherFinancialLiabilitiesConsolidatedFinancialStatementsIFRSTextBlock`.

### 7453 Ryohin Keikaku

- **warn** Share count agrees with equity divided by the stated book value per share: We use 555m; the second route gives 531m (+4.6%). Shares held by affiliates or a staff share trust explain a small gap; preferred shares inside equity explain a large one. Evidence: `NetAssetsPerShareSummaryOfBusinessResults`.
- **error** Depreciation agrees with the segment or expense note: We use ¥29.4bn; the second route gives ¥38.4bn (-23.6%). The two notes may cover different assets. Evidence: `DepreciationSegmentInformation`.
- **error** The depreciation line covers all assets and no impairment: The line is partial or mixed with impairment: AmortizationOfSogtwareAndOthersOpeCF. Evidence: `DepreciationAndAmortizationOpeCF + jppfs_cor:AmortizationOfGoodwillOpeCF`, `AmortizationOfSogtwareAndOthersOpeCF`.

### 8233 Takashimaya

- **error** The filing was made by the company it is filed under here: Filed by 株式会社髙島屋, listed here as 高島屋.

### 6857 Advantest

- **warn** Net income agrees with the stated return on equity: Stated ROE 57.6% implies equity a year earlier of ¥507.6bn, 64% of today's: a large move, look closer. Evidence: `RateOfReturnOnEquityIFRSSummaryOfBusinessResults`.
- **warn** If bonds or loans were repaid or raised, debt contains more than leases: Bonds or loans moved during the year, yet debt holds leases only. Evidence: `RepaymentsOfCurrentPortionOfLongTermBorrowingsFinCFIFRS`.

### 6146 Disco

- **error** No borrowing line on the balance sheet is left out of debt: No debt line was found at all.

### 6920 Lasertec

- **error** No borrowing line on the balance sheet is left out of debt: No debt line was found at all.

### 7735 SCREEN Holdings

- **error** Share count agrees with equity divided by the stated book value per share: We use 95m; the second route gives 189m (-49.7%). Shares held by affiliates or a staff share trust explain a small gap; preferred shares inside equity explain a large one. Evidence: `NetAssetsPerShareSummaryOfBusinessResults`.
- **error** Net income agrees with earnings per share times shares: We use ¥92.0bn; the second route gives ¥46.3bn (+98.8%). EPS uses the average share count of the year, so buybacks move this check. Evidence: `BasicEarningsLossPerShareSummaryOfBusinessResults`.

### 4519 Chugai Pharmaceutical

- **error** No borrowing line on the balance sheet is left out of debt: No debt line was found at all.

### 4507 Shionogi

- **warn** Share count agrees with equity divided by the stated book value per share: We use 860m; the second route gives 851m (+1.0%). Shares held by affiliates or a staff share trust explain a small gap; preferred shares inside equity explain a large one. Evidence: `EquityToAssetRatioIFRSSummaryOfBusinessResults`.

### 9020 East Japan Railway

- **warn** The depreciation line covers all assets and no impairment: The line is partial or mixed with impairment: AmortizationOfLongTermPrepaidExpensesOpeCF. Evidence: `DepreciationAndAmortizationOpeCF`, `AmortizationOfLongTermPrepaidExpensesOpeCF`.

### 9022 Central Japan Railway

- **error** No borrowing line on the balance sheet is left out of debt: No debt line was found at all.

### 9005 Tokyu

- **warn** No borrowing line on the balance sheet is left out of debt: ¥60.0bn on lines that look like borrowing is not counted (4% of the total with it). Evidence: `ConvertibleBondTypeBondsWithSubscriptionRightsToShares`.

## All companies

| Code | Company | Sector | Verdict | Passed | Warnings | Errors | Not possible |
|---|---|---|---|---|---|---|---|
| 7203 | Toyota Motor | Automakers | ok | 24 | 0 | 0 | 4 |
| 7267 | Honda Motor | Automakers | look closer | 22 | 1 | 0 | 5 |
| 7201 | Nissan Motor | Automakers | look closer | 25 | 1 | 0 | 2 |
| 7269 | Suzuki Motor | Automakers | look closer | 24 | 1 | 0 | 3 |
| 7270 | Subaru | Automakers | ok | 25 | 0 | 0 | 3 |
| 7261 | Mazda Motor | Automakers | ok | 26 | 0 | 0 | 2 |
| 7211 | Mitsubishi Motors | Automakers | ok | 26 | 0 | 0 | 2 |
| 7202 | Isuzu Motors | Automakers | problem | 24 | 0 | 1 | 3 |
| 7272 | Yamaha Motor | Automakers | ok | 26 | 0 | 0 | 2 |
| 8058 | Mitsubishi Corporation | Trading houses (sogo shosha) | ok | 20 | 0 | 0 | 8 |
| 8031 | Mitsui & Co. | Trading houses (sogo shosha) | ok | 22 | 0 | 0 | 6 |
| 8001 | ITOCHU | Trading houses (sogo shosha) | ok | 23 | 0 | 0 | 5 |
| 8053 | Sumitomo Corporation | Trading houses (sogo shosha) | ok | 21 | 0 | 0 | 7 |
| 8002 | Marubeni | Trading houses (sogo shosha) | ok | 21 | 0 | 0 | 7 |
| 8015 | Toyota Tsusho | Trading houses (sogo shosha) | ok | 23 | 0 | 0 | 5 |
| 2768 | Sojitz | Trading houses (sogo shosha) | ok | 21 | 0 | 0 | 7 |
| 6758 | Sony Group | Electronics & industrials | look closer | 22 | 1 | 0 | 5 |
| 6501 | Hitachi | Electronics & industrials | look closer | 25 | 1 | 0 | 2 |
| 6752 | Panasonic Holdings | Electronics & industrials | ok | 24 | 0 | 0 | 4 |
| 6503 | Mitsubishi Electric | Electronics & industrials | ok | 24 | 0 | 0 | 4 |
| 6702 | Fujitsu | Electronics & industrials | look closer | 25 | 1 | 0 | 2 |
| 6701 | NEC | Electronics & industrials | ok | 26 | 0 | 0 | 2 |
| 6504 | Fuji Electric | Electronics & industrials | ok | 26 | 0 | 0 | 2 |
| 6753 | Sharp | Electronics & industrials | problem | 23 | 2 | 1 | 2 |
| 9432 | NTT | Telecom | ok | 23 | 0 | 0 | 5 |
| 9433 | KDDI | Telecom | ok | 25 | 0 | 0 | 3 |
| 9434 | SoftBank Corp. | Telecom | ok | 26 | 0 | 0 | 2 |
| 3774 | Internet Initiative Japan | Telecom | ok | 27 | 0 | 0 | 1 |
| 9436 | Okinawa Cellular Telephone | Telecom | ok | 21 | 0 | 0 | 7 |
| 9983 | Fast Retailing | Retail | ok | 24 | 0 | 0 | 4 |
| 3382 | Seven & i Holdings | Retail | ok | 27 | 0 | 0 | 1 |
| 8267 | AEON | Retail | ok | 27 | 0 | 0 | 1 |
| 7532 | Pan Pacific International | Retail | ok | 26 | 0 | 0 | 2 |
| 3099 | Isetan Mitsukoshi Holdings | Retail | ok | 26 | 0 | 0 | 2 |
| 9843 | Nitori Holdings | Retail | problem | 25 | 0 | 1 | 2 |
| 7453 | Ryohin Keikaku | Retail | problem | 24 | 1 | 2 | 1 |
| 8233 | Takashimaya | Retail | problem | 26 | 0 | 1 | 1 |
| 3086 | J. Front Retailing | Retail | ok | 26 | 0 | 0 | 2 |
| 8035 | Tokyo Electron | Chip-making equipment | ok | 22 | 0 | 0 | 6 |
| 6857 | Advantest | Chip-making equipment | look closer | 21 | 2 | 0 | 5 |
| 6146 | Disco | Chip-making equipment | problem | 18 | 0 | 1 | 4 |
| 6920 | Lasertec | Chip-making equipment | problem | 17 | 0 | 1 | 5 |
| 7735 | SCREEN Holdings | Chip-making equipment | problem | 24 | 0 | 2 | 2 |
| 6525 | Kokusai Electric | Chip-making equipment | ok | 23 | 0 | 0 | 5 |
| 7729 | Tokyo Seimitsu | Chip-making equipment | ok | 27 | 0 | 0 | 1 |
| 4502 | Takeda Pharmaceutical | Pharmaceuticals | ok | 21 | 0 | 0 | 7 |
| 4519 | Chugai Pharmaceutical | Pharmaceuticals | problem | 15 | 0 | 1 | 7 |
| 4568 | Daiichi Sankyo | Pharmaceuticals | ok | 24 | 0 | 0 | 4 |
| 4503 | Astellas Pharma | Pharmaceuticals | ok | 24 | 0 | 0 | 4 |
| 4578 | Otsuka Holdings | Pharmaceuticals | ok | 25 | 0 | 0 | 3 |
| 4523 | Eisai | Pharmaceuticals | ok | 26 | 0 | 0 | 2 |
| 4507 | Shionogi | Pharmaceuticals | look closer | 21 | 1 | 0 | 6 |
| 9020 | East Japan Railway | Railways | look closer | 24 | 1 | 0 | 3 |
| 9022 | Central Japan Railway | Railways | problem | 19 | 0 | 1 | 3 |
| 9021 | West Japan Railway | Railways | ok | 25 | 0 | 0 | 3 |
| 9142 | Kyushu Railway | Railways | ok | 25 | 0 | 0 | 3 |
| 9005 | Tokyu | Railways | look closer | 24 | 1 | 0 | 3 |
| 9042 | Hankyu Hanshin Holdings | Railways | ok | 26 | 0 | 0 | 2 |

## The checks

| Check | What must hold |
|---|---|
| `identity` | The filing was made by the company it is filed under here |
| `revenue_summary` | Revenue agrees with the five-year summary table |
| `revenue_segments` | Revenue agrees with sales to outside customers in the segment note |
| `operating_income_summary` | Operating income agrees with the summary table |
| `operating_income_gross` | Operating income is smaller than gross profit |
| `operating_income_text` | The operating income is the one management discusses in the report's text |
| `net_income_text` | The net income is the one management discusses in the report's text |
| `net_income_split` | Net income plus the minority share gives the total profit |
| `cash_summary` | Cash agrees with the summary table |
| `equity_ratio` | Owners' equity agrees with the stated equity ratio times total assets |
| `nci_balance` | Total assets minus liabilities minus owners' equity leaves the non-controlling interests |
| `shares_bps` | Share count agrees with equity divided by the stated book value per share |
| `net_income_eps` | Net income agrees with earnings per share times shares |
| `net_income_roe` | Net income agrees with the stated return on equity |
| `discontinued` | Net income contains no large result from businesses that were sold or spun off |
| `da_note` | Depreciation agrees with the segment or expense note |
| `da_scope` | The depreciation line covers all assets and no impairment |
| `goodwill_amortisation` | Goodwill amortisation (Japanese GAAP) is added back in EBITDA |
| `debt_unmapped` | No borrowing line on the balance sheet is left out of debt |
| `debt_schedule` | Debt agrees with the company's own borrowings table |
| `debt_leases` | Lease liabilities are part of debt |
| `debt_cash_flows` | If bonds or loans were repaid or raised, debt contains more than leases |
| `debt_scale` | The loans repaid in the year are not many times larger than the debt |
| `debt_limit` | Debt is smaller than total liabilities |
| `arithmetic` | Market value, enterprise value and multiples recompute from their parts |
| `splits` | Every share split since the fiscal year end is reflected in the share count |
| `price_range` | The price lies inside its 52-week range |
| `freshness` | The annual report is less than 15 months old |

## How good are the checks?

`python -m pipeline.checks_experiment` plants one mistake at a time in the real, hand-verified numbers and asks whether any check gets worse. The wrong figures are mostly real ones from the same filing (the parent company's revenue, one segment's depreciation); two kinds are made up and say so.

**627 of 724 planted mistakes were caught (87%).** Of the 477 that moved a multiple by 5% or more, 442 were caught (93%).

| Planted mistake | Planted | Caught | Moved a multiple by 5% or more | Of those, caught |
|---|---|---|---|---|
| One borrowing or lease line is not mapped | 95 | 95 | 41 | 41 |
| Lease liabilities counted twice | 11 | 3 | 2 | 1 |
| A partial sales line used as revenue | 11 | 11 | 10 | 10 |
| Parent-company figure instead of the group's | 82 | 82 | 74 | 74 |
| One segment's figure instead of the group's | 30 | 29 | 25 | 25 |
| Last year's column (made up: 7% lower) | 162 | 99 | 82 | 57 |
| Thousands read as yen (made up) | 162 | 155 | 147 | 145 |
| Profit and loss mixed up | 42 | 39 | 42 | 39 |
| Equity including minority shareholders | 24 | 23 | 7 | 7 |
| Minority interests missed | 24 | 23 | 5 | 5 |
| Net income including minority shareholders | 24 | 20 | 10 | 8 |
| Depreciation in overheads only | 10 | 10 | 5 | 5 |
| Goodwill amortisation not added back | 2 | 2 | 1 | 1 |
| Treasury shares not deducted | 24 | 17 | 9 | 9 |
| Bank deposits instead of cash and equivalents | 6 | 6 | 2 | 2 |
| Gross profit instead of operating income | 13 | 13 | 13 | 13 |
| Share split after year end missed | 2 | 0 | 2 | 0 |

Read this as an upper bound. The first version of the checks caught 380 of 477 mistakes that mattered (80%); six checks were then added for the ones it missed, and the table above is measured on the same mistakes. A kind of mistake nobody thought of is in neither number. The largest blind spot is last year's column: last year's income is a perfectly consistent number. The parser avoids it by reading only facts tagged as the current year.

On the real data the checks raise 5 alarms. Each was read against the filing: 5 point at something a reader should know, 0 are false.

Material mistakes that got past every check:

- 7203 Toyota Motor: net_income of last year (pe)
- 7203 Toyota Motor: operating_income sign flipped (ev_ebitda)
- 7267 Honda Motor: total_debt of last year (ev_sales, ev_ebitda)
- 7267 Honda Motor: total_debt in thousands (ev_sales, ev_ebitda)
- 7201 Nissan Motor: total_debt of last year (ev_sales, ev_ebitda)
- 7269 Suzuki Motor: operating_income of last year (ev_ebitda)
- 7269 Suzuki Motor: net_income of last year (pe)
- 7270 Subaru: net_income of last year (pe)
- 7261 Mazda Motor: net_income of last year (pe)
- 7261 Mazda Motor: total_debt of last year (ev_sales, ev_ebitda)
- 8058 Mitsubishi Corporation: net_income of last year (pe)
- 8058 Mitsubishi Corporation: profit includes minorities (pe)
- 8031 Mitsui & Co.: net_income of last year (pe)
- 8001 ITOCHU: leases added again (ev_sales)
- 8001 ITOCHU: net_income of last year (pe)
- 8053 Sumitomo Corporation: net_income of last year (pe)
- 8053 Sumitomo Corporation: profit includes minorities (pe)
- 8053 Sumitomo Corporation: split missed (ev_sales, pe, pb)
- 8002 Marubeni: net_income of last year (pe)
- 6758 Sony Group: net_income sign flipped (pe)
- 6501 Hitachi: net_income of last year (pe)
- 6752 Panasonic Holdings: net_income of last year (pe)
- 6503 Mitsubishi Electric: net_income of last year (pe)
- 6702 Fujitsu: net_income of last year (pe)
- 9432 NTT: net_income of last year (pe)
- 9433 KDDI: net_income of last year (pe)
- 9433 KDDI: operating_income sign flipped (ev_ebitda)
- 9434 SoftBank Corp.: net_income of last year (pe)
- 3382 Seven & i Holdings: net_income of last year (pe)
- 8267 AEON: operating_income in thousands (ev_ebitda)
- 7532 Pan Pacific International: operating_income of last year (ev_ebitda)
- 7532 Pan Pacific International: net_income of last year (pe)
- 3099 Isetan Mitsukoshi Holdings: operating_income of last year (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: net_income of last year (pe)
- 3099 Isetan Mitsukoshi Holdings: split missed (ev_sales, ev_ebitda, pe, pb)
