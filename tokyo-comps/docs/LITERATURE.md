# What others have found: companies' own forecasts, and forecasting many companies at once

*Reading notes of 27 December 2026 for the drafts [`GUIDANCE.md`](GUIDANCE.md), [`UNSEEN.md`](UNSEEN.md) and [`MARKET.md`](MARKET.md). Not a complete review.*

**In short.** The question of [`GUIDANCE.md`](GUIDANCE.md), whether a company or a method is closer, is old: a paper of 1984 already sets time-series models against management and analysts, for revenue and for profit. For Japan, a working paper of 2025 found the
**companies' own earnings forecasts more accurate than three machine learning methods**. Another, of 2026, asks whether the company's forecast improves such a method; it could not be opened, so its answer is not known here. A
comparison at the half-year point, for sales and operating profit in Japan, was not found. That says something about a short search and nothing about the literature.

**How it was read.** *Abstract*: no more than the summary. *Part*: the text was cut off before its end. *Record*: title, authors and year only, so nothing here rests on it. Every text came through a
program that reports what a page says; look a figure up in the paper before building on it.

---

## 1. Companies' own forecasts in Japan

**They start too high and come down.** Forecasts made at the start of the year lean optimistic and are lowered as it goes on, more so in weak, small and closely held companies and in those that were
optimistic before ([Kato, Skinner, Kunimura 2009](https://doi.org/10.2308/accr.2009.84.5.1575), abstract). Few firms make most of it: 61.6% of the optimism came from the 5.25% that avoided forecasting a loss
([Cho, Hah, Kim 2011](https://doi.org/10.1016/j.intacc.2010.12.006), abstract). So a mean says little here without the median beside it.

**By the half-year most of it is gone, and its size depends on the year.** An earlier version of the first paper splits the errors by the day of the forecast
([Kato, Skinner, Kunimura 2006](https://www.osaka-ue.ac.jp/file/general/7059)). For sales, forecasts of 2003 to 2005:

| Forecast made | Forecasts | Mean error | Median |
|---|---:|---:|---:|
| at the start of the year | 9,865 | −0.8% | −0.5% |
| on days 91 to 180 | 5,496 | −0.3% | −0.2% |
| on days 181 to 270 | 12,784 | −0.5% | −0.1% |
| later in the year | 6,477 | +0.3% | +0.2% |

Minus is read here as "less came than was forecast": the paper's conclusion says so, though one definition in it is worded the other way round. The errors are shares of last year's **total assets**, so they cannot be put beside
the log points used in this project. Over all years studied, the start-of-year error for sales ran from −7.3% (1999) to +0.1% (2005): a shock common to a year, as in our own data. The paper gives no absolute errors, does not cover
operating profit, and compares the companies with no rule or model.

**Half of the numbers are repeats.** On days 181 to 270, 6,324 of the 12,784 sales forecasts confirmed the older number, 2,817 raised it and 3,643 lowered it (same table).

**When a revision is due.** A change of 10% in sales or of 30% in a profit figure obliges a company to say so (same paper; [Tazawa, Tashiro 2015](https://wwwbiz.meijo-u.ac.jp/SEBM/ronso/no15_s/09_TAZAWA_TASHIRO.pdf) name the article of the exchange's
rules). How many revisions reach that size is reported very differently: 5.1% for sales and 26.0% for net income in the 2006 paper, whose own counts do not reproduce these shares; 59.7% of 12,615 earnings revisions in
[Ishida, Kochiyama, Shuto 2021](https://doi.org/10.1016/j.jaccpubpol.2020.106815) (part). For net income in fiscal 2003 to 2012, about 22% of revisions came in the weeks before the half-year release and about 36% in those before the year-end one
(Tazawa, Tashiro 2015).

**How far they miss.** For net income, the mean absolute miss was 7.1% of market value at the first forecast and 2.9% at the last one before the year ended (Ishida, Kochiyama, Shuto 2021; years 2006 to 2014). For first forecasts of 2007 to 2019 the
mean was 4.5% of market value and the median 1.7% ([Kuang 2023](https://www2.econ.osaka-u.ac.jp/econ_society/dp/2307.pdf), part): a few large misses make the mean. When the market was more uncertain, forecasts were *more* accurate,
because there was less optimism ([Kitagawa 2021](https://doi.org/10.1016/j.jcae.2021.100281), abstract).

**Who says nothing.** In June 2020, 112 of 221 large companies gave no forecast for the year ([Daiwa Institute of Research 2020](https://www.dir.co.jp/report/research/law-research/commercial/20200617_021597.pdf)). Of the companies with a year to March 2025, 94.6% of 2,231
gave one and 5.4% did not, against 4.1% a year earlier; 1,040 gave one for the half-year too, down from 1,119 ([Tokyo Stock Exchange 2025](https://www.jpx.co.jp/news/1023/um3qrc000001k00d-att/um3qrc000001k036.pdf)). The exchange counts ranges as forecasts and does not say
how many there are. What the end of quarterly reports in 2024 changed was not found.

## 2. Companies and analysts against models

- **1984.** [Kodde, Schreuder 1984](https://doi.org/10.1111/j.1468-5957.1984.tb00757.x) (record), of Amsterdam: revenue and profit, time-series models against management and analysts. The paper could not be opened, so its companies, years and result are not known here.
- **Japan, 2002 to 2023.** Listed companies' own earnings forecasts were more accurate than nearest neighbours, a random forest and deep networks
  ([Aoki, Ishida, Jin, Yoneda 2025](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5365902), abstract). The abstract does not say by how much, on which day of the year the company's forecast was taken, or whether sales were looked at.
- **Japan, the sign of next year's change in profit.** The company's first forecast had it right in 69.4% of cases, a random forest that was *given* the company's forecasts in 68.4%. Leaving out the cases it was unsure of, the forest reached 73.8%
  ([Jeong 2025](https://www.saa.or.jp/english/professional/pdf/2025_Jeong.pdf); 23,362 company-years, fiscal years to March 2007 to 2021).
- **Japan, company and model together.** [Peng 2026](https://doi.org/10.2139/ssrn.7292383) (record).
- **United States, analysts.** A forest given the analysts' forecasts had a mean squared error of 0.670 one year ahead against 0.686 for the analysts, and an average error of 0.027 against 0.154
  ([van Binsbergen, Han, Lopez-Lira 2022](https://doi.org/10.1093/rfs/hhac085), part). Most of what it does is to take out a bias.
- **Combining.** Time-series methods and analysts together were closer in the first half of the fiscal year ([Conroy, Harris 1987](https://doi.org/10.1287/mnsc.33.6.725), abstract), and up to one quarter ahead
  ([Ball, Ghysels 2018](https://doi.org/10.1287/mnsc.2017.2864), abstract).

Our reading, not a result: a model helps a person most where the person is biased. Japanese companies are less biased at the half-year than at the start, so less help is to be expected there.

## 3. What the months so far are worth

For American firms, the median miss of a model for the year's earnings fell from 3.20% of the share price to 2.01% once it was given the first two quarters, and to 1.60% after three; analysts were closer still
([Hess, Wolf 2022](https://doi.org/10.2139/ssrn.4123365), part, version of April 2023). The study is about earnings, not sales. No paper was found on a company's usual share of the year.

## 4. From one number to a range

Past errors of forecasts for the same calendar year, pooled over neighbouring distances from its end, gave 80% ranges that held 79% of the time for German growth and 77% to 79% for American growth
([Krüger, Plett 2024](https://arxiv.org/abs/2210.13562)). The same idea turns the International Monetary Fund's point forecasts into calibrated ranges, published with a time stamp
([Becker, Krüger, Schienle 2025](https://arxiv.org/abs/2408.08304), abstract). It needs past errors. None are held here for companies' numbers, so it cannot be done yet.

A point can be judged fairly only by an aim that was named beforehand; the absolute error asks for the median ([Gneiting 2011](https://arxiv.org/abs/0912.0902), abstract).

## 5. Forecasting many companies at once

- **One model for all** can express whatever separate models can, and does not get more complex with each series added ([Montero-Manso, Hyndman 2021](https://doi.org/10.1016/j.ijforecast.2021.03.004), abstract).
- **On company accounts,** one small network trained on 33,469 American firms explained 31.5% of the changes in 2010 to 2024, a random forest 29.4%, a simple fading rule 20.1%. Its 80% ranges held 88.7%
  ([Johnson and others 2026](https://arxiv.org/abs/2608.11327), preprint, part). It is not said to use companies' own forecasts.
- **Adding up.** For normal distributions the usual adjustment that makes parts and total agree also has the best log score ([Wickramasuriya 2021](https://arxiv.org/abs/2103.11128), abstract). That score is improper for comparing adjusted
  with unadjusted forecasts ([Panagiotelis and others 2023](https://doi.org/10.1016/j.ejor.2022.07.040), abstract). Forecasts drawn jointly and then summed agree by construction.
- **Shocks that all share.** Common factors explain a large part of how firms' earnings vary, so they do not average out over many firms ([Ball, Sadka, Sadka 2009](https://doi.org/10.1111/j.1475-679x.2009.00351.x), abstract). Falls in American firms' total earnings said something about
  later national output, rises did not ([Gaertner, Kausar, Steele 2020](https://doi.org/10.1007/s11142-020-09536-x), part).
- **Testing on one year.** Two forecasts can be compared on the companies of a single period, but where a common shock hits them differently the answer holds for that period only
  ([Qu, Timmermann, Zhu 2023](https://doi.org/10.1016/j.jeconom.2021.02.011), part, manuscript of 2021). Their tests take companies as independent once the common shocks are given. The test in `GUIDANCE.md`, which lets the
  companies of an industry move together, is our own and rests on our own simulation.
- **Does one forecast add to another?** The usual test gives the second one a weight and asks whether it differs from zero ([Harvey, Leybourne, Newbold 1998](https://doi.org/10.1080/07350015.1998.10524759), abstract).
- **Judging forecasts of many companies jointly.** The energy score is weak at noticing wrong correlations; the variogram score was made for that ([Scheuerer, Hamill 2015](https://doi.org/10.1175/mwr-d-14-00269.1), abstract).

## 6. What was not found, and how hard the search was

1. At the half-year, for sales or operating profit of Japanese companies: is the company's forecast closer than its own usual share of the year, the plain sum, or a model?
2. Is a number that was only repeated at the half-year worse than one revised that day? This was looked for only in passing.

Searched: 24 web searches, about eight of them near the first question and four on the half-year itself; 13 searches in OpenAlex and Crossref; the titles of 100 works that cite Kato, Skinner, Kunimura 2009, the most cited of about 149. **Not** searched: Google Scholar, which does not admit programs; CiNii and
J-STAGE themselves; studies by brokers and newspapers; books. Three papers could hold an answer in a text that was not read: Kodde and Schreuder 1984, Aoki and others 2025, Peng 2026. So "it was not found" is the most that can be said.
