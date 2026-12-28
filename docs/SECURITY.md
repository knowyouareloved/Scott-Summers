# What could go wrong, and what stops it

There is one secret here, the key for EDINET's interface. There is no server, no account and no visitor's data: Spendscape reads bank files in the browser and sends them nowhere. So the list is short. It was written on 28 December 2026
by the people who built it; nobody from outside has checked it.

| What could go wrong | What stops it | What does not |
|---|---|---|
| **The key gets out** through a log, a file or a pull request | It is a GitHub secret, handed in three workflows to the steps that need it and to no other. They start by hand and on `main` only, and the job that has the key cannot write. The client strikes the key out of every error. CI looks for keys in every file, packed ones too (`tools/find_keys.py`) | Whoever may change `main` can change the workflows. A package that runs beside the key could send it away (next line) |
| **A package of others turns bad** | Every Python and npm package has one version and a checksum; ready-made packages only beside the key, so no stranger's install script runs there. CI asks PyPI and npm every time whether a weakness is known (`tools/packages.py`) | A bad version that was pinned before anybody knew. Nothing limits where a job may connect to |
| **A workflow gets more rights**, by mistake or in a hurry | `tools/land_check.py` holds the files to their rules, and `tools/test_land_check.py` breaks each rule once to see it fail | The rules live in the repository. A pull request that changes a workflow and its rule together passes, so such a pull request has to say so |
| **A stranger's pull request runs code** | `pull_request_target` is refused; CI has no secret and no right to write | It can use up CI minutes |
| **Data is changed after it was fetched** | The writing job takes files by name, looks at every row and compares every checksum (`tools/market_take.py`, `reports_take.py`, `emissions_take.py`). The lines of the reports lie in a release, their checksums in a commit. `SHA256SUMS` has every data file | Somebody who may write here can write the checksums too. They show accidents and make a change visible; they do not prove who made it |
| **A cache is poisoned**: any job on `main` can write one, and the fetch goes on from a cache | Legs of one run hand on by artifact. The first leg of a new run asks EDINET for 20 of the held reports again and compares their lines | A forgery of a few reports among thousands is likely missed by 20 |
| **EDINET is asked too much** and shuts the door | One question at a time over all workflows, two seconds of rest, the end at the second "too many requests" | EDINET names no number, so polite is our reading |
| **The sealed companies are read too early** | They are fetched only after merged gates, stored so that no tool opens them by accident, and refused by the table builders ([UNSEEN.md](../tokyo-comps/docs/UNSEEN.md)) | The filings are public. It is a rule about the order of work |
| **A spreadsheet or a page runs what is in the data** | Text with control characters or angle brackets is refused before it is written; in the sheet for the reader and in the emissions table also text that begins with `=`, `+` or `@` | Company names in the census may begin with such a sign. None does today |

## A key that was seen

The EDINET key was once pasted into a chat outside this repository. On 28 December 2026 the whole history here was searched, 762 commits with their messages and every version of every file on all branches of the local copy: no key. Strings of the
right shape in two documents are the numbers of papers at scilit. The search knows shapes, not the key itself, and it cannot see chats, logs or branches that were deleted.

A key somebody else may have seen should be replaced. That takes two minutes: a new key at EDINET, then Settings, Secrets and variables, Actions, `EDINET_API_KEY`, Update. Nothing else has to change.

## Check it yourself

| Command | What it says | Network |
|---|---|---|
| `python3 tools/checksums.py`, or `sha256sum --quiet -c SHA256SUMS` | every data file is the one that was committed | no |
| `python3 tools/checksums.py --write` | makes the list again after a change that was meant | no |
| `python3 tools/find_keys.py` | no key in any tracked file; about a minute | no |
| `python3 tools/find_keys.py --history` | nor in any earlier version; about four minutes | no |
| `python3 tools/packages.py --offline` | every package has one version and a checksum | no |
| `python3 tools/packages.py` | and no weakness is known in any | PyPI, npm |
| `python3 tools/land_check.py` | the workflows are held to their rules | no |

The programs that read, calculate and test run without a network once the packages are there. These need one: the four workflows started by hand (EDINET, Yahoo's prices, the ministry), `market.release --get` (GitHub), `tools/packages.py`, the installation of packages and
of the test browsers.

**Known and left as it is.** pillow 13.0.0, which comes with matplotlib, can be crashed by a crafted image in a function for calculating with images (CVE-2026-137940, no mended version yet). Nothing here opens an image with it. The note in `tools/packages.py`
stops counting as soon as a mended version exists. GitHub's own actions are pinned to a main version (`@v4`), not to a commit. The test browsers are downloaded by the pinned Playwright, without a checksum of ours, in a job without a secret.
