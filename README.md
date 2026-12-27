# Scott Summers

**Your spending, the companies behind it, and honest forecasts of both.**

**[Open the site](https://hiroyukisen.com/Scott-Summers/)** · [Spendscape](https://hiroyukisen.com/Scott-Summers/spendscape/?demo=tokyo), a private spending analyser · [Tokyo Comps](https://hiroyukisen.com/Scott-Summers/tokyo-comps/), Japanese companies from their own filings · [Beat the sum](https://hiroyukisen.com/Scott-Summers/home/play.html), a two-minute game on real half-year reports

Made by [Hiroyuki Sen](https://hiroyukisen.com), a business and data student.

![A company's year at its half: what is reported, and where it may end](home/share.png)

## The finding

Can a model forecast a Japanese company's sales or profit better than simple arithmetic? We wrote the test down first, twice, and then ran it on ten years of filings by 136 companies. **Neither time could we show that it can.** So the companies' pages use simple rules, and beside every range they print how often such ranges held before: about 7 times in 10, where 8 was the aim.

**The next test is on the record.** Every past year has now been looked at, so a model that does well on them proves nothing. Thirteen forecasters, from plain addition to a hierarchical Bayesian model with its own sampler, have therefore put their forecasts for 123 company-years without an annual report yet [on the record](tokyo-comps/arena/record/2026/), with [the rule that will score them](tokyo-comps/docs/ARENA.md). 119 of them count; none of those years had ended. On the years they were built on, the best new model's error for sales was 34% smaller than the plain sum's and 14% smaller than the best simple rule's. That is what models do on the years they are built on, and seven years do not make the second number clear (11% worse to 36% better). One year cannot settle it: in simulation, three years show the first claim about 3 times in 10 even if it is as true as it looked. The first outcomes that count are due by the end of March 2027.

## What is in here

| Part | What it is | What it shows |
|---|---|---|
| [`spendscape/`](spendscape/) | Reads bank and card exports in the browser and never uploads them. Where the money went, what repeats, what the next months may bring. | A columnar engine in plain JavaScript, no dependency; encrypted storage; a forecast that prints its own track record |
| [`tokyo-comps/`](tokyo-comps/) | Compares listed companies from their annual reports; every number opens its filing. | A Python pipeline over EDINET's XBRL: three accounting standards, 1,612 annual and 3,459 in-year reports, each figure with the day it was filed |
| [`tokyo-comps/lab/`](tokyo-comps/lab/), [`nowcast/`](tokyo-comps/nowcast/) | Two studies registered before the data were read. | Back-tests that cannot see the future, and prove it with planted leaks; a negative result reported as one: [first paper](tokyo-comps/docs/RESEARCH.md), [second paper](tokyo-comps/docs/NOWCAST.md) |
| [`tokyo-comps/arena/`](tokyo-comps/arena/) | Forecasts made before the outcome exists: thirteen forecasters, one lock, one scoring program. | A hand-written No-U-Turn sampler checked against known answers, boosted quantiles, forecast combination, ranges that learn from their misses, and an anytime-valid test |
| [`home/`](home/) | The front page, [the game](https://hiroyukisen.com/Scott-Summers/home/play.html), [the shape of a year](https://hiroyukisen.com/Scott-Summers/home/shape.html), [Follow one number](https://hiroyukisen.com/Scott-Summers/home/trace/), [Inside the forecaster](https://hiroyukisen.com/Scott-Summers/home/machine/), [Who is closer?](https://hiroyukisen.com/Scott-Summers/home/company/) and [the sky at half-year](https://hiroyukisen.com/Scott-Summers/home/sky/). | One figure's way from its filing to the locked forecast, the locked model running in the browser, the locked forecasts against any end of the year you choose, and 917 company-years as a map |

```mermaid
flowchart LR
  E[EDINET filings<br/>5,071 reports] --> P[Pipeline] --> F[Frozen panels]
  F --> S[Two registered studies]
  F --> A[Arena<br/>locked forecasts]
  S --> T[Tokyo Comps page]
  A --> T
  S --> C[Company file<br/>137 KB] --> U[Spendscape]
  B[Your bank exports<br/>never leave the browser] --> U
  N[New filings<br/>refresh, by hand] --> A
  N --> T
```

## The numbers behind the finding

| Question | Compared with | Result | On |
|---|---|---|---|
| Next year's sales growth | the best of four simple rules, "no change" | 0.8% worse (8.5% worse to 6.2% better): no clear difference | 942 forecasts, 8 years |
| Next year's operating margin | the same | 3.0% better (6.7% worse to 12.5% better): no clear difference | 822 forecasts, 7 years |
| This year's sales, after the half-year report | five simple rules, all of which it had to beat | 24% better than the plain sum, level with "usual share of the year": no clear difference | 825 forecasts, 7 years |

- "No clear difference" is not "no difference". Seven or eight years can only show a large edge.
- One simple rule stood out: this year's first half divided by its usual share of the year. For sales its error was 23% smaller than the plain sum's. We noticed it after looking, so it still has to prove itself; it is the main claim of the locked test.
- That a forecast improves as the year goes on is mostly arithmetic: half the error after the half-year report, with half the year still unreported.
- "Plan ahead" in Spendscape draws the coming months as a fan of simulated futures. It passed a bar written before its last run for up to six months and failed for eleven, so the page offers six. All of that is on simulated households: no real bank statement was available.
- Nothing was compared with the forecasts companies publish themselves. We do not have them, and they are the benchmark that matters.

## Privacy

Spendscape contacts no other site. Statements are read in your browser and stay there. If you choose to keep a ledger, it is encrypted on your device. Browser tests prove it on every change. A ledger kept at the page's old address opens at the new one with the same passphrase.

## Run it

```sh
python3 -m http.server 8000                      # the site; then open http://localhost:8000/
(cd spendscape && npm test)                      # nothing to install
cd tokyo-comps
pip install -r requirements-dev.txt -r arena/requirements.txt
python -m pytest -q                              # pipeline, studies and arena
python -m nowcast.study --smoke --check          # a whole study on made-up companies, reproduced byte for byte
```

No key and no network are needed. How the filings got here, and how new ones come in as a pull request: [docs/DATA-ROUTE.md](docs/DATA-ROUTE.md).

## Limits worth knowing

- Nobody outside the project has reviewed the studies, and no native reader has read the Japanese.
- The filings are what EDINET serves today, not what it served on the filing day; one edited in place cannot be told from the original.
- Twelve annual reports of two companies are listed without a securities code and are missing from the first study's data. Three companies have a nine-month year standing as a full year. Both are listed in the papers with what they touch.
- Shops were matched to companies on lists written by the author, not on a real Japanese statement.
- Nothing here is investment advice, and nothing is said about share prices.

This repository joins [spendscape](https://github.com/knowyouareloved/spendscape) and [tokyo-comps](https://github.com/knowyouareloved/tokyo-comps) with every commit of both. The name is a nod to a comic-book character known for his vision; the project is not affiliated with or endorsed by Marvel. MIT licence. Company data: EDINET (Financial Services Agency of Japan), Public Data License 1.0.
