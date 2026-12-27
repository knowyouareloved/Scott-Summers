# Guidance workshop (SYNTHETIC PANEL: made-up companies, not a finding)

WORKSHOP: years looked at many times before. Exploratory, not evidence.

panel `07989268b7db` · 400 joint draws a year

## Revenue

### All companies at once

Learned from earlier years only. Scores over those of independent companies, below 1 is better: sums over the years; in brackets the mean of the yearly ratios and the years in which it was better.

| | independent | factors | all together |
|---|---:|---:|---:|
| CRPS of the total of all companies | 1 | 1.060 (1.162; 3 of 7) | 1.468 (1.716; 1 of 7) |
| CRPS of the industries' totals | 1 | 1.036 (1.089; 1 of 7) | 1.034 (1.126; 1 of 7) |
| variogram score, pairs of one industry | 1 | 0.818 (0.820; 7 of 7) | 2.944 (3.037; 0 of 7) |
| variogram score, all pairs | 1 | 0.999 (0.960; 5 of 7) | 3.340 (3.624; 0 of 7) |
| energy score | 1 | 0.997 (0.993; 4 of 7) | 1.053 (1.061; 0 of 7) |
| 80% range of the total held | 6 of 7 | 7 of 7 | 7 of 7 |
| 80% range of an industry's total held | 86% of 49 | 90% of 49 | 92% of 49 |

| Fiscal year | finished years learned from | year's share | industry's share | total: miss of the model, % | plain sum | own share |
|---|---:|---:|---:|---:|---:|---:|
| 2019 | 0 | 0.12 | 0.12 | 0.31 | 5.91 | 0.24 |
| 2020 | 1 | 0.16 | 0.10 | 0.16 | 6.61 | 0.19 |
| 2021 | 2 | 0.24 | 0.50 | 0.75 | 7.54 | 0.42 |
| 2022 | 3 | 0.20 | 0.50 | 0.15 | 1.64 | 0.43 |
| 2023 | 4 | 0.16 | 0.48 | 0.48 | 4.63 | 0.23 |
| 2024 | 5 | 0.14 | 0.44 | 0.44 | 5.35 | 0.50 |
| 2025 | 6 | 0.12 | 0.42 | 0.10 | 1.73 | 0.00 |

Misses are in % of last year's sales.

### What the first outcomes say about the rest

| Fiscal year | outcomes in by 10 June | still open | CRPS of the open ones after hearing them, over before |
|---|---:|---:|---:|
| 2019 | 12 | 25 | 0.988 |
| 2020 | 15 | 24 | 0.890 |
| 2021 | 15 | 5 | 1.128 |
| 2022 | 3 | 25 | 1.022 |
| 2023 | 14 | 25 | 1.023 |
| 2024 | 17 | 25 | 1.102 |
| 2025 | 17 | 25 | 0.952 |

Mean of the years: 1.015 (95% interval over years 0.939 to 1.091; below 1 in 3 of 7).

### While the reports come in

Miss of the total of all companies, in % of last year's sales, mean of the seasons. Silent companies stand at the start-of-year forecast; "hearing" moves it by what the companies that have reported brought.

| Share of companies that have reported | miss | miss, hearing | CRPS of the silent ones, hearing over alone: sums | seasons better |
|---:|---:|---:|---:|---:|
| 0% | 4.49 | 4.49 |  |  |
| 25% | 1.43 | 1.66 | 0.924 | 2 of 7 |
| 50% | 1.17 | 1.18 | 0.824 | 4 of 7 |
| 75% | 0.62 | 0.52 | 0.701 | 4 of 6 |
| 100% | 0.34 | 0.34 |  |  |

### Does it know when it does not know?

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 247 | 57% | 86% | 58% | 0.63 | 3.04 |
| fiscal year: 2019 | 37 | 70% | 100% | 49% | 0.49 | 3.21 |
| fiscal year: 2020 | 39 | 23% | 46% | 79% | 1.47 | 2.76 |
| fiscal year: 2021 | 20 | 50% | 75% | 70% | 0.82 | 3.35 |
| fiscal year: 2022 | 28 | 57% | 96% | 57% | 0.70 | 3.45 |
| fiscal year: 2023 | 39 | 69% | 90% | 49% | 0.52 | 3.14 |
| fiscal year: 2024 | 42 | 55% | 93% | 45% | 0.51 | 2.90 |
| fiscal year: 2025 | 42 | 69% | 98% | 62% | 0.52 | 2.61 |
| industry: ecommerce | 30 | 43% | 73% | 60% | 0.89 | 3.38 |
| industry: electronics | 33 | 45% | 85% | 48% | 0.85 | 3.18 |
| industry: food | 31 | 68% | 94% | 71% | 0.50 | 2.74 |
| industry: railways | 32 | 53% | 75% | 75% | 0.61 | 2.80 |
| industry: restaurants | 28 | 43% | 75% | 50% | 1.00 | 3.24 |
| industry: retail | 41 | 73% | 90% | 68% | 0.54 | 3.28 |
| industry: telecom | 24 | 58% | 100% | 33% | 0.41 | 2.80 |
| industry: utilities | 28 | 64% | 96% | 46% | 0.58 | 2.91 |
| size, by last year's sales: largest third | 81 | 60% | 85% | 56% | 0.65 | 3.13 |
| size, by last year's sales: middle third | 82 | 52% | 87% | 56% | 0.69 | 2.99 |
| size, by last year's sales: smallest third | 84 | 57% | 86% | 62% | 0.56 | 2.92 |
| width of the range: middle third | 82 | 59% | 90% | 48% | 0.61 | 3.05 |
| width of the range: narrowest third | 84 | 58% | 89% | 64% | 0.53 | 2.70 |
| width of the range: widest third | 81 | 53% | 78% | 62% | 0.84 | 3.59 |
| year ends in: March | 154 | 56% | 88% | 56% | 0.63 | 2.96 |
| year ends in: another month | 93 | 58% | 83% | 60% | 0.64 | 3.15 |

Rank correlation between the width of a range and the size of its miss: 0.20.

### A company the model never met

11 company-years; worst R-hat of the fits 1.170. CRPS as a share of the same case with the company in the fit.

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | industry only |
|---|---:|---:|---:|---:|---:|
| four fifths | 1.016 | 0.852 | 0.341 | 100% | 2.304 |
| 14 | 1.195 | 1.003 | 0.401 | 100% | 2.973 |

### What more companies are worth

CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.

| Companies in the fit | own filed years used | years worse | industry only | years worse |
|---|---:|---:|---:|---:|
| 14 | 1.148 (-2.080 to 4.375) | 1 of 2 | 1.265 (-1.874 to 4.405) | 2 of 2 |

## Operating profit

### All companies at once

Learned from earlier years only. Scores over those of independent companies, below 1 is better: sums over the years; in brackets the mean of the yearly ratios and the years in which it was better.

| | independent | factors | all together |
|---|---:|---:|---:|
| CRPS of the total of all companies | 1 | 1.017 (1.146; 2 of 7) | 1.158 (1.766; 2 of 7) |
| CRPS of the industries' totals | 1 | 1.009 (1.023; 3 of 7) | 1.028 (1.076; 2 of 7) |
| variogram score, pairs of one industry | 1 | 0.984 (0.985; 3 of 7) | 4.939 (5.019; 0 of 7) |
| variogram score, all pairs | 1 | 1.000 (1.000; 3 of 7) | 5.027 (5.067; 0 of 7) |
| energy score | 1 | 1.010 (1.010; 2 of 7) | 1.118 (1.122; 0 of 7) |
| 80% range of the total held | 5 of 7 | 5 of 7 | 7 of 7 |
| 80% range of an industry's total held | 82% of 56 | 89% of 56 | 93% of 56 |

| Fiscal year | finished years learned from | year's share | industry's share | total: miss of the model, % | plain sum | own share |
|---|---:|---:|---:|---:|---:|---:|
| 2019 | 0 | 0.12 | 0.12 | 0.00 | 0.79 | 0.12 |
| 2020 | 1 | 0.08 | 0.11 | 0.33 | 0.30 | 0.57 |
| 2021 | 2 | 0.12 | 0.27 | 0.61 | 2.66 | 0.60 |
| 2022 | 3 | 0.10 | 0.26 | 0.15 | 2.04 | 0.28 |
| 2023 | 4 | 0.09 | 0.20 | 0.08 | 0.77 | 0.17 |
| 2024 | 5 | 0.09 | 0.18 | 0.05 | 0.85 | 0.09 |
| 2025 | 6 | 0.08 | 0.15 | 0.10 | 1.85 | 0.29 |

Misses are in % of last year's sales.

### What the first outcomes say about the rest

| Fiscal year | outcomes in by 10 June | still open | CRPS of the open ones after hearing them, over before |
|---|---:|---:|---:|
| 2019 | 11 | 24 | 1.039 |
| 2020 | 14 | 23 | 0.910 |
| 2021 | 14 | 26 | 0.872 |
| 2022 | 13 | 24 | 1.010 |
| 2023 | 13 | 24 | 0.985 |
| 2024 | 16 | 24 | 1.039 |
| 2025 | 16 | 24 | 0.979 |

Mean of the years: 0.976 (95% interval over years 0.917 to 1.035; below 1 in 4 of 7).

### While the reports come in

Miss of the total of all companies, in % of last year's sales, mean of the seasons. Silent companies stand at the start-of-year forecast; "hearing" moves it by what the companies that have reported brought.

| Share of companies that have reported | miss | miss, hearing | CRPS of the silent ones, hearing over alone: sums | seasons better |
|---:|---:|---:|---:|---:|
| 0% | 2.42 | 2.42 |  |  |
| 25% | 0.63 | 0.38 | 0.943 | 2 of 7 |
| 50% | 0.50 | 0.34 | 0.787 | 2 of 7 |
| 75% | 0.34 | 0.24 | 0.735 | 5 of 6 |
| 100% | 0.19 | 0.19 |  |  |

### Does it know when it does not know?

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 266 | 50% | 79% | 47% | 0.32 | 1.20 |
| first half: operating loss | 34 | 32% | 53% | 41% | 0.45 | 1.22 |
| first half: operating profit | 232 | 53% | 83% | 48% | 0.28 | 1.20 |
| fiscal year: 2019 | 35 | 37% | 80% | 40% | 0.38 | 1.16 |
| fiscal year: 2020 | 37 | 46% | 65% | 46% | 0.37 | 1.31 |
| fiscal year: 2021 | 40 | 40% | 72% | 57% | 0.39 | 1.20 |
| fiscal year: 2022 | 37 | 49% | 81% | 32% | 0.37 | 1.21 |
| fiscal year: 2023 | 37 | 68% | 86% | 46% | 0.20 | 1.20 |
| fiscal year: 2024 | 40 | 57% | 85% | 57% | 0.27 | 1.24 |
| fiscal year: 2025 | 40 | 52% | 85% | 50% | 0.26 | 1.15 |
| industry: ecommerce | 34 | 50% | 71% | 71% | 0.37 | 1.32 |
| industry: electronics | 37 | 46% | 86% | 54% | 0.34 | 1.23 |
| industry: food | 26 | 54% | 88% | 35% | 0.25 | 1.12 |
| industry: railways | 28 | 39% | 75% | 36% | 0.39 | 1.14 |
| industry: restaurants | 33 | 45% | 67% | 42% | 0.37 | 1.16 |
| industry: retail | 47 | 55% | 89% | 51% | 0.26 | 1.24 |
| industry: telecom | 28 | 50% | 82% | 46% | 0.30 | 1.17 |
| industry: utilities | 33 | 58% | 73% | 36% | 0.24 | 1.22 |
| size, by last year's sales: largest third | 86 | 47% | 72% | 52% | 0.35 | 1.19 |
| size, by last year's sales: middle third | 87 | 53% | 83% | 51% | 0.30 | 1.23 |
| size, by last year's sales: smallest third | 93 | 51% | 83% | 40% | 0.31 | 1.17 |
| width of the range: middle third | 87 | 54% | 83% | 46% | 0.26 | 1.21 |
| width of the range: narrowest third | 93 | 48% | 83% | 45% | 0.28 | 1.10 |
| width of the range: widest third | 86 | 48% | 72% | 51% | 0.37 | 1.34 |
| year ends in: March | 169 | 47% | 79% | 43% | 0.34 | 1.19 |
| year ends in: another month | 97 | 56% | 79% | 56% | 0.25 | 1.22 |

Rank correlation between the width of a range and the size of its miss: 0.11.

### A company the model never met

11 company-years; worst R-hat of the fits 1.127. CRPS as a share of the same case with the company in the fit.

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | industry only |
|---|---:|---:|---:|---:|---:|
| four fifths | 1.043 | 0.497 | 0.242 | 100% | 1.453 |
| 14 | 0.978 | 0.466 | 0.227 | 100% | 1.369 |

### What more companies are worth

CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.

| Companies in the fit | own filed years used | years worse | industry only | years worse |
|---|---:|---:|---:|---:|
| 14 | 0.933 (0.563 to 1.302) | 0 of 2 | 0.952 (-0.076 to 1.980) | 1 of 2 |
