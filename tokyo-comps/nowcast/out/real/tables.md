# Nowcast results

in-year panel `946b719cf824` · round 1's forecasts `8aa9b32fd0ae` · protocol `fad90964f8c1` · added before the first score `4c17d2c58480` · constants `243d3ca41dcf` · panel day 2026-12-25

## The confirmatory tests (`carry` against all five baselines)

| target | point | p (largest of five, by fiscal years) | compared with | every company interval above zero | verdict |
|---|---|---:|---:|---|---|
| Revenue, full year | after H1 | 1.000 | (Holm had stopped) | no | **no clear difference** |
| Revenue, full year | after Q1 | 0.784 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Revenue, full year | after Q3 | 1.000 |  | no | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Operating profit, full year | after H1 | 0.345 | 0.025 | yes | **no clear difference** |
| Operating profit, full year | after Q1 | 0.021 |  | yes | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |
| Operating profit, full year | after Q3 | 0.227 |  | yes | **no verdict: not kept at the half-year point, so this point is reported with intervals only** |

## What ships

| target | point | entry | its 80% range held | fiscal years | range shown |
|---|---|---|---:|---:|---|
| Revenue, full year | start | start-of-year forecast, held | 633 of 914 (69.3%) | 8 | no |
| Revenue, full year | after Q1 | reported so far + last year's rest | 355 of 588 (60.4%) | 6 | no |
| Revenue, full year | after H1 | reported so far + last year's rest | 618 of 825 (74.9%) | 7 | yes |
| Revenue, full year | after Q3 | reported so far + last year's rest | 386 of 566 (68.2%) | 5 | no |
| Operating profit, full year | start | start-of-year forecast, held | 646 of 931 (69.4%) | 8 | no |
| Operating profit, full year | after Q1 | reported so far + last year's rest | 413 of 629 (65.7%) | 6 | no |
| Operating profit, full year | after H1 | reported so far + last year's rest | 614 of 843 (72.8%) | 7 | yes |
| Operating profit, full year | after Q3 | reported so far + last year's rest | 421 of 600 (70.2%) | 5 | yes |

## The carry: how much of the change so far showed again in the rest of the year

| target | point | company-years | all years together | mean of the yearly values | 95% interval over fiscal years | without FY2019 to FY2021 | by fiscal year | the model's last fit (b, standard error, sd between sectors, rows) | exploratory: slope with an intercept, and the intercept |
|---|---|---:|---:|---:|---|---:|---|---|---|
| Revenue, full year | after Q1 | 588 | 0.428 | 0.514 | 0.356 to 0.671 | 0.598 | FY2019: 0.54, FY2020: 0.33, FY2021: 0.49, FY2022: 0.77, FY2023: 0.41, FY2024: 0.54 | 0.555, 0.044, 0.15, 775 (23 moved in by the 8-deviation guard; 2024-07-16) | 0.412, +0.0322 |
| Revenue, full year | after H1 | 825 | 0.550 | 0.582 | 0.472 to 0.692 | 0.680 | FY2019: 0.46, FY2020: 0.45, FY2021: 0.49, FY2022: 0.73, FY2023: 0.56, FY2024: 0.67, FY2025: 0.71 | 0.633, 0.043, 0.15, 1046 (17 moved in by the 8-deviation guard; 2026-12-11) | 0.519, +0.0249 |
| Revenue, full year | after Q3 | 566 | 0.638 | 0.635 | 0.401 to 0.869 | 0.781 | FY2019: 0.54, FY2020: 0.66, FY2021: 0.37, FY2022: 0.75, FY2023: 0.85 | 0.684, 0.047, 0.15, 776 (12 moved in by the 8-deviation guard; 2024-07-16) | 0.614, +0.0212 |
| Operating profit, full year | after Q1 | 629 | 0.345 | 0.389 | 0.310 to 0.468 | 0.366 | FY2019: 0.43, FY2020: 0.45, FY2021: 0.27, FY2022: 0.39, FY2023: 0.33, FY2024: 0.47 | 0.310, 0.057, 0.20, 698 (36 moved in by the 8-deviation guard; 2024-07-16) | 0.339, +0.0049 |
| Operating profit, full year | after H1 | 843 | 0.458 | 0.456 | 0.305 to 0.608 | 0.357 | FY2019: 0.71, FY2020: 0.53, FY2021: 0.58, FY2022: 0.43, FY2023: 0.25, FY2024: 0.41, FY2025: 0.28 | 0.350, 0.085, 0.30, 955 (46 moved in by the 8-deviation guard; 2026-12-11) | 0.446, +0.0063 |
| Operating profit, full year | after Q3 | 600 | 0.396 | 0.403 | 0.263 to 0.544 | 0.377 | FY2019: 0.41, FY2020: 0.29, FY2021: 0.58, FY2022: 0.41, FY2023: 0.33 | 0.354, 0.128, 0.45, 699 (34 moved in by the 8-deviation guard; 2024-07-16) | 0.381, +0.0108 |

## Revenue, full year, start: 914 forecasts, 136 companies, 8 fiscal years (FY2018: 72, FY2019: 131, FY2020: 131, FY2021: 81, FY2022: 102, FY2023: 132, FY2024: 133, FY2025: 132); by kind of report: half_year 250, quarterly 664

| entry | forecasts | CRPS | skill vs no change | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 914 | 0.07898 | +0.0% | +0.0% | 0.10549 | 0.59839 | 434 / 642 / 764 (47 / 70 / 84%) | 159 / 113 | 0.26405 | 0 |
| start-of-year forecast, held | 914 | 0.08268 | -4.7% | -4.7% | 0.10459 | 0.64076 | 424 / 633 / 755 (46 / 69 / 83%) | 177 / 104 | 0.28210 | 4 |
| start-of-year prior, updated | 910 | 0.07967 | -1.0% | -1.0% | 0.09349 | 0.60737 | 420 / 660 / 771 (46 / 73 / 85%) | 124 / 126 | 0.26879 | 0 |
| prior updated, own range | 910 | 0.07633 | +3.3% | +3.3% | 0.09349 | 0.54467 | 567 / 750 / 806 (62 / 82 / 89%) | 86 / 74 | 0.25903 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| start-of-year prior, updated | no change | 910 | -0.00076 | -1.0% | -0.00713 to +0.00497 | 0.686 | -0.00271 to +0.00151 | 4 of 8 | 0.00834 | 0.711 | exploratory: never 'better' |
| prior updated, own range | no change | 910 | +0.00258 | +3.3% | -0.00154 to +0.00731 | 0.167 | +0.00028 to +0.00503 | 4 of 8 | 0.00610 | 0.188 | exploratory: never 'better' |

## Revenue, full year, after Q1: 588 forecasts, 134 companies, 6 fiscal years (FY2019: 102, FY2020: 129, FY2021: 80, FY2022: 101, FY2023: 132, FY2024: 44); by kind of report: half_year 30, quarterly 558

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 588 | 0.09455 | -34.4% | +0.0% | 0.12324 | 0.71337 | 212 / 353 / 434 (36 / 60 / 74%) | 139 / 96 | 0.25497 | 0 |
| start-of-year forecast, held | 588 | 0.09978 | -41.9% | -5.5% | 0.12187 | 0.77142 | 198 / 347 / 420 (34 / 59 / 71%) | 154 / 87 | 0.28597 | 2 |
| reported so far + last year's rest | 588 | 0.07033 | +0.0% | +25.6% | 0.09159 | 0.52494 | 226 / 355 / 455 (38 / 60 / 77%) | 138 / 95 | 0.18257 | 0 |
| change so far carried | 588 | 0.07665 | -9.0% | +18.9% | 0.08728 | 0.62988 | 231 / 397 / 471 (39 / 68 / 80%) | 93 / 98 | 0.20789 | 0 |
| reported so far ÷ usual share | 588 | 0.06120 | +13.0% | +35.3% | 0.07082 | 0.48809 | 234 / 429 / 500 (40 / 73 / 85%) | 78 / 81 | 0.17557 | 0 |
| carry (the candidate) | 588 | 0.05812 | +17.4% | +38.5% | 0.06963 | 0.43804 | 263 / 429 / 500 (45 / 73 / 85%) | 62 / 97 | 0.18917 | 0 |
| start-of-year prior, updated | 586 | 0.05402 | +23.3% | +43.0% | 0.06453 | 0.40302 | 249 / 415 / 486 (42 / 71 / 83%) | 85 / 86 | 0.15432 | 0 |
| share, pooled to sector | 588 | 0.06084 | +13.5% | +35.6% | 0.07076 | 0.48503 | 230 / 407 / 485 (39 / 69 / 82%) | 96 / 85 | 0.17640 | 0 |
| quantile regression | 588 | 0.05234 | +25.6% | +44.6% | 0.06170 | 0.38702 | 239 / 415 / 493 (41 / 71 / 84%) | 75 / 98 | 0.15330 | 0 |
| carry, own range | 588 | 0.05684 | +19.2% | +39.9% | 0.06963 | 0.41026 | 315 / 437 / 486 (54 / 74 / 83%) | 56 / 95 | 0.18178 | 0 |
| prior updated, own range | 586 | 0.05328 | +24.4% | +43.8% | 0.06453 | 0.38732 | 327 / 451 / 486 (56 / 77 / 83%) | 80 / 55 | 0.19493 | 0 |
| pooled share, own range | 588 | 0.06226 | +11.5% | +34.1% | 0.07076 | 0.48890 | 411 / 498 / 523 (70 / 85 / 89%) | 29 / 61 | 0.29882 | 0 |
| quantile regression, own range | 588 | 0.05034 | +28.4% | +46.8% | 0.06170 | 0.34544 | 270 / 409 / 473 (46 / 70 / 80%) | 86 / 93 | 0.12917 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 588 | +0.03643 | +38.5% | +0.01897 to +0.05277 | 0.003 | +0.02692 to +0.04770 | 6 of 6 | 0.02295 | 0.031 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 588 | +0.04166 | +41.8% | +0.02807 to +0.05407 | 0.000 | +0.03141 to +0.05357 | 6 of 6 | 0.01765 | 0.031 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 588 | +0.01222 | +17.4% | +0.00141 to +0.02427 | 0.034 | +0.00460 to +0.02079 | 6 of 6 | 0.01551 | 0.031 | confirmatory |
| carry (the candidate) | change so far carried | 588 | +0.01853 | +24.2% | -0.00328 to +0.03817 | 0.083 | +0.01303 to +0.02481 | 5 of 6 | 0.02814 | 0.094 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 588 | +0.00308 | +5.0% | -0.01528 to +0.01916 | 0.784 | -0.00132 to +0.00805 | 3 of 6 | 0.02338 | 0.781 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 586 | +0.01645 | +23.3% | +0.00095 to +0.02984 | 0.041 | +0.01000 to +0.02353 | 6 of 6 | 0.01961 | 0.031 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 586 | +0.04072 | +43.0% | +0.01341 to +0.06354 | 0.011 | +0.03185 to +0.05101 | 6 of 6 | 0.03403 | 0.031 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 586 | +0.00423 | +7.3% | -0.00938 to +0.01449 | 0.606 | +0.00028 to +0.00825 | 2 of 6 | 0.01621 | 0.875 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 588 | +0.00949 | +13.5% | -0.01264 to +0.03501 | 0.281 | +0.00097 to +0.01748 | 5 of 6 | 0.03235 | 0.312 | exploratory: never 'better' |
| share, pooled to sector | no change | 588 | +0.03371 | +35.6% | +0.01129 to +0.05714 | 0.012 | +0.02441 to +0.04371 | 6 of 6 | 0.03113 | 0.031 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 588 | -0.00272 | -4.7% | -0.01742 to +0.01411 | 0.798 | -0.00742 to +0.00151 | 3 of 6 | 0.02140 | 0.844 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 588 | +0.01799 | +25.6% | +0.00499 to +0.02911 | 0.015 | +0.01095 to +0.02555 | 6 of 6 | 0.01638 | 0.031 | exploratory: never 'better' |
| quantile regression | no change | 588 | +0.04221 | +44.6% | +0.01704 to +0.06312 | 0.007 | +0.03261 to +0.05309 | 6 of 6 | 0.03128 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 588 | +0.00578 | +9.9% | -0.00815 to +0.01657 | 0.421 | +0.00273 to +0.00917 | 5 of 6 | 0.01678 | 0.531 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 588 | +0.01349 | +19.2% | +0.00334 to +0.02385 | 0.019 | +0.00597 to +0.02202 | 6 of 6 | 0.01392 | 0.031 | exploratory: never 'better' |
| carry, own range | no change | 588 | +0.03771 | +39.9% | +0.01818 to +0.05506 | 0.004 | +0.02831 to +0.04885 | 6 of 6 | 0.02504 | 0.031 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 588 | +0.00128 | +2.2% | -0.00289 to +0.00440 | 0.618 | +0.00068 to +0.00191 | 3 of 6 | 0.00495 | 0.562 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 586 | +0.01719 | +24.4% | -0.00081 to +0.03250 | 0.058 | +0.01106 to +0.02411 | 6 of 6 | 0.02261 | 0.031 | exploratory: never 'better' |
| prior updated, own range | no change | 586 | +0.04146 | +43.8% | +0.01147 to +0.06638 | 0.015 | +0.03270 to +0.05164 | 6 of 6 | 0.03728 | 0.031 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 586 | +0.00496 | +8.5% | -0.01047 to +0.01648 | 0.591 | +0.00103 to +0.00904 | 2 of 6 | 0.01829 | 0.781 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 588 | +0.00807 | +11.5% | -0.01203 to +0.02984 | 0.324 | -0.00017 to +0.01576 | 4 of 6 | 0.02842 | 0.344 | exploratory: never 'better' |
| pooled share, own range | no change | 588 | +0.03229 | +34.1% | +0.00983 to +0.05404 | 0.014 | +0.02307 to +0.04220 | 6 of 6 | 0.03001 | 0.031 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 588 | -0.00414 | -7.1% | -0.01633 to +0.00847 | 0.452 | -0.00847 to -0.00003 | 3 of 6 | 0.01684 | 0.500 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 588 | +0.01999 | +28.4% | +0.00698 to +0.03149 | 0.010 | +0.01355 to +0.02689 | 6 of 6 | 0.01664 | 0.031 | exploratory: never 'better' |
| quantile regression, own range | no change | 588 | +0.04421 | +46.8% | +0.01815 to +0.06637 | 0.006 | +0.03515 to +0.05468 | 6 of 6 | 0.03273 | 0.031 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 588 | +0.00778 | +13.4% | -0.00585 to +0.01864 | 0.237 | +0.00434 to +0.01170 | 5 of 6 | 0.01663 | 0.125 | exploratory: never 'better' |

## Revenue, full year, after H1: 825 forecasts, 136 companies, 7 fiscal years (FY2019: 121, FY2020: 129, FY2021: 80, FY2022: 101, FY2023: 132, FY2024: 130, FY2025: 132); by kind of report: half_year 248, quarterly 577

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 825 | 0.08099 | -98.7% | +0.0% | 0.10856 | 0.60207 | 370 / 571 / 666 (45 / 69 / 81%) | 148 / 106 | 0.25829 | 0 |
| start-of-year forecast, held | 825 | 0.08478 | -108.0% | -4.7% | 0.10758 | 0.64165 | 357 / 573 / 656 (43 / 69 / 80%) | 157 / 95 | 0.28597 | 2 |
| reported so far + last year's rest | 825 | 0.04077 | +0.0% | +49.7% | 0.05483 | 0.29411 | 388 / 618 / 689 (47 / 75 / 84%) | 117 / 90 | 0.13131 | 0 |
| change so far carried | 825 | 0.03757 | +7.8% | +53.6% | 0.04400 | 0.29965 | 361 / 602 / 690 (44 / 73 / 84%) | 106 / 117 | 0.13314 | 0 |
| reported so far ÷ usual share | 825 | 0.03122 | +23.4% | +61.5% | 0.03739 | 0.23409 | 361 / 632 / 713 (44 / 77 / 86%) | 90 / 103 | 0.11142 | 0 |
| carry (the candidate) | 825 | 0.03095 | +24.1% | +61.8% | 0.03760 | 0.23917 | 400 / 651 / 728 (48 / 79 / 88%) | 72 / 102 | 0.12369 | 0 |
| start-of-year prior, updated | 823 | 0.03053 | +25.2% | +62.4% | 0.03650 | 0.23251 | 391 / 647 / 733 (48 / 79 / 89%) | 84 / 92 | 0.11608 | 0 |
| share, pooled to sector | 825 | 0.02992 | +26.6% | +63.1% | 0.03603 | 0.22245 | 391 / 639 / 715 (47 / 77 / 87%) | 101 / 85 | 0.11074 | 0 |
| quantile regression | 825 | 0.03154 | +22.6% | +61.1% | 0.03710 | 0.24287 | 408 / 645 / 727 (49 / 78 / 88%) | 79 / 101 | 0.12488 | 0 |
| carry, own range | 825 | 0.03097 | +24.0% | +61.8% | 0.03760 | 0.22386 | 541 / 676 / 722 (66 / 82 / 88%) | 62 / 87 | 0.13272 | 0 |
| prior updated, own range | 823 | 0.03058 | +25.0% | +62.3% | 0.03650 | 0.22241 | 561 / 693 / 740 (68 / 84 / 90%) | 68 / 62 | 0.14002 | 0 |
| pooled share, own range | 825 | 0.03072 | +24.6% | +62.1% | 0.03603 | 0.22936 | 559 / 696 / 733 (68 / 84 / 89%) | 56 / 73 | 0.15445 | 0 |
| quantile regression, own range | 825 | 0.02892 | +29.1% | +64.3% | 0.03710 | 0.20487 | 412 / 644 / 723 (50 / 78 / 88%) | 89 / 92 | 0.08728 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 825 | +0.05004 | +61.8% | +0.02538 to +0.07826 | 0.003 | +0.04230 to +0.05836 | 7 of 7 | 0.03623 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 825 | +0.05384 | +63.5% | +0.03210 to +0.07896 | 0.001 | +0.04572 to +0.06280 | 7 of 7 | 0.03211 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 825 | +0.00982 | +24.1% | +0.00457 to +0.01596 | 0.005 | +0.00637 to +0.01328 | 7 of 7 | 0.00781 | 0.016 | confirmatory |
| carry (the candidate) | change so far carried | 825 | +0.00662 | +17.6% | -0.00097 to +0.01387 | 0.078 | +0.00484 to +0.00859 | 7 of 7 | 0.01017 | 0.016 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 825 | +0.00027 | +0.9% | -0.00673 to +0.00572 | 0.849 | -0.00181 to +0.00265 | 4 of 7 | 0.00853 | 0.781 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 823 | +0.01027 | +25.2% | +0.00500 to +0.01656 | 0.004 | +0.00700 to +0.01360 | 7 of 7 | 0.00792 | 0.016 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 823 | +0.05056 | +62.4% | +0.02462 to +0.08023 | 0.004 | +0.04309 to +0.05875 | 7 of 7 | 0.03809 | 0.016 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 823 | +0.00042 | +1.4% | -0.00158 to +0.00256 | 0.583 | -0.00026 to +0.00110 | 2 of 7 | 0.00283 | 0.625 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 825 | +0.01085 | +26.6% | +0.00296 to +0.02101 | 0.018 | +0.00793 to +0.01367 | 7 of 7 | 0.01237 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | no change | 825 | +0.05107 | +63.1% | +0.02692 to +0.08015 | 0.003 | +0.04417 to +0.05895 | 7 of 7 | 0.03647 | 0.016 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 825 | +0.00103 | +3.3% | -0.00408 to +0.00752 | 0.496 | -0.00070 to +0.00274 | 3 of 7 | 0.00795 | 0.500 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 825 | +0.00923 | +22.6% | +0.00248 to +0.01735 | 0.017 | +0.00588 to +0.01256 | 7 of 7 | 0.01018 | 0.016 | exploratory: never 'better' |
| quantile regression | no change | 825 | +0.04945 | +61.1% | +0.02556 to +0.07739 | 0.003 | +0.04180 to +0.05758 | 7 of 7 | 0.03551 | 0.016 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 825 | -0.00059 | -1.9% | -0.00336 to +0.00266 | 0.786 | -0.00128 to +0.00011 | 4 of 7 | 0.00413 | 0.828 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 825 | +0.00980 | +24.0% | +0.00382 to +0.01670 | 0.008 | +0.00636 to +0.01322 | 7 of 7 | 0.00883 | 0.016 | exploratory: never 'better' |
| carry, own range | no change | 825 | +0.05002 | +61.8% | +0.02365 to +0.07998 | 0.004 | +0.04237 to +0.05854 | 7 of 7 | 0.03859 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 825 | -0.00002 | -0.1% | -0.00227 to +0.00227 | 0.998 | -0.00038 to +0.00034 | 2 of 7 | 0.00311 | 1.000 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 823 | +0.01022 | +25.0% | +0.00322 to +0.01837 | 0.013 | +0.00697 to +0.01346 | 7 of 7 | 0.01038 | 0.016 | exploratory: never 'better' |
| prior updated, own range | no change | 823 | +0.05051 | +62.3% | +0.02255 to +0.08232 | 0.005 | +0.04298 to +0.05877 | 7 of 7 | 0.04095 | 0.016 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 823 | +0.00037 | +1.2% | -0.00338 to +0.00438 | 0.762 | -0.00038 to +0.00114 | 3 of 7 | 0.00532 | 0.859 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 825 | +0.01005 | +24.6% | +0.00268 to +0.01952 | 0.018 | +0.00703 to +0.01303 | 7 of 7 | 0.01154 | 0.016 | exploratory: never 'better' |
| pooled share, own range | no change | 825 | +0.05027 | +62.1% | +0.02476 to +0.08056 | 0.004 | +0.04327 to +0.05825 | 7 of 7 | 0.03823 | 0.016 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 825 | +0.00023 | +0.7% | -0.00356 to +0.00524 | 0.657 | -0.00151 to +0.00202 | 3 of 7 | 0.00603 | 0.703 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 825 | +0.01184 | +29.1% | +0.00523 to +0.01959 | 0.006 | +0.00877 to +0.01495 | 7 of 7 | 0.00984 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | no change | 825 | +0.05207 | +64.3% | +0.02521 to +0.08272 | 0.004 | +0.04439 to +0.06049 | 7 of 7 | 0.03940 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 825 | +0.00202 | +6.5% | -0.00048 to +0.00477 | 0.093 | +0.00115 to +0.00299 | 6 of 7 | 0.00360 | 0.094 | exploratory: never 'better' |

## Revenue, full year, after Q3: 566 forecasts, 134 companies, 5 fiscal years (FY2019: 124, FY2020: 129, FY2021: 80, FY2022: 101, FY2023: 132); by kind of report: quarterly 566

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 566 | 0.09510 | -277.7% | +0.0% | 0.12234 | 0.71261 | 201 / 333 / 423 (36 / 59 / 75%) | 142 / 91 | 0.25250 | 0 |
| start-of-year forecast, held | 566 | 0.09992 | -296.8% | -5.1% | 0.12091 | 0.75995 | 186 / 336 / 415 (33 / 59 / 73%) | 148 / 82 | 0.28494 | 2 |
| reported so far + last year's rest | 566 | 0.02518 | +0.0% | +73.5% | 0.03272 | 0.18569 | 201 / 386 / 455 (36 / 68 / 80%) | 96 / 84 | 0.07762 | 0 |
| change so far carried | 566 | 0.02087 | +17.1% | +78.1% | 0.02460 | 0.15990 | 221 / 396 / 465 (39 / 70 / 82%) | 73 / 97 | 0.06960 | 0 |
| reported so far ÷ usual share | 566 | 0.01808 | +28.2% | +81.0% | 0.02159 | 0.13364 | 238 / 395 / 480 (42 / 70 / 85%) | 63 / 108 | 0.05704 | 0 |
| carry (the candidate) | 566 | 0.01893 | +24.8% | +80.1% | 0.02261 | 0.14067 | 256 / 421 / 484 (45 / 74 / 86%) | 54 / 91 | 0.06628 | 0 |
| start-of-year prior, updated | 564 | 0.01936 | +23.2% | +79.7% | 0.02281 | 0.14427 | 272 / 422 / 495 (48 / 75 / 88%) | 61 / 81 | 0.07359 | 0 |
| share, pooled to sector | 566 | 0.01775 | +29.5% | +81.3% | 0.02124 | 0.13035 | 230 / 407 / 487 (41 / 72 / 86%) | 62 / 97 | 0.05716 | 0 |
| quantile regression | 566 | 0.02107 | +16.3% | +77.8% | 0.02450 | 0.16635 | 250 / 417 / 479 (44 / 74 / 85%) | 66 / 83 | 0.07662 | 0 |
| carry, own range | 566 | 0.01869 | +25.8% | +80.4% | 0.02261 | 0.13408 | 340 / 439 / 479 (60 / 78 / 85%) | 54 / 73 | 0.06931 | 0 |
| prior updated, own range | 564 | 0.01910 | +24.2% | +80.0% | 0.02281 | 0.13781 | 348 / 447 / 487 (62 / 79 / 86%) | 59 / 58 | 0.07493 | 0 |
| pooled share, own range | 566 | 0.01763 | +30.0% | +81.5% | 0.02124 | 0.12546 | 387 / 494 / 524 (68 / 87 / 93%) | 35 / 37 | 0.08667 | 0 |
| quantile regression, own range | 566 | 0.01946 | +22.7% | +79.5% | 0.02450 | 0.14222 | 263 / 420 / 489 (46 / 74 / 86%) | 65 / 81 | 0.05291 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 566 | +0.07617 | +80.1% | +0.03278 to +0.12237 | 0.009 | +0.06488 to +0.08868 | 5 of 5 | 0.05998 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 566 | +0.08099 | +81.1% | +0.04598 to +0.11815 | 0.003 | +0.06869 to +0.09455 | 5 of 5 | 0.04832 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 566 | +0.00625 | +24.8% | +0.00096 to +0.01133 | 0.030 | +0.00400 to +0.00853 | 5 of 5 | 0.00694 | 0.062 | confirmatory |
| carry (the candidate) | change so far carried | 566 | +0.00194 | +9.3% | -0.00217 to +0.00579 | 0.275 | +0.00110 to +0.00278 | 2 of 5 | 0.00533 | 0.500 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 566 | -0.00085 | -4.7% | -0.00409 to +0.00191 | 0.370 | -0.00218 to +0.00060 | 2 of 5 | 0.00401 | 0.438 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 564 | +0.00585 | +23.2% | +0.00200 to +0.00981 | 0.014 | +0.00382 to +0.00791 | 5 of 5 | 0.00523 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 564 | +0.07594 | +79.7% | +0.03417 to +0.12079 | 0.008 | +0.06485 to +0.08858 | 5 of 5 | 0.05799 | 0.062 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 564 | -0.00041 | -2.2% | -0.00274 to +0.00223 | 0.792 | -0.00091 to +0.00008 | 3 of 5 | 0.00333 | 0.875 | exploratory: never 'better' |
| share, pooled to sector | reported so far + last year's rest | 566 | +0.00743 | +29.5% | +0.00403 to +0.01112 | 0.004 | +0.00516 to +0.00972 | 5 of 5 | 0.00474 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | no change | 566 | +0.07735 | +81.3% | +0.03493 to +0.12309 | 0.008 | +0.06609 to +0.09028 | 5 of 5 | 0.05902 | 0.062 | exploratory: never 'better' |
| share, pooled to sector | carry (the candidate) | 566 | +0.00118 | +6.2% | -0.00161 to +0.00448 | 0.262 | -0.00008 to +0.00255 | 3 of 5 | 0.00408 | 0.438 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 566 | +0.00411 | +16.3% | -0.00133 to +0.01023 | 0.099 | +0.00220 to +0.00594 | 4 of 5 | 0.00774 | 0.125 | exploratory: never 'better' |
| quantile regression | no change | 566 | +0.07403 | +77.8% | +0.03514 to +0.11662 | 0.007 | +0.06324 to +0.08631 | 5 of 5 | 0.05455 | 0.062 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 566 | -0.00214 | -11.3% | -0.00852 to +0.00512 | 0.528 | -0.00313 to -0.00113 | 3 of 5 | 0.00913 | 0.750 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 566 | +0.00649 | +25.8% | +0.00036 to +0.01218 | 0.042 | +0.00435 to +0.00871 | 5 of 5 | 0.00791 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 566 | +0.07642 | +80.4% | +0.03205 to +0.12334 | 0.009 | +0.06507 to +0.08895 | 5 of 5 | 0.06112 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 566 | +0.00024 | +1.3% | -0.00167 to +0.00192 | 0.858 | +0.00001 to +0.00048 | 2 of 5 | 0.00241 | 0.938 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 564 | +0.00611 | +24.2% | +0.00134 to +0.01071 | 0.023 | +0.00412 to +0.00816 | 5 of 5 | 0.00627 | 0.062 | exploratory: never 'better' |
| prior updated, own range | no change | 564 | +0.07620 | +80.0% | +0.03265 to +0.12257 | 0.009 | +0.06508 to +0.08874 | 5 of 5 | 0.06020 | 0.062 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 564 | -0.00015 | -0.8% | -0.00085 to +0.00059 | 0.641 | -0.00065 to +0.00035 | 2 of 5 | 0.00096 | 0.625 | exploratory: never 'better' |
| pooled share, own range | reported so far + last year's rest | 566 | +0.00755 | +30.0% | +0.00227 to +0.01290 | 0.017 | +0.00534 to +0.00979 | 5 of 5 | 0.00711 | 0.062 | exploratory: never 'better' |
| pooled share, own range | no change | 566 | +0.07747 | +81.5% | +0.03285 to +0.12518 | 0.009 | +0.06596 to +0.09060 | 5 of 5 | 0.06181 | 0.062 | exploratory: never 'better' |
| pooled share, own range | carry (the candidate) | 566 | +0.00130 | +6.8% | -0.00182 to +0.00471 | 0.287 | +0.00013 to +0.00259 | 3 of 5 | 0.00437 | 0.375 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 566 | +0.00572 | +22.7% | +0.00186 to +0.01002 | 0.016 | +0.00393 to +0.00755 | 5 of 5 | 0.00546 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | no change | 566 | +0.07564 | +79.5% | +0.03456 to +0.12018 | 0.007 | +0.06449 to +0.08828 | 5 of 5 | 0.05732 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 566 | -0.00053 | -2.8% | -0.00424 to +0.00383 | 0.895 | -0.00141 to +0.00050 | 3 of 5 | 0.00540 | 0.875 | exploratory: never 'better' |

## Operating profit, full year, start: 931 forecasts, 128 companies, 8 fiscal years (FY2018: 70, FY2019: 114, FY2020: 123, FY2021: 125, FY2022: 124, FY2023: 124, FY2024: 126, FY2025: 125); by kind of report: half_year 236, quarterly 695

| entry | forecasts | CRPS | skill vs no change | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 931 | 0.03484 | +0.0% | +0.0% | 0.04018 | 0.28676 | 389 / 659 / 765 (42 / 71 / 82%) | 138 / 134 | 0.08847 | 0 |
| start-of-year forecast, held | 931 | 0.03608 | -3.6% | -3.6% | 0.04152 | 0.29662 | 381 / 646 / 762 (41 / 69 / 82%) | 139 / 146 | 0.08856 | 51 |
| start-of-year prior, updated | 799 | 0.03663 | +3.0% | +3.0% | 0.04206 | 0.29793 | 289 / 578 / 678 (36 / 72 / 85%) | 87 / 134 | 0.11839 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| start-of-year prior, updated | no change | 799 | +0.00112 | +3.0% | -0.00237 to +0.00453 | 0.473 | -0.00019 to +0.00248 | 5 of 7 | 0.00473 | 0.594 | exploratory: never 'better' |

## Operating profit, full year, after Q1: 629 forecasts, 126 companies, 6 fiscal years (FY2019: 93, FY2020: 122, FY2021: 124, FY2022: 123, FY2023: 124, FY2024: 43); by kind of report: half_year 29, quarterly 600

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 629 | 0.04061 | -33.9% | +0.0% | 0.04718 | 0.33146 | 216 / 408 / 504 (34 / 65 / 80%) | 109 / 112 | 0.08444 | 0 |
| start-of-year forecast, held | 629 | 0.04160 | -37.2% | -2.4% | 0.04817 | 0.33924 | 213 / 400 / 503 (34 / 64 / 80%) | 107 / 122 | 0.08470 | 31 |
| reported so far + last year's rest | 629 | 0.03032 | +0.0% | +25.3% | 0.03546 | 0.24357 | 220 / 413 / 514 (35 / 66 / 82%) | 103 / 113 | 0.06519 | 0 |
| change so far carried | 629 | 0.03416 | -12.7% | +15.9% | 0.03998 | 0.26608 | 222 / 423 / 516 (35 / 67 / 82%) | 92 / 114 | 0.07855 | 129 |
| reported so far ÷ usual share | 629 | 0.03042 | -0.3% | +25.1% | 0.03623 | 0.23394 | 241 / 442 / 525 (38 / 70 / 83%) | 77 / 110 | 0.07503 | 247 |
| carry (the candidate) | 629 | 0.02480 | +18.2% | +38.9% | 0.02915 | 0.19080 | 235 / 440 / 523 (37 / 70 / 83%) | 80 / 109 | 0.06319 | 0 |
| start-of-year prior, updated | 500 | 0.03561 | -8.6% | +20.0% | 0.04105 | 0.28242 | 214 / 376 / 425 (43 / 75 / 85%) | 71 / 53 | 0.11868 | 0 |
| quantile regression | 629 | 0.02590 | +14.6% | +36.2% | 0.03008 | 0.20158 | 234 / 433 / 518 (37 / 69 / 82%) | 63 / 133 | 0.07235 | 0 |
| carry, own range | 629 | 0.02409 | +20.6% | +40.7% | 0.02915 | 0.17726 | 322 / 458 / 500 (51 / 73 / 79%) | 84 / 87 | 0.06531 | 0 |
| prior updated, own range | 598 | 0.03357 | -7.2% | +19.5% | 0.03902 | 0.26232 | 316 / 436 / 465 (53 / 73 / 78%) | 109 / 53 | 0.09677 | 0 |
| quantile regression, own range | 629 | 0.02398 | +20.9% | +41.0% | 0.03008 | 0.16963 | 283 / 433 / 506 (45 / 69 / 80%) | 97 / 99 | 0.04561 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 629 | +0.01582 | +38.9% | +0.00406 to +0.02412 | 0.015 | +0.01102 to +0.02138 | 6 of 6 | 0.01362 | 0.031 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 629 | +0.01680 | +40.4% | +0.00668 to +0.02444 | 0.006 | +0.01159 to +0.02266 | 6 of 6 | 0.01205 | 0.031 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 629 | +0.00553 | +18.2% | +0.00117 to +0.00842 | 0.019 | +0.00259 to +0.00865 | 6 of 6 | 0.00492 | 0.031 | confirmatory |
| carry (the candidate) | change so far carried | 629 | +0.00937 | +27.4% | +0.00204 to +0.01481 | 0.019 | +0.00647 to +0.01269 | 6 of 6 | 0.00867 | 0.031 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 629 | +0.00563 | +18.5% | +0.00116 to +0.00904 | 0.021 | +0.00344 to +0.00805 | 6 of 6 | 0.00535 | 0.031 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 500 | -0.00281 | -8.6% | -0.01994 to +0.01727 | 0.851 | -0.00864 to +0.00237 | 1 of 5 | 0.02491 | 0.562 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 500 | +0.00890 | +20.0% | -0.01396 to +0.03391 | 0.312 | +0.00230 to +0.01565 | 4 of 5 | 0.03205 | 0.312 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 500 | -0.00956 | -36.7% | -0.02387 to +0.00881 | 0.270 | -0.01445 to -0.00577 | 1 of 5 | 0.02188 | 0.250 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 629 | +0.00442 | +14.6% | +0.00010 to +0.00760 | 0.046 | +0.00153 to +0.00750 | 6 of 6 | 0.00509 | 0.031 | exploratory: never 'better' |
| quantile regression | no change | 629 | +0.01471 | +36.2% | +0.00299 to +0.02330 | 0.021 | +0.00991 to +0.02019 | 6 of 6 | 0.01379 | 0.031 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 629 | -0.00111 | -4.5% | -0.00482 to +0.00294 | 0.560 | -0.00235 to +0.00009 | 2 of 6 | 0.00527 | 0.531 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 629 | +0.00624 | +20.6% | +0.00088 to +0.00978 | 0.028 | +0.00320 to +0.00947 | 5 of 6 | 0.00604 | 0.062 | exploratory: never 'better' |
| carry, own range | no change | 629 | +0.01652 | +40.7% | +0.00375 to +0.02550 | 0.018 | +0.01161 to +0.02224 | 6 of 6 | 0.01477 | 0.031 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 629 | +0.00071 | +2.9% | -0.00034 to +0.00141 | 0.176 | +0.00047 to +0.00099 | 4 of 6 | 0.00119 | 0.188 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 598 | -0.00226 | -7.2% | -0.01447 to +0.01099 | 0.740 | -0.00719 to +0.00210 | 3 of 6 | 0.01728 | 0.625 | exploratory: never 'better' |
| prior updated, own range | no change | 598 | +0.00812 | +19.5% | -0.00778 to +0.02287 | 0.261 | +0.00271 to +0.01389 | 5 of 6 | 0.02081 | 0.281 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 598 | -0.00824 | -32.5% | -0.01881 to +0.00507 | 0.199 | -0.01229 to -0.00505 | 1 of 6 | 0.01621 | 0.156 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 629 | +0.00635 | +20.9% | +0.00141 to +0.00984 | 0.019 | +0.00317 to +0.00992 | 6 of 6 | 0.00572 | 0.031 | exploratory: never 'better' |
| quantile regression, own range | no change | 629 | +0.01664 | +41.0% | +0.00381 to +0.02603 | 0.018 | +0.01152 to +0.02263 | 6 of 6 | 0.01509 | 0.031 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 629 | +0.00082 | +3.3% | -0.00179 to +0.00347 | 0.451 | -0.00022 to +0.00201 | 3 of 6 | 0.00357 | 0.531 | exploratory: never 'better' |

## Operating profit, full year, after H1: 843 forecasts, 128 companies, 7 fiscal years (FY2019: 102, FY2020: 122, FY2021: 124, FY2022: 123, FY2023: 124, FY2024: 123, FY2025: 125); by kind of report: half_year 234, quarterly 609

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 843 | 0.03598 | -76.9% | +0.0% | 0.04207 | 0.29324 | 349 / 608 / 712 (41 / 72 / 84%) | 112 / 123 | 0.09796 | 0 |
| start-of-year forecast, held | 843 | 0.03714 | -82.6% | -3.2% | 0.04329 | 0.30142 | 343 / 595 / 710 (41 / 71 / 84%) | 115 / 133 | 0.09692 | 36 |
| reported so far + last year's rest | 843 | 0.02034 | +0.0% | +43.5% | 0.02384 | 0.16245 | 367 / 614 / 729 (44 / 73 / 86%) | 109 / 120 | 0.05434 | 0 |
| change so far carried | 843 | 0.02574 | -26.5% | +28.5% | 0.02968 | 0.20539 | 342 / 599 / 714 (41 / 71 / 85%) | 115 / 129 | 0.06320 | 108 |
| reported so far ÷ usual share | 843 | 0.01970 | +3.1% | +45.2% | 0.02296 | 0.15553 | 366 / 629 / 734 (43 / 75 / 87%) | 84 / 130 | 0.05512 | 264 |
| carry (the candidate) | 843 | 0.01767 | +13.1% | +50.9% | 0.02068 | 0.13849 | 370 / 651 / 740 (44 / 77 / 88%) | 78 / 114 | 0.05626 | 0 |
| start-of-year prior, updated | 713 | 0.01973 | +6.3% | +48.4% | 0.02290 | 0.15168 | 331 / 561 / 630 (46 / 79 / 88%) | 72 / 80 | 0.06372 | 0 |
| quantile regression | 843 | 0.01834 | +9.8% | +49.0% | 0.02144 | 0.14391 | 377 / 649 / 743 (45 / 77 / 88%) | 68 / 126 | 0.05942 | 0 |
| carry, own range | 843 | 0.01753 | +13.8% | +51.3% | 0.02068 | 0.13204 | 526 / 674 / 724 (62 / 80 / 86%) | 84 / 85 | 0.05942 | 0 |
| prior updated, own range | 804 | 0.01972 | +5.6% | +46.4% | 0.02301 | 0.14896 | 511 / 653 / 703 (64 / 81 / 87%) | 91 / 60 | 0.07117 | 0 |
| quantile regression, own range | 843 | 0.01730 | +14.9% | +51.9% | 0.02144 | 0.12586 | 406 / 622 / 722 (48 / 74 / 86%) | 111 / 110 | 0.03639 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 843 | +0.01831 | +50.9% | +0.00722 to +0.02882 | 0.006 | +0.01377 to +0.02297 | 7 of 7 | 0.01480 | 0.016 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 843 | +0.01947 | +52.4% | +0.00894 to +0.02936 | 0.004 | +0.01453 to +0.02469 | 7 of 7 | 0.01399 | 0.016 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 843 | +0.00267 | +13.1% | -0.00048 to +0.00573 | 0.084 | +0.00129 to +0.00422 | 6 of 7 | 0.00425 | 0.047 | confirmatory |
| carry (the candidate) | change so far carried | 843 | +0.00807 | +31.3% | +0.00223 to +0.01361 | 0.014 | +0.00548 to +0.01118 | 6 of 7 | 0.00779 | 0.031 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 843 | +0.00203 | +10.3% | -0.00276 to +0.00674 | 0.345 | +0.00066 to +0.00352 | 5 of 7 | 0.00651 | 0.297 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 713 | +0.00133 | +6.3% | -0.00286 to +0.00592 | 0.411 | -0.00082 to +0.00368 | 2 of 6 | 0.00596 | 0.500 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 713 | +0.01852 | +48.4% | +0.00381 to +0.03468 | 0.024 | +0.01299 to +0.02437 | 6 of 6 | 0.02096 | 0.031 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 713 | -0.00182 | -10.2% | -0.00718 to +0.00407 | 0.509 | -0.00345 to -0.00032 | 1 of 6 | 0.00764 | 0.469 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 843 | +0.00200 | +9.8% | -0.00053 to +0.00446 | 0.102 | +0.00061 to +0.00346 | 7 of 7 | 0.00342 | 0.016 | exploratory: never 'better' |
| quantile regression | no change | 843 | +0.01764 | +49.0% | +0.00673 to +0.02800 | 0.007 | +0.01298 to +0.02242 | 7 of 7 | 0.01457 | 0.016 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 843 | -0.00067 | -3.8% | -0.00176 to +0.00045 | 0.196 | -0.00147 to +0.00014 | 2 of 7 | 0.00151 | 0.203 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 843 | +0.00281 | +13.8% | -0.00047 to +0.00601 | 0.082 | +0.00134 to +0.00444 | 6 of 7 | 0.00444 | 0.031 | exploratory: never 'better' |
| carry, own range | no change | 843 | +0.01845 | +51.3% | +0.00685 to +0.02948 | 0.008 | +0.01387 to +0.02321 | 7 of 7 | 0.01550 | 0.016 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 843 | +0.00014 | +0.8% | -0.00047 to +0.00076 | 0.588 | -0.00004 to +0.00035 | 5 of 7 | 0.00085 | 0.641 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 804 | +0.00116 | +5.6% | -0.00212 to +0.00453 | 0.409 | -0.00069 to +0.00322 | 3 of 7 | 0.00455 | 0.484 | exploratory: never 'better' |
| prior updated, own range | no change | 804 | +0.01709 | +46.4% | +0.00406 to +0.02946 | 0.018 | +0.01214 to +0.02240 | 7 of 7 | 0.01740 | 0.016 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 804 | -0.00168 | -9.3% | -0.00580 to +0.00274 | 0.414 | -0.00298 to -0.00047 | 1 of 7 | 0.00585 | 0.406 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 843 | +0.00303 | +14.9% | +0.00035 to +0.00558 | 0.032 | +0.00153 to +0.00463 | 7 of 7 | 0.00358 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | no change | 843 | +0.01868 | +51.9% | +0.00691 to +0.02982 | 0.008 | +0.01390 to +0.02360 | 7 of 7 | 0.01569 | 0.016 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 843 | +0.00037 | +2.1% | -0.00132 to +0.00201 | 0.630 | -0.00041 to +0.00119 | 4 of 7 | 0.00228 | 0.688 | exploratory: never 'better' |

## Operating profit, full year, after Q3: 600 forecasts, 126 companies, 5 fiscal years (FY2019: 107, FY2020: 122, FY2021: 124, FY2022: 123, FY2023: 124); by kind of report: quarterly 600

| entry | forecasts | CRPS | skill vs reported so far + last year's rest | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range | median width of the 80% range | fell back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| no change | 600 | 0.04094 | -225.4% | +0.0% | 0.04756 | 0.33289 | 202 / 394 / 489 (34 / 66 / 82%) | 100 / 106 | 0.08729 | 0 |
| start-of-year forecast, held | 600 | 0.04154 | -230.2% | -1.5% | 0.04811 | 0.34007 | 201 / 390 / 488 (34 / 65 / 81%) | 97 / 113 | 0.08769 | 34 |
| reported so far + last year's rest | 600 | 0.01258 | +0.0% | +69.3% | 0.01479 | 0.09954 | 236 / 421 / 503 (39 / 70 / 84%) | 84 / 95 | 0.02945 | 0 |
| change so far carried | 600 | 0.01447 | -15.1% | +64.6% | 0.01679 | 0.11567 | 227 / 435 / 516 (38 / 72 / 86%) | 68 / 97 | 0.03312 | 123 |
| reported so far ÷ usual share | 600 | 0.01242 | +1.3% | +69.7% | 0.01447 | 0.09726 | 245 / 444 / 526 (41 / 74 / 88%) | 58 / 98 | 0.03032 | 203 |
| carry (the candidate) | 600 | 0.01115 | +11.4% | +72.8% | 0.01312 | 0.08738 | 239 / 450 / 532 (40 / 75 / 89%) | 59 / 91 | 0.02803 | 0 |
| start-of-year prior, updated | 474 | 0.01284 | +2.8% | +72.0% | 0.01505 | 0.10048 | 233 / 375 / 419 (49 / 79 / 88%) | 44 / 55 | 0.04327 | 0 |
| quantile regression | 600 | 0.01157 | +8.0% | +71.7% | 0.01357 | 0.09054 | 260 / 442 / 521 (43 / 74 / 87%) | 56 / 102 | 0.02876 | 0 |
| carry, own range | 600 | 0.01095 | +12.9% | +73.2% | 0.01312 | 0.08130 | 371 / 474 / 517 (62 / 79 / 86%) | 58 / 68 | 0.03593 | 0 |
| prior updated, own range | 566 | 0.01285 | +1.4% | +69.6% | 0.01503 | 0.09804 | 360 / 449 / 480 (64 / 79 / 85%) | 60 / 57 | 0.04319 | 0 |
| quantile regression, own range | 600 | 0.01118 | +11.1% | +72.7% | 0.01357 | 0.07937 | 279 / 452 / 518 (46 / 75 / 86%) | 67 / 81 | 0.02402 | 0 |

| entry | against | forecasts | CRPS saved | as a share | interval over fiscal years | p | interval over companies | years won | smallest edge this test finds 8 times in 10 | sign-flip p (information only) | |
|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| carry (the candidate) | no change | 600 | +0.02979 | +72.8% | +0.01144 to +0.04712 | 0.010 | +0.02260 to +0.03797 | 5 of 5 | 0.02389 | 0.062 | confirmatory |
| carry (the candidate) | start-of-year forecast, held | 600 | +0.03039 | +73.2% | +0.01234 to +0.04739 | 0.009 | +0.02269 to +0.03898 | 5 of 5 | 0.02346 | 0.062 | confirmatory |
| carry (the candidate) | reported so far + last year's rest | 600 | +0.00143 | +11.4% | -0.00099 to +0.00371 | 0.183 | +0.00045 to +0.00253 | 4 of 5 | 0.00315 | 0.250 | confirmatory |
| carry (the candidate) | change so far carried | 600 | +0.00332 | +23.0% | +0.00006 to +0.00646 | 0.048 | +0.00202 to +0.00479 | 5 of 5 | 0.00429 | 0.062 | confirmatory |
| carry (the candidate) | reported so far ÷ usual share | 600 | +0.00127 | +10.2% | -0.00113 to +0.00353 | 0.227 | +0.00014 to +0.00250 | 4 of 5 | 0.00313 | 0.312 | confirmatory |
| start-of-year prior, updated | reported so far + last year's rest | 474 | +0.00038 | +2.8% | -0.00275 to +0.00340 | 0.758 | -0.00165 to +0.00239 | 2 of 4 | 0.00402 | 0.875 | exploratory: never 'better' |
| start-of-year prior, updated | no change | 474 | +0.03305 | +72.0% | +0.01541 to +0.05164 | 0.010 | +0.02445 to +0.04199 | 4 of 4 | 0.02368 | 0.125 | exploratory: never 'better' |
| start-of-year prior, updated | carry (the candidate) | 474 | -0.00189 | -17.3% | -0.00347 to -0.00041 | 0.027 | -0.00316 to -0.00075 | 0 of 4 | 0.00200 | 0.125 | exploratory: never 'better' |
| quantile regression | reported so far + last year's rest | 600 | +0.00101 | +8.0% | -0.00037 to +0.00236 | 0.114 | +0.00023 to +0.00181 | 4 of 5 | 0.00183 | 0.188 | exploratory: never 'better' |
| quantile regression | no change | 600 | +0.02937 | +71.7% | +0.01145 to +0.04638 | 0.010 | +0.02222 to +0.03761 | 5 of 5 | 0.02338 | 0.062 | exploratory: never 'better' |
| quantile regression | carry (the candidate) | 600 | -0.00042 | -3.7% | -0.00197 to +0.00123 | 0.557 | -0.00104 to +0.00022 | 2 of 5 | 0.00214 | 0.500 | exploratory: never 'better' |
| carry, own range | reported so far + last year's rest | 600 | +0.00163 | +12.9% | -0.00081 to +0.00392 | 0.142 | +0.00061 to +0.00275 | 4 of 5 | 0.00317 | 0.188 | exploratory: never 'better' |
| carry, own range | no change | 600 | +0.02998 | +73.2% | +0.01159 to +0.04736 | 0.010 | +0.02271 to +0.03828 | 5 of 5 | 0.02395 | 0.062 | exploratory: never 'better' |
| carry, own range | carry (the candidate) | 600 | +0.00020 | +1.8% | -0.00003 to +0.00043 | 0.076 | +0.00003 to +0.00039 | 5 of 5 | 0.00031 | 0.062 | exploratory: never 'better' |
| prior updated, own range | reported so far + last year's rest | 566 | +0.00018 | +1.4% | -0.00192 to +0.00220 | 0.862 | -0.00171 to +0.00199 | 2 of 5 | 0.00276 | 1.000 | exploratory: never 'better' |
| prior updated, own range | no change | 566 | +0.02945 | +69.6% | +0.01189 to +0.04536 | 0.009 | +0.02190 to +0.03751 | 5 of 5 | 0.02240 | 0.062 | exploratory: never 'better' |
| prior updated, own range | carry (the candidate) | 566 | -0.00167 | -14.9% | -0.00253 to -0.00072 | 0.008 | -0.00276 to -0.00068 | 0 of 5 | 0.00121 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | reported so far + last year's rest | 600 | +0.00140 | +11.1% | -0.00030 to +0.00301 | 0.085 | +0.00057 to +0.00228 | 4 of 5 | 0.00221 | 0.125 | exploratory: never 'better' |
| quantile regression, own range | no change | 600 | +0.02975 | +72.7% | +0.01183 to +0.04672 | 0.010 | +0.02251 to +0.03787 | 5 of 5 | 0.02336 | 0.062 | exploratory: never 'better' |
| quantile regression, own range | carry (the candidate) | 600 | -0.00003 | -0.3% | -0.00082 to +0.00081 | 0.987 | -0.00062 to +0.00061 | 2 of 5 | 0.00110 | 1.000 | exploratory: never 'better' |

## Other readings of `carry` against the mechanical rule (never a verdict)

| target | point | reading | forecasts | companies | fiscal years | CRPS saved, as a share | interval over fiscal years | years won |
|---|---|---|---:|---:|---:|---:|---|---:|
| Revenue, full year | after Q1 | as registered | 588 | 134 | 6 | +17.4% | +2.0% to +34.5% | 6 of 6 |
| Revenue, full year | after Q1 | without FY2019 to FY2021 | 277 | 132 | 3 | +25.3% | too few years | 3 of 3 |
| Revenue, full year | after Q1 | without restated comparatives | 580 | 133 | 6 | +16.7% | +1.4% to +33.6% | 6 of 6 |
| Revenue, full year | after Q1 | constant set of companies | 12 | 2 | 6 | +13.8% | -22.0% to +49.7% | 5 of 6 |
| Revenue, full year | after Q1 | with years left out by date | 669 | 134 | 6 | +15.2% | +0.6% to +29.7% | 6 of 6 |
| Revenue, full year | after Q1 | largest 1pct left out | 582 | 134 | 6 | +15.4% | -3.1% to +35.6% | 5 of 6 |
| Revenue, full year | after H1 | as registered | 825 | 136 | 7 | +24.1% | +11.2% to +39.2% | 7 of 7 |
| Revenue, full year | after H1 | without FY2019 to FY2021 | 495 | 135 | 4 | +28.5% | -7.7% to +69.2% | 4 of 4 |
| Revenue, full year | after H1 | without restated comparatives | 814 | 135 | 7 | +23.8% | +10.5% to +38.9% | 7 of 7 |
| Revenue, full year | after H1 | constant set of companies | 301 | 43 | 7 | +15.1% | -1.8% to +31.9% | 6 of 7 |
| Revenue, full year | after H1 | quarterly reports only | 577 | 134 | 6 | +23.4% | +9.2% to +37.7% | 6 of 6 |
| Revenue, full year | after H1 | half year reports only | 248 | 133 | 2 | +27.0% | too few years | 2 of 2 |
| Revenue, full year | after H1 | with years left out by date | 906 | 136 | 7 | +25.1% | +12.2% to +37.9% | 7 of 7 |
| Revenue, full year | after H1 | largest 1pct left out | 816 | 136 | 7 | +21.2% | +8.4% to +36.6% | 7 of 7 |
| Revenue, full year | after Q3 | as registered | 566 | 134 | 5 | +24.8% | +3.8% to +45.0% | 5 of 5 |
| Revenue, full year | after Q3 | without FY2019 to FY2021 | 233 | 132 | 2 | +33.3% | too few years | 2 of 2 |
| Revenue, full year | after Q3 | without restated comparatives | 558 | 134 | 5 | +24.4% | +4.1% to +43.6% | 5 of 5 |
| Revenue, full year | after Q3 | constant set of companies | 220 | 44 | 5 | +12.0% | -4.6% to +28.7% | 4 of 5 |
| Revenue, full year | after Q3 | with years left out by date | 649 | 134 | 5 | +26.5% | +10.2% to +42.6% | 5 of 5 |
| Revenue, full year | after Q3 | largest 1pct left out | 560 | 134 | 5 | +25.2% | +3.5% to +46.6% | 5 of 5 |
| Operating profit, full year | after Q1 | as registered | 629 | 126 | 6 | +18.2% | +3.8% to +27.8% | 6 of 6 |
| Operating profit, full year | after Q1 | without FY2019 to FY2021 | 290 | 124 | 3 | +20.1% | too few years | 3 of 3 |
| Operating profit, full year | after Q1 | without restated comparatives | 620 | 126 | 6 | +18.1% | +3.5% to +27.8% | 6 of 6 |
| Operating profit, full year | after Q1 | constant set of companies | 78 | 13 | 6 | +21.2% | -33.7% to +76.1% | 4 of 6 |
| Operating profit, full year | after Q1 | largest 1pct left out | 622 | 126 | 6 | +15.5% | +2.7% to +24.2% | 6 of 6 |
| Operating profit, full year | after H1 | as registered | 843 | 128 | 7 | +13.1% | -2.4% to +28.1% | 6 of 7 |
| Operating profit, full year | after H1 | without FY2019 to FY2021 | 495 | 127 | 4 | +12.5% | -12.2% to +37.2% | 4 of 4 |
| Operating profit, full year | after H1 | without restated comparatives | 832 | 128 | 7 | +13.0% | -2.2% to +27.9% | 6 of 7 |
| Operating profit, full year | after H1 | constant set of companies | 651 | 93 | 7 | +14.6% | -0.9% to +30.1% | 7 of 7 |
| Operating profit, full year | after H1 | quarterly reports only | 609 | 126 | 6 | +15.3% | -9.5% to +30.8% | 4 of 6 |
| Operating profit, full year | after H1 | half year reports only | 234 | 126 | 2 | +5.1% | too few years | 2 of 2 |
| Operating profit, full year | after H1 | largest 1pct left out | 834 | 128 | 7 | +13.4% | -3.2% to +29.4% | 6 of 7 |
| Operating profit, full year | after Q3 | as registered | 600 | 126 | 5 | +11.4% | -7.9% to +29.5% | 4 of 5 |
| Operating profit, full year | after Q3 | without FY2019 to FY2021 | 247 | 124 | 2 | +11.6% | too few years | 2 of 2 |
| Operating profit, full year | after Q3 | without restated comparatives | 591 | 126 | 5 | +11.2% | -7.9% to +29.5% | 4 of 5 |
| Operating profit, full year | after Q3 | constant set of companies | 505 | 101 | 5 | +12.8% | -8.8% to +34.5% | 4 of 5 |
| Operating profit, full year | after Q3 | largest 1pct left out | 594 | 126 | 5 | +12.3% | -9.0% to +32.5% | 4 of 5 |

## How much of the narrowing is arithmetic

The same company-years at every point compared. The mechanical rule is addition; what it gains through the year is the months that are no longer a forecast.

| target | set | company-years | point | entry | CRPS | as a share of the start | median width of the 80% range | as a share of the start | inside |
|---|---|---:|---|---|---:|---:|---:|---:|---:|
| Revenue, full year | all four | 544 | start | reported so far + last year's rest | 0.09859 | 100.0% | 0.19972 | 100.0% | 307 of 544 |
| Revenue, full year | all four | 544 | start | carry (the candidate) | 0.09859 | 100.0% | 0.19972 | 100.0% | 307 of 544 |
| Revenue, full year | all four | 544 | after Q1 | reported so far + last year's rest | 0.07304 | 74.1% | 0.18257 | 91.4% | 314 of 544 |
| Revenue, full year | all four | 544 | after Q1 | carry (the candidate) | 0.06064 | 61.5% | 0.18888 | 94.6% | 387 of 544 |
| Revenue, full year | all four | 544 | after H1 | reported so far + last year's rest | 0.04862 | 49.3% | 0.13074 | 65.5% | 359 of 544 |
| Revenue, full year | all four | 544 | after H1 | carry (the candidate) | 0.03743 | 38.0% | 0.12908 | 64.6% | 387 of 544 |
| Revenue, full year | all four | 544 | after Q3 | reported so far + last year's rest | 0.02582 | 26.2% | 0.07782 | 39.0% | 367 of 544 |
| Revenue, full year | all four | 544 | after Q3 | carry (the candidate) | 0.01946 | 19.7% | 0.06628 | 33.2% | 399 of 544 |
| Revenue, full year | start and H1 | 825 | start | reported so far + last year's rest | 0.08152 | 100.0% | 0.26405 | 100.0% | 566 of 825 |
| Revenue, full year | start and H1 | 825 | start | carry (the candidate) | 0.08152 | 100.0% | 0.26405 | 100.0% | 566 of 825 |
| Revenue, full year | start and H1 | 825 | after H1 | reported so far + last year's rest | 0.04077 | 50.0% | 0.13131 | 49.7% | 618 of 825 |
| Revenue, full year | start and H1 | 825 | after H1 | carry (the candidate) | 0.03095 | 38.0% | 0.12369 | 46.8% | 651 of 825 |
| Operating profit, full year | all four | 586 | start | reported so far + last year's rest | 0.04231 | 100.0% | 0.08059 | 100.0% | 363 of 586 |
| Operating profit, full year | all four | 586 | start | carry (the candidate) | 0.04231 | 100.0% | 0.08059 | 100.0% | 363 of 586 |
| Operating profit, full year | all four | 586 | after Q1 | reported so far + last year's rest | 0.03122 | 73.8% | 0.06519 | 80.9% | 375 of 586 |
| Operating profit, full year | all four | 586 | after Q1 | carry (the candidate) | 0.02530 | 59.8% | 0.06319 | 78.4% | 404 of 586 |
| Operating profit, full year | all four | 586 | after H1 | reported so far + last year's rest | 0.02272 | 53.7% | 0.04739 | 58.8% | 391 of 586 |
| Operating profit, full year | all four | 586 | after H1 | carry (the candidate) | 0.01913 | 45.2% | 0.05532 | 68.6% | 430 of 586 |
| Operating profit, full year | all four | 586 | after Q3 | reported so far + last year's rest | 0.01279 | 30.2% | 0.02945 | 36.5% | 409 of 586 |
| Operating profit, full year | all four | 586 | after Q3 | carry (the candidate) | 0.01133 | 26.8% | 0.02803 | 34.8% | 438 of 586 |
| Operating profit, full year | start and H1 | 843 | start | reported so far + last year's rest | 0.03631 | 100.0% | 0.09610 | 100.0% | 592 of 843 |
| Operating profit, full year | start and H1 | 843 | start | carry (the candidate) | 0.03631 | 100.0% | 0.09610 | 100.0% | 592 of 843 |
| Operating profit, full year | start and H1 | 843 | after H1 | reported so far + last year's rest | 0.02034 | 56.0% | 0.05434 | 56.5% | 614 of 843 |
| Operating profit, full year | start and H1 | 843 | after H1 | carry (the candidate) | 0.01767 | 48.7% | 0.05626 | 58.5% | 651 of 843 |

## What became of every information point

**Operating profit, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 1332 | 978 | 1339 | 1050 |
| carry not fitted yet |  | 106 | 99 | 91 |
| forecast made | 1196 | 832 | 1165 | 799 |
| no forecast:irregular period |  | 3 | 4 | 3 |
| no forecast:no base year | 6 | 12 | 19 | 120 |
| no forecast:no comparative |  | 6 | 6 | 7 |
| no forecast:no operating income | 130 | 111 | 130 | 108 |
| no forecast:standard changed |  | 14 | 15 | 13 |
| not scored:a range has fewer than 20 past errors | 116 | 94 | 92 | 96 |
| not scored:fiscal year with fewer than 20 cells | 11 | 0 | 11 | 9 |
| outcome:no report | 131 |  | 117 |  |
| outcome:not comparable | 7 | 3 | 3 | 3 |
| restated comparative | 0 | 9 | 11 | 9 |
| source:summary table | 0 | 9 | 12 | 12 |
| start is no change:round 1 made no forecast | 51 | 31 | 36 | 34 |
| two truths | 0 | 0 | 0 | 0 |
| scored | 931 | 629 | 843 | 600 |

**Revenue, full year**

| | start | after Q1 | after H1 | after Q3 |
|---|---:|---:|---:|---:|
| information points | 1332 | 978 | 1339 | 1050 |
| carry not fitted yet |  | 132 | 124 | 119 |
| forecast made | 1326 | 943 | 1295 | 907 |
| no forecast:irregular period |  | 3 | 4 | 3 |
| no forecast:no base year | 6 | 12 | 19 | 120 |
| no forecast:no comparative |  | 6 | 6 | 7 |
| no forecast:standard changed |  | 14 | 15 | 13 |
| not scored:a range has fewer than 20 past errors | 137 | 99 | 88 | 91 |
| not scored:fiscal year with fewer than 20 cells | 11 | 0 | 11 | 9 |
| outcome:excluded asbj29 | 81 | 81 | 81 | 81 |
| outcome:excluded ifrs15 | 43 | 39 | 39 | 39 |
| outcome:no report | 140 | 2 | 125 |  |
| outcome:not comparable |  | 2 | 2 | 2 |
| restated comparative | 0 | 8 | 11 | 8 |
| source:summary table | 0 | 41 | 66 | 52 |
| start is no change:round 1 made no forecast | 4 | 2 | 2 | 2 |
| two truths | 0 | 0 | 0 | 0 |
| scored | 914 | 588 | 825 | 566 |

## The models against worlds with a known answer (simulation; `python -m nowcast.known`)

| world | put in | found | own 50 / 80 / 90% range held | spread of the 80% figure between repetitions |
|---|---|---|---:|---:|
| carry: as assumed | b 0.6, tau 0.2, sd 0.05 | b 0.6, tau 0.193, sd 0.0506 | 51 / 80 / 91% | 4 points |
| carry: no carry (b = 0) | b 0, tau 0, sd 0.05 | b -0.000909, tau 0.0195, sd 0.0501 | 51 / 80 / 90% | 3 points |
| carry: full carry (b = 1) | b 1, tau 0, sd 0.05 | b 1.01, tau 0.0198, sd 0.0498 | 50 / 80 / 90% | 4 points |
| carry: few rows (60) | b 0.6, tau 0.2, sd 0.05 | b 0.613, tau 0.149, sd 0.0499 | 49 / 79 / 89% | 5 points |
| carry WRONG: heavy tails (t3) | b 0.6, tau 0.2, sd 0.05 | b 0.589, tau 0.183, sd 0.0464 | 64 / 87 / 92% | 3 points |
| carry WRONG: a shock every company shares | b 0.6, tau 0.2, sd 0.05 | b 0.585, tau 0.212, sd 0.0634 | 50 / 80 / 90% | 12 points |
| carry WRONG: the rest grows 3% whatever happened | b 0.6, tau 0.2, sd 0.05 | b 0.59, tau 0.184, sd 0.0586 | 50 / 80 / 90% | 3 points |
| carry WRONG: noise grows with the change so far | b 0.6, tau 0.2, sd 0.05 | b 0.612, tau 0.214, sd 0.0944 | 55 / 83 / 90% | 3 points |
| bayes: as assumed | k 1, w 0.06, p 0.04 | k 0.937, w 0.0579, p 0.0427 | 50 / 80 / 90% | 3 points |
| bayes: prior twice too wide (k = 0.5) | k 0.5, w 0.06, p 0.04 | k 0.503, w 0.0585, p 0.0397 | 50 / 80 / 90% | 4 points |
| bayes WRONG: prior centre off by one sd | k 1, w 0.06, p 0.04 | k 1.46, w 0.0575, p 0.0417 | 49 / 79 / 89% | 4 points |
| bayes WRONG: heavy tails (t3) | k 1, w 0.06, p 0.04 | k 0.947, w 0.0562, p 0.0408 | 57 / 85 / 92% | 4 points |
| bayes WRONG: a shock in both parts of the year | k 1, w 0.06, p 0.04 | k 1.21, w 0.0632, p 0.0393 | 50 / 80 / 89% | 3 points |
| share: as assumed | tau 0.15, sigma 0.08 | tau 0.147, sigma 0.0802 | 49 / 81 / 90% | 6 points |
| share: one sector level only (tau = 0) | tau 0, sigma 0.08 | tau 0.00597, sigma 0.0789 | 50 / 79 / 89% | 6 points |
| share WRONG: shares drift | tau 0.15, sigma 0.08 | tau 0.185, sigma 0.114 | 42 / 72 / 83% | 7 points |

