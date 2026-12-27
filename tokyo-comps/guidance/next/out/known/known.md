# `pair` against known answers

Invented companies only.

## Simulation-based calibration

300 panels drawn from the priors; 17 fits had a divergence (174 draws in all). Rejected after Holm's correction at 5%: none.

| quantity | ranks of the true value, in ten equal bins | p |
|---|---|---:|
| a[0] | 36 31 20 32 32 29 37 31 26 26 | 0.575 |
| alpha0 | 30 30 32 28 17 41 29 26 35 32 | 0.245 |
| alpha1 | 26 29 39 26 33 36 34 30 25 22 | 0.456 |
| c0 | 35 33 29 28 30 28 32 28 34 23 | 0.920 |
| d0 | 23 27 23 23 19 32 39 42 42 30 | 0.010 |
| d[0] | 19 34 32 20 22 30 35 33 37 38 | 0.089 |
| delta | 31 29 25 31 31 28 33 24 29 39 | 0.804 |
| kappa | 37 26 27 38 20 26 32 29 31 34 | 0.419 |
| lam | 36 23 37 39 23 30 25 35 31 21 | 0.154 |
| lambda0 | 31 30 33 34 38 24 30 23 20 37 | 0.290 |
| lambda[0] | 39 25 33 37 33 26 30 26 24 27 | 0.501 |
| log_nu | 34 26 27 32 31 34 18 26 30 42 | 0.202 |
| log_tau_a | 27 33 25 32 23 25 46 29 31 29 | 0.178 |
| log_tau_c | 35 31 26 33 33 33 28 34 31 16 | 0.390 |
| log_tau_d | 20 39 37 19 35 28 34 23 32 33 | 0.084 |
| log_tau_h | 30 27 32 28 35 28 31 29 26 34 | 0.976 |
| log_tau_lambda | 23 33 28 24 36 33 23 34 29 37 | 0.475 |
| log_tau_m | 37 27 29 35 31 24 26 35 29 27 | 0.766 |
| log_tau_omega | 34 34 33 29 23 27 37 31 26 26 | 0.733 |
| log_tau_u | 22 31 36 28 17 30 34 35 37 30 | 0.206 |
| logit_rho | 31 24 31 36 32 19 23 31 36 37 | 0.267 |
| m0 | 35 30 27 21 36 28 31 33 30 29 | 0.786 |
| u[4] | 37 23 29 25 33 25 28 32 28 40 | 0.437 |

## Worlds

100 companies, six finished years, the seventh forecast; it is a slump. Profit only. *Old* is the same program with the new parts off.

| world | losses in the year | put in: d, delta, alpha1, lambda | found | 80% range held, old | new | after a loss, old | new | CRPS new over old | after a loss |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|
| WRONG: no loss was ever seen before the year forecast | 38 | 0.50, 0.40, -0.30, 0.25 | 0.48, 0.00, -0.29, 0.25 | 69% | 80% | 61% | 78% | 0.890 | 0.890 |
| all new parts are true | 38 | 0.50, 0.40, -0.30, 0.25 | 0.47, 0.38, -0.28, 0.25 | 69% | 82% | 61% | 82% | 0.908 | 0.910 |
| only the state matters | 36 | 0.50, 0.40, 0.00, 0.00 | 0.48, 0.41, -0.03, 0.00 | 75% | 83% | 63% | 83% | 0.989 | 0.979 |
| the old model is true | 36 | 0.00, 0.00, 0.00, 0.00 | -0.01, 0.01, -0.03, 0.00 | 76% | 76% | 74% | 74% | 1.004 | 1.004 |
