# The data route: how real filings reach this repository

Everything this repository says about a real company comes from EDINET, the Financial Services Agency's
filing system. EDINET's API needs a key. This page says where the key lives, which workflow may use it, what
each workflow may write, and how the files of December 2026 were produced, so that someone else can repeat it
or check it.

**In short.** The figures of December 2026 were fetched once, in the older repository that has the key, and copied here as files; everything
after the download can be repeated without a key. New figures come through one workflow, started by hand, that opens a pull request and
cannot write to `main`; it ran for the first time on 26 December 2026 (run 52016749182, pull request #43). Three more are started
the same way: the census of the whole market (lists only; it ran on 27 December 2026, run 52130084718, pull request #45), the reports of a group of its companies and the environment
ministry's emissions, both not run yet ([MARKET.md](../tokyo-comps/docs/MARKET.md), [EMISSIONS.md](../tokyo-comps/docs/EMISSIONS.md)). What each may do and what stops it: [SECURITY.md](SECURITY.md).

## Where the key is, and where it is not

- The key is a GitHub Actions secret named `EDINET_API_KEY`.
- The owner added it here on 26 December 2026. Until then this repository did not hold it: a one-word workflow on the branch `nowcast-data` asked on 24 December (run 51604327432: "absent"). It tests for an
  empty string; it never prints, passes on or stores the value.
- The older repository `knowyouareloved/tokyo-comps` holds it. So the in-year reports were fetched there, on its
  branch `weave-data`, by its workflow `history.yml`, and the result was copied here as files.
- No file, log line, commit message or cache key in either repository contains the key. The client
  (`tokyo-comps/pipeline/edinet.py`) reads it from the environment only and scrubs it from every error it raises.

## What ran in December 2026, in order (all on `weave-data` of the old repository)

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

| File | Runs here? | Trigger | Rights | May write |
|---|---|---|---|---|
| `.github/workflows/ci.yml` | yes | push to `main`, pull requests | `contents: read`, no secret | nothing |
| `.github/workflows/refresh.yml`, job `fetch` | yes | by hand only | `contents: read`, the EDINET key | nothing; it hands over a patch |
| the same, job `propose` | yes, after `fetch` | | `contents: write`, `pull-requests: write`, **no key** | a branch `refresh/…` and a pull request |
| `.github/workflows/market.yml`, job `ask` | yes | by hand only | `contents: read`, the EDINET key | nothing; it hands over three files. With the key it can only run the census (lists, no document) |
| the same, job `propose` | yes, after `ask` | | `contents: write`, `pull-requests: write`, **no key** | the three files of `tokyo-comps/data/market/census/` on a branch `refresh/market-…`, and a pull request |
| `.github/workflows/reports.yml`, jobs `may`, `fetch`, `load` | not run yet | by hand only | `contents: read`; the EDINET key in `fetch` alone | nothing; they hand over the lines of one group of companies, the result of the checks, and the page's tables made with them |
| the same, job `propose` | after `load` | | `contents: write`, `pull-requests: write`, no key | one release with the lines, a branch with their checksums and the renewed page "Look up a company", and a pull request |
| `.github/workflows/emissions.yml`, job `take` | not run yet | by hand only | `contents: read`, no secret | nothing; it hands over the ministry's files and the table |
| the same, job `propose` | after `take` | | `contents: write`, `pull-requests: write`, no key | one release with the ministry's files, a branch with the table, and a pull request |
| `tokyo-comps/.github/workflows/*.yml`, `spendscape/.github/workflows/*.yml` | **no**: GitHub only runs workflows in the root `.github/workflows` | none | none here | nothing; they are the reference copies of what runs in the two older repositories |

`tools/land_check.py` fails if a workflow appears that it does not know, if `ci.yml` gains a secret or a write permission, or if
one of the four others is loosened in any of the ways a test tries (a schedule, the key in the job that writes, a push to
`main`, and so on). So this table cannot go stale unnoticed.

## The refresh

**How to run it.** Once: Settings, Secrets and variables, Actions, New repository secret, name `EDINET_API_KEY`.
Then, whenever new data is wanted: Actions, *Refresh the data*, Run workflow. It stops itself after two hours at the
latest, and then there is a pull request. GitHub does not start the checks on a pull request that a workflow opened: close it, open it
again, and they run. Merge when they are green. Without the key the run stops at its first step and says so.

If GitHub does not allow workflows to open pull requests (Settings, Actions, General; off by default), the run says
so on its page and gives the link that opens it by hand.

**What it does.** `tools/refresh.py` runs eight stages: the comparison figures and prices, the short forecasts
beside them, annual reports, half-year reports, the ranges for next year, the company file with its copy in
Spendscape, then `python -m arena.score`, which holds the locked forecasts against whatever has been reported, and last
the page "Who is closer?" (`home/company/`), which shows the outcomes that arrived.

**What it promises**, each point with a test that makes it fail (`tools/test_refresh.py`, `tokyo-comps/tests/test_extend.py`):

- *Old files stay on failure.* A stage is all or nothing. Every one of its commands was made to fail in turn: each
  time that stage's files were back as they were, and the other stages' work was kept.
- *Nothing filed since the freeze is passed over.* The search goes back to the freeze, however long ago that is, and takes a report
  that EDINET lists with no securities code when its filer is one of ours: that is how a company files after it has left the market.
- *A report that is listed and cannot be read keeps its year open.* The day it was filed does not count as read, so the record cannot say
  "no report by the closing day" of a company that filed one. The pull request names it, and every later run tries again. If EDINET
  never serves it, the year stays open and a person has to say why. A working day with an empty list is asked for a second time.
- *It never writes to `main`.* It pushes a branch of its own. A person merges.
- *The key is never printed.* Only the three commands that ask EDINET get it, it is struck out of everything they
  print, and the job that has it can write nothing. A run in whose files the key stood would hand over nothing.
- *Nothing new runs beside the key.* The job installs only the packages listed in `tokyo-comps/requirements-refresh.txt`,
  each at one version, known by its checksum and ready-made, so no install script runs. Renewing the list is a change
  somebody reads.
- *Nothing else changes.* The second job believes nothing about the patch: it looks at every path and refuses it
  whole if one is not on the list of what a refresh may change.
- *A run that could fetch nothing fails*, loudly, and proposes nothing.

**What it cannot touch: the frozen things.** The old monthly job wrote new reports *into* `data/history`. Two
registered studies and the public record of locked forecasts stand on that folder and on `data/inyear` by checksum,
so a refresh there would have taken away what they stand on. Now:

- `data/history`, `data/inyear`, `data/nowcast.json`, `lab/out/real`, `nowcast/out/real` and the locked record are on no
  stage's list. They stay as they are, byte for byte.
- New reports go to **`data/live/history`** and **`data/live/inyear`**. `pipeline/extend.py` puts the two together: the
  frozen rows exactly as they are, plus the rows of the new documents. Whoever needs the whole panel asks it.
- When a new report would make an *old* one read differently (a year end that moved shows only later), the old rows
  still stay as they were used. The refresh counts such rows and reports the number.
- CI rebuilds the frozen panels from their own reports on every change (`python -m pipeline.extend --check`). The
  check it replaces also read the newest reports in `data/facts`, which every refresh renews: after the first
  refresh it would have failed.
- The registered test of July 2027 (`docs/NOWCAST.md`, Part R) takes a panel folder:
  `python -m pipeline.extend --into DIR`, then the script with `--history DIR/history`.

The page's "This year so far" therefore keeps showing the frozen study's last day, and says which day that is. Letting
it move on with new reports would print the frozen study's record beside forecasts that study never scored.

**What has been seen, and what not.** The workflow ran on GitHub for the first time on 26 December 2026 and opened pull request #43:
158 files, all on the list, no frozen file among them. The 34 companies of the comparison page that had never been fetched came with it, and
10 of them have a figure that fails a check ([QUALITY.md](../tokyo-comps/data/QUALITY.md)). It brought two false alarms in the tests, both mended.
Before that, `python3 tools/rehearse_refresh.py DIR` had been run: the same command, the project's own pipeline, study and scorer, against a stand-in for
EDINET with made-up filings, then the second job's part and the checks CI would run on the result. No frozen file moved; the made-up annual report of a company outside the evidence was
scored as such. The first rehearsal also found four checks that would have turned red after the first real refresh,
because they compared the day's data with the registered runs; they are mended.

Not seen yet: a refresh that brings an outcome of the locked record, and one that finds a report of a company that has left the market.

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
