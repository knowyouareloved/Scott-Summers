# Scott Summers

**Your spending, the companies behind it, and honest forecasts of both.**

Four pieces of work that answer one question from two ends: where does a household's money go, and what is likely to happen next, for the household and for the listed companies it pays.

| Part | Folder | What it is |
|---|---|---|
| **Spendscape** | [`spendscape/`](spendscape/) | A private spending analyser that runs entirely in the browser. Reads bank and card exports, shows where the money went, forecasts next month with a range and its track record. |
| **Tokyo Comps** | [`tokyo-comps/`](tokyo-comps/) | A page that compares listed Japanese companies from their own filings, with every number traceable to its source, and a pipeline that reads ten years of annual reports. |
| **The forecasting lab** | [`tokyo-comps/lab/`](tokyo-comps/lab/) | A pre-registered study in Python: can anything forecast a company's next year better than "no change"? The answer and the evidence are in [`RESEARCH.md`](tokyo-comps/docs/RESEARCH.md). |
| **The nowcast** | [`tokyo-comps/nowcast/`](tokyo-comps/nowcast/) | A second pre-registered study: during a fiscal year, as quarterly and half-year reports arrive, can the full year be predicted better than by arithmetic on those reports? Protocol and paper: [`NOWCAST.md`](tokyo-comps/docs/NOWCAST.md). |

## How the parts fit

```mermaid
flowchart LR
  F[Annual reports<br/>EDINET, 2017 to 2026] --> P[Pipeline<br/>136 companies, 1,612 filings]
  Q[Quarterly and half-year reports<br/>3,459 filings] --> P
  P --> L[Forecasting lab<br/>pre-registered study]
  P --> N[Nowcast<br/>pre-registered study]
  P --> T[Tokyo Comps page]
  L --> T
  N --> T
  L --> S[Company file<br/>133 companies, 137 KB]
  S --> U[Spendscape<br/>Upstream card]
  B[Your bank exports<br/>never leave the browser] --> U
```

Spendscape's "Upstream" card matches the shops in your statements to listed companies and shows, side by side, your own spending forecast for them and each company's reported figures and forecast. The only thing that crosses from one part to the other is one small, versioned file of public company figures. A check in this repository fails if the two copies of that file ever differ.

## What the study found

The study was registered before any real result existed: the questions, the methods, the scores and the rule for what would count as better.

- **No tested model clearly beat "no change".** Revenue growth: the pooled model was 0.8% worse (plausible range 8.5% worse to 6.2% better), over 942 forecasts and 8 years. Operating margin: 3.0% better (6.7% worse to 12.5% better), over 822 forecasts and 7 years. Both read as "no clear difference", so the pages use a simple rule.
- **The ranges ran narrow.** Built to hold 8 times in 10, they held 68.8% for sales, 71.7% for margin and 70.5% for operating profit one year ahead. By a limit set before the test, sales shows no range at all, and the others say they are somewhat too narrow.
- **Nothing replaced Spendscape's own forecast.** On simulated households the best candidate gained 0.7% against a required 5%.
- An independent check recomputed the headline numbers from the raw output, and a second one traced all 109,627 stored figures back to their filings.

A negative result, reported as one. What would be tested next, and how, is in the last section of the paper.

## What the second study found (December 2026)

The first study's limit was information: one figure per company per year. The second asks what the reports filed *during* a year add. Its protocol was registered when only the number of such reports was known, reviewed by the authors of the pipeline and of the forecasting code, and the run was made once on a frozen panel: 3,459 quarterly and half-year reports of the same 136 companies, each figure with the day its report was filed.

- **No method tested could be shown to beat arithmetic on the reports filed so far.** Both registered verdicts, for full-year revenue and for operating profit after the half-year report, are "no clear difference".
- **The tested rule was clearly ahead of the plain sum and could not be told from the seasonal-share rule.** For revenue at the half year it saved 24% of the error of "reported so far plus what the rest of last year brought" (interval over years 11 to 39%, 825 forecasts, 7 fiscal years). It was level with "reported so far divided by the company's own usual share of the year" (interval over years: 22% worse to 18% better). It had to beat all five simple rules to be called better.
- **The page shows the plain sum because** that was fixed before the data were read. For revenue it is not the best of the simple rules: dividing by the company's usual share of the year missed by 23% less at the half year (interval over years above zero). Changing the shipped rule after seeing which one won is what the protocol forbids; it is a proposal for the next registration.
- **About half of the change so far carries into the rest of the year**: revenue 0.43, 0.55, 0.64 after the first quarter, the half year and the third quarter; operating profit 0.34, 0.46, 0.40. This is a description of how these companies' years unfold, and stands whatever the verdict.
- **The ranges ran narrow again.** Built to hold 8 times in 10, they held 74.9% (revenue) and 72.8% (profit) after the half-year report; after the first quarter 60.4% and 65.7%, too few to be shown.
- **That a forecast improves as the year goes on is arithmetic, not a finding**: after the half-year report the error for revenue, by the plain sum, is 50% of the start-of-year error with 52% of the year unreported.
- **Households: the same question for a month in progress, on simulated ledgers.** Spendscape's shipped figure beat "last month" and "pace so far" on every day tested and its range was honest, but it failed the bar registered in advance on both runs: late in the month it lost to plain addition. Nothing was added to Spendscape.
- **Not compared with the forecasts companies publish themselves.** Most listed companies publish a full-year forecast outside EDINET; we do not have them, and they would be the benchmark to beat.

No quarterly report has been filed with EDINET for a quarter starting on or after 1 April 2024; a company now files one half-year report a year. For a year in progress the page can therefore show two points, the start and the half year; the first- and third-quarter results describe the years to 2024.

Fetching the reports also showed a gap in the first study's data: twelve annual reports of two companies are listed by EDINET with no securities code and were never found ([how the data got here](docs/DATA-ROUTE.md)).

## The privacy promise

Spendscape contacts no other site. Your statements are read in your browser and stay there; the optional vault encrypts what you choose to keep. Company figures are a file shipped with the page, not a request made about you. Putting the projects in one repository changes none of this, and the browser tests that prove it run on every change here.

## Run it

```sh
# Spendscape: no build step
cd spendscape && npm test          # 642 unit tests
python3 -m http.server 8000        # then open http://localhost:8000/?demo=tokyo for a made-up Tokyo ledger in yen

# Tokyo Comps and the lab
cd tokyo-comps
pip install -r requirements-dev.txt -r lab/requirements.txt
python -m pytest -q                # pipeline and lab tests
python -m lab.study --smoke --check   # the study on made-up companies, reproduced byte for byte
python -m nowcast.study --smoke --check   # the in-year study on a made-up panel, likewise (see the note on pictures)
python -m pipeline.inyear --check     # the real in-year panel rebuilt from the kept reports
python -m pipeline.inyear --frozen    # ... and unchanged since the registered run
```

A note on that check: it also compares four pictures, and a PNG's bytes depend on the machine that drew it. If it reports that only `skill.png`, `coverage.png`, `narrowing.png` and `carry.png` differ, the numbers were reproduced; CI compares the four data files and redraws the pictures.

No key and no network are needed for any of this. Where the real filings came from, and how to fetch them again with a key of your own: [docs/DATA-ROUTE.md](docs/DATA-ROUTE.md).

Copy a fresh company file from one part to the other: `cd spendscape && npm run sync:companies`.

## Limits worth knowing

- Merchant matching was measured only on lists written by its author; no real Japanese bank statement was available.
- The household results are simulation.
- Three companies have a nine-month year standing as a full year in the history (listed, with what it touches, in the paper).
- The Japanese text has not been read by a native reader.
- The second study has seven fiscal years at the half year and five or six at the quarters, three of them the pandemic's. It could only have seen a large edge.
- The reports are what EDINET serves today, not what it served on the filing day; a document edited in place cannot be told from the original.
- Nothing here is investment advice, and the card claims no link between a company's figures and what you will spend there.

## About this repository

It joins two repositories, [spendscape](https://github.com/knowyouareloved/spendscape) and [tokyo-comps](https://github.com/knowyouareloved/tokyo-comps), with every commit of both kept. For now the live pages and the monthly data refresh still run from those two; the workflows in the two folders are kept for reference and only [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs here. It reads and never writes, and uses no secret. This repository does not hold the EDINET key; what that meant for the data, what each workflow may write, and a proposal for moving the refresh here are in [docs/DATA-ROUTE.md](docs/DATA-ROUTE.md).

The name is a nod to a comic-book character known for his vision. This project is not affiliated with or endorsed by Marvel.

MIT licence. Company data: EDINET (Financial Services Agency of Japan), under the Public Data License 1.0.
