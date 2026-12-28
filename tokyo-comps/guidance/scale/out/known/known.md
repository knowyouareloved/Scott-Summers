# `tree` against known answers

Invented companies. Made by `python -m guidance.scale.known`.

## Calibration, 300 panels drawn from the priors

How often the true value fell into each tenth of its posterior; the share of chance after Holm's correction.

| | ten tenths | p | Holm |
|---|---|---:|---:|
| a hidden company's level | 26 35 28 38 29 24 34 28 29 29 | 0.779 | 1.000 |
| a teacher's level | 27 36 23 26 29 33 32 28 37 29 | 0.747 | 1.000 |
| c0 | 33 32 29 26 27 25 27 37 32 32 | 0.888 | 1.000 |
| d | 35 26 22 27 31 35 32 35 32 25 | 0.679 | 1.000 |
| kappa | 22 30 31 38 33 33 27 31 31 24 | 0.692 | 1.000 |
| lam | 33 37 30 27 28 23 36 27 36 23 | 0.501 | 1.000 |
| log_nu | 37 14 23 24 32 42 30 38 36 24 | 0.008 | 0.150 |
| log_tau_a | 39 28 24 29 32 30 30 21 33 34 | 0.561 | 1.000 |
| log_tau_c | 33 25 27 27 33 38 28 37 27 25 | 0.630 | 1.000 |
| log_tau_h | 28 26 28 37 39 29 21 29 37 26 | 0.345 | 1.000 |
| log_tau_m | 37 26 24 36 25 34 36 32 25 25 | 0.443 | 1.000 |
| log_tau_omega | 16 25 33 32 25 36 29 39 30 35 | 0.145 | 1.000 |
| log_tau_u | 34 32 31 29 29 30 29 25 36 25 | 0.932 | 1.000 |
| log_tau_v | 26 31 30 21 27 35 34 28 27 41 | 0.401 | 1.000 |
| logit_rho | 27 27 27 34 35 25 40 21 29 35 | 0.350 | 1.000 |
| m0 | 37 32 29 36 27 30 31 32 28 18 | 0.494 | 1.000 |
| one industry's carry | 30 23 26 34 23 41 27 39 33 24 | 0.169 | 1.000 |
| open year, hidden company | 30 30 23 27 41 34 36 27 29 23 | 0.378 | 1.000 |
| open year, teacher | 24 28 27 28 31 29 34 36 34 29 | 0.902 | 1.000 |
| the newest finished year | 27 31 23 26 32 30 32 31 33 35 | 0.916 | 1.000 |

0 of the fits had an R-hat above 1.05 or fewer than 100 effective draws; they are in the table.

## A whole market

| World | companies | company-years | seconds a fit (two chains side by side, other work running) | peak memory, MB | worst R-hat | smallest effective size | true numbers inside their 90% range | 80% range of the open year held, by world |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| sales | 1734 | 15437 | 41 to 59 | 240 | 1.013 | 263 | 61 of 70 | 89%, 85%, 86%, 84%, 79% |
| profit | 1734 | 15437 | 23 to 63 | 240 | 1.011 | 240 | 64 of 70 | 91%, 78%, 82%, 87%, 75% |

## What more training companies bring when the model is right

CRPS for 347 hidden companies over that with 1,387 in training; 80% held on average, and in the worst and best world.

| Training companies | sales: CRPS (sd between worlds) | 80% held | profit: CRPS (sd between worlds) | 80% held |
|---:|---:|---:|---:|---:|
| 14 | 1.103 (0.061) | 92% (82 to 96) | 1.049 (0.033) | 88% (70 to 97) |
| 27 | 1.047 (0.036) | 90% (75 to 96) | 1.028 (0.023) | 86% (67 to 95) |
| 55 | 1.029 (0.025) | 89% (73 to 96) | 1.014 (0.016) | 86% (67 to 94) |
| 109 | 1.015 (0.021) | 87% (65 to 94) | 1.009 (0.008) | 85% (63 to 93) |
| 200 | 1.006 (0.009) | 86% (65 to 93) | 1.004 (0.007) | 84% (62 to 92) |
| 400 | 1.002 (0.007) | 85% (64 to 94) | 1.003 (0.004) | 83% (62 to 93) |
| 800 | 0.999 (0.006) | 85% (64 to 94) | 1.001 (0.002) | 83% (61 to 93) |
| 1387 | 1.000 (0.000) | 85% (65 to 93) | 1.000 (0.000) | 83% (61 to 93) |

8 worlds each.
