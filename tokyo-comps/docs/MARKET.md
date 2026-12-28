# The whole market

*The plan for going from 136 companies to every listed company that files with EDINET, ten years deep, and the program that carries it out (`market/`).*

**Status: ready, not started.** Written on 27 December 2026, before the first request was sent. The program runs and is tested on invented companies and on the
5,071 real reports already held; no report of a new company has been fetched or read. The first step, the census, is a button only the owner can press
([below](#the-first-run)). The test the sealed half is kept for is a draft of its own: [`UNSEEN.md`](UNSEEN.md).

## The size, as far as it is known

| | | How known |
|---|---|---|
| Filers EDINET marks as listed | 3,818 | [EDINET's code list](https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip), 27 December 2026 |
| Banks, insurers, brokers | 134 | the same list, by industry |
| Reports of one company in ten years | 11.9 annual, 25.4 in-year | average of our 136, amendments included |
| Companies that left the market in those years | not known | the census will say; for planning 4,500 companies in all, a guess |

## The stages

| Stage | Command | Asks EDINET for | About |
|---|---|---|---|
| 0 Census | `census` | 3,652 daily lists, no document | 2.6 hours |
| 1 Reader group, 10% | `fetch --group reader` | 9,900 reports | 7 hours |
| 2 Workshop, 40% | `fetch --group workshop` | 39,600 | 29 hours |
| 3 Sealed, 50% | `fetch --group sealed` | 49,500 | 36 hours |
| 4 First and third quarters | `fetch … --also-quarters` | 65,000 | 47 hours |

As they are typed, in `tokyo-comps/`, with the key in the variable `EDINET_API_KEY` (the second line needs no key):

    python -m market.census --work cache/market
    python -m market.census --work cache/market --build data/market/census
    python -m market.fetch --work cache/market --census data/market/census --group reader

Hours are for one request at a time with two seconds of rest after each answer; the numbers of reports rest on the guess
above. Each stage is useful if the next never happens.

**The order is 0, 1, 3, 2.** The sealed half comes before the workshop, for two reasons. The forecast of the whole market for
fiscal 2026 has to be locked in public before most of those years end, on 31 March 2027, and it needs the sealed companies' reports of
autumn 2026, which may be used only after the opening. And on the 136 a model trained on 27, 55 or 109 companies gave nearly the same forecasts, so
more companies to train on are the least urgent thing here.

| By | Must have happened | If not |
|---|---|---|
| 10 January 2027 | census in the repository | everything below moves, and the last line decides |
| 24 January | reader group fetched and its gates met, or the reader mended | the sealed group is not fetched with a reader that fails |
| 14 February | sealed group fetched, its counts and the seal's checksum public | |
| 28 February | protocol public, then the one opening | **no opening for the lock of this year** |
| 15 March | whole-market lock of fiscal 2026 public | the first market lock covers the reader and workshop companies only, and says so |

***Proposed on 28 December 2026, not in force until the owner has merged it:*** the order 0, 1, 2, 3 with the opening after both groups, so that models which learn from the workshop companies can be tried in the same, only opening. The census
puts all three groups at about 60 hours of fetching, which removes the first reason for the order above. The second stands: on the 136 more companies brought no gain that could be seen, so if time runs short it is the workshop and
its new models that wait. Days, claims and costs: [`UNSEEN.md`](UNSEEN.md), "Proposed on 28 December 2026".

These days are ours, not EDINET's, and they start with a step only the owner can take. A day that cannot be kept is not
kept by skipping a gate.

**Polite.** EDINET's [terms](https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0030.html) (revised on 11 December 2026) forbid "a large
number of accesses in a short time" and name no number. The client rests, doubles its rest and waits five minutes at the
first "too many requests", and ends the run at the second (`market/polite.py`). That is our reading of polite. It is not a
permission, and if EDINET says it is too much, it stops.

**Oldest first.** EDINET shows a report for ten years, so the oldest day is the only one that waiting can lose.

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

Before a group is used: every report the census names is held or listed with a reason, under 0.5% failed; no report under
another filer's name; under 0.5% fail a check, and those are left out and counted; at least 97% of the pairs agree; and for the reader
group 200 figures drawn at random and read by hand on EDINET's page, at most one wrong.

`python -m market.pairs` counts the pairs of any group, also of the sealed one while it is sealed. It gives five numbers about the whole group
(companies, reports not read, pairs compared, pairs that differ, and whether the gate holds), none for a group of fewer than 50 companies or against a
census that leaves out what is held, and never a figure, a company or the size of a difference.

**What stays unknown is published as unknown.** Operating income is stated in all annual reports under Japanese GAAP here, in 422 of
578 under IFRS and in 8 of 17 under US GAAP. Nothing is filled in.

**Banks, insurers and brokers** are shown and never scored. They have no sales in the sense of the others, and their table
calls their revenue by a name (`OrdinaryIncome`, 経常収益) that the frozen reader takes for a profit. `market/panel.py` drops that row
unless the company also states sales. Real estate trusts file under another ordinance and are not in.

## Where it is kept

Kept lines as Parquet, one file per kind and year, attached to a release; their checksums, the census and the panels in
git. Measured on the 5,071 reports: 3.5 kB per annual report, 0.8 kB per in-year report, so about 220 MB for everything. A release
can be edited, so the checksums in git are what counts. Downloads are not kept: the ledger has the SHA-256 of each.

## Industries

`data/market/industries.csv` has the industry of every company that must file, from EDINET's code list of 27 December 2026; that list also names
private persons with their addresses, and none of that is taken. `data/market/sectors.csv` counts how our own 17 sectors lie inside these
33 industries. They do not match one to one: our 38 companies in retail trade are of five sectors. So a new company is not
put into a sector by hand: it is each of them with the share the 136 have there. In 18 industries (construction, real estate, banks,
steel and others, 822 listed companies) there is none of ours, and a model from the 136 knows nothing of their habits. In four more there
are one or two, and a share made of one company says little: 211 companies in machinery stand on a single maker of chip equipment.

## The first run

`.github/workflows/market.yml`: Actions, *Census of the market*, Run workflow. It is started by hand and on `main` only; the job with the
key cannot write; the job that writes has no key and takes three files by name (`tools/market_take.py`). `tools/land_check.py` holds it to that, and
to one command beside the key: the census, which asks for lists and can open no document. The later stages need a change to that rule,
which somebody has to propose and the owner has to merge. If it stops early, start it again: it goes on behind the days it has.
The same commands run on any computer that has the key.

## Try it

    python -m market.rehearse --work /tmp/market      # no key, no network: ten invented years with faults, under a minute
    python -m pytest tests/test_market.py

The emissions of these companies have [a page of their own](EMISSIONS.md).

Source of all data here: EDINET, Financial Services Agency of Japan (PDL 1.0), processed by this project.
