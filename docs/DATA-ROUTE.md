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
| Probe | `6f48973`, `6765c29`, `86f6d8d` | 51605233187, 51606463506, 51624388413 | read the 3,653 daily filing lists from 24 Dec 2016 to 24 Dec 2026 and counted in-year documents of the 136 companies; opened 29 CSV downloads for the **names** of contexts, elements and cover entries | `data/inyear/probe.json` |
| Warm the cache | `50bdbc4` | 51607421690 | downloaded the CSV zip of every in-year document into the runner's cache, unopened | nothing in the repository |
| Fetch | `c2a71cb` | 51616426834 | parsed the cached downloads into extracts and built the in-year panel | `data/inyear/**` |

What came back, by count:

- EDINET's lists hold **3,443 entries** for in-year reports of the 136 companies, filed from 27 December 2016 to
  11 December 2026: quarterly reports (type 140) 2,951, their amendments (150) 78, half-year reports (160) 406,
  their amendments (170) 8. None withdrawn, every one with a CSV download, none dated on a weekend.
- Those entries are **3,421 documents**: 20 documents stand in the lists more than once (EDINET lists a document
  again when its listing information is edited). The fetch holds all 3,421: none failed, none is missing.
- Quarterly reports stop with quarters that began on or after 1 April 2024 (type 140 filed in 2025 and 2026: none).
  From then on a company files one half-year report a year.
- The cache of unopened downloads was 94.3 MB; the kept extracts are in `tokyo-comps/data/inyear/filings/`.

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
