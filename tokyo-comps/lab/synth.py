"""A made-up panel with a known truth, in the shape of the real one.

Used by the lab's own tests and by its smoke run: the methods have to find parameters that were
put in, the backtest has to refuse to see planted future values, and the study command has to
run end to end without any real company. Every code starts with "0" (no listed company's
does), and every panel made here says `synthetic = True`; nothing computed from it is a
finding about a real company.

The world (per company i in sector s, fiscal year t):

    growth  g[i,t] = level_g[i] + phi_g (g[i,t-1] - level_g[i]) + year_g[t] + news
    margin  m[i,t] = level_m[i] + phi_m (m[i,t-1] - level_m[i]) + year_m[t] + news
    level[i] ~ N(sector level, tau^2),  year[t] ~ N(0, kappa^2),  news ~ N(0, sigma^2)

and the filings: one annual report a year, about three months after the year end, holding a
five-year revenue table and two years of statements. Reports restate: with some probability a
report rescales its prior years (a sold business), so the same year reads differently in two
documents while growth inside each document stays the business's own. Some companies move to
IFRS, Japanese-GAAP revenue steps at the 2021 rule, some file an amendment, some list late, one
sector reports no operating income.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

import numpy as np

from .facts import AMENDMENT, ANNUAL, OPERATING_INCOME, REVENUE, STATEMENT, SUMMARY, Document, Facts, Value, add_value


@dataclass(frozen=True)
class World:
    companies: int = 60
    sectors: int = 6
    first_cohort: int = 2012        # first fiscal year in any table
    last_cohort: int = 2025         # last fiscal year reported
    first_report: int = 2016        # first cohort whose own report is in the panel (EDINET serves about ten years)
    phi_g: float = 0.2
    tau_g: float = 0.02
    kappa_g: float = 0.05
    sigma_g: float = 0.07
    phi_m: float = 0.8
    tau_m: float = 0.04
    kappa_m: float = 0.008
    sigma_m: float = 0.015
    restate: float = 0.15           # chance that a report rescales its prior years
    ifrs: float = 0.2               # share of companies that move to IFRS at some year
    late: float = 0.1               # share that list late
    amend: float = 0.05             # chance of an amendment a few weeks after a report
    filing_days: int = 15           # reports arrive 80 to 80 + this many days after the year end
    asbj29_step: float = -0.08      # log step in Japanese-GAAP revenue at the 2021 rule
    no_margin_sector: bool = True   # the last sector reports no operating income


def make(world: World = World(), seed: int = 1) -> tuple[Facts, dict[str, np.ndarray]]:
    """-> the panel, and the truth it was drawn from (levels, shocks) for tests that check recovery."""
    rng = np.random.default_rng(seed)
    n, years = world.companies, world.last_cohort - world.first_cohort + 1
    sector = np.arange(n) % world.sectors
    sector_g = rng.normal(0.03, 0.02, world.sectors)
    sector_m = rng.normal(0.08, 0.04, world.sectors)
    level_g = sector_g[sector] + rng.normal(0, world.tau_g, n)
    level_m = sector_m[sector] + rng.normal(0, world.tau_m, n)
    year_g = rng.normal(0, world.kappa_g, years)
    year_m = rng.normal(0, world.kappa_m, years)
    g = np.empty((n, years))
    m = np.empty((n, years))
    g[:, 0] = level_g + rng.normal(0, world.sigma_g / np.sqrt(1 - world.phi_g ** 2), n)
    m[:, 0] = level_m + rng.normal(0, world.sigma_m / np.sqrt(1 - world.phi_m ** 2), n)
    for t in range(1, years):
        g[:, t] = level_g + world.phi_g * (g[:, t - 1] - level_g) + year_g[t] + rng.normal(0, world.sigma_g, n)
        m[:, t] = level_m + world.phi_m * (m[:, t - 1] - level_m) + year_m[t] + rng.normal(0, world.sigma_m, n)
    log_revenue = np.log(rng.lognormal(np.log(5e11), 1.0, n))[:, None] + np.cumsum(g, axis=1)

    month = rng.choice([3, 3, 3, 3, 2, 8, 12], n)
    ifrs_from = np.where(rng.random(n) < world.ifrs, rng.integers(world.first_report + 1, world.last_cohort, n), 9999)
    listed_from = np.where(rng.random(n) < world.late, rng.integers(world.first_report + 1, world.last_cohort - 3, n),
                           world.first_report)
    documents: list[Document] = []
    sectors = {}
    for i in range(n):
        code = f"0{i + 101:03d}"
        sectors[code] = f"synthetic-{sector[i]}"

        def year_end(cohort: int) -> dt.date:
            year = cohort + 1 if month[i] <= 3 else cohort
            following = dt.date(year + (month[i] == 12), month[i] % 12 + 1, 1)
            return following - dt.timedelta(days=1)

        def revenue(cohort: int, standard: str) -> float:
            value = log_revenue[i, cohort - world.first_cohort]
            if standard == "JGAAP" and year_end(cohort - 1) + dt.timedelta(days=1) >= dt.date(2021, 4, 1):
                value += world.asbj29_step
            return float(np.exp(value))

        for cohort in range(int(listed_from[i]), world.last_cohort + 1):
            standard = "IFRS" if cohort >= ifrs_from[i] else "JGAAP"
            filed = year_end(cohort) + dt.timedelta(days=int(80 + rng.integers(0, world.filing_days)))
            rescale = float(np.exp(rng.normal(-0.05, 0.05))) if rng.random() < world.restate else 1.0
            document = Document(f"S{i:03d}{cohort}", code, ANNUAL, filed, year_end(cohort))
            for back in range(5):
                past = cohort - back
                if past < world.first_cohort:
                    continue
                # A first IFRS report gives the year before under IFRS too; older years stay Japanese GAAP.
                basis = standard if back <= 1 or past >= ifrs_from[i] else "JGAAP"
                scale = rescale if back else 1.0
                add_value(document, REVENUE, year_end(past), basis, "consolidated", SUMMARY, revenue(past, basis) * scale)
                if back <= 1:
                    add_value(document, REVENUE, year_end(past), basis, "consolidated", STATEMENT, revenue(past, basis) * scale)
                    if not (world.no_margin_sector and sector[i] == world.sectors - 1):
                        add_value(document, OPERATING_INCOME, year_end(past), basis, "consolidated", STATEMENT,
                                  revenue(past, basis) * scale * float(m[i, past - world.first_cohort]))
            documents.append(document)
            if rng.random() < world.amend:
                amended = Document(f"S{i:03d}{cohort}A", code, AMENDMENT, filed + dt.timedelta(days=int(rng.integers(0, 40))),
                                   year_end(cohort), dict(document.values))
                for source in (SUMMARY, STATEMENT):
                    key = (REVENUE, year_end(cohort), standard, "consolidated", source)
                    amended.values[key] = Value(document.values[key].value * 1.01)
                documents.append(amended)
    truth = {"level_g": level_g, "level_m": level_m, "year_g": year_g, "year_m": year_m, "g": g, "m": m,
             "sector": sector, "month": month}
    return Facts(documents, sectors, synthetic=True), truth
