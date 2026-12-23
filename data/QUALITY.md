# Is every number right?

Written by `python -m pipeline.checks`. Do not edit by hand.

Data of 2026-12-05T23:58:45Z. 24 of 58 companies checked against their own annual report: 19 ok, 5 to look at closer, 0 with a problem. 438 checks passed, 5 gave a warning, 0 an error, 85 were not possible because the second figure is not in the facts we hold.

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

### 6758 Sony Group

- **warn** Net income contains no large result from businesses that were sold or spun off: Net income includes a business the company has sold or spun off, so P/E is not about the business that remains. Evidence: `CashFlowsFromOperatingActivitiesFromDiscontinuedOperationsOpeCFIFRS`, `CashFlowsFromInvestingActivitiesFromDiscontinuedOperationsInvCFIFRS`, `CashFlowsFromFinancingActivitiesFromDiscontinuedOperationsFinCFIFRS`.
  - Read against the filing (definition): The loss of 326,865m includes the spin-off of the financial services business. The filing puts profit from continuing operations at about 1,030.9bn, so P/E on the remaining business would be about 24x.

### 6702 Fujitsu

- **warn** Net income contains no large result from businesses that were sold or spun off: Net income includes a business the company has sold or spun off, so P/E is not about the business that remains. Evidence: `ManagementAnalysisOfFinancialPositionOperatingResultsAndCashFlowsTextBlock`, `NotesCashFlowInformationConsolidatedFinancialStatementsIFRSTextBlock`.
  - Read against the filing (definition): Group profit of 454.6bn (before minorities) includes 146.3bn from businesses that were sold. On continuing profit of 308.2bn the P/E would be about 22x, not 15x.

## All companies

| Code | Company | Sector | Verdict | Passed | Warnings | Errors | Not possible |
|---|---|---|---|---|---|---|---|
| 7203 | Toyota Motor | Automakers | ok | 18 | 0 | 0 | 4 |
| 7267 | Honda Motor | Automakers | look closer | 17 | 1 | 0 | 4 |
| 7201 | Nissan Motor | Automakers | look closer | 19 | 1 | 0 | 2 |
| 7269 | Suzuki Motor | Automakers | look closer | 17 | 1 | 0 | 4 |
| 7270 | Subaru | Automakers | ok | 18 | 0 | 0 | 4 |
| 7261 | Mazda Motor | Automakers | ok | 20 | 0 | 0 | 2 |
| 7211 | Mitsubishi Motors | Automakers | not fetched yet | 0 | 0 | 0 | 0 |
| 7202 | Isuzu Motors | Automakers | not fetched yet | 0 | 0 | 0 | 0 |
| 7272 | Yamaha Motor | Automakers | not fetched yet | 0 | 0 | 0 | 0 |
| 8058 | Mitsubishi Corporation | Trading houses (sogo shosha) | ok | 16 | 0 | 0 | 6 |
| 8031 | Mitsui & Co. | Trading houses (sogo shosha) | ok | 18 | 0 | 0 | 4 |
| 8001 | ITOCHU | Trading houses (sogo shosha) | ok | 18 | 0 | 0 | 4 |
| 8053 | Sumitomo Corporation | Trading houses (sogo shosha) | ok | 17 | 0 | 0 | 5 |
| 8002 | Marubeni | Trading houses (sogo shosha) | ok | 16 | 0 | 0 | 6 |
| 8015 | Toyota Tsusho | Trading houses (sogo shosha) | not fetched yet | 0 | 0 | 0 | 0 |
| 2768 | Sojitz | Trading houses (sogo shosha) | not fetched yet | 0 | 0 | 0 | 0 |
| 6758 | Sony Group | Electronics & industrials | look closer | 16 | 1 | 0 | 5 |
| 6501 | Hitachi | Electronics & industrials | ok | 19 | 0 | 0 | 3 |
| 6752 | Panasonic Holdings | Electronics & industrials | ok | 17 | 0 | 0 | 5 |
| 6503 | Mitsubishi Electric | Electronics & industrials | ok | 18 | 0 | 0 | 4 |
| 6702 | Fujitsu | Electronics & industrials | look closer | 19 | 1 | 0 | 2 |
| 6701 | NEC | Electronics & industrials | not fetched yet | 0 | 0 | 0 | 0 |
| 6504 | Fuji Electric | Electronics & industrials | not fetched yet | 0 | 0 | 0 | 0 |
| 6753 | Sharp | Electronics & industrials | not fetched yet | 0 | 0 | 0 | 0 |
| 9432 | NTT | Telecom | ok | 17 | 0 | 0 | 5 |
| 9433 | KDDI | Telecom | ok | 18 | 0 | 0 | 4 |
| 9434 | SoftBank Corp. | Telecom | ok | 20 | 0 | 0 | 2 |
| 3774 | Internet Initiative Japan | Telecom | not fetched yet | 0 | 0 | 0 | 0 |
| 9436 | Okinawa Cellular Telephone | Telecom | not fetched yet | 0 | 0 | 0 | 0 |
| 9983 | Fast Retailing | Retail | ok | 18 | 0 | 0 | 4 |
| 3382 | Seven & i Holdings | Retail | ok | 21 | 0 | 0 | 1 |
| 8267 | AEON | Retail | ok | 21 | 0 | 0 | 1 |
| 7532 | Pan Pacific International | Retail | ok | 20 | 0 | 0 | 2 |
| 3099 | Isetan Mitsukoshi Holdings | Retail | ok | 20 | 0 | 0 | 2 |
| 9843 | Nitori Holdings | Retail | not fetched yet | 0 | 0 | 0 | 0 |
| 7453 | Ryohin Keikaku | Retail | not fetched yet | 0 | 0 | 0 | 0 |
| 8233 | Takashimaya | Retail | not fetched yet | 0 | 0 | 0 | 0 |
| 3086 | J. Front Retailing | Retail | not fetched yet | 0 | 0 | 0 | 0 |
| 8035 | Tokyo Electron | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 6857 | Advantest | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 6146 | Disco | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 6920 | Lasertec | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 7735 | SCREEN Holdings | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 6525 | Kokusai Electric | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 7729 | Tokyo Seimitsu | Chip-making equipment | not fetched yet | 0 | 0 | 0 | 0 |
| 4502 | Takeda Pharmaceutical | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4519 | Chugai Pharmaceutical | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4568 | Daiichi Sankyo | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4503 | Astellas Pharma | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4578 | Otsuka Holdings | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4523 | Eisai | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 4507 | Shionogi | Pharmaceuticals | not fetched yet | 0 | 0 | 0 | 0 |
| 9020 | East Japan Railway | Railways | not fetched yet | 0 | 0 | 0 | 0 |
| 9022 | Central Japan Railway | Railways | not fetched yet | 0 | 0 | 0 | 0 |
| 9021 | West Japan Railway | Railways | not fetched yet | 0 | 0 | 0 | 0 |
| 9142 | Kyushu Railway | Railways | not fetched yet | 0 | 0 | 0 | 0 |
| 9005 | Tokyu | Railways | not fetched yet | 0 | 0 | 0 | 0 |
| 9042 | Hankyu Hanshin Holdings | Railways | not fetched yet | 0 | 0 | 0 | 0 |

## The checks

| Check | What must hold |
|---|---|
| `identity` | The filing was made by the company it is filed under here |
| `revenue_summary` | Revenue agrees with the five-year summary table |
| `revenue_segments` | Revenue agrees with sales to outside customers in the segment note |
| `operating_income_summary` | Operating income agrees with the summary table |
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
| `debt_limit` | Debt is smaller than total liabilities |
| `arithmetic` | Market value, enterprise value and multiples recompute from their parts |
| `price_range` | The price lies inside its 52-week range |
| `freshness` | The annual report is less than 15 months old |

## How good are the checks?

`python -m pipeline.checks_experiment` plants one mistake at a time in the real, hand-verified numbers and asks whether any check gets worse. The wrong figures are mostly real ones from the same filing (the parent company's revenue, one segment's depreciation); two kinds are made up and say so.

**554 of 724 planted mistakes were caught (77%).** Of the 477 that moved a multiple by 5% or more, 380 were caught (80%).

| Planted mistake | Planted | Caught | Moved a multiple by 5% or more | Of those, caught |
|---|---|---|---|---|
| One borrowing or lease line is not mapped | 95 | 95 | 41 | 41 |
| Lease liabilities counted twice | 11 | 3 | 2 | 1 |
| A partial sales line used as revenue | 11 | 11 | 10 | 10 |
| Parent-company figure instead of the group's | 82 | 69 | 74 | 61 |
| One segment's figure instead of the group's | 30 | 29 | 25 | 25 |
| Last year's column (made up: 7% lower) | 162 | 105 | 82 | 59 |
| Thousands read as yen (made up) | 162 | 126 | 147 | 120 |
| Profit and loss mixed up | 42 | 28 | 42 | 28 |
| Equity including minority shareholders | 24 | 23 | 7 | 7 |
| Minority interests missed | 24 | 23 | 5 | 5 |
| Net income including minority shareholders | 24 | 4 | 10 | 3 |
| Depreciation in overheads only | 10 | 10 | 5 | 5 |
| Goodwill amortisation not added back | 2 | 2 | 1 | 1 |
| Treasury shares not deducted | 24 | 17 | 9 | 9 |
| Bank deposits instead of cash and equivalents | 6 | 6 | 2 | 2 |
| Gross profit instead of operating income | 13 | 3 | 13 | 3 |
| Share split after year end missed | 2 | 0 | 2 | 0 |

On the real data the checks raise 5 alarms. Each was read against the filing: 5 point at something a reader should know, 0 are false.

Material mistakes that got past every check:

- 7203 Toyota Motor: operating_income of the parent company (ev_ebitda)
- 7203 Toyota Motor: operating_income in thousands (ev_ebitda)
- 7203 Toyota Motor: net_income of last year (pe)
- 7203 Toyota Motor: total_debt in thousands (ev_sales, ev_ebitda)
- 7203 Toyota Motor: operating_income sign flipped (ev_ebitda)
- 7267 Honda Motor: total_debt of last year (ev_sales, ev_ebitda)
- 7267 Honda Motor: total_debt in thousands (ev_sales, ev_ebitda)
- 7201 Nissan Motor: operating_income of the parent company (ev_ebitda)
- 7201 Nissan Motor: operating_income in thousands (ev_ebitda)
- 7201 Nissan Motor: operating_income sign flipped (ev_ebitda)
- 7201 Nissan Motor: gross profit (ev_ebitda)
- 7269 Suzuki Motor: operating_income of the parent company (ev_ebitda)
- 7269 Suzuki Motor: operating_income of last year (ev_ebitda)
- 7269 Suzuki Motor: operating_income in thousands (ev_ebitda)
- 7269 Suzuki Motor: net_income of last year (pe)
- 7269 Suzuki Motor: total_debt in thousands (ev_sales, ev_ebitda)
- 7269 Suzuki Motor: operating_income sign flipped (ev_ebitda)
- 7269 Suzuki Motor: gross profit (ev_ebitda)
- 7270 Subaru: operating_income of the parent company (ev_ebitda)
- 7270 Subaru: operating_income in thousands (ev_ebitda)
- 7270 Subaru: net_income of last year (pe)
- 7270 Subaru: total_debt in thousands (ev_sales, ev_ebitda)
- 7270 Subaru: operating_income sign flipped (ev_ebitda)
- 7270 Subaru: gross profit (ev_ebitda)
- 7261 Mazda Motor: operating_income of the parent company (ev_ebitda)
- 7261 Mazda Motor: operating_income in thousands (ev_ebitda)
- 7261 Mazda Motor: net_income of last year (pe)
- 7261 Mazda Motor: operating_income sign flipped (ev_ebitda)
- 7261 Mazda Motor: gross profit (ev_ebitda)
- 8058 Mitsubishi Corporation: net_income of last year (pe)
- 8058 Mitsubishi Corporation: total_debt in thousands (ev_sales)
- 8058 Mitsubishi Corporation: profit includes minorities (pe)
- 8031 Mitsui & Co.: net_income of last year (pe)
- 8031 Mitsui & Co.: total_debt in thousands (ev_sales)
- 8001 ITOCHU: leases added again (ev_sales)
- 8001 ITOCHU: net_income of last year (pe)
- 8001 ITOCHU: total_debt in thousands (ev_sales)
- 8053 Sumitomo Corporation: net_income of last year (pe)
- 8053 Sumitomo Corporation: total_debt in thousands (ev_sales)
- 8053 Sumitomo Corporation: profit includes minorities (pe)
- 8053 Sumitomo Corporation: split missed (ev_sales, pe, pb)
- 8002 Marubeni: net_income of last year (pe)
- 8002 Marubeni: total_debt in thousands (ev_sales)
- 6758 Sony Group: total_debt in thousands (ev_sales, ev_ebitda)
- 6758 Sony Group: net_income sign flipped (pe)
- 6501 Hitachi: net_income of last year (pe)
- 6501 Hitachi: profit includes minorities (pe)
- 6752 Panasonic Holdings: operating_income of the parent company (ev_ebitda)
- 6752 Panasonic Holdings: operating_income in thousands (ev_ebitda)
- 6752 Panasonic Holdings: net_income of last year (pe)
- 6752 Panasonic Holdings: total_debt in thousands (ev_sales, ev_ebitda)
- 6752 Panasonic Holdings: operating_income sign flipped (ev_ebitda)
- 6752 Panasonic Holdings: profit includes minorities (pe)
- 6752 Panasonic Holdings: gross profit (ev_ebitda)
- 6503 Mitsubishi Electric: operating_income of the parent company (ev_ebitda)
- 6503 Mitsubishi Electric: operating_income in thousands (ev_ebitda)
- 6503 Mitsubishi Electric: net_income of last year (pe)
- 6503 Mitsubishi Electric: operating_income sign flipped (ev_ebitda)
- 6503 Mitsubishi Electric: profit includes minorities (pe)
- 6702 Fujitsu: net_income of last year (pe)
- 9432 NTT: operating_income of the parent company (ev_ebitda)
- 9432 NTT: operating_income in thousands (ev_ebitda)
- 9432 NTT: net_income of last year (pe)
- 9432 NTT: total_debt in thousands (ev_sales, ev_ebitda)
- 9432 NTT: operating_income sign flipped (ev_ebitda)
- 9433 KDDI: operating_income of the parent company (ev_ebitda)
- 9433 KDDI: operating_income in thousands (ev_ebitda)
- 9433 KDDI: net_income of last year (pe)
- 9433 KDDI: total_debt in thousands (ev_sales, ev_ebitda)
- 9433 KDDI: operating_income sign flipped (ev_ebitda)
- 9433 KDDI: profit includes minorities (pe)
- 9433 KDDI: gross profit (ev_ebitda)
- 9434 SoftBank Corp.: net_income of last year (pe)
- 9434 SoftBank Corp.: total_debt in thousands (ev_sales, ev_ebitda)
- 9983 Fast Retailing: profit includes minorities (pe)
- 3382 Seven & i Holdings: operating_income of the parent company (ev_ebitda)
- 3382 Seven & i Holdings: operating_income in thousands (ev_ebitda)
- 3382 Seven & i Holdings: net_income of last year (pe)
- 3382 Seven & i Holdings: operating_income sign flipped (ev_ebitda)
- 3382 Seven & i Holdings: gross profit (ev_ebitda)
- 8267 AEON: operating_income of the parent company (ev_ebitda)
- 8267 AEON: operating_income in thousands (ev_ebitda)
- 8267 AEON: operating_income sign flipped (ev_ebitda)
- 8267 AEON: gross profit (ev_ebitda)
- 7532 Pan Pacific International: operating_income of the parent company (ev_ebitda)
- 7532 Pan Pacific International: operating_income of last year (ev_ebitda)
- 7532 Pan Pacific International: operating_income in thousands (ev_ebitda)
- 7532 Pan Pacific International: net_income of last year (pe)
- 7532 Pan Pacific International: operating_income sign flipped (ev_ebitda)
- 7532 Pan Pacific International: gross profit (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: operating_income of the parent company (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: operating_income of last year (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: operating_income in thousands (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: net_income of last year (pe)
- 3099 Isetan Mitsukoshi Holdings: operating_income sign flipped (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: gross profit (ev_ebitda)
- 3099 Isetan Mitsukoshi Holdings: split missed (ev_sales, ev_ebitda, pe, pb)
