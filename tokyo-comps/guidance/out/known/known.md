# Worlds with a known answer

Invented companies throughout. No real company's own forecast has been read.

## The company's number

119 companies, 100 worlds a row. CRPS over that of the model alone (standard error); below 1 is better.

| Company's own noise over the model's | past years | half and half | company, own past errors | company less its own mean error | learned | 80% range of the learned one held | weight found (sd between worlds) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.6 | 0 | 0.74 (0.01) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 0.6 | 1 | 0.73 (0.02) | 0.86 (0.03) | 0.91 (0.03) | 0.74 (0.02) | 85% | 0.63 (0.06) |
| 0.6 | 3 | 0.76 (0.01) | 0.88 (0.02) | 0.81 (0.03) | 0.71 (0.02) | 82% | 0.73 (0.05) |
| 0.6 | 7 | 0.74 (0.02) | 0.81 (0.02) | 0.70 (0.03) | 0.64 (0.02) | 80% | 0.81 (0.03) |
| 1.0 | 0 | 0.85 (0.01) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 1.0 | 1 | 0.86 (0.01) | 1.13 (0.02) | 1.39 (0.02) | 0.92 (0.02) | 81% | 0.42 (0.08) |
| 1.0 | 3 | 0.85 (0.01) | 1.08 (0.02) | 1.13 (0.02) | 0.86 (0.01) | 81% | 0.41 (0.05) |
| 1.0 | 7 | 0.87 (0.01) | 1.08 (0.02) | 1.03 (0.02) | 0.85 (0.01) | 81% | 0.42 (0.03) |
| 1.6 | 0 | 1.09 (0.02) | nothing to learn from | nothing to learn from | nothing to learn from |  | 0.50, fixed |
| 1.6 | 1 | 1.07 (0.01) | 1.60 (0.02) | 2.16 (0.02) | 1.04 (0.02) | 81% | 0.16 (0.05) |
| 1.6 | 3 | 1.08 (0.01) | 1.58 (0.02) | 1.77 (0.02) | 1.00 (0.01) | 81% | 0.14 (0.04) |
| 1.6 | 7 | 1.07 (0.01) | 1.55 (0.02) | 1.60 (0.02) | 0.97 (0.01) | 81% | 0.13 (0.02) |

## Is the sampler right?

400 panels drawn from the priors; the rank of the true value among the draws should be flat.

| quantity | ranks in ten equal bins | p |
|---|---|---:|
| common bias | 38 37 40 55 31 42 35 37 36 49 | 0.252 |
| noise | 35 40 30 38 51 44 39 35 48 40 | 0.447 |
| one company | 37 42 30 34 50 44 37 47 36 43 | 0.465 |
| spread of habits | 39 51 39 37 34 36 43 44 43 34 | 0.704 |
| spread of years | 39 35 34 53 38 45 51 31 37 37 | 0.213 |
| weight, revised | 46 42 36 38 40 40 29 52 39 38 | 0.509 |
| weight, standing | 41 48 34 41 35 46 32 41 35 47 | 0.580 |

## Companies that miss together

400 worlds a row. The last two columns: did the 80% range of next year's mean score hold, with the learned factors and as if companies were independent?

| put in: year, industry | companies | finished years | found: year (sd) | industry (sd) | held | held if independent |
|---|---:|---:|---:|---:|---:|---:|
| 0.00, 0.00 | 120 | 0 | 0.12 (0.00) | 0.12 (0.00) | 100% | 80% |
| 0.00, 0.00 | 120 | 1 | 0.06 (0.01) | 0.04 (0.02) | 100% | 84% |
| 0.00, 0.00 | 120 | 3 | 0.02 (0.01) | 0.02 (0.01) | 94% | 75% |
| 0.00, 0.00 | 120 | 7 | 0.01 (0.01) | 0.01 (0.01) | 88% | 82% |
| 0.00, 0.00 | 3,000 | 0 | 0.12 (0.00) | 0.12 (0.00) | 100% | 87% |
| 0.00, 0.00 | 3,000 | 1 | 0.03 (0.01) | 0.00 (0.00) | 100% | 79% |
| 0.00, 0.00 | 3,000 | 3 | 0.00 (0.00) | 0.00 (0.00) | 82% | 78% |
| 0.00, 0.00 | 3,000 | 7 | 0.00 (0.00) | 0.00 (0.00) | 80% | 81% |
| 0.10, 0.20 | 120 | 0 | 0.12 (0.00) | 0.12 (0.00) | 77% | 32% |
| 0.10, 0.20 | 120 | 1 | 0.11 (0.04) | 0.17 (0.06) | 72% | 22% |
| 0.10, 0.20 | 120 | 3 | 0.11 (0.05) | 0.18 (0.04) | 76% | 26% |
| 0.10, 0.20 | 120 | 7 | 0.11 (0.04) | 0.19 (0.03) | 81% | 28% |
| 0.10, 0.20 | 3,000 | 0 | 0.12 (0.00) | 0.12 (0.00) | 73% | 5% |
| 0.10, 0.20 | 3,000 | 1 | 0.11 (0.04) | 0.19 (0.04) | 72% | 8% |
| 0.10, 0.20 | 3,000 | 3 | 0.12 (0.05) | 0.19 (0.03) | 79% | 6% |
| 0.10, 0.20 | 3,000 | 7 | 0.11 (0.04) | 0.20 (0.02) | 78% | 4% |

## A whole market in one model

| companies | company-years | numbers sampled | worst R-hat | smallest effective size | divergences | 80% range held | rho 0.45: found | year shock 0.15: found |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 300 | 2,400 | 694 | 1.015 | 298 | 0 | 91% | 0.457 (0.437 to 0.478) | 0.119 (0.079 to 0.170) |
| 1,000 | 8,000 | 2,094 | 1.023 | 227 | 0 | 76% | 0.461 (0.451 to 0.473) | 0.180 (0.123 to 0.248) |
| 3,000 | 24,000 | 6,094 | 1.048 | 114 | 0 | 69% | 0.452 (0.446 to 0.459) | 0.245 (0.170 to 0.341) |
