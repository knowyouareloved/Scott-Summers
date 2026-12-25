"""A made-up in-year world with a known truth, for the package's own tests.

Not the pipeline's synthetic panel (data/inyear_synthetic, which the smoke run reads through
the real file reader): this one is built in memory, bottom-up from quarters, so that the
quantity the study estimates has a value that was put in.

The world, per company i, fiscal year t, quarter j = 1..4:

    revenue[i,t,j] = revenue[i,t-1,j] * exp(c[i,t] + e[i,t,j])
    c[i,t] = level[i] + year[t] + news[i,t]     the part of the year's change every quarter shares
    e[i,t,j] ~ N(0, sigma_q^2)                   the part only one quarter has
    margin[i,t,j] = margin[i] + m[i,t] + n[i,t,j],  operating profit = margin x revenue

so the year-to-date change at Q1, H1, Q3 and the change of the rest of the year share c and
nothing else, and the carry (the slope of the rest's change on the year-to-date change) is
about var(c) / (var(c) + sigma_q^2 / k) at the k-th quarter when quarters weigh alike. With
`carry_by_sector` the shared part is scaled per sector, so sectors have different carries.

Filings: an annual report (five-year table and two years of statements) about 85 days after
the year end and an in-year report about 40 days after each quarter end, each with the same
period of the year before as its comparative. Traps, each switchable: a comparative restated
by the next year's report, an amended in-year report, a report filed late, a missing Q3, the
change of regime (from `half_year_from` on only the half-year report exists), a loss-making
quarter. Every code starts with "0"; the panel says `synthetic = True`.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from typing import Any

import numpy as np

from lab import facts as annual_facts

from .panel import FY, OPERATING_INCOME, REVENUE, Document, Fact, Panel

PERIODS = ("Q1", "H1", "Q3")


@dataclass(frozen=True)
class World:
    companies: int = 48
    sectors: int = 4
    first_cohort: int = 2010        # first fiscal year that exists
    first_report: int = 2014        # first fiscal year with documents in the panel
    last_cohort: int = 2025
    half_year_from: int = 2024      # from this fiscal year on, only the half-year report
    growth: float = 0.03            # the mean yearly growth every company shares
    level_sd: float = 0.02
    year_sd: float = 0.03
    news_sd: float = 0.05
    quarter_sd: float = 0.06
    margin_year_sd: float = 0.012
    margin_quarter_sd: float = 0.010
    season: tuple[float, ...] = (0.22, 0.24, 0.24, 0.30)    # a typical year's quarters (the last sector is more back-loaded)
    carry_by_sector: tuple[float, ...] = ()                 # scale of the shared part per sector (empty: 1 for all)
    restate: float = 0.10           # chance that an in-year report rescales its comparative
    amend: float = 0.04             # chance of an amended in-year report some weeks later
    late: float = 0.03              # chance that an in-year report arrives two months late
    missing_q3: float = 0.02
    heavy_tails: float = 0.0        # degrees of freedom of Student-t quarter noise (0: normal)


def _end_of_month(year: int, month: int) -> dt.date:
    return dt.date(year + (month == 12), month % 12 + 1, 1) - dt.timedelta(days=1)


def make(world: World = World(), seed: int = 1) -> tuple[Panel, annual_facts.Facts, dict[str, Any]]:
    """-> the in-year panel, the annual panel round 1's rules read, and the truth it was drawn from."""
    rng = np.random.default_rng(seed)
    n, years = world.companies, world.last_cohort - world.first_cohort + 1
    sector = np.arange(n) % world.sectors
    scale = np.array(world.carry_by_sector)[sector] if world.carry_by_sector else np.ones(n)
    level = rng.normal(world.growth, world.level_sd, n)
    year = rng.normal(0, world.year_sd, years)
    news = rng.normal(0, world.news_sd, (n, years))
    shared = level[:, None] + scale[:, None] * (year[None, :] + news)
    if world.heavy_tails:
        quarter = world.quarter_sd * rng.standard_t(world.heavy_tails, (n, years, 4))
    else:
        quarter = rng.normal(0, world.quarter_sd, (n, years, 4))
    season = np.tile(np.array(world.season), (n, 1))
    season[sector == world.sectors - 1] = np.array([0.18, 0.20, 0.22, 0.40])
    season = season * np.exp(rng.normal(0, 0.05, (n, 4)))
    start = rng.lognormal(np.log(4e11), 1.0, n)[:, None] * season / season.sum(axis=1, keepdims=True)
    revenue = start[:, None, :] * np.exp(np.cumsum(shared[:, :, None] + quarter, axis=1))        # company x year x quarter
    margin = (rng.normal(0.08, 0.03, n)[:, None, None] + np.cumsum(rng.normal(0, world.margin_year_sd, (n, years)), axis=1)[:, :, None] * 0.5
              + rng.normal(0, world.margin_quarter_sd, (n, years, 4)))
    profit = margin * revenue
    month = rng.choice([3, 3, 3, 3, 2, 12], n)

    documents: list[Document] = []
    annual: list[annual_facts.Document] = []
    sectors: dict[str, str] = {}
    for i in range(n):
        code = f"0{i + 501:03d}"
        sectors[code] = f"synthetic-{sector[i]}"

        def year_end(cohort: int) -> dt.date:
            return _end_of_month(cohort + 1 if month[i] <= 3 else cohort, int(month[i]))

        def ytd(values: np.ndarray, cohort: int, quarters: int) -> float:
            return float(values[i, cohort - world.first_cohort, :quarters].sum())

        for cohort in range(world.first_report, world.last_cohort + 1):
            end = year_end(cohort)
            before = year_end(cohort - 1)
            for k, period in enumerate(PERIODS, start=1):
                if cohort >= world.half_year_from and period != "H1":
                    continue
                if period == "Q3" and rng.random() < world.missing_q3:
                    continue
                closes = end - dt.timedelta(days=round(91.3 * (4 - k)))
                filed = closes + dt.timedelta(days=int(35 + rng.integers(0, 10)) + (60 if rng.random() < world.late else 0))
                rescale = float(np.exp(rng.normal(0, 0.04))) if rng.random() < world.restate else 1.0
                kind = "half_year" if cohort >= world.half_year_from else "quarterly"
                report = Document(f"Q{i:03d}{cohort}{period}", code, kind, False, filed, end, period)
                for source in ("statement", "summary"):
                    report.add(end, period, REVENUE, source, "JGAAP", "consolidated", Fact(ytd(revenue, cohort, k), 3.0 * k))
                    report.add(before, period, REVENUE, source, "JGAAP", "consolidated", Fact(ytd(revenue, cohort - 1, k) * rescale, 3.0 * k))
                report.add(end, period, OPERATING_INCOME, "statement", "JGAAP", "consolidated", Fact(ytd(profit, cohort, k), 3.0 * k))
                report.add(before, period, OPERATING_INCOME, "statement", "JGAAP", "consolidated",
                           Fact(ytd(profit, cohort - 1, k) * rescale, 3.0 * k))
                documents.append(report)
                if rng.random() < world.amend:
                    amended = Document(report.doc_id + "A", code, kind, True, filed + dt.timedelta(days=int(rng.integers(1, 30))), end, period,
                                       dict(report.values))
                    key = (end, period, REVENUE, "statement", "JGAAP", "consolidated")
                    amended.values[key] = Fact(report.values[key].value * 1.02, 3.0 * k)
                    documents.append(amended)
            filed = end + dt.timedelta(days=int(80 + rng.integers(0, 15)))
            report = Document(f"A{i:03d}{cohort}", code, "annual", False, filed, end, FY)
            old = annual_facts.Document(report.doc_id, code, annual_facts.ANNUAL, filed, end)
            for back in range(5):
                past = cohort - back
                if past < world.first_cohort:
                    continue
                report.add(year_end(past), FY, REVENUE, "summary", "JGAAP", "consolidated", Fact(ytd(revenue, past, 4), 12.0))
                annual_facts.add_value(old, annual_facts.REVENUE, year_end(past), "JGAAP", "consolidated", annual_facts.SUMMARY, ytd(revenue, past, 4))
                if back <= 1:
                    report.add(year_end(past), FY, REVENUE, "statement", "JGAAP", "consolidated", Fact(ytd(revenue, past, 4), 12.0))
                    report.add(year_end(past), FY, OPERATING_INCOME, "statement", "JGAAP", "consolidated", Fact(ytd(profit, past, 4), 12.0))
                    annual_facts.add_value(old, annual_facts.REVENUE, year_end(past), "JGAAP", "consolidated", annual_facts.STATEMENT,
                                           ytd(revenue, past, 4))
                    annual_facts.add_value(old, annual_facts.OPERATING_INCOME, year_end(past), "JGAAP", "consolidated", annual_facts.STATEMENT,
                                           ytd(profit, past, 4))
            documents.append(report)
            annual.append(old)
    truth = {"revenue": revenue, "profit": profit, "shared": shared, "sector": sector, "month": month, "scale": scale,
             "carry": [world.news_sd ** 2 + world.year_sd ** 2, world.quarter_sd ** 2]}
    return Panel(documents, sectors, synthetic=True), annual_facts.Facts(annual, sectors, synthetic=True), truth
