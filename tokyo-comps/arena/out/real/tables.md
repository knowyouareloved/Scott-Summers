# The workshop

**WORKSHOP: exploratory. Every fiscal year scored here had been looked at before these models were built, so nothing in this file shows that a model is better than another. The test is the locked forecasts in arena/record.**

CRPS: revenue in log points, operating profit in shares of last year's revenue; lower is better. 'Saved' is against the plain sum (reported so far plus last year's remaining months) on the same forecasts. 'Mean of years' gives each fiscal year one vote.

## Revenue: 825 forecasts, 136 companies (FY2019: 121, FY2020: 129, FY2021: 80, FY2022: 101, FY2023: 132, FY2024: 130, FY2025: 132)

Left out because an entrant had no forecast: 0. Champion by the rule fixed beforehand: **Hierarchical Bayes** (`hier`).

| entrant | CRPS | saved | CRPS / plain sum's, mean of years | middle's error | interval score 80% | ranges held 50 / 80 / 90% | 80% range by fiscal year | furthest year from 80% | median width of the 80% range |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| Hierarchical Bayes `hier` (new) | 0.02680 | +34.3% | 0.652 | 0.03381 | 0.18460 | 48 / 76 / 87% | 67 71 74 59 77 95 86 | 21 points | 0.08024 |
| Equal mean of six `equal` (new) | 0.02725 | +33.2% | 0.669 | 0.03358 | 0.19901 | 53 / 81 / 89% | 65 59 81 84 86 98 95 | 21 points | 0.10783 |
| Hierarchical Bayes, self-correcting range `hier+adapt` (new) | 0.02779 | +31.8% | 0.671 | 0.03439 | 0.19329 | 51 / 82 / 91% | 67 69 86 86 84 96 85 | 16 points | 0.09883 |
| Best past mixture of six `pool` (new) | 0.02771 | +32.0% | 0.677 | 0.03493 | 0.18654 | 58 / 85 / 91% | 69 79 85 83 86 98 95 | 18 points | 0.10935 |
| Boosted quantiles `trees` (new) | 0.02943 | +27.8% | 0.715 | 0.03635 | 0.20883 | 42 / 72 / 84% | 59 51 79 66 77 91 83 | 29 points | 0.07537 |
| Own usual share `share` | 0.03122 | +23.4% | 0.745 | 0.03739 | 0.23409 | 44 / 77 / 86% | 61 43 88 85 82 90 92 | 37 points | 0.11142 |
| Six, reweighted as outcomes arrive `online` (new) | 0.03114 | +23.6% | 0.752 | 0.03950 | 0.22483 | 47 / 77 / 87% | 65 57 72 69 84 96 92 | 23 points | 0.10786 |
| Half of the change carried `carry` | 0.03095 | +24.1% | 0.755 | 0.03760 | 0.23917 | 49 / 79 / 88% | 69 49 79 83 85 95 93 | 31 points | 0.12369 |
| Simple rule, self-correcting range `simple+adapt` (new) | 0.03505 | +14.0% | 0.834 | 0.03891 | 0.34322 | 50 / 80 / 88% | 61 42 95 93 88 95 95 | 38 points | 0.30857 |
| Change so far carried `carried` | 0.03757 | +7.8% | 0.890 | 0.04400 | 0.29965 | 44 / 73 / 84% | 64 32 70 76 80 94 92 | 48 points | 0.13314 |
| Plain sum `rest` | 0.04077 | +0.0% | 1.000 | 0.05483 | 0.29411 | 47 / 75 / 84% | 55 60 71 64 83 93 92 | 25 points | 0.13131 |
| No change `rw` | 0.08099 | -98.7% | 1.941 | 0.10856 | 0.60207 | 45 / 69 / 81% | 50 39 66 56 80 93 94 | 41 points | 0.25829 |
| Start-of-year forecast, held `start` | 0.08478 | -108.0% | 2.055 | 0.10758 | 0.64165 | 43 / 69 / 80% | 36 45 66 65 81 93 94 | 44 points | 0.28597 |

Against three simple rules (the interval is over fiscal years; with seven of them, all seen before, it describes and does not decide):

| entrant | against | CRPS saved | 95% interval over fiscal years | 95% interval over companies, in CRPS | years ahead |
|---|---|---:|---|---|---:|
| `hier` | `rest` | +34.3% | +21.6% to +48.4% | +0.01116 to +0.01714 | 7 of 7 |
| `hier` | `share` | +14.1% | -11.3% to +35.8% | +0.00259 to +0.00674 | 5 of 7 |
| `hier` | `carry` | +13.4% | +1.0% to +26.4% | +0.00294 to +0.00526 | 6 of 7 |
| `trees` | `rest` | +27.8% | +15.0% to +41.6% | +0.00807 to +0.01493 | 7 of 7 |
| `trees` | `share` | +5.7% | -16.6% to +23.2% | -0.00017 to +0.00421 | 5 of 7 |
| `trees` | `carry` | +4.9% | +0.8% to +8.9% | +0.00091 to +0.00222 | 6 of 7 |
| `equal` | `rest` | +33.2% | +18.0% to +49.9% | +0.01053 to +0.01702 | 7 of 7 |
| `equal` | `share` | +12.7% | -11.7% to +33.5% | +0.00209 to +0.00645 | 5 of 7 |
| `equal` | `carry` | +11.9% | +2.7% to +22.0% | +0.00303 to +0.00446 | 7 of 7 |
| `pool` | `rest` | +32.0% | +18.7% to +46.8% | +0.01033 to +0.01611 | 7 of 7 |
| `pool` | `share` | +11.2% | -13.0% to +31.5% | +0.00193 to +0.00570 | 5 of 7 |
| `pool` | `carry` | +10.5% | +1.3% to +20.2% | +0.00230 to +0.00422 | 7 of 7 |
| `online` | `rest` | +23.6% | +17.2% to +28.5% | +0.00707 to +0.01240 | 7 of 7 |
| `online` | `share` | +0.2% | -37.1% to +29.0% | -0.00178 to +0.00229 | 4 of 7 |
| `online` | `carry` | -0.6% | -19.2% to +14.5% | -0.00168 to +0.00105 | 5 of 7 |
| `simple+adapt` | `rest` | +14.0% | -5.2% to +37.4% | +0.00263 to +0.00896 | 6 of 7 |
| `simple+adapt` | `share` | -12.3% | -22.9% to -3.4% | -0.00435 to -0.00323 | 1 of 7 |
| `simple+adapt` | `carry` | -13.3% | -31.8% to +9.1% | -0.00668 to -0.00187 | 1 of 7 |
| `hier+adapt` | `rest` | +31.8% | +19.0% to +46.7% | +0.01005 to +0.01617 | 7 of 7 |
| `hier+adapt` | `share` | +11.0% | -8.2% to +27.1% | +0.00176 to +0.00557 | 5 of 7 |
| `hier+adapt` | `carry` | +10.2% | +1.8% to +20.0% | +0.00203 to +0.00425 | 7 of 7 |

What the weights of the two combinations looked like, mean by fiscal year (rest, carried, share, carry, hier, trees):

| fiscal year | pool | online |
|---|---|---|
| 2019 | 0.17 0.17 0.17 0.17 0.17 0.17 | 0.17 0.17 0.17 0.17 0.17 0.17 |
| 2020 | 0.15 0.14 0.21 0.15 0.24 0.12 | 0.07 0.16 0.19 0.17 0.27 0.14 |
| 2021 | 0.28 0.03 0.13 0.14 0.30 0.13 | 0.81 0.03 0.03 0.03 0.07 0.02 |
| 2022 | 0.27 0.03 0.16 0.10 0.31 0.12 | 0.66 0.01 0.06 0.01 0.26 0.01 |
| 2023 | 0.23 0.09 0.19 0.07 0.30 0.12 | 0.07 0.34 0.33 0.01 0.23 0.02 |
| 2024 | 0.21 0.09 0.21 0.04 0.32 0.13 | 0.02 0.11 0.35 0.00 0.50 0.02 |
| 2025 | 0.19 0.09 0.20 0.03 0.35 0.15 | 0.01 0.07 0.23 0.00 0.66 0.02 |

Online pool: regret after 834 outcomes 4.3666, bound 277.7 (the delay of the outcomes makes the bound empty here), 98 outcomes scaled down to the cap.
`pool` against the plain mean of the same six: -1.7%, ahead in 2 of 7 years.
`online` against the plain mean of the same six: -14.3%, ahead in 2 of 7 years.

The sampler: 30 fits; largest R-hat 1.035, smallest effective sample 114 of 3000, divergences 1 in 90000 draws.

The newest posterior (2026-07-27, 1038 finished company-years), mean and 80% range:

| | mean | 80% range |
|---|---:|---|
| rho | 0.505 | 0.448 to 0.562 |
| c | 0.221 | 0.173 to 0.268 |
| sd between sectors of c | 0.111 | 0.078 to 0.147 |
| typical sd | 0.043 | 0.038 to 0.047 |
| sd of company levels | 0.043 | 0.037 to 0.049 |
| sd of log scale between companies | 0.565 | 0.505 to 0.627 |
| scale factor half year report | 0.906 | 0.713 to 1.127 |
| sd of year shock | 0.021 | 0.014 to 0.029 |
| sd of log scale between years | 0.316 | 0.213 to 0.439 |
| degrees of freedom | 3.282 | 2.803 to 3.821 |

## Operating profit: 843 forecasts, 128 companies (FY2019: 102, FY2020: 122, FY2021: 124, FY2022: 123, FY2023: 124, FY2024: 123, FY2025: 125)

Left out because an entrant had no forecast: 0. Champion by the rule fixed beforehand: **Best past mixture of six** (`pool`).

| entrant | CRPS | saved | CRPS / plain sum's, mean of years | middle's error | interval score 80% | ranges held 50 / 80 / 90% | 80% range by fiscal year | furthest year from 80% | median width of the 80% range |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| Best past mixture of six `pool` (new) | 0.01653 | +18.7% | 0.825 | 0.02086 | 0.11525 | 53 / 82 / 91% | 74 80 75 80 80 93 89 | 13 points | 0.04813 |
| Boosted quantiles `trees` (new) | 0.01644 | +19.2% | 0.825 | 0.02038 | 0.11660 | 45 / 73 / 86% | 55 51 79 76 77 86 84 | 29 points | 0.03548 |
| Six, reweighted as outcomes arrive `online` (new) | 0.01686 | +17.1% | 0.838 | 0.02056 | 0.12259 | 47 / 77 / 89% | 75 67 69 75 77 89 88 | 13 points | 0.04356 |
| Hierarchical Bayes `hier` (new) | 0.01702 | +16.3% | 0.840 | 0.02126 | 0.11995 | 40 / 70 / 83% | 64 67 56 68 66 85 82 | 24 points | 0.03509 |
| Hierarchical Bayes, self-correcting range `hier+adapt` (new) | 0.01712 | +15.8% | 0.846 | 0.02143 | 0.12414 | 51 / 80 / 89% | 68 73 65 95 81 91 83 | 15 points | 0.05010 |
| Equal mean of six `equal` (new) | 0.01748 | +14.1% | 0.870 | 0.02102 | 0.13013 | 48 / 78 / 89% | 75 65 71 74 79 93 89 | 15 points | 0.04933 |
| Half of the change carried `carry` | 0.01767 | +13.1% | 0.886 | 0.02068 | 0.13849 | 44 / 77 / 88% | 79 63 78 74 74 87 85 | 17 points | 0.05626 |
| Own usual share `share` | 0.01970 | +3.1% | 0.970 | 0.02296 | 0.15553 | 43 / 75 / 87% | 78 57 70 64 82 87 84 | 23 points | 0.05512 |
| Plain sum `rest` | 0.02034 | +0.0% | 1.000 | 0.02384 | 0.16245 | 44 / 73 / 86% | 66 54 69 68 79 89 84 | 26 points | 0.05434 |
| Simple rule, self-correcting range `simple+adapt` (new) | 0.02093 | -2.9% | 1.025 | 0.02371 | 0.17606 | 52 / 81 / 91% | 74 67 76 90 90 89 83 | 13 points | 0.06706 |
| Change so far carried `carried` | 0.02574 | -26.5% | 1.280 | 0.02968 | 0.20539 | 41 / 71 / 85% | 70 57 64 63 73 83 87 | 23 points | 0.06320 |
| No change `rw` | 0.03598 | -76.9% | 1.701 | 0.04207 | 0.29324 | 41 / 72 / 84% | 65 51 62 67 80 89 90 | 29 points | 0.09796 |
| Start-of-year forecast, held `start` | 0.03714 | -82.6% | 1.768 | 0.04329 | 0.30142 | 41 / 71 / 84% | 65 50 62 70 75 80 90 | 30 points | 0.09692 |

Against three simple rules (the interval is over fiscal years; with seven of them, all seen before, it describes and does not decide):

| entrant | against | CRPS saved | 95% interval over fiscal years | 95% interval over companies, in CRPS | years ahead |
|---|---|---:|---|---|---:|
| `hier` | `rest` | +16.3% | +6.2% to +26.1% | +0.00204 to +0.00486 | 7 of 7 |
| `hier` | `share` | +13.6% | -7.2% to +34.1% | +0.00133 to +0.00427 | 6 of 7 |
| `hier` | `carry` | +3.7% | -6.7% to +14.0% | -0.00045 to +0.00200 | 6 of 7 |
| `trees` | `rest` | +19.2% | +1.9% to +35.9% | +0.00243 to +0.00560 | 7 of 7 |
| `trees` | `share` | +16.5% | -10.0% to +42.5% | +0.00185 to +0.00492 | 6 of 7 |
| `trees` | `carry` | +7.0% | +2.8% to +10.8% | +0.00082 to +0.00173 | 6 of 7 |
| `equal` | `rest` | +14.1% | +5.7% to +22.2% | +0.00166 to +0.00415 | 7 of 7 |
| `equal` | `share` | +11.3% | -1.3% to +23.7% | +0.00129 to +0.00323 | 6 of 7 |
| `equal` | `carry` | +1.1% | -13.6% to +16.0% | -0.00054 to +0.00083 | 4 of 7 |
| `pool` | `rest` | +18.7% | +9.4% to +27.7% | +0.00259 to +0.00525 | 7 of 7 |
| `pool` | `share` | +16.1% | +2.7% to +29.1% | +0.00217 to +0.00426 | 7 of 7 |
| `pool` | `carry` | +6.5% | -9.9% to +22.8% | +0.00049 to +0.00178 | 5 of 7 |
| `online` | `rest` | +17.1% | +9.1% to +24.7% | +0.00228 to +0.00481 | 7 of 7 |
| `online` | `share` | +14.4% | +0.1% to +28.4% | +0.00182 to +0.00399 | 6 of 7 |
| `online` | `carry` | +4.6% | -10.2% to +19.3% | +0.00015 to +0.00143 | 5 of 7 |
| `simple+adapt` | `rest` | -2.9% | -8.7% to +3.2% | -0.00091 to -0.00024 | 3 of 7 |
| `simple+adapt` | `share` | -6.2% | -17.8% to +5.6% | -0.00250 to +0.00003 | 2 of 7 |
| `simple+adapt` | `carry` | -18.4% | -40.7% to +4.6% | -0.00472 to -0.00201 | 1 of 7 |
| `hier+adapt` | `rest` | +15.8% | +6.5% to +24.8% | +0.00195 to +0.00476 | 7 of 7 |
| `hier+adapt` | `share` | +13.1% | -6.8% to +32.7% | +0.00126 to +0.00413 | 6 of 7 |
| `hier+adapt` | `carry` | +3.1% | -7.9% to +14.1% | -0.00058 to +0.00189 | 6 of 7 |

What the weights of the two combinations looked like, mean by fiscal year (rest, carried, share, carry, hier, trees):

| fiscal year | pool | online |
|---|---|---|
| 2019 | 0.17 0.17 0.17 0.17 0.17 0.17 | 0.17 0.17 0.17 0.17 0.17 0.17 |
| 2020 | 0.17 0.13 0.23 0.15 0.17 0.15 | 0.16 0.13 0.19 0.17 0.19 0.17 |
| 2021 | 0.14 0.17 0.31 0.08 0.19 0.11 | 0.14 0.15 0.28 0.13 0.16 0.14 |
| 2022 | 0.06 0.11 0.28 0.18 0.14 0.23 | 0.10 0.06 0.20 0.22 0.15 0.28 |
| 2023 | 0.02 0.07 0.23 0.22 0.17 0.30 | 0.05 0.02 0.09 0.20 0.20 0.44 |
| 2024 | 0.02 0.03 0.25 0.20 0.18 0.32 | 0.03 0.01 0.10 0.15 0.22 0.48 |
| 2025 | 0.01 0.02 0.26 0.18 0.20 0.33 | 0.03 0.01 0.13 0.12 0.24 0.47 |

Online pool: regret after 852 outcomes 0.4817, bound 17.6 (the delay of the outcomes makes the bound empty here), 219 outcomes scaled down to the cap.
`pool` against the plain mean of the same six: +5.4%, ahead in 6 of 7 years.
`online` against the plain mean of the same six: +3.5%, ahead in 4 of 7 years.

The sampler: 29 fits; largest R-hat 1.033, smallest effective sample 100 of 3000, divergences 7 in 93000 draws.

The newest posterior (2026-07-27, 947 finished company-years), mean and 80% range:

| | mean | 80% range |
|---|---:|---|
| rho | 0.713 | 0.665 to 0.758 |
| c | 0.601 | 0.523 to 0.680 |
| sd between sectors of c | 0.209 | 0.152 to 0.275 |
| typical sd | 0.023 | 0.020 to 0.026 |
| sd of company levels | 0.007 | 0.003 to 0.011 |
| sd of log scale between companies | 0.861 | 0.781 to 0.943 |
| scale factor half year report | 0.962 | 0.783 to 1.160 |
| sd of year shock | 0.003 | 0.002 to 0.004 |
| sd of log scale between years | 0.264 | 0.177 to 0.363 |
| degrees of freedom | 5.441 | 4.170 to 7.001 |
