# What changed

## Upstream, December 2026

The page can now say something about next year, and it says how often such statements were right.

- **Ten years of history.** 1,612 annual reports and amendments of 136 companies, filed from 2017 to 2026, read from EDINET. Every
  figure keeps its document, XBRL element and filing date, and what was first reported stays apart from later
  corrections. `python -m pipeline.panel` rebuilds it offline.
- **78 more companies**, the ones people pay in daily life, for the study and for Spendscape. The comps page keeps
  its 58.
- **A forecasting study**, planned in writing before any result was seen ([docs/RESEARCH.md](docs/RESEARCH.md)). No
  model could be shown to beat the simple rules, so the page uses a simple rule. The ranges, built to hold 8 times
  in 10, held about 7 in 10; those below 70% are not shown.
- **A section on next year** in English and Japanese: sales, margin and operating profit, each range with its record,
  and forward EV/sales and EV/operating profit. No forecast of the share price.
- **A file for [Spendscape](https://github.com/knowyouareloved/spendscape)** in a [fixed format](docs/SNAPSHOT.md).
- **Workflows.** The monthly refresh extends the history and the forecasts; if that part fails, the old files stay.
  CI also runs the study on made-up companies and the page in three browsers.

Known limits: seven or eight years of forecasts can only show large differences; the companies were chosen in 2026,
so those that failed earlier are missing; the new part of the monthly refresh has not run on GitHub yet.
