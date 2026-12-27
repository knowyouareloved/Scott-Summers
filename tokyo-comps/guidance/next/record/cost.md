# What `pair` costs for a whole market

Invented companies, eight finished years each, 33 industries, one world a row. Four chains of 400 + 400 draws, one after another; minutes of one processor core. Written by `python -m guidance.next.market`.

Put in: d 0.5, delta 0.4, lambda 0.25, alpha1 -0.3.

| companies | half | company-years | numbers sampled | minutes | worst R-hat | smallest effective size | divergences | found: d, delta, lambda, alpha1 |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 300 | sales | 2,400 | 767 | 1 | 1.070 | 69 | 0 | 0.46, none, none, -0.35 |
| 300 | profit | 2,400 | 767 | 2 | 1.221 | 14 | 1 | 0.59, 0.30, 0.24, -0.33 |
| 1,000 | sales | 8,000 | 2,167 | 5 | 1.154 | 19 | 0 | 0.44, none, none, -0.34 |
| 1,000 | profit | 8,000 | 2,167 | 9 | 1.067 | 45 | 0 | 0.51, 0.35, 0.25, -0.30 |
