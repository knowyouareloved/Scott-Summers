# Nowcast results (SYNTHETIC PANEL: made-up companies, not a finding)

in-year panel `174b1aa161b9` · round 1's forecasts `b1bbf7371d57` · protocol `fad90964f8c1` · added before the first score `24c0b752a78a` · constants `243d3ca41dcf` · panel day 2026-12-01

## The confirmatory tests (`carry` against all five baselines)

| target | point | p (largest of five, by fiscal years) | compared with | every company interval above zero | verdict |
|---|---|---:|---:|---|---|
| Revenue, full year | after H1 | 1.000 | 0.05 | no | **no clear difference** |
| Revenue, full year | after Q1 | 1.000 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Revenue, full year | after Q3 | 1.000 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Operating profit, full year | after H1 | 0.015 | 0.025 | yes | **better** |
| Operating profit, full year | after Q1 | 0.017 | 0.0125 | yes | **no clear difference** |
| Operating profit, full year | after Q3 | 0.018 | (Holm had stopped) | yes | **no clear difference** |

## What ships

| target | point | entry | its 80% range held | fiscal years | range shown |
|---|---|---|---:|---:|---|
| Revenue, full year | start | start-of-year forecast, held | 195 of 253 (77.1%) | 7 | yes |
| Revenue, full year | after Q1 | reported so far + last year's rest | 120 of 155 (77.4%) | 5 | yes |
| Revenue, full year | after H1 | reported so far + last year's rest | 194 of 247 (78.5%) | 7 | yes |
| Revenue, full year | after Q3 | reported so far + last year's rest | 124 of 165 (75.2%) | 5 | yes |
| Operating profit, full year | start | start-of-year forecast, held | 171 of 229 (74.7%) | 6 | yes |
| Operating profit, full year | after Q1 | reported so far + last year's rest | 128 of 174 (73.6%) | 5 | yes |
| Operating profit, full year | after H1 | carry (the candidate) | 223 of 260 (85.8%) | 7 | yes |
| Operating profit, full year | after Q3 | reported so far + last year's rest | 133 of 182 (73.1%) | 5 | yes |

## The carry: how much of the change so far showed again in the rest of the year

| target | point | company-years | all years together | mean of the yearly values | 95% interval over fiscal years | without FY2019 to FY2021 | by fiscal year | the model's last fit (b, standard error, sd between sectors, rows) |
|---|---|---:|---:|---:|---|---:|---|---|
| Revenue, full year | after Q1 | 155 | 0.532 | 0.746 | 0.349 to 1.144 | 0.976 | FY2019: 0.96, FY2020: 0.52, FY2021: 0.30, FY2022: 1.00, FY2023: 0.96 | 0.703, 0.078, 0.20, 232 (6 moved in by the 8-deviation guard; 2024-07-15) |
| Revenue, full year | after H1 | 247 | 0.698 | 0.838 | 0.606 to 1.071 | 0.985 | FY2019: 0.96, FY2020: 0.58, FY2021: 0.38, FY2022: 1.00, FY2023: 0.99, FY2024: 0.99, FY2025: 0.97 | 0.771, 0.076, 0.20, 319 (0 moved in by the 8-deviation guard; 2026-11-16) |
| Revenue, full year | after Q3 | 165 | 0.656 | 0.797 | 0.388 to 1.206 | 1.034 | FY2019: 0.98, FY2020: 0.56, FY2021: 0.34, FY2022: 1.13, FY2023: 0.97 | 0.738, 0.116, 0.30, 232 (0 moved in by the 8-deviation guard; 2024-07-12) |
| Operating profit, full year | after Q1 | 174 | 0.952 | 0.923 | 0.862 to 0.984 | 0.906 | FY2019: 0.89, FY2020: 1.01, FY2021: 0.90, FY2022: 0.90, FY2023: 0.93 | 0.919, 0.060, 0.15, 220 (0 moved in by the 8-deviation guard; 2024-07-15) |
| Operating profit, full year | after H1 | 260 | 0.980 | 0.973 | 0.935 to 1.011 | 0.958 | FY2019: 0.99, FY2020: 1.01, FY2021: 0.95, FY2022: 0.91, FY2023: 0.95, FY2024: 1.03, FY2025: 0.96 | 0.969, 0.015, 0.00, 303 (0 moved in by the 8-deviation guard; 2026-11-16) |
| Operating profit, full year | after Q3 | 182 | 0.993 | 0.971 | 0.929 to 1.012 | 0.966 | FY2019: 0.93, FY2020: 1.02, FY2021: 0.98, FY2022: 0.97, FY2023: 0.95 | 0.966, 0.030, 0.05, 220 (0 moved in by the 8-deviation guard; 2024-07-12) |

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
| share, pooled to sector | 155 | 0.02814 | +36.3% | +54.6% | 0.03197 | 0.22666 | 82 / 124 / 136 (53 / 80 / 88%) | 16 / 15 | 0.08448 | 0 |
| quantile regression | 116 | 0.03578 | +19.8% | +43.0% | 0.03871 | 0.32321 | 54 / 91 / 97 (47 / 78 / 84%) | 11 / 14 | 0.14969 | 0 |
| carry, own range | 155 | 0.02820 | +36.2% | +54.5% | 0.03330 | 0.22033 | 67 / 110 / 117 (43 / 71 / 75%) | 14 / 31 | 0.06299 | 0 |
| prior updated, own range | 155 | 0.03040 | +31.2% | +50.9% | 0.03341 | 0.25458 | 89 / 116 / 122 (57 / 75 / 79%) | 13 / 26 | 0.07115 | 0 |
| pooled share, own range | 155 | 0.02914 | +34.0% | +53.0% | 0.03197 | 0.24656 | 89 / 119 / 128 (57 / 77 / 83%) | 10 / 26 | 0.07210 | 0 |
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
| share, pooled to sector | reported so far + last year's rest | 155 | +0.01604 | +36.3% | +0.01229 to +0.01952 | 0.000 | +0.00788 to +0.02510 | 5 of 5 | 0.00484 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | no change | 155 | +0.03382 | +54.6% | +0.01754 to +0.04802 | 0.004 | +0.02553 to +0.04345 | 5 of 5 | 0.02041 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 155 | +0.00075 | +2.6% | -0.01342 to +0.01964 | 0.629 | -0.00232 to +0.00369 | 2 of 5 | 0.02213 | 0.812 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 116 | +0.00881 | +19.8% | -0.04446 to +0.05316 | 0.795 | +0.00012 to +0.01724 | 3 of 4 | 0.06382 | 0.750 | exploratory: never 'better' |
| quantile regression | no change | 116 | +0.02694 | +43.0% | -0.03398 to +0.08059 | 0.286 | +0.01730 to +0.03669 | 3 of 4 | 0.07490 | 0.250 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 116 | -0.00490 | -15.9% | -0.03074 to +0.01697 | 0.426 | -0.00840 to -0.00151 | 1 of 4 | 0.03119 | 0.625 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 155 | +0.01598 | +36.2% | -0.00272 to +0.03013 | 0.081 | +0.00917 to +0.02395 | 4 of 5 | 0.02199 | 0.125 | exploratory: never 'better' |
| carry, own range | no change | 155 | +0.03376 | +54.5% | +0.00601 to +0.05516 | 0.026 | +0.02595 to +0.04300 | 5 of 5 | 0.03290 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 155 | +0.00069 | +2.4% | -0.00063 to +0.00245 | 0.176 | -0.00001 to +0.00129 | 5 of 5 | 0.00206 | 0.062 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 155 | +0.01378 | +31.2% | -0.01099 to +0.03258 | 0.241 | +0.00585 to +0.02239 | 4 of 5 | 0.02916 | 0.312 | exploratory: never 'better' |
| prior updated, own range | no change | 155 | +0.03156 | +50.9% | -0.00162 to +0.05697 | 0.059 | +0.02331 to +0.04114 | 4 of 5 | 0.03922 | 0.125 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 155 | -0.00152 | -5.3% | -0.00667 to +0.00267 | 0.300 | -0.00318 to +0.00007 | 2 of 5 | 0.00625 | 0.375 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 155 | +0.01504 | +34.0% | +0.00997 to +0.02071 | 0.001 | +0.00734 to +0.02373 | 5 of 5 | 0.00719 | 0.062 | exploratory: never 'better' |
| pooled share, own range | no change | 155 | +0.03282 | +53.0% | +0.01894 to +0.04550 | 0.003 | +0.02486 to +0.04227 | 5 of 5 | 0.01778 | 0.062 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 155 | -0.00026 | -0.9% | -0.01647 to +0.02156 | 0.729 | -0.00284 to +0.00238 | 2 of 5 | 0.02547 | 0.812 | exploratory: never 'better' |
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
| reported so far ÷ usual share | 247 | 0.01097 | +59.2% | +80.5% | 0.01283 | 0.08150 | 128 / 189 / 221 (52 / 77 / 89%) | 24 / 34 | 0.03080 | 0 |
| carry (the candidate) | 247 | 0.01243 | +53.8% | +77.9% | 0.01512 | 0.09714 | 115 / 190 / 220 (47 / 77 / 89%) | 29 / 28 | 0.03777 | 0 |
| start-of-year prior, updated | 247 | 0.01281 | +52.3% | +77.2% | 0.01483 | 0.10146 | 107 / 182 / 218 (43 / 74 / 88%) | 33 / 32 | 0.03735 | 0 |
| share, pooled to sector | 247 | 0.01149 | +57.2% | +79.6% | 0.01297 | 0.09922 | 143 / 227 / 237 (58 / 92 / 96%) | 8 / 12 | 0.05509 | 0 |
| quantile regression | 207 | 0.01568 | +42.5% | +72.8% | 0.01759 | 0.13754 | 108 / 177 / 189 (52 / 86 / 91%) | 17 / 13 | 0.05013 | 0 |
| carry, own range | 247 | 0.01232 | +54.2% | +78.1% | 0.01512 | 0.09051 | 146 / 196 / 214 (59 / 79 / 87%) | 15 / 36 | 0.04254 | 0 |
| prior updated, own range | 247 | 0.01332 | +50.4% | +76.3% | 0.01483 | 0.10592 | 170 / 211 / 219 (69 / 85 / 89%) | 16 / 20 | 0.06692 | 0 |
| pooled share, own range | 247 | 0.01171 | +56.4% | +79.2% | 0.01297 | 0.09582 | 172 / 220 / 227 (70 / 89 / 92%) | 6 / 21 | 0.05691 | 0 |
| quantile regression, own range | 247 | 0.01365 | +49.2% | +75.7% | 0.01629 | 0.10730 | 114 / 183 / 204 (46 / 74 / 83%) | 19 / 45 | 0.03012 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 247 | +0.04380 | +77.9% | +0.02160 to +0.06338 | 0.003 | +0.03532 to +0.05334 | 7 of 7 | 0.02863 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 247 | +0.04237 | +77.3% | +0.01910 to +0.06289 | 0.004 | +0.03456 to +0.05066 | 7 of 7 | 0.03000 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 247 | +0.01445 | +53.8% | +0.00717 to +0.01947 | 0.002 | +0.01031 to +0.01936 | 6 of 7 | 0.00843 | 0.031 | confirmatory |
| carry (the candidate) | change so far carried | 247 | +0.00126 | +9.2% | -0.00363 to +0.00807 | 0.388 | +0.00017 to +0.00249 | 2 of 7 | 0.00801 | 0.516 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 247 | -0.00146 | -13.3% | -0.00831 to +0.00340 | 0.345 | -0.00285 to -0.00012 | 1 of 7 | 0.00802 | 0.453 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 247 | +0.01407 | +52.3% | +0.00492 to +0.02035 | 0.007 | +0.00983 to +0.01912 | 6 of 7 | 0.01057 | 0.031 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 247 | +0.04342 | +77.2% | +0.02059 to +0.06302 | 0.003 | +0.03505 to +0.05292 | 7 of 7 | 0.02906 | 0.016 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 247 | -0.00038 | -3.1% | -0.00241 to +0.00104 | 0.369 | -0.00102 to +0.00028 | 3 of 7 | 0.00236 | 0.516 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 247 | +0.01538 | +57.2% | +0.01368 to +0.01660 | 0.000 | +0.01079 to +0.02060 | 7 of 7 | 0.00201 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | no change | 247 | +0.04474 | +79.6% | +0.02536 to +0.06326 | 0.001 | +0.03637 to +0.05436 | 7 of 7 | 0.02597 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 247 | +0.00094 | +7.5% | -0.00328 to +0.00693 | 0.416 | -0.00035 to +0.00230 | 5 of 7 | 0.00700 | 0.531 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 207 | +0.01159 | +42.5% | -0.00322 to +0.02203 | 0.114 | +0.00705 to +0.01642 | 5 of 6 | 0.01714 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 207 | +0.04199 | +72.8% | +0.01206 to +0.06817 | 0.014 | +0.03410 to +0.05081 | 6 of 6 | 0.03809 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 207 | -0.00222 | -16.5% | -0.00883 to +0.00241 | 0.202 | -0.00356 to -0.00105 | 1 of 6 | 0.00763 | 0.062 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 247 | +0.01456 | +54.2% | +0.00766 to +0.01941 | 0.001 | +0.01044 to +0.01935 | 7 of 7 | 0.00805 | 0.016 | exploratory: never 'better' |
| carry, own range | no change | 247 | +0.04391 | +78.1% | +0.02160 to +0.06382 | 0.003 | +0.03542 to +0.05338 | 7 of 7 | 0.02893 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 247 | +0.00011 | +0.9% | -0.00043 to +0.00087 | 0.442 | -0.00013 to +0.00035 | 4 of 7 | 0.00089 | 0.438 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 247 | +0.01356 | +50.4% | +0.00586 to +0.01894 | 0.004 | +0.00933 to +0.01857 | 6 of 7 | 0.00896 | 0.031 | exploratory: never 'better' |
| prior updated, own range | no change | 247 | +0.04291 | +76.3% | +0.02028 to +0.06286 | 0.003 | +0.03453 to +0.05247 | 7 of 7 | 0.02917 | 0.016 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 247 | -0.00089 | -7.1% | -0.00172 to -0.00012 | 0.030 | -0.00149 to -0.00028 | 1 of 7 | 0.00109 | 0.047 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 247 | +0.01516 | +56.4% | +0.01307 to +0.01693 | 0.000 | +0.01067 to +0.02029 | 7 of 7 | 0.00264 | 0.016 | exploratory: never 'better' |
| pooled share, own range | no change | 247 | +0.04452 | +79.2% | +0.02583 to +0.06252 | 0.001 | +0.03610 to +0.05403 | 7 of 7 | 0.02514 | 0.016 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 247 | +0.00072 | +5.8% | -0.00378 to +0.00714 | 0.480 | -0.00046 to +0.00201 | 4 of 7 | 0.00748 | 0.578 | exploratory: never 'better' |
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
| pooled share, own range | 165 | 0.00731 | +54.5% | +88.3% | 0.00833 | 0.05902 | 105 / 143 / 146 (64 / 87 / 88%) | 5 / 17 | 0.02750 | 0 |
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
| share, pooled to sector | no change | 165 | +0.05473 | +87.4% | +0.01559 to +0.09048 | 0.017 | +0.04411 to +0.06723 | 5 of 5 | 0.05014 | 0.062 | exploratory: never 'better' |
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
| pooled share, own range | reported so far + last year's rest | 165 | +0.00877 | +54.5% | +0.00632 to +0.01143 | 0.001 | +0.00570 to +0.01230 | 5 of 5 | 0.00342 | 0.062 | exploratory: never 'better' |
| pooled share, own range | no change | 165 | +0.05530 | +88.3% | +0.01755 to +0.08971 | 0.015 | +0.04477 to +0.06767 | 5 of 5 | 0.04831 | 0.062 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 165 | +0.00217 | +22.9% | -0.00276 to +0.00880 | 0.220 | +0.00103 to +0.00347 | 4 of 5 | 0.00773 | 0.250 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 165 | +0.00560 | +34.8% | -0.00370 to +0.01261 | 0.204 | +0.00262 to +0.00895 | 4 of 5 | 0.01091 | 0.188 | exploratory: never 'better' |
| quantile regression, own range | no change | 165 | +0.05213 | +83.3% | +0.01061 to +0.08781 | 0.024 | +0.04173 to +0.06423 | 5 of 5 | 0.05168 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 165 | -0.00100 | -10.6% | -0.00459 to +0.00180 | 0.292 | -0.00175 to -0.00031 | 2 of 5 | 0.00428 | 0.438 | exploratory: never 'better' |

## Operating profit, full year, start: 229 forecasts, 42 companies, 6 fiscal years (FY2020: 37, FY2021: 39, FY2022: 37, FY2023: 37, FY2024: 39, FY2025: 40); by kind of report: half_year 75, quarterly 154

| entry | forecasts | CRPS | skill vs no change | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 229 | 0.02607 | +0.0% | +0.0% | 0.03260 | 0.17938 | 112 / 175 / 200 (49 / 76 / 87%) | 28 / 26 | 0.10107 | 0 |
| start-of-year forecast, held | 229 | 0.02775 | -6.5% | -6.5% | 0.03410 | 0.19584 | 114 / 171 / 197 (50 / 75 / 86%) | 30 / 28 | 0.10209 | 0 |
| start-of-year prior, updated | 229 | 0.02439 | +6.4% | +6.4% | 0.03020 | 0.16667 | 115 / 179 / 195 (50 / 78 / 85%) | 24 / 26 | 0.09254 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| start-of-year prior, updated | no change | 229 | +0.00168 | +6.4% | -0.00064 to +0.00397 | 0.123 | +0.00066 to +0.00279 | 5 of 6 | 0.00313 | 0.062 | exploratory: never 'better' |

## Operating profit, full year, after Q1: 174 forecasts, 41 companies, 5 fiscal years (FY2019: 26, FY2020: 36, FY2021: 39, FY2022: 36, FY2023: 37); by kind of report: quarterly 174

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 174 | 0.02736 | -27.4% | +0.0% | 0.03397 | 0.18895 | 68 / 128 / 147 (39 / 74 / 84%) | 26 / 20 | 0.10068 | 0 |
| start-of-year forecast, held | 174 | 0.02883 | -34.3% | -5.4% | 0.03515 | 0.20588 | 71 / 125 / 149 (41 / 72 / 86%) | 28 / 21 | 0.10068 | 0 |
| reported so far + last year's rest | 174 | 0.02147 | +0.0% | +21.5% | 0.02648 | 0.14951 | 68 / 128 / 147 (39 / 74 / 84%) | 23 / 23 | 0.07938 | 0 |
| change so far carried | 174 | 0.01394 | +35.1% | +49.0% | 0.01721 | 0.10174 | 91 / 129 / 154 (52 / 74 / 89%) | 21 / 24 | 0.05022 | 42 |
| reported so far ÷ usual share | 174 | 0.01422 | +33.8% | +48.0% | 0.01708 | 0.10577 | 86 / 131 / 152 (49 / 75 / 87%) | 22 / 21 | 0.04997 | 75 |
| carry (the candidate) | 174 | 0.00655 | +69.5% | +76.1% | 0.00852 | 0.04038 | 94 / 143 / 158 (54 / 82 / 91%) | 17 / 14 | 0.02855 | 0 |
| start-of-year prior, updated | 103 | 0.00636 | +64.6% | +72.2% | 0.00764 | 0.04674 | 68 / 93 / 100 (66 / 90 / 97%) | 1 / 9 | 0.04258 | 0 |
| quantile regression | 139 | 0.00677 | +70.1% | +76.6% | 0.00848 | 0.04397 | 80 / 118 / 126 (58 / 85 / 91%) | 3 / 18 | 0.03263 | 0 |
| carry, own range | 174 | 0.00642 | +70.1% | +76.5% | 0.00852 | 0.03960 | 80 / 130 / 152 (46 / 75 / 87%) | 27 / 17 | 0.02413 | 0 |
| prior updated, own range | 147 | 0.00718 | +68.4% | +75.2% | 0.00931 | 0.04731 | 75 / 118 / 127 (51 / 80 / 86%) | 18 / 11 | 0.02727 | 0 |
| quantile regression, own range | 174 | 0.00643 | +70.1% | +76.5% | 0.00864 | 0.04012 | 79 / 133 / 144 (45 / 76 / 83%) | 22 / 19 | 0.02302 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 174 | +0.02082 | +76.1% | +0.00657 to +0.03405 | 0.015 | +0.01558 to +0.02668 | 5 of 5 | 0.01840 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 174 | +0.02229 | +77.3% | +0.00712 to +0.03615 | 0.014 | +0.01675 to +0.02838 | 5 of 5 | 0.01943 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 174 | +0.01493 | +69.5% | +0.00432 to +0.02476 | 0.017 | +0.01104 to +0.01926 | 5 of 5 | 0.01368 | 0.062 | confirmatory |
| carry (the candidate) | change so far carried | 174 | +0.00740 | +53.1% | +0.00250 to +0.01176 | 0.013 | +0.00525 to +0.00987 | 5 of 5 | 0.00620 | 0.062 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 174 | +0.00767 | +54.0% | +0.00297 to +0.01183 | 0.010 | +0.00495 to +0.01073 | 5 of 5 | 0.00593 | 0.062 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 103 | +0.01160 | +64.6% | too few years |  | +0.00858 to +0.01492 | 3 of 3 |  | 0.250 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 103 | +0.01655 | +72.2% | too few years |  | +0.01250 to +0.02094 | 3 of 3 |  | 0.250 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 103 | -0.00062 | -10.7% | too few years |  | -0.00096 to -0.00025 | 0 of 3 |  | 0.250 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 139 | +0.01590 | +70.1% | +0.00030 to +0.03368 | 0.048 | +0.01090 to +0.02176 | 4 of 4 | 0.02182 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 139 | +0.02214 | +76.6% | +0.00136 to +0.04579 | 0.043 | +0.01552 to +0.03004 | 4 of 4 | 0.02905 | 0.125 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 139 | -0.00034 | -5.3% | -0.00181 to +0.00124 | 0.598 | -0.00100 to +0.00039 | 3 of 4 | 0.00199 | 1.000 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 174 | +0.01505 | +70.1% | +0.00480 to +0.02458 | 0.015 | +0.01116 to +0.01930 | 5 of 5 | 0.01324 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 174 | +0.02094 | +76.5% | +0.00704 to +0.03387 | 0.013 | +0.01573 to +0.02671 | 5 of 5 | 0.01796 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 174 | +0.00012 | +1.9% | -0.00027 to +0.00057 | 0.374 | -0.00001 to +0.00024 | 4 of 5 | 0.00056 | 0.438 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 147 | +0.01556 | +68.4% | +0.00391 to +0.02740 | 0.024 | +0.01112 to +0.02047 | 4 of 4 | 0.01536 | 0.125 | exploratory: never 'better' |
| prior updated, own range | no change | 147 | +0.02182 | +75.2% | +0.00554 to +0.03841 | 0.024 | +0.01584 to +0.02867 | 4 of 4 | 0.02149 | 0.125 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 147 | -0.00050 | -7.5% | -0.00221 to +0.00116 | 0.396 | -0.00103 to -0.00005 | 2 of 4 | 0.00221 | 0.500 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 174 | +0.01505 | +70.1% | +0.00494 to +0.02445 | 0.014 | +0.01106 to +0.01952 | 5 of 5 | 0.01306 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | no change | 174 | +0.02094 | +76.5% | +0.00717 to +0.03375 | 0.013 | +0.01558 to +0.02700 | 5 of 5 | 0.01779 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 174 | +0.00012 | +1.8% | -0.00043 to +0.00074 | 0.500 | -0.00023 to +0.00050 | 3 of 5 | 0.00078 | 0.562 | exploratory: never 'better' |

## Operating profit, full year, after H1: 260 forecasts, 42 companies, 7 fiscal years (FY2019: 33, FY2020: 36, FY2021: 39, FY2022: 36, FY2023: 37, FY2024: 39, FY2025: 40); by kind of report: half_year 75, quarterly 185

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 260 | 0.02465 | -89.3% | +0.0% | 0.03086 | 0.17075 | 124 / 200 / 226 (48 / 77 / 87%) | 33 / 27 | 0.09560 | 0 |
| start-of-year forecast, held | 260 | 0.02614 | -100.7% | -6.0% | 0.03224 | 0.18540 | 122 / 196 / 230 (47 / 75 / 88%) | 35 / 29 | 0.09828 | 0 |
| reported so far + last year's rest | 260 | 0.01302 | +0.0% | +47.2% | 0.01625 | 0.09075 | 134 / 198 / 224 (52 / 76 / 86%) | 29 / 33 | 0.05090 | 0 |
| change so far carried | 260 | 0.00716 | +45.0% | +71.0% | 0.00878 | 0.05254 | 134 / 217 / 235 (52 / 83 / 90%) | 11 / 32 | 0.02443 | 43 |
| reported so far ÷ usual share | 260 | 0.00725 | +44.4% | +70.6% | 0.00866 | 0.05487 | 134 / 211 / 234 (52 / 81 / 90%) | 21 / 28 | 0.02671 | 88 |
| carry (the candidate) | 260 | 0.00336 | +74.2% | +86.4% | 0.00458 | 0.02012 | 147 / 223 / 245 (57 / 86 / 94%) | 20 / 17 | 0.01587 | 0 |
| start-of-year prior, updated | 188 | 0.00331 | +71.7% | +84.9% | 0.00440 | 0.02030 | 112 / 166 / 177 (60 / 88 / 94%) | 6 / 16 | 0.01674 | 0 |
| quantile regression | 224 | 0.00342 | +74.8% | +86.7% | 0.00467 | 0.02005 | 132 / 186 / 210 (59 / 83 / 94%) | 18 / 20 | 0.01585 | 0 |
| carry, own range | 260 | 0.00333 | +74.5% | +86.5% | 0.00458 | 0.01930 | 130 / 211 / 238 (50 / 81 / 92%) | 28 / 21 | 0.01510 | 0 |
| prior updated, own range | 227 | 0.00337 | +75.1% | +86.9% | 0.00459 | 0.01973 | 123 / 186 / 216 (54 / 82 / 95%) | 25 / 16 | 0.01591 | 0 |
| quantile regression, own range | 260 | 0.00344 | +73.6% | +86.0% | 0.00470 | 0.02072 | 131 / 196 / 237 (50 / 75 / 91%) | 31 / 33 | 0.01416 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 260 | +0.02129 | +86.4% | +0.01153 to +0.03108 | 0.002 | +0.01702 to +0.02601 | 7 of 7 | 0.01339 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 260 | +0.02278 | +87.1% | +0.01246 to +0.03297 | 0.002 | +0.01810 to +0.02783 | 7 of 7 | 0.01405 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 260 | +0.00966 | +74.2% | +0.00501 to +0.01431 | 0.002 | +0.00754 to +0.01199 | 7 of 7 | 0.00637 | 0.016 | confirmatory |
| carry (the candidate) | change so far carried | 260 | +0.00380 | +53.1% | +0.00104 to +0.00649 | 0.015 | +0.00255 to +0.00521 | 7 of 7 | 0.00373 | 0.016 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 260 | +0.00389 | +53.6% | +0.00145 to +0.00627 | 0.008 | +0.00224 to +0.00571 | 7 of 7 | 0.00331 | 0.016 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 188 | +0.00836 | +71.7% | +0.00472 to +0.01211 | 0.003 | +0.00661 to +0.01027 | 5 of 5 | 0.00495 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 188 | +0.01860 | +84.9% | +0.01111 to +0.02633 | 0.002 | +0.01514 to +0.02231 | 5 of 5 | 0.01019 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 188 | -0.00004 | -1.3% | -0.00015 to +0.00006 | 0.300 | -0.00009 to +0.00000 | 1 of 5 | 0.00014 | 0.312 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 224 | +0.01012 | +74.8% | +0.00452 to +0.01616 | 0.006 | +0.00780 to +0.01269 | 6 of 6 | 0.00791 | 0.031 | exploratory: never 'better' |
| quantile regression | no change | 224 | +0.02233 | +86.7% | +0.01049 to +0.03512 | 0.005 | +0.01751 to +0.02762 | 6 of 6 | 0.01672 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 224 | -0.00009 | -2.7% | -0.00021 to +0.00003 | 0.105 | -0.00017 to -0.00000 | 2 of 6 | 0.00016 | 0.125 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 260 | +0.00970 | +74.5% | +0.00509 to +0.01431 | 0.002 | +0.00757 to +0.01201 | 7 of 7 | 0.00632 | 0.016 | exploratory: never 'better' |
| carry, own range | no change | 260 | +0.02133 | +86.5% | +0.01160 to +0.03107 | 0.002 | +0.01705 to +0.02604 | 7 of 7 | 0.01334 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 260 | +0.00003 | +1.0% | -0.00002 to +0.00009 | 0.200 | +0.00000 to +0.00006 | 5 of 7 | 0.00008 | 0.219 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 227 | +0.01014 | +75.1% | +0.00484 to +0.01558 | 0.005 | +0.00783 to +0.01269 | 6 of 6 | 0.00729 | 0.031 | exploratory: never 'better' |
| prior updated, own range | no change | 227 | +0.02233 | +86.9% | +0.01106 to +0.03392 | 0.004 | +0.01754 to +0.02760 | 6 of 6 | 0.01552 | 0.031 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 227 | -0.00003 | -0.8% | -0.00020 to +0.00014 | 0.646 | -0.00011 to +0.00006 | 3 of 6 | 0.00023 | 0.719 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 260 | +0.00958 | +73.6% | +0.00509 to +0.01407 | 0.002 | +0.00746 to +0.01189 | 7 of 7 | 0.00615 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | no change | 260 | +0.02121 | +86.0% | +0.01161 to +0.03083 | 0.002 | +0.01695 to +0.02597 | 7 of 7 | 0.01317 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 260 | -0.00008 | -2.4% | -0.00026 to +0.00009 | 0.295 | -0.00015 to -0.00001 | 3 of 7 | 0.00024 | 0.312 | exploratory: never 'better' |

## Operating profit, full year, after Q3: 182 forecasts, 41 companies, 5 fiscal years (FY2019: 35, FY2020: 36, FY2021: 39, FY2022: 35, FY2023: 37); by kind of report: quarterly 182

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 182 | 0.02696 | -249.6% | +0.0% | 0.03345 | 0.18739 | 73 / 135 / 155 (40 / 74 / 85%) | 26 / 21 | 0.10068 | 0 |
| start-of-year forecast, held | 182 | 0.02826 | -266.5% | -4.8% | 0.03445 | 0.20296 | 74 / 132 / 157 (41 / 73 / 86%) | 28 / 22 | 0.10068 | 0 |
| reported so far + last year's rest | 182 | 0.00771 | +0.0% | +71.4% | 0.00954 | 0.05466 | 79 / 133 / 150 (43 / 73 / 82%) | 22 / 27 | 0.02926 | 0 |
| change so far carried | 182 | 0.00550 | +28.7% | +79.6% | 0.00673 | 0.03987 | 91 / 137 / 160 (50 / 75 / 88%) | 21 / 24 | 0.01907 | 36 |
| reported so far ÷ usual share | 182 | 0.00481 | +37.6% | +82.1% | 0.00582 | 0.03558 | 82 / 132 / 157 (45 / 73 / 86%) | 21 / 29 | 0.01447 | 58 |
| carry (the candidate) | 182 | 0.00217 | +71.8% | +91.9% | 0.00293 | 0.01274 | 94 / 145 / 162 (52 / 80 / 89%) | 16 / 21 | 0.00915 | 0 |
| start-of-year prior, updated | 146 | 0.00242 | +70.9% | +91.7% | 0.00326 | 0.01498 | 76 / 114 / 139 (52 / 78 / 95%) | 17 / 15 | 0.01010 | 0 |
| quantile regression | 146 | 0.00237 | +71.4% | +91.9% | 0.00319 | 0.01372 | 80 / 122 / 139 (55 / 84 / 95%) | 14 / 10 | 0.01039 | 0 |
| carry, own range | 182 | 0.00216 | +72.0% | +92.0% | 0.00293 | 0.01276 | 91 / 146 / 166 (50 / 80 / 91%) | 21 / 15 | 0.00964 | 0 |
| prior updated, own range | 174 | 0.00232 | +70.5% | +91.6% | 0.00313 | 0.01420 | 92 / 141 / 158 (53 / 81 / 91%) | 22 / 11 | 0.01008 | 0 |
| quantile regression, own range | 182 | 0.00225 | +70.9% | +91.7% | 0.00307 | 0.01344 | 80 / 137 / 161 (44 / 75 / 88%) | 26 / 19 | 0.00865 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 182 | +0.02478 | +91.9% | +0.00968 to +0.03970 | 0.010 | +0.01909 to +0.03108 | 5 of 5 | 0.02010 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 182 | +0.02609 | +92.3% | +0.00973 to +0.04209 | 0.011 | +0.02018 to +0.03251 | 5 of 5 | 0.02167 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 182 | +0.00554 | +71.8% | +0.00191 to +0.00911 | 0.013 | +0.00412 to +0.00710 | 5 of 5 | 0.00482 | 0.062 | confirmatory |
| carry (the candidate) | change so far carried | 182 | +0.00332 | +60.4% | +0.00103 to +0.00556 | 0.016 | +0.00219 to +0.00459 | 5 of 5 | 0.00303 | 0.062 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 182 | +0.00264 | +54.8% | +0.00075 to +0.00448 | 0.018 | +0.00143 to +0.00394 | 5 of 5 | 0.00249 | 0.062 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 146 | +0.00589 | +70.9% | +0.00172 to +0.01009 | 0.021 | +0.00429 to +0.00766 | 4 of 4 | 0.00548 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 146 | +0.02682 | +91.7% | +0.00772 to +0.04614 | 0.021 | +0.02001 to +0.03464 | 4 of 4 | 0.02511 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 146 | -0.00020 | -9.2% | -0.00075 to +0.00033 | 0.304 | -0.00034 to -0.00008 | 0 of 4 | 0.00070 | 0.125 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 146 | +0.00594 | +71.4% | +0.00162 to +0.01029 | 0.022 | +0.00433 to +0.00775 | 4 of 4 | 0.00567 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 146 | +0.02687 | +91.9% | +0.00759 to +0.04637 | 0.021 | +0.02001 to +0.03472 | 4 of 4 | 0.02535 | 0.125 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 146 | -0.00015 | -7.0% | -0.00045 to +0.00014 | 0.189 | -0.00024 to -0.00008 | 1 of 4 | 0.00039 | 0.250 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 182 | +0.00556 | +72.0% | +0.00193 to +0.00913 | 0.013 | +0.00415 to +0.00710 | 5 of 5 | 0.00482 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 182 | +0.02480 | +92.0% | +0.00969 to +0.03972 | 0.010 | +0.01911 to +0.03110 | 5 of 5 | 0.02010 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 182 | +0.00002 | +0.8% | -0.00001 to +0.00004 | 0.103 | -0.00001 to +0.00004 | 4 of 5 | 0.00003 | 0.188 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 174 | +0.00554 | +70.5% | +0.00217 to +0.00864 | 0.010 | +0.00416 to +0.00703 | 5 of 5 | 0.00433 | 0.062 | exploratory: never 'better' |
| prior updated, own range | no change | 174 | +0.02516 | +91.6% | +0.01007 to +0.03919 | 0.009 | +0.01946 to +0.03138 | 5 of 5 | 0.01950 | 0.062 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 174 | -0.00014 | -6.5% | -0.00054 to +0.00027 | 0.403 | -0.00028 to -0.00003 | 2 of 5 | 0.00054 | 0.750 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 182 | +0.00546 | +70.9% | +0.00202 to +0.00885 | 0.011 | +0.00409 to +0.00698 | 5 of 5 | 0.00457 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | no change | 182 | +0.02471 | +91.7% | +0.00980 to +0.03943 | 0.010 | +0.01903 to +0.03094 | 5 of 5 | 0.01984 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 182 | -0.00007 | -3.4% | -0.00028 to +0.00013 | 0.381 | -0.00013 to -0.00002 | 2 of 5 | 0.00028 | 0.438 | exploratory: never 'better' |

## Other readings of `carry` against the mechanical rule (never a verdict)

| target | point | reading | forecasts | companies | fiscal years | CRPS saved, as a share | interval over fiscal years | years won |
|---|---|---|---:|---:|---:|---:|---|---:|
| Revenue, full year | after Q1 | as registered | 155 | 43 | 5 | +34.6% | -11.7% to +69.6% | 4 of 5 |
| Revenue, full year | after Q1 | without FY2019 to FY2021 | 67 | 40 | 2 | +59.0% | too few years | 2 of 2 |
| Revenue, full year | after Q1 | without restated comparatives | 147 | 43 | 5 | +37.3% | -8.8% to +72.1% | 4 of 5 |
| Revenue, full year | after Q1 | constant set of companies | 20 | 4 | 5 | +6.1% | -76.1% to +88.4% | 4 of 5 |
| Revenue, full year | after Q1 | with years left out by date | 187 | 43 | 5 | +31.9% | -2.6% to +68.0% | 4 of 5 |
| Revenue, full year | after Q1 | largest 1pct left out | 153 | 43 | 5 | +33.7% | -12.6% to +69.4% | 4 of 5 |
| Revenue, full year | after H1 | as registered | 247 | 44 | 7 | +53.8% | +26.7% to +72.4% | 6 of 7 |
| Revenue, full year | after H1 | without FY2019 to FY2021 | 151 | 43 | 4 | +64.9% | +54.1% to +74.3% | 4 of 4 |
| Revenue, full year | after H1 | without restated comparatives | 236 | 44 | 7 | +55.9% | +30.8% to +73.0% | 7 of 7 |
| Revenue, full year | after H1 | constant set of companies | 42 | 6 | 7 | +35.7% | -7.0% to +78.3% | 6 of 7 |
| Revenue, full year | after H1 | quarterly reports only | 168 | 44 | 6 | +48.3% | +18.4% to +79.6% | 5 of 6 |
| Revenue, full year | after H1 | half year reports only | 79 | 42 | 2 | +70.2% | too few years | 2 of 2 |
| Revenue, full year | after H1 | with years left out by date | 279 | 44 | 7 | +51.2% | +32.5% to +70.5% | 7 of 7 |
| Revenue, full year | after H1 | largest 1pct left out | 244 | 44 | 7 | +51.6% | +26.7% to +68.5% | 6 of 7 |
| Revenue, full year | after Q3 | as registered | 165 | 43 | 5 | +41.1% | +4.1% to +68.7% | 4 of 5 |
| Revenue, full year | after Q3 | without FY2019 to FY2021 | 67 | 40 | 2 | +51.0% | too few years | 2 of 2 |
| Revenue, full year | after Q3 | without restated comparatives | 157 | 43 | 5 | +46.4% | +14.1% to +70.1% | 5 of 5 |
| Revenue, full year | after Q3 | constant set of companies | 30 | 6 | 5 | +19.8% | -28.8% to +68.4% | 4 of 5 |
| Revenue, full year | after Q3 | with years left out by date | 196 | 43 | 5 | +40.0% | +19.6% to +61.1% | 5 of 5 |
| Revenue, full year | after Q3 | largest 1pct left out | 163 | 43 | 5 | +40.6% | +3.0% to +68.7% | 4 of 5 |
| Operating profit, full year | after Q1 | as registered | 174 | 41 | 5 | +69.5% | +20.1% to +115.3% | 5 of 5 |
| Operating profit, full year | after Q1 | without FY2019 to FY2021 | 73 | 38 | 2 | +66.5% | too few years | 2 of 2 |
| Operating profit, full year | after Q1 | without restated comparatives | 165 | 41 | 5 | +70.3% | +21.8% to +115.3% | 5 of 5 |
| Operating profit, full year | after Q1 | constant set of companies | 110 | 22 | 5 | +72.9% | +6.6% to +139.2% | 5 of 5 |
| Operating profit, full year | after Q1 | largest 1pct left out | 172 | 41 | 5 | +67.8% | +29.8% to +103.2% | 5 of 5 |
| Operating profit, full year | after H1 | as registered | 260 | 42 | 7 | +74.2% | +38.5% to +109.9% | 7 of 7 |
| Operating profit, full year | after H1 | without FY2019 to FY2021 | 152 | 41 | 4 | +70.2% | +47.0% to +93.5% | 4 of 4 |
| Operating profit, full year | after H1 | without restated comparatives | 248 | 42 | 7 | +74.1% | +36.8% to +110.8% | 7 of 7 |
| Operating profit, full year | after H1 | constant set of companies | 189 | 27 | 7 | +75.1% | +31.2% to +119.1% | 7 of 7 |
| Operating profit, full year | after H1 | quarterly reports only | 185 | 41 | 6 | +74.9% | +28.4% to +110.7% | 6 of 6 |
| Operating profit, full year | after H1 | half year reports only | 75 | 40 | 2 | +71.8% | too few years | 2 of 2 |
| Operating profit, full year | after H1 | largest 1pct left out | 257 | 42 | 7 | +72.6% | +47.7% to +98.1% | 7 of 7 |
| Operating profit, full year | after Q3 | as registered | 182 | 41 | 5 | +71.8% | +24.7% to +118.2% | 5 of 5 |
| Operating profit, full year | after Q3 | without FY2019 to FY2021 | 72 | 38 | 2 | +65.9% | too few years | 2 of 2 |
| Operating profit, full year | after Q3 | without restated comparatives | 172 | 41 | 5 | +71.7% | +24.7% to +117.5% | 5 of 5 |
| Operating profit, full year | after Q3 | constant set of companies | 140 | 28 | 5 | +73.2% | +19.2% to +127.2% | 5 of 5 |
| Operating profit, full year | after Q3 | largest 1pct left out | 180 | 41 | 5 | +70.4% | +31.4% to +109.4% | 5 of 5 |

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
| Operating profit, full year | all four | 147 | start | reported so far + last year's rest | 0.02927 | 100.0% | 0.10260 | 100.0% | 107 of 147 |
| Operating profit, full year | all four | 147 | start | carry (the candidate) | 0.02927 | 100.0% | 0.10260 | 100.0% | 107 of 147 |
| Operating profit, full year | all four | 147 | after Q1 | reported so far + last year's rest | 0.02292 | 78.3% | 0.07938 | 77.4% | 108 of 147 |
| Operating profit, full year | all four | 147 | after Q1 | carry (the candidate) | 0.00666 | 22.8% | 0.03022 | 29.5% | 121 of 147 |
| Operating profit, full year | all four | 147 | after H1 | reported so far + last year's rest | 0.01531 | 52.3% | 0.05295 | 51.6% | 108 of 147 |
| Operating profit, full year | all four | 147 | after H1 | carry (the candidate) | 0.00357 | 12.2% | 0.01610 | 15.7% | 119 of 147 |
| Operating profit, full year | all four | 147 | after Q3 | reported so far + last year's rest | 0.00835 | 28.5% | 0.02926 | 28.5% | 108 of 147 |
| Operating profit, full year | all four | 147 | after Q3 | carry (the candidate) | 0.00221 | 7.6% | 0.00907 | 8.8% | 115 of 147 |
| Operating profit, full year | start and H1 | 227 | start | reported so far + last year's rest | 0.02561 | 100.0% | 0.10107 | 100.0% | 174 of 227 |
| Operating profit, full year | start and H1 | 227 | start | carry (the candidate) | 0.02561 | 100.0% | 0.10107 | 100.0% | 174 of 227 |
| Operating profit, full year | start and H1 | 227 | after H1 | reported so far + last year's rest | 0.01351 | 52.8% | 0.05090 | 50.4% | 174 of 227 |
| Operating profit, full year | start and H1 | 227 | after H1 | carry (the candidate) | 0.00334 | 13.0% | 0.01587 | 15.7% | 191 of 227 |

## What became of every information point

**Operating profit, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 414 | 306 | 417 | 324 |
| carry not fitted yet |  | 5 | 0 | 0 |
| forecast made | 346 | 230 | 334 | 217 |
| no forecast:irregular period |  | 2 | 2 | 1 |
| no forecast:no base year | 1 | 8 | 10 | 41 |
| no forecast:no comparative |  | 1 | 1 | 1 |
| no forecast:short history | 67 | 59 | 64 | 58 |
| no forecast:standard changed |  | 6 | 6 | 6 |
| not scored:too few past errors or thin year | 72 | 48 | 37 | 33 |
| outcome:no report | 44 | 3 | 37 | 2 |
| outcome:not comparable | 1 |  |  |  |
| restated comparative | 0 | 9 | 12 | 10 |
| source:summary table | 0 | 0 | 0 | 0 |
| two truths | 0 | 0 | 0 | 0 |
| scored | 229 | 174 | 260 | 182 |

**Revenue, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 414 | 306 | 417 | 324 |
| carry not fitted yet |  | 43 | 38 | 36 |
| forecast made | 412 | 289 | 398 | 275 |
| no forecast:irregular period |  | 2 | 2 | 1 |
| no forecast:no base year | 2 | 8 | 10 | 41 |
| no forecast:no comparative |  | 1 | 1 | 1 |
| no forecast:standard changed |  | 6 | 6 | 6 |
| not scored:too few past errors or thin year | 73 | 51 | 37 | 36 |
| outcome:excluded asbj29 | 32 | 32 | 32 | 31 |
| outcome:excluded ifrs15 | 6 | 4 | 4 | 4 |
| outcome:no report | 47 | 4 | 40 | 3 |
| outcome:not comparable | 1 |  |  |  |
| restated comparative | 0 | 8 | 11 | 8 |
| source:summary table | 0 | 1 | 1 | 1 |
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

