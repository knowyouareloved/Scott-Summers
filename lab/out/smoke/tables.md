# Lab results (SYNTHETIC PANEL: made-up companies, not a finding)

panel `c0679afbd946` · protocol `a44cd1b5a44b` · review `169c257f0418` · constants `317387aa381a` · fade not run

## The two confirmatory tests (pool against all four simple rules, one year ahead)

| target | p (largest of four, by fiscal years) | passes Holm | verdict |
|---|---:|---|---|
| Revenue growth | 1.000 | no | **no clear difference** |
| Operating margin | 0.232 | no | **no clear difference** |

## What ships

| target | horizon | method | its 80% range held | range shown |
|---|---:|---|---:|---|
| Revenue growth | 1 | simple rule, chosen as it went | 76.3% | yes |
| Revenue growth | 2 | simple rule, chosen as it went | 84.5% | yes |
| Operating margin | 1 | simple rule, chosen as it went | 75.8% | yes |
| Operating margin | 2 | simple rule, chosen as it went | 71.1% | yes |
| Operating profit / sales | 1 | simple rule, chosen as it went | 73.9% | yes |
| Operating profit / sales | 2 | simple rule, chosen as it went | 83.9% | yes |

## Revenue growth, 1 year ahead: 253 forecasts, 44 companies, 7 fiscal years (FY2019: 40, FY2020: 41, FY2021: 20, FY2022: 29, FY2023: 39, FY2024: 42, FY2025: 42)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.05673 | +0.0% | 0.07546 | 0.38915 | 46 / 79 / 88% | 30 / 24 |
| last change again | 0.06775 | -19.4% | 0.08218 | 0.50138 | 51 / 79 / 89% | 28 / 26 |
| own mean | 0.05303 | +6.5% | 0.06678 | 0.36504 | 48 / 80 / 90% | 27 / 24 |
| sector mean | 0.05227 | +7.9% | 0.06561 | 0.36312 | 44 / 76 / 91% | 30 / 31 |
| pool | 0.05308 | +6.4% | 0.06647 | 0.36726 | 47 / 76 / 89% | 29 / 32 |
| quantile regression | 0.05384 | +5.1% | 0.06621 | 0.37214 | 45 / 76 / 88% | 36 / 24 |
| simple rule, chosen as it went | 0.05386 | +5.1% | 0.06839 | 0.36691 | 42 / 76 / 89% | 30 / 30 |
| pool, own range | 0.05129 | +9.6% | 0.06647 | 0.34394 | 52 / 82 / 88% | 22 / 23 |
| quantile regression, own range | 0.05242 | +7.6% | 0.06621 | 0.37206 | 44 / 72 / 84% | 34 / 36 |
| pool, errors of the sector | 0.05526 | +2.6% | 0.06647 | 0.40905 | 49 / 77 / 89% | 28 / 30 |
| pool, errors of the last 3 years | 0.05431 | +4.3% | 0.06647 | 0.40478 | 54 / 78 / 89% | 26 / 29 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +6.4% | -18.2% to +22.9% | -1.6% to +15.8% | 5 of 7 | +28.1% | no clear difference |
| pool | last change again | +21.6% | -7.5% to +66.1% | +14.2% to +29.4% | 6 of 7 | +50.5% |  |
| pool | own mean | -0.1% | -22.1% to +16.0% | -4.0% to +4.3% | 5 of 7 | +26.1% |  |
| pool | sector mean | -1.6% | -21.4% to +12.1% | -4.4% to +1.5% | 6 of 7 | +23.0% |  |
| pool, errors of the last 3 years | no change | +4.3% | -20.3% to +20.9% | -3.5% to +13.8% | 4 of 7 | +28.2% | no clear difference |
| pool, errors of the last 3 years | last change again | +19.8% | -10.0% to +65.1% | +12.0% to +27.8% | 5 of 7 | +51.5% |  |
| pool, errors of the last 3 years | own mean | -2.4% | -23.3% to +12.8% | -6.4% to +2.1% | 4 of 7 | +24.7% |  |
| pool, errors of the last 3 years | sector mean | -3.9% | -23.0% to +9.2% | -7.3% to +0.1% | 4 of 7 | +22.1% |  |
| pool, errors of the last 3 years | pool | -2.3% | -6.7% to +2.3% | -3.6% to -0.8% | 2 of 7 | +6.2% |  |
| pool, own range | no change | +9.6% | -13.5% to +25.2% | +1.4% to +19.1% | 5 of 7 | +26.6% | no clear difference |
| pool, own range | last change again | +24.3% | -5.7% to +70.2% | +17.3% to +31.5% | 6 of 7 | +52.0% |  |
| pool, own range | own mean | +3.3% | -16.6% to +17.9% | -1.5% to +8.3% | 5 of 7 | +23.6% |  |
| pool, own range | sector mean | +1.9% | -15.8% to +14.1% | -1.8% to +6.0% | 6 of 7 | +20.5% |  |
| pool, own range | pool | +3.4% | +1.3% to +6.2% | +1.9% to +4.9% | 7 of 7 | +3.4% |  |
| pool, errors of the sector | no change | +2.6% | -26.0% to +21.6% | -6.8% to +13.3% | 4 of 7 | +32.6% | no clear difference |
| pool, errors of the sector | last change again | +18.4% | -8.7% to +59.7% | +12.1% to +25.0% | 6 of 7 | +46.9% |  |
| pool, errors of the sector | own mean | -4.2% | -28.2% to +12.2% | -9.9% to +1.7% | 3 of 7 | +27.7% |  |
| pool, errors of the sector | sector mean | -5.7% | -28.5% to +9.4% | -11.2% to -0.1% | 4 of 7 | +25.9% |  |
| pool, errors of the sector | pool | -4.1% | -10.9% to +1.2% | -7.5% to -0.9% | 1 of 7 | +8.3% |  |
| quantile regression | no change | +5.1% | -14.0% to +17.5% | -2.1% to +14.0% | 5 of 7 | +21.5% | no clear difference |
| quantile regression | last change again | +20.5% | -11.5% to +69.2% | +12.0% to +28.9% | 5 of 7 | +55.3% |  |
| quantile regression | own mean | -1.5% | -19.1% to +11.7% | -6.1% to +3.1% | 4 of 7 | +21.1% |  |
| quantile regression | sector mean | -3.0% | -18.2% to +7.7% | -5.9% to +0.5% | 3 of 7 | +17.7% |  |
| quantile regression | pool | -1.4% | -7.4% to +6.1% | -3.9% to +0.9% | 4 of 7 | +9.3% |  |
| quantile regression, own range | no change | +7.6% | -17.2% to +23.9% | +0.1% to +16.2% | 5 of 7 | +28.1% | no clear difference |
| quantile regression, own range | last change again | +22.6% | -6.5% to +66.8% | +14.3% to +30.9% | 6 of 7 | +50.2% |  |
| quantile regression, own range | own mean | +1.1% | -21.3% to +17.3% | -3.3% to +5.7% | 5 of 7 | +26.5% |  |
| quantile regression, own range | sector mean | -0.3% | -20.9% to +13.8% | -2.9% to +2.3% | 6 of 7 | +23.8% |  |
| quantile regression, own range | pool | +1.3% | -2.5% to +4.7% | -1.0% to +3.3% | 4 of 7 | +4.9% |  |
| simple rule, chosen as it went | no change | +5.1% | -3.6% to +11.8% | -0.8% to +12.1% | 4 of 7 | +10.5% | no clear difference |
| simple rule, chosen as it went | last change again | +20.5% | -18.6% to +80.2% | +10.7% to +29.9% | 5 of 7 | +67.7% |  |
| simple rule, chosen as it went | own mean | -1.6% | -6.9% to +4.4% | -6.8% to +3.4% | 3 of 7 | +7.7% |  |
| simple rule, chosen as it went | sector mean | -3.0% | -8.1% to +2.6% | -6.2% to -0.5% | 0 of 7 | +7.4% |  |
| simple rule, chosen as it went | pool | -1.5% | -16.7% to +20.5% | -5.6% to +2.3% | 1 of 7 | +25.5% |  |

## Revenue growth, 2 years ahead: 129 forecasts, 43 companies, 4 fiscal years (FY2021: 20, FY2023: 28, FY2024: 39, FY2025: 42)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.07720 | +0.0% | 0.11085 | 0.50094 | 58 / 87 / 95% | 8 / 9 |
| last change again | 0.11006 | -42.6% | 0.13289 | 0.83684 | 49 / 84 / 90% | 11 / 10 |
| own mean | 0.06918 | +10.4% | 0.08860 | 0.42710 | 50 / 89 / 97% | 7 / 7 |
| sector mean | 0.06935 | +10.2% | 0.09071 | 0.41369 | 47 / 84 / 95% | 8 / 12 |
| pool | 0.06847 | +11.3% | 0.08851 | 0.42327 | 48 / 88 / 96% | 8 / 7 |
| quantile regression | 0.06795 | +12.0% | 0.08437 | 0.45943 | 54 / 87 / 95% | 14 / 3 |
| simple rule, chosen as it went | 0.07609 | +1.4% | 0.09787 | 0.48658 | 52 / 84 / 95% | 9 / 11 |
| pool, own range | 0.06388 | +17.3% | 0.08851 | 0.37528 | 57 / 87 / 95% | 10 / 7 |
| quantile regression, own range | 0.06492 | +15.9% | 0.08437 | 0.39297 | 51 / 81 / 91% | 15 / 10 |
| pool, errors of the sector | 0.06934 | +10.2% | 0.08851 | 0.43411 | 45 / 84 / 92% | 9 / 11 |
| pool, errors of the last 3 years | 0.07085 | +8.2% | 0.08851 | 0.47217 | 54 / 90 / 97% | 6 / 7 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +11.3% | -24.8% to +54.7% | -2.9% to +28.6% | 3 of 4 | +52.0% | no clear difference |
| pool | last change again | +37.8% | -32.1% to +111.3% | +18.7% to +59.7% | 4 of 4 | +93.8% |  |
| pool | own mean | +1.0% | -16.3% to +18.1% | -7.3% to +10.9% | 2 of 4 | +22.5% |  |
| pool | sector mean | +1.3% | -2.0% to +5.2% | -0.9% to +3.7% | 3 of 4 | +4.8% |  |
| pool, errors of the last 3 years | no change | +8.2% | -30.4% to +55.0% | -5.9% to +26.0% | 2 of 4 | +55.9% | no clear difference |
| pool, errors of the last 3 years | last change again | +35.6% | -35.5% to +110.9% | +16.2% to +57.7% | 4 of 4 | +95.7% |  |
| pool, errors of the last 3 years | own mean | -2.4% | -19.9% to +15.8% | -10.9% to +7.7% | 1 of 4 | +23.3% |  |
| pool, errors of the last 3 years | sector mean | -2.2% | -10.7% to +8.0% | -4.9% to +0.9% | 2 of 4 | +12.2% |  |
| pool, errors of the last 3 years | pool | -3.5% | -10.5% to +4.6% | -5.3% to -1.5% | 0 of 4 | +9.9% |  |
| pool, own range | no change | +17.3% | -16.5% to +58.1% | +4.0% to +33.9% | 4 of 4 | +48.8% | no clear difference |
| pool, own range | last change again | +42.0% | -30.0% to +117.4% | +22.7% to +64.2% | 4 of 4 | +96.3% |  |
| pool, own range | own mean | +7.7% | -12.8% to +27.7% | -0.8% to +17.9% | 3 of 4 | +26.4% |  |
| pool, own range | sector mean | +7.9% | +6.0% to +10.2% | +4.9% to +10.9% | 4 of 4 | +2.7% |  |
| pool, own range | pool | +6.7% | +3.2% to +10.0% | +4.4% to +9.0% | 4 of 4 | +4.5% |  |
| pool, errors of the sector | no change | +10.2% | -26.3% to +54.4% | -4.7% to +27.9% | 3 of 4 | +52.8% | no clear difference |
| pool, errors of the sector | last change again | +37.0% | -32.9% to +110.8% | +17.8% to +58.7% | 4 of 4 | +94.0% |  |
| pool, errors of the sector | own mean | -0.2% | -17.9% to +17.7% | -9.1% to +9.8% | 2 of 4 | +23.3% |  |
| pool, errors of the sector | sector mean | +0.0% | -4.3% to +5.5% | -2.9% to +3.1% | 2 of 4 | +6.4% |  |
| pool, errors of the sector | pool | -1.3% | -3.4% to +1.4% | -3.1% to +0.5% | 0 of 4 | +3.1% |  |
| quantile regression | no change | +12.0% | -16.7% to +43.1% | -1.2% to +28.6% | 3 of 4 | +39.1% | no clear difference |
| quantile regression | last change again | +38.3% | -33.1% to +109.8% | +20.0% to +59.6% | 4 of 4 | +93.4% |  |
| quantile regression | own mean | +1.8% | -29.4% to +27.4% | -6.2% to +11.1% | 3 of 4 | +37.1% |  |
| quantile regression | sector mean | +2.0% | -17.2% to +16.5% | -3.5% to +7.8% | 2 of 4 | +22.0% |  |
| quantile regression | pool | +0.8% | -21.5% to +17.6% | -3.9% to +5.9% | 2 of 4 | +25.5% |  |
| quantile regression, own range | no change | +15.9% | -19.2% to +54.5% | +3.5% to +31.0% | 3 of 4 | +48.2% | no clear difference |
| quantile regression, own range | last change again | +41.0% | -25.8% to +108.7% | +22.7% to +62.2% | 4 of 4 | +87.9% |  |
| quantile regression, own range | own mean | +6.2% | -17.3% to +25.1% | -2.2% to +15.3% | 3 of 4 | +27.7% |  |
| quantile regression, own range | sector mean | +6.4% | -10.5% to +19.7% | -0.4% to +13.4% | 2 of 4 | +19.8% |  |
| quantile regression, own range | pool | +5.2% | -13.3% to +19.3% | -1.5% to +11.8% | 2 of 4 | +21.3% |  |
| simple rule, chosen as it went | no change | +1.4% | -22.3% to +21.5% | -13.7% to +17.3% | 2 of 4 | +28.6% | no clear difference |
| simple rule, chosen as it went | last change again | +30.9% | -52.1% to +109.7% | +9.8% to +53.1% | 3 of 4 | +105.8% |  |
| simple rule, chosen as it went | own mean | -10.0% | -69.2% to +36.7% | -18.8% to -2.9% | 1 of 4 | +69.3% |  |
| simple rule, chosen as it went | sector mean | -9.7% | -56.4% to +25.3% | -21.9% to +0.6% | 1 of 4 | +53.4% |  |
| simple rule, chosen as it went | pool | -11.1% | -61.8% to +27.2% | -24.8% to +0.1% | 1 of 4 | +58.2% |  |

## Operating margin, 1 year ahead: 231 forecasts, 42 companies, 6 fiscal years (FY2020: 38, FY2021: 40, FY2022: 37, FY2023: 37, FY2024: 39, FY2025: 40)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.02474 | +0.0% | 0.03011 | 0.17573 | 43 / 77 / 87% | 24 / 29 |
| last change again | 0.03717 | -50.3% | 0.04449 | 0.27716 | 50 / 78 / 88% | 24 / 26 |
| own mean | 0.02708 | -9.4% | 0.03329 | 0.18967 | 37 / 75 / 87% | 21 / 37 |
| sector mean | 0.02666 | -7.8% | 0.03255 | 0.19289 | 44 / 76 / 87% | 26 / 29 |
| pool | 0.02291 | +7.4% | 0.02788 | 0.16386 | 43 / 78 / 86% | 23 / 27 |
| quantile regression | 0.02359 | +4.7% | 0.02890 | 0.16541 | 45 / 77 / 87% | 23 / 30 |
| simple rule, chosen as it went | 0.02668 | -7.8% | 0.03212 | 0.18931 | 42 / 76 / 86% | 24 / 32 |
| pool, own range | 0.02234 | +9.7% | 0.02788 | 0.15807 | 59 / 85 / 91% | 20 / 15 |
| quantile regression, own range | 0.02302 | +6.9% | 0.02890 | 0.16135 | 49 / 73 / 84% | 25 / 38 |
| pool, errors of the sector | 0.02352 | +4.9% | 0.02788 | 0.17253 | 48 / 77 / 85% | 22 / 31 |
| pool, errors of the last 3 years | 0.02306 | +6.8% | 0.02788 | 0.17221 | 47 / 79 / 86% | 21 / 28 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +7.4% | -6.5% to +21.1% | +3.5% to +11.6% | 4 of 6 | +18.8% | no clear difference |
| pool | last change again | +38.4% | -15.1% to +90.7% | +28.2% to +49.6% | 5 of 6 | +71.8% |  |
| pool | own mean | +15.4% | +1.2% to +29.2% | +7.0% to +24.9% | 5 of 6 | +19.0% |  |
| pool | sector mean | +14.1% | -7.7% to +35.7% | +7.3% to +21.9% | 4 of 6 | +29.5% |  |
| pool, errors of the last 3 years | no change | +6.8% | -7.5% to +20.8% | +2.3% to +11.3% | 3 of 6 | +19.2% | no clear difference |
| pool, errors of the last 3 years | last change again | +38.0% | -15.4% to +90.1% | +27.4% to +49.4% | 5 of 6 | +71.6% |  |
| pool, errors of the last 3 years | own mean | +14.8% | -0.6% to +29.8% | +6.3% to +24.5% | 5 of 6 | +20.6% |  |
| pool, errors of the last 3 years | sector mean | +13.5% | -8.3% to +35.1% | +6.3% to +21.4% | 4 of 6 | +29.5% |  |
| pool, errors of the last 3 years | pool | -0.6% | -4.2% to +2.8% | -1.9% to +0.6% | 3 of 6 | +4.8% |  |
| pool, own range | no change | +9.7% | -9.8% to +28.9% | +5.7% to +13.7% | 4 of 6 | +26.2% | no clear difference |
| pool, own range | last change again | +39.9% | -17.4% to +96.0% | +29.5% to +50.9% | 5 of 6 | +77.0% |  |
| pool, own range | own mean | +17.5% | +4.5% to +30.0% | +9.2% to +27.0% | 5 of 6 | +17.3% |  |
| pool, own range | sector mean | +16.2% | -10.6% to +42.7% | +9.6% to +23.4% | 4 of 6 | +36.2% |  |
| pool, own range | pool | +2.5% | -4.8% to +9.6% | +0.5% to +4.4% | 3 of 6 | +9.8% |  |
| pool, errors of the sector | no change | +4.9% | -9.6% to +19.4% | +1.5% to +8.6% | 3 of 6 | +19.7% | no clear difference |
| pool, errors of the sector | last change again | +36.7% | -17.3% to +89.7% | +27.1% to +47.7% | 5 of 6 | +72.6% |  |
| pool, errors of the sector | own mean | +13.1% | -0.7% to +26.6% | +4.5% to +23.1% | 5 of 6 | +18.6% |  |
| pool, errors of the sector | sector mean | +11.8% | -10.7% to +34.1% | +5.9% to +18.5% | 4 of 6 | +30.4% |  |
| pool, errors of the sector | pool | -2.6% | -5.4% to +0.1% | -4.7% to -0.6% | 0 of 6 | +3.7% |  |
| quantile regression | no change | +4.7% | -2.5% to +11.8% | +1.6% to +7.9% | 4 of 6 | +9.7% | no clear difference |
| quantile regression | last change again | +36.5% | -12.3% to +84.4% | +27.2% to +46.6% | 5 of 6 | +65.7% |  |
| quantile regression | own mean | +12.9% | -6.4% to +31.9% | +3.3% to +23.3% | 4 of 6 | +26.0% |  |
| quantile regression | sector mean | +11.5% | -3.7% to +26.7% | +6.1% to +18.0% | 4 of 6 | +20.6% |  |
| quantile regression | pool | -2.9% | -10.8% to +5.0% | -5.6% to -0.3% | 4 of 6 | +10.7% |  |
| quantile regression, own range | no change | +6.9% | -3.7% to +17.5% | +3.0% to +11.2% | 5 of 6 | +14.4% | no clear difference |
| quantile regression, own range | last change again | +38.1% | -13.5% to +88.6% | +28.3% to +48.4% | 6 of 6 | +69.3% |  |
| quantile regression, own range | own mean | +15.0% | -2.4% to +32.0% | +5.5% to +25.5% | 5 of 6 | +23.3% |  |
| quantile regression, own range | sector mean | +13.6% | -4.7% to +31.9% | +7.6% to +21.0% | 5 of 6 | +24.8% |  |
| quantile regression, own range | pool | -0.5% | -6.1% to +5.2% | -3.3% to +2.1% | 2 of 6 | +7.7% |  |
| simple rule, chosen as it went | no change | -7.8% | -19.6% to +4.3% | -11.5% to -4.4% | 1 of 6 | +16.2% | no clear difference |
| simple rule, chosen as it went | last change again | +28.2% | -12.9% to +68.7% | +21.1% to +35.8% | 4 of 6 | +55.4% |  |
| simple rule, chosen as it went | own mean | +1.5% | -28.9% to +32.0% | -8.5% to +12.2% | 3 of 6 | +41.4% |  |
| simple rule, chosen as it went | sector mean | -0.1% | -11.0% to +11.2% | -4.1% to +3.3% | 3 of 6 | +15.0% |  |
| simple rule, chosen as it went | pool | -16.4% | -41.3% to +9.0% | -23.6% to -9.9% | 2 of 6 | +34.2% |  |

## Operating margin, 2 years ahead: 149 forecasts, 40 companies, 4 fiscal years (FY2022: 37, FY2023: 36, FY2024: 37, FY2025: 39)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.03093 | +0.0% | 0.03672 | 0.21035 | 40 / 75 / 87% | 5 / 32 |
| last change again | 0.06832 | -120.9% | 0.08451 | 0.49851 | 46 / 68 / 87% | 23 / 25 |
| own mean | 0.02424 | +21.6% | 0.02710 | 0.16477 | 42 / 81 / 98% | 4 / 25 |
| sector mean | 0.03645 | -17.8% | 0.04433 | 0.24788 | 40 / 78 / 89% | 6 / 27 |
| pool | 0.02493 | +19.4% | 0.02804 | 0.17366 | 42 / 79 / 91% | 5 / 26 |
| quantile regression | 0.02842 | +8.1% | 0.03306 | 0.18905 | 42 / 80 / 87% | 2 / 28 |
| simple rule, chosen as it went | 0.03161 | -2.2% | 0.03593 | 0.21045 | 36 / 71 / 87% | 6 / 37 |
| pool, own range | 0.02173 | +29.7% | 0.02804 | 0.14148 | 64 / 91 / 96% | 5 / 9 |
| quantile regression, own range | 0.02584 | +16.5% | 0.03306 | 0.16045 | 38 / 69 / 87% | 10 / 36 |
| pool, errors of the sector | 0.02494 | +19.4% | 0.02804 | 0.17150 | 42 / 77 / 91% | 6 / 29 |
| pool, errors of the last 3 years | 0.02493 | +19.4% | 0.02804 | 0.17813 | 45 / 81 / 91% | 6 / 23 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +19.4% | -5.7% to +44.9% | +10.2% to +29.6% | 4 of 4 | +33.1% | no clear difference |
| pool | last change again | +63.5% | -24.8% to +152.7% | +45.3% to +83.2% | 4 of 4 | +116.0% |  |
| pool | own mean | -2.8% | -56.9% to +50.8% | -20.9% to +13.8% | 3 of 4 | +70.4% |  |
| pool | sector mean | +31.6% | -9.2% to +73.1% | +15.7% to +50.3% | 4 of 4 | +53.8% |  |
| pool, errors of the last 3 years | no change | +19.4% | -5.6% to +44.7% | +10.0% to +30.0% | 4 of 4 | +32.9% | no clear difference |
| pool, errors of the last 3 years | last change again | +63.5% | -24.5% to +152.3% | +45.2% to +83.2% | 4 of 4 | +115.6% |  |
| pool, errors of the last 3 years | own mean | -2.8% | -57.5% to +51.2% | -20.7% to +14.0% | 3 of 4 | +71.0% |  |
| pool, errors of the last 3 years | sector mean | +31.6% | -9.2% to +73.0% | +15.2% to +50.8% | 4 of 4 | +53.7% |  |
| pool, errors of the last 3 years | pool | +0.0% | -6.5% to +6.4% | -1.7% to +1.9% | 2 of 4 | +8.4% |  |
| pool, own range | no change | +29.7% | -8.9% to +69.0% | +19.3% to +41.0% | 4 of 4 | +50.9% | no clear difference |
| pool, own range | last change again | +68.2% | -26.3% to +163.6% | +49.2% to +88.8% | 4 of 4 | +124.1% |  |
| pool, own range | own mean | +10.4% | -26.5% to +46.9% | -4.0% to +25.1% | 3 of 4 | +48.0% |  |
| pool, own range | sector mean | +40.4% | -11.5% to +93.1% | +23.0% to +60.3% | 4 of 4 | +68.4% |  |
| pool, own range | pool | +12.8% | -4.1% to +30.0% | +7.0% to +19.7% | 4 of 4 | +22.3% |  |
| pool, errors of the sector | no change | +19.4% | -6.3% to +45.5% | +10.6% to +29.4% | 4 of 4 | +33.9% | no clear difference |
| pool, errors of the sector | last change again | +63.5% | -25.0% to +152.9% | +45.5% to +82.8% | 4 of 4 | +116.3% |  |
| pool, errors of the sector | own mean | -2.9% | -57.0% to +50.9% | -21.3% to +14.3% | 3 of 4 | +70.5% |  |
| pool, errors of the sector | sector mean | +31.6% | -9.5% to +73.4% | +15.7% to +50.2% | 4 of 4 | +54.2% |  |
| pool, errors of the sector | pool | -0.0% | -3.7% to +3.7% | -1.8% to +1.7% | 1 of 4 | +4.9% |  |
| quantile regression | no change | +8.1% | -4.5% to +20.7% | +0.5% to +16.6% | 4 of 4 | +16.5% | no clear difference |
| quantile regression | last change again | +58.4% | -24.3% to +141.8% | +41.0% to +76.8% | 4 of 4 | +108.6% |  |
| quantile regression | own mean | -17.2% | -89.2% to +53.8% | -39.1% to +2.7% | 2 of 4 | +93.5% |  |
| quantile regression | sector mean | +22.0% | -6.4% to +50.8% | +8.0% to +38.4% | 4 of 4 | +37.4% |  |
| quantile regression | pool | -14.0% | -33.9% to +5.4% | -19.8% to -8.8% | 1 of 4 | +25.7% |  |
| quantile regression, own range | no change | +16.5% | -4.4% to +37.7% | +7.8% to +26.1% | 4 of 4 | +27.5% | no clear difference |
| quantile regression, own range | last change again | +62.2% | -24.2% to +149.4% | +44.5% to +80.7% | 4 of 4 | +113.5% |  |
| quantile regression, own range | own mean | -6.6% | -66.4% to +52.7% | -28.0% to +13.2% | 3 of 4 | +77.8% |  |
| quantile regression, own range | sector mean | +29.1% | -8.0% to +66.9% | +14.3% to +46.8% | 4 of 4 | +49.0% |  |
| quantile regression, own range | pool | -3.6% | -9.3% to +2.0% | -8.7% to +0.9% | 0 of 4 | +7.4% |  |
| simple rule, chosen as it went | no change | -2.2% | -9.5% to +5.4% | -7.7% to +3.7% | 1 of 4 | +9.8% | no clear difference |
| simple rule, chosen as it went | last change again | +53.7% | -25.1% to +133.4% | +37.5% to +69.8% | 4 of 4 | +103.6% |  |
| simple rule, chosen as it went | own mean | -30.4% | -112.7% to +51.3% | -53.9% to -7.8% | 1 of 4 | +107.2% |  |
| simple rule, chosen as it went | sector mean | +13.3% | -10.7% to +37.9% | +3.1% to +24.6% | 3 of 4 | +31.8% |  |
| simple rule, chosen as it went | pool | -26.8% | -54.4% to +0.7% | -41.9% to -12.9% | 0 of 4 | +36.1% |  |

## Operating profit / sales, 1 year ahead: 230 forecasts, 42 companies, 6 fiscal years (FY2020: 37, FY2021: 40, FY2022: 37, FY2023: 37, FY2024: 39, FY2025: 40)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.02607 | +0.0% | 0.03262 | 0.17890 | 49 / 77 / 87% | 28 / 26 |
| last change again | 0.03647 | -39.9% | 0.04421 | 0.26527 | 49 / 78 / 88% | 25 / 26 |
| own mean | 0.02829 | -8.5% | 0.03505 | 0.19433 | 40 / 79 / 87% | 22 / 26 |
| sector mean | 0.02808 | -7.7% | 0.03490 | 0.19590 | 48 / 76 / 87% | 31 / 25 |
| pool | 0.02433 | +6.7% | 0.03013 | 0.16619 | 50 / 78 / 85% | 24 / 26 |
| quantile regression | 0.02495 | +4.3% | 0.03096 | 0.17106 | 49 / 78 / 87% | 25 / 26 |
| simple rule, chosen as it went | 0.02828 | -8.5% | 0.03421 | 0.19532 | 44 / 74 / 85% | 27 / 33 |
| pool, errors of the sector | 0.02470 | +5.3% | 0.03013 | 0.17063 | 52 / 78 / 87% | 23 / 28 |
| pool, errors of the last 3 years | 0.02448 | +6.1% | 0.03013 | 0.17408 | 50 / 78 / 86% | 23 / 27 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +6.7% | -2.6% to +15.7% | +2.6% to +10.7% | 5 of 6 | +12.5% | no clear difference |
| pool | last change again | +33.3% | -11.7% to +77.2% | +25.0% to +41.9% | 5 of 6 | +60.3% |  |
| pool | own mean | +14.0% | -1.9% to +29.6% | +5.5% to +23.3% | 5 of 6 | +21.4% |  |
| pool | sector mean | +13.3% | -6.8% to +33.2% | +6.9% to +20.4% | 4 of 6 | +27.1% |  |
| pool, errors of the last 3 years | no change | +6.1% | -4.2% to +16.0% | +1.7% to +10.4% | 4 of 6 | +13.7% | no clear difference |
| pool, errors of the last 3 years | last change again | +32.9% | -11.8% to +76.3% | +24.3% to +41.8% | 5 of 6 | +59.8% |  |
| pool, errors of the last 3 years | own mean | +13.5% | -3.8% to +30.3% | +5.2% to +22.9% | 5 of 6 | +23.1% |  |
| pool, errors of the last 3 years | sector mean | +12.8% | -7.2% to +32.5% | +6.0% to +20.3% | 4 of 6 | +27.0% |  |
| pool, errors of the last 3 years | pool | -0.6% | -4.4% to +3.0% | -1.6% to +0.3% | 2 of 6 | +5.0% |  |
| pool, errors of the sector | no change | +5.3% | -4.6% to +14.9% | +1.5% to +9.1% | 5 of 6 | +13.3% | no clear difference |
| pool, errors of the sector | last change again | +32.3% | -12.9% to +76.3% | +24.3% to +41.1% | 5 of 6 | +60.6% |  |
| pool, errors of the sector | own mean | +12.7% | -2.8% to +28.0% | +4.3% to +22.3% | 5 of 6 | +20.9% |  |
| pool, errors of the sector | sector mean | +12.0% | -8.6% to +32.4% | +6.0% to +18.3% | 4 of 6 | +27.8% |  |
| pool, errors of the sector | pool | -1.5% | -3.9% to +0.9% | -3.3% to +0.4% | 1 of 6 | +3.3% |  |
| quantile regression | no change | +4.3% | -0.3% to +8.7% | +0.9% to +7.8% | 5 of 6 | +6.1% | no clear difference |
| quantile regression | last change again | +31.6% | -9.2% to +71.4% | +24.1% to +39.8% | 5 of 6 | +54.7% |  |
| quantile regression | own mean | +11.8% | -9.4% to +32.8% | +2.4% to +22.6% | 4 of 6 | +28.7% |  |
| quantile regression | sector mean | +11.1% | -2.8% to +24.9% | +5.8% to +17.2% | 4 of 6 | +18.8% |  |
| quantile regression | pool | -2.5% | -9.9% to +4.9% | -4.7% to -0.2% | 4 of 6 | +10.0% |  |
| simple rule, chosen as it went | no change | -8.5% | -21.1% to +4.6% | -12.9% to -4.2% | 1 of 6 | +17.4% | no clear difference |
| simple rule, chosen as it went | last change again | +22.5% | -12.3% to +56.7% | +15.5% to +29.8% | 4 of 6 | +46.8% |  |
| simple rule, chosen as it went | own mean | +0.1% | -27.6% to +28.1% | -8.9% to +9.8% | 3 of 6 | +37.9% |  |
| simple rule, chosen as it went | sector mean | -0.7% | -15.2% to +14.1% | -5.9% to +4.2% | 2 of 6 | +19.9% |  |
| simple rule, chosen as it went | pool | -16.2% | -37.7% to +6.1% | -24.1% to -9.1% | 1 of 6 | +29.7% |  |

## Operating profit / sales, 2 years ahead: 149 forecasts, 40 companies, 4 fiscal years (FY2022: 37, FY2023: 36, FY2024: 37, FY2025: 39)

| entry | CRPS | skill vs no change | abs. error of the middle | interval score 80% | inside 50 / 80 / 90% | below / above the 80% range |
|---|---:|---:|---:|---:|---:|---:|
| no change | 0.03300 | +0.0% | 0.04052 | 0.21846 | 50 / 88 / 96% | 2 / 16 |
| last change again | 0.07030 | -113.0% | 0.08788 | 0.50664 | 48 / 74 / 83% | 17 / 22 |
| own mean | 0.02852 | +13.6% | 0.03283 | 0.19352 | 43 / 87 / 97% | 7 / 12 |
| sector mean | 0.04092 | -24.0% | 0.05058 | 0.26750 | 44 / 82 / 91% | 11 / 16 |
| pool | 0.02951 | +10.6% | 0.03393 | 0.20093 | 48 / 86 / 97% | 6 / 15 |
| quantile regression | 0.03237 | +1.9% | 0.03836 | 0.21618 | 44 / 82 / 96% | 5 / 22 |
| simple rule, chosen as it went | 0.03374 | -2.2% | 0.03979 | 0.21728 | 47 / 84 / 95% | 4 / 20 |
| pool, errors of the sector | 0.02940 | +10.9% | 0.03393 | 0.20231 | 50 / 81 / 95% | 8 / 20 |
| pool, errors of the last 3 years | 0.02966 | +10.1% | 0.03393 | 0.21004 | 49 / 87 / 97% | 8 / 11 |

| entry | against | CRPS saved | interval over fiscal years | interval over companies | years won | smallest edge this test finds 8 times in 10 | verdict |
|---|---|---:|---|---|---:|---:|---|
| pool | no change | +10.6% | -0.1% to +21.4% | +0.9% to +20.0% | 4 of 4 | +14.1% | no clear difference |
| pool | last change again | +58.0% | -5.6% to +122.5% | +42.5% to +73.6% | 4 of 4 | +83.7% |  |
| pool | own mean | -3.5% | -52.8% to +45.3% | -19.2% to +10.8% | 3 of 4 | +64.2% |  |
| pool | sector mean | +27.9% | -6.6% to +63.1% | +14.8% to +42.8% | 4 of 4 | +45.6% |  |
| pool, errors of the last 3 years | no change | +10.1% | +0.3% to +20.0% | +0.0% to +19.9% | 4 of 4 | +12.9% | no clear difference |
| pool, errors of the last 3 years | last change again | +57.8% | -5.2% to +121.6% | +42.3% to +73.3% | 4 of 4 | +82.9% |  |
| pool, errors of the last 3 years | own mean | -4.0% | -53.5% to +44.9% | -19.5% to +10.4% | 3 of 4 | +64.3% |  |
| pool, errors of the last 3 years | sector mean | +27.5% | -7.3% to +63.0% | +14.4% to +42.9% | 4 of 4 | +46.0% |  |
| pool, errors of the last 3 years | pool | -0.5% | -7.2% to +6.1% | -1.8% to +0.8% | 1 of 4 | +8.7% |  |
| pool, errors of the sector | no change | +10.9% | -0.5% to +22.5% | +1.5% to +20.5% | 4 of 4 | +15.0% | no clear difference |
| pool, errors of the sector | last change again | +58.2% | -5.6% to +122.8% | +42.6% to +73.9% | 4 of 4 | +83.9% |  |
| pool, errors of the sector | own mean | -3.1% | -52.9% to +46.2% | -18.9% to +11.5% | 3 of 4 | +64.8% |  |
| pool, errors of the sector | sector mean | +28.1% | -6.1% to +63.2% | +15.2% to +43.0% | 4 of 4 | +45.3% |  |
| pool, errors of the sector | pool | +0.4% | -1.7% to +2.5% | -1.4% to +2.1% | 1 of 4 | +2.8% |  |
| quantile regression | no change | +1.9% | -6.8% to +10.4% | -6.7% to +10.4% | 3 of 4 | +11.3% | no clear difference |
| quantile regression | last change again | +54.0% | -5.0% to +113.6% | +38.8% to +69.4% | 4 of 4 | +77.5% |  |
| quantile regression | own mean | -13.5% | -76.5% to +48.6% | -31.7% to +3.7% | 2 of 4 | +81.8% |  |
| quantile regression | sector mean | +20.9% | -3.2% to +45.4% | +9.1% to +34.3% | 4 of 4 | +31.8% |  |
| quantile regression | pool | -9.7% | -25.9% to +6.1% | -13.7% to -5.7% | 1 of 4 | +20.9% |  |
| simple rule, chosen as it went | no change | -2.2% | -14.4% to +10.3% | -8.3% to +4.0% | 1 of 4 | +16.2% | no clear difference |
| simple rule, chosen as it went | last change again | +52.0% | -9.8% to +114.7% | +36.3% to +68.7% | 4 of 4 | +81.4% |  |
| simple rule, chosen as it went | own mean | -18.3% | -75.1% to +38.1% | -37.5% to -0.7% | 1 of 4 | +74.0% |  |
| simple rule, chosen as it went | sector mean | +17.6% | -14.5% to +50.4% | +7.1% to +27.6% | 3 of 4 | +42.4% |  |
| simple rule, chosen as it went | pool | -14.3% | -24.6% to -3.9% | -27.3% to -2.4% | 0 of 4 | +13.6% |  |

## The outcome read other ways (pool, one year ahead; exploratory)

| reading | target | forecasts | fiscal years | skill vs no change | pool's 80% range held | vs last change | vs own mean | vs sector mean |
|---|---|---:|---:|---:|---:|---|---|---|
| as registered | G | 253 | 7 | +6.4% (-18.2% to +22.9%) | 76% | +21.6% (-7.5% to +66.1%) | -0.1% (-22.1% to +16.0%) | -1.6% (-21.4% to +12.1%) |
| as registered | M | 231 | 6 | +7.4% (-6.5% to +21.1%) | 78% | +38.4% (-15.1% to +90.7%) | +15.4% (+1.2% to +29.2%) | +14.1% (-7.7% to +35.7%) |
| year t as known at the origin | G | 253 | 7 | +6.4% (-18.0% to +22.7%) | 75% | +21.0% (-7.8% to +65.0%) | -0.1% (-21.5% to +15.6%) | -1.5% (-21.2% to +12.2%) |
| against the latest figures | G | 253 | 7 | +6.4% (-18.0% to +22.8%) | 76% | +21.7% (-7.5% to +66.1%) | -0.1% (-22.0% to +16.0%) | -1.5% (-21.3% to +12.1%) |
| against the latest figures | M | 231 | 6 | +7.4% (-6.5% to +21.1%) | 78% | +38.3% (-15.1% to +90.7%) | +15.4% (+1.2% to +29.3%) | +14.0% (-7.7% to +35.6%) |
| with the 2021 Japanese-GAAP pairs | G | 286 | 7 | +1.5% (-20.1% to +23.3%) | 74% | +24.5% (-5.9% to +54.3%) | -2.6% (-19.0% to +14.3%) | -4.4% (-20.0% to +11.6%) |
| without cohort 2020 | G | 212 | 6 | +3.4% (-31.1% to +27.0%) | 83% | +30.1% (-7.8% to +86.2%) | -0.4% (-34.2% to +24.8%) | -3.2% (-33.6% to +18.3%) |
| without cohort 2020 | M | 193 | 5 | +12.1% (-7.5% to +31.5%) | 84% | +49.2% (-18.5% to +115.9%) | +17.9% (-5.0% to +40.3%) | +21.1% (-8.6% to +50.8%) |
| without pairs across a first IFRS 15 year | G | 253 | 7 | +6.4% (-18.2% to +22.9%) | 76% | +21.6% (-7.5% to +66.1%) | -0.1% (-22.1% to +16.0%) | -1.6% (-21.4% to +12.1%) |
| without pairs across a first IFRS 15 year | M | 231 | 6 | +7.4% (-6.5% to +21.1%) | 78% | +38.4% (-15.1% to +90.7%) | +15.4% (+1.2% to +29.2%) | +14.1% (-7.7% to +35.7%) |
| largest 1% of outcomes left out (G) | G | 250 | 7 | +5.0% (-19.4% to +21.4%) | 77% | +23.6% (-5.6% to +67.6%) | +0.2% (-22.9% to +17.1%) | -2.1% (-22.7% to +12.2%) |
| largest 1% of outcomes left out (M) | M | 228 | 6 | +8.7% (-5.3% to +22.5%) | 79% | +39.3% (-14.0% to +91.2%) | +15.4% (+1.4% to +29.1%) | +15.4% (-6.6% to +37.2%) |

## What was and was not scored

| target, horizon | filings | no forecast (why) | forecasts made | outcome not there yet | not comparable | no range yet | thin first year | scored |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| G1 | 414 | 0 | 414 | 48 | 34 | 58 | 21 | 253 |
| G2 | 414 | 0 | 414 | 95 | 68 | 97 | 25 | 129 |
| M1 | 414 | no_base_year 1, short_history 62 | 351 | 45 | 0 | 52 | 23 | 231 |
| M2 | 414 | no_base_year 1, short_history 62 | 351 | 89 | 0 | 91 | 22 | 149 |
| P1 | 414 | no_base_year 5, short_history 62 | 347 | 45 | 0 | 50 | 22 | 230 |
| P2 | 414 | no_base_year 5, short_history 62 | 347 | 89 | 0 | 90 | 19 | 149 |
