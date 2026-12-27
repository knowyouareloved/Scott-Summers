# The total of all companies, day by day

*WORKSHOP: exploratory. Fiscal 2019 to 2025 had been looked at many times before; seven years are seven totals.*

Everything in percent of the same companies' last year. Written by `python -m tide.study`; the method is `docs/TIDE.md`, Part I.

# Sales

## The baskets

| Fiscal year | Companies | Worth equal ones | Last year, trillion yen | What came | Opens | Last report | Restated | Left out (share of sales) |
|---|---:|---:|---:|---:|---|---|---:|---|
| 2019 | 129 | 32 | 292.0 | 98.34 | 2019-07-01 | 2020-08-31 | 2 | 2 new_revenue_standard (0.8%); 1 not_comparable (0.0%); 2 standard_changed (1.2%) |
| 2020 | 128 | 42 | 260.6 | 93.34 | 2020-08-31 | 2021-06-30 | 1 | 1 no_annual_report (0.2%); 1 not_comparable (0.1%); 3 standard_changed (10.8%) |
| 2021 | 80 | 21 | 199.2 | 115.60 | 2021-07-01 | 2022-06-30 | 0 | 51 new_revenue_standard (23.3%); 1 standard_changed (3.3%) |
| 2022 | 100 | 27 | 272.4 | 118.29 | 2022-07-01 | 2023-06-30 | 1 | 30 new_revenue_standard (10.5%); 1 not_comparable (0.3%); 2 standard_changed (0.6%) |
| 2023 | 132 | 32 | 360.7 | 104.85 | 2023-07-01 | 2024-06-28 | 2 | none |
| 2024 | 127 | 28 | 365.8 | 104.38 | 2024-07-01 | 2025-06-30 | 1 | 1 no_annual_report (0.3%); 6 standard_changed (3.3%) |
| 2025 | 132 | 30 | 392.9 | 102.72 | 2025-07-01 | 2026-07-27 | 3 | 1 no_annual_report (0.3%); 1 not_comparable (0.3%) |

## Which way to add up

The rule reads the mean of the yearly ratios. The last two columns, the ratio of the means over years, decide nothing; they were added after the first table.

| Step | Interval score, mean ratio | Lower in years | CRPS, mean ratio | Taken | Ratio by year | Interval score, ratio of means | CRPS, ratio of means |
|---|---:|---:|---:|---|---|---:|---:|
| `together` against `apart` | 1.385 | 4 of 7 | 1.272 | no | 0.87, 0.78, 0.79, 0.65, 2.14, 2.19, 2.27 | 0.859 | 0.942 |
| `hearing` against `apart` | 1.270 | 4 of 7 | 1.628 | no | 0.95, 0.48, 0.64, 0.45, 1.57, 2.86, 1.93 | 0.737 | 0.844 |
| `stretched` against `apart` | 1.436 | 4 of 7 | 2.036 | no | 0.94, 0.43, 0.32, 0.36, 2.68, 3.05, 2.26 | 0.647 | 0.827 |

Shown: **`apart`**.

## Held, and how wide

Of the years that had opened: in how many the 80% range held the total, and its mean width.

| Day | Halves in, of sales | Years in, of sales | `apart` | `together` | `hearing` | `stretched` |
|---|---:|---:|---|---|---|---|
| 1 Jul | 3% | 0% | 3 of 6, 6.35 | 3 of 6, 14.99 | 1 of 6, 11.63 | 2 of 6, 21.42 |
| 31 Aug | 9% | 1% | 3 of 7, 5.94 | 3 of 7, 13.38 | 3 of 7, 9.04 | 5 of 7, 16.34 |
| 31 Oct | 18% | 1% | 3 of 7, 5.80 | 3 of 7, 12.44 | 3 of 7, 8.30 | 5 of 7, 14.90 |
| 10 Nov | 54% | 1% | 3 of 7, 4.56 | 3 of 7, 8.10 | 4 of 7, 5.59 | 6 of 7, 9.15 |
| 30 Nov | 100% | 2% | 3 of 7, 2.06 | 4 of 7, 3.98 | 4 of 7, 3.44 | 4 of 7, 4.64 |
| 31 Mar | 100% | 9% | 3 of 7, 2.05 | 4 of 7, 3.83 | 4 of 7, 3.07 | 5 of 7, 4.09 |
| 31 May | 100% | 16% | 3 of 7, 2.03 | 4 of 7, 3.71 | 5 of 7, 2.95 | 5 of 7, 3.95 |
| 20 Jun | 100% | 42% | 4 of 7, 1.55 | 4 of 7, 2.64 | 4 of 7, 2.00 | 5 of 7, 2.71 |
| 25 Jun | 100% | 82% | 3 of 7, 0.64 | 5 of 7, 0.93 | 4 of 7, 0.76 | 5 of 7, 1.00 |

## The miss of the middle

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 6.65 | 6.57 | 9.29 | 10.17 | 7.87 | 7.78 | 7.65 |
| 31 Aug | 7.07 | 7.01 | 6.24 | 6.46 | 7.50 | 7.26 | 7.23 |
| 31 Oct | 6.62 | 6.51 | 5.40 | 5.62 | 7.28 | 6.86 | 7.76 |
| 10 Nov | 4.53 | 4.47 | 3.01 | 2.83 | 5.72 | 3.89 | 6.38 |
| 30 Nov | 1.92 | 1.94 | 2.30 | 2.28 | 3.34 | 2.09 | 4.10 |
| 31 Mar | 1.87 | 1.88 | 1.87 | 1.94 | 3.16 | 2.08 | 2.19 |
| 31 May | 1.76 | 1.78 | 1.56 | 1.61 | 3.01 | 1.93 | 1.56 |
| 20 Jun | 1.28 | 1.29 | 0.91 | 0.94 | 2.19 | 1.49 | 0.59 |
| 25 Jun | 0.66 | 0.66 | 0.41 | 0.39 | 0.91 | 0.57 | 0.72 |
| **Mean of the days, then of the years** | **3.57** | **3.55** | **3.35** | **3.47** | **4.47** | **3.72** | **4.18** |
| 2019 | 5.97 | 5.93 | 6.09 | 5.90 | 1.94 | 2.69 | 7.82 |
| 2020 | 5.10 | 5.10 | 3.18 | 3.13 | 2.36 | 4.27 | 3.59 |
| 2021 | 6.87 | 6.85 | 5.31 | 5.13 | 8.96 | 6.53 | 5.93 |
| 2022 | 5.56 | 5.58 | 3.91 | 3.38 | 11.52 | 7.42 | 6.38 |
| 2023 | 0.32 | 0.31 | 0.40 | 0.80 | 2.54 | 2.20 | 1.88 |
| 2024 | 0.29 | 0.29 | 2.89 | 3.98 | 2.22 | 1.93 | 2.57 |
| 2025 | 0.89 | 0.76 | 1.64 | 1.98 | 1.72 | 0.98 | 1.08 |

## The same without the companies whose annual report restates last year

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 6.69 | 6.62 | 9.30 | 10.18 | 7.99 | 7.91 | 7.66 |
| 31 Aug | 7.21 | 7.14 | 6.37 | 6.55 | 7.70 | 7.46 | 7.28 |
| 31 Oct | 6.75 | 6.67 | 5.32 | 5.53 | 7.48 | 7.06 | 7.83 |
| 10 Nov | 4.68 | 4.62 | 3.02 | 2.84 | 5.91 | 4.12 | 6.48 |
| 30 Nov | 1.91 | 1.93 | 2.27 | 2.26 | 3.42 | 2.07 | 4.00 |
| 31 Mar | 1.85 | 1.87 | 1.84 | 1.90 | 3.20 | 2.07 | 2.07 |
| 31 May | 1.75 | 1.76 | 1.52 | 1.57 | 3.05 | 1.92 | 1.60 |
| 20 Jun | 1.32 | 1.34 | 0.95 | 0.98 | 2.26 | 1.57 | 0.80 |
| 25 Jun | 0.65 | 0.65 | 0.39 | 0.37 | 0.90 | 0.56 | 0.65 |
| **Mean of the days, then of the years** | **3.62** | **3.60** | **3.34** | **3.46** | **4.57** | **3.80** | **4.20** |
| 2019 | 6.28 | 6.25 | 6.41 | 6.22 | 2.29 | 3.04 | 8.15 |
| 2020 | 5.16 | 5.16 | 2.91 | 2.87 | 2.43 | 4.33 | 3.74 |
| 2021 | 6.87 | 6.85 | 5.31 | 5.13 | 8.96 | 6.53 | 5.93 |
| 2022 | 5.56 | 5.58 | 3.91 | 3.38 | 11.52 | 7.43 | 6.38 |
| 2023 | 0.35 | 0.37 | 0.35 | 0.70 | 2.61 | 2.26 | 1.75 |
| 2024 | 0.28 | 0.30 | 2.84 | 3.94 | 2.28 | 1.96 | 2.51 |
| 2025 | 0.85 | 0.69 | 1.64 | 1.98 | 1.89 | 1.07 | 0.94 |

## Whole ranges: `apart` against rules with a range from their own past misses

Year-days on which the rule had at least three earlier totals. Mean over days, then over years.

| | Years | CRPS | of the rule's | Held | the rule's held |
|---|---:|---:|---:|---:|---:|
| sum of plain sums | 6 | 2.77 | 0.76 (lower in 5) | 52% | 70% |
| sum of usual shares | 6 | 2.77 | 0.76 (lower in 4) | 52% | 87% |
| growth carried | 6 | 2.77 | 0.83 (lower in 3) | 52% | 91% |

## As good as known: the 80% range never again wider than 2%

| Fiscal year | `apart`: day, years in (of sales), held on later days | `together`: day, years in (of sales), held on later days | `hearing`: day, years in (of sales), held on later days | `stretched`: day, years in (of sales), held on later days |
|---|---|---|---|---|
| 2019 | 2019-11-13, 6 (1%), 11% | 2020-06-19, 61 (41%), 31% | 2020-03-26, 18 (5%), 24% | 2020-03-25, 15 (3%), 20% |
| 2020 | 2021-05-27, 40 (15%), 14% | 2021-06-24, 85 (60%), 60% | 2021-06-23, 74 (50%), 67% | 2021-06-24, 85 (60%), 100% |
| 2021 | 2022-06-22, 59 (43%), 71% | 2022-06-23, 63 (61%), 83% | 2022-06-23, 63 (61%), 83% | 2022-06-24, 71 (88%), 100% |
| 2022 | 2023-06-23, 54 (62%), 17% | 2023-06-27, 68 (70%), 25% | 2023-06-23, 54 (62%), 67% | 2023-06-30, 100 (100%), 100% |
| 2023 | 2024-06-19, 60 (28%), 75% | 2024-06-25, 98 (81%), 75% | 2024-06-21, 83 (61%), 67% | 2024-06-25, 98 (81%), 50% |
| 2024 | 2025-06-18, 66 (58%), 100% | 2025-06-19, 73 (62%), 100% | 2025-06-18, 66 (58%), 89% | 2025-06-18, 66 (58%), 100% |
| 2025 | 2025-11-14, 5 (1%), 94% | 2026-06-17, 67 (54%), 100% | 2026-06-10, 48 (29%), 100% | 2026-06-12, 56 (46%), 100% |

## Do shared parts describe the companies?

Variogram score within industries, `together` over `apart`: below 1 they do.

| Fiscal year | On the opening day | On 30 November | Learned: news, year / industry / stretch | surprise, year / industry / stretch | resolved by a half year |
|---|---:|---:|---|---|---:|
| 2019 | 0.967 | 0.980 | 0.12 / 0.07 / 0.82 (1 years) | 0.09 / 0.21 / 0.96 (1 years) | 90% |
| 2020 | 1.039 | 0.961 | 0.12 / 0.13 / 1.27 (2 years) | 0.08 / 0.18 / 1.23 (2 years) | 88% |
| 2021 | 0.991 | 1.009 | 0.18 / 0.18 / 1.81 (3 years) | 0.09 / 0.16 / 1.32 (3 years) | 84% |
| 2022 | 0.865 | 0.935 | 0.19 / 0.17 / 1.74 (4 years) | 0.09 / 0.14 / 1.32 (4 years) | 85% |
| 2023 | 0.805 | 0.934 | 0.20 / 0.18 / 1.66 (5 years) | 0.11 / 0.18 / 1.30 (5 years) | 86% |
| 2024 | 0.717 | 0.816 | 0.20 / 0.20 / 1.55 (6 years) | 0.10 / 0.20 / 1.26 (6 years) | 88% |
| 2025 | 0.762 | 0.896 | 0.21 / 0.20 / 1.45 (7 years) | 0.10 / 0.20 / 1.19 (7 years) | 88% |
| Mean, better in | 0.878, 6 of 7 | 0.933, 6 of 7 | | | |

## Fiscal 2026, as of 2026-12-24: a nowcast, exploratory, not locked

133 companies, last year 405.0 trillion yen; 133 half-year and 11 annual reports in (2.7% of sales). The way chosen above is `apart`.

| | Middle | 80% range |
|---|---:|---|
| `apart` | 111.16 | 110.22 to 112.09 |
| `together` | 111.10 | 109.26 to 113.10 |
| `hearing` | 111.64 | 110.22 to 113.29 |
| `stretched` | 111.70 | 110.01 to 113.71 |
| growth carried | 112.56 | |
| sum of usual shares | 112.55 | |
| sum of plain sums | 106.20 | |

# Operating profit

## The baskets

| Fiscal year | Companies | Worth equal ones | Last year, trillion yen | What came | Opens | Last report | Restated | Left out (share of sales) |
|---|---:|---:|---:|---:|---|---|---:|---|
| 2019 | 112 | 34 | 15.6 | 91.0 | 2019-07-01 | 2020-08-31 | 3 | 1 not_comparable (0.1%); 2 standard_changed (1.7%) |
| 2020 | 121 | 40 | 16.0 | 76.0 | 2020-08-31 | 2021-06-30 | 1 | 1 not_comparable (0.2%); 2 standard_changed (0.9%) |
| 2021 | 124 | 28 | 13.0 | 133.3 | 2021-07-01 | 2022-06-30 | 1 | 1 standard_changed (4.0%) |
| 2022 | 123 | 28 | 18.4 | 115.1 | 2022-07-01 | 2023-06-30 | 4 | 2 not_comparable (0.6%); 1 standard_changed (0.4%) |
| 2023 | 124 | 28 | 21.2 | 132.3 | 2023-07-01 | 2024-06-28 | 2 | none |
| 2024 | 120 | 23 | 27.0 | 100.9 | 2024-07-01 | 2025-06-30 | 4 | 6 standard_changed (4.0%) |
| 2025 | 125 | 25 | 28.5 | 95.6 | 2025-07-01 | 2026-07-27 | 4 | 1 no_annual_report (0.4%); 1 not_comparable (0.3%) |

## Which way to add up

The rule reads the mean of the yearly ratios. The last two columns, the ratio of the means over years, decide nothing; they were added after the first table.

| Step | Interval score, mean ratio | Lower in years | CRPS, mean ratio | Taken | Ratio by year | Interval score, ratio of means | CRPS, ratio of means |
|---|---:|---:|---:|---|---|---:|---:|
| `together` against `apart` | 1.009 | 5 of 7 | 0.935 | no | 0.70, 0.81, 0.70, 0.98, 1.25, 1.69, 0.91 | 0.860 | 0.915 |
| `hearing` against `apart` | 0.770 | 4 of 7 | 0.774 | yes | 0.64, 0.26, 0.23, 0.67, 1.01, 1.33, 1.25 | 0.574 | 0.670 |
| `stretched` against `hearing` | 2.032 | 0 of 7 | 1.548 | no | 1.00, 1.81, 2.60, 2.68, 2.52, 2.38, 1.23 | 1.857 | 1.486 |

Shown: **`hearing`**.

## Held, and how wide

Of the years that had opened: in how many the 80% range held the total, and its mean width.

| Day | Halves in, of sales | Years in, of sales | `apart` | `together` | `hearing` | `stretched` |
|---|---:|---:|---|---|---|---|
| 1 Jul | 4% | 0% | 3 of 6, 32.1 | 4 of 6, 61.2 | 4 of 6, 48.0 | 5 of 6, 136.8 |
| 31 Aug | 10% | 1% | 3 of 7, 29.3 | 4 of 7, 54.2 | 5 of 7, 39.2 | 6 of 7, 109.1 |
| 31 Oct | 22% | 1% | 3 of 7, 28.0 | 4 of 7, 49.5 | 5 of 7, 37.1 | 6 of 7, 99.7 |
| 10 Nov | 57% | 1% | 3 of 7, 21.2 | 4 of 7, 33.4 | 6 of 7, 26.2 | 6 of 7, 60.8 |
| 30 Nov | 100% | 3% | 3 of 7, 11.3 | 5 of 7, 18.8 | 5 of 7, 17.1 | 6 of 7, 29.3 |
| 31 Mar | 100% | 10% | 3 of 7, 11.2 | 4 of 7, 17.9 | 5 of 7, 14.9 | 5 of 7, 25.2 |
| 31 May | 100% | 19% | 3 of 7, 11.1 | 4 of 7, 17.6 | 5 of 7, 14.6 | 5 of 7, 24.8 |
| 20 Jun | 100% | 40% | 4 of 7, 8.9 | 5 of 7, 13.8 | 6 of 7, 10.9 | 6 of 7, 18.7 |
| 25 Jun | 100% | 75% | 4 of 7, 5.1 | 5 of 7, 7.0 | 5 of 7, 5.8 | 6 of 7, 9.4 |

## The miss of the middle

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 19.35 | 19.06 | 17.08 | 24.07 | 15.71 | 15.66 | 17.12 |
| 31 Aug | 19.85 | 19.52 | 13.20 | 18.58 | 16.38 | 15.82 | 15.01 |
| 31 Oct | 18.80 | 18.56 | 10.00 | 19.29 | 16.22 | 15.76 | 14.70 |
| 10 Nov | 13.66 | 13.44 | 8.24 | 9.60 | 11.44 | 9.89 | 10.18 |
| 30 Nov | 6.47 | 6.35 | 6.73 | 6.67 | 5.97 | 9.79 | 13.21 |
| 31 Mar | 6.67 | 6.56 | 6.55 | 6.53 | 6.10 | 9.93 | 10.06 |
| 31 May | 6.55 | 6.46 | 6.33 | 6.30 | 5.84 | 9.81 | 7.01 |
| 20 Jun | 4.82 | 4.76 | 3.11 | 2.90 | 4.39 | 8.12 | 3.90 |
| 25 Jun | 2.58 | 2.58 | 1.53 | 1.55 | 2.43 | 2.15 | 2.58 |
| **Mean of the days, then of the years** | **10.84** | **10.68** | **7.93** | **10.31** | **9.26** | **10.69** | **10.27** |
| 2019 | 11.73 | 11.41 | 9.63 | 12.71 | 7.15 | 7.71 | 10.28 |
| 2020 | 11.17 | 10.93 | 6.99 | 5.50 | 7.91 | 10.40 | 8.07 |
| 2021 | 16.82 | 16.43 | 6.51 | 11.20 | 14.38 | 25.66 | 9.62 |
| 2022 | 9.96 | 10.07 | 5.48 | 5.45 | 14.27 | 11.49 | 10.03 |
| 2023 | 10.25 | 10.72 | 5.70 | 5.43 | 15.86 | 11.99 | 10.24 |
| 2024 | 6.01 | 5.50 | 8.47 | 14.56 | 0.79 | 2.52 | 9.19 |
| 2025 | 9.97 | 9.69 | 12.69 | 17.34 | 4.50 | 5.04 | 14.48 |

## The same without the companies whose annual report restates last year

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 20.12 | 19.80 | 17.88 | 24.81 | 16.41 | 16.35 | 17.93 |
| 31 Aug | 20.47 | 20.20 | 13.79 | 19.08 | 17.06 | 16.49 | 16.07 |
| 31 Oct | 19.38 | 19.10 | 10.88 | 19.71 | 16.88 | 16.31 | 15.35 |
| 10 Nov | 13.98 | 13.74 | 8.44 | 9.67 | 11.85 | 9.95 | 10.33 |
| 30 Nov | 6.55 | 6.45 | 6.83 | 6.79 | 6.25 | 9.81 | 13.69 |
| 31 Mar | 6.61 | 6.51 | 6.47 | 6.45 | 6.18 | 9.72 | 8.16 |
| 31 May | 6.46 | 6.38 | 6.27 | 6.26 | 5.91 | 9.61 | 6.03 |
| 20 Jun | 4.66 | 4.60 | 2.92 | 2.70 | 4.36 | 8.04 | 4.07 |
| 25 Jun | 2.54 | 2.53 | 1.63 | 1.79 | 2.34 | 2.04 | 2.33 |
| **Mean of the days, then of the years** | **11.06** | **10.90** | **8.18** | **10.51** | **9.56** | **10.83** | **10.28** |
| 2019 | 13.17 | 12.88 | 10.99 | 14.12 | 8.71 | 8.84 | 11.63 |
| 2020 | 11.41 | 11.17 | 7.24 | 5.83 | 8.10 | 10.35 | 8.00 |
| 2021 | 16.87 | 16.48 | 6.55 | 11.24 | 14.41 | 25.73 | 9.63 |
| 2022 | 8.31 | 8.46 | 4.17 | 4.28 | 12.94 | 9.32 | 8.62 |
| 2023 | 10.21 | 10.67 | 5.75 | 4.86 | 15.78 | 12.09 | 11.25 |
| 2024 | 6.12 | 5.62 | 8.58 | 14.60 | 0.93 | 2.75 | 9.18 |
| 2025 | 11.33 | 11.00 | 13.96 | 18.61 | 6.06 | 6.73 | 13.68 |

## Whole ranges: `hearing` against rules with a range from their own past misses

Year-days on which the rule had at least three earlier totals. Mean over days, then over years.

| | Years | CRPS | of the rule's | Held | the rule's held |
|---|---:|---:|---:|---:|---:|
| sum of plain sums | 6 | 5.10 | 0.98 (lower in 4) | 87% | 74% |
| sum of usual shares | 6 | 5.10 | 0.87 (lower in 4) | 87% | 74% |
| growth carried | 6 | 5.10 | 0.74 (lower in 6) | 87% | 85% |

## As good as known: the 80% range never again wider than 10%

| Fiscal year | `apart`: day, years in (of sales), held on later days | `together`: day, years in (of sales), held on later days | `hearing`: day, years in (of sales), held on later days | `stretched`: day, years in (of sales), held on later days |
|---|---|---|---|---|
| 2019 | 2019-11-11, 6 (1%), 10% | 2020-06-19, 45 (29%), 31% | 2019-11-29, 9 (3%), 26% | 2020-06-19, 45 (29%), 77% |
| 2020 | 2021-06-23, 69 (49%), 100% | 2021-06-28, 99 (82%), 100% | 2021-06-24, 79 (58%), 100% | 2021-06-29, 116 (94%), 100% |
| 2021 | 2022-06-23, 75 (55%), 83% | 2022-06-24, 82 (66%), 100% | 2022-06-23, 75 (55%), 67% | 2022-06-28, 99 (80%), 100% |
| 2022 | 2023-06-30, 123 (100%), 100% | 2023-06-30, 123 (100%), 100% | 2023-06-30, 123 (100%), 100% | 2023-06-30, 123 (100%), 100% |
| 2023 | 2024-06-24, 82 (54%), 60% | 2024-06-25, 90 (76%), 100% | 2024-06-25, 90 (76%), 75% | 2024-06-25, 90 (76%), 100% |
| 2024 | 2025-06-18, 59 (48%), 89% | 2025-06-18, 59 (48%), 100% | 2025-06-18, 59 (48%), 100% | 2025-06-20, 78 (70%), 100% |
| 2025 | 2026-06-10, 46 (33%), 58% | 2026-06-16, 54 (41%), 70% | 2026-06-10, 46 (33%), 58% | 2026-06-17, 60 (44%), 78% |

## Do shared parts describe the companies?

Variogram score within industries, `together` over `apart`: below 1 they do.

| Fiscal year | On the opening day | On 30 November | Learned: news, year / industry / stretch | surprise, year / industry / stretch | resolved by a half year |
|---|---:|---:|---|---|---:|
| 2019 | 1.023 | 1.085 | 0.10 / 0.17 / 1.88 (1 years) | 0.07 / 0.24 / 1.13 (1 years) | 86% |
| 2020 | 1.070 | 0.953 | 0.11 / 0.19 / 1.72 (2 years) | 0.07 / 0.21 / 1.53 (2 years) | 82% |
| 2021 | 1.050 | 1.117 | 0.10 / 0.14 / 2.21 (3 years) | 0.05 / 0.27 / 1.53 (3 years) | 72% |
| 2022 | 1.031 | 1.072 | 0.12 / 0.15 / 2.08 (4 years) | 0.05 / 0.25 / 1.57 (4 years) | 74% |
| 2023 | 0.884 | 1.062 | 0.12 / 0.16 / 1.94 (5 years) | 0.05 / 0.22 / 1.52 (5 years) | 76% |
| 2024 | 0.913 | 0.957 | 0.13 / 0.17 / 1.78 (6 years) | 0.05 / 0.22 / 1.47 (6 years) | 80% |
| 2025 | 0.882 | 1.012 | 0.12 / 0.18 / 1.69 (7 years) | 0.05 / 0.22 / 1.41 (7 years) | 81% |
| Mean, better in | 0.979, 3 of 7 | 1.037, 2 of 7 | | | |

## Fiscal 2026, as of 2026-12-24: a nowcast, exploratory, not locked

126 companies, last year 27.3 trillion yen; 126 half-year and 11 annual reports in (3.2% of sales). The way chosen above is `hearing`.

| | Middle | 80% range |
|---|---:|---|
| `apart` | 116.2 | 110.5 to 122.1 |
| `together` | 116.5 | 107.4 to 125.1 |
| `hearing` | 116.0 | 107.7 to 123.9 |
| `stretched` | 116.1 | 103.6 to 128.1 |
| growth carried | 120.0 | |
| sum of usual shares | 120.5 | |
| sum of plain sums | 109.6 | |
