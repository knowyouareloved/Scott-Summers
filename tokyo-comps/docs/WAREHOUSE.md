# The warehouse

How the reports become tables, what was known on which day, and the way from a figure back to its report. The program is `warehouse/`.

On 30 December 2026 it holds 46,484 reports of 2,303 companies, 20.9 million printed lines, and EDINET's list of all 143,510 reports of 4,478 companies. The reports of the 2,171 sealed companies are not in it.
Speed and size at 100,000 reports were measured on invented companies, before.
To search the tables without installing anything: [Look up a company](https://hiroyukisen.com/Scott-Summers/home/warehouse/).

    pip install -r market/requirements.txt
    python -m warehouse.build                                   # cache/warehouse, from what is in this repository; no key, no network
    python -m warehouse.build --parts cache/market              # and what a fetch left there (market/fetch.py)
    python -m warehouse.build --check                           # the files are those of the snapshot, the 136 give the frozen panels

```python
from warehouse import tables
con = tables.connect("cache/warehouse")
con.sql("select name_ja, n_held from company where grp = 'known' order by n_held desc limit 5").fetchall()
tables.as_of(con, "annual", "2023-11-15").filter("code = '6501' and metric = 'revenue'").fetchall()
```

## Layers

| Layer | What | Made from |
|---|---|---|
| raw | the parts of `market/fetch.py`: 200 reports each, packed lines and a ledger with checksums. The 136 are brought into the same form | the download |
| cleaned | `line`: every kept line of every report, with its number in the report | one file per part |
| ready | the tables below | the lines, read by the frozen reader of `pipeline/` |

A line keeps its number because the reader takes the first element that fits. Sorted by name, the same lines would not give the panels back.

## Tables

| Table | One row for | Columns worth a word |
|---|---|---|
| `company` | each of 4,478 filers, by `edinet_code` | `grp` (known, reader, workshop, sealed), `industry` and `name_en` from EDINET's code list of 27 December 2026, counts of reports as the census has them, `n_held` |
| `company_name` | a filer and a name | `valid_from`, `valid_to` |
| `company_link` | two filers that may be one business | `why`: they share a securities `code`, a `name`, or `both` |
| `report` | each report | `status` (held, not_fetched, sealed, empty, failed, gone, not_asked), `left_out`: why a held report gives no figure |
| `annual` | a figure in an annual report | the 18 columns of `data/history/facts.csv`, then those below |
| `in_year` | a figure in a quarterly or half-year report, and the full years beside them | the 27 columns of `data/inyear/facts.csv`, then those below |
| `emission` | a company, year and gas | empty until there is a file ([EMISSIONS.md](EMISSIONS.md)) |
| `line`, `unread` | a printed line; a report that gave no figure | |

`annual` and `in_year` end in `edinet_code`, `known_from`, `known_to`, `reader` (which reader made the row) and `row_no` (its place within the company).
Money is in yen, a ratio is a fraction, and what is not known is NULL.

**Names.** EDINET's lists write a later name beside many reports of 2017 to 2019: Inpex, renamed in April 2021, already stands as INPEX in February 2017. In the
raw lists 228 of the 462 renamed companies change back and forth. Here a name is believed on a day only if no name that went out of use earlier is seen on that
day or later. A company that took an old name back therefore shows its later stay only. **Codes** have no history here: each filer has one
securities code in all ten years of lists, which can only be today's.

## Two times

A figure is about a period and was known from a day. `known_from` is the day its report was filed. An amendment, or next year's report that states the year again, is
a new row; no row is changed. `known_to` is the first day on which a report that knows more was filed, by the reader's own order: the report about the
later period first, then the later filing. So the correction of an old report does not push aside what a newer report has said since.

    "primary" = 1 and known_from <= D and (known_to is null or known_to > D)

is what was known on day D, and gives the answer of the reader's own `as_of`. The day is the finest step: a report filed at 15:00 counts for the whole day.

One thing is not from its day. When a company moves its closing date, a later report settles to which year an older column belongs and how long that year was, and the
frozen reader writes this on the old rows too. `python -m warehouse.panel --day D` runs the reader again on the reports filed by D and nothing else. At nine days
(30 June of 2018 to 2026) no value differed. In the annual table no label did; in the other between 0 and 48 of up to 28,000 figures had another flag or label, and
in 2019 five stood under another year. A test of a forecast should use the second way.

The third time, when *we* learned something, is the snapshot: each build has a number, names the one before it, and the last three are kept.

## Back to the report

`tables.trace(con, "annual", row)` gives the printed lines behind a figure, the part they are in and the checksum of the download. A margin leads to two lines, a
sum to all its terms. For the 136 all 199,364 figures were worked out again from the lines alone, and none differs. So the way back is complete. Whether the reader chose the
right line is another question; what is known about that is in [MARKET.md](MARKET.md). Our own 5,071 downloads were not kept, so for them the
checksum of the download is missing and the document number has to do.

## A build

A file is named after what it was made from, is written under another name and then renamed. So a file that is there is whole, and a run that was cut off goes on
behind it. A company is read again only if one of its reports, their entries in the list, or the reader changed. When all files are written the audit looks at
them, and only then does `current.json` name the new snapshot. A refused or broken build leaves the old one in place. A test cuts a build off at every single
write and compares the end with an undisturbed run. By hand, a build of the 136 was killed seven times in a row (`SIGKILL`); the eighth ended in the same snapshot as a build in
an empty folder.

The audit has two parts. `audit` in `warehouse/build.py` refuses a snapshot with a sealed company in a table of figures, two rows where there must be one, a figure without value, day or element, or a figure of a
report that is not held under that company. `warehouse/audit.py` looks at the figures themselves, and at what changed since the snapshot before. Reports that fail a check of `market/gates.py` are left out and named in `report.left_out`; that check is
made here again, with the reader in use.

## Sealed companies

Until the one opening ([UNSEEN.md](UNSEEN.md)) no figure of a sealed company gets into a table:

- the program does not open `parts/sealed`; it takes the numbers of the reports held there from the ledger, and `status` says `sealed`;
- the filer named by the ledger and the one in EDINET's list must both belong to the group whose parts are read, or nothing is built;
- a report that names another filer on its own first page is left out, lines and all;
- the audit asks the finished files once more, without help from the program that wrote them.

Tests plant sealed reports with a true ledger, a false ledger, a false list and a false first page, and look for each planted number in every file. Somebody who changes the
program can get round all of this. It is there against accidents.

After the opening, `--opened` takes the opened parts if the opening's own log says it finished and the lines are, byte for byte, the sealed ones.

## Size and speed

`python -m warehouse.measure --work DIR --reports 100000` invents companies that file our 136's reports under new codes, with every amount multiplied, and times each step as a
process of its own. On 28 December 2026: 2 cores, 7.8 GB, Python 3.13, DuckDB 2.0.1, two workers. Other work ran on the machine (load 4 to 6), so
the clock overstates; processor time is the better number.

| 105,084 reports with our own 5,071, 2,818 companies, 38.9 million lines, 4.1 million figures | Clock | Processor | Largest process |
|---|---:|---:|---:|
| Build from nothing, audits included | 952 s | 566 s | 1.8 GB |
| Again with nothing new | 7 s | 4 s | |
| One report more: one company read again, all audits asked again | 25 s | 17 s | 2.2 GB |

Raw 474 MB, cleaned 216 MB, ready 29 MB. What was known on a day, over all annual figures: 0.14 s. One figure back to its lines: 0.18 s. The 136 alone take about 25 s of
processor time. The invented companies are as large as ours, which most listed companies are not, and they repeat 136 patterns, which packs better; so the bytes are a
rough guide.

## Why DuckDB

SQLite comes with Python and was measured beside it. The 1,876,099 lines of the 136 take 213 MB in it before any index, and 9.2 MB as Parquet files. Counting the lines of each
element took it 1.2 seconds of processor time, and DuckDB 0.06. At the size of the market that is more than 4 GB against 216 MB. DuckDB is one package, runs inside
the program that asks, and reads and writes the files itself. `current.json` and the snapshots replace a table format such as Delta or Iceberg, which are made for
many writers at once; here there is one.

## Not here

- No history of industries or codes: the sources have one day.
- A report that was withdrawn drops out of the next build. The day it was withdrawn is not kept.
- `known_from` is the day on which EDINET received a report. Companies publish results weeks earlier in their earnings releases, which are not in EDINET.
- Where a company turned into another filer, `company_link` says so if they share a code or a name. The two are not joined into one series.

Source of all data: EDINET, Financial Services Agency of Japan (PDL 1.0), processed by this project.
