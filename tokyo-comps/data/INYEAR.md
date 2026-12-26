# The in-year panel

What every quarterly and half-year report of the companies says about the year so far, next to the figure
the year ended on, with the document, element, context and filing day of each value.

- `data/inyear/`: the real panel (source: EDINET, Financial Services Agency of Japan, PDL 1.0).
- `data/inyear_synthetic/`: **invented** companies (codes start with 0) in exactly the same layout, made by
  `python -m pipeline.synthetic` with a fixed seed. For tests and for building against. Not data.

Built by `pipeline/inyear.py` from reports found and kept by `pipeline/archive.py --inyear`. The rows of a
full year are not read a second time: they are the rows of the annual panel (`data/history/facts.csv`).

```
python -m pipeline.archive --inyear --budget-minutes 25   # needs EDINET_API_KEY: find and fetch, resumable
python -m pipeline.inyear                                 # kept reports -> the files below
python -m pipeline.inyear --check                         # exit 1 if a rebuild would change them
python -m pipeline.inyear --checks                        # the panel checked against itself
python -m pipeline.inyear --contexts                      # which context names the kept reports use
python -m pipeline.inyear --frozen                        # exit 1 if panel or parser differ from the freeze
```

## Files

| File | One row per | For |
|---|---|---|
| `facts.csv` | document × fiscal year × period × metric × basis × scope × standard × source | everything; the only file a backtest may read |
| `panel.csv` | company × fiscal year × period × metric, newest view | looking; **never** for backtests (it knows later restatements) |
| `companies.csv` | company | who is in it, first and last in-year period |
| `run_report.json` | company × fiscal year × period | what is held, and why something is not |
| `checks.json` | disagreement | the panel checked against itself |
| `filings.json`, `filings/<document>.tsv.gz` | document | the index of reports and the rows kept of each, with checksums |
| `manifest.json` | | counts, checksums, `synthetic` true or false, the day the panel stands on (`as_of`, see below) |
| `FROZEN.json` | | once frozen: hashes of panel and parser, and every later change as a numbered deviation |

`as_of` is **the calendar day in Japan on which the files were built**, not the last day with a filing. The real
panel was built on 24 December 2026 at 17:35 UTC, when it was already 25 December in Japan, so it says 2026-12-25.
EDINET's list for the 25th was read when that day had just begun and holds nothing of these companies. In words:
reports filed up to 24 December 2026. (The newest in-year report is of 11 December, the newest annual one of the 21st.)

## `facts.csv`

| Column | Meaning |
|---|---|
| `code` | securities code |
| `fiscal_year_end` | last day of the **full fiscal year** the period belongs to |
| `period` | `Q1`, `H1`, `Q3` (3, 6, 9 months from the start of the fiscal year) or `FY`; `M<n>` for any other span |
| `period_start`, `period_end`, `months` | the span the value covers, from the report's own dates. One exception, known and left because the table is frozen: a full year that is not twelve months long is counted back from its last day in whole months, so three of them (Tsuruha 2025-02-28, SG Holdings 2018-03-31, Nitori 2023-03-31) begin here on the 1st and in the report on the 16th or the 21st. Nothing scored uses such a year |
| `metric` | `revenue`, `operating_income`, `ordinary_income` (Japanese GAAP), `pretax_income` (IFRS, US GAAP), `net_income`, `operating_margin` |
| `basis` | `ytd`: from the start of the fiscal year. `single`: the latest three months, **only where the report prints them itself** |
| `single_months` | length of a `single` value |
| `value`, `unit` | whole yen (`JPY`) or `ratio` |
| `scope` | `consolidated`, or `nonconsolidated` for a company without subsidiaries |
| `standard` | the standard the value is stated under: `JGAAP`, `IFRS`, `USGAAP` |
| `doc_id`, `doc_type` | EDINET's document id and type: 140 quarterly report, 150 its amendment, 160 half-year report, 170 its amendment, 120 annual report, 130 its amendment |
| `doc_kind`, `amendment` | `quarterly`, `half_year` or `annual`; 1 for an amendment |
| `filed_on` | the day the document was submitted |
| `doc_period`, `doc_period_end`, `doc_fiscal_year_end` | the period (`Q1`, `H1`, `Q3`, `FY`), its last day and the fiscal year the **document** is about |
| `rel_year` | 0: the document's own year. 1: the same period one year earlier, as this document states it again (its comparative column). For `FY` rows up to 4, as in the annual panel |
| `source` | `statement` (income statement) or `summary` (the table of key figures at the front of the report) |
| `primary` | 1 on the one row that speaks for a document, fiscal year, period, metric, basis and scope: the summary table for sales (its columns share one definition), the statement for operating income |
| `element`, `context` | the XBRL element and context the value was read from |
| `flags` | see below |

## What was known on a day

```python
from pipeline import inyear as iy
rows = iy.read_csv("data/inyear/facts.csv")
known = iy.as_of(rows, "2023-11-15")          # {(code, fiscal_year_end, period, metric, basis, scope): row}
```

`as_of(rows, day)` keeps the rows of documents submitted on or before `day`, and of those, for each key,
the row of the document about the **latest period**; then the later submission; then an amendment over its
original. So:

- a figure exists from the day its report was filed, not before;
- an amendment replaces its original from its own day;
- the first-quarter report of the next year states last year's first quarter again, and from that day that
  is the figure. An amendment to the old report filed even later does not undo it.

`as_of(rows, day, own=True)` answers a narrower question: what the documents **about that fiscal year** said
(the period's own report and its amendments), ignoring later comparative columns. A ratio of two figures of
one year then never mixes a restated figure with one that is not.

`as_of(rows, day, source="statement")` or `"summary"` reads one place only. Sales in a retailer's statement
and in its summary table can be different things (net sales, operating revenue); a share of the year needs
both of its figures from the same place.

Other doors, so that nobody has to derive them again:

- `first_reported(rows)`: each figure as the original report about its period first stated it.
- `information_points(rows)`: per company and fiscal year, the day the first report about each period was
  filed. Raw days only: whoever builds a "start of year" from the day last year's annual report was filed must
  drop a point that falls on or after the day of its own year's annual report (a late annual report for an old
  year would otherwise be a forecast of a year already known).
- `latest_period(rows, code, fiscal_year_end, day)`: the furthest period of that year reported by `day`.
- `single(rows, day)`: the latest stretch of each period on its own. `reported` where the report prints it;
  otherwise the year to date minus the year to date of the period before it that is known (`difference`:
  three months, or six where the period between was never reported); `same_as_ytd` where nothing earlier in
  the year is known. Both terms are the figures known on `day`; a difference of a restated and an unrestated
  figure is flagged `mixed_vintage`. There is no report for a fourth quarter: it is the full year minus nine
  months, and exists only once the annual report does.
- `regime_of(rows)`: `quarterly` or `half_year` per company and fiscal year, from the documents filed.

## What the reports look like (seen in EDINET's lists and files)

- **Quarterly reports** (type 140) exist for the whole ten-year window EDINET serves. Their columns are named
  `CurrentYTDDuration` and `Prior1YTDDuration`; a three-month column (`CurrentQuarterDuration`) is printed by
  IFRS filers and almost never under Japanese GAAP.
- **The change of regime.** A quarter that begins on or after 1 April 2024 has no quarterly report. The first
  half is reported in a **half-year report** (type 160); the first and third quarter are no longer filed with
  EDINET at all. `run_report.json` says `not_filed_regime` for them, so that an absent third quarter of 2025
  is not taken for a gap. The regime of a year is read from the documents, never from the calendar: a company
  with a December year end filed a first-quarter report **and** a half-year report for 2024.
- **Two forms of half-year report.** Those of 2024 and early 2025 use the quarterly form (period "Q2",
  year-to-date context names); later ones a form of their own (period "HY", `InterimDuration`,
  `Prior1InterimDuration`). Both are read; `doc_kind` follows the document type.
- **EDINET's list is not trusted for the period.** It gives a quarterly report the three months of its
  quarter, a half-year report (mostly) its whole fiscal year, an amendment nothing. The period comes from the
  dates the report states itself.
- **Amendments** are complete re-filings and are read like originals.
- **Units.** Every value seen is in yen.
- **A document can stand in EDINET's lists more than once** (a later entry says its listing was edited). The
  first day counts. What was edited is not visible: every file held is the one EDINET served on the day of the
  fetch, not on the day of filing.
- **Reader's rules that came from real files** (each with a fixture in `tests/test_inyear.py`): a "quarter"
  column that repeats the year to date of a longer period is a wrong context name and is dropped; a statement
  that shows sales in parts does not give the company's sales; a moved year end does not make the year before
  it irregular.

## Flags

| Flag | Meaning |
|---|---|
| `irregular_period` | the fiscal year is not twelve months long, or the span is not 3, 6 or 9 months: a moved year end. On every row about that fiscal year |
| `fye_moved_during_year` | the company moved its year end during this year: its early reports named the old end and are filed here under the year the later reports name. No value or day moves; the year is `irregular_period` on every row |
| `comparative_span_differs` | a comparative column that covers another span than the document's own (after a moved year end) |
| `statement_sales_in_parts` | (on the summary table's sales) the statement of the same report shows sales on several lines and none equals this total: the statement's line is not kept as revenue |
| `restates_earlier` | the value differs from what the document before it (in the order above) said for the same key |
| `asbj29_first_year`, `ifrs15_first_year` | first fiscal year under a new revenue standard, by date: not comparable with the year before |
| `other_standard` | the row is under a standard the document is not written in (the year a company moves to IFRS) |
| `revenue_matched_to_table`, `margin_on_table_revenue`, `statement_summary_differ` | how statement and summary sales were reconciled, as in the annual panel |
| `ytd_from_quarter_column` | a first quarter tagged only as a quarter |
| `period_type_differs`, `fy_start_inferred`, `fye_inferred` | the report's own label and dates disagree, or a date had to be worked out |
| `unit_scaled` | the report states the value in thousands or millions |
| `mixed_vintage`, `mixed_standard` | (in `panel.csv` and `single`) a difference across two vintages or standards |

## `run_report.json`

`companies[code].years[fiscal_year_end][period]` is one of: `held`; `not_filed_regime`; `not_due` (the period
is not over, or its report is not due yet on the panel's day); `outside_window` (due before the ten years
EDINET serves); `before_listing` (due before the company's first document that we hold); `no_csv`, `failed`,
`empty`, `wanted` (EDINET lists a report; it is not held, for that reason); `after_last_filing` (due after the
company's last document of any kind, which is more than 250 days old: taken over or merged); `not_found`.

`cohorts[Y][period]` counts those states per cohort (fiscal years ending April to December of Y or January
to March of Y+1, as in `docs/NOWCAST.md`), and two subsets of `held`: `held_late`, reports first filed after
their due day (a late or missing report is not missing at random), and `held_no_base_year`, reports filed
when no annual report of the year before was on file (the first year of the window: nothing can be said
there about a change from last year).

## `checks.json`: the panel against itself

| Check | What must hold | Rules that explain an exception |
|---|---|---|
| `ytd_order` | sales to date do not fall from one period to the next, each as first reported | `irregular_period`; `standard_differs`; `restated_by_next_year` (next year's reports restate one of the two by more than 1%, and in their figures the order holds) |
| `printed_quarter` | a printed three-month figure equals the difference of two years to date, within rounding | `amended_between`; `revised_within_year` (next year's report confirms the revised earlier figure the later report implies) |
| `share` | a period's share of the year's sales is one a season can produce (Q1 10–45%, H1 28–70%, Q3 50–93%) | `irregular_period`; `standard_differs`; `restated_by_next_year` |
| `two_originals`, `original_missing`, `weekend`, `sources_differ` | one original per period; the original is held; no document dated on a weekend; statement and table agree | none: each is read |

A finding with no rule is read in the filing. It is then either a fault of the reader (fixed, with a fixture
in the tests) or a fact about the company, written into `reviewed.json` with what the filing shows.
`tests/test_inyear_real.py` fails while a finding is in neither. `checks.json` also counts how often next
year's report states a figure differently (a restatement is information, not a fault) and, per cohort and
accounting standard, how many in-year reports give sales but **no operating income**.

## Limits

- **Operating income is missing where it is not tagged, and not at random.** IFRS and US GAAP filers'
  in-year files for the earlier years hold only the summary table, which has no operating income under IFRS.
  Nothing is imputed. `checks.json` gives the matrix.
- **Filing day is not publication day.** A company publishes an earnings summary at the exchange before the
  statutory report reaches EDINET. "Known on day D" here means "filed with EDINET by D", which is later.
- **Comparatives reach one year further back than the reports do,** but only from the day the later report
  was filed: the first year of the window has values without their original filing day.
- **Public holidays** are not known to the run report: a report filed on the working day after a holiday
  that ends the 45 days counts as late.
- **The universe was chosen in 2026.** A company that left the market before then is in the panel only if it
  was in the list of companies.
