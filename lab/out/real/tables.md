# Lab results

panel `738af94a7c49` · protocol `a44cd1b5a44b` · review `169c257f0418` · constants `317387aa381a` · fade run

## The two confirmatory tests (pool against all four simple rules, one year ahead)

| target | p (largest of four, by fiscal years) | passes Holm | verdict |
|---|---:|---|---|
| Revenue growth | 1.000 | no | **no clear difference** |
| Operating margin | 0.491 | no | **no clear difference** |

## What ships

| target | horizon | method | its 80% range held | range shown |
|---|---:|---|---:|---|
| Revenue growth | 1 | simple rule, chosen as it went | 68.8% | no |
| Revenue growth | 2 | simple rule, chosen as it went | 70.6% | yes |
| Operating margin | 1 | simple rule, chosen as it went | 71.7% | yes |
| Operating margin | 2 | simple rule, chosen as it went | 66.2% | no |
| Operating profit / sales | 1 | simple rule, chosen as it went | 70.5% | yes |
| Operating profit / sales | 2 | simple rule, chosen as it went | 60.9% | no |

## Revenue growth, 1 year ahead: 942 forecasts, 136 companies, 8 fiscal years (FY2018: 101, FY2019: 131, FY2020: 130, FY2021: 81, FY2022: 102, FY2023: 132, FY2024: 133, FY2025: 132)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.07887 | +0.0% | 0.10515 | 0.59603 | 47 / 69 / 80% | 174 / 115 |
| last change again | 0.10612 | -34.5% | 0.11926 | 0.85711 | 39 / 69 / 81% | 197 / 99 |
| own mean | 0.08242 | -4.5% | 0.09715 | 0.62330 | 35 / 70 / 83% | 159 / 127 |
| sector mean | 0.08120 | -2.9% | 0.09512 | 0.62321 | 41 / 68 / 81% | 159 / 140 |
| pool | 0.07948 | -0.8% | 0.09336 | 0.60738 | 45 / 71 / 83% | 141 / 128 |
| quantile regression | 0.07973 | -1.1% | 0.09180 | 0.62903 | 42 / 67 / 80% | 207 / 104 |
| fade (earlier study) | 0.08190 | -3.8% | 0.09523 | 0.60698 | 38 / 69 / 83% | 166 / 125 |
| simple rule, chosen as it went | 0.08193 | -3.9% | 0.10424 | 0.61953 | 46 / 69 / 80% | 169 / 125 |
| pool, own range | 0.07643 | +3.1% | 0.09336 | 0.54872 | 63 / 84 / 89% | 78 / 74 |
| quantile regression, own range | 0.07692 | +2.5% | 0.09180 | 0.58918 | 44 / 69 / 82% | 133 / 156 |
| pool, errors of the sector | 0.08124 | -3.0% | 0.09336 | 0.65574 | 48 / 73 / 82% | 137 / 122 |
| pool, errors of the last 3 years | 0.08318 | -5.5% | 0.09336 | 0.64576 | 47 / 72 / 83% | 144 / 123 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | -3.8% | -11.0% to +3.0% | -6.6% to -1.1% | 2 of 8 | +9.7% | no clear difference |
| fade (earlier study) | last change again | +22.8% | +3.5% to +47.4% | +16.5% to +29.1% | 7 of 8 | +30.3% |  |
| fade (earlier study) | own mean | +0.6% | -4.3% to +5.1% | -2.1% to +3.5% | 5 of 8 | +6.5% |  |
| fade (earlier study) | sector mean | -0.9% | -6.2% to +4.1% | -2.8% to +1.0% | 3 of 8 | +7.1% |  |
| fade (earlier study) | pool | -3.1% | -7.3% to +1.5% | -4.8% to -1.4% | 3 of 8 | +6.1% |  |
| pool | no change | -0.8% | -8.5% to +6.2% | -3.4% to +2.0% | 4 of 8 | +10.2% | no clear difference |
| pool | last change again | +25.1% | +5.8% to +49.4% | +19.2% to +31.2% | 7 of 8 | +30.1% |  |
| pool | own mean | +3.6% | -0.6% to +6.9% | +1.2% to +6.0% | 7 of 8 | +5.2% |  |
| pool | sector mean | +2.1% | -0.8% to +4.3% | +1.4% to +2.9% | 7 of 8 | +3.5% |  |
| pool, errors of the last 3 years | no change | -5.5% | -16.4% to +4.3% | -8.2% to -2.5% | 3 of 8 | +14.3% | no clear difference |
| pool, errors of the last 3 years | last change again | +21.6% | +4.0% to +44.0% | +15.5% to +27.9% | 7 of 8 | +27.6% |  |
| pool, errors of the last 3 years | own mean | -0.9% | -6.0% to +3.0% | -3.4% to +1.7% | 5 of 8 | +6.2% |  |
| pool, errors of the last 3 years | sector mean | -2.4% | -8.2% to +2.3% | -3.7% to -1.1% | 3 of 8 | +7.2% |  |
| pool, errors of the last 3 years | pool | -4.7% | -8.9% to -0.7% | -5.6% to -3.6% | 1 of 8 | +5.7% |  |
| pool, own range | no change | +3.1% | -2.2% to +9.3% | +0.3% to +6.3% | 4 of 8 | +7.9% | no clear difference |
| pool, own range | last change again | +28.0% | +4.7% to +57.6% | +21.7% to +34.5% | 7 of 8 | +36.5% |  |
| pool, own range | own mean | +7.3% | +0.3% to +15.2% | +4.5% to +10.3% | 6 of 8 | +10.3% |  |
| pool, own range | sector mean | +5.9% | -0.7% to +13.4% | +3.8% to +7.8% | 5 of 8 | +9.7% |  |
| pool, own range | pool | +3.8% | -3.2% to +12.7% | +2.0% to +5.4% | 5 of 8 | +11.0% |  |
| pool, errors of the sector | no change | -3.0% | -13.3% to +6.7% | -6.4% to +0.7% | 5 of 8 | +13.8% | no clear difference |
| pool, errors of the sector | last change again | +23.4% | +5.3% to +46.7% | +17.9% to +29.4% | 7 of 8 | +28.6% |  |
| pool, errors of the sector | own mean | +1.4% | -1.5% to +3.8% | -1.2% to +4.3% | 6 of 8 | +3.6% |  |
| pool, errors of the sector | sector mean | -0.1% | -3.6% to +2.9% | -1.8% to +1.7% | 5 of 8 | +4.5% |  |
| pool, errors of the sector | pool | -2.2% | -5.6% to +1.4% | -3.7% to -0.7% | 2 of 8 | +4.8% |  |
| quantile regression | no change | -1.1% | -10.6% to +6.7% | -4.0% to +2.0% | 5 of 8 | +11.9% | no clear difference |
| quantile regression | last change again | +24.9% | +5.5% to +48.6% | +19.4% to +30.6% | 7 of 8 | +29.8% |  |
| quantile regression | own mean | +3.3% | -4.5% to +9.4% | +1.0% to +5.9% | 5 of 8 | +9.6% |  |
| quantile regression | sector mean | +1.8% | -4.8% to +6.8% | -0.2% to +3.8% | 5 of 8 | +8.0% |  |
| quantile regression | pool | -0.3% | -4.8% to +3.3% | -1.8% to +1.1% | 4 of 8 | +5.6% |  |
| quantile regression, own range | no change | +2.5% | -9.6% to +11.9% | +0.3% to +4.9% | 6 of 8 | +14.9% | no clear difference |
| quantile regression, own range | last change again | +27.5% | +10.5% to +48.1% | +21.7% to +33.4% | 7 of 8 | +26.0% |  |
| quantile regression, own range | own mean | +6.7% | -3.2% to +14.0% | +4.1% to +9.5% | 7 of 8 | +11.9% |  |
| quantile regression, own range | sector mean | +5.3% | -4.7% to +12.7% | +3.2% to +7.3% | 6 of 8 | +12.0% |  |
| quantile regression, own range | pool | +3.2% | -4.3% to +8.9% | +1.6% to +4.7% | 5 of 8 | +9.1% |  |
| simple rule, chosen as it went | no change | -3.9% | -11.7% to +3.4% | -5.6% to -2.0% | 1 of 8 | +10.4% | no clear difference |
| simple rule, chosen as it went | last change again | +22.8% | +3.4% to +47.3% | +16.6% to +29.1% | 7 of 8 | +30.2% |  |
| simple rule, chosen as it went | own mean | +0.6% | -2.5% to +3.1% | -1.8% to +3.0% | 4 of 8 | +3.9% |  |
| simple rule, chosen as it went | sector mean | -0.9% | -4.1% to +1.7% | -3.1% to +1.2% | 4 of 8 | +4.0% |  |
| simple rule, chosen as it went | pool | -3.1% | -5.6% to -0.3% | -5.3% to -1.0% | 1 of 8 | +3.7% |  |

## Revenue growth, 2 years ahead: 591 forecasts, 134 companies, 6 fiscal years (FY2020: 99, FY2021: 79, FY2022: 49, FY2023: 102, FY2024: 131, FY2025: 131)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.13570 | +0.0% | 0.18968 | 0.97210 | 41 / 71 / 83% | 94 / 80 |
| last change again | 0.23698 | -74.6% | 0.27036 | 1.85448 | 34 / 62 / 74% | 135 / 88 |
| own mean | 0.14957 | -10.2% | 0.17402 | 1.11495 | 32 / 67 / 79% | 91 / 102 |
| sector mean | 0.14526 | -7.0% | 0.16683 | 1.08410 | 35 / 66 / 81% | 81 / 119 |
| pool | 0.14250 | -5.0% | 0.16523 | 1.06977 | 38 / 67 / 82% | 80 / 114 |
| quantile regression | 0.14064 | -3.6% | 0.16535 | 1.06482 | 41 / 70 / 81% | 98 / 82 |
| fade (earlier study) | 0.15303 | -12.8% | 0.17321 | 1.12847 | 31 / 63 / 78% | 94 / 127 |
| simple rule, chosen as it went | 0.13570 | +0.0% | 0.18968 | 0.97210 | 41 / 71 / 83% | 94 / 80 |
| pool, own range | 0.13146 | +3.1% | 0.16523 | 0.90575 | 51 / 77 / 84% | 65 / 69 |
| quantile regression, own range | 0.13622 | -0.4% | 0.16535 | 0.99297 | 37 / 61 / 78% | 86 / 142 |
| pool, errors of the sector | 0.15056 | -11.0% | 0.16523 | 1.17994 | 39 / 63 / 74% | 90 / 126 |
| pool, errors of the last 3 years | 0.14808 | -9.1% | 0.16523 | 1.14371 | 41 / 66 / 82% | 77 / 124 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | -12.8% | -23.9% to -1.3% | -16.3% to -9.3% | 1 of 6 | +15.3% | behind, uncorrected |
| fade (earlier study) | last change again | +35.4% | +8.2% to +68.2% | +25.7% to +45.6% | 6 of 6 | +40.7% |  |
| fade (earlier study) | own mean | -2.3% | -9.7% to +4.1% | -6.5% to +1.8% | 1 of 6 | +9.4% |  |
| fade (earlier study) | sector mean | -5.4% | -11.4% to +0.6% | -8.6% to -2.3% | 1 of 6 | +8.1% |  |
| fade (earlier study) | pool | -7.4% | -14.7% to +1.6% | -10.7% to -4.4% | 1 of 6 | +11.0% |  |
| pool | no change | -5.0% | -20.3% to +8.9% | -8.9% to -0.9% | 2 of 6 | +19.8% | no clear difference |
| pool | last change again | +39.9% | +15.0% to +69.3% | +30.6% to +49.7% | 6 of 6 | +36.9% |  |
| pool | own mean | +4.7% | -1.9% to +8.8% | +1.5% to +8.2% | 5 of 6 | +7.2% |  |
| pool | sector mean | +1.9% | -3.7% to +5.7% | +1.2% to +2.6% | 4 of 6 | +6.4% |  |
| pool, errors of the last 3 years | no change | -9.1% | -27.1% to +8.8% | -13.0% to -5.0% | 2 of 6 | +24.4% | no clear difference |
| pool, errors of the last 3 years | last change again | +37.5% | +14.3% to +66.1% | +28.1% to +47.4% | 6 of 6 | +35.2% |  |
| pool, errors of the last 3 years | own mean | +1.0% | -4.9% to +5.6% | -2.4% to +4.6% | 4 of 6 | +7.1% |  |
| pool, errors of the last 3 years | sector mean | -1.9% | -8.7% to +4.3% | -2.9% to -1.0% | 3 of 6 | +8.8% |  |
| pool, errors of the last 3 years | pool | -3.9% | -8.1% to +1.6% | -4.7% to -3.1% | 0 of 6 | +6.6% |  |
| pool, own range | no change | +3.1% | -2.6% to +10.1% | -0.2% to +6.7% | 4 of 6 | +8.6% | no clear difference |
| pool, own range | last change again | +44.5% | +13.7% to +81.5% | +34.9% to +54.7% | 6 of 6 | +46.0% |  |
| pool, own range | own mean | +12.1% | +2.9% to +21.2% | +8.2% to +16.2% | 6 of 6 | +12.5% |  |
| pool, own range | sector mean | +9.5% | +1.9% to +17.8% | +7.0% to +12.0% | 6 of 6 | +10.7% |  |
| pool, own range | pool | +7.7% | -2.5% to +20.5% | +5.7% to +9.8% | 6 of 6 | +15.7% |  |
| pool, errors of the sector | no change | -11.0% | -27.3% to +6.7% | -15.8% to -6.0% | 1 of 6 | +23.1% | no clear difference |
| pool, errors of the sector | last change again | +36.5% | +12.5% to +66.6% | +27.5% to +46.0% | 6 of 6 | +36.7% |  |
| pool, errors of the sector | own mean | -0.7% | -4.9% to +3.5% | -4.5% to +3.3% | 3 of 6 | +5.7% |  |
| pool, errors of the sector | sector mean | -3.7% | -9.5% to +2.9% | -5.7% to -1.7% | 2 of 6 | +8.4% |  |
| pool, errors of the sector | pool | -5.7% | -10.5% to +1.7% | -7.7% to -3.8% | 1 of 6 | +8.3% |  |
| quantile regression | no change | -3.6% | -18.6% to +8.0% | -6.5% to -0.7% | 3 of 6 | +18.0% | no clear difference |
| quantile regression | last change again | +40.7% | +10.7% to +74.1% | +31.3% to +50.6% | 6 of 6 | +43.1% |  |
| quantile regression | own mean | +6.0% | -9.1% to +16.8% | +2.5% to +9.8% | 3 of 6 | +17.6% |  |
| quantile regression | sector mean | +3.2% | -9.6% to +12.4% | +0.5% to +5.7% | 3 of 6 | +14.9% |  |
| quantile regression | pool | +1.3% | -11.7% to +12.5% | -0.9% to +3.4% | 4 of 6 | +16.5% |  |
| quantile regression, own range | no change | -0.4% | -16.6% to +11.4% | -2.7% to +1.9% | 4 of 6 | +19.0% | no clear difference |
| quantile regression, own range | last change again | +42.5% | +16.1% to +71.8% | +32.9% to +52.3% | 6 of 6 | +37.8% |  |
| quantile regression, own range | own mean | +8.9% | -5.4% to +18.0% | +5.2% to +12.8% | 5 of 6 | +15.9% |  |
| quantile regression, own range | sector mean | +6.2% | -6.6% to +14.5% | +3.4% to +8.9% | 5 of 6 | +14.3% |  |
| quantile regression, own range | pool | +4.4% | -4.3% to +10.3% | +1.9% to +6.8% | 4 of 6 | +9.9% |  |
| simple rule, chosen as it went | no change | +0.0% | +0.0% to +0.0% | +0.0% to +0.0% | 0 of 6 | +0.0% | no clear difference |
| simple rule, chosen as it went | last change again | +42.7% | +10.4% to +80.5% | +32.2% to +53.7% | 6 of 6 | +47.6% |  |
| simple rule, chosen as it went | own mean | +9.3% | -4.3% to +21.6% | +4.4% to +14.1% | 5 of 6 | +17.6% |  |
| simple rule, chosen as it went | sector mean | +6.6% | -5.4% to +18.1% | +2.6% to +10.4% | 4 of 6 | +16.0% |  |
| simple rule, chosen as it went | pool | +4.8% | -8.4% to +19.3% | +0.9% to +8.4% | 4 of 6 | +18.8% |  |

## Operating margin, 1 year ahead: 822 forecasts, 127 companies, 7 fiscal years (FY2019: 83, FY2020: 117, FY2021: 124, FY2022: 124, FY2023: 124, FY2024: 125, FY2025: 125)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.03298 | +0.0% | 0.03675 | 0.28133 | 41 / 73 / 84% | 84 / 134 |
| last change again | 0.04876 | -47.8% | 0.05452 | 0.41666 | 42 / 73 / 84% | 102 / 122 |
| own mean | 0.03722 | -12.8% | 0.04316 | 0.29440 | 35 / 72 / 86% | 87 / 143 |
| sector mean | 0.03551 | -7.6% | 0.03961 | 0.30071 | 45 / 73 / 83% | 75 / 146 |
| pool | 0.03198 | +3.0% | 0.03647 | 0.26216 | 40 / 72 / 84% | 84 / 143 |
| quantile regression | 0.03262 | +1.1% | 0.03646 | 0.27659 | 42 / 73 / 84% | 86 / 138 |
| fade (earlier study) | 0.03206 | +2.8% | 0.03602 | 0.27047 | 41 / 72 / 85% | 89 / 140 |
| simple rule, chosen as it went | 0.03467 | -5.1% | 0.03848 | 0.29586 | 40 / 72 / 82% | 80 / 153 |
| pool, own range | 0.03114 | +5.6% | 0.03647 | 0.23650 | 71 / 89 / 93% | 58 / 36 |
| quantile regression, own range | 0.03175 | +3.7% | 0.03646 | 0.25818 | 40 / 72 / 84% | 101 / 133 |
| pool, errors of the sector | 0.03254 | +1.3% | 0.03647 | 0.28116 | 41 / 71 / 83% | 90 / 148 |
| pool, errors of the last 3 years | 0.03196 | +3.1% | 0.03647 | 0.26582 | 45 / 74 / 84% | 82 / 129 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | +2.8% | -1.4% to +6.6% | +0.6% to +4.7% | 5 of 7 | +5.5% | no clear difference |
| fade (earlier study) | last change again | +34.2% | -7.8% to +73.3% | +24.5% to +44.9% | 7 of 7 | +55.5% |  |
| fade (earlier study) | own mean | +13.9% | -3.1% to +31.4% | +5.9% to +22.2% | 5 of 7 | +23.7% |  |
| fade (earlier study) | sector mean | +9.7% | -0.8% to +19.4% | +6.2% to +13.1% | 6 of 7 | +13.8% |  |
| fade (earlier study) | pool | -0.2% | -6.7% to +6.3% | -3.2% to +2.7% | 4 of 7 | +8.9% |  |
| pool | no change | +3.0% | -6.7% to +12.5% | -1.3% to +7.3% | 3 of 7 | +13.1% | no clear difference |
| pool | last change again | +34.4% | -11.3% to +77.1% | +23.4% to +46.3% | 7 of 7 | +60.6% |  |
| pool | own mean | +14.1% | +1.1% to +27.6% | +6.8% to +21.7% | 6 of 7 | +18.2% |  |
| pool | sector mean | +9.9% | -5.8% to +24.8% | +4.5% to +15.2% | 6 of 7 | +21.0% |  |
| pool, errors of the last 3 years | no change | +3.1% | -6.3% to +12.2% | -1.3% to +7.6% | 5 of 7 | +12.7% | no clear difference |
| pool, errors of the last 3 years | last change again | +34.5% | -11.0% to +77.0% | +23.2% to +46.7% | 7 of 7 | +60.3% |  |
| pool, errors of the last 3 years | own mean | +14.1% | +0.8% to +28.1% | +6.6% to +22.0% | 6 of 7 | +18.7% |  |
| pool, errors of the last 3 years | sector mean | +10.0% | -5.3% to +24.5% | +4.5% to +15.4% | 6 of 7 | +20.4% |  |
| pool, errors of the last 3 years | pool | +0.1% | -0.7% to +0.8% | -0.8% to +0.9% | 2 of 7 | +1.0% |  |
| pool, own range | no change | +5.6% | -12.6% to +23.3% | +0.1% to +10.8% | 4 of 7 | +24.6% | no clear difference |
| pool, own range | last change again | +36.1% | -14.0% to +83.1% | +23.7% to +49.2% | 7 of 7 | +66.5% |  |
| pool, own range | own mean | +16.3% | +8.9% to +24.2% | +9.2% to +24.1% | 7 of 7 | +10.5% |  |
| pool, own range | sector mean | +12.3% | -11.2% to +34.9% | +5.9% to +18.6% | 5 of 7 | +31.6% |  |
| pool, own range | pool | +2.6% | -6.5% to +11.6% | -0.4% to +6.0% | 4 of 7 | +12.4% |  |
| pool, errors of the sector | no change | +1.3% | -7.1% to +9.6% | -2.7% to +5.5% | 4 of 7 | +11.5% | no clear difference |
| pool, errors of the sector | last change again | +33.3% | -11.3% to +74.9% | +22.3% to +45.1% | 7 of 7 | +59.1% |  |
| pool, errors of the sector | own mean | +12.6% | -1.0% to +26.9% | +5.3% to +20.5% | 5 of 7 | +19.1% |  |
| pool, errors of the sector | sector mean | +8.4% | -5.9% to +22.0% | +3.7% to +13.2% | 5 of 7 | +19.1% |  |
| pool, errors of the sector | pool | -1.7% | -3.8% to +0.6% | -3.5% to +0.1% | 2 of 7 | +3.0% |  |
| quantile regression | no change | +1.1% | -0.1% to +2.3% | +0.1% to +2.0% | 5 of 7 | +1.7% | no clear difference |
| quantile regression | last change again | +33.1% | -7.0% to +70.3% | +23.7% to +43.5% | 7 of 7 | +52.9% |  |
| quantile regression | own mean | +12.3% | -6.9% to +32.4% | +4.1% to +20.9% | 5 of 7 | +26.9% |  |
| quantile regression | sector mean | +8.1% | +0.6% to +15.1% | +5.4% to +10.8% | 7 of 7 | +9.9% |  |
| quantile regression | pool | -2.0% | -11.4% to +7.7% | -5.8% to +1.8% | 4 of 7 | +13.1% |  |
| quantile regression, own range | no change | +3.7% | +0.9% to +6.4% | +2.0% to +5.4% | 6 of 7 | +3.8% | no clear difference |
| quantile regression, own range | last change again | +34.9% | -6.3% to +73.2% | +25.3% to +45.4% | 7 of 7 | +54.4% |  |
| quantile regression, own range | own mean | +14.7% | -3.3% to +33.4% | +6.5% to +23.4% | 5 of 7 | +25.2% |  |
| quantile regression, own range | sector mean | +10.6% | +1.3% to +19.2% | +7.5% to +13.5% | 7 of 7 | +12.3% |  |
| quantile regression, own range | pool | +0.7% | -7.1% to +8.7% | -2.7% to +4.2% | 5 of 7 | +10.8% |  |
| simple rule, chosen as it went | no change | -5.1% | -13.3% to +3.7% | -9.2% to -1.3% | 1 of 7 | +11.6% | no clear difference |
| simple rule, chosen as it went | last change again | +28.9% | -11.2% to +66.7% | +20.3% to +38.5% | 7 of 7 | +53.4% |  |
| simple rule, chosen as it went | own mean | +6.8% | -10.2% to +25.3% | -1.4% to +15.1% | 5 of 7 | +24.4% |  |
| simple rule, chosen as it went | sector mean | +2.4% | -9.8% to +14.6% | -1.9% to +6.1% | 5 of 7 | +16.7% |  |
| simple rule, chosen as it went | pool | -8.4% | -19.8% to +3.9% | -14.0% to -3.2% | 2 of 7 | +16.2% |  |

## Operating margin, 2 years ahead: 591 forecasts, 126 companies, 5 fiscal years (FY2021: 98, FY2022: 122, FY2023: 124, FY2024: 124, FY2025: 123)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.04536 | +0.0% | 0.04990 | 0.38478 | 40 / 71 / 83% | 36 / 136 |
| last change again | 0.09421 | -107.7% | 0.10582 | 0.80122 | 34 / 69 / 81% | 65 / 116 |
| own mean | 0.03722 | +17.9% | 0.04219 | 0.28823 | 39 / 73 / 88% | 32 / 128 |
| sector mean | 0.05333 | -17.6% | 0.05838 | 0.44471 | 43 / 71 / 80% | 28 / 141 |
| pool | 0.04051 | +10.7% | 0.04558 | 0.32430 | 41 / 70 / 83% | 34 / 142 |
| quantile regression | 0.04495 | +0.9% | 0.04953 | 0.37443 | 39 / 71 / 83% | 32 / 140 |
| fade (earlier study) | 0.04208 | +7.2% | 0.04664 | 0.35169 | 42 / 71 / 82% | 36 / 137 |
| simple rule, chosen as it went | 0.04681 | -3.2% | 0.05158 | 0.38863 | 37 / 66 / 82% | 35 / 165 |
| pool, own range | 0.03589 | +20.9% | 0.04558 | 0.23946 | 67 / 88 / 95% | 36 / 32 |
| quantile regression, own range | 0.04248 | +6.4% | 0.04953 | 0.33141 | 36 / 68 / 80% | 57 / 130 |
| pool, errors of the sector | 0.04277 | +5.7% | 0.04558 | 0.34883 | 40 / 65 / 80% | 46 / 162 |
| pool, errors of the last 3 years | 0.04041 | +10.9% | 0.04558 | 0.32857 | 43 / 71 / 83% | 35 / 137 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | +7.2% | +1.1% to +13.0% | +3.3% to +10.9% | 5 of 5 | +7.9% | no clear difference |
| fade (earlier study) | last change again | +55.3% | -7.9% to +115.7% | +39.0% to +71.9% | 5 of 5 | +82.7% |  |
| fade (earlier study) | own mean | -13.0% | -64.9% to +39.4% | -26.2% to +0.1% | 2 of 5 | +69.8% |  |
| fade (earlier study) | sector mean | +21.1% | -0.8% to +41.9% | +14.4% to +27.4% | 5 of 5 | +28.5% |  |
| fade (earlier study) | pool | -3.9% | -15.7% to +8.0% | -8.7% to +1.1% | 2 of 5 | +15.9% |  |
| pool | no change | +10.7% | -5.3% to +26.4% | +3.0% to +17.9% | 4 of 5 | +21.2% | no clear difference |
| pool | last change again | +57.0% | -10.6% to +121.7% | +38.9% to +74.8% | 5 of 5 | +88.6% |  |
| pool | own mean | -8.8% | -48.1% to +31.1% | -19.4% to +1.3% | 3 of 5 | +53.0% |  |
| pool | sector mean | +24.0% | -5.6% to +52.6% | +14.4% to +32.9% | 5 of 5 | +39.0% |  |
| pool, errors of the last 3 years | no change | +10.9% | -4.5% to +26.0% | +3.2% to +18.2% | 5 of 5 | +20.5% | no clear difference |
| pool, errors of the last 3 years | last change again | +57.1% | -10.4% to +121.8% | +38.9% to +75.1% | 5 of 5 | +88.5% |  |
| pool, errors of the last 3 years | own mean | -8.6% | -48.5% to +32.1% | -18.8% to +1.5% | 3 of 5 | +53.9% |  |
| pool, errors of the last 3 years | sector mean | +24.2% | -4.9% to +52.3% | +14.4% to +33.1% | 5 of 5 | +38.2% |  |
| pool, errors of the last 3 years | pool | +0.3% | -1.4% to +1.9% | -0.3% to +0.8% | 1 of 5 | +2.2% |  |
| pool, own range | no change | +20.9% | -8.9% to +49.8% | +11.5% to +29.9% | 4 of 5 | +39.3% | no clear difference |
| pool, own range | last change again | +61.9% | -10.9% to +131.6% | +42.7% to +80.9% | 5 of 5 | +95.4% |  |
| pool, own range | own mean | +3.6% | -20.2% to +27.4% | -4.3% to +11.8% | 4 of 5 | +31.9% |  |
| pool, own range | sector mean | +32.7% | -8.9% to +72.8% | +21.3% to +43.1% | 4 of 5 | +54.7% |  |
| pool, own range | pool | +11.4% | -4.4% to +26.6% | +7.2% to +15.8% | 4 of 5 | +20.7% |  |
| pool, errors of the sector | no change | +5.7% | -9.7% to +21.3% | -1.5% to +12.8% | 3 of 5 | +20.8% | no clear difference |
| pool, errors of the sector | last change again | +54.6% | -12.8% to +119.3% | +37.1% to +72.1% | 5 of 5 | +88.4% |  |
| pool, errors of the sector | own mean | -14.9% | -55.6% to +27.0% | -26.1% to -3.0% | 3 of 5 | +55.3% |  |
| pool, errors of the sector | sector mean | +19.8% | -8.1% to +47.0% | +11.4% to +28.2% | 4 of 5 | +37.0% |  |
| pool, errors of the sector | pool | -5.6% | -10.5% to -0.2% | -8.9% to -2.2% | 0 of 5 | +6.9% |  |
| quantile regression | no change | +0.9% | +0.1% to +1.6% | -1.3% to +2.8% | 5 of 5 | +1.0% | no clear difference |
| quantile regression | last change again | +52.3% | -8.6% to +110.5% | +36.6% to +68.3% | 5 of 5 | +79.7% |  |
| quantile regression | own mean | -20.8% | -78.6% to +38.2% | -35.4% to -6.5% | 2 of 5 | +78.2% |  |
| quantile regression | sector mean | +15.7% | -1.5% to +32.1% | +10.5% to +20.7% | 5 of 5 | +22.5% |  |
| quantile regression | pool | -11.0% | -28.3% to +6.7% | -17.6% to -4.1% | 1 of 5 | +23.4% |  |
| quantile regression, own range | no change | +6.4% | +2.0% to +10.4% | +3.7% to +8.9% | 5 of 5 | +5.6% | no clear difference |
| quantile regression, own range | last change again | +54.9% | -7.0% to +114.0% | +39.3% to +71.2% | 5 of 5 | +81.0% |  |
| quantile regression, own range | own mean | -14.1% | -69.3% to +41.7% | -28.4% to -0.0% | 2 of 5 | +74.3% |  |
| quantile regression, own range | sector mean | +20.3% | +0.2% to +39.4% | +14.8% to +25.5% | 5 of 5 | +26.2% |  |
| quantile regression, own range | pool | -4.9% | -19.9% to +10.2% | -11.3% to +1.7% | 2 of 5 | +20.1% |  |
| simple rule, chosen as it went | no change | -3.2% | -17.1% to +11.0% | -8.7% to +2.3% | 1 of 5 | +18.8% | no clear difference |
| simple rule, chosen as it went | last change again | +50.3% | -11.0% to +109.1% | +34.7% to +65.7% | 5 of 5 | +80.4% |  |
| simple rule, chosen as it went | own mean | -25.7% | -75.9% to +25.8% | -40.6% to -11.7% | 0 of 5 | +68.1% |  |
| simple rule, chosen as it went | sector mean | +12.2% | -14.3% to +38.2% | +5.9% to +18.2% | 4 of 5 | +35.2% |  |
| simple rule, chosen as it went | pool | -15.5% | -31.5% to +1.0% | -24.9% to -6.3% | 0 of 5 | +21.8% |  |

## Operating profit / sales, 1 year ahead: 799 forecasts, 126 companies, 7 fiscal years (FY2019: 70, FY2020: 114, FY2021: 122, FY2022: 123, FY2023: 123, FY2024: 124, FY2025: 123)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.03792 | +0.0% | 0.04364 | 0.31436 | 42 / 73 / 85% | 88 / 127 |
| last change again | 0.04992 | -31.6% | 0.05691 | 0.41338 | 41 / 73 / 82% | 96 / 122 |
| own mean | 0.04227 | -11.5% | 0.04935 | 0.33043 | 34 / 72 / 84% | 89 / 136 |
| sector mean | 0.04006 | -5.6% | 0.04514 | 0.33703 | 43 / 72 / 83% | 81 / 139 |
| pool | 0.03663 | +3.4% | 0.04206 | 0.29793 | 36 / 72 / 85% | 87 / 134 |
| quantile regression | 0.03636 | +4.1% | 0.04123 | 0.30169 | 41 / 73 / 85% | 87 / 132 |
| fade (earlier study) | 0.03654 | +3.6% | 0.04147 | 0.30109 | 39 / 72 / 85% | 84 / 139 |
| simple rule, chosen as it went | 0.03995 | -5.3% | 0.04520 | 0.33285 | 39 / 70 / 83% | 85 / 151 |
| pool, errors of the sector | 0.03676 | +3.1% | 0.04206 | 0.30171 | 37 / 70 / 83% | 96 / 140 |
| pool, errors of the last 3 years | 0.03650 | +3.7% | 0.04206 | 0.30091 | 41 / 74 / 86% | 91 / 119 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | +3.6% | -3.5% to +10.3% | +1.3% to +6.4% | 4 of 7 | +9.5% | no clear difference |
| fade (earlier study) | last change again | +26.8% | +2.0% to +48.5% | +18.1% to +37.5% | 6 of 7 | +31.8% |  |
| fade (earlier study) | own mean | +13.5% | +1.9% to +25.6% | +4.9% to +22.4% | 5 of 7 | +16.2% |  |
| fade (earlier study) | sector mean | +8.8% | -3.4% to +20.2% | +4.6% to +13.0% | 5 of 7 | +16.2% |  |
| fade (earlier study) | pool | +0.3% | -3.4% to +4.0% | -1.7% to +2.2% | 5 of 7 | +5.0% |  |
| pool | no change | +3.4% | -7.1% to +13.3% | +0.2% to +6.8% | 4 of 7 | +13.9% | no clear difference |
| pool | last change again | +26.6% | -0.1% to +50.1% | +17.8% to +37.7% | 6 of 7 | +34.4% |  |
| pool | own mean | +13.3% | +2.5% to +24.5% | +4.8% to +21.9% | 5 of 7 | +15.1% |  |
| pool | sector mean | +8.5% | -6.6% to +22.9% | +3.5% to +13.4% | 5 of 7 | +20.2% |  |
| pool, errors of the last 3 years | no change | +3.7% | -6.7% to +13.5% | +0.1% to +7.3% | 4 of 7 | +13.8% | no clear difference |
| pool, errors of the last 3 years | last change again | +26.9% | -0.1% to +50.6% | +18.1% to +38.0% | 6 of 7 | +34.7% |  |
| pool, errors of the last 3 years | own mean | +13.6% | +2.5% to +25.0% | +4.9% to +22.5% | 5 of 7 | +15.4% |  |
| pool, errors of the last 3 years | sector mean | +8.9% | -6.2% to +23.1% | +3.7% to +13.9% | 6 of 7 | +20.0% |  |
| pool, errors of the last 3 years | pool | +0.4% | -0.4% to +1.1% | -0.6% to +1.3% | 4 of 7 | +1.0% |  |
| pool, errors of the sector | no change | +3.1% | -5.7% to +11.3% | -0.4% to +6.9% | 4 of 7 | +11.6% | no clear difference |
| pool, errors of the sector | last change again | +26.4% | -0.3% to +49.9% | +17.8% to +37.7% | 6 of 7 | +34.4% |  |
| pool, errors of the sector | own mean | +13.0% | +0.6% to +25.8% | +4.9% to +21.4% | 5 of 7 | +17.2% |  |
| pool, errors of the sector | sector mean | +8.2% | -5.1% to +20.8% | +4.1% to +12.7% | 6 of 7 | +17.8% |  |
| pool, errors of the sector | pool | -0.3% | -3.0% to +2.4% | -2.5% to +2.1% | 4 of 7 | +3.7% |  |
| quantile regression | no change | +4.1% | +0.4% to +7.5% | +1.6% to +7.1% | 6 of 7 | +4.9% | no clear difference |
| quantile regression | last change again | +27.2% | +3.4% to +47.9% | +18.9% to +38.0% | 6 of 7 | +30.5% |  |
| quantile regression | own mean | +14.0% | +0.3% to +28.2% | +5.1% to +22.9% | 4 of 7 | +19.1% |  |
| quantile regression | sector mean | +9.2% | -0.3% to +18.2% | +5.5% to +13.0% | 7 of 7 | +12.6% |  |
| quantile regression | pool | +0.7% | -6.4% to +8.2% | -1.7% to +3.4% | 5 of 7 | +10.0% |  |
| simple rule, chosen as it went | no change | -5.3% | -13.4% to +3.5% | -9.3% to -2.0% | 2 of 7 | +11.6% | no clear difference |
| simple rule, chosen as it went | last change again | +20.0% | +1.6% to +36.2% | +11.5% to +30.6% | 6 of 7 | +23.7% |  |
| simple rule, chosen as it went | own mean | +5.5% | -7.7% to +20.2% | -1.9% to +12.5% | 4 of 7 | +19.1% |  |
| simple rule, chosen as it went | sector mean | +0.3% | -10.5% to +11.6% | -4.3% to +4.2% | 5 of 7 | +15.1% |  |
| simple rule, chosen as it went | pool | -9.0% | -20.8% to +4.1% | -14.5% to -3.9% | 2 of 7 | +17.1% |  |

## Operating profit / sales, 2 years ahead: 570 forecasts, 125 companies, 5 fiscal years (FY2021: 82, FY2022: 120, FY2023: 123, FY2024: 123, FY2025: 122)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.06504 | +0.0% | 0.07326 | 0.54066 | 38 / 68 / 82% | 36 / 148 |
| last change again | 0.11592 | -78.2% | 0.12967 | 0.97761 | 32 / 65 / 79% | 66 / 133 |
| own mean | 0.05696 | +12.4% | 0.06360 | 0.45157 | 35 / 63 / 88% | 38 / 171 |
| sector mean | 0.07238 | -11.3% | 0.07906 | 0.61219 | 42 / 66 / 82% | 30 / 161 |
| pool | 0.05940 | +8.7% | 0.06528 | 0.48917 | 36 / 66 / 84% | 33 / 161 |
| quantile regression | 0.06398 | +1.6% | 0.07053 | 0.53380 | 35 / 67 / 83% | 35 / 154 |
| fade (earlier study) | 0.06170 | +5.1% | 0.06699 | 0.51924 | 35 / 65 / 83% | 32 / 169 |
| simple rule, chosen as it went | 0.06750 | -3.8% | 0.07423 | 0.55691 | 32 / 61 / 80% | 35 / 188 |
| pool, errors of the sector | 0.06085 | +6.4% | 0.06528 | 0.50760 | 36 / 63 / 79% | 40 / 169 |
| pool, errors of the last 3 years | 0.05922 | +8.9% | 0.06528 | 0.49281 | 38 / 67 / 84% | 36 / 153 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| fade (earlier study) | no change | +5.1% | -3.5% to +13.6% | +1.7% to +9.0% | 5 of 5 | +11.5% | no clear difference |
| fade (earlier study) | last change again | +46.8% | +9.4% to +80.2% | +32.2% to +63.2% | 5 of 5 | +47.4% |  |
| fade (earlier study) | own mean | -8.3% | -37.9% to +21.4% | -18.5% to +3.2% | 2 of 5 | +39.7% |  |
| fade (earlier study) | sector mean | +14.8% | -2.7% to +31.7% | +8.0% to +21.2% | 4 of 5 | +23.0% |  |
| fade (earlier study) | pool | -3.9% | -8.7% to +1.2% | -7.0% to -0.7% | 1 of 5 | +6.6% |  |
| pool | no change | +8.7% | -4.0% to +21.0% | +3.7% to +14.1% | 5 of 5 | +16.7% | no clear difference |
| pool | last change again | +48.8% | +10.4% to +83.0% | +33.9% to +65.6% | 5 of 5 | +48.6% |  |
| pool | own mean | -4.3% | -30.1% to +21.6% | -13.8% to +7.7% | 2 of 5 | +34.6% |  |
| pool | sector mean | +17.9% | -2.6% to +37.7% | +10.3% to +25.4% | 4 of 5 | +27.0% |  |
| pool, errors of the last 3 years | no change | +8.9% | -3.3% to +20.9% | +3.8% to +14.5% | 5 of 5 | +16.3% | no clear difference |
| pool, errors of the last 3 years | last change again | +48.9% | +10.5% to +83.3% | +33.9% to +65.9% | 5 of 5 | +48.7% |  |
| pool, errors of the last 3 years | own mean | -4.0% | -30.4% to +22.4% | -13.4% to +7.9% | 2 of 5 | +35.3% |  |
| pool, errors of the last 3 years | sector mean | +18.2% | -1.8% to +37.4% | +10.5% to +25.6% | 5 of 5 | +26.3% |  |
| pool, errors of the last 3 years | pool | +0.3% | -0.9% to +1.4% | -0.3% to +0.8% | 1 of 5 | +1.5% |  |
| pool, errors of the sector | no change | +6.4% | -6.0% to +19.0% | +1.4% to +12.3% | 4 of 5 | +16.7% | no clear difference |
| pool, errors of the sector | last change again | +47.5% | +8.8% to +82.3% | +32.9% to +64.3% | 5 of 5 | +49.2% |  |
| pool, errors of the sector | own mean | -6.8% | -34.1% to +20.8% | -16.8% to +5.9% | 2 of 5 | +36.8% |  |
| pool, errors of the sector | sector mean | +15.9% | -3.0% to +34.4% | +9.5% to +22.8% | 5 of 5 | +25.1% |  |
| pool, errors of the sector | pool | -2.4% | -6.2% to +1.7% | -5.1% to +0.4% | 1 of 5 | +5.3% |  |
| quantile regression | no change | +1.6% | -0.8% to +3.8% | -0.2% to +3.8% | 4 of 5 | +3.1% | no clear difference |
| quantile regression | last change again | +44.8% | +5.7% to +79.9% | +30.8% to +60.5% | 5 of 5 | +49.7% |  |
| quantile regression | own mean | -12.3% | -50.0% to +25.3% | -23.5% to -0.6% | 2 of 5 | +50.4% |  |
| quantile regression | sector mean | +11.6% | -0.9% to +23.3% | +5.9% to +16.8% | 4 of 5 | +16.2% |  |
| quantile regression | pool | -7.7% | -19.5% to +4.1% | -12.1% to -3.5% | 0 of 5 | +15.8% |  |
| simple rule, chosen as it went | no change | -3.8% | -10.5% to +3.5% | -9.2% to +1.1% | 1 of 5 | +9.3% | no clear difference |
| simple rule, chosen as it went | last change again | +41.8% | +6.1% to +73.8% | +28.5% to +57.4% | 5 of 5 | +45.3% |  |
| simple rule, chosen as it went | own mean | -18.5% | -52.5% to +16.4% | -30.6% to -7.4% | 0 of 5 | +46.1% |  |
| simple rule, chosen as it went | sector mean | +6.7% | -9.8% to +23.2% | +0.4% to +12.5% | 3 of 5 | +22.1% |  |
| simple rule, chosen as it went | pool | -13.6% | -24.9% to -1.5% | -22.3% to -6.1% | 0 of 5 | +15.7% |  |

## The outcome read other ways (pool, one year ahead; exploratory)

| reading | target | forecasts | fiscal years | skill vs no change | pool's 80% range held | vs last change | vs own mean | vs sector mean |
|---|---|---:|---:|---:|---:|---|---|---|
| as registered | G | 942 | 8 | -0.8% (-8.5% to +6.2%) | 71% | +25.1% (+5.8% to +49.4%) | +3.6% (-0.6% to +6.9%) | +2.1% (-0.8% to +4.3%) |
| as registered | M | 822 | 7 | +3.0% (-6.7% to +12.5%) | 72% | +34.4% (-11.3% to +77.1%) | +14.1% (+1.1% to +27.6%) | +9.9% (-5.8% to +24.8%) |
| year t as known at the origin | G | 942 | 8 | -0.6% (-8.4% to +6.3%) | 71% | +24.9% (+5.9% to +48.7%) | +3.6% (-0.5% to +6.9%) | +2.1% (-0.8% to +4.2%) |
| against the latest figures | G | 942 | 8 | -0.7% (-8.4% to +6.2%) | 72% | +25.2% (+5.9% to +49.5%) | +3.6% (-0.6% to +6.9%) | +2.1% (-0.8% to +4.2%) |
| against the latest figures | M | 822 | 7 | +3.0% (-6.8% to +12.4%) | 73% | +34.3% (-11.4% to +77.1%) | +14.1% (+1.0% to +27.7%) | +9.9% (-5.8% to +24.8%) |
| with the 2021 Japanese-GAAP pairs | G | 1023 | 8 | -2.2% (-9.2% to +5.1%) | 70% | +27.7% (+4.5% to +50.3%) | +2.4% (-1.7% to +6.4%) | +0.7% (-3.5% to +5.0%) |
| without cohort 2020 | G | 812 | 7 | -2.6% (-12.5% to +6.5%) | 76% | +32.5% (+12.8% to +57.0%) | +4.8% (-0.9% to +9.2%) | +2.1% (-1.7% to +5.0%) |
| without cohort 2020 | M | 705 | 6 | +4.0% (-10.8% to +18.4%) | 76% | +42.3% (-17.8% to +98.6%) | +18.7% (+0.9% to +37.2%) | +13.0% (-10.1% to +34.9%) |
| without pairs across a first IFRS 15 year | G | 910 | 8 | -0.9% (-8.6% to +6.3%) | 71% | +25.7% (+6.7% to +49.9%) | +3.6% (-0.7% to +6.9%) | +2.2% (-0.8% to +4.3%) |
| without pairs across a first IFRS 15 year | M | 822 | 7 | +3.0% (-6.7% to +12.5%) | 72% | +34.4% (-11.3% to +77.1%) | +14.1% (+1.1% to +27.6%) | +9.9% (-5.8% to +24.8%) |
| largest 1% of outcomes left out (G) | G | 932 | 8 | -0.7% (-9.0% to +6.7%) | 72% | +28.1% (+6.7% to +55.6%) | +4.1% (-0.7% to +7.7%) | +2.3% (-1.2% to +4.9%) |
| largest 1% of outcomes left out (M) | M | 813 | 7 | +4.4% (-5.7% to +14.0%) | 73% | +37.6% (-10.9% to +82.7%) | +14.7% (+0.2% to +29.9%) | +12.0% (-4.4% to +27.2%) |

## What was and was not scored

| target, horizon | filings | no forecast (why) | forecasts made | outcome not there yet | not comparable | no range yet | thin first year | scored |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| G1 | 1332 | short_history 10 | 1322 | 140 | 85 | 144 | 11 | 942 |
| G2 | 1332 | short_history 10 | 1322 | 280 | 169 | 271 | 11 | 591 |
| M1 | 1332 | no_base_year 6, short_history 247 | 1079 | 131 | 2 | 113 | 11 | 822 |
| M2 | 1332 | no_base_year 6, short_history 247 | 1079 | 261 | 2 | 214 | 11 | 591 |
| P1 | 1332 | no_base_year 41, short_history 250 | 1041 | 130 | 2 | 99 | 11 | 799 |
| P2 | 1332 | no_base_year 41, short_history 250 | 1041 | 258 | 2 | 200 | 11 | 570 |
