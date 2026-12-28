# Models for the whole market: tables

Made-up companies. The numbers mean nothing.

Made by `guidance/scale/study.py`; how to read them, and the bars, in `docs/SCALE.md`. CRPS: lower is better. In brackets 95% intervals over fiscal years (for a missing industry: over industries).

## Revenue: every method, 247 company-years

| | CRPS × 100 | over the plain sum's, mean of years | 50% held | 80% held | lowest and highest year |
|---|---:|---:|---:|---:|---|
| `rest` | 2.69 | 1.000 | 46% | 79% | 44% to 90% |
| `share` | 1.10 | 0.352 | 52% | 77% | 28% to 95% |
| `tree-old` | 1.01 | 0.344 | 56% | 88% | 56% to 100% |
| `tree` | 0.99 | 0.341 | 61% | 89% | 59% to 100% |
| `boost` | 1.35 | 0.555 | 34% | 62% | 23% to 83% |
| `both` | 1.12 | 0.425 | 49% | 79% | 41% to 95% |

## Revenue: more training companies, forecasts of hidden ones

Fiscal 2023, 2024: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 12 | 0.64 | 1.103 (0.212 to 1.994) | 64% | 100% |
| `tree` | 34 | 0.58 | 1.000 (1.000 to 1.000) | 45% | 91% |
| `boost` | 12 | 0.58 | 1.152 (0.256 to 2.047) | 27% | 73% |
| `boost` | 34 | 0.50 | 1.000 (1.000 to 1.000) | 36% | 73% |
| `both` | 12 | 0.56 | 1.105 (0.135 to 2.075) | 55% | 82% |
| `both` | 34 | 0.51 | 1.000 (1.000 to 1.000) | 55% | 91% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` |
|---|---:|---:|---:|---|---|---:|---:|
| `tree` | 2 | -6.1% (-44.2% to +58.0%) | 0.910 (0.175 to 1.645) | cannot tell | not more honest | 0.400 (-0.066 to 0.866) | 1.007 (-0.755 to 2.768) |
| `boost` | 2 | -8.7% (-44.3% to +49.8%) | 0.872 (0.194 to 1.549) | cannot tell | not more honest | 0.347 (0.045 to 0.649) | 0.872 (-0.399 to 2.143) |
| `both` | 2 | -6.1% (-46.7% to +65.3%) | 0.909 (0.111 to 1.707) | cannot tell | not more honest | 0.354 (-0.103 to 0.812) | 0.892 (-0.779 to 2.564) |

## Revenue: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 1 | 2 | 0.897 | 100% | 100% | cannot tell |
| `boost` | 1 | 2 | 0.795 | 100% | 100% | cannot tell |
| `both` | 1 | 2 | 0.865 | 100% | 100% | cannot tell |

## Revenue: totals, 2 years

Shared shocks of `tree`: not better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 10 of 16 | 1.000 (0) | 1.000 | 1 of 2 | 1.6 |
| `tree` | 0.614 (2) | 1.007 (1) | 11 of 16 | 0.954 (2) | 0.939 | 1 of 2 | 1.9 |
| `factors` | 0.777 (2) | 0.979 (1) | 11 of 16 | 0.977 (1) | 0.958 | 1 of 2 | 1.9 |
| `rest` | 8.681 (0) | 2.649 (0) | 13 of 16 | 1.890 (0) | 1.887 | 1 of 2 | 5.5 |

## Operating profit: every method, 266 company-years

| | CRPS × 100 | over the plain sum's, mean of years | 50% held | 80% held | lowest and highest year |
|---|---:|---:|---:|---:|---|
| `rest` | 1.30 | 1.000 | 49% | 77% | 51% to 97% |
| `share` | 0.73 | 0.566 | 47% | 80% | 68% to 90% |
| `tree-old` | 0.30 | 0.245 | 48% | 79% | 68% to 88% |
| `tree` | 0.30 | 0.245 | 52% | 83% | 73% to 92% |
| `boost` | 0.35 | 0.282 | 32% | 64% | 32% to 72% |
| `both` | 0.31 | 0.248 | 46% | 77% | 62% to 88% |

## Operating profit: more training companies, forecasts of hidden ones

Fiscal 2023, 2024: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 12 | 0.18 | 0.994 (0.442 to 1.546) | 73% | 100% |
| `tree` | 32 | 0.18 | 1.000 (1.000 to 1.000) | 73% | 100% |
| `boost` | 12 | 0.16 | 0.866 (0.559 to 1.174) | 73% | 100% |
| `boost` | 32 | 0.19 | 1.000 (1.000 to 1.000) | 64% | 91% |
| `both` | 12 | 0.17 | 0.962 (0.501 to 1.423) | 73% | 100% |
| `both` | 32 | 0.18 | 1.000 (1.000 to 1.000) | 73% | 91% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` |
|---|---:|---:|---:|---|---|---:|---:|
| `tree` | 2 | +0.5% (-31.7% to +47.8%) | 1.008 (0.448 to 1.568) | cannot tell | not more honest | 0.240 (-0.043 to 0.523) | 0.488 (0.164 to 0.813) |
| `boost` | 2 | +10.5% (-12.0% to +38.7%) | 1.155 (0.745 to 1.566) | cannot tell | not more honest | 0.254 (-0.811 to 1.319) | 0.511 (-1.393 to 2.416) |
| `both` | 2 | +2.8% (-26.0% to +42.7%) | 1.041 (0.542 to 1.540) | cannot tell | not more honest | 0.235 (-0.383 to 0.853) | 0.475 (-0.538 to 1.488) |

## Operating profit: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 1 | 2 | 0.951 | 100% | 100% | cannot tell |
| `boost` | 1 | 2 | 0.896 | 100% | 100% | cannot tell |
| `both` | 1 | 2 | 1.030 | 100% | 100% | cannot tell |

## Operating profit: totals, 2 years

Shared shocks of `tree`: not better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 16 of 16 | 1.000 (0) | 1.000 | 2 of 2 | 0.7 |
| `tree` | 0.997 (1) | 1.005 (1) | 16 of 16 | 0.988 (2) | 0.991 | 2 of 2 | 0.7 |
| `factors` | 0.947 (2) | 0.986 (1) | 16 of 16 | 1.112 (0) | 1.090 | 2 of 2 | 0.8 |
| `rest` | 10.524 (0) | 4.780 (0) | 14 of 16 | 9.117 (0) | 9.523 | 1 of 2 | 2.5 |

## The sampler

33 fits of `tree`. Worst R-hat 1.313, smallest effective size 5; 33 still outside the bars after a second, longer try: revenue, walk, fiscal 2019; revenue, walk, fiscal 2020; revenue, walk, fiscal 2021; revenue, walk, fiscal 2022; revenue, walk, fiscal 2023; revenue, walk, fiscal 2023; revenue, walk, fiscal 2024; revenue, walk, fiscal 2025; revenue, walk, fiscal 2025; revenue, sizes, fiscal 2023, all; revenue, sizes, fiscal 2023, 12; revenue, sizes, fiscal 2024, all and others.
