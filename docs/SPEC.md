# tokyo comps — build spec (shared by both agents)

Owner: Hiroyuki Sen (GitHub knowyouareloved). Repo: knowyouareloved/tokyo-comps.
Live: https://hiroyukisen.com/tokyo-comps/

Trading comparables for Japanese listed companies, built on EDINET filings.
Pick a company, see its peers' multiples, and get an implied valuation range
("football field") in English or Japanese.

## Golden rule
Never invent financial data. The shipped site only shows numbers the pipeline
computed from EDINET + a price feed. Test fixtures are synthetic and clearly
labelled SYNTHETIC; they never end up in `data/comps.json`.

## Layout
```
tokyo-comps/
  index.html  app.js  styles.css      # static site (agent B), no build step, no deps
  src/  (optional JS modules: i18n.js, stats.js, chart.js)
  data/universe.json                  # hand-written, both agents read it
  data/comps.json                     # written ONLY by the pipeline
  pipeline/                           # python (agent A)
    edinet.py  parse.py  prices.py  build.py  elements.yaml
  tests/  (python: pytest; js: tests/*.mjs run with node)
  .github/workflows/refresh.yml       # monthly + manual: runs pipeline, commits data
  .github/workflows/ci.yml            # pytest + node tests on push
  README.md  LICENSE (MIT, Hiroyuki Sen)
```

## data/universe.json (already written — see file)
Sectors with peer sets keyed by TSE code. Banks/insurers are deliberately
excluded (EV multiples don't apply to balance-sheet businesses); README
explains this.

TSE codes are 4-character strings: digits, or since 2024 alphanumeric (e.g.
509A). Never parse them as numbers.
- Pipeline: `edinet.sec_code()` maps a code to EDINET's 5-character
  `secCode` (code + "0"), case-insensitively, and raises on anything
  malformed. A test checks every code in `universe.json`.
- Site: the URL hash selects a company (`#7203`). `src/codes.js`
  `parseCode()` validates it (`/^[0-9][0-9A-Z]{3}$/`, upper-cased); an
  invalid or unknown hash falls back to the default company.

## data/comps.json — the contract
```json
{
  "generated_at": "2027-01-05T03:00:00Z",
  "source_note": "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan. Prices: <provider>",
  "currency": "JPY",
  "companies": {
    "7203": {
      "code": "7203",
      "name_en": "Toyota Motor", "name_ja": "トヨタ自動車",
      "sector": "autos",
      "edinet_code": "E02144",            // as found in the filing list
      "doc_id": "S100XXXX",               // annual report used
      "filing_date": "2026-06-18",
      "fiscal_year_end": "2026-03-31",
      "accounting": "IFRS" | "JGAAP" | "USGAAP",
      "units": "JPY",                     // all money values in yen (not millions)
      "financials": {
        "revenue": 0, "operating_income": 0, "d_and_a": 0, "ebitda": 0,
        "net_income": 0,                  // attributable to owners of parent
        "total_equity": 0,                // attributable to owners of parent
        "cash": 0, "total_debt": 0, "non_controlling_interests": 0,
        "shares_outstanding": 0           // issued minus treasury, at FY end
      },
      "market": {
        "price": 0, "price_date": "2027-01-04",
        "high_52w": 0, "low_52w": 0,
        "market_cap": 0,                  // price * shares_outstanding
        "enterprise_value": 0             // mcap + debt + NCI - cash
      },
      "multiples": {                      // null when undefined (neg denominator / missing)
        "ev_sales": 0, "ev_ebitda": 0, "pe": 0, "pb": 0
      },
      "flags": ["d_and_a_missing", ...],  // anything the reader should know
      "provenance": { "revenue": "jpcrp_cor:NetSalesSummaryOfBusinessResults", ... }
    }
  }
}
```
Rules: multiples are null if denominator <= 0 or an input is missing. EBITDA =
operating income + D&A (from the cash-flow statement). `provenance` records the
XBRL element ID each number came from, so every figure is traceable.

## The site
No build step, no dependencies, no requests to other servers (the Content-Security-Policy
in `index.html` enforces that), and no HTML made from strings: `src/view/dom.js` is the
only place that creates elements, and data goes in as text.

- `app.js` keeps one state object and redraws from it. `src/view/*.js` are the sections.
- Pure modules, tested without a browser: `src/fieldmodel.js` (what the football field
  draws), `src/trace.js` (where a number comes from), `src/evview.js` (one EV view for the
  company and all its peers at once), `src/url.js`, `src/csv.js`, `src/names.js`.
- The address holds the view: `#7203&peers=7267,7269&ev=industrial&sort=-pb&assume=8,1,60&lang=ja`. Only
  what differs from the default is written, and a plain `#7203` always works.
- Football field: per method, one mark per peer at the price its multiple gives, a bar from
  the 25th to the 75th percentile, a tick at the median, a bracket for where the median goes
  if one peer is left out, and the 52-week range. The axis starts at zero; a peer far beyond
  it is pinned to the edge with its price. A method that can't be used stays in the chart
  and says why.
- Colours have fixed meanings: yellow is the chosen company, a red double rule is a total.
- Every field of contract v2 is optional. `tests/render.test.mjs` draws every company in
  both languages and all EV views, and also a `comps.json` without any of the new fields.
- "What the price takes for granted" (`src/view/outlook.js`) reads P/B backwards with
  `src/forecast.js`. When `data/forecast.json` exists, a fan chart appears under it with its
  backtest beside it. A forecast is never turned into a price.
- `data/static.html` is the page without JavaScript. Run `node tools/static.mjs` after every
  rebuild of `data/comps.json`; a test fails when it is out of date.
- `share.png` is the link preview, drawn by `tools/share.html` with the site's own chart.
- A first visit must stay under 160 KB compressed (tested).

If data/comps.json is missing or empty, the site must show a clear
"data not generated yet" state (not broken UI). Never ship sample numbers in the site.

## data/research/bridge.json (written by `python -m research.bridge_items`)
Optional: the site works without it. Items for the EV bridge that need the text of the filing, plus tagged
fallbacks for an older `comps.json`. `companies[code]` holds:

- `doc_id`: the filing it was read from. `src/bridge.js` ignores the entry when it differs from the company's.
- `equity_method_investments`, `equity_method_income`, `pension_liability`, `nci_income`, `goodwill_amortization`,
  `short_term_investments`, `net_income_continuing` (yen or null). A non-null value in `comps.json` wins.
- `finance` (Toyota, Honda, Nissan, AEON, Seven & i): the finance arm's `revenue` (external), `operating_income`,
  `d_and_a`, `goodwill_amortization`, `debt`, `cash`, `equity`, `equity_basis` ("reported" | "proxy" | null) and
  the rest of the group's `industrial_debt`, `industrial_cash`, `industrial_pension`.
- `provenance`: element ID or quoted sentence per value (`finance.<key>` for the finance block).

`research/out/` holds frozen inputs and results for the test that compares JavaScript with Python. Rerun
`python -m research.study --write` after changing a method, not after a data refresh.

## Data quality files (written by the pipeline after every build)

- `data/quality.json`, `data/QUALITY.md`: `python -m pipeline.checks`. Every number
  of `comps.json` is compared with a second place in the same filing. Per company:
  `verdict` (`ok`, `review`, `problem`, `not_fetched`) and `checks[]` with `id`,
  `metric`, `status` (`pass`, `warn`, `error`, `skip`), `expected` (the second route),
  `actual` (ours), `diff`, `evidence` (element IDs), and `en` / `ja` sentences ready to
  show. A `note` {`kind`, `en`, `ja`} is a person's reading of that warning; it comes from
  `data/quality_notes.json` and lapses when the company files a new report (`doc_id`).
- `data/checks_measured.json`: `python -m pipeline.checks_experiment`, run by hand when
  the checks change. Plants wrong mappings and counts how many the checks catch.
- `data/peers.json`: `python -m pipeline.peers`. How alike the companies of a sector are:
  range of size, margins, growth and debt, year-end months, accounting standards,
  and for each company its peers ordered by closeness (0 = identical).

`data/universe.json` may also carry, per company, `short_en` / `short_ja` (chart labels)
and `added` (the date, which is a key of the top-level `sources` saying where code and
names were checked). A company without a downloaded report has `status: "not_fetched"`
in `comps.json`; that is normal until the next refresh, not an error.
