# Emissions of the companies

Written on 28 December 2026. Japan's environment ministry publishes what large emitters of greenhouse gases report under the Act on Promotion of Global Warming Countermeasures.
`emissions/` takes those files, checks them, finds the companies of the [census](MARKET.md) in them and writes one table.

The workflow took the twelve files of FY2009 to FY2020 on 28 December 2026. In a trial with them the table has 28,800 rows of 841 companies. For every one of the 147,808 emitters read, the gases add up to the total. The table itself comes with the pull
request of the workflow.

## May it be used?

Yes, as we read the terms; we are not lawyers. The pages were read on 28 December 2026, in copies stored on 26 and 27 December.

| Page | What it says |
|---|---|
| [policies.env.go.jp](https://policies.env.go.jp/earth/ghg-santeikohyo/result.html), files of FY2006 to FY2020 | names the ministry's page below as 著作権・リンクについて |
| [eegs.env.go.jp](https://eegs.env.go.jp/ghg-santeikohyo-result/search), search and results from FY2021 | names the same page as 利用規約・免責事項・著作権 |
| [The ministry's terms](https://www.env.go.jp/mail.html) | where no other right is marked, 「公共データ利用規約（第1.0版）」（PDL1.0）が適用されています; 出典を記載してください |
| [PDL 1.0](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0) | 複製、公衆送信、翻訳・変形等の翻案等、自由に利用できます; 商用利用も可能です |

No year is treated differently. Two things are owed: the source, and a separate line saying that the figures were processed and by whom. Texts that companies write themselves (related information,
voluntary disclosure) may have other owners and are not taken; nor are the logo and the maps. The page does not mention automated access and does not define "this site" by host name.

Source line for every page that shows these figures: 出典：環境省 温室効果ガス排出量 算定・報告・公表制度 (address of the file). Processed by this project.

## What there is

| Fiscal year | File | Counts as known from |
|---|---|---|
| 2009 to 2012, 2014 | Excel, 1.5 to 1.6 MB each, address known | 31 March 2020 |
| 2013 | Excel, marked "rev" | the day it is taken |
| 2015 | Excel | 16 March 2021 |
| 2016 | Excel | 13 December 2022 |
| 2017 to 2020 | Excel | 27 October 2023 |
| 2021 to 2024 | behind a button on EEGS, no address seen | the day it is taken |

FY2006 to FY2008 are in an older Excel format and are left out. FY2024 has 11,866 emitters with sites and FY2023 has 11,933, by [the ministry's release of 3 December 2026](https://www.env.go.jp/press/press_05887.html).
The addresses are in `emissions/sources.csv`. The ministry corrects old years: most have between one and five lists of errata.

**When a figure was known.** The old files carry later corrections, so a figure in them counts as known from the day of the file. FY2020 came out first on 27 October 2023, 31 months after the year had ended, and
FY2024 on 3 December 2026, after 20 months. The files as they were first published are not held. A forecast made "as of" a past day therefore has very little to stand on: nothing before 31 March 2020, five years of figures from then on,
and the four days in the table above on which something was added.

## The table

`data/emissions/emission.csv.gz`, a row for each company, year and kind of gas. It appears with the first load.

| Column | |
|---|---|
| `edinet_code`, `emitter_code`, `corporate_number`, `emitter_name` | who; the corporate number only where the file has it |
| `fiscal_year` | the year of the emissions: 2022 is April 2022 to March 2023 |
| `scope` | `energy_co2`, `non_energy_co2`, `waste_fuel_co2`, `ch4`, `n2o`, `hfc`, `pfc`, `sf6`, `nf3`, `energy_co2_before_allocation` (power stations with all their own emissions; not part of the total), `total` |
| `basis` | `basic`, or `adjusted` (after credits and the like; the total only) |
| `t_co2e`, `state` | tonnes of CO2 equivalent; `stated`, `withheld` (非公表) or `not_covered` (nothing printed) |
| `method` | `old` to FY2022, `new` from FY2023 |
| `match`, `known_from` | how the company was found; from which day the figure counts as known |
| `source_file`, `source_sha256`, `source_row` | the file, its checksum and the row |

A blank in the file is not zero. For a gas it gives no row, for a total a row without a figure. A withheld figure stays unknown. A corrected figure is a second row with a later `known_from`, and the first one stays.

Companies of the [sealed group](MARKET.md#who-may-be-looked-at) are counted in `summary.json` and appear nowhere else, because emissions say much about size. Emitters without a company are counted too.

## Which emitter is which company

The corporate number decides, where the file has one; 4,393 of the 4,478 companies have theirs in EDINET's code list. Otherwise the name decides, as the company was called in July after the fiscal year. EDINET's lists print a later name beside many older
reports (Inpex, renamed in 2021, from 2017 on), so of all names seen on that day or later the one that went out of use first counts.
Two companies with one name are no match. Nor is a name behind which the ministry prints a prefecture, since that marks a name several emitters share, unless a year with corporate numbers has settled that emitter. The files of FY2015 and FY2018 lack
this mark. In the first trial 11 companies got a stranger's emissions that way, so an emitter marked in any year, or printed beside another of the same name, now counts as marked in every year. The stock code in EEGS is typed in
voluntarily and is not used.

Names were tried on 419 emitters of FY2020, about 60 in a row from each of seven places in the ministry's list, drawn before looking. Each was read by hand (`data/emissions/match_sample.csv`: names, no emissions). The first
five places were read while the rule was still changing, the last two after it was fixed.

| | First five places | Last two | All | 95% interval |
|---|---|---|---|---|
| Emitters read | 300 | 119 | 419 | |
| Companies of the census among them | 43 | 7 | 50 | |
| Matched | 39 | 7 | 46 | |
| Matched to the wrong company | 0 | 0 | 0 of 46 | 0 to 7.7% |
| Companies missed | 4 | 0 | 4 of 50 | 3.2 to 18.8% |

Three of the four were missed because the ministry marks the name as shared (Makita, Tokai, Halows), one because its name had changed (Viva Home, known from memory). The intervals treat every emitter as an independent draw; whole runs are less than that, and most
places lie among names that begin with 株式会社. The names were copied from the web page as text and may contain slips. One match (Tomoku) is likely, not certain. No Japanese reader has gone over it.
The rule changed three times after the first names had been seen: names marked as shared are refused (deciding by prefecture was the first idea, but EDINET's list mostly leaves it out); 株式会社 in front or behind counts, which changed no match;
and names are dated as above, which found one company more.

50 of 419 would be about 1,400 of 11,900 emitters. The seven places differ (none to 13 of 60), so anything from 650 to 2,200 was possible. In the files 1,299 to 1,447 emitters a year have a company, about half of them sealed; 841 companies are in the table.

## What a ratio to sales means

An emitter is one legal entity. Sales in an annual report are those of the group. A carmaker's emissions here are those of the parent company in Japan, without its subsidiaries and its plants abroad; its sales are the world's.

- Level ratio, tonnes for a million yen: only where the company has no group accounts. That is 5 of the 136 and 810 of the 4,478 (EDINET's list of 27 December 2026; it says nothing about earlier years). `emissions.match.one_entity` answers this.
- Everywhere else the two may stand side by side, each as a change on its own past. If the parent hands a plant to a subsidiary, its emissions fall and the group's do not.
- Adding up the subsidiaries' emissions would need a list of who belongs to whom in each year. There is none here.
- Never compare two companies by such a ratio when one of them reports for a holding without plants.
- A company below the reporting threshold is missing from the files, although it still emits.

## The break in FY2023

From the figures for FY2023 on, reported in 2024, the ministry uses [new rules](https://policies.env.go.jp/earth/ghg-santeikohyo/files/about/changes_2024_rev2.pdf): methane counts 28 times CO2 (before: 25), nitrous oxide 265 (298), SF6 23,500 (22,800); the list of activities
and the factors are new; fuel made from waste counts as energy; gas and heat have factors by supplier. Total emissions of FY2022 and FY2023 are measured in two ways, and the change between them is not a change of the company. Nothing is converted here. The new method has two years so far.

Electricity is counted with the supplier's factor of the year before. A company's emissions can move because its supplier changed its power stations.

## Checks

The load ends without writing anything when: no sheet or more than one has the columns; a heading appears twice; an emitter code is not nine digits ; more than three emitters are listed twice; the year is another one; a cell is neither a number nor a known sign; a gas is below zero; fewer than
5,000 emitters are found, or a number more than 2% off the one the ministry announced; the gases miss the total for more than 0.5% of the emitters; the middle emitter changes by more than a fifth from one year to the next under one method.
Single emitters whose gases miss the total, or that are listed twice (one in FY2013, with two different sets of figures), are left out and counted. Messages name sheet, row and column, not the figure.

These checks do not see a figure that the company itself reported wrongly, nor one wrong in the gas and the total alike.

## What the files look like

The table stands on the sheet whose name begins with 411. The headings take two rows and carry the numbers of footnotes. Since FY2010 the sum of the gases is headed 調整前温室効果ガス排出量 (before adjustment); the ministry's note says that the energy CO2 of power stations before allocation is not in it.
FY2018 gives the first gas no name of its own. It is read as energy CO2, and since every sum comes out, that is what it is.

## Run it

    python -m emissions.fetch --work DIR                           # 12 files, one every five seconds, no key
    python -m emissions.fetch --work DIR --take FILE --year 2023   # a file saved by hand
    python -m emissions.load --work DIR --look                     # sheets and headings, no figures
    python -m emissions.load --work DIR                            # checks, then data/emissions/
    python -m emissions.match --sample                             # the table of the 419 names
    python -m pytest tests/test_emissions_load.py tests/test_emissions_match.py

On GitHub the same commands run in the workflow *Emissions of the companies* (`.github/workflows/emissions.yml`), started by hand on `main`. It has no key, keeps the ministry's files in a release and opens a pull request with the table. The release
holds the files as the ministry publishes them, every emitter included; companies of the sealed group are left out of the table, not of those files.

For FY2021 to FY2024: open [the results page of EEGS](https://eegs.env.go.jp/ghg-santeikohyo-result/aggregation), choose the year, press 集計結果データをダウンロードする, and give the file to `--take`, or save it as
`data/emissions/by-hand/FY2023.xlsx` (and so on) on a branch, merge that, and start the workflow. What that button delivers has not been seen; if it
is not an Excel file with a row for each emitter, the loader refuses it.

On twelve invented years of 12,000 emitters the load takes under 30 seconds and about 260 MB of memory, and the table goes through the build of the warehouse without a change.
