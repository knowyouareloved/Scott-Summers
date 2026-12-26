# What each part of the hierarchical model is worth

**WORKSHOP: exploratory. Every fiscal year scored here had been looked at before these models were built, so nothing in this file shows that a model is better than another. The test is the locked forecasts in arena/record.**

The model fitted again without one part at a time, on the same forecasts; positive: worse without it. The variants use half the chains, so differences of a few tenths of a percent are the sampler's.

## Revenue, 825 forecasts

| switched off | CRPS | worse by | 95% interval over fiscal years | years worse | 80% range held | by fiscal year |
|---|---:|---:|---|---:|---:|---|
| nothing | 0.02680 | | | | 76% | 67 71 74 59 77 95 86 |
| company scale | 0.02709 | +1.1% | -3.3% to +5.8% | 5 of 7 | 78% | 69 71 72 71 79 95 84 |
| company level | 0.02759 | +3.0% | -0.1% to +5.9% | 5 of 7 | 77% | 69 69 71 64 80 95 84 |
| tails | 0.02713 | +1.2% | -0.9% to +3.0% | 4 of 7 | 77% | 66 67 78 66 78 96 86 |
| year level and year scale | 0.02795 | +4.3% | -1.8% to +10.7% | 5 of 7 | 70% | 57 54 75 52 77 95 79 |
| regime | 0.02694 | +0.5% | -0.8% to +1.8% | 4 of 7 | 77% | 68 70 74 64 77 96 86 |
| sectors | 0.02711 | +1.1% | -6.6% to +8.5% | 3 of 7 | 76% | 69 63 71 62 79 96 87 |

132 fits: largest R-hat 1.062, divergences 108 in 170000 draws.

## Operating profit, 843 forecasts

| switched off | CRPS | worse by | 95% interval over fiscal years | years worse | 80% range held | by fiscal year |
|---|---:|---:|---|---:|---:|---|
| nothing | 0.01702 | | | | 70% | 64 67 56 68 66 85 82 |
| company scale | 0.01835 | +7.8% | +2.2% to +13.1% | 7 of 7 | 66% | 61 63 54 64 61 80 78 |
| company level | 0.01692 | -0.6% | -2.7% to +1.6% | 5 of 7 | 71% | 70 69 56 67 67 85 82 |
| tails | 0.01689 | -0.7% | -2.4% to +1.0% | 3 of 7 | 71% | 65 71 57 66 66 86 82 |
| year level and year scale | 0.01688 | -0.8% | -5.1% to +3.5% | 3 of 7 | 70% | 64 54 55 68 76 89 80 |
| regime | 0.01697 | -0.3% | -0.5% to -0.0% | 1 of 7 | 70% | 63 68 57 67 69 84 81 |
| sectors | 0.01649 | -3.1% | -20.6% to +14.4% | 5 of 7 | 71% | 68 72 58 66 71 85 78 |

138 fits: largest R-hat 1.044, divergences 556 in 198000 draws.
