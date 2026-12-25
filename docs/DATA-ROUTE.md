# The data route: how real filings reach this repository

Everything this repository says about a real company comes from EDINET, the Financial Services Agency's
filing system. EDINET's API needs a key. This page says where the key lives, which workflow may use it, what
each workflow may write, and how the files of December 2026 were produced, so that someone else can repeat it
or check it.

## Where the key is, and where it is not

- The key is a GitHub Actions secret named `EDINET_API_KEY`.
- On 24 December 2026 **this repository did not hold it**. A one-word workflow on the branch `nowcast-data`
  asked (run 51604327432: "absent"). It tests for an empty string; it never prints, passes on or stores the value.
- The older repository `knowyouareloved/tokyo-comps` holds it. So the in-year reports were fetched there, on its
  branch `weave-data`, by its workflow `history.yml`, and the result was copied here as files.
- No file, log line, commit message or cache key in either repository contains the key. The client
  (`tokyo-comps/pipeline/edinet.py`) reads it from the environment only and scrubs it from every error it raises.

## What ran, in order (all on `weave-data` of the old repository)

| Step | Commit there | Run | What it did | What it wrote |
|---|---|---|---|---|
| Probe | `6f48973`, `6765c29`, `86f6d8d`, `f3935d1`, `169223f` | 51605233187, 51606463506, 51624388413, 51630361314, 51631204715 | read the 3,653 daily filing lists from 25 Dec 2016 to 25 Dec 2026 (days in Japan; the last had just begun, so the lists are complete to 24 Dec) and counted in-year documents of the 136 companies; opened 29 CSV downloads for the **names** of contexts, elements and cover entries | `data/inyear/probe.json` |
| Warm the cache | `50bdbc4` | 51607421690 | downloaded the CSV zip of every in-year document found by securities code into the runner's cache, unopened | nothing in the repository |
| Fetch | `c2a71cb` | 51616426834 | parsed the cached downloads into extracts (3,421 documents) | `data/inyear/**` |
| Fetch, second pass | `9a21b53` | 51634561903 | the same for 38 documents that EDINET lists with no securities code, matched by the filer's EDINET code | `data/inyear/**` |

What came back, by count:

- EDINET's lists hold **3,443 entries** for in-year reports that carry one of the 136 securities codes, filed
  from 27 December 2016 to 11 December 2026: quarterly reports (type 140) 2,951, their amendments (150) 78,
  half-year reports (160) 406, their amendments (170) 8. None withdrawn, every one with a CSV download, none dated
  on a weekend.
- Those entries are **3,421 documents**: 20 documents stand in the lists more than once (EDINET lists a document
  again when its listing information is edited; the filing day kept is the first).
- **38 more documents** of three of the companies are listed with no securities code at all, and a search by
  securities code cannot see them: Tokyo Metro (25: it filed for years before it listed in October 2024),
  FamilyMart (12: before and after it left the market) and Kyushu Electric (1). The probe found them by the
  filer's EDINET code after the first fetch left gaps that had no other explanation. The second pass fetched them.
- So the in-year set is **3,459 documents**: quarterly 2,979, their amendments 84, half-year 388, their
  amendments 8. None failed, and none that the lists name for these filers is missing.
- Quarterly reports stop with quarters that began on or after 1 April 2024 (type 140 filed in 2025 and 2026: none).
  From then on a company files one half-year report a year.
- The cache of unopened downloads was 94.3 MB; the kept extracts are in `tokyo-comps/data/inyear/filings/`.

**What this found about the annual panel of the first study.** The same blind spot applies to it. Twelve annual
reports and one amendment of two companies are listed with no securities code and are not in
`tokyo-comps/data/history`: Tokyo Metro's for the years to March 2017 through March 2024, and FamilyMart's for
the years to February 2017, 2021, 2022 and 2023. That panel is frozen with the study that used it, so it was not
changed; the in-year study keeps it as it is and loses those company-years by rules it had already registered
(`tokyo-comps/docs/NOWCAST.md`, Part I-C). Adding them is a listed item for the next registration.

Two limits of any copy made this way. The files are what EDINET serves on the day of the download, not what it
served on the filing day: if a document was edited in place, the edit cannot be seen (the lists show that an entry
was edited, not what changed). And the daily lists go back ten years, so the first fiscal year in the window is
incomplete (it has its third-quarter reports but few of its first two).

The probe and the cache step read no figure from any statement. That mattered: the study's protocol
(`tokyo-comps/docs/NOWCAST.md`) was registered between the probe and the fetch, on counts alone.

## What each workflow may write

| File | Runs here? | Trigger | Permissions | May write |
|---|---|---|---|---|
| `.github/workflows/ci.yml` | yes | push to `main`, pull requests | `contents: read`, no secret | nothing |
| `nowcast-data.yml` (branch `nowcast-data` only) | only on that branch | push to that branch | `contents: read`, reads whether the secret is empty | nothing |
| `tokyo-comps/.github/workflows/*.yml`, `spendscape/.github/workflows/*.yml` | **no**: GitHub only runs workflows in the root `.github/workflows` | none | none here | nothing; they are the reference copies of what runs in the two older repositories |

`tools/land-check.sh` fails if a second workflow file appears in the root folder or if `ci.yml` gains a secret or
a write permission, so a change to this table cannot happen unnoticed.

## Repeating it

With a key of your own (free, from EDINET) in the environment:

```sh
cd tokyo-comps
pip install -r requirements.txt
python -m tools.probe_inyear --budget-minutes 70      # counts only; about an hour without a cache
python -m pipeline.archive --inyear --years 10 --budget-minutes 25   # repeat until "left for the next run: 0 days, 0 reports"
python -m pipeline.inyear                             # the panel from the held extracts
```

Without a key, everything after the download repeats offline: `python -m pipeline.inyear --check` rebuilds the
panel from the committed extracts and compares bytes, and CI does that on every change.

EDINET keeps ten years. A report filed in January 2017 can no longer be downloaded in February 2027, so the
extracts committed here are the only copy this project will have of the oldest year; they are kept with their
document ids and SHA-256 so that they can be compared with any other copy.

## Proposal, not built: the monthly refresh in this repository

For the owner to decide. Nothing below exists here; this round revived no workflow that writes.

Today the monthly refresh (`refresh.yml`) and the copy of the company file (`companies.yml`) run in the two older
repositories and commit to their `main` on a schedule. If this repository becomes the home of the project, the
refresh should move here in this shape:

1. **Started by hand** (`workflow_dispatch`) for the first three months, then on the same monthly schedule once
   three runs in a row needed no repair.
2. **It opens a pull request; it never pushes to `main`.** The job works on a branch `refresh/YYYY-MM`, and the pull
   request runs the same CI as any other change: the panel rebuilt from the extracts, the snapshot rebuilt from the
   panel, the two company files compared, both pages in three browsers. A person merges it.
3. **Old files stay on failure.** Each stage (comps, annual history, in-year history, forecasts, snapshot, the copy
   into `spendscape/data`) writes to a scratch folder and is moved into place only if its own check passes;
   a stage that fails leaves last month's files and says so in the pull request's text. A refresh in which every
   stage failed opens no pull request and fails loudly.
4. **The key is never printed.** `EDINET_API_KEY` as a repository secret, given only to the steps that call EDINET,
   never to a step that runs code from the pull request; no `set -x`, no echo of the environment, no request URL in
   a log; the client already scrubs the key from errors, and the test that plants a key in an error message stays.
5. **Permissions**: `contents: write` and `pull-requests: write` for that one job only; CI stays read-only. The
   workflow must not run on `pull_request_target`, and not on pull requests from forks.
6. **What it may write**: `tokyo-comps/data/**` and `spendscape/data/companies.json` with its lock file. Nothing
   else; a step at the end fails the run if any other path changed.
7. **The study's frozen files are out of reach**: `tokyo-comps/lab/out/real`, `tokyo-comps/nowcast/out/real` and
   `tokyo-comps/data/inyear/FROZEN.json` change only through a listed deviation, never through a refresh. New
   reports go into the panel; the registered results stay what they were on the day they were run.

Before any of that, one step only the owner can take: add the secret here (Settings, Secrets and variables,
Actions, New repository secret, name `EDINET_API_KEY`). Until then a refresh here cannot reach EDINET, and the
route of this round (the old repository's data branch, then a copy) is the only one.

Point 7 has a consequence to decide: once new in-year reports arrive each month, the page's "This year so far"
would show nowcasts for reports the registered study never scored. That is what the page is for, but the record
printed beside each range would then be the frozen study's record, not a growing one. Either the record stays
frozen with its date (simple, honest, ages), or it is extended by a registered rule (round 1's FY2026 test is the
model for how).
