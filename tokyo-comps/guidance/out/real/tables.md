# Guidance workshop

WORKSHOP: years looked at many times before. Exploratory, not evidence.

panel `946b719cf824` · 4000 joint draws a year

## Revenue

### All companies at once

Learned from earlier years only. Scores over those of independent companies, below 1 is better: sums over the years; in brackets the mean of the yearly ratios and the years in which it was better.

| | independent | factors | all together |
|---|---:|---:|---:|
| **variogram score, pairs of one industry (decides)** | 1 | 0.967 (0.947; 3 of 7) | 3.150 (3.267; 0 of 7) |
| variogram score, all pairs | 1 | 1.000 (0.991; 3 of 7) | 3.555 (3.627; 0 of 7) |
| energy score | 1 | 1.000 (1.000; 3 of 7) | 1.099 (1.092; 0 of 7) |
| CRPS of the total of all companies | 1 | 0.927 (1.187; 4 of 7) | 0.989 (1.680; 3 of 7) |
| CRPS of the industries' totals | 1 | 0.994 (1.013; 4 of 7) | 1.007 (1.043; 3 of 7) |
| 80% range of the total held | 4 of 7 | 4 of 7 | 7 of 7 |
| 80% range of an industry's total held | 67% of 114 | 80% of 114 | 85% of 114 |

| Fiscal year | finished years learned from | year's share | industry's share | total: miss of the model, % | plain sum | own share |
|---|---:|---:|---:|---:|---:|---:|
| 2019 | 1 | 0.10 | 0.23 | 2.96 | 2.34 | 3.91 |
| 2020 | 2 | 0.11 | 0.21 | 3.81 | 0.33 | 4.89 |
| 2021 | 3 | 0.12 | 0.21 | 3.10 | 6.60 | 1.19 |
| 2022 | 4 | 0.12 | 0.19 | 1.55 | 8.51 | 1.02 |
| 2023 | 5 | 0.14 | 0.22 | 0.42 | 2.16 | 1.46 |
| 2024 | 6 | 0.13 | 0.24 | 0.49 | 1.95 | 1.68 |
| 2025 | 7 | 0.13 | 0.24 | 0.64 | 1.94 | 0.15 |

Misses are in % of last year's sales.

### What the first outcomes say about the rest

| Fiscal year | outcomes in by 10 June | still open | CRPS of the open ones after hearing them, over before |
|---|---:|---:|---:|
| 2019 | 37 | 84 | 1.035 |
| 2020 | 46 | 83 | 0.971 |
| 2021 | 47 | 33 | 0.899 |
| 2022 | 16 | 85 | 0.892 |
| 2023 | 47 | 85 | 0.999 |
| 2024 | 45 | 85 | 0.952 |
| 2025 | 48 | 84 | 0.989 |

Mean of the years: 0.962 (95% interval over years 0.914 to 1.011; below 1 in 6 of 7).

### Does it know when it does not know?

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 825 | 48% | 76% | 61% | 1.99 | 8.02 |
| fiscal year: 2019 | 121 | 39% | 67% | 34% | 2.02 | 5.90 |
| fiscal year: 2020 | 129 | 41% | 71% | 70% | 3.03 | 10.09 |
| fiscal year: 2021 | 80 | 49% | 74% | 66% | 1.56 | 6.90 |
| fiscal year: 2022 | 101 | 29% | 59% | 76% | 3.42 | 8.72 |
| fiscal year: 2023 | 132 | 54% | 77% | 61% | 1.90 | 8.36 |
| fiscal year: 2024 | 130 | 68% | 95% | 65% | 1.34 | 9.10 |
| fiscal year: 2025 | 132 | 55% | 86% | 62% | 1.73 | 8.06 |
| industry: autos | 53 | 30% | 51% | 66% | 3.31 | 9.46 |
| industry: chip_equipment | 38 | 39% | 68% | 74% | 3.81 | 15.02 |
| industry: daily_retail | 50 | 56% | 80% | 62% | 1.25 | 6.38 |
| industry: electronics | 53 | 34% | 79% | 62% | 2.42 | 8.79 |
| industry: food_drink | 78 | 56% | 88% | 60% | 1.30 | 6.12 |
| industry: household_goods | 31 | 52% | 84% | 55% | 1.64 | 6.05 |
| industry: internet | 49 | 63% | 86% | 47% | 1.35 | 7.80 |
| industry: leisure | 30 | 47% | 73% | 63% | 4.70 | 18.29 |
| industry: pharma | 49 | 39% | 69% | 61% | 2.99 | 8.90 |
| industry: railways | 73 | 47% | 71% | 64% | 2.47 | 9.42 |
| industry: restaurants | 80 | 49% | 82% | 74% | 1.46 | 6.33 |
| industry: retail | 51 | 65% | 82% | 57% | 1.34 | 7.80 |
| industry: specialty_retail | 41 | 61% | 83% | 56% | 1.40 | 7.04 |
| industry: telecom | 34 | 71% | 91% | 76% | 0.75 | 5.32 |
| industry: trading | 49 | 39% | 63% | 51% | 2.76 | 9.61 |
| industry: transport | 24 | 42% | 79% | 58% | 2.08 | 9.25 |
| industry: utilities | 42 | 36% | 67% | 50% | 3.75 | 12.12 |
| size, by last year's sales: largest third | 273 | 43% | 70% | 59% | 2.42 | 9.21 |
| size, by last year's sales: middle third | 275 | 51% | 79% | 60% | 1.75 | 7.11 |
| size, by last year's sales: smallest third | 277 | 51% | 80% | 65% | 1.87 | 7.61 |
| width of the range: middle third | 275 | 48% | 77% | 61% | 2.07 | 8.20 |
| width of the range: narrowest third | 277 | 49% | 78% | 63% | 1.20 | 5.45 |
| width of the range: widest third | 273 | 49% | 74% | 60% | 3.05 | 13.52 |
| year ends in: March | 544 | 46% | 74% | 63% | 2.32 | 8.75 |
| year ends in: another month | 281 | 54% | 82% | 58% | 1.45 | 6.78 |

Rank correlation between the width of a range and the size of its miss: 0.32.

### A company the model never met

544 company-years; worst R-hat of the fits 1.049. CRPS as a share of the same case with the company in the fit.

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | own years, only the exchange's industry known | industry alone, no own years |
|---|---:|---:|---:|---:|---:|---:|
| four fifths | 0.994 | 0.844 | 0.673 | 74% | 0.987 | 1.022 |
| four fifths, another seed | 0.997 | 0.847 | 0.675 | 74% | 0.988 | 1.023 |
| 55 | 1.025 | 0.870 | 0.694 | 74% | 1.007 | 1.055 |
| 27 | 1.009 | 0.857 | 0.684 | 77% | 1.003 | 1.039 |
| 14 | 1.016 | 0.863 | 0.688 | 82% | 1.005 | 1.051 |

### What more companies are worth

CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.

| Companies in the fit | own filed years used | years worse | industry alone, no own years | years worse |
|---|---:|---:|---:|---:|
| four fifths, another seed | 1.002 (0.999 to 1.005) | 5 of 7 | 1.001 (0.995 to 1.006) | 5 of 7 |
| 55 | 1.024 (0.988 to 1.060) | 5 of 7 | 1.025 (0.989 to 1.062) | 5 of 7 |
| 27 | 1.028 (0.960 to 1.097) | 4 of 7 | 1.026 (0.963 to 1.089) | 4 of 7 |
| 14 | 1.047 (0.953 to 1.141) | 3 of 7 | 1.047 (0.954 to 1.141) | 5 of 7 |

## Operating profit

### All companies at once

Learned from earlier years only. Scores over those of independent companies, below 1 is better: sums over the years; in brackets the mean of the yearly ratios and the years in which it was better.

| | independent | factors | all together |
|---|---:|---:|---:|
| **variogram score, pairs of one industry (decides)** | 1 | 1.052 (1.040; 2 of 7) | 3.507 (3.673; 0 of 7) |
| variogram score, all pairs | 1 | 1.015 (1.011; 2 of 7) | 3.397 (3.752; 0 of 7) |
| energy score | 1 | 1.001 (1.001; 3 of 7) | 1.104 (1.108; 0 of 7) |
| CRPS of the total of all companies | 1 | 0.944 (0.996; 4 of 7) | 1.184 (1.414; 3 of 7) |
| CRPS of the industries' totals | 1 | 0.985 (0.992; 5 of 7) | 0.988 (1.006; 5 of 7) |
| 80% range of the total held | 3 of 7 | 5 of 7 | 7 of 7 |
| 80% range of an industry's total held | 71% of 111 | 81% of 111 | 89% of 111 |

| Fiscal year | finished years learned from | year's share | industry's share | total: miss of the model, % | plain sum | own share |
|---|---:|---:|---:|---:|---:|---:|
| 2019 | 1 | 0.07 | 0.23 | 0.59 | 0.47 | 0.53 |
| 2020 | 2 | 0.08 | 0.22 | 0.48 | 0.20 | 0.55 |
| 2021 | 3 | 0.05 | 0.29 | 0.23 | 0.26 | 1.87 |
| 2022 | 4 | 0.04 | 0.28 | 0.85 | 1.19 | 0.78 |
| 2023 | 5 | 0.05 | 0.24 | 0.58 | 0.72 | 0.13 |
| 2024 | 6 | 0.05 | 0.23 | 0.29 | 0.06 | 0.44 |
| 2025 | 7 | 0.04 | 0.23 | 0.58 | 0.37 | 0.51 |

Misses are in % of last year's sales.

### What the first outcomes say about the rest

| Fiscal year | outcomes in by 10 June | still open | CRPS of the open ones after hearing them, over before |
|---|---:|---:|---:|
| 2019 | 25 | 77 | 1.004 |
| 2020 | 45 | 77 | 0.964 |
| 2021 | 46 | 78 | 1.051 |
| 2022 | 44 | 79 | 1.009 |
| 2023 | 45 | 79 | 1.041 |
| 2024 | 44 | 79 | 0.984 |
| 2025 | 46 | 79 | 1.117 |

Mean of the years: 1.024 (95% interval over years 0.977 to 1.071; below 1 in 2 of 7).

### Does it know when it does not know?

| Group | company-years | 50% range held | 80% range held | outcome above the middle | typical miss | typical 80% width |
|---|---:|---:|---:|---:|---:|---:|
| all | 843 | 40% | 70% | 54% | 0.99 | 3.51 |
| first half: operating loss | 76 | 24% | 41% | 59% | 2.99 | 5.54 |
| first half: operating profit | 767 | 42% | 73% | 53% | 0.89 | 3.37 |
| fiscal year: 2019 | 102 | 36% | 64% | 38% | 0.64 | 2.31 |
| fiscal year: 2020 | 122 | 37% | 67% | 50% | 1.46 | 4.51 |
| fiscal year: 2021 | 124 | 33% | 56% | 50% | 1.20 | 3.30 |
| fiscal year: 2022 | 123 | 33% | 68% | 67% | 1.34 | 3.79 |
| fiscal year: 2023 | 124 | 35% | 66% | 60% | 1.05 | 3.44 |
| fiscal year: 2024 | 123 | 52% | 85% | 52% | 0.79 | 3.85 |
| fiscal year: 2025 | 125 | 54% | 82% | 56% | 0.70 | 3.60 |
| industry: autos | 58 | 31% | 72% | 52% | 1.06 | 3.42 |
| industry: chip_equipment | 43 | 19% | 56% | 67% | 3.16 | 6.84 |
| industry: daily_retail | 55 | 55% | 89% | 55% | 0.22 | 1.11 |
| industry: electronics | 55 | 40% | 69% | 60% | 0.93 | 3.16 |
| industry: food_drink | 79 | 44% | 68% | 51% | 0.56 | 1.85 |
| industry: household_goods | 23 | 35% | 78% | 39% | 0.98 | 3.85 |
| industry: internet | 52 | 38% | 63% | 58% | 2.06 | 6.10 |
| industry: leisure | 35 | 46% | 77% | 43% | 2.92 | 9.71 |
| industry: pharma | 47 | 26% | 53% | 49% | 3.66 | 8.71 |
| industry: railways | 85 | 31% | 52% | 45% | 1.54 | 3.97 |
| industry: restaurants | 89 | 44% | 71% | 55% | 0.68 | 2.61 |
| industry: retail | 56 | 46% | 82% | 59% | 0.58 | 2.44 |
| industry: specialty_retail | 48 | 50% | 88% | 48% | 0.57 | 2.46 |
| industry: telecom | 35 | 49% | 77% | 63% | 0.84 | 3.85 |
| industry: trading | 7 | 57% | 100% | 71% | 0.27 | 1.71 |
| industry: transport | 27 | 44% | 63% | 63% | 1.29 | 4.68 |
| industry: utilities | 49 | 43% | 69% | 55% | 1.19 | 5.17 |
| size, by last year's sales: largest third | 279 | 40% | 71% | 52% | 1.04 | 3.64 |
| size, by last year's sales: middle third | 281 | 42% | 72% | 53% | 0.81 | 3.07 |
| size, by last year's sales: smallest third | 283 | 39% | 68% | 57% | 1.05 | 3.69 |
| width of the range: middle third | 281 | 38% | 72% | 52% | 0.99 | 3.60 |
| width of the range: narrowest third | 283 | 42% | 71% | 57% | 0.43 | 1.64 |
| width of the range: widest third | 279 | 40% | 67% | 53% | 2.43 | 7.29 |
| year ends in: March | 552 | 36% | 66% | 55% | 1.20 | 3.80 |
| year ends in: another month | 291 | 47% | 77% | 52% | 0.60 | 2.60 |

Rank correlation between the width of a range and the size of its miss: 0.53.

### A company the model never met

552 company-years; worst R-hat of the fits 1.097. CRPS as a share of the same case with the company in the fit.

| Companies in the fit | own filed years used | of own share's | of the plain sum's | 80% held | own years, only the exchange's industry known | industry alone, no own years |
|---|---:|---:|---:|---:|---:|---:|
| four fifths | 0.999 | 0.882 | 0.842 | 70% | 0.967 | 1.042 |
| four fifths, another seed | 0.999 | 0.882 | 0.842 | 70% | 0.968 | 1.043 |
| 55 | 1.001 | 0.884 | 0.844 | 72% | 0.972 | 1.045 |
| 27 | 1.011 | 0.893 | 0.853 | 73% | 0.970 | 1.060 |
| 14 | 0.936 | 0.826 | 0.789 | 76% | 0.918 | 0.979 |

### What more companies are worth

CRPS over that of the fit with four fifths of the companies, same hidden company-years; mean of the fiscal years and 95% interval over them. Above 1: fewer companies are worse. The row with another seed is the sampler's own noise.

| Companies in the fit | own filed years used | years worse | industry alone, no own years | years worse |
|---|---:|---:|---:|---:|
| four fifths, another seed | 1.001 (0.996 to 1.006) | 3 of 7 | 1.001 (0.996 to 1.006) | 3 of 7 |
| 55 | 1.000 (0.962 to 1.039) | 3 of 7 | 1.000 (0.959 to 1.041) | 3 of 7 |
| 27 | 1.010 (0.980 to 1.041) | 4 of 7 | 1.015 (0.986 to 1.044) | 4 of 7 |
| 14 | 0.962 (0.814 to 1.111) | 4 of 7 | 0.963 (0.823 to 1.103) | 5 of 7 |
