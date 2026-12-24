# The company snapshot: what Spendscape gets from Tokyo Comps

Spendscape may not ask any server for anything while it is open. So the company figures it shows are a file
in its own repository, copied from here by a tool that checks it first.

```
data/history/ + data/forecasts.json ──► python -m tools.snapshot ──► data/snapshot/companies.json
                                                                          │  (tokyo-comps)
                      node tools/sync-companies.mjs --from=../tokyo-comps │
                                                                          ▼  (spendscape)
                                              data/companies.json + data/companies.lock.json
```

## Format: `upstream-snapshot@1`

| Field | Meaning |
|---|---|
| `schema` | `"upstream-snapshot@1"`. A reader that does not know the number refuses the file |
| `synthetic` | `true` only in tests. The sync tool and Spendscape's CI refuse it |
| `as_of` | the newest filing date in the file, not the day it was made |
| `inputs` | SHA-256 of the files it was computed from. Same inputs, same bytes |
| `source`, `licence`, `notice` | the credit EDINET's licence asks for, that the figures were processed, and that this is not advice |
| `sectors` | `{key: {en, ja}}` |
| `record` | how such forecasts did in the past: `record[sector or "all"][target][h]` with `n` forecasts of `companies` companies over `years` years, `inside` of them within the 80% range. Every forecast has one under `all`, which decides whether a range may be shown; a sector's own is extra |
| `companies[]` | sorted by code, one line each |

One company:

| Field | Meaning |
|---|---|
| `code`, `name_en`, `name_ja`, `sector` | `code` is a string, `509A` exists |
| `fy_end`, `filed`, `doc_id`, `standard` | the annual report the figures come from |
| `facts` | `revenue`, `operating_income` in whole yen, `operating_margin` as a fraction. `null` = the report does not present it. The margin is the income statement's own; a few shops print a wider revenue in their summary table, so it need not be exactly one divided by the other |
| `forecast` | `{revenue, operating_margin, operating_income}`, each `{status: "ok", method, horizons: [{h, fy_end, q}]}` or `{status: "none", reason}`. `q` holds `q10 q50 q90`: the 80% range and its middle. `method` is the rule that made the first horizon; the simple rule is chosen for each horizon apart, and `data/forecasts.json` names it on every one. `data/forecasts.json` has more |

Amounts in forecasts are rounded to four significant digits: more would claim a precision that is not there.

## What is left out, and why

- **Share prices and everything computed from them.** The quote feed's terms are about showing prices, not about
  passing them on, and Spendscape has no use for them.
- **The names a shop has on a bank statement.** Which text means which company is Spendscape's judgement. It is
  written, reviewed and tested there.

- **Companies that no longer file.** Lawson and FamilyMart are in the study, because leaving out everyone who left
  the market would flatter it. They are not listed companies any more, so a company whose newest year ended more
  than fifteen months before `as_of` is not in this file.

## Rules

- **Size:** at most 150 KB. The page loads it with everything else.
- **Changes:** a new optional field keeps the number. Removing a field, renaming one or changing what it means
  makes it `@2`, and the reader is changed first.
- **Age:** a company has three months after its year end to file. So a forecast for a year is shown until three
  months after that year has ended; from then on the reader says that a newer annual report should exist. The page
  always shows `as_of`.
- **Direction:** the sync tool refuses a file with an older `as_of` than the one it would replace.
