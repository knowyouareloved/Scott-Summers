# Models for the whole market: tables

Workshop: the 136, fiscal 2019 to 2025, years that have been looked at many times. Exploratory, no evidence.

Made by `guidance/scale/study.py`; how to read them, and the bars, in `docs/SCALE.md`. CRPS: lower is better. In brackets 95% intervals over fiscal years (for a missing industry: over industries).

## Revenue: every method, 825 company-years

| | CRPS × 100 | over the plain sum's, mean of years | over `hier`'s | years below `hier` | 50% held | 80% held | lowest and highest year |
|---|---:|---:|---:|---:|---:|---:|---|
| `rest` | 4.08 | 1.000 | 1.545 (1.414 to 1.676) | 0 of 7 | 47% | 75% | 55% to 93% |
| `share` | 3.12 | 0.745 | 1.136 (0.950 to 1.323) | 2 of 7 | 44% | 77% | 43% to 92% |
| `hier` | 2.68 | 0.652 | 1.000 (1.000 to 1.000) | 0 of 7 | 48% | 76% | 59% to 95% |
| `tree-old` | 2.69 | 0.654 | 1.002 (0.996 to 1.009) | 5 of 7 | 48% | 77% | 63% to 95% |
| `tree` | 2.60 | 0.639 | 0.982 (0.951 to 1.013) | 5 of 7 | 54% | 80% | 67% to 96% |
| `boost` | 3.00 | 0.723 | 1.109 (1.022 to 1.196) | 1 of 7 | 38% | 67% | 47% to 82% |
| `both` | 2.71 | 0.660 | 1.012 (0.979 to 1.046) | 3 of 7 | 48% | 75% | 60% to 93% |

## Revenue: more training companies, forecasts of hidden ones

Fiscal 2021, 2022, 2023, 2024, 2025: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 14 | 2.62 | 1.071 (1.005 to 1.136) | 62% | 88% |
| `tree` | 27 | 2.55 | 1.042 (1.002 to 1.082) | 58% | 86% |
| `tree` | 55 | 2.51 | 1.018 (1.011 to 1.025) | 57% | 84% |
| `tree` | 108 | 2.46 | 1.000 (1.000 to 1.000) | 57% | 84% |
| `boost` | 14 | 2.81 | 1.058 (1.005 to 1.111) | 46% | 73% |
| `boost` | 27 | 2.85 | 1.068 (1.028 to 1.107) | 42% | 70% |
| `boost` | 55 | 2.80 | 1.047 (1.033 to 1.061) | 42% | 70% |
| `boost` | 108 | 2.67 | 1.000 (1.000 to 1.000) | 43% | 72% |
| `both` | 14 | 2.58 | 1.042 (0.989 to 1.095) | 56% | 83% |
| `both` | 27 | 2.58 | 1.038 (1.008 to 1.067) | 53% | 81% |
| `both` | 55 | 2.55 | 1.024 (1.012 to 1.036) | 52% | 79% |
| `both` | 108 | 2.49 | 1.000 (1.000 to 1.000) | 51% | 78% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` | over `hier` |
|---|---:|---:|---:|---|---|---:|---:|---:|
| `tree` | 7 | -6.8% (-16.2% to +3.6%) | 0.970 (0.946 to 0.994) | cannot tell | not more honest | 0.645 (0.573 to 0.717) | 0.879 (0.698 to 1.060) | 0.968 (0.933 to 1.003) |
| `boost` | 5 | -1.9% (-3.5% to -0.2%) | 0.955 (0.943 to 0.968) | gain | not more honest | 0.691 (0.548 to 0.835) | 1.029 (0.827 to 1.232) | 1.072 (0.989 to 1.155) |
| `both` | 5 | -1.3% (-3.2% to +0.5%) | 0.977 (0.965 to 0.988) | cannot tell | not more honest | 0.641 (0.524 to 0.759) | 0.958 (0.758 to 1.157) | 0.995 (0.957 to 1.034) |

## Revenue: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 16 | 544 | 1.005 (0.980 to 1.029) | 85% | 80% | cannot tell |
| `boost` | 16 | 544 | 1.002 (0.947 to 1.057) | 66% | 62% | cannot tell |
| `both` | 16 | 544 | 0.995 (0.957 to 1.033) | 78% | 73% | cannot tell |

## Revenue: totals, 7 years

Shared shocks of `tree`: better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 76 of 115 | 1.000 (0) | 1.000 | 3 of 7 | 2.7 |
| `tree` | 0.913 (7) | 0.997 (4) | 88 of 115 | 0.949 (6) | 0.937 | 4 of 7 | 4.0 |
| `factors` | 0.912 (6) | 0.996 (4) | 94 of 115 | 0.984 (4) | 0.925 | 6 of 7 | 5.5 |
| `rest` | 2.000 (0) | 1.664 (0) | 69 of 115 | 1.936 (4) | 1.590 | 3 of 7 | 2.6 |

## Operating profit: every method, 843 company-years

| | CRPS × 100 | over the plain sum's, mean of years | over `hier`'s | years below `hier` | 50% held | 80% held | lowest and highest year |
|---|---:|---:|---:|---:|---:|---:|---|
| `rest` | 2.03 | 1.000 | 1.201 (1.085 to 1.317) | 0 of 7 | 44% | 73% | 54% to 89% |
| `share` | 1.97 | 0.970 | 1.174 (0.958 to 1.391) | 1 of 7 | 43% | 75% | 57% to 87% |
| `hier` | 1.70 | 0.840 | 1.000 (1.000 to 1.000) | 0 of 7 | 40% | 70% | 56% to 85% |
| `tree-old` | 1.70 | 0.840 | 1.000 (0.997 to 1.003) | 3 of 7 | 39% | 71% | 57% to 87% |
| `tree` | 1.65 | 0.819 | 0.980 (0.922 to 1.037) | 4 of 7 | 45% | 76% | 66% to 89% |
| `boost` | 1.61 | 0.806 | 0.955 (0.855 to 1.054) | 3 of 7 | 39% | 69% | 52% to 80% |
| `both` | 1.58 | 0.790 | 0.940 (0.885 to 0.995) | 6 of 7 | 44% | 74% | 61% to 85% |

## Operating profit: more training companies, forecasts of hidden ones

Fiscal 2021, 2022, 2023, 2024, 2025: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 14 | 1.86 | 1.081 (1.009 to 1.152) | 54% | 84% |
| `tree` | 27 | 1.77 | 1.037 (0.982 to 1.092) | 50% | 83% |
| `tree` | 55 | 1.72 | 1.011 (0.975 to 1.047) | 48% | 81% |
| `tree` | 101 | 1.71 | 1.000 (1.000 to 1.000) | 48% | 78% |
| `boost` | 14 | 1.82 | 1.161 (1.061 to 1.262) | 39% | 69% |
| `boost` | 27 | 1.69 | 1.087 (1.042 to 1.132) | 41% | 70% |
| `boost` | 55 | 1.62 | 1.039 (0.987 to 1.090) | 41% | 71% |
| `boost` | 101 | 1.56 | 1.000 (1.000 to 1.000) | 43% | 75% |
| `both` | 14 | 1.75 | 1.105 (1.061 to 1.149) | 49% | 80% |
| `both` | 27 | 1.66 | 1.052 (1.042 to 1.063) | 49% | 79% |
| `both` | 55 | 1.60 | 1.016 (0.995 to 1.036) | 46% | 78% |
| `both` | 101 | 1.58 | 1.000 (1.000 to 1.000) | 46% | 78% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` | over `hier` |
|---|---:|---:|---:|---|---|---:|---:|---:|
| `tree` | 7 | -6.4% (-14.4% to +2.4%) | 0.992 (0.969 to 1.014) | cannot tell | not more honest | 0.811 (0.755 to 0.867) | 0.861 (0.749 to 0.974) | 0.965 (0.880 to 1.049) |
| `boost` | 5 | -5.0% (-7.4% to -2.5%) | 0.964 (0.916 to 1.012) | gain | not more honest | 0.753 (0.571 to 0.935) | 0.776 (0.529 to 1.022) | 0.936 (0.752 to 1.120) |
| `both` | 5 | -3.4% (-4.6% to -2.2%) | 0.985 (0.965 to 1.005) | gain | more honest | 0.747 (0.648 to 0.847) | 0.767 (0.599 to 0.935) | 0.933 (0.828 to 1.037) |

## Operating profit: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 15 | 545 | 1.009 (0.974 to 1.043) | 81% | 77% | cannot tell |
| `boost` | 15 | 545 | 1.020 (0.983 to 1.058) | 68% | 66% | cannot tell |
| `both` | 15 | 545 | 1.018 (0.982 to 1.054) | 76% | 73% | cannot tell |

## Operating profit: totals, 7 years

Shared shocks of `tree`: not better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 79 of 111 | 1.000 (0) | 1.000 | 4 of 7 | 1.1 |
| `tree` | 0.995 (3) | 0.993 (5) | 89 of 111 | 0.982 (5) | 0.963 | 4 of 7 | 1.3 |
| `factors` | 1.002 (3) | 0.993 (4) | 95 of 111 | 1.103 (4) | 0.975 | 4 of 7 | 1.9 |
| `rest` | 1.571 (1) | 1.194 (2) | 70 of 111 | 1.093 (4) | 1.128 | 3 of 7 | 1.0 |

## The sampler

1782 fits of `tree`. Worst R-hat 1.056, smallest effective size 58; 6 still outside the bars after a second, longer try: revenue, sizes, fiscal 2021, 14; revenue, sizes, fiscal 2025, 14; revenue, industries, fiscal 2020, with; operating profit, sizes, fiscal 2019, 14; operating profit, sizes, fiscal 2024, 14; operating profit, industries, fiscal 2021, with.
