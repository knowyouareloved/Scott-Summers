## Simulation-based calibration

300 panels drawn from the priors; 20 fits had a divergence (70 draws in all). Rejected after Holm's correction at 5%: none.

| quantity | ranks of the true value, in ten equal bins | p |
|---|---|---:|
| logit_rho | 22 26 28 33 30 26 37 25 42 31 | 0.280 |
| c0 | 31 32 30 27 27 30 31 39 27 26 | 0.888 |
| log_tau_c | 27 31 24 33 36 28 32 38 23 28 | 0.616 |
| m0 | 26 29 29 30 31 29 28 31 38 29 | 0.964 |
| log_tau_m | 32 25 35 30 35 30 36 23 26 28 | 0.727 |
| log_tau_a | 29 33 40 29 31 34 33 22 27 22 | 0.425 |
| lam | 24 34 26 28 30 29 27 23 36 43 | 0.262 |
| log_tau_omega | 33 32 24 23 31 31 37 33 26 30 | 0.760 |
| kappa | 24 36 42 27 28 21 46 30 23 23 | 0.008 |
| log_tau_u | 30 34 30 23 35 33 32 30 30 23 | 0.828 |
| log_tau_h | 36 29 33 29 28 30 24 32 27 32 | 0.943 |
| log_nu | 18 30 35 29 29 26 34 27 36 36 | 0.395 |
| a[0] | 27 28 33 25 26 27 27 33 44 30 | 0.390 |
| c[0] | 35 24 27 30 30 23 38 36 29 28 | 0.589 |
| sd[0] | 31 26 29 24 30 34 34 24 38 30 | 0.720 |
| u[4] | 32 36 31 31 30 34 17 31 28 30 | 0.561 |
| h[4] | 31 43 28 30 37 25 26 30 26 24 | 0.309 |

## Worlds with a known answer

| world | put in: rho, c, sd | found | 50 / 80 / 90% range of the next year held | spread of the 80% figure between panels |
|---|---|---|---:|---:|
| as assumed | 0.45, 0.45, 0.50 | 0.44, 0.45, 0.55 | 56 / 83 / 92% | 9 points |
| `rest` is true (rho = 1, c = 1) | 0.97, 1.00, 0.50 | 0.96, 1.01, 0.51 | 55 / 82 / 91% | 9 points |
| `share` is true (rho = 0, c = 0) | 0.02, 0.00, 0.50 | 0.08, -0.00, 0.52 | 54 / 82 / 89% | 10 points |
| WRONG: company levels wander | 0.45, 0.45, 0.50 | 0.56, 0.45, 0.63 | 50 / 82 / 93% | 6 points |
| WRONG: errors have a long upper side | 0.45, 0.45, 0.50 | 0.48, 0.46, 0.69 | 57 / 86 / 94% | 7 points |
| WRONG: falls are given back half as much as rises | 0.45, 0.45, 0.50 | 0.46, 0.36, 0.51 | 50 / 81 / 92% | 8 points |
| WRONG: the year forecast has a shock no year had | 0.45, 0.45, 0.50 | 0.42, 0.45, 0.50 | 19 / 45 / 65% | 11 points |
| as assumed, model without a scale per company | 0.45, 0.45, 0.50 | 0.46, 0.45, 0.45 | 50 / 79 / 89% | 7 points |
| as assumed, model with normal errors | 0.45, 0.45, 0.50 | 0.46, 0.46, 0.59 | 56 / 83 / 91% | 4 points |
| as assumed, model without a year shock | 0.45, 0.45, 0.50 | 0.42, 0.43, 0.58 | 41 / 76 / 89% | 13 points |
