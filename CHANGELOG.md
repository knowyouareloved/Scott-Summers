# What changed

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
