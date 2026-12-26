# The workshop (SYNTHETIC PANEL: made-up companies)

**WORKSHOP: exploratory. Every fiscal year scored here had been looked at before these models were built, so nothing in this file shows that a model is better than another. The test is the locked forecasts in arena/record.**

CRPS: revenue in log points, operating profit in shares of last year's revenue; lower is better. 'Saved' is against the plain sum (reported so far plus last year's remaining months) on the same forecasts. 'Mean of years' gives each fiscal year one vote.

## Revenue: 247 forecasts, 44 companies (FY2019: 37, FY2020: 39, FY2021: 20, FY2022: 28, FY2023: 39, FY2024: 42, FY2025: 42)

Left out because an entrant had no forecast: 0. Champion by the rule fixed beforehand: **Hierarchical Bayes** (`hier`).

| entrant | CRPS | saved | CRPS / plain sum's, mean of years | middle's error | interval score 80% | ranges held 50 / 80 / 90% | 80% range by fiscal year | furthest year from 80% | median width of the 80% range |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| Hierarchical Bayes `hier` (new) | 0.00930 | +65.4% | 0.302 | 0.01150 | 0.06809 | 57 / 86 / 89% | 100 46 75 96 90 93 98 | 34 points | 0.03044 |
| Hierarchical Bayes, self-correcting range `hier+adapt` (new) | 0.00936 | +65.2% | 0.304 | 0.01152 | 0.06888 | 56 / 84 / 92% | 100 44 85 96 90 81 95 | 36 points | 0.03120 |
| Own usual share `share` | 0.01096 | +59.2% | 0.352 | 0.01281 | 0.08134 | 52 / 77 / 89% | 89 28 80 75 95 83 86 | 52 points | 0.03080 |
| Best past mixture of six `pool` (new) | 0.01069 | +60.2% | 0.367 | 0.01222 | 0.09103 | 68 / 89 / 94% | 100 51 90 100 92 95 98 | 29 points | 0.04816 |
| Equal mean of six `equal` (new) | 0.00986 | +63.3% | 0.389 | 0.01250 | 0.07058 | 60 / 88 / 94% | 97 64 60 96 95 93 98 | 20 points | 0.04443 |
| Simple rule, self-correcting range `simple+adapt` (new) | 0.01180 | +56.1% | 0.397 | 0.01330 | 0.11412 | 52 / 77 / 87% | 86 28 70 79 97 83 90 | 52 points | 0.03937 |
| Six, reweighted as outcomes arrive `online` (new) | 0.01094 | +59.3% | 0.412 | 0.01383 | 0.08017 | 58 / 87 / 94% | 97 56 85 96 87 93 98 | 24 points | 0.03831 |
| Half of the change carried `carry` | 0.01243 | +53.8% | 0.477 | 0.01512 | 0.09714 | 47 / 77 / 89% | 59 44 55 96 92 90 93 | 36 points | 0.03777 |
| Boosted quantiles `trees` (new) | 0.01242 | +53.8% | 0.488 | 0.01496 | 0.09675 | 43 / 73 / 81% | 73 38 40 82 85 83 93 | 42 points | 0.02553 |
| Change so far carried `carried` | 0.01369 | +49.1% | 0.556 | 0.01565 | 0.11127 | 53 / 78 / 85% | 89 26 30 93 97 98 90 | 54 points | 0.03655 |
| Plain sum `rest` | 0.02688 | +0.0% | 1.000 | 0.03596 | 0.18467 | 46 / 79 / 87% | 78 44 90 89 87 86 83 | 36 points | 0.10634 |
| Start-of-year forecast, held `start` | 0.05480 | -103.9% | 1.968 | 0.06757 | 0.38671 | 45 / 77 / 87% | 81 31 90 86 95 81 81 | 49 points | 0.20047 |
| No change `rw` | 0.05623 | -109.2% | 2.035 | 0.07430 | 0.39103 | 46 / 79 / 87% | 81 44 90 89 90 81 86 | 36 points | 0.20520 |

Against three simple rules (the interval is over fiscal years; with seven of them, all seen before, it describes and does not decide):

| entrant | against | CRPS saved | 95% interval over fiscal years | 95% interval over companies, in CRPS | years ahead |
|---|---|---:|---|---|---:|
| `hier` | `rest` | +65.4% | +58.5% to +72.5% | +0.01343 to +0.02233 | 7 of 7 |
| `hier` | `share` | +15.1% | -4.0% to +33.7% | +0.00071 to +0.00258 | 7 of 7 |
| `hier` | `carry` | +25.2% | -5.9% to +67.4% | +0.00223 to +0.00407 | 7 of 7 |
| `trees` | `rest` | +53.8% | +18.9% to +78.8% | +0.01043 to +0.01913 | 6 of 7 |
| `trees` | `share` | -13.3% | -96.9% to +44.2% | -0.00293 to -0.00011 | 3 of 7 |
| `trees` | `carry` | +0.1% | -19.2% to +13.7% | -0.00084 to +0.00066 | 5 of 7 |
| `equal` | `rest` | +63.3% | +35.5% to +86.6% | +0.01318 to +0.02150 | 7 of 7 |
| `equal` | `share` | +10.0% | -60.9% to +68.6% | -0.00057 to +0.00279 | 1 of 7 |
| `equal` | `carry` | +20.7% | -8.5% to +52.2% | +0.00164 to +0.00352 | 6 of 7 |
| `pool` | `rest` | +60.2% | +50.4% to +68.9% | +0.01229 to +0.02075 | 7 of 7 |
| `pool` | `share` | +2.5% | -21.3% to +21.9% | -0.00066 to +0.00128 | 2 of 7 |
| `pool` | `carry` | +14.0% | -11.8% to +49.7% | +0.00095 to +0.00256 | 6 of 7 |
| `online` | `rest` | +59.3% | +38.6% to +75.9% | +0.01224 to +0.02021 | 7 of 7 |
| `online` | `share` | +0.2% | -50.1% to +38.9% | -0.00148 to +0.00149 | 3 of 7 |
| `online` | `carry` | +12.0% | -13.5% to +41.7% | +0.00061 to +0.00245 | 5 of 7 |
| `simple+adapt` | `rest` | +56.1% | +47.2% to +64.2% | +0.01057 to +0.02008 | 7 of 7 |
| `simple+adapt` | `share` | -7.7% | -18.6% to -0.2% | -0.00094 to -0.00074 | 2 of 7 |
| `simple+adapt` | `carry` | +5.0% | -28.3% to +50.4% | -0.00071 to +0.00204 | 4 of 7 |
| `hier+adapt` | `rest` | +65.2% | +58.6% to +72.1% | +0.01336 to +0.02224 | 7 of 7 |
| `hier+adapt` | `share` | +14.6% | -3.5% to +32.3% | +0.00062 to +0.00254 | 7 of 7 |
| `hier+adapt` | `carry` | +24.7% | -7.0% to +67.8% | +0.00216 to +0.00401 | 7 of 7 |

What the weights of the two combinations looked like, mean by fiscal year (rest, carried, share, carry, hier, trees):

| fiscal year | pool | online |
|---|---|---|
| 2019 | 0.17 0.17 0.17 0.17 0.17 0.17 | 0.17 0.17 0.17 0.17 0.17 0.17 |
| 2020 | 0.05 0.11 0.32 0.12 0.28 0.12 | 0.08 0.17 0.21 0.18 0.19 0.17 |
| 2021 | 0.26 0.04 0.16 0.16 0.25 0.12 | 0.49 0.09 0.11 0.10 0.12 0.10 |
| 2022 | 0.28 0.00 0.22 0.11 0.36 0.04 | 0.46 0.06 0.14 0.09 0.17 0.08 |
| 2023 | 0.25 0.00 0.23 0.07 0.43 0.02 | 0.26 0.08 0.21 0.10 0.24 0.10 |
| 2024 | 0.22 0.00 0.26 0.04 0.46 0.03 | 0.09 0.10 0.28 0.10 0.31 0.12 |
| 2025 | 0.19 0.00 0.27 0.03 0.48 0.03 | 0.05 0.11 0.30 0.10 0.33 0.11 |

Online pool: regret after 249 outcomes 0.8155, bound 26.2 (the delay of the outcomes makes the bound empty here), 18 outcomes scaled down to the cap.
`pool` against the plain mean of the same six: -8.4%, ahead in 6 of 7 years.
`online` against the plain mean of the same six: -11.0%, ahead in 3 of 7 years.

The sampler: 7 fits; largest R-hat 1.112, smallest effective sample 16 of 200, divergences 0 in 1400 draws.

The newest posterior (2026-08-07, 317 finished company-years), mean and 80% range:

| | mean | 80% range |
|---|---:|---|
| rho | 0.124 | 0.080 to 0.174 |
| c | 0.111 | 0.053 to 0.179 |
| sd between sectors of c | 0.132 | 0.064 to 0.215 |
| typical sd | 0.015 | 0.013 to 0.017 |
| sd of company levels | 0.037 | 0.032 to 0.043 |
| sd of log scale between companies | 0.081 | 0.013 to 0.170 |
| scale factor half year report | 0.684 | 0.505 to 0.869 |
| sd of year shock | 0.004 | 0.001 to 0.008 |
| sd of log scale between years | 0.452 | 0.287 to 0.633 |
| degrees of freedom | 9.613 | 4.468 to 16.652 |

## Operating profit: 266 forecasts, 42 companies (FY2019: 35, FY2020: 37, FY2021: 40, FY2022: 37, FY2023: 37, FY2024: 40, FY2025: 40)

Left out because an entrant had no forecast: 0. Champion by the rule fixed beforehand: **Hierarchical Bayes** (`hier`).

| entrant | CRPS | saved | CRPS / plain sum's, mean of years | middle's error | interval score 80% | ranges held 50 / 80 / 90% | 80% range by fiscal year | furthest year from 80% | median width of the 80% range |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| Hierarchical Bayes `hier` (new) | 0.00297 | +77.1% | 0.240 | 0.00395 | 0.01828 | 50 / 79 / 89% | 80 65 72 81 86 85 85 | 15 points | 0.01199 |
| Hierarchical Bayes, self-correcting range `hier+adapt` (new) | 0.00298 | +77.0% | 0.241 | 0.00395 | 0.01863 | 50 / 80 / 91% | 80 68 72 86 86 82 85 | 12 points | 0.01260 |
| Best past mixture of six `pool` (new) | 0.00313 | +75.9% | 0.257 | 0.00407 | 0.02056 | 59 / 87 / 95% | 94 78 80 89 89 85 95 | 15 points | 0.01561 |
| Boosted quantiles `trees` (new) | 0.00325 | +74.9% | 0.267 | 0.00435 | 0.01981 | 47 / 74 / 84% | 66 54 70 86 81 82 78 | 26 points | 0.01234 |
| Half of the change carried `carry` | 0.00334 | +74.3% | 0.282 | 0.00455 | 0.01997 | 55 / 85 / 94% | 97 76 68 86 92 90 90 | 17 points | 0.01587 |
| Six, reweighted as outcomes arrive `online` (new) | 0.00399 | +69.3% | 0.310 | 0.00507 | 0.02655 | 55 / 86 / 94% | 91 73 72 92 89 88 95 | 15 points | 0.01831 |
| Equal mean of six `equal` (new) | 0.00491 | +62.2% | 0.384 | 0.00610 | 0.03430 | 59 / 86 / 94% | 91 70 68 92 95 90 95 | 15 points | 0.02360 |
| Change so far carried `carried` | 0.00719 | +44.6% | 0.553 | 0.00883 | 0.05238 | 46 / 83 / 91% | 89 68 60 84 92 92 95 | 20 points | 0.02501 |
| Own usual share `share` | 0.00727 | +44.0% | 0.566 | 0.00871 | 0.05519 | 47 / 80 / 91% | 83 68 70 73 89 90 85 | 12 points | 0.02579 |
| Plain sum `rest` | 0.01298 | +0.0% | 1.000 | 0.01629 | 0.08791 | 49 / 77 / 88% | 83 51 65 81 97 85 80 | 29 points | 0.05069 |
| Simple rule, self-correcting range `simple+adapt` (new) | 0.01310 | -0.9% | 1.008 | 0.01634 | 0.08953 | 50 / 80 / 88% | 77 49 72 92 97 90 82 | 31 points | 0.05412 |
| No change `rw` | 0.02457 | -89.3% | 1.879 | 0.03097 | 0.16668 | 48 / 78 / 88% | 83 51 72 81 92 88 78 | 29 points | 0.09286 |
| Start-of-year forecast, held `start` | 0.02609 | -101.0% | 1.984 | 0.03241 | 0.18261 | 47 / 76 / 87% | 83 51 65 78 92 85 80 | 29 points | 0.09979 |

Against three simple rules (the interval is over fiscal years; with seven of them, all seen before, it describes and does not decide):

| entrant | against | CRPS saved | 95% interval over fiscal years | 95% interval over companies, in CRPS | years ahead |
|---|---|---:|---|---|---:|
| `hier` | `rest` | +77.1% | +44.9% to +109.2% | +0.00794 to +0.01219 | 7 of 7 |
| `hier` | `share` | +59.1% | +27.7% to +90.2% | +0.00269 to +0.00588 | 7 of 7 |
| `hier` | `carry` | +11.1% | -4.4% to +26.5% | +0.00013 to +0.00062 | 6 of 7 |
| `trees` | `rest` | +74.9% | +42.0% to +107.8% | +0.00761 to +0.01192 | 7 of 7 |
| `trees` | `share` | +55.3% | +23.3% to +86.7% | +0.00234 to +0.00568 | 7 of 7 |
| `trees` | `carry` | +2.6% | -9.4% to +14.5% | -0.00003 to +0.00020 | 4 of 7 |
| `equal` | `rest` | +62.2% | +36.2% to +88.2% | +0.00644 to +0.00985 | 7 of 7 |
| `equal` | `share` | +32.5% | +13.4% to +51.2% | +0.00133 to +0.00338 | 7 of 7 |
| `equal` | `carry` | -46.9% | -86.6% to -6.6% | -0.00233 to -0.00081 | 0 of 7 |
| `pool` | `rest` | +75.9% | +42.7% to +108.8% | +0.00778 to +0.01203 | 7 of 7 |
| `pool` | `share` | +57.0% | +24.1% to +89.2% | +0.00255 to +0.00570 | 7 of 7 |
| `pool` | `carry` | +6.4% | -7.3% to +19.5% | +0.00004 to +0.00039 | 5 of 7 |
| `online` | `rest` | +69.3% | +42.6% to +95.8% | +0.00717 to +0.01097 | 7 of 7 |
| `online` | `share` | +45.1% | +21.3% to +68.4% | +0.00204 to +0.00450 | 7 of 7 |
| `online` | `carry` | -19.4% | -57.1% to +18.2% | -0.00118 to -0.00015 | 3 of 7 |
| `simple+adapt` | `rest` | -0.9% | -2.4% to +0.5% | -0.00028 to +0.00003 | 1 of 7 |
| `simple+adapt` | `share` | -80.2% | -126.3% to -35.1% | -0.00759 to -0.00410 | 0 of 7 |
| `simple+adapt` | `carry` | -292.0% | -431.9% to -150.6% | -0.01191 to -0.00771 | 0 of 7 |
| `hier+adapt` | `rest` | +77.0% | +44.8% to +109.2% | +0.00793 to +0.01216 | 7 of 7 |
| `hier+adapt` | `share` | +59.0% | +27.6% to +90.0% | +0.00268 to +0.00586 | 7 of 7 |
| `hier+adapt` | `carry` | +10.8% | -4.0% to +25.6% | +0.00012 to +0.00061 | 6 of 7 |

What the weights of the two combinations looked like, mean by fiscal year (rest, carried, share, carry, hier, trees):

| fiscal year | pool | online |
|---|---|---|
| 2019 | 0.17 0.17 0.17 0.17 0.17 0.17 | 0.17 0.17 0.17 0.17 0.17 0.17 |
| 2020 | 0.01 0.09 0.18 0.19 0.35 0.18 | 0.12 0.17 0.17 0.17 0.19 0.18 |
| 2021 | 0.00 0.01 0.10 0.33 0.35 0.20 | 0.07 0.15 0.16 0.20 0.22 0.20 |
| 2022 | 0.00 0.00 0.08 0.33 0.39 0.20 | 0.04 0.11 0.11 0.24 0.27 0.23 |
| 2023 | 0.00 0.00 0.06 0.31 0.41 0.21 | 0.03 0.08 0.08 0.25 0.31 0.25 |
| 2024 | 0.00 0.00 0.06 0.28 0.44 0.22 | 0.02 0.07 0.07 0.25 0.34 0.25 |
| 2025 | 0.00 0.00 0.06 0.25 0.46 0.23 | 0.02 0.06 0.07 0.24 0.35 0.26 |

Online pool: regret after 268 outcomes 0.2897, bound 2.3 (the delay of the outcomes makes the bound empty here), 44 outcomes scaled down to the cap.
`pool` against the plain mean of the same six: +36.3%, ahead in 7 of 7 years.
`online` against the plain mean of the same six: +18.8%, ahead in 6 of 7 years.

The sampler: 6 fits; largest R-hat 1.118, smallest effective sample 18 of 200, divergences 0 in 1200 draws.

The newest posterior (2026-04-07, 272 finished company-years), mean and 80% range:

| | mean | 80% range |
|---|---:|---|
| rho | 0.083 | 0.029 to 0.153 |
| c | 0.029 | 0.009 to 0.048 |
| sd between sectors of c | 0.021 | 0.005 to 0.042 |
| typical sd | 0.008 | 0.007 to 0.008 |
| sd of company levels | 0.005 | 0.004 to 0.007 |
| sd of log scale between companies | 0.097 | 0.013 to 0.190 |
| scale factor half year report | 0.966 | 0.781 to 1.162 |
| sd of year shock | 0.001 | 0.000 to 0.002 |
| sd of log scale between years | 0.114 | 0.019 to 0.225 |
| degrees of freedom | 24.103 | 9.996 to 41.934 |
