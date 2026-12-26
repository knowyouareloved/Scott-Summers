# What changed

## 3.2.0, December 2026: Plan ahead, and which day it is

- **Plan ahead, a new card.** Type an amount and choose a month, up to six months ahead: the card says how likely you are to stay at or
  under it, counted in 1,000 simulated futures drawn from your own rows, and draws them as a fan. The whole year can be asked about once
  December is that near and the ledger has the year from its first day. "What if" cancels one bill or gives it another price, in the
  same futures, and says the difference. Under it stands how such plans would have done on your own earlier months.
- **It was tested before it was shown**, on made-up households: two simulators, a bar written down before the run, a confirmation seed
  nobody chose, one run. Six months ahead passed, eleven did not, so the card reaches six months and says why. All of it is simulation:
  [docs/PLAN-AHEAD.md](docs/PLAN-AHEAD.md) has the results and what they do not show.
- What is typed there is stored nowhere, also not in a kept ledger.
- **The card says why it and the Forecast card differ** for the same month: two methods, one by the month and one by the day.
- A link in the footer leads to the whole project, and a shared link shows a picture.

- **The forecast is counted from the day the statement was made, not from its last row**, wherever something says that day: a
  title line, the file's name, the file's own date, or you. The card names the day and who said so, and one control changes it.
  A file date that cannot be right (an old export copied yesterday) is not used; the card asks instead.
- **Whose numbers change.** Anyone whose file says a day later than its last row: the month in progress has fewer
  days left, so its forecast, its range and "spent by the …" move, and so do Upstream's own forecasts. If the day falls in
  the next month, the last row's month counts as complete and the months ahead move too. Anyone whose file says the very day of its last row: the
  forecast stays, its range can move a little, because earlier months are now replayed on that same day and not on their last row by then.
  Nobody else: without a known day, and in both demos, every number is that of 3.1.0. No sum, category or checksum changes for anybody.
- **On simulated households** the loss to plain addition late in a month is gone (day 25: 3.9% of a month instead of
  4.2%). It is a small gain and no skill beyond addition. [docs/DESIGN.md](docs/DESIGN.md), section 17.
- **A kept ledger and a snapshot now hold the files' dates and your answer**, so a ledger opened weeks later is counted from the
  day it was made. They are written in a new format, which version 3.1 refuses with "saved by a newer version" and leaves alone. This
  version reads both.
- The second implementation in Python follows, and 12 cases were added to the file both are held to; the 42 old ones
  did not change.

## December 2026: a study, and nothing shipped

No file a visitor loads changed with it, and every number of 3.1.0 stayed.

- **The month in progress was studied day by day, and the page was left as it is.** The question, with the bar
  written down before any run: on days 5, 10, 15, 20 and 25 of a month, does the figure the forecast card already
  shows beat the rules anyone can apply by hand, and does its range hold as often as it says? On two runs of 1,800
  simulated households it beat "last month's total" and "pace so far" on every day and its 80% range held for 76 to
  85% of months, but on days 20 and 25 it missed by more than plain addition (spent so far plus what the rest of a
  month usually brings): 2.4% and 5.4% more in the first run, 2.8% and 5.3% in the second, where 2% was the limit.
  So the by-day view was not built. The reason was measured: the engine counts the month from its last row, not
  from the day. Telling it the day removes the loss; that was a proposal for the owner, taken up in 3.2.0.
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
