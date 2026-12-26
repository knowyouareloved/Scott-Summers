# What each part of the hierarchical model is worth (SYNTHETIC PANEL: made-up companies)

**WORKSHOP: exploratory. Every fiscal year scored here had been looked at before these models were built, so nothing in this file shows that a model is better than another. The test is the locked forecasts in arena/record.**

The model fitted again without one part at a time, on the same forecasts; positive: worse without it. The variants use half the chains, so differences of a few tenths of a percent are the sampler's.

## Revenue, 247 forecasts

| switched off | CRPS | worse by | 95% interval over fiscal years | years worse | 80% range held | by fiscal year |
|---|---:|---:|---|---:|---:|---|
| nothing | 0.00930 | | | | 86% | 100 46 75 96 90 93 98 |
| company scale | 0.00928 | -0.2% | -1.5% to +1.4% | 5 of 7 | 85% | 97 46 75 100 87 90 98 |

6 fits: largest R-hat 1.149, divergences 0 in 1200 draws.

## Operating profit, 266 forecasts

| switched off | CRPS | worse by | 95% interval over fiscal years | years worse | 80% range held | by fiscal year |
|---|---:|---:|---|---:|---:|---|
| nothing | 0.00297 | | | | 79% | 80 65 72 81 86 85 85 |
| company scale | 0.00294 | -1.1% | -3.2% to +0.9% | 2 of 7 | 80% | 86 65 75 81 86 85 85 |

5 fits: largest R-hat 1.133, divergences 0 in 1000 draws.
