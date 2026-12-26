# tokyo comps: how the parts fit together

Owner: Hiroyuki Sen (GitHub knowyouareloved). Repo: knowyouareloved/Scott-Summers, folder tokyo-comps.
Live: https://hiroyukisen.com/Scott-Summers/tokyo-comps/

Trading comparables for Japanese listed companies, built on EDINET filings.
Pick a company and see where it trades against its peers, in English or Japanese.
This file is the contract between the pipeline, the page and the research. The
reasoning behind the numbers is in METHODS.md and FORECASTS.md.

## Golden rule
Never invent financial data. The shipped site only shows numbers the pipeline
computed from EDINET + a price feed. Test fixtures are synthetic and clearly
labelled SYNTHETIC; they never end up in `data/comps.json`.

## Layout
```
tokyo-comps/
  index.html  app.js  theme.js  styles.css  fonts/  share.png   # static site, no build step, no deps
  src/                                # pure modules: maths, words, addresses
  src/view/                           # the sections of the page, the only code that touches the DOM
  tools/                              # static.mjs writes data/static.html; share.html draws share.png
  data/universe.json                  # hand-written: sectors, companies, short names
  data/comps.json  data/provenance/   # written ONLY by the pipeline
  data/facts/  data/quotes.json       # its raw material, also written only by it
  data/quality*.json  peers.json  history.json  forecast.json  research/   # derived from the above
  pipeline/
    edinet.py  prices.py              # the outside world
    facts.py  parse.py  notes.py  elements.yaml   # filing -> numbers
    build.py  gate.py                 # put together, check, publish
    checks.py  peers.py  history.py   # second look, likeness of peers, five-year table
  research/                           # bridge_items.py (finance arms), study.py, forecast/
  docs/                               # SPEC.md, METHODS.md, FORECASTS.md
  tests/  (python: pytest; js: tests/*.mjs run with node)
  .github/workflows/refresh.yml       # monthly + manual: runs pipeline, commits data
  .github/workflows/ci.yml            # mypy, pytest, rebuild check, node tests
  README.md  LICENSE (MIT, Hiroyuki Sen)
```

## data/universe.json
Sectors with peer sets keyed by TSE code. Banks/insurers are deliberately
excluded (EV multiples don't apply to balance-sheet businesses); README
explains this.

TSE codes are 4-character strings: digits, or since 2024 alphanumeric (e.g.
509A). Never parse them as numbers.
- Pipeline: `edinet.sec_code()` maps a code to EDINET's 5-character
  `secCode` (code + "0"), case-insensitively, and raises on anything
  malformed. A test checks every code in `universe.json`. A code added later
  makes the next refresh search the full 400 days once; until then the company
  has `status: "not_fetched"`.
- Site: the URL hash selects a company (`#7203`). `src/codes.js`
  `parseCode()` validates it (`/^[0-9][0-9A-Z]{3}$/`, upper-cased); an
  invalid or unknown hash falls back to the default company.

## Two halves: facts and numbers

```
EDINET ─► data/filings.json (which report)  ─► data/facts/<code>.tsv ─┐
price feed ───────────────────────────────► data/quotes.json ─────────┤ assemble()
                                             pipeline/elements.yaml ──┴─► data/comps.json
                                                                          data/provenance/<code>.json
```

Only the left half needs a key or a network. The right half is a pure function
of committed files:

```bash
python -m pipeline.build --from-facts           # rebuild comps.json
python -m pipeline.build --from-facts --check   # compare only; CI runs this
```

So any number that was ever on the site can be computed again from the commit
it was published in, and a change to a mapping is reviewed as the diff it makes
in `data/comps.json`. After editing `elements.yaml`, `parse.py` or
`universe.json`, run the first command and commit the result.

- `data/facts/manifest.json`: per company the filing (`doc_id`, dates), the
  file, its checksum, and `scope`. `full` = every number of this and last year,
  the five-year summary and the notes we read (`facts.keep()`). `keyword` = the
  December 2026 dumps in `data/debug/`, current year only, plus the values in
  `recovered.tsv` that `pipeline/recover.py` took back from the comps.json of
  the same run. The next refresh replaces them.
- A facts file should stay under 600 KB; the build says so when one doesn't.
- `data/quotes.json`: price, 52-week range and dated splits of the last run.
- `data/run.json`: what the last refresh found, and what a person accepted.

### Before anything is published
`pipeline/gate.py` stops a refresh when a company loses a number, when sales,
equity, debt, cash or shares jump beyond what one year can do, when the file
contradicts itself, or when prices are missing for over 20% of companies. Then
nothing is written, the job fails, and last month's data stays online. If the
change is real, start the workflow by hand with `accept` = `7203: reason`, or
`7203: reason; 9432: reason` for several. The page of the run says what to type.
The steps after it (checks, peers, finance arms, history, the plain page) must
all succeed before the job commits. Only the forecasts may fail: the last ones stay.

## data/comps.json: the contract
`schema_version` 2. Everything version 1 had keeps its name; the new blocks may
be absent in an old file. Money is in yen. A number that isn't known is null,
with a flag that says why.
```json
{
  "generated_at": "2027-01-05T03:00:00Z",
  "source_note": "出典：EDINET（金融庁） / Source: EDINET, Financial Services Agency of Japan. Prices: <provider>",
  "currency": "JPY",
  "schema_version": 2,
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
      "units": "JPY",                     // yen, not millions
      "status": "ok" | "partial" | "not_fetched",
      "financials": {
        "revenue": 0, "operating_income": 0,
        "d_and_a": 0,                     // incl. leased-out cars and Japanese GAAP goodwill amortisation
        "ebitda": 0,                      // operating_income + d_and_a
        "net_income": 0,                  // attributable to owners of parent
        "total_equity": 0,                // of ordinary shareholders: class shares taken out
        "cash": 0,
        "total_debt": 0,                  // incl. leases whose cost is below EBITDA
        "non_controlling_interests": 0,
        "shares_outstanding": 0           // ordinary, issued minus own, at FY end
      },
      "market": {
        "price": 0, "price_date": "2027-01-04",
        "high_52w": 0, "low_52w": 0,
        "split_adjustment": 4.0,          // only if shares were split after FY end
        "market_cap": 0,                  // price * shares_outstanding * split_adjustment
        "enterprise_value": 0             // mcap + debt + NCI + preferred_equity - cash
      },
      "multiples": {                      // null when undefined (denominator <= 0 / missing)
        "ev_sales": 0, "ev_ebitda": 0, "pe": 0, "pb": 0
      },
      "bridge": {
        "equity_method_investments": 0, "equity_method_income": 0,
        "short_term_investments": 0,          // time deposits and securities beyond "cash"
        "other_financial_assets_current": 0,  // wider: includes loans and derivatives
        "pension_liability": 0, "pension_asset": 0,
        "goodwill": 0, "goodwill_amortization": 0,
        "lease_liabilities": 0,               // a part of total_debt, never add it again
        "operating_lease_liabilities": 0,     // NOT in total_debt: rent is above EBITDA
        "leased_vehicle_depreciation": 0,     // a part of d_and_a
        "preferred_equity": 0,                // class shares at issue price, in EV
        "subscription_rights": 0, "customer_deposits": 0, "net_income_continuing": 0
      },
      "captive_finance": null | {             // the finance arm, from the segment note
        "segment": "Financial services", "member": "...ReportableSegmentMember",
        "revenue": 0, "revenue_external": 0, "operating_income": 0, "d_and_a": 0,
        "assets": 0, "liabilities": 0, "debt": 0, "equity_method_investments": 0, "capex": 0
      },
      "one_offs": {                           // effect on profit: a loss is negative
        "impairment": 0, "discontinued_operations": 0,
        "gain_on_sale_of_businesses": 0, "gain_on_sale_of_fixed_assets": 0
      },
      "per_share": { "eps_basic": 0, "eps_diluted": 0, "dilution": 0.001 },
      "prior_year": null | { /* the ten keys of financials, as shown in this report */ },
      "flags": ["leases_from_note", ...],     // anything the reader should know
      "provenance": { "revenue": "jppfs_cor:OperatingRevenue1", ... }
    }
  }
}
```

`data/provenance/<code>.json` traces every number, summed ones included, and is
loaded only when somebody asks:
```json
{ "code": "3382", "doc_id": "S100Y4VB", "filing_date": "2026-05-20",
  "sources": { "financials.d_and_a": [
    { "element": "jppfs_cor:DepreciationAndAmortizationOpeCF", "context": "CurrentYearDuration",
      "sign": 1, "value": 382009000000.0, "label": "減価償却費、営業活動によるキャッシュ・フロー" },
    { "element": "jppfs_cor:AmortizationOfGoodwillOpeCF", "context": "CurrentYearDuration", "sign": 1, ... } ] } }
```
A number is the sum of `sign * value`. `row` is set when the value was read from
a table in a note, and names the row.

### Rules behind the numbers
- **Debt** is every borrowing, bond, commercial paper and finance-arm funding
  line, plus leases. A lease belongs in debt only if its cost sits below EBITDA
  (IFRS 16, finance leases). US operating leases keep their rent above EBITDA,
  so counting the liability as well would count the lease twice; Seven & i's
  ¥1.5tn and Mazda's ¥20bn therefore stay out.
- **A debt-like line that no mapping claims** is flagged, and debt is withheld
  (null) when such lines exceed 1% of it.
- **D&A** excludes impairment and includes cars leased to customers, because
  the debt that funds them is in EV. Japanese GAAP goodwill amortisation is
  added when the cash-flow statement shows it as its own line; IFRS has none.
- **Revenue** is the headline of the company's own summary table: operating
  revenue (営業収益) where net sales (売上高) is only a part of it.
- **Amended reports** (訂正) never replace an original: they usually hold only
  the corrected pages, often of an older year.
- **A missing extra** is flagged `<field>_not_tagged` (the filing has no such
  line) or `<field>_not_in_committed_facts` (we hold a keyword dump only).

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
- Price at a multiple x: EV measures give (x * metric − debt − NCI − preferred_equity + cash) / shares,
  P/E and P/B give x * metric / shares. Shares are today's: shares_outstanding * split_adjustment.
  Percentiles are interpolated linearly. A method needs two peers and a positive metric.
- Colours have fixed meanings: yellow is the chosen company, a red double rule is a total.
- Every field of contract v2 is optional. `tests/render.test.mjs` draws every company in
  both languages and all EV views, and also a `comps.json` without any of the new fields.
- "What the price takes for granted" (`src/view/outlook.js`) reads P/B backwards with
  `src/forecast.js`. When `data/forecast.json` has companies in it, a fan chart appears under it with its
  backtest beside it.
- "This year so far" is fetched the same way, through a second door in `src/view/ahead.js`: its code
  (`src/view/nowcast.js`, rules in `src/nowcast.js`), its words (`src/words-nowcast.js`), its stylesheet (`nowcast.css`)
  and `data/nowcast.json`, which the nowcast study writes (`nowcast/artefact.py`). A first visit fetches none of them and
  stays under 130 KB; the four files together have a cap of their own (`tests/site.test.mjs`). The page applies the display
  rule itself from the counts in the file (a range only where at least 100 earlier ranges from at least 4 fiscal years were
  checked at that point of the year and 70 to 90% of them held), and a test holds its limits equal to the file's. A missing
  file, a file that is not JSON, a file of another version and a damaged entry each have a sentence of their own;
  `tests/nowcast.test.mjs` damages the file in a few thousand ways, and `tests/browser.mjs` checks every state in three
  browsers. What the section says and does not say, for a reader: METHODS.md, "This year so far, in plain words".
- "What next year may bring" is fetched when a reader gets near it or presses its button (`src/view/ahead.js`):
  code, words (`src/words-forward.js`) and data. The section itself (`src/view/forward.js`, rules in `src/forward.js`) reads `data/forecasts.json`, written by
  the lab. A range is drawn only beside its own record, and only when such ranges held between 70% and 90% of the
  time over all companies; otherwise the section says why not. Forward EV/sales and EV/operating profit divide the EV of `comps.json` by
  the forecast. The two bars per measure show what a peer's multiple would give, with the doubt about the peer and
  the doubt about the year kept apart: no middle price, no percentage against today, no price forecast.
  Synthetic forecasts exist in tests only (`tests/fixtures/forecasts.mjs`), and a test refuses them in `data/`.
- `tests/browser.mjs` opens the page in Chromium, Firefox and WebKit at three widths. It needs Playwright and is not
  part of `node --test`.
- `data/static.html` is the page without JavaScript. Run `node tools/static.mjs` after every
  rebuild of `data/comps.json`; a test fails when it is out of date.
- `share.png` is the link preview, drawn by `tools/share.html` with the site's own chart.
- A first visit must stay under 130 KB compressed plus 60 KB of data (tested).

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

## data/history.json (written by `python -m pipeline.history`)
The five-year table (主要な経営指標等の推移) of every annual report seen so far.
Rebuilt from `data/facts/`; filings already in the file stay, so a restated
year is visible and the run grows by a year with every new report.
```
companies.<code>.series    one comparable run under today's accounting standard
  standard, year_ends[], sales[], operating_income[], net_income[], equity[],
  total_assets[], operating_cash_flow[], net_margin[], roe[], roe_source[],
  eps[], bps[]             (per share on today's share count)
  breaks {sales|net_income|equity|per_share: [year_end]}   no change may be computed into these years
  notes [{kind: restated | other_standard | split | share_count_jump | missing_year
                | not_twelve_months | revenue_standard_2021 | roe_mismatch, ...}]
  opening_equity {year_end, low, high} | null   what the printed ROE implies for the year before
companies.<code>.filings[]  {doc_id, filing_date, period_end, elements{standard: {metric: element}}, rows[]}
```

## data/forecast.json (written by `python -m research.forecast`; optional)
Holds no companies until 20 of them have four or more years of history; the site
treats a missing file the same way. A measure without enough data is `left_out`. Method and limits: docs/FORECASTS.md. Fractions, not percent.
```
variables.<roe|net_margin|sales_growth|equity_growth>
  parameters {phi, tau, omega, kappa, scale, psi: {p5 ... p95}, half_life_years, worst_rhat, sensitivity}
  evaluation {forecasts, companies, forecast_years, methods.<method> {crps, mean_absolute_error, coverage{50,80,95},
              pinball, skill, skill_range, skill_by_year, companies_better, verdict: better|worse|no_clear_difference}}
  or {left_out, worst_rhat} when the sampler did not settle
companies.<code>.<variable> {history: [{year, value}], fan: [{year, p5, p10, p25, p50, p75, p90, p95}] (3 years),
                             long_run {p10, p50, p90}}
```
There is no share price or P/B in this file and none may be derived from it on
the page. `src/forecast.js` only reads prices backwards (`requiredReturn`).

## data/nowcast.json (written by `python -m nowcast.study --registered --publish`)

What "This year so far" reads, as far as the page uses it. `as_of` is the calendar day in Japan on which the in-year
panel was built ([INYEAR.md](../data/INYEAR.md)): 2026-12-25 stands for "reports filed up to 24 December 2026".
In `last_year` the document and the figures are those of the newest version of last year's annual report, but `filed` is
the day the first version was filed. For 17 companies these differ, and for one (4568, operating income) so does the
figure. Do not print the two together: take the day from the document. [NOWCAST.md](NOWCAST.md) says how the numbers are made.

```
{ schema: "tokyo-comps/nowcast@1", synthetic, as_of,   // as_of: the day in Japan on which the panel was built; the page says "filed by" the day before, the last one read to its end
  methods:   { id: { name_en, note_en } },
  rules:     { target: { point: { rule, kept } } },   // kept: it beat every plain rule in the registered test
  companies: { "7203": { fy_end, regime: "quarterly" | "half_year" | "",
    last_year: { fy_end, doc_id, filed, revenue: { value, element, context }, operating_income: { … } },
    reports:   [{ period: "Q1" | "H1" | "Q3", kind: "quarterly" | "half_year", period_end, months,
                  first:  { doc_id, filed, ytd: { revenue: { value, element, context }, … } },   // as first filed
                  latest: { doc_id, filed, ytd } }],                                             // only if filed again
    missing:   [{ period, reason }],   // not_filed_regime: this kind of year has no such report; not_due: not yet
    nowcast:   { revenue: { status: "ok", points: [{ point: "start" | "Q1" | "H1" | "Q3", made, doc_id, rule, fell_back, has_range,
                              q10, q25, q50, q75, q90, baseline: { rule, q10, q50, q90 } }] }
                        | { status: "none", reason } } } },
  record:    { sector | "all": { target: { point: { rule, n, inside, companies, years,
                 by_regime: { quarterly: { n, inside }, half_year: { n, inside } }, baseline: { rule, n, inside } } } } } }
```
