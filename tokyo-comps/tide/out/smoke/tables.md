# The total of all companies, day by day

*WORKSHOP: exploratory. Fiscal 2019 to 2025 had been looked at many times before; seven years are seven totals.* **Invented companies: not a finding.**

Everything in percent of the same companies' last year. Written by `python -m tide.study`; the method is `docs/TIDE.md`, Part I.

# Sales

## The baskets

| Fiscal year | Companies | Worth equal ones | Last year, trillion yen | What came | Opens | Last report | Restated | Left out (share of sales) |
|---|---:|---:|---:|---:|---|---|---:|---|
| 2019 | 40 | 14 | 58.1 | 111.98 | 2019-07-01 | 2020-06-30 | 2 | none |
| 2020 | 39 | 10 | 61.5 | 111.37 | 2020-07-01 | 2021-06-30 | 2 | 2 standard_changed (6.2%) |
| 2021 | 20 | 5 | 54.6 | 113.54 | 2021-07-01 | 2022-06-29 | 1 | 22 new_revenue_standard (24.9%) |
| 2022 | 28 | 13 | 25.1 | 103.36 | 2022-07-01 | 2023-06-30 | 1 | 11 new_revenue_standard (58.4%); 1 no_annual_report (6.9%); 2 not_comparable (1.8%); 1 standard_changed (1.7%) |
| 2023 | 39 | 6 | 74.2 | 108.60 | 2023-07-01 | 2024-07-01 | 2 | 1 no_annual_report (2.4%) |
| 2024 | 42 | 6 | 85.2 | 109.45 | 2024-07-01 | 2025-06-30 | 0 | none |
| 2025 | 42 | 6 | 93.3 | 104.23 | 2025-07-01 | 2026-06-30 | 2 | none |

## Which way to add up

The rule reads the mean of the yearly ratios. The last two columns, the ratio of the means over years, decide nothing; they were added after the first table.

| Step | Interval score, mean ratio | Lower in years | CRPS, mean ratio | Taken | Ratio by year | Interval score, ratio of means | CRPS, ratio of means |
|---|---:|---:|---:|---|---|---:|---:|
| `together` against `apart` | 1.205 | 4 of 7 | 1.158 | no | 0.97, 0.92, 0.85, 2.06, 1.45, 1.56, 0.62 | 1.063 | 1.062 |
| `hearing` against `apart` | 1.000 | 3 of 7 | 1.165 | no | 1.03, 0.55, 0.89, 1.65, 1.03, 1.05, 0.80 | 0.868 | 0.984 |
| `stretched` against `apart` | 1.460 | 3 of 7 | 1.429 | no | 1.00, 0.57, 1.19, 3.46, 1.75, 1.66, 0.58 | 1.116 | 1.126 |

Shown: **`apart`**.

## Held, and how wide

Of the years that had opened: in how many the 80% range held the total, and its mean width.

| Day | Halves in, of sales | Years in, of sales | `apart` | `together` | `hearing` | `stretched` |
|---|---:|---:|---|---|---|---|
| 1 Jul | 18% | 0% | 5 of 7, 8.36 | 5 of 7, 12.18 | 4 of 7, 8.97 | 6 of 7, 16.21 |
| 31 Aug | 50% | 0% | 5 of 7, 3.95 | 6 of 7, 7.01 | 5 of 7, 5.84 | 6 of 7, 10.18 |
| 31 Oct | 59% | 16% | 4 of 7, 3.39 | 6 of 7, 5.98 | 5 of 7, 4.73 | 5 of 7, 8.83 |
| 10 Nov | 78% | 16% | 6 of 7, 2.63 | 6 of 7, 3.94 | 7 of 7, 2.34 | 7 of 7, 3.65 |
| 30 Nov | 100% | 20% | 7 of 7, 1.19 | 7 of 7, 1.68 | 5 of 7, 1.29 | 6 of 7, 1.61 |
| 31 Mar | 100% | 53% | 6 of 7, 0.47 | 6 of 7, 0.86 | 5 of 7, 0.65 | 6 of 7, 0.83 |
| 31 May | 100% | 59% | 6 of 7, 0.43 | 6 of 7, 0.76 | 6 of 7, 0.61 | 6 of 7, 0.78 |
| 20 Jun | 100% | 69% | 6 of 7, 0.34 | 6 of 7, 0.59 | 5 of 7, 0.39 | 5 of 7, 0.47 |
| 25 Jun | 100% | 82% | 6 of 7, 0.25 | 6 of 7, 0.37 | 5 of 7, 0.24 | 5 of 7, 0.29 |

## The miss of the middle

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 3.00 | 2.99 | 3.21 | 3.24 | 7.76 | 6.45 | 4.66 |
| 31 Aug | 1.63 | 1.69 | 1.76 | 1.84 | 5.63 | 2.78 | 3.07 |
| 31 Oct | 1.43 | 1.45 | 1.46 | 1.40 | 3.65 | 1.63 | 4.72 |
| 10 Nov | 0.71 | 0.68 | 0.76 | 0.74 | 3.50 | 0.66 | 3.94 |
| 30 Nov | 0.19 | 0.21 | 0.32 | 0.32 | 3.22 | 0.17 | 2.93 |
| 31 Mar | 0.20 | 0.21 | 0.20 | 0.21 | 0.86 | 0.32 | 2.71 |
| 31 May | 0.17 | 0.18 | 0.12 | 0.13 | 0.65 | 0.29 | 2.19 |
| 20 Jun | 0.17 | 0.18 | 0.14 | 0.14 | 0.56 | 0.22 | 1.43 |
| 25 Jun | 0.15 | 0.15 | 0.10 | 0.10 | 0.36 | 0.14 | 0.53 |
| **Mean of the days, then of the years** | **0.85** | **0.86** | **0.90** | **0.90** | **2.91** | **1.41** | **2.91** |
| 2019 | 1.40 | 1.39 | 1.60 | 1.60 | 4.00 | 1.76 | 4.28 |
| 2020 | 1.84 | 1.86 | 1.29 | 1.30 | 3.28 | 2.14 | 4.14 |
| 2021 | 0.74 | 0.71 | 0.70 | 0.67 | 4.32 | 1.72 | 2.99 |
| 2022 | 0.30 | 0.28 | 0.51 | 0.48 | 2.19 | 1.40 | 1.32 |
| 2023 | 0.47 | 0.52 | 0.82 | 0.83 | 2.28 | 0.83 | 3.58 |
| 2024 | 0.37 | 0.39 | 0.54 | 0.59 | 3.14 | 1.32 | 2.24 |
| 2025 | 0.84 | 0.88 | 0.83 | 0.84 | 1.16 | 0.69 | 1.81 |

## The same without the companies whose annual report restates last year

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 2.36 | 2.34 | 2.75 | 2.95 | 8.59 | 7.25 | 4.79 |
| 31 Aug | 1.80 | 1.83 | 1.83 | 2.15 | 6.32 | 3.18 | 3.09 |
| 31 Oct | 1.58 | 1.60 | 1.52 | 1.70 | 4.33 | 2.02 | 5.45 |
| 10 Nov | 0.70 | 0.65 | 0.74 | 0.72 | 4.13 | 0.97 | 4.73 |
| 30 Nov | 0.22 | 0.24 | 0.35 | 0.35 | 3.74 | 0.20 | 2.98 |
| 31 Mar | 0.25 | 0.25 | 0.23 | 0.23 | 1.11 | 0.33 | 2.87 |
| 31 May | 0.21 | 0.21 | 0.13 | 0.14 | 0.89 | 0.30 | 2.39 |
| 20 Jun | 0.19 | 0.20 | 0.14 | 0.14 | 0.76 | 0.23 | 1.42 |
| 25 Jun | 0.16 | 0.17 | 0.11 | 0.11 | 0.50 | 0.15 | 0.47 |
| **Mean of the days, then of the years** | **0.83** | **0.83** | **0.87** | **0.94** | **3.37** | **1.63** | **3.13** |
| 2019 | 1.44 | 1.42 | 1.61 | 1.61 | 4.14 | 1.80 | 4.20 |
| 2020 | 1.88 | 1.84 | 1.25 | 1.27 | 3.49 | 2.21 | 3.93 |
| 2021 | 0.75 | 0.74 | 0.66 | 0.65 | 4.43 | 1.72 | 2.90 |
| 2022 | 0.36 | 0.38 | 0.29 | 0.68 | 2.87 | 1.76 | 1.88 |
| 2023 | 0.43 | 0.45 | 0.82 | 0.83 | 2.45 | 0.88 | 3.50 |
| 2024 | 0.37 | 0.39 | 0.54 | 0.59 | 3.14 | 1.32 | 2.24 |
| 2025 | 0.58 | 0.58 | 0.90 | 0.98 | 3.09 | 1.69 | 3.27 |

## Whole ranges: `apart` against rules with a range from their own past misses

Year-days on which the rule had at least three earlier totals. Mean over days, then over years.

| | Years | CRPS | of the rule's | Held | the rule's held |
|---|---:|---:|---:|---:|---:|
| sum of plain sums | 6 | 0.67 | 0.39 (lower in 5) | 80% | 100% |
| sum of usual shares | 6 | 0.67 | 0.54 (lower in 5) | 80% | 100% |
| growth carried | 6 | 0.67 | 0.31 (lower in 6) | 80% | 94% |

## As good as known: the 80% range never again wider than 2%

| Fiscal year | `apart`: day, years in (of sales), held on later days | `together`: day, years in (of sales), held on later days | `hearing`: day, years in (of sales), held on later days | `stretched`: day, years in (of sales), held on later days |
|---|---|---|---|---|
| 2019 | 2019-11-11, 1 (13%), 100% | 2019-11-19, 2 (14%), 100% | 2019-11-26, 3 (18%), 100% | 2019-11-19, 2 (14%), 100% |
| 2020 | 2020-11-06, 1 (14%), 25% | 2020-11-11, 1 (14%), 36% | 2020-11-10, 1 (14%), 38% | 2020-11-09, 1 (14%), 33% |
| 2021 | 2021-11-08, 1 (20%), 87% | 2021-11-29, 3 (26%), 100% | 2021-11-08, 1 (20%), 93% | 2021-11-10, 1 (20%), 93% |
| 2022 | 2022-11-14, 0 (0%), 100% | 2023-06-19, 6 (14%), 100% | 2023-03-23, 1 (0%), 92% | 2023-06-19, 6 (14%), 100% |
| 2023 | 2023-11-13, 1 (18%), 100% | 2023-11-14, 1 (18%), 100% | 2023-11-08, 1 (18%), 71% | 2023-11-14, 1 (18%), 95% |
| 2024 | 2024-11-11, 2 (23%), 100% | 2024-11-12, 2 (23%), 100% | 2024-11-08, 2 (23%), 78% | 2024-11-11, 2 (23%), 96% |
| 2025 | 2025-11-10, 2 (24%), 100% | 2025-11-12, 2 (24%), 100% | 2025-11-10, 2 (24%), 96% | 2025-11-11, 2 (24%), 100% |

## Do shared parts describe the companies?

Variogram score within industries, `together` over `apart`: below 1 they do.

| Fiscal year | On the opening day | On 30 November | Learned: news, year / industry / stretch | surprise, year / industry / stretch | resolved by a half year |
|---|---:|---:|---|---|---:|
| 2019 | 0.935 | 0.838 | 0.12 / 0.12 / 1.02 (0 years) | 0.12 / 0.12 / 1.01 (0 years) | 80% |
| 2020 | 0.955 | 0.820 | 0.07 / 0.14 / 1.09 (1 years) | 0.16 / 0.10 / 0.80 (1 years) | 97% |
| 2021 | 0.613 | 1.017 | 0.21 / 0.52 / 1.88 (2 years) | 0.28 / 0.54 / 1.45 (2 years) | 97% |
| 2022 | 0.770 | 1.131 | 0.21 / 0.53 / 1.80 (3 years) | 0.25 / 0.54 / 1.41 (3 years) | 97% |
| 2023 | 0.816 | 0.821 | 0.19 / 0.53 / 1.67 (4 years) | 0.20 / 0.53 / 1.31 (4 years) | 98% |
| 2024 | 0.722 | 0.543 | 0.19 / 0.53 / 1.56 (5 years) | 0.17 / 0.52 / 1.24 (5 years) | 98% |
| 2025 | 1.055 | 0.797 | 0.18 / 0.53 / 1.49 (6 years) | 0.15 / 0.51 / 1.20 (6 years) | 98% |
| Mean, better in | 0.838, 6 of 7 | 0.852, 5 of 7 | | | |

## Fiscal 2026, as of 2026-11-25: a nowcast, exploratory, not locked

42 companies, last year 97.2 trillion yen; 42 half-year and 5 annual reports in (29.6% of sales). The way chosen above is `apart`.

| | Middle | 80% range |
|---|---:|---|
| `apart` | 112.74 | 112.43 to 113.09 |
| `together` | 112.77 | 112.34 to 113.21 |
| `hearing` | 112.78 | 112.49 to 113.04 |
| `stretched` | 112.78 | 112.44 to 113.10 |
| growth carried | 118.38 | |
| sum of usual shares | 112.74 | |
| sum of plain sums | 109.71 | |

# Operating profit

## The baskets

| Fiscal year | Companies | Worth equal ones | Last year, trillion yen | What came | Opens | Last report | Restated | Left out (share of sales) |
|---|---:|---:|---:|---:|---|---|---:|---|
| 2019 | 38 | 13 | 4.7 | 118.4 | 2019-07-01 | 2020-06-30 | 1 | none |
| 2020 | 37 | 10 | 5.3 | 106.0 | 2020-07-01 | 2021-06-30 | 2 | 2 standard_changed (6.6%) |
| 2021 | 40 | 7 | 5.9 | 152.9 | 2021-07-01 | 2022-06-30 | 1 | none |
| 2022 | 37 | 6 | 8.7 | 71.2 | 2022-07-01 | 2023-06-30 | 2 | 1 no_annual_report (7.2%); 2 not_comparable (1.9%); 1 standard_changed (1.8%) |
| 2023 | 37 | 6 | 6.2 | 115.4 | 2023-07-01 | 2024-07-01 | 0 | 1 no_annual_report (2.5%) |
| 2024 | 40 | 6 | 7.7 | 117.5 | 2024-07-01 | 2025-06-30 | 0 | none |
| 2025 | 40 | 6 | 9.0 | 66.4 | 2025-07-01 | 2026-06-30 | 2 | none |

## Which way to add up

The rule reads the mean of the yearly ratios. The last two columns, the ratio of the means over years, decide nothing; they were added after the first table.

| Step | Interval score, mean ratio | Lower in years | CRPS, mean ratio | Taken | Ratio by year | Interval score, ratio of means | CRPS, ratio of means |
|---|---:|---:|---:|---|---|---:|---:|
| `together` against `apart` | 1.009 | 5 of 7 | 0.988 | no | 0.89, 0.85, 0.84, 0.88, 1.38, 1.31, 0.91 | 0.917 | 0.966 |
| `hearing` against `apart` | 0.770 | 6 of 7 | 0.877 | yes | 0.86, 0.60, 0.33, 0.46, 0.95, 0.91, 1.28 | 0.628 | 0.762 |
| `stretched` against `hearing` | 1.078 | 3 of 7 | 0.979 | no | 1.05, 0.95, 0.70, 1.02, 1.58, 1.39, 0.86 | 0.983 | 0.959 |

Shown: **`hearing`**.

## Held, and how wide

Of the years that had opened: in how many the 80% range held the total, and its mean width.

| Day | Halves in, of sales | Years in, of sales | `apart` | `together` | `hearing` | `stretched` |
|---|---:|---:|---|---|---|---|
| 1 Jul | 21% | 0% | 3 of 7, 34.6 | 3 of 7, 44.8 | 3 of 7, 34.6 | 6 of 7, 50.4 |
| 31 Aug | 57% | 0% | 5 of 7, 14.0 | 5 of 7, 22.2 | 6 of 7, 17.5 | 6 of 7, 24.4 |
| 31 Oct | 67% | 19% | 5 of 7, 11.1 | 5 of 7, 17.0 | 6 of 7, 14.5 | 6 of 7, 20.4 |
| 10 Nov | 82% | 19% | 4 of 7, 8.4 | 5 of 7, 11.5 | 5 of 7, 8.2 | 6 of 7, 10.1 |
| 30 Nov | 100% | 23% | 5 of 7, 4.9 | 5 of 7, 5.8 | 5 of 7, 5.2 | 5 of 7, 5.7 |
| 31 Mar | 100% | 60% | 3 of 7, 1.5 | 6 of 7, 2.2 | 6 of 7, 1.9 | 6 of 7, 2.0 |
| 31 May | 100% | 67% | 1 of 7, 1.3 | 6 of 7, 1.9 | 6 of 7, 1.6 | 6 of 7, 1.7 |
| 20 Jun | 100% | 76% | 1 of 7, 1.1 | 4 of 7, 1.4 | 2 of 7, 1.2 | 4 of 7, 1.3 |
| 25 Jun | 100% | 89% | 3 of 7, 0.6 | 5 of 7, 0.8 | 4 of 7, 0.6 | 4 of 7, 0.7 |

## The miss of the middle

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 23.80 | 22.88 | 21.69 | 21.19 | 23.55 | 23.48 | 23.61 |
| 31 Aug | 6.67 | 6.91 | 3.72 | 3.45 | 14.18 | 7.06 | 8.13 |
| 31 Oct | 5.39 | 5.40 | 3.17 | 2.94 | 13.01 | 6.10 | 15.29 |
| 10 Nov | 3.89 | 3.80 | 2.77 | 2.82 | 12.88 | 5.18 | 15.04 |
| 30 Nov | 1.73 | 1.71 | 1.61 | 1.61 | 12.99 | 2.70 | 13.84 |
| 31 Mar | 0.89 | 0.85 | 0.63 | 0.63 | 2.98 | 1.03 | 10.51 |
| 31 May | 0.83 | 0.81 | 0.71 | 0.71 | 2.35 | 1.14 | 8.44 |
| 20 Jun | 0.75 | 0.73 | 0.62 | 0.62 | 2.26 | 0.91 | 6.05 |
| 25 Jun | 0.31 | 0.31 | 0.23 | 0.24 | 1.06 | 0.44 | 2.70 |
| **Mean of the days, then of the years** | **4.92** | **4.82** | **3.91** | **3.80** | **9.47** | **5.34** | **11.51** |
| 2019 | 3.92 | 3.88 | 3.78 | 3.75 | 6.26 | 3.65 | 8.58 |
| 2020 | 5.26 | 4.99 | 4.17 | 4.10 | 3.80 | 6.00 | 17.65 |
| 2021 | 10.18 | 10.25 | 5.62 | 5.13 | 20.17 | 10.31 | 11.35 |
| 2022 | 4.66 | 4.69 | 3.74 | 3.61 | 8.80 | 4.94 | 9.29 |
| 2023 | 2.29 | 2.23 | 2.88 | 2.88 | 5.86 | 2.64 | 6.00 |
| 2024 | 3.12 | 2.80 | 2.39 | 2.41 | 9.10 | 3.79 | 13.88 |
| 2025 | 4.98 | 4.91 | 4.77 | 4.73 | 12.32 | 6.05 | 13.83 |

## The same without the companies whose annual report restates last year

Mean over years.

| Day | `apart` | `together` | `hearing` | `stretched` | sum of plain sums | sum of usual shares | growth carried |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Jul | 20.30 | 19.68 | 18.15 | 17.95 | 21.41 | 20.20 | 19.81 |
| 31 Aug | 6.91 | 7.09 | 3.79 | 3.61 | 13.61 | 6.73 | 7.33 |
| 31 Oct | 5.89 | 6.11 | 3.45 | 3.27 | 11.65 | 6.19 | 17.46 |
| 10 Nov | 4.71 | 4.76 | 3.73 | 3.73 | 11.83 | 5.47 | 16.25 |
| 30 Nov | 1.86 | 1.87 | 1.68 | 1.69 | 11.12 | 2.53 | 11.86 |
| 31 Mar | 0.92 | 0.89 | 0.69 | 0.69 | 3.28 | 1.10 | 9.89 |
| 31 May | 0.89 | 0.86 | 0.74 | 0.74 | 2.84 | 1.22 | 7.76 |
| 20 Jun | 0.81 | 0.79 | 0.70 | 0.70 | 2.75 | 1.00 | 5.02 |
| 25 Jun | 0.32 | 0.32 | 0.24 | 0.24 | 1.26 | 0.46 | 2.50 |
| **Mean of the days, then of the years** | **4.73** | **4.71** | **3.69** | **3.62** | **8.86** | **4.99** | **10.87** |
| 2019 | 3.93 | 3.87 | 3.77 | 3.72 | 6.35 | 3.69 | 8.69 |
| 2020 | 4.82 | 4.60 | 3.79 | 3.72 | 3.55 | 5.66 | 16.93 |
| 2021 | 9.77 | 9.77 | 5.31 | 4.79 | 19.51 | 9.96 | 11.31 |
| 2022 | 4.67 | 4.77 | 3.75 | 3.65 | 9.05 | 4.93 | 9.34 |
| 2023 | 2.29 | 2.23 | 2.88 | 2.88 | 5.86 | 2.64 | 6.00 |
| 2024 | 3.12 | 2.80 | 2.39 | 2.41 | 9.10 | 3.79 | 13.88 |
| 2025 | 4.53 | 4.90 | 3.90 | 4.18 | 8.61 | 4.24 | 9.96 |

## Whole ranges: `hearing` against rules with a range from their own past misses

Year-days on which the rule had at least three earlier totals. Mean over days, then over years.

| | Years | CRPS | of the rule's | Held | the rule's held |
|---|---:|---:|---:|---:|---:|
| sum of plain sums | 6 | 2.85 | 0.51 (lower in 5) | 65% | 85% |
| sum of usual shares | 6 | 2.85 | 0.75 (lower in 6) | 65% | 86% |
| growth carried | 6 | 2.85 | 0.35 (lower in 6) | 65% | 77% |

## As good as known: the 80% range never again wider than 10%

| Fiscal year | `apart`: day, years in (of sales), held on later days | `together`: day, years in (of sales), held on later days | `hearing`: day, years in (of sales), held on later days | `stretched`: day, years in (of sales), held on later days |
|---|---|---|---|---|
| 2019 | 2019-11-08, 1 (14%), 71% | 2019-11-11, 1 (14%), 96% | 2019-11-11, 1 (14%), 83% | 2019-11-12, 1 (14%), 86% |
| 2020 | 2020-10-13, 1 (15%), 3% | 2020-11-06, 1 (15%), 4% | 2020-11-05, 1 (15%), 3% | 2020-11-05, 1 (15%), 3% |
| 2021 | 2021-11-05, 1 (16%), 8% | 2021-11-08, 1 (16%), 40% | 2021-11-08, 1 (16%), 72% | 2021-11-10, 1 (16%), 83% |
| 2022 | 2022-11-07, 1 (19%), 57% | 2022-11-14, 1 (19%), 95% | 2022-11-07, 1 (19%), 91% | 2022-11-14, 1 (19%), 100% |
| 2023 | 2023-11-09, 1 (19%), 100% | 2023-11-13, 1 (19%), 100% | 2023-11-08, 1 (19%), 96% | 2023-11-13, 1 (19%), 100% |
| 2024 | 2024-11-05, 2 (24%), 41% | 2024-11-11, 2 (24%), 84% | 2024-11-07, 2 (24%), 63% | 2024-11-08, 2 (24%), 73% |
| 2025 | 2025-11-10, 2 (25%), 57% | 2025-11-11, 2 (25%), 91% | 2025-11-10, 2 (25%), 83% | 2025-11-10, 2 (25%), 83% |

## Do shared parts describe the companies?

Variogram score within industries, `together` over `apart`: below 1 they do.

| Fiscal year | On the opening day | On 30 November | Learned: news, year / industry / stretch | surprise, year / industry / stretch | resolved by a half year |
|---|---:|---:|---|---|---:|
| 2019 | 0.928 | 1.020 | 0.12 / 0.12 / 1.02 (0 years) | 0.12 / 0.12 / 1.04 (0 years) | 80% |
| 2020 | 0.963 | 0.913 | 0.08 / 0.09 / 0.95 (1 years) | 0.08 / 0.11 / 1.04 (1 years) | 97% |
| 2021 | 0.813 | 1.056 | 0.14 / 0.51 / 1.54 (2 years) | 0.12 / 0.29 / 1.10 (2 years) | 97% |
| 2022 | 1.015 | 1.178 | 0.18 / 0.51 / 1.52 (3 years) | 0.10 / 0.27 / 1.13 (3 years) | 97% |
| 2023 | 0.947 | 0.940 | 0.17 / 0.51 / 1.44 (4 years) | 0.10 / 0.21 / 1.10 (4 years) | 98% |
| 2024 | 0.864 | 1.038 | 0.15 / 0.50 / 1.36 (5 years) | 0.09 / 0.19 / 1.05 (5 years) | 98% |
| 2025 | 0.886 | 1.001 | 0.14 / 0.47 / 1.31 (6 years) | 0.08 / 0.16 / 1.04 (6 years) | 98% |
| Mean, better in | 0.917, 6 of 7 | 1.021, 2 of 7 | | | |

## Fiscal 2026, as of 2026-11-25: a nowcast, exploratory, not locked

40 companies, last year 6.0 trillion yen; 40 half-year and 5 annual reports in (30.6% of sales). The way chosen above is `hearing`.

| | Middle | 80% range |
|---|---:|---|
| `apart` | 108.2 | 104.8 to 111.7 |
| `together` | 108.2 | 104.4 to 112.3 |
| `hearing` | 108.3 | 104.7 to 112.0 |
| `stretched` | 108.3 | 104.7 to 112.1 |
| growth carried | 168.8 | |
| sum of usual shares | 104.7 | |
| sum of plain sums | 124.8 | |
