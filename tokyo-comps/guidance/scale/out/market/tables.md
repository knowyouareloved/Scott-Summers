# Models for the whole market: tables

Group workshop, from the warehouse. Workshop: companies for building models; the sealed ones are not among them. open years: 18290; read differently today, because of a later report: 0; without an outcome or a rule's forecast: 1596.

Made by `guidance/scale/study.py`; how to read them, and the bars, in `docs/SCALE.md`. CRPS: lower is better. In brackets 95% intervals over fiscal years (for a missing industry: over industries).

## Revenue: more training companies, forecasts of hidden ones

Fiscal 2019, 2020, 2021, 2022, 2023, 2024, 2025: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 50 | 3.64 | 0.982 (0.922 to 1.043) | 53% | 82% |
| `tree` | 100 | 3.66 | 0.982 (0.923 to 1.041) | 49% | 79% |
| `tree` | 200 | 3.65 | 0.980 (0.932 to 1.027) | 48% | 79% |
| `tree` | 400 | 3.69 | 0.990 (0.962 to 1.018) | 47% | 77% |
| `tree` | 800 | 3.73 | 1.000 (0.986 to 1.013) | 47% | 77% |
| `tree` | 1133 | 3.72 | 1.000 (1.000 to 1.000) | 47% | 77% |
| `boost` | 50 | 4.01 | 1.076 (1.031 to 1.122) | 39% | 67% |
| `boost` | 100 | 3.88 | 1.043 (1.001 to 1.086) | 41% | 70% |
| `boost` | 200 | 3.78 | 1.014 (0.968 to 1.060) | 43% | 72% |
| `boost` | 400 | 3.79 | 1.018 (0.986 to 1.049) | 42% | 72% |
| `boost` | 800 | 3.76 | 1.007 (0.999 to 1.014) | 43% | 72% |
| `boost` | 1133 | 3.73 | 1.000 (1.000 to 1.000) | 42% | 72% |
| `both` | 50 | 3.68 | 1.038 (0.998 to 1.078) | 47% | 78% |
| `both` | 100 | 3.64 | 1.022 (0.994 to 1.050) | 47% | 77% |
| `both` | 200 | 3.58 | 1.004 (0.976 to 1.032) | 47% | 77% |
| `both` | 400 | 3.60 | 1.011 (0.994 to 1.027) | 46% | 76% |
| `both` | 800 | 3.59 | 1.007 (1.000 to 1.014) | 46% | 76% |
| `both` | 1133 | 3.57 | 1.000 (1.000 to 1.000) | 46% | 77% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` | over `hier` |
|---|---:|---:|---:|---|---|---:|---:|---:|
| `tree` | 7 | +0.5% (-1.0% to +2.1%) | 1.001 (0.987 to 1.014) | no gain worth having | not more honest | 0.811 (0.733 to 0.890) | 0.950 (0.787 to 1.114) | 1.051 (0.869 to 1.233) |
| `boost` | 7 | -1.4% (-2.5% to -0.4%) | 0.993 (0.986 to 1.001) | no gain worth having | not more honest | 0.819 (0.790 to 0.849) | 0.976 (0.736 to 1.217) | 1.077 (0.818 to 1.335) |
| `both` | 7 | -0.7% (-1.5% to +0.2%) | 0.993 (0.986 to 1.000) | no gain worth having | not more honest | 0.780 (0.703 to 0.857) | 0.911 (0.777 to 1.044) | 1.006 (0.865 to 1.147) |

## Revenue: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 28 | 4867 | 0.995 (0.979 to 1.010) | 81% | 78% | no loss worth speaking of |
| `boost` | 28 | 4867 | 0.970 (0.950 to 0.990) | 75% | 73% | no loss worth speaking of |
| `both` | 28 | 4867 | 0.985 (0.968 to 1.001) | 80% | 77% | no loss worth speaking of |

## Revenue: totals, 7 years

Shared shocks of `tree`: better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 130 of 201 | 1.000 (0) | 1.000 | 2 of 7 | 2.1 |
| `tree` | 0.981 (5) | 0.993 (4) | 144 of 201 | 1.003 (6) | 0.977 | 3 of 7 | 3.4 |
| `factors` | 0.971 (4) | 1.030 (2) | 162 of 201 | 1.064 (4) | 0.918 | 6 of 7 | 7.2 |
| `rest` | 1.224 (1) | 1.238 (1) | 124 of 201 | 2.140 (3) | 1.405 | 2 of 7 | 1.3 |

## Operating profit: more training companies, forecasts of hidden ones

Fiscal 2019, 2020, 2021, 2022, 2023, 2024, 2025: the years in which all three models forecast every hidden company at every size.

| Model | Training companies | CRPS × 100 | over that with all | 50% held | 80% held |
|---|---:|---:|---:|---:|---:|
| `tree` | 50 | 2.12 | 1.073 (0.966 to 1.180) | 52% | 82% |
| `tree` | 100 | 1.97 | 1.017 (1.003 to 1.032) | 49% | 79% |
| `tree` | 200 | 1.98 | 1.017 (1.000 to 1.035) | 47% | 78% |
| `tree` | 400 | 1.95 | 1.007 (0.998 to 1.017) | 47% | 77% |
| `tree` | 800 | 1.96 | 1.010 (0.988 to 1.031) | 47% | 78% |
| `tree` | 1126 | 1.94 | 1.000 (1.000 to 1.000) | 47% | 79% |
| `boost` | 50 | 1.93 | 1.123 (1.058 to 1.188) | 40% | 70% |
| `boost` | 100 | 1.86 | 1.086 (1.066 to 1.107) | 42% | 70% |
| `boost` | 200 | 1.80 | 1.049 (1.025 to 1.074) | 44% | 73% |
| `boost` | 400 | 1.79 | 1.042 (1.017 to 1.067) | 44% | 73% |
| `boost` | 800 | 1.76 | 1.026 (0.966 to 1.085) | 45% | 75% |
| `boost` | 1126 | 1.72 | 1.000 (1.000 to 1.000) | 47% | 76% |
| `both` | 50 | 1.90 | 1.061 (1.026 to 1.096) | 48% | 79% |
| `both` | 100 | 1.85 | 1.042 (1.028 to 1.055) | 47% | 77% |
| `both` | 200 | 1.81 | 1.015 (0.995 to 1.035) | 47% | 77% |
| `both` | 400 | 1.78 | 1.005 (0.976 to 1.034) | 46% | 77% |
| `both` | 800 | 1.78 | 1.001 (0.997 to 1.006) | 48% | 78% |
| `both` | 1126 | 1.78 | 1.000 (1.000 to 1.000) | 48% | 79% |

Each model on all of its own complete years:

| Model | years | change of CRPS per doubling | largest size over the one before | more companies | ranges | over `rest` | over `share` | over `hier` |
|---|---:|---:|---:|---|---|---:|---:|---:|
| `tree` | 7 | -1.1% (-2.4% to +0.2%) | 0.991 (0.971 to 1.011) | cannot tell | not more honest | 0.956 (0.792 to 1.120) | 0.880 (0.714 to 1.047) | 1.009 (0.982 to 1.035) |
| `boost` | 7 | -2.3% (-2.7% to -1.8%) | 0.978 (0.927 to 1.029) | gain | more honest | 0.855 (0.816 to 0.894) | 0.785 (0.760 to 0.810) | 0.929 (0.773 to 1.084) |
| `both` | 7 | -1.3% (-1.9% to -0.7%) | 0.999 (0.994 to 1.003) | no gain worth having | not more honest | 0.883 (0.814 to 0.953) | 0.812 (0.736 to 0.888) | 0.945 (0.860 to 1.029) |

## Operating profit: no company of the industry in training

| Model | industries | company-years | CRPS without, over with half of them | 80% held without | with | |
|---|---:|---:|---:|---:|---:|---|
| `tree` | 28 | 5588 | 1.004 (0.995 to 1.013) | 82% | 79% | no loss worth speaking of |
| `boost` | 28 | 5588 | 0.983 (0.973 to 0.992) | 76% | 76% | no loss worth speaking of |
| `both` | 28 | 5588 | 0.998 (0.989 to 1.006) | 80% | 79% | no loss worth speaking of |

## Operating profit: totals, 7 years

Shared shocks of `tree`: not better than apart. Ratios to the same company forecasts drawn independently; in brackets the years below 1.

| Way | variogram within industries | CRPS, industries' totals | held 80% | CRPS, whole basket: mean of ratios | ratio of sums | held 80% | mean 80% width, % of last year's sales |
|---|---:|---:|---:|---:|---:|---:|---:|
| `apart` | 1.000 (0) | 1.000 (0) | 151 of 208 | 1.000 (0) | 1.000 | 3 of 7 | 0.5 |
| `tree` | 1.000 (4) | 0.996 (6) | 157 of 208 | 1.078 (4) | 0.998 | 4 of 7 | 0.7 |
| `factors` | 1.003 (2) | 1.003 (3) | 176 of 208 | 1.399 (3) | 0.939 | 6 of 7 | 1.4 |
| `rest` | 1.598 (0) | 1.095 (1) | 154 of 208 | 2.699 (3) | 1.351 | 3 of 7 | 0.5 |

## The sampler

1885 fits of `tree`. Worst R-hat 1.288, smallest effective size 5; 40 still outside the bars after a second, longer try: revenue, sizes, fiscal 2019, 200; revenue, sizes, fiscal 2019, 400; revenue, sizes, fiscal 2019, 400; revenue, sizes, fiscal 2019, 400; revenue, sizes, fiscal 2019, 400; revenue, sizes, fiscal 2019, 100; revenue, sizes, fiscal 2019, 800; revenue, sizes, fiscal 2020, 200; revenue, sizes, fiscal 2021, 100; revenue, sizes, fiscal 2021, 200; revenue, sizes, fiscal 2023, 200; revenue, industries, fiscal 2019, with and others.
