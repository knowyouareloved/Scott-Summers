# Scott Summers

Two web pages about money, and the forecasts behind them. Spendscape reads your own bank statements. Tokyo Comps reads the annual reports of Japanese companies.

**[Open the site](https://hiroyukisen.com/Scott-Summers/)** · [Spendscape](https://hiroyukisen.com/Scott-Summers/spendscape/?demo=tokyo), a private spending analyser · [Tokyo Comps](https://hiroyukisen.com/Scott-Summers/tokyo-comps/), Japanese companies from their own filings · [eight pages to try](https://hiroyukisen.com/Scott-Summers/#pages), from a two-minute game to a search over every listed company

![A company's year at its half: what is reported, and where it may end](home/share.png)

## The finding

Can a model forecast a Japanese company's sales or profit better than simple arithmetic? We wrote the test down first, twice, and then ran it on ten years of filings by 136 companies. Neither time could we show that it can. So the companies' pages use simple rules, and beside every range they print how often such ranges held before: about 7 times in 10, where 8 was the aim.

The next test is under way. Every past year has now been looked at, so a model that does well on them proves nothing. Thirteen forecasters, from plain addition to a hierarchical Bayesian model with its own sampler, have put forecasts for 123 company-years [on the record](tokyo-comps/arena/record/2026/) before their annual reports exist, with [the rule that will score them](tokyo-comps/docs/ARENA.md). One year cannot settle it. The first outcomes that count are due by the end of March 2027.

## New in late December 2026: from 136 companies towards all of them

The 136 companies were chosen by hand. We now have EDINET's list of every company that was listed at some time in the last ten years: 4,478 companies and 143,510 reports. On 28 to 30 December we fetched the reports of about half of them, so 2,303 companies have figures here. The other 2,171 stay unread for one test.

- [Look up a company](https://hiroyukisen.com/Scott-Summers/home/warehouse/): search all 4,478, see the figures of 2,303, or query the tables in SQL. It runs in the browser.
- [The warehouse](tokyo-comps/docs/WAREHOUSE.md) turns reports into tables. It can say what was known on a given day, and it leads each figure back to the line of the report it came from. It holds 46,484 reports.
- [Fetching the reports](tokyo-comps/docs/MARKET.md) took 30 hours, one request at a time. Checks stop a load with bad data. Half of the new companies stay unread until the rules of [a test on them](tokyo-comps/docs/UNSEEN.md) are public.
- [Emissions](tokyo-comps/docs/EMISSIONS.md): the environment ministry's figures for 841 of the companies, fiscal 2009 to 2020. They stand beside the sales on the look-up page, and have a table of their own there.
- [Models for thousands of companies](tokyo-comps/docs/SCALE.md): three new ones, trained on 1,734 companies and tested on companies hidden from them. For sales none beat the old model. For profit one was ahead, but a single company made the difference. Fifty companies taught the model of sales as much as 1,100 did.
- [What could go wrong](docs/SECURITY.md) with the key, the packages and the data, and what stops it.

## What is in here

| Part | What it is | What it shows |
|---|---|---|
| [`spendscape/`](spendscape/) | Reads bank and card exports in the browser and never uploads them. Where the money went, what repeats, what the next months may bring. | A columnar engine in plain JavaScript, no dependency; encrypted storage; a forecast that prints its own track record |
| [`tokyo-comps/`](tokyo-comps/) | Compares listed companies from their annual reports; every number opens its filing. | A Python pipeline over EDINET's XBRL: three accounting standards, 1,612 annual and 3,459 in-year reports, each figure with the day it was filed |
| [`lab/`](tokyo-comps/lab/), [`nowcast/`](tokyo-comps/nowcast/) in there | Two studies registered before the data were read. | Back-tests that cannot see the future, and prove it with planted leaks; a negative result reported as one: [first paper](tokyo-comps/docs/RESEARCH.md), [second paper](tokyo-comps/docs/NOWCAST.md) |
| [`arena/`](tokyo-comps/arena/) in there | Forecasts made before the outcome exists: thirteen forecasters, one lock, one scoring program. | A hand-written No-U-Turn sampler checked against known answers, forecast combination, an anytime-valid test |
| [`tide/`](tokyo-comps/tide/), [`guidance/`](tokyo-comps/guidance/) in there | Exploratory: the total of all companies while they report one by one; the locked model asked about companies it never met. | Joint forecasts with their losses first: [method and results](tokyo-comps/docs/TIDE.md), [the models](tokyo-comps/guidance/README.md), [three candidates for a better one, none passed](tokyo-comps/docs/NEXT.md) |
| [`market/`](tokyo-comps/market/), [`warehouse/`](tokyo-comps/warehouse/), [`emissions/`](tokyo-comps/emissions/) in there | The whole market: every filer listed, the reports of 2,303 companies read, the others kept unread for a test. | A fetch that can be interrupted; tables with the day each figure became known; checks that say how many faults they miss |
| [`home/`](home/) | The front page and eight pages to try, in English and Japanese. | A small SQL engine and the locked model's arithmetic, both in the browser; no framework |

```mermaid
flowchart LR
  E[EDINET filings<br/>of 136 companies] --> P[Pipeline] --> F[Frozen panels]
  F --> S[Two registered studies]
  F --> A[Arena<br/>locked forecasts]
  S --> T[Tokyo Comps]
  A --> T
  A --> H[Eight pages to try]
  S --> C[Company file] --> U[Spendscape]
  B[Your bank exports<br/>never leave the browser] --> U
  N[New filings<br/>refresh, by hand] --> A
  N --> T
  L[List of all 4,478<br/>listed companies] --> W[Warehouse<br/>tables] --> H
  P --> W
  M[Reports of 2,167<br/>more companies] --> W
  Z[2,171 companies<br/>unread until the test] -.-> W
  G[Emissions<br/>environment ministry] --> W
```

## The numbers behind the finding

| Question | Compared with | Result | On |
|---|---|---|---|
| Next year's sales growth | the best of four simple rules, "no change" | 0.8% worse (8.5% worse to 6.2% better): no clear difference | 942 forecasts, 8 years |
| Next year's operating margin | the same | 3.0% better (6.7% worse to 12.5% better): no clear difference | 822 forecasts, 7 years |
| This year's sales, after the half-year report | five simple rules, all of which it had to beat | 24% better than the plain sum, level with "usual share of the year": no clear difference | 825 forecasts, 7 years |

- "No clear difference" is not "no difference". Seven or eight years can only show a large edge.
- One simple rule stood out: this year's first half divided by its usual share of the year. For sales its error was 23% smaller than the plain sum's. We noticed it after looking, so it still has to prove itself; it is the main claim of the locked test.
- On the years they were built on, the best new model's error for sales was 34% smaller than the plain sum's and 14% smaller than the best simple rule's (11% worse to 36% better). Models do that on such years.
- "Plan ahead" in Spendscape draws the coming months as a fan of simulated futures. It passed a bar written before its last run for up to six months and failed for eleven, so the page offers six. All of that is on simulated households: no real bank statement was available.
- Nothing was compared with the forecasts companies publish themselves. They are the benchmark that matters. The protocol for it is [a draft](tokyo-comps/docs/GUIDANCE.md), and whether their releases may be read for this is not settled.

## Run it

```sh
python3 -m http.server 8000                      # the site; then open http://localhost:8000/
(cd spendscape && npm test)                      # nothing to install
cd tokyo-comps
pip install -r requirements-dev.txt -r arena/requirements.txt
python -m pytest -q                              # pipeline, studies, arena, market, emissions
python -m nowcast.study --smoke --check          # a whole study on made-up companies, reproduced byte for byte
```

No key and no network are needed. The warehouse has [its own page](tokyo-comps/docs/WAREHOUSE.md) and needs one more package. How the filings got here, and how new ones come in as a pull request: [docs/DATA-ROUTE.md](docs/DATA-ROUTE.md). What changed: [CHANGELOG](tokyo-comps/CHANGELOG.md).

## Limits worth knowing

- Nobody outside the project has reviewed the studies, and no native reader has read the Japanese.
- The 136 companies are large and were chosen in 2026, so those that failed before then are missing. Everything said about forecasts rests on them.
- The filings are what EDINET serves today, not what it served on the filing day; one edited in place cannot be told from the original.
- Twelve annual reports of two companies are listed without a securities code and are missing from the first study's data. Three companies have a nine-month year standing as a full year. Both are listed in the papers with what they touch.
- Spendscape contacts no other site; statements stay in your browser, and browser tests check that on every change. Shops were matched to companies on lists written by the author, not on a real Japanese statement.
- Nothing here is investment advice, and nothing is said about share prices.

This repository joins [spendscape](https://github.com/knowyouareloved/spendscape) and [tokyo-comps](https://github.com/knowyouareloved/tokyo-comps) with every commit of both. The name is a nod to a comic-book character known for his vision; the project is not affiliated with or endorsed by Marvel. MIT licence. Company data: EDINET (Financial Services Agency of Japan) and, for emissions, the Ministry of the Environment, both under the Public Data License 1.0, processed by this project.
