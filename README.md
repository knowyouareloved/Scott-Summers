# Scott Summers

**Your spending, the companies behind it, and honest forecasts of both.**

Three pieces of work that answer one question from two ends: where does a household's money go, and what is likely to happen next, for the household and for the listed companies it pays.

| Part | Folder | What it is |
|---|---|---|
| **Spendscape** | [`spendscape/`](spendscape/) | A private spending analyser that runs entirely in the browser. Reads bank and card exports, shows where the money went, forecasts next month with a range and its track record. |
| **Tokyo Comps** | [`tokyo-comps/`](tokyo-comps/) | A page that compares listed Japanese companies from their own filings, with every number traceable to its source, and a pipeline that reads ten years of annual reports. |
| **The forecasting lab** | [`tokyo-comps/lab/`](tokyo-comps/lab/) | A pre-registered study in Python: can anything forecast a company's next year better than "no change"? The answer and the evidence are in [`RESEARCH.md`](tokyo-comps/docs/RESEARCH.md). |

## How the parts fit

```mermaid
flowchart LR
  F[Annual reports<br/>EDINET, 2017 to 2026] --> P[Pipeline<br/>136 companies, 1,612 filings]
  P --> L[Forecasting lab<br/>pre-registered study]
  P --> T[Tokyo Comps page]
  L --> T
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
```

Copy a fresh company file from one part to the other: `cd spendscape && npm run sync:companies`.

## Limits worth knowing

- Merchant matching was measured only on lists written by its author; no real Japanese bank statement was available.
- The household results are simulation.
- Three companies have a nine-month year standing as a full year in the history (listed, with what it touches, in the paper).
- The Japanese text has not been read by a native reader.
- Nothing here is investment advice, and the card claims no link between a company's figures and what you will spend there.

## About this repository

It joins two repositories, [spendscape](https://github.com/knowyouareloved/spendscape) and [tokyo-comps](https://github.com/knowyouareloved/tokyo-comps), with every commit of both kept. For now the live pages and the monthly data refresh still run from those two; the workflows in the two folders are kept for reference and only [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs here.

The name is a nod to a comic-book character known for his vision. This project is not affiliated with or endorsed by Marvel.

MIT licence. Company data: EDINET (Financial Services Agency of Japan), under the Public Data License 1.0.
