# The whole market

The way from 136 companies to every listed company that files with EDINET, ten years deep, and the program for it (`market/`).

On 28 December 2026 the census, which is the list of who filed what and when, is in the repository. No report of a new company has been fetched or read. The program
is tested on invented companies and on the 5,071 real reports already held. The next step, the reader group, starts with a button only the owner can press ([below](#fetching-a-group)). The test for which half of the companies are kept unread is a draft of its own: [`UNSEEN.md`](UNSEEN.md).

## The size

| | | How known |
|---|---|---|
| Companies with a securities code at some time in the ten years | 4,478 | census of 27 December 2026, all 3,652 days |
| Their reports | 143,510 | the same |
| Filers EDINET marks as listed today | 3,818 | [EDINET's code list](https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip), 27 December 2026 |
| Banks, insurers, brokers | 134 | the same list, by industry |
| Reports of one company in ten years | 11.9 annual, 25.4 in-year | average of our 136, amendments included |

## The stages

| Stage | Command | Asks EDINET for | About |
|---|---|---|---|
| 0 Census, done | `census` | 3,652 daily lists, no document | 2.6 hours |
| 1 Reader group, 10% | `fetch --group reader` | 8,474 reports of 436 companies | 6 hours |
| 2 Workshop, 40% | `fetch --group workshop` | 32,941 of 1,731 | 24 hours |
| 3 Sealed, 50% | `fetch --group sealed` | 41,868 of 2,168 | 30 hours |
| 4 First and third quarters | `fetch … --also-quarters` | 54,987 | 40 hours |

As they are typed, in `tokyo-comps/`, with the key in the variable `EDINET_API_KEY` (the second line needs no key):

    python -m market.census --work cache/market
    python -m market.census --work cache/market --build data/market/census
    python -m market.fetch --work cache/market --census data/market/census --group reader

Hours are for one request at a time with two seconds of rest after each answer. The census took 2.6 seconds for a list (3,652 of them in 2 hours 38 minutes); a report is a
larger file, and how long EDINET takes for one from GitHub's machines is not known. The numbers of reports are counted from the census. One company of the reader group and six others have no report with figures in it. Each stage is useful if the next never happens.

The order is 0, 1, 3, 2. The sealed half comes before the workshop, for two reasons. The forecast of the whole market for
fiscal 2026 has to be locked in public before most of those years end, on 31 March 2027, and it needs the sealed companies' reports of
autumn 2026, which may be used only after the opening. And on the 136 a model trained on 27, 55 or 109 companies gave nearly the same forecasts, so
more companies to train on are the least urgent thing here.

| By | Must have happened | If not |
|---|---|---|
| 24 January | reader group fetched and its gates met, or the reader mended | the sealed group is not fetched with a reader that fails |
| 14 February | sealed group fetched, its counts and the seal's checksum public | |
| 28 February | protocol public, then the one opening | **no opening for the lock of this year** |
| 15 March | whole-market lock of fiscal 2026 public | the first market lock covers the reader and workshop companies only, and says so |

Proposed on 28 December 2026 and not in force until the owner has merged it: the order 0, 1, 2, 3 with the opening after both groups, so that models which learn from the workshop companies can be tried in the same, only opening. The census
puts all three groups at about 60 hours of fetching, which removes the first reason for the order above. The second stands: on the 136 more companies brought little ([`SCALE.md`](SCALE.md)), so if time runs short it is the workshop and
its new models that wait. Days, claims and costs: [`UNSEEN.md`](UNSEEN.md), "Proposed on 28 December 2026".

These days are ours, not EDINET's, and they start with a step only the owner can take. A day that cannot be kept is not
kept by skipping a gate.

**Polite.** EDINET's [terms](https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0030.html) (revised on 11 December 2026) forbid "a large
number of accesses in a short time" and name no number. The client rests, doubles its rest and waits five minutes at the
first "too many requests", and ends the run at the second (`market/polite.py`). That is our reading of polite. It is not a
permission, and if EDINET says it is too much, it stops.

**Oldest first.** EDINET shows a report for ten years, so the oldest day is the only one that waiting can lose. Of the reports to fetch, those listed before the day in the first
line are gone if the fetch starts ten years after it:

| Start on | 5 January 2027 | 15 January | 1 February | 15 February | 1 March | 1 April |
|---|---:|---:|---:|---:|---:|---:|
| Reader | 1 | 5 | 8 | 21 | 29 | 69 |
| Workshop | 2 | 24 | 43 | 86 | 110 | 273 |
| Sealed | 7 | 38 | 60 | 122 | 148 | 348 |

They are under 1% in every group and no reason to skip a gate. Such a report is not asked for and stands in the ledger as `gone`; so does one that EDINET does not show within
two weeks behind that edge. Without this rule five of them in a row would end every run.

**A second census** keeps what the first one listed and EDINET has stopped showing since: those rows are carried over, and `first_day` in
`census.json` says from which day on this census asked by itself. A report withdrawn after its day was asked is
left out from the day on which EDINET lists the notice of the withdrawal.

**Resumable.** A day of the census is one file, 200 reports of the fetch are one part with a ledger written last. A run
that dies loses at most the part it was in. A test kills a run twice in the middle of a part, breaks three answers, and
compares the end with an undisturbed run: the same lines.

## Who may be looked at

`market/split.py` puts every company into a group by the SHA-256 of a fixed public text and its EDINET code:

| Group | Share | For |
|---|---|---|
| known | the 136 | the studies and the locked record |
| reader | 10% | the reader of filings may be tried, looked at and mended |
| workshop | 40% | models may be trained and compared |
| sealed | 50% | nobody reads what they reported before a protocol is public |

A sealed report is downloaded, checked and put away in one step. What leaves the program is counts, checksums and, for each
check, pass or fail; never a figure, also not in a log or an error message (a test looks for every figure). `market/seal.py`
opens the seal once, and only for a protocol that is committed, part of `origin/main`, and names the seal by its checksum.

**One business, two codes.** A company that turns itself into a holding company, or merges into a new one, goes on filing under a new EDINET
code, and the split can put its two halves into two groups. The census therefore links filers that shared a securities code or a name
(`linked_to` in `filers.csv`) and counts those linked across groups. They are printed apart from the sealed test, like the relatives of the 136.
A successor with neither the old code nor the old name is not found this way.

The seal is no secret. The filings are public and anybody can read them. It shows in which order this project
worked, and it keeps a figure from being seen by accident.

## Is it read right?

The reader is the one the studies were frozen with, imported and not changed. Taken through this new route, the 136
companies give the frozen panels again: 109,627 and 89,737 rows, none different.

On companies it was not made on, the reader makes mistakes. The refresh of 26 December added 34 such companies to the
comparison table, and 10 of them have a figure that fails a check (0 of the 24 it was made on). All ten are about debt, cash,
depreciation, share counts or the spelling of a name; none is sales or operating income, the two figures forecast here.
0 of 34 leaves up to 9% possible. The reader group is there to find out.

Checks inside one report (`market/gates.py`), and what they saw of figures made 3% wrong on purpose:

| | Annual reports | In-year reports |
|---|---|---|
| Real reports of the 136 that fail a check | 0 of 1,612 | 0 of 3,459 |
| Wrong sales seen | 88% | 86% |
| Wrong operating income seen | 70% | 72% |

Under Japanese GAAP all 1,017 planted faults in the operating income of annual reports are seen (and nearly all in-year), because the
statement adds up to ordinary income. **Under IFRS
none is**: no other place of the same report states it. There only next year's report helps, which repeats the figure. On the
136, 42 of 2,214 such pairs differ by more than 1%. They have not been read one by one: a company may restate a year, and
that looks the same as a fault.

Before a group is used it goes through the list in `market/quality.py`. Each line counts something bad among something:

| Gate | Counted | Less than |
|---|---|---:|
| undamaged, complete | parts that changed; reports the census names that are in no ledger | none |
| right group, lines | reports of another group; reports without lines, lines without a report | none |
| known | reports held that the census does not name | 1% |
| fetched | reports not got in three tries, or not read | 0.5% |
| not empty, not gone | downloads without a line; reports that have left the ten years | 0.5%, 2% |
| right filer | reports that name another filer | none |
| adds up | reports that fail a check inside the report; those are left out and counted | 0.5% |
| companies | companies with reports to fetch and none held | 1% |
| sales, sales every year | annual reports without sales, banks, insurers and brokers left out; the same in the worst year | 3%, 10% |
| next year | figures that next year's report states otherwise | 3% |

If one of the first five fails, nothing leaves the run. If one of the others fails, the lines are handed over and marked as not to be used, because the reader can only be mended by somebody who has them.
The limits stood here before the first report was fetched. For the last three they are guesses from the 136, which have 0, 0 and 1.9%. On the 136 all gates hold; the census names 12 more annual reports and one amendment of two of them
(FamilyMart after it left the market, Tokyo Metro before it was listed), which were never asked for because their entries have no securities code. `guidance/opening.py` uses the same rule (`market/gates.py`).

The reader group also needs a person. `read_by_hand.csv` holds 200 figures drawn by lot, 50 of them operating profits under IFRS, to be compared with EDINET's page; at most one may be wrong, and "cannot tell" counts as wrong. That is a
weak test: one wrong in 200 excludes error rates above 2.4%, and a reader that is wrong in 1% of all figures passes in four draws of ten. It is
also the only thing that would see a company whose amounts are all a thousandth of the truth: nothing in its reports would disagree.

**If the reader has to be mended**, the frozen files in `pipeline/` stay as they are, since the studies stand on them. The mended reader is a new module beside them with a version of its own. The kept lines hold the whole five-year table and all
statements of the year, so in most cases nothing has to be fetched again. After a mend the gates are asked again and 200 other figures are drawn.

`python -m market.pairs` counts the pairs of any group, also of the sealed one while it is sealed. It gives five numbers about the whole group
(companies, reports not read or without a line, pairs compared, pairs that differ, and whether the gate holds, for which fewer than 0.5% of the reports may be unread), none for a group of fewer than 50 companies or against a
census that leaves out what is held, and never a figure, a company or the size of a difference.

**What stays unknown is published as unknown.** Operating income is stated in all annual reports under Japanese GAAP here, in 422 of
578 under IFRS and in 8 of 17 under US GAAP. Nothing is filled in.

**Banks, insurers and brokers** are shown and never scored. They have no sales in the sense of the others, and their table
calls their revenue by a name (`OrdinaryIncome`, 経常収益) that the frozen reader takes for a profit. `market/panel.py` drops that row
unless the company also states sales. Real estate trusts file under another ordinance and are not in.

## Where it is kept

The kept lines take 3.5 kB for an annual report and 0.8 kB for an in-year one, measured packed on the 5,071.

| Group | Lines | With first and third quarters |
|---|---:|---:|
| known, held in `data/history` and `data/inyear` | 7 MB | |
| reader | 19 MB | 23 MB |
| workshop | 72 MB | 90 MB |
| sealed | 92 MB | 114 MB |

They go into a **release**, one tar file for each group: a release takes files up to 2 GB and has [no limit in total](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). The repository is the website as well, and everybody who clones it gets every version of
every file, so lines have no place in it. What it keeps, in `data/market/<group>/`, is what makes a release checkable: `manifest.json` (the SHA-256 of the tar file and of every part), `ledger.csv.gz` (a row for each report: what became of it, the SHA-256 of
EDINET's download) and `quality.json` (the gates). A release can be edited, a commit cannot, so the commit counts:

    python -m market.release --get reader --work cache/market       # downloads, compares, unpacks; no key, no package

Downloads are not kept. Whether EDINET gives the same bytes for the same report a second time is not known; the first second run will say, because it compares.

## Industries

`data/market/industries.csv` has the industry of every company that must file, from EDINET's code list of 27 December 2026; that list also names
private persons with their addresses, and none of that is taken. `data/market/sectors.csv` counts how our own 17 sectors lie inside these
33 industries. They do not match one to one: our 38 companies in retail trade are of five sectors. So a new company is not
put into a sector by hand: it is each of them with the share the 136 have there. In 18 industries (construction, real estate, banks,
steel and others, 822 listed companies) there is none of ours, and a model from the 136 knows nothing of their habits. In four more there
are one or two, and a share made of one company says little: 211 companies in machinery stand on a single maker of chip equipment.

## Fetching a group

`.github/workflows/reports.yml`: Actions, *Reports of a group*, Run workflow, on `main`, choose the group.

1. **may**, without the key: the sealed group is refused as long as something is missing (below).
2. **fetch**, with the key and without the right to write: up to ten legs of 285 minutes, one after another in the same run, because GitHub ends a job after six hours. A leg goes on where the last one stopped. The reader group should need two, the workshop six.
3. **load**, without the key: the gates, and then the tables of the page ["Look up a company"](../../home/README.md), built from the 136, this group and every group released before.
4. **propose**, without the key and without a package of others: looks at every file (`tools/reports_take.py`), makes the release and opens a pull request with the checksums and the renewed page. One merge brings both.

A group with a gate that does not hold comes without figures: the page says that its reports have been read and its figures are being checked. If the tables cannot be built at all, the old page stays, the lines are handed over all the same, and the pull request says so. The sealed group never changes the page.

One press is enough unless something says stop. A second press is needed when EDINET answered "too many requests" twice or refused five questions in a row: going on by itself would overrule EDINET, so wait a day. It is also needed when ten legs were too few, or when a machine died on the way. Nothing held is fetched twice, except twenty reports drawn by lot, which are compared with what the last run left. What a run holds lasts seven days without a press, a release for good.

While it runs, *Refresh the data* and *Census of the market* wait, because all three share the key. GitHub keeps one waiting run and drops an older one without a word.

The release is public as soon as the run is green, before the pull request is merged. Whoever does not want it closes the pull request and deletes the release under Releases.

**The sealed group** starts only when all of this is merged: the reader group's `quality.json` with every gate, made with the reader as it is now; `read_by_hand.csv` with 200 verdicts, at most one not `right`; and `UNSEEN.md` no longer a draft. The workflow asks
before the key is used and `market/fetch.py` asks again, so it is the same on a private computer. Like the seal, this keeps an order of work. It is no lock against somebody who changes the program.

| To work with the reports after the merge | Command, in `tokyo-comps/` | Who |
|---|---|---|
| Get the lines | `python -m market.release --get reader --work cache/market` | anybody |
| Build the warehouse | `python -m warehouse.build --out cache/warehouse --parts cache/market` | anybody |
| Read the 200 figures | the sheet `data/market/reader/read_by_hand.csv` | a person, about four hours at a minute or so each |
| Run the studies on more companies | [`WAREHOUSE.md`](WAREHOUSE.md) says how to get the tables they read | whoever works on them |

`.github/workflows/market.yml` is the census, started the same way. The job with the key runs one command there, which asks for lists and can open no document. `tools/land_check.py` holds all of this in place: which workflows there are, what may stand beside the key, and what the
writing jobs may do.

## Try it

    python -m market.rehearse --work /tmp/market      # no key, no network: ten invented years with faults, under a minute
    python tools/rehearse_reports.py /tmp/reports     # from the repository's top: the workflow above, step by step, on invented companies
    python -m market.quality --ours /tmp/known        # the gates on the 136
    python -m pytest tests/test_market.py tests/test_market_quality.py

The emissions of these companies have [a page of their own](EMISSIONS.md).

Source of all data here: EDINET, Financial Services Agency of Japan (PDL 1.0), processed by this project.
