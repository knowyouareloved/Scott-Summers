# `pair` against known answers

Invented companies only.

## Simulation-based calibration

300 panels drawn from the priors; 15 fits had a divergence (20 draws in all). Rejected after Holm's correction at 5%: none.

| quantity | ranks of the true value, in ten equal bins | p |
|---|---|---:|
| a[0] | 32 32 23 37 29 29 37 26 24 31 | 0.637 |
| alpha0 | 26 32 32 28 20 35 31 40 28 28 | 0.462 |
| alpha1 | 27 31 31 37 27 35 35 31 17 29 | 0.378 |
| c0 | 39 28 25 30 33 26 28 29 41 21 | 0.249 |
| d0 | 23 31 16 27 23 24 41 42 38 35 | 0.006 |
| d[0] | 24 29 26 26 21 34 26 36 43 35 | 0.132 |
| delta | 33 31 20 27 37 22 33 29 30 38 | 0.335 |
| kappa | 38 28 27 30 24 26 36 19 40 32 | 0.163 |
| lam | 34 35 22 41 29 25 28 37 31 18 | 0.091 |
| lambda0 | 31 35 31 35 31 32 27 18 23 37 | 0.329 |
| lambda[0] | 35 30 34 35 32 25 28 29 24 28 | 0.862 |
| log_nu | 30 30 28 36 28 28 20 32 31 37 | 0.665 |
| log_tau_a | 27 31 28 24 38 24 40 30 29 29 | 0.494 |
| log_tau_c | 37 31 26 39 28 24 35 31 30 19 | 0.267 |
| log_tau_d | 23 35 37 24 27 28 38 22 36 30 | 0.262 |
| log_tau_h | 30 31 29 31 31 37 19 32 28 32 | 0.720 |
| log_tau_lambda | 28 32 22 29 34 33 31 25 23 43 | 0.249 |
| log_tau_m | 38 25 30 38 25 28 30 29 27 30 | 0.699 |
| log_tau_omega | 35 35 26 31 30 22 35 33 30 23 | 0.623 |
| log_tau_u | 21 31 33 27 23 33 30 29 41 32 | 0.395 |
| logit_rho | 25 29 30 38 29 24 23 33 35 34 | 0.582 |
| m0 | 35 33 24 29 27 35 29 31 27 30 | 0.920 |
| u[4] | 33 29 21 29 35 26 29 29 27 42 | 0.384 |

## Worlds

100 companies, six finished years, the seventh forecast; it is a slump. Profit only. *Old* is the same program with the new parts off.

| world | losses in the year | put in: d, delta, alpha1, lambda | found | 80% range held, old | new | after a loss, old | new | CRPS new over old | after a loss |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|
| WRONG: no loss was ever seen before the year forecast | 38 | 0.50, 0.40, -0.30, 0.25 | 0.48, -0.00, -0.29, 0.25 | 69% | 80% | 61% | 78% | 0.891 | 0.889 |
| all new parts are true | 38 | 0.50, 0.40, -0.30, 0.25 | 0.47, 0.38, -0.29, 0.25 | 69% | 82% | 62% | 82% | 0.907 | 0.910 |
| only the state matters | 36 | 0.50, 0.40, 0.00, 0.00 | 0.48, 0.41, -0.03, 0.00 | 75% | 82% | 63% | 82% | 0.988 | 0.978 |
| the old model is true | 36 | 0.00, 0.00, 0.00, 0.00 | -0.01, 0.01, -0.03, 0.00 | 76% | 76% | 75% | 74% | 1.003 | 1.005 |
