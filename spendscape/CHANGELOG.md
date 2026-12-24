# What changed

## Unreleased, December 2026: a study, and nothing shipped

No file a visitor loads has changed, and every number of 3.1.0 is unchanged.

- **The month in progress was studied day by day, and the page was left as it is.** The question, with the bar
  written down before any run: on days 5, 10, 15, 20 and 25 of a month, does the figure the forecast card already
  shows beat the rules anyone can apply by hand, and does its range hold as often as it says? On two runs of 1,800
  simulated households it beat "last month's total" and "pace so far" on every day and its 80% range held for 76 to
  85% of months, but on days 20 and 25 it missed by more than plain addition (spent so far plus what the rest of a
  month usually brings): 2.4% and 5.4% more in the first run, 2.8% and 5.3% in the second, where 2% was the limit.
  So the by-day view was not built. The reason was measured: the engine counts the month from its last row, not
  from the day. Telling it the day removes the loss; that is a proposal for the owner, not a change.
  [docs/DESIGN.md](docs/DESIGN.md), section 16; the bar is Part H and the result section 7a of
  [Tokyo Comps' NOWCAST.md](../tokyo-comps/docs/NOWCAST.md).
- **A prototype of that view** is in `tests/proto/month.html`, with made-up numbers and a frame that says so. No
  shipped file points at it, and a check fails if one ever does.

All of it is simulation: no real bank statement was used.

## 3.1.0, December 2026: Upstream

- **A card that shows which listed companies your money went to**, with your own forecast for each and what the
  company's latest annual report says. Shops are matched by a list of names; uncertain ones are asked about and not
  counted. You can correct every match.
- **Company figures from [Tokyo Comps](https://github.com/knowyouareloved/tokyo-comps)**: 133 companies, as a checked
  file in this repository. The page still asks no other site, and CI still tests that.
- **A Tokyo demo** (`?demo=tokyo`): an invented year in yen at real shops.
- **The forecast has a second implementation** in Python, written from the design document. Both agree on every test
  case. A study on simulated households looked for a better method and found none, so the forecast is unchanged.
- **A new workflow, started by hand**, proposes newer company figures as a pull request.

All numbers of earlier versions are unchanged.

Known limits: how often a shop is matched to the right company was only measured on lines written by the author of
the name list. Company ranges held about 7 times in 10 where they were built to hold 8, and the card says so. The new
workflow has not run on GitHub yet.
