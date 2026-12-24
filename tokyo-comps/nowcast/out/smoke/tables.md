# Nowcast results (SYNTHETIC PANEL: made-up companies, not a finding)

in-year panel `07989268b7db` · round 1's forecasts `b1bbf7371d57` · constants `243d3ca41dcf` · panel day 2026-12-01

How to read a share beside an interval over fiscal years: the share ('CRPS saved, as a share') weighs every forecast alike; the interval is around the mean of the yearly means, each fiscal year counting once. Years hold different numbers of forecasts, so the share is not the centre of its interval and can even lie on the other side of zero from that centre (`cohort_mean` in results.json is the centre).

## The confirmatory tests (`carry` against all five baselines)

| target | point | p (largest of five, by fiscal years) | compared with | every company interval above zero | verdict |
|---|---|---:|---:|---|---|
| Revenue, full year | after H1 | 1.000 | 0.05 | no | **no clear difference** |
| Revenue, full year | after Q1 | 1.000 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Revenue, full year | after Q3 | 1.000 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Operating profit, full year | after H1 | 0.015 | 0.025 | yes | **better** |
| Operating profit, full year | after Q1 | 0.018 | 0.0125 | yes | **no clear difference** |
| Operating profit, full year | after Q3 | 0.020 | (Holm had stopped) | yes | **no clear difference** |

## What ships

| target | point | entry | its 80% range held | fiscal years | range shown |
|---|---|---|---:|---:|---|
| Revenue, full year | start | start-of-year forecast, held | 195 of 253 (77.1%) | 7 | yes |
| Revenue, full year | after Q1 | reported so far + last year's rest | 120 of 155 (77.4%) | 5 | yes |
| Revenue, full year | after H1 | reported so far + last year's rest | 194 of 247 (78.5%) | 7 | yes |
| Revenue, full year | after Q3 | reported so far + last year's rest | 124 of 165 (75.2%) | 5 | yes |
| Operating profit, full year | start | start-of-year forecast, held | 206 of 272 (75.7%) | 7 | yes |
| Operating profit, full year | after Q1 | reported so far + last year's rest | 131 of 179 (73.2%) | 5 | yes |
| Operating profit, full year | after H1 | carry (the candidate) | 227 of 266 (85.3%) | 7 | yes |
| Operating profit, full year | after Q3 | reported so far + last year's rest | 136 of 187 (72.7%) | 5 | yes |

## The carry: how much of the change so far showed again in the rest of the year

| target | point | company-years | all years together | mean of the yearly values | 95% interval over fiscal years | without FY2019 to FY2021 | by fiscal year | the model's last fit (b, standard error, sd between sectors, rows) | exploratory: slope with an intercept, and the intercept |
|---|---|---:|---:|---:|---|---:|---|---|---|
| Revenue, full year | after Q1 | 155 | 0.532 | 0.746 | 0.349 to 1.144 | 0.976 | FY2019: 0.96, FY2020: 0.52, FY2021: 0.30, FY2022: 1.00, FY2023: 0.96 | 0.703, 0.078, 0.20, 232 (6 moved in by the 8-deviation guard; 2024-07-15) | 0.524, +0.0154 |
| Revenue, full year | after H1 | 247 | 0.698 | 0.838 | 0.606 to 1.071 | 0.985 | FY2019: 0.96, FY2020: 0.58, FY2021: 0.38, FY2022: 1.00, FY2023: 0.99, FY2024: 0.99, FY2025: 0.97 | 0.771, 0.076, 0.20, 319 (0 moved in by the 8-deviation guard; 2026-11-16) | 0.672, +0.0135 |
| Revenue, full year | after Q3 | 165 | 0.656 | 0.797 | 0.388 to 1.206 | 1.034 | FY2019: 0.98, FY2020: 0.56, FY2021: 0.34, FY2022: 1.13, FY2023: 0.97 | 0.738, 0.116, 0.30, 232 (0 moved in by the 8-deviation guard; 2024-07-12) | 0.639, +0.0110 |
| Operating profit, full year | after Q1 | 179 | 0.949 | 0.920 | 0.859 to 0.980 | 0.906 | FY2019: 0.88, FY2020: 1.00, FY2021: 0.90, FY2022: 0.90, FY2023: 0.93 | 0.919, 0.060, 0.15, 220 (0 moved in by the 8-deviation guard; 2024-07-15) | 0.951, -0.0013 |
| Operating profit, full year | after H1 | 266 | 0.975 | 0.968 | 0.937 to 0.999 | 0.955 | FY2019: 0.99, FY2020: 1.00, FY2021: 0.95, FY2022: 0.91, FY2023: 0.95, FY2024: 1.00, FY2025: 0.96 | 0.969, 0.015, 0.00, 303 (0 moved in by the 8-deviation guard; 2026-11-16) | 0.976, -0.0002 |
| Operating profit, full year | after Q3 | 187 | 0.990 | 0.970 | 0.932 to 1.008 | 0.969 | FY2019: 0.93, FY2020: 1.01, FY2021: 0.99, FY2022: 0.98, FY2023: 0.95 | 0.966, 0.030, 0.05, 220 (0 moved in by the 8-deviation guard; 2024-07-12) | 0.991, -0.0004 |

## Revenue, full year, start: 253 forecasts, 44 companies, 7 fiscal years (FY2019: 40, FY2020: 41, FY2021: 20, FY2022: 29, FY2023: 39, FY2024: 42, FY2025: 42); by kind of report: half_year 79, quarterly 174

| entry | forecasts | CRPS | skill vs no change | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 253 | 0.05695 | +0.0% | +0.0% | 0.07522 | 0.39620 | 117 / 198 / 222 (46 / 78 / 88%) | 32 / 23 | 0.20721 | 0 |
| start-of-year forecast, held | 253 | 0.05526 | +3.0% | +3.0% | 0.06846 | 0.38846 | 111 / 195 / 223 (44 / 77 / 88%) | 44 / 14 | 0.20721 | 0 |
| start-of-year prior, updated | 253 | 0.05329 | +6.4% | +6.4% | 0.06656 | 0.37148 | 117 / 191 / 229 (46 / 75 / 91%) | 31 / 31 | 0.19176 | 0 |
| prior updated, own range | 253 | 0.05139 | +9.8% | +9.8% | 0.06656 | 0.34299 | 130 / 207 / 222 (51 / 82 / 88%) | 23 / 23 | 0.17408 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| start-of-year prior, updated | no change | 253 | +0.00365 | +6.4% | -0.01034 to +0.01304 | 0.788 | -0.00090 to +0.00949 | 5 of 7 | 0.01602 | 0.781 | exploratory: never 'better' |
| prior updated, own range | no change | 253 | +0.00556 | +9.8% | -0.00724 to +0.01424 | 0.456 | +0.00091 to +0.01139 | 5 of 7 | 0.01471 | 0.438 | exploratory: never 'better' |

## Revenue, full year, after Q1: 155 forecasts, 43 companies, 5 fiscal years (FY2019: 29, FY2020: 39, FY2021: 20, FY2022: 28, FY2023: 39); by kind of report: quarterly 155

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 155 | 0.06196 | -40.2% | +0.0% | 0.07847 | 0.45250 | 66 / 119 / 128 (43 / 77 / 83%) | 23 / 13 | 0.20636 | 0 |
| start-of-year forecast, held | 155 | 0.06194 | -40.2% | +0.0% | 0.07429 | 0.46145 | 62 / 113 / 127 (40 / 73 / 82%) | 34 / 8 | 0.20064 | 0 |
| reported so far + last year's rest | 155 | 0.04418 | +0.0% | +28.7% | 0.05644 | 0.31942 | 65 / 120 / 130 (42 / 77 / 84%) | 23 / 12 | 0.15873 | 0 |
| change so far carried | 155 | 0.03495 | +20.9% | +43.6% | 0.03823 | 0.30193 | 75 / 108 / 115 (48 / 70 / 74%) | 20 / 27 | 0.04802 | 0 |
| reported so far ÷ usual share | 155 | 0.02757 | +37.6% | +55.5% | 0.03053 | 0.22269 | 68 / 105 / 122 (44 / 68 / 79%) | 23 / 27 | 0.04864 | 0 |
| carry (the candidate) | 155 | 0.02889 | +34.6% | +53.4% | 0.03330 | 0.24913 | 68 / 118 / 125 (44 / 76 / 81%) | 19 / 18 | 0.05176 | 0 |
| start-of-year prior, updated | 155 | 0.02965 | +32.9% | +52.2% | 0.03341 | 0.25304 | 74 / 110 / 125 (48 / 71 / 81%) | 22 / 23 | 0.04818 | 0 |
| share, pooled to sector | 155 | 0.02813 | +36.3% | +54.6% | 0.03196 | 0.22665 | 82 / 124 / 136 (53 / 80 / 88%) | 16 / 15 | 0.08448 | 0 |
| quantile regression | 116 | 0.03578 | +19.8% | +43.0% | 0.03871 | 0.32321 | 54 / 91 / 97 (47 / 78 / 84%) | 11 / 14 | 0.14969 | 0 |
| carry, own range | 155 | 0.02820 | +36.2% | +54.5% | 0.03330 | 0.22033 | 67 / 110 / 117 (43 / 71 / 75%) | 14 / 31 | 0.06299 | 0 |
| prior updated, own range | 155 | 0.03040 | +31.2% | +50.9% | 0.03341 | 0.25458 | 89 / 116 / 122 (57 / 75 / 79%) | 13 / 26 | 0.07115 | 0 |
| pooled share, own range | 155 | 0.02913 | +34.1% | +53.0% | 0.03196 | 0.24647 | 89 / 119 / 128 (57 / 77 / 83%) | 10 / 26 | 0.07210 | 0 |
| quantile regression, own range | 155 | 0.02834 | +35.9% | +54.3% | 0.03472 | 0.20282 | 61 / 107 / 118 (39 / 69 / 76%) | 21 / 27 | 0.04928 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 155 | +0.03308 | +53.4% | +0.00404 to +0.05531 | 0.032 | +0.02507 to +0.04247 | 5 of 5 | 0.03432 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 155 | +0.03305 | +53.4% | +0.00150 to +0.05724 | 0.043 | +0.02608 to +0.04144 | 5 of 5 | 0.03731 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 155 | +0.01530 | +34.6% | -0.00516 to +0.03075 | 0.119 | +0.00847 to +0.02339 | 4 of 5 | 0.02403 | 0.125 | confirmatory |
| carry (the candidate) | change so far carried | 155 | +0.00607 | +17.4% | -0.01128 to +0.02737 | 0.312 | +0.00278 to +0.00975 | 2 of 5 | 0.02587 | 0.500 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 155 | -0.00131 | -4.8% | -0.02229 to +0.01436 | 0.580 | -0.00437 to +0.00182 | 1 of 5 | 0.02454 | 0.562 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 155 | +0.01454 | +32.9% | -0.01433 to +0.03631 | 0.295 | +0.00652 to +0.02337 | 4 of 5 | 0.03390 | 0.312 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 155 | +0.03231 | +52.2% | -0.00412 to +0.05985 | 0.073 | +0.02388 to +0.04203 | 4 of 5 | 0.04282 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 155 | -0.00076 | -2.6% | -0.00927 to +0.00565 | 0.538 | -0.00254 to +0.00096 | 2 of 5 | 0.00999 | 0.688 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 155 | +0.01605 | +36.3% | +0.01230 to +0.01952 | 0.000 | +0.00789 to +0.02510 | 5 of 5 | 0.00484 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | no change | 155 | +0.03383 | +54.6% | +0.01755 to +0.04802 | 0.004 | +0.02553 to +0.04345 | 5 of 5 | 0.02040 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 155 | +0.00075 | +2.6% | -0.01341 to +0.01964 | 0.628 | -0.00232 to +0.00370 | 2 of 5 | 0.02212 | 0.812 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 116 | +0.00881 | +19.8% | -0.04446 to +0.05316 | 0.795 | +0.00012 to +0.01724 | 3 of 4 | 0.06382 | 0.750 | exploratory: never 'better' |
| quantile regression | no change | 116 | +0.02694 | +43.0% | -0.03398 to +0.08059 | 0.286 | +0.01730 to +0.03669 | 3 of 4 | 0.07490 | 0.250 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 116 | -0.00490 | -15.9% | -0.03074 to +0.01697 | 0.426 | -0.00840 to -0.00151 | 1 of 4 | 0.03119 | 0.625 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 155 | +0.01598 | +36.2% | -0.00272 to +0.03013 | 0.081 | +0.00917 to +0.02395 | 4 of 5 | 0.02199 | 0.125 | exploratory: never 'better' |
| carry, own range | no change | 155 | +0.03376 | +54.5% | +0.00601 to +0.05516 | 0.026 | +0.02595 to +0.04300 | 5 of 5 | 0.03290 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 155 | +0.00069 | +2.4% | -0.00063 to +0.00245 | 0.176 | -0.00001 to +0.00129 | 5 of 5 | 0.00206 | 0.062 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 155 | +0.01378 | +31.2% | -0.01099 to +0.03258 | 0.241 | +0.00585 to +0.02239 | 4 of 5 | 0.02916 | 0.312 | exploratory: never 'better' |
| prior updated, own range | no change | 155 | +0.03156 | +50.9% | -0.00162 to +0.05697 | 0.059 | +0.02331 to +0.04114 | 4 of 5 | 0.03922 | 0.125 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 155 | -0.00152 | -5.3% | -0.00667 to +0.00267 | 0.300 | -0.00318 to +0.00007 | 2 of 5 | 0.00625 | 0.375 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 155 | +0.01505 | +34.1% | +0.00997 to +0.02072 | 0.001 | +0.00735 to +0.02373 | 5 of 5 | 0.00719 | 0.062 | exploratory: never 'better' |
| pooled share, own range | no change | 155 | +0.03283 | +53.0% | +0.01896 to +0.04549 | 0.003 | +0.02487 to +0.04228 | 5 of 5 | 0.01777 | 0.062 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 155 | -0.00025 | -0.9% | -0.01646 to +0.02157 | 0.728 | -0.00283 to +0.00239 | 2 of 5 | 0.02546 | 0.812 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 155 | +0.01584 | +35.9% | -0.02136 to +0.04372 | 0.394 | +0.00874 to +0.02348 | 4 of 5 | 0.04357 | 0.312 | exploratory: never 'better' |
| quantile regression, own range | no change | 155 | +0.03362 | +54.3% | -0.01157 to +0.06768 | 0.121 | +0.02558 to +0.04271 | 4 of 5 | 0.05306 | 0.125 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 155 | +0.00054 | +1.9% | -0.01662 to +0.01338 | 0.779 | -0.00168 to +0.00285 | 3 of 5 | 0.02008 | 0.875 | exploratory: never 'better' |

## Revenue, full year, after H1: 247 forecasts, 44 companies, 7 fiscal years (FY2019: 37, FY2020: 39, FY2021: 20, FY2022: 28, FY2023: 39, FY2024: 42, FY2025: 42); by kind of report: half_year 79, quarterly 168

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 247 | 0.05623 | -109.2% | +0.0% | 0.07430 | 0.39103 | 114 / 195 / 215 (46 / 79 / 87%) | 30 / 22 | 0.20520 | 0 |
| start-of-year forecast, held | 247 | 0.05480 | -103.9% | +2.5% | 0.06757 | 0.38671 | 111 / 189 / 216 (45 / 77 / 87%) | 42 / 16 | 0.20047 | 0 |
| reported so far + last year's rest | 247 | 0.02688 | +0.0% | +52.2% | 0.03596 | 0.18467 | 114 / 194 / 215 (46 / 79 / 87%) | 30 / 23 | 0.10634 | 0 |
| change so far carried | 247 | 0.01369 | +49.1% | +75.7% | 0.01565 | 0.11127 | 132 / 192 / 210 (53 / 78 / 85%) | 21 / 34 | 0.03655 | 0 |
| reported so far ÷ usual share | 247 | 0.01096 | +59.2% | +80.5% | 0.01281 | 0.08134 | 128 / 189 / 221 (52 / 77 / 89%) | 24 / 34 | 0.03080 | 0 |
| carry (the candidate) | 247 | 0.01243 | +53.8% | +77.9% | 0.01512 | 0.09714 | 115 / 190 / 220 (47 / 77 / 89%) | 29 / 28 | 0.03777 | 0 |
| start-of-year prior, updated | 247 | 0.01281 | +52.3% | +77.2% | 0.01483 | 0.10146 | 107 / 182 / 218 (43 / 74 / 88%) | 33 / 32 | 0.03735 | 0 |
| share, pooled to sector | 247 | 0.01149 | +57.3% | +79.6% | 0.01296 | 0.09922 | 143 / 227 / 237 (58 / 92 / 96%) | 8 / 12 | 0.05509 | 0 |
| quantile regression | 207 | 0.01568 | +42.5% | +72.8% | 0.01759 | 0.13754 | 108 / 177 / 189 (52 / 86 / 91%) | 17 / 13 | 0.05013 | 0 |
| carry, own range | 247 | 0.01232 | +54.2% | +78.1% | 0.01512 | 0.09051 | 146 / 196 / 214 (59 / 79 / 87%) | 15 / 36 | 0.04254 | 0 |
| prior updated, own range | 247 | 0.01332 | +50.4% | +76.3% | 0.01483 | 0.10592 | 170 / 211 / 219 (69 / 85 / 89%) | 16 / 20 | 0.06692 | 0 |
| pooled share, own range | 247 | 0.01170 | +56.4% | +79.2% | 0.01296 | 0.09577 | 173 / 220 / 227 (70 / 89 / 92%) | 6 / 21 | 0.05683 | 0 |
| quantile regression, own range | 247 | 0.01365 | +49.2% | +75.7% | 0.01629 | 0.10730 | 114 / 183 / 204 (46 / 74 / 83%) | 19 / 45 | 0.03012 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 247 | +0.04380 | +77.9% | +0.02160 to +0.06338 | 0.003 | +0.03532 to +0.05334 | 7 of 7 | 0.02863 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 247 | +0.04237 | +77.3% | +0.01910 to +0.06289 | 0.004 | +0.03456 to +0.05066 | 7 of 7 | 0.03000 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 247 | +0.01445 | +53.8% | +0.00717 to +0.01947 | 0.002 | +0.01031 to +0.01936 | 6 of 7 | 0.00843 | 0.031 | confirmatory |
| carry (the candidate) | change so far carried | 247 | +0.00126 | +9.2% | -0.00363 to +0.00807 | 0.388 | +0.00017 to +0.00249 | 2 of 7 | 0.00801 | 0.516 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 247 | -0.00147 | -13.4% | -0.00832 to +0.00338 | 0.342 | -0.00286 to -0.00013 | 1 of 7 | 0.00802 | 0.438 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 247 | +0.01407 | +52.3% | +0.00492 to +0.02035 | 0.007 | +0.00983 to +0.01912 | 6 of 7 | 0.01057 | 0.031 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 247 | +0.04342 | +77.2% | +0.02059 to +0.06302 | 0.003 | +0.03505 to +0.05292 | 7 of 7 | 0.02906 | 0.016 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 247 | -0.00038 | -3.1% | -0.00241 to +0.00104 | 0.369 | -0.00102 to +0.00028 | 3 of 7 | 0.00236 | 0.516 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 247 | +0.01539 | +57.3% | +0.01368 to +0.01661 | 0.000 | +0.01080 to +0.02060 | 7 of 7 | 0.00201 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | no change | 247 | +0.04474 | +79.6% | +0.02537 to +0.06327 | 0.001 | +0.03637 to +0.05437 | 7 of 7 | 0.02596 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 247 | +0.00094 | +7.6% | -0.00328 to +0.00693 | 0.414 | -0.00035 to +0.00231 | 5 of 7 | 0.00699 | 0.531 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 207 | +0.01159 | +42.5% | -0.00322 to +0.02203 | 0.114 | +0.00705 to +0.01642 | 5 of 6 | 0.01714 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 207 | +0.04199 | +72.8% | +0.01206 to +0.06817 | 0.014 | +0.03410 to +0.05081 | 6 of 6 | 0.03809 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 207 | -0.00222 | -16.5% | -0.00883 to +0.00241 | 0.202 | -0.00356 to -0.00105 | 1 of 6 | 0.00763 | 0.062 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 247 | +0.01456 | +54.2% | +0.00766 to +0.01941 | 0.001 | +0.01044 to +0.01935 | 7 of 7 | 0.00805 | 0.016 | exploratory: never 'better' |
| carry, own range | no change | 247 | +0.04391 | +78.1% | +0.02160 to +0.06382 | 0.003 | +0.03542 to +0.05338 | 7 of 7 | 0.02893 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 247 | +0.00011 | +0.9% | -0.00043 to +0.00087 | 0.442 | -0.00013 to +0.00035 | 4 of 7 | 0.00089 | 0.438 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 247 | +0.01356 | +50.4% | +0.00586 to +0.01894 | 0.004 | +0.00933 to +0.01857 | 6 of 7 | 0.00896 | 0.031 | exploratory: never 'better' |
| prior updated, own range | no change | 247 | +0.04291 | +76.3% | +0.02028 to +0.06286 | 0.003 | +0.03453 to +0.05247 | 7 of 7 | 0.02917 | 0.016 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 247 | -0.00089 | -7.1% | -0.00172 to -0.00012 | 0.030 | -0.00149 to -0.00028 | 1 of 7 | 0.00109 | 0.047 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 247 | +0.01517 | +56.4% | +0.01308 to +0.01693 | 0.000 | +0.01068 to +0.02029 | 7 of 7 | 0.00264 | 0.016 | exploratory: never 'better' |
| pooled share, own range | no change | 247 | +0.04453 | +79.2% | +0.02584 to +0.06252 | 0.001 | +0.03611 to +0.05404 | 7 of 7 | 0.02513 | 0.016 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 247 | +0.00073 | +5.8% | -0.00377 to +0.00714 | 0.477 | -0.00046 to +0.00202 | 4 of 7 | 0.00747 | 0.578 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 247 | +0.01323 | +49.2% | +0.00146 to +0.02129 | 0.031 | +0.00893 to +0.01810 | 6 of 7 | 0.01359 | 0.047 | exploratory: never 'better' |
| quantile regression, own range | no change | 247 | +0.04258 | +75.7% | +0.01931 to +0.06178 | 0.003 | +0.03454 to +0.05181 | 7 of 7 | 0.02909 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 247 | -0.00122 | -9.8% | -0.00617 to +0.00228 | 0.303 | -0.00219 to -0.00033 | 4 of 7 | 0.00579 | 0.469 | exploratory: never 'better' |

## Revenue, full year, after Q3: 165 forecasts, 43 companies, 5 fiscal years (FY2019: 39, FY2020: 39, FY2021: 20, FY2022: 28, FY2023: 39); by kind of report: quarterly 165

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 165 | 0.06261 | -289.4% | +0.0% | 0.07971 | 0.44857 | 69 / 125 / 137 (42 / 76 / 83%) | 23 / 17 | 0.20793 | 0 |
| start-of-year forecast, held | 165 | 0.06229 | -287.5% | +0.5% | 0.07561 | 0.45371 | 65 / 121 / 136 (39 / 73 / 82%) | 32 / 12 | 0.21988 | 0 |
| reported so far + last year's rest | 165 | 0.01608 | +0.0% | +74.3% | 0.02068 | 0.10804 | 72 / 124 / 142 (44 / 75 / 86%) | 24 / 17 | 0.05600 | 0 |
| change so far carried | 165 | 0.01029 | +36.0% | +83.6% | 0.01174 | 0.08581 | 82 / 119 / 134 (50 / 72 / 81%) | 20 / 26 | 0.02210 | 0 |
| reported so far ÷ usual share | 165 | 0.00703 | +56.3% | +88.8% | 0.00815 | 0.05274 | 79 / 126 / 142 (48 / 76 / 86%) | 17 / 22 | 0.01964 | 0 |
| carry (the candidate) | 165 | 0.00948 | +41.1% | +84.9% | 0.01120 | 0.07486 | 67 / 127 / 136 (41 / 77 / 82%) | 19 / 19 | 0.02837 | 0 |
| start-of-year prior, updated | 165 | 0.01028 | +36.1% | +83.6% | 0.01182 | 0.08317 | 57 / 119 / 133 (35 / 72 / 81%) | 21 / 25 | 0.03036 | 0 |
| share, pooled to sector | 165 | 0.00788 | +51.0% | +87.4% | 0.00833 | 0.07959 | 103 / 154 / 158 (62 / 93 / 96%) | 0 / 11 | 0.06245 | 0 |
| quantile regression | 125 | 0.01310 | +21.3% | +80.5% | 0.01434 | 0.11859 | 51 / 89 / 102 (41 / 71 / 82%) | 16 / 20 | 0.04180 | 0 |
| carry, own range | 165 | 0.00926 | +42.4% | +85.2% | 0.01120 | 0.06908 | 85 / 129 / 135 (52 / 78 / 82%) | 14 / 22 | 0.02594 | 0 |
| prior updated, own range | 165 | 0.01004 | +37.6% | +84.0% | 0.01182 | 0.07771 | 100 / 132 / 137 (61 / 80 / 83%) | 14 / 19 | 0.03099 | 0 |
| pooled share, own range | 165 | 0.00731 | +54.5% | +88.3% | 0.00833 | 0.05900 | 105 / 143 / 146 (64 / 87 / 88%) | 5 / 17 | 0.02748 | 0 |
| quantile regression, own range | 165 | 0.01048 | +34.8% | +83.3% | 0.01221 | 0.08480 | 73 / 115 / 129 (44 / 70 / 78%) | 19 / 31 | 0.01854 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 165 | +0.05313 | +84.9% | +0.01141 to +0.08981 | 0.023 | +0.04229 to +0.06564 | 5 of 5 | 0.05248 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 165 | +0.05282 | +84.8% | +0.00994 to +0.08997 | 0.026 | +0.04279 to +0.06426 | 5 of 5 | 0.05358 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 165 | +0.00660 | +41.1% | +0.00066 to +0.01104 | 0.035 | +0.00364 to +0.01003 | 4 of 5 | 0.00695 | 0.125 | confirmatory |
| carry (the candidate) | change so far carried | 165 | +0.00081 | +7.9% | -0.00293 to +0.00557 | 0.438 | +0.00013 to +0.00152 | 2 of 5 | 0.00570 | 0.562 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 165 | -0.00244 | -34.8% | -0.00929 to +0.00265 | 0.197 | -0.00375 to -0.00129 | 1 of 5 | 0.00799 | 0.188 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 165 | +0.00580 | +36.1% | -0.00151 to +0.01125 | 0.101 | +0.00280 to +0.00926 | 4 of 5 | 0.00854 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 165 | +0.05233 | +83.6% | +0.01075 to +0.08851 | 0.024 | +0.04175 to +0.06469 | 5 of 5 | 0.05206 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 165 | -0.00080 | -8.4% | -0.00237 to +0.00041 | 0.122 | -0.00132 to -0.00032 | 1 of 5 | 0.00186 | 0.188 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 165 | +0.00820 | +51.0% | +0.00722 to +0.00935 | 0.000 | +0.00513 to +0.01174 | 5 of 5 | 0.00143 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | no change | 165 | +0.05473 | +87.4% | +0.01560 to +0.09048 | 0.017 | +0.04411 to +0.06723 | 5 of 5 | 0.05014 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 165 | +0.00160 | +16.8% | -0.00308 to +0.00795 | 0.288 | +0.00044 to +0.00287 | 3 of 5 | 0.00738 | 0.250 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 125 | +0.00354 | +21.3% | -0.00821 to +0.01296 | 0.526 | +0.00007 to +0.00720 | 3 of 4 | 0.01384 | 0.625 | exploratory: never 'better' |
| quantile regression | no change | 125 | +0.05419 | +80.5% | -0.00516 to +0.10581 | 0.063 | +0.04301 to +0.06667 | 4 of 4 | 0.07254 | 0.125 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 125 | -0.00217 | -19.9% | -0.00676 to +0.00160 | 0.145 | -0.00330 to -0.00111 | 1 of 4 | 0.00547 | 0.250 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 165 | +0.00681 | +42.4% | +0.00123 to +0.01100 | 0.025 | +0.00399 to +0.01017 | 4 of 5 | 0.00654 | 0.125 | exploratory: never 'better' |
| carry, own range | no change | 165 | +0.05335 | +85.2% | +0.01166 to +0.09009 | 0.023 | +0.04264 to +0.06582 | 5 of 5 | 0.05251 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 165 | +0.00021 | +2.2% | -0.00014 to +0.00067 | 0.144 | +0.00000 to +0.00041 | 4 of 5 | 0.00055 | 0.125 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 165 | +0.00604 | +37.6% | -0.00034 to +0.01079 | 0.060 | +0.00311 to +0.00947 | 4 of 5 | 0.00745 | 0.125 | exploratory: never 'better' |
| prior updated, own range | no change | 165 | +0.05257 | +84.0% | +0.01110 to +0.08886 | 0.023 | +0.04200 to +0.06485 | 5 of 5 | 0.05206 | 0.062 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 165 | -0.00056 | -5.9% | -0.00155 to +0.00030 | 0.134 | -0.00102 to -0.00014 | 1 of 5 | 0.00124 | 0.188 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 165 | +0.00877 | +54.5% | +0.00632 to +0.01143 | 0.001 | +0.00570 to +0.01231 | 5 of 5 | 0.00342 | 0.062 | exploratory: never 'better' |
| pooled share, own range | no change | 165 | +0.05530 | +88.3% | +0.01755 to +0.08971 | 0.015 | +0.04478 to +0.06767 | 5 of 5 | 0.04830 | 0.062 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 165 | +0.00217 | +22.9% | -0.00275 to +0.00880 | 0.220 | +0.00103 to +0.00347 | 4 of 5 | 0.00773 | 0.250 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 165 | +0.00560 | +34.8% | -0.00370 to +0.01261 | 0.204 | +0.00262 to +0.00895 | 4 of 5 | 0.01091 | 0.188 | exploratory: never 'better' |
| quantile regression, own range | no change | 165 | +0.05213 | +83.3% | +0.01061 to +0.08781 | 0.024 | +0.04173 to +0.06423 | 5 of 5 | 0.05168 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 165 | -0.00100 | -10.6% | -0.00459 to +0.00180 | 0.292 | -0.00175 to -0.00031 | 2 of 5 | 0.00428 | 0.438 | exploratory: never 'better' |

## Operating profit, full year, start: 272 forecasts, 42 companies, 7 fiscal years (FY2019: 38, FY2020: 39, FY2021: 40, FY2022: 38, FY2023: 37, FY2024: 40, FY2025: 40); by kind of report: half_year 75, quarterly 197

| entry | forecasts | CRPS | skill vs no change | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 272 | 0.02474 | +0.0% | +0.0% | 0.03124 | 0.16621 | 126 / 211 / 238 (46 / 78 / 88%) | 31 / 30 | 0.09425 | 0 |
| start-of-year forecast, held | 272 | 0.02623 | -6.0% | -6.0% | 0.03259 | 0.18194 | 128 / 206 / 236 (47 / 76 / 87%) | 33 / 33 | 0.09979 | 6 |
| start-of-year prior, updated | 247 | 0.02403 | +6.0% | +6.0% | 0.02990 | 0.16267 | 121 / 192 / 208 (49 / 78 / 84%) | 28 / 27 | 0.09222 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| start-of-year prior, updated | no change | 247 | +0.00153 | +6.0% | -0.00096 to +0.00372 | 0.198 | +0.00058 to +0.00253 | 5 of 7 | 0.00320 | 0.156 | exploratory: never 'better' |

## Operating profit, full year, after Q1: 179 forecasts, 41 companies, 5 fiscal years (FY2019: 28, FY2020: 37, FY2021: 40, FY2022: 37, FY2023: 37); by kind of report: quarterly 179

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 179 | 0.02710 | -27.9% | +0.0% | 0.03388 | 0.18429 | 73 / 134 / 154 (41 / 75 / 86%) | 23 / 22 | 0.08796 | 0 |
| start-of-year forecast, held | 179 | 0.02863 | -35.2% | -5.7% | 0.03517 | 0.20292 | 75 / 130 / 153 (42 / 73 / 85%) | 25 / 24 | 0.08796 | 4 |
| reported so far + last year's rest | 179 | 0.02118 | +0.0% | +21.8% | 0.02639 | 0.14456 | 73 / 131 / 156 (41 / 73 / 87%) | 22 / 26 | 0.06496 | 0 |
| change so far carried | 179 | 0.01402 | +33.8% | +48.3% | 0.01736 | 0.10055 | 84 / 131 / 159 (47 / 73 / 89%) | 20 / 28 | 0.04948 | 44 |
| reported so far ÷ usual share | 179 | 0.01418 | +33.1% | +47.7% | 0.01716 | 0.10338 | 80 / 135 / 157 (45 / 75 / 88%) | 19 / 25 | 0.04806 | 77 |
| carry (the candidate) | 179 | 0.00647 | +69.5% | +76.1% | 0.00844 | 0.03996 | 98 / 147 / 163 (55 / 82 / 91%) | 18 / 14 | 0.02855 | 0 |
| start-of-year prior, updated | 104 | 0.00633 | +64.7% | +72.4% | 0.00757 | 0.04670 | 69 / 94 / 101 (66 / 90 / 97%) | 1 / 9 | 0.04258 | 0 |
| quantile regression | 142 | 0.00671 | +70.4% | +76.8% | 0.00836 | 0.04334 | 79 / 121 / 129 (56 / 85 / 91%) | 3 / 18 | 0.03263 | 0 |
| carry, own range | 179 | 0.00634 | +70.0% | +76.6% | 0.00844 | 0.03913 | 84 / 135 / 157 (47 / 75 / 88%) | 27 / 17 | 0.02408 | 0 |
| prior updated, own range | 148 | 0.00715 | +68.3% | +75.2% | 0.00925 | 0.04717 | 76 / 119 / 128 (51 / 80 / 86%) | 18 / 11 | 0.02724 | 0 |
| quantile regression, own range | 179 | 0.00633 | +70.1% | +76.6% | 0.00852 | 0.03972 | 84 / 138 / 149 (47 / 77 / 83%) | 22 / 19 | 0.02319 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 179 | +0.02063 | +76.1% | +0.00630 to +0.03390 | 0.016 | +0.01555 to +0.02630 | 5 of 5 | 0.01848 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 179 | +0.02216 | +77.4% | +0.00673 to +0.03622 | 0.016 | +0.01679 to +0.02805 | 5 of 5 | 0.01974 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 179 | +0.01471 | +69.5% | +0.00405 to +0.02455 | 0.018 | +0.01091 to +0.01886 | 5 of 5 | 0.01373 | 0.062 | confirmatory |
| carry (the candidate) | change so far carried | 179 | +0.00755 | +53.9% | +0.00248 to +0.01209 | 0.014 | +0.00538 to +0.00998 | 5 of 5 | 0.00644 | 0.062 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 179 | +0.00771 | +54.4% | +0.00271 to +0.01212 | 0.012 | +0.00497 to +0.01074 | 5 of 5 | 0.00630 | 0.062 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 104 | +0.01160 | +64.7% | too few years |  | +0.00845 to +0.01500 | 3 of 3 |  | 0.250 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 104 | +0.01660 | +72.4% | too few years |  | +0.01238 to +0.02118 | 3 of 3 |  | 0.250 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 104 | -0.00063 | -11.0% | too few years |  | -0.00097 to -0.00028 | 0 of 3 |  | 0.250 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 142 | +0.01591 | +70.4% | +0.00061 to +0.03316 | 0.046 | +0.01112 to +0.02163 | 4 of 4 | 0.02128 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 142 | +0.02224 | +76.8% | +0.00172 to +0.04535 | 0.041 | +0.01591 to +0.02985 | 4 of 4 | 0.02852 | 0.125 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 142 | -0.00034 | -5.4% | -0.00181 to +0.00124 | 0.594 | -0.00098 to +0.00036 | 3 of 4 | 0.00200 | 1.000 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 179 | +0.01484 | +70.0% | +0.00453 to +0.02437 | 0.016 | +0.01107 to +0.01897 | 5 of 5 | 0.01329 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 179 | +0.02076 | +76.6% | +0.00678 to +0.03372 | 0.014 | +0.01571 to +0.02638 | 5 of 5 | 0.01804 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 179 | +0.00013 | +1.9% | -0.00029 to +0.00059 | 0.391 | -0.00000 to +0.00024 | 3 of 5 | 0.00059 | 0.500 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 148 | +0.01540 | +68.3% | +0.00424 to +0.02671 | 0.022 | +0.01097 to +0.02029 | 4 of 4 | 0.01469 | 0.125 | exploratory: never 'better' |
| prior updated, own range | no change | 148 | +0.02167 | +75.2% | +0.00601 to +0.03760 | 0.022 | +0.01563 to +0.02852 | 4 of 4 | 0.02065 | 0.125 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 148 | -0.00049 | -7.4% | -0.00218 to +0.00115 | 0.396 | -0.00101 to -0.00005 | 2 of 4 | 0.00218 | 0.625 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 179 | +0.01485 | +70.1% | +0.00466 to +0.02427 | 0.015 | +0.01102 to +0.01922 | 5 of 5 | 0.01313 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | no change | 179 | +0.02077 | +76.6% | +0.00690 to +0.03363 | 0.014 | +0.01560 to +0.02669 | 5 of 5 | 0.01789 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 179 | +0.00014 | +2.1% | -0.00039 to +0.00073 | 0.452 | -0.00020 to +0.00049 | 3 of 5 | 0.00075 | 0.500 | exploratory: never 'better' |

## Operating profit, full year, after H1: 266 forecasts, 42 companies, 7 fiscal years (FY2019: 35, FY2020: 37, FY2021: 40, FY2022: 37, FY2023: 37, FY2024: 40, FY2025: 40); by kind of report: half_year 75, quarterly 191

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 266 | 0.02457 | -89.3% | +0.0% | 0.03097 | 0.16668 | 127 / 207 / 233 (48 / 78 / 88%) | 30 / 29 | 0.09286 | 0 |
| start-of-year forecast, held | 266 | 0.02609 | -101.0% | -6.2% | 0.03241 | 0.18261 | 126 / 203 / 231 (47 / 76 / 87%) | 32 / 31 | 0.09979 | 5 |
| reported so far + last year's rest | 266 | 0.01298 | +0.0% | +47.2% | 0.01629 | 0.08791 | 130 / 206 / 233 (49 / 77 / 88%) | 26 / 34 | 0.05069 | 0 |
| change so far carried | 266 | 0.00719 | +44.6% | +70.7% | 0.00883 | 0.05238 | 123 / 220 / 241 (46 / 83 / 91%) | 13 / 33 | 0.02501 | 44 |
| reported so far ÷ usual share | 266 | 0.00727 | +44.0% | +70.4% | 0.00871 | 0.05519 | 125 / 212 / 242 (47 / 80 / 91%) | 24 / 30 | 0.02579 | 89 |
| carry (the candidate) | 266 | 0.00334 | +74.3% | +86.4% | 0.00455 | 0.01997 | 145 / 227 / 250 (55 / 85 / 94%) | 20 / 19 | 0.01587 | 0 |
| start-of-year prior, updated | 189 | 0.00330 | +71.8% | +84.9% | 0.00439 | 0.02028 | 113 / 167 / 178 (60 / 88 / 94%) | 6 / 16 | 0.01674 | 0 |
| quantile regression | 228 | 0.00340 | +75.0% | +86.8% | 0.00464 | 0.01996 | 136 / 190 / 214 (60 / 83 / 94%) | 18 / 20 | 0.01585 | 0 |
| carry, own range | 266 | 0.00331 | +74.5% | +86.5% | 0.00455 | 0.01921 | 133 / 217 / 244 (50 / 82 / 92%) | 28 / 21 | 0.01511 | 0 |
| prior updated, own range | 228 | 0.00336 | +75.1% | +86.9% | 0.00458 | 0.01972 | 124 / 187 / 217 (54 / 82 / 95%) | 25 / 16 | 0.01592 | 0 |
| quantile regression, own range | 266 | 0.00342 | +73.7% | +86.1% | 0.00466 | 0.02061 | 135 / 202 / 243 (51 / 76 / 91%) | 31 / 33 | 0.01418 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 266 | +0.02123 | +86.4% | +0.01156 to +0.03085 | 0.002 | +0.01698 to +0.02592 | 7 of 7 | 0.01321 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 266 | +0.02275 | +87.2% | +0.01241 to +0.03290 | 0.002 | +0.01812 to +0.02767 | 7 of 7 | 0.01404 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 266 | +0.00964 | +74.3% | +0.00502 to +0.01422 | 0.002 | +0.00756 to +0.01191 | 7 of 7 | 0.00630 | 0.016 | confirmatory |
| carry (the candidate) | change so far carried | 266 | +0.00385 | +53.5% | +0.00102 to +0.00658 | 0.015 | +0.00263 to +0.00525 | 7 of 7 | 0.00381 | 0.016 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 266 | +0.00393 | +54.0% | +0.00148 to +0.00632 | 0.008 | +0.00231 to +0.00573 | 7 of 7 | 0.00332 | 0.016 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 189 | +0.00841 | +71.8% | +0.00471 to +0.01216 | 0.003 | +0.00664 to +0.01031 | 5 of 5 | 0.00499 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 189 | +0.01861 | +84.9% | +0.01119 to +0.02616 | 0.002 | +0.01512 to +0.02233 | 5 of 5 | 0.01002 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 189 | -0.00004 | -1.3% | -0.00015 to +0.00007 | 0.321 | -0.00009 to +0.00000 | 1 of 5 | 0.00015 | 0.312 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 228 | +0.01018 | +75.0% | +0.00468 to +0.01602 | 0.005 | +0.00783 to +0.01272 | 6 of 6 | 0.00769 | 0.031 | exploratory: never 'better' |
| quantile regression | no change | 228 | +0.02240 | +86.8% | +0.01079 to +0.03479 | 0.005 | +0.01759 to +0.02763 | 6 of 6 | 0.01629 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 228 | -0.00008 | -2.5% | -0.00020 to +0.00003 | 0.108 | -0.00017 to +0.00000 | 2 of 6 | 0.00015 | 0.156 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 266 | +0.00967 | +74.5% | +0.00509 to +0.01421 | 0.002 | +0.00759 to +0.01195 | 7 of 7 | 0.00625 | 0.016 | exploratory: never 'better' |
| carry, own range | no change | 266 | +0.02126 | +86.5% | +0.01163 to +0.03084 | 0.002 | +0.01702 to +0.02594 | 7 of 7 | 0.01316 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 266 | +0.00003 | +0.9% | -0.00003 to +0.00009 | 0.255 | +0.00000 to +0.00006 | 5 of 7 | 0.00008 | 0.234 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 228 | +0.01013 | +75.1% | +0.00492 to +0.01544 | 0.004 | +0.00780 to +0.01269 | 6 of 6 | 0.00714 | 0.031 | exploratory: never 'better' |
| prior updated, own range | no change | 228 | +0.02223 | +86.9% | +0.01120 to +0.03353 | 0.004 | +0.01742 to +0.02751 | 6 of 6 | 0.01516 | 0.031 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 228 | -0.00003 | -0.8% | -0.00020 to +0.00014 | 0.656 | -0.00011 to +0.00006 | 4 of 6 | 0.00023 | 0.750 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 266 | +0.00956 | +73.7% | +0.00509 to +0.01399 | 0.002 | +0.00750 to +0.01185 | 7 of 7 | 0.00610 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | no change | 266 | +0.02115 | +86.1% | +0.01164 to +0.03062 | 0.002 | +0.01692 to +0.02580 | 7 of 7 | 0.01300 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 266 | -0.00007 | -2.2% | -0.00024 to +0.00009 | 0.305 | -0.00015 to -0.00001 | 2 of 7 | 0.00023 | 0.312 | exploratory: never 'better' |

## Operating profit, full year, after Q3: 187 forecasts, 41 companies, 5 fiscal years (FY2019: 37, FY2020: 37, FY2021: 40, FY2022: 36, FY2023: 37); by kind of report: quarterly 187

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 187 | 0.02672 | -250.4% | +0.0% | 0.03339 | 0.18168 | 78 / 139 / 162 (42 / 74 / 87%) | 24 / 24 | 0.08796 | 0 |
| start-of-year forecast, held | 187 | 0.02810 | -268.5% | -5.2% | 0.03448 | 0.19932 | 81 / 136 / 161 (43 / 73 / 86%) | 25 / 26 | 0.08796 | 4 |
| reported so far + last year's rest | 187 | 0.00763 | +0.0% | +71.5% | 0.00952 | 0.05252 | 76 / 136 / 157 (41 / 73 / 84%) | 22 / 29 | 0.02600 | 0 |
| change so far carried | 187 | 0.00548 | +28.1% | +79.5% | 0.00672 | 0.03988 | 80 / 138 / 158 (43 / 74 / 84%) | 22 / 27 | 0.01765 | 37 |
| reported so far ÷ usual share | 187 | 0.00482 | +36.8% | +82.0% | 0.00584 | 0.03568 | 82 / 135 / 161 (44 / 72 / 86%) | 22 / 30 | 0.01430 | 59 |
| carry (the candidate) | 187 | 0.00217 | +71.5% | +91.9% | 0.00293 | 0.01276 | 90 / 146 / 167 (48 / 78 / 89%) | 20 / 21 | 0.00910 | 0 |
| start-of-year prior, updated | 147 | 0.00242 | +70.7% | +91.7% | 0.00326 | 0.01496 | 76 / 115 / 140 (52 / 78 / 95%) | 17 / 15 | 0.01010 | 0 |
| quantile regression | 149 | 0.00240 | +71.0% | +91.8% | 0.00321 | 0.01456 | 77 / 120 / 139 (52 / 81 / 93%) | 19 / 10 | 0.01039 | 0 |
| carry, own range | 187 | 0.00215 | +71.8% | +91.9% | 0.00293 | 0.01274 | 93 / 150 / 171 (50 / 80 / 91%) | 22 / 15 | 0.00965 | 0 |
| prior updated, own range | 175 | 0.00231 | +70.3% | +91.5% | 0.00313 | 0.01418 | 92 / 142 / 159 (53 / 81 / 91%) | 22 / 11 | 0.01009 | 0 |
| quantile regression, own range | 187 | 0.00225 | +70.5% | +91.6% | 0.00307 | 0.01358 | 82 / 141 / 165 (44 / 75 / 88%) | 27 / 19 | 0.00864 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 187 | +0.02455 | +91.9% | +0.00945 to +0.03946 | 0.011 | +0.01903 to +0.03068 | 5 of 5 | 0.02009 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 187 | +0.02593 | +92.3% | +0.00944 to +0.04205 | 0.012 | +0.02012 to +0.03229 | 5 of 5 | 0.02183 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 187 | +0.00545 | +71.5% | +0.00193 to +0.00891 | 0.012 | +0.00407 to +0.00700 | 5 of 5 | 0.00467 | 0.062 | confirmatory |
| carry (the candidate) | change so far carried | 187 | +0.00331 | +60.4% | +0.00091 to +0.00565 | 0.018 | +0.00221 to +0.00455 | 5 of 5 | 0.00317 | 0.062 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 187 | +0.00265 | +54.9% | +0.00067 to +0.00456 | 0.020 | +0.00147 to +0.00392 | 5 of 5 | 0.00260 | 0.062 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 147 | +0.00583 | +70.7% | +0.00181 to +0.00985 | 0.019 | +0.00422 to +0.00762 | 4 of 4 | 0.00525 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 147 | +0.02661 | +91.7% | +0.00789 to +0.04552 | 0.020 | +0.01981 to +0.03447 | 4 of 4 | 0.02459 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 147 | -0.00020 | -9.1% | -0.00073 to +0.00031 | 0.291 | -0.00034 to -0.00008 | 0 of 4 | 0.00068 | 0.125 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 149 | +0.00586 | +71.0% | +0.00175 to +0.00995 | 0.020 | +0.00428 to +0.00764 | 4 of 4 | 0.00536 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 149 | +0.02674 | +91.8% | +0.00763 to +0.04591 | 0.021 | +0.02002 to +0.03456 | 4 of 4 | 0.02502 | 0.125 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 149 | -0.00017 | -7.6% | -0.00048 to +0.00014 | 0.176 | -0.00027 to -0.00009 | 1 of 4 | 0.00040 | 0.250 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 187 | +0.00547 | +71.8% | +0.00194 to +0.00895 | 0.012 | +0.00410 to +0.00700 | 5 of 5 | 0.00469 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 187 | +0.02457 | +91.9% | +0.00946 to +0.03950 | 0.011 | +0.01907 to +0.03068 | 5 of 5 | 0.02011 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 187 | +0.00002 | +0.9% | -0.00002 to +0.00005 | 0.194 | -0.00001 to +0.00004 | 4 of 5 | 0.00005 | 0.188 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 175 | +0.00548 | +70.3% | +0.00217 to +0.00850 | 0.009 | +0.00412 to +0.00695 | 5 of 5 | 0.00424 | 0.062 | exploratory: never 'better' |
| prior updated, own range | no change | 175 | +0.02495 | +91.5% | +0.00995 to +0.03883 | 0.009 | +0.01924 to +0.03112 | 5 of 5 | 0.01934 | 0.062 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 175 | -0.00014 | -6.5% | -0.00053 to +0.00025 | 0.385 | -0.00028 to -0.00003 | 2 of 5 | 0.00052 | 0.625 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 187 | +0.00537 | +70.5% | +0.00205 to +0.00864 | 0.011 | +0.00403 to +0.00687 | 5 of 5 | 0.00442 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | no change | 187 | +0.02447 | +91.6% | +0.00958 to +0.03918 | 0.010 | +0.01900 to +0.03057 | 5 of 5 | 0.01982 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 187 | -0.00008 | -3.6% | -0.00029 to +0.00013 | 0.359 | -0.00014 to -0.00002 | 2 of 5 | 0.00028 | 0.438 | exploratory: never 'better' |

## Other readings of `carry` against the mechanical rule (never a verdict)

| target | point | reading | forecasts | companies | fiscal years | CRPS saved, as a share | interval over fiscal years | years won |
|---|---|---|---:|---:|---:|---:|---|---:|
| Revenue, full year | after Q1 | as registered | 155 | 43 | 5 | +34.6% | -11.7% to +69.6% | 4 of 5 |
| Revenue, full year | after Q1 | without FY2019 to FY2021 | 67 | 40 | 2 | +59.0% | too few years | 2 of 2 |
| Revenue, full year | after Q1 | without restated comparatives | 147 | 43 | 5 | +37.3% | -8.8% to +72.1% | 4 of 5 |
| Revenue, full year | after Q1 | constant set of companies | 20 | 4 | 5 | +6.1% | -76.1% to +88.4% | 4 of 5 |
| Revenue, full year | after Q1 | with years left out by date | 188 | 43 | 5 | +30.8% | -5.8% to +69.7% | 4 of 5 |
| Revenue, full year | after Q1 | largest 1pct left out | 153 | 43 | 5 | +33.7% | -12.6% to +69.4% | 4 of 5 |
| Revenue, full year | after H1 | as registered | 247 | 44 | 7 | +53.8% | +26.7% to +72.4% | 6 of 7 |
| Revenue, full year | after H1 | without FY2019 to FY2021 | 151 | 43 | 4 | +64.9% | +54.1% to +74.3% | 4 of 4 |
| Revenue, full year | after H1 | without restated comparatives | 236 | 44 | 7 | +55.9% | +30.8% to +73.0% | 7 of 7 |
| Revenue, full year | after H1 | constant set of companies | 42 | 6 | 7 | +35.7% | -7.0% to +78.3% | 6 of 7 |
| Revenue, full year | after H1 | quarterly reports only | 168 | 44 | 6 | +48.3% | +18.4% to +79.6% | 5 of 6 |
| Revenue, full year | after H1 | half year reports only | 79 | 42 | 2 | +70.2% | too few years | 2 of 2 |
| Revenue, full year | after H1 | with years left out by date | 280 | 44 | 7 | +50.5% | +30.7% to +71.2% | 7 of 7 |
| Revenue, full year | after H1 | largest 1pct left out | 244 | 44 | 7 | +51.6% | +26.7% to +68.5% | 6 of 7 |
| Revenue, full year | after Q3 | as registered | 165 | 43 | 5 | +41.1% | +4.1% to +68.7% | 4 of 5 |
| Revenue, full year | after Q3 | without FY2019 to FY2021 | 67 | 40 | 2 | +51.0% | too few years | 2 of 2 |
| Revenue, full year | after Q3 | without restated comparatives | 157 | 43 | 5 | +46.4% | +14.1% to +70.1% | 5 of 5 |
| Revenue, full year | after Q3 | constant set of companies | 30 | 6 | 5 | +19.8% | -28.8% to +68.4% | 4 of 5 |
| Revenue, full year | after Q3 | with years left out by date | 197 | 43 | 5 | +39.3% | +17.6% to +62.0% | 5 of 5 |
| Revenue, full year | after Q3 | largest 1pct left out | 163 | 43 | 5 | +40.6% | +3.0% to +68.7% | 4 of 5 |
| Operating profit, full year | after Q1 | as registered | 179 | 41 | 5 | +69.5% | +19.1% to +115.9% | 5 of 5 |
| Operating profit, full year | after Q1 | without FY2019 to FY2021 | 74 | 38 | 2 | +66.9% | too few years | 2 of 2 |
| Operating profit, full year | after Q1 | without restated comparatives | 170 | 41 | 5 | +70.3% | +20.5% to +116.2% | 5 of 5 |
| Operating profit, full year | after Q1 | constant set of companies | 115 | 23 | 5 | +72.1% | +6.5% to +137.7% | 5 of 5 |
| Operating profit, full year | after Q1 | largest 1pct left out | 177 | 41 | 5 | +67.8% | +28.2% to +104.5% | 5 of 5 |
| Operating profit, full year | after H1 | as registered | 266 | 42 | 7 | +74.3% | +38.7% to +109.6% | 7 of 7 |
| Operating profit, full year | after H1 | without FY2019 to FY2021 | 154 | 41 | 4 | +70.5% | +47.2% to +93.7% | 4 of 4 |
| Operating profit, full year | after H1 | without restated comparatives | 254 | 42 | 7 | +74.2% | +36.9% to +110.5% | 7 of 7 |
| Operating profit, full year | after H1 | constant set of companies | 196 | 28 | 7 | +74.6% | +31.3% to +117.8% | 7 of 7 |
| Operating profit, full year | after H1 | quarterly reports only | 191 | 42 | 6 | +74.9% | +32.1% to +111.4% | 6 of 6 |
| Operating profit, full year | after H1 | half year reports only | 75 | 40 | 2 | +71.9% | too few years | 2 of 2 |
| Operating profit, full year | after H1 | largest 1pct left out | 263 | 42 | 7 | +72.7% | +47.3% to +98.5% | 7 of 7 |
| Operating profit, full year | after Q3 | as registered | 187 | 41 | 5 | +71.5% | +25.4% to +116.9% | 5 of 5 |
| Operating profit, full year | after Q3 | without FY2019 to FY2021 | 73 | 38 | 2 | +66.2% | too few years | 2 of 2 |
| Operating profit, full year | after Q3 | without restated comparatives | 177 | 41 | 5 | +71.3% | +25.2% to +116.4% | 5 of 5 |
| Operating profit, full year | after Q3 | constant set of companies | 145 | 29 | 5 | +72.7% | +20.0% to +125.5% | 5 of 5 |
| Operating profit, full year | after Q3 | largest 1pct left out | 185 | 41 | 5 | +70.2% | +31.4% to +108.8% | 5 of 5 |

## How much of the narrowing is arithmetic

The same company-years at every point compared. The mechanical rule is addition; what it gains through the year is the months that are no longer a forecast.

| target | set | company-years | point | entry | CRPS | as a share of the start | median width of the 80% range | as a share of the start | inside |
|---|---|---:|---|---|---:|---:|---:|---:|---:|
| Revenue, full year | all four | 155 | start | reported so far + last year's rest | 0.06215 | 100.0% | 0.20721 | 100.0% | 119 of 155 |
| Revenue, full year | all four | 155 | start | carry (the candidate) | 0.06215 | 100.0% | 0.20721 | 100.0% | 119 of 155 |
| Revenue, full year | all four | 155 | after Q1 | reported so far + last year's rest | 0.04418 | 71.1% | 0.15873 | 76.6% | 120 of 155 |
| Revenue, full year | all four | 155 | after Q1 | carry (the candidate) | 0.02889 | 46.5% | 0.05176 | 25.0% | 118 of 155 |
| Revenue, full year | all four | 155 | after H1 | reported so far + last year's rest | 0.02878 | 46.3% | 0.11088 | 53.5% | 117 of 155 |
| Revenue, full year | all four | 155 | after H1 | carry (the candidate) | 0.01572 | 25.3% | 0.04202 | 20.3% | 109 of 155 |
| Revenue, full year | all four | 155 | after Q3 | reported so far + last year's rest | 0.01590 | 25.6% | 0.05600 | 27.0% | 117 of 155 |
| Revenue, full year | all four | 155 | after Q3 | carry (the candidate) | 0.00984 | 15.8% | 0.02837 | 13.7% | 118 of 155 |
| Revenue, full year | start and H1 | 247 | start | reported so far + last year's rest | 0.05610 | 100.0% | 0.20721 | 100.0% | 196 of 247 |
| Revenue, full year | start and H1 | 247 | start | carry (the candidate) | 0.05610 | 100.0% | 0.20721 | 100.0% | 196 of 247 |
| Revenue, full year | start and H1 | 247 | after H1 | reported so far + last year's rest | 0.02688 | 47.9% | 0.10634 | 51.3% | 194 of 247 |
| Revenue, full year | start and H1 | 247 | after H1 | carry (the candidate) | 0.01243 | 22.2% | 0.03777 | 18.2% | 190 of 247 |
| Operating profit, full year | all four | 178 | start | reported so far + last year's rest | 0.02710 | 100.0% | 0.08013 | 100.0% | 133 of 178 |
| Operating profit, full year | all four | 178 | start | carry (the candidate) | 0.02710 | 100.0% | 0.08013 | 100.0% | 133 of 178 |
| Operating profit, full year | all four | 178 | after Q1 | reported so far + last year's rest | 0.02124 | 78.4% | 0.06496 | 81.1% | 130 of 178 |
| Operating profit, full year | all four | 178 | after Q1 | carry (the candidate) | 0.00647 | 23.9% | 0.02855 | 35.6% | 146 of 178 |
| Operating profit, full year | all four | 178 | after H1 | reported so far + last year's rest | 0.01431 | 52.8% | 0.04813 | 60.1% | 133 of 178 |
| Operating profit, full year | all four | 178 | after H1 | carry (the candidate) | 0.00351 | 12.9% | 0.01617 | 20.2% | 147 of 178 |
| Operating profit, full year | all four | 178 | after Q3 | reported so far + last year's rest | 0.00778 | 28.7% | 0.02600 | 32.4% | 129 of 178 |
| Operating profit, full year | all four | 178 | after Q3 | carry (the candidate) | 0.00218 | 8.1% | 0.00910 | 11.4% | 139 of 178 |
| Operating profit, full year | start and H1 | 266 | start | reported so far + last year's rest | 0.02442 | 100.0% | 0.09425 | 100.0% | 207 of 266 |
| Operating profit, full year | start and H1 | 266 | start | carry (the candidate) | 0.02442 | 100.0% | 0.09425 | 100.0% | 207 of 266 |
| Operating profit, full year | start and H1 | 266 | after H1 | reported so far + last year's rest | 0.01298 | 53.2% | 0.05069 | 53.8% | 206 of 266 |
| Operating profit, full year | start and H1 | 266 | after H1 | carry (the candidate) | 0.00334 | 13.7% | 0.01587 | 16.8% | 227 of 266 |

## What became of every information point

**Operating profit, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 414 | 306 | 417 | 324 |
| carry not fitted yet |  | 41 | 36 | 34 |
| forecast made | 392 | 275 | 379 | 262 |
| no forecast:irregular period |  | 1 | 1 |  |
| no forecast:no base year | 1 | 8 | 10 | 41 |
| no forecast:no comparative |  | 1 | 1 | 1 |
| no forecast:no operating income | 21 | 15 | 20 | 14 |
| no forecast:standard changed |  | 6 | 6 | 6 |
| not scored:a range has fewer than 20 past errors | 54 | 35 | 34 | 33 |
| not scored:fiscal year with fewer than 20 cells | 20 | 16 | 5 | 5 |
| outcome:no report | 46 | 4 | 38 | 3 |
| restated comparative | 0 | 9 | 12 | 10 |
| source:summary table | 0 | 1 | 1 | 1 |
| start is no change:round 1 made no forecast | 6 | 4 | 5 | 4 |
| two truths | 0 | 0 | 0 | 0 |
| scored | 272 | 179 | 266 | 187 |

**Revenue, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 414 | 306 | 417 | 324 |
| carry not fitted yet |  | 43 | 38 | 36 |
| forecast made | 413 | 290 | 399 | 276 |
| no forecast:irregular period |  | 1 | 1 |  |
| no forecast:no base year | 1 | 8 | 10 | 41 |
| no forecast:no comparative |  | 1 | 1 | 1 |
| no forecast:standard changed |  | 6 | 6 | 6 |
| not scored:a range has fewer than 20 past errors | 53 | 34 | 32 | 31 |
| not scored:fiscal year with fewer than 20 cells | 20 | 17 | 5 | 5 |
| outcome:excluded asbj29 | 33 | 33 | 33 | 32 |
| outcome:excluded ifrs15 | 6 | 4 | 4 | 4 |
| outcome:no report | 48 | 4 | 40 | 3 |
| restated comparative | 0 | 8 | 11 | 8 |
| source:summary table | 0 | 1 | 1 | 1 |
| start is no change:round 1 made no forecast | 0 | 0 | 0 | 0 |
| two truths | 0 | 0 | 0 | 0 |
| scored | 253 | 155 | 247 | 165 |

## The models against worlds with a known answer (simulation; `python -m nowcast.known`)

| world | put in | found | own 50 / 80 / 90% range held | spread of the 80% figure between repetitions |
|---|---|---|---:|---:|
| carry: as assumed | b 0.6, tau 0.2, sd 0.05 | b 0.6, tau 0.227, sd 0.0509 | 52 / 82 / 92% | 3 points |
| carry: no carry (b = 0) | b 0, tau 0, sd 0.05 | b -0.00336, tau 0.0225, sd 0.0497 | 50 / 80 / 90% | 3 points |
| carry: full carry (b = 1) | b 1, tau 0, sd 0.05 | b 1.01, tau 0.0165, sd 0.0501 | 51 / 82 / 91% | 4 points |
| carry: few rows (60) | b 0.6, tau 0.2, sd 0.05 | b 0.613, tau 0.139, sd 0.05 | 50 / 79 / 89% | 5 points |
| carry WRONG: heavy tails (t3) | b 0.6, tau 0.2, sd 0.05 | b 0.61, tau 0.172, sd 0.0455 | 63 / 86 / 91% | 4 points |
| carry WRONG: a shock every company shares | b 0.6, tau 0.2, sd 0.05 | b 0.571, tau 0.203, sd 0.0657 | 51 / 82 / 91% | 9 points |
| carry WRONG: the rest grows 3% whatever happened | b 0.6, tau 0.2, sd 0.05 | b 0.547, tau 0.18, sd 0.0587 | 50 / 80 / 90% | 3 points |
| carry WRONG: noise grows with the change so far | b 0.6, tau 0.2, sd 0.05 | b 0.618, tau 0.222, sd 0.0939 | 55 / 83 / 90% | 3 points |
| bayes: as assumed | k 1, w 0.06, p 0.04 | k 0.928, w 0.0586, p 0.0417 | 52 / 81 / 90% | 2 points |
| bayes: prior twice too wide (k = 0.5) | k 0.5, w 0.06, p 0.04 | k 0.511, w 0.0583, p 0.0386 | 48 / 80 / 89% | 3 points |
| bayes WRONG: prior centre off by one sd | k 1, w 0.06, p 0.04 | k 1.5, w 0.056, p 0.0421 | 48 / 78 / 90% | 5 points |
| bayes WRONG: heavy tails (t3) | k 1, w 0.06, p 0.04 | k 0.956, w 0.0559, p 0.0402 | 59 / 86 / 92% | 3 points |
| bayes WRONG: a shock in both parts of the year | k 1, w 0.06, p 0.04 | k 1.21, w 0.0639, p 0.0378 | 50 / 79 / 89% | 2 points |
| share: as assumed | tau 0.15, sigma 0.08 | tau 0.144, sigma 0.0803 | 50 / 82 / 91% | 5 points |
| share: one sector level only (tau = 0) | tau 0, sigma 0.08 | tau 0.00586, sigma 0.0788 | 49 / 78 / 88% | 7 points |
| share WRONG: shares drift | tau 0.15, sigma 0.08 | tau 0.181, sigma 0.115 | 42 / 72 / 83% | 5 points |

