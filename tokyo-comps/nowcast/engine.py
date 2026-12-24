"""From what is known on a day to every entry's forecast of the full year.

A `Task` is one company-year at one information point, with everything a rule may use and
nothing else; a `Training` holds the completed company-years known that day. The entries are
functions of the two. None of them sees a panel, a date beyond the task's own, or a truth.

The two identities every in-year entry rests on (docs/NOWCAST.md), exact, in yen:

    revenue   FY = ytd + rest_prev * exp(r)                      r: log change of the rest of the year
    profit    FY = op_ytd + op_rest_prev + rest_prev * r_op      r_op: change of the rest's profit per
                                                                 unit of last year's revenue in the rest
    (rest_prev: last year's full year minus last year's year-to-date, last year's own documents)

Entries (target R: log of the year's revenue; O: operating profit / last year's revenue as known at the start):

    rw        no change: last year's figure
    start     the start-of-year forecast of round 1's shipped rule, held
    rest      r = 0: year-to-date plus last year's rest                          (the mechanical rule)
    carried   r = y: the change so far carries. Profit: year-to-date / last year's progress rate
    share     year-to-date / the company's own mean share of the year at this period
    carry     r = b y, b by sector, partially pooled (models.fit_carry)          (the confirmatory candidate)
    bayes     round 1's prior on the year's change updated with y (models.fit_bayes)
    sharepool revenue only: the share from a company level shrunk to its sector (models.fit_share)
    qreg      r on (1, y, |y|), one line per quantile (lab.qreg.quantile_line)

At the start point no in-year report exists: only `rw` and `start` are made there, and `bayes`
(which is then round 1's `pool` with its own range, the prior before any evidence).
A profit progress-rate rule applies only where every share it uses lies in PROGRESS_RATE_BETWEEN
and last year's profit is positive; otherwise it is the mechanical rule, under its own name, counted.
A fitted entry (`carry`, `bayes`, `sharepool`, `qreg`) makes NO forecast until it can be fitted: a
fall-back under its name would stay in its error pool and widen its ranges for good. A cell is scored
where the five baselines and `carry` all have a range; the exploratory entries are compared on the
scored cells where they exist, with their own counts.
"""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from typing import Sequence

import numpy as np
from scipy import stats

from lab import config as round1
from lab.qreg import quantile_line

from . import config, models
from .panel import Completed, Evidence
from .prior import Prior

START = "start"
IN_YEAR_AWARE = ("rest", "carried", "share", "carry", "bayes", "sharepool", "qreg")
ENTRIES = {"R": ("rw", "start", "rest", "carried", "share", "carry", "bayes", "sharepool", "qreg"),
           "O": ("rw", "start", "rest", "carried", "share", "carry", "bayes", "qreg")}
REQUIRED = ("rw", "start", "rest", "carried", "share", "carry")      # the baselines and the candidate: one scored set for all of them
REQUIRED_AT_START = ("rw", "start")                                  # before any report about the year only these two exist
NATIVE = ("carry", "bayes", "sharepool", "qreg")
_Z = stats.norm.ppf(models.LEVELS)


@dataclass(frozen=True)
class Task:
    day: dt.date
    code: str
    sector: str
    fy_end: dt.date                             # the fiscal year being forecast
    prev_end: dt.date
    point: str
    rev0: float | None                          # last year's revenue as known at the start point, under the source of this point's evidence
    scale: float | None                         # S: the same figure under one fixed order of sources, so every point of a company-year
                                                # divides profit by the same number (protocol, section 2)
    op_prev: float | None                       # last year's operating profit as known today
    rev_prev: float | None                      # last year's revenue as known today
    prior: Prior | None
    evidence: Evidence | None = None            # None at the start point
    shares: tuple[float, ...] = ()              # own past year-to-date shares of revenue at this period (years before this one)
    progress: tuple[float | None, ...] = ()     # own past progress rates of profit
    monotone: bool = True


@dataclass
class Training:
    """Completed company-years at one period, as known on one day."""
    rows: list[Completed]
    sector: list[str]
    priors: list[Prior | None]
    shares: dict[str, np.ndarray] = field(default_factory=dict)         # company -> logit of its past shares
    group: dict[str, str] = field(default_factory=dict)
    _fits: dict[str, object] = field(default_factory=dict)

    def signature(self) -> tuple[int, float, float, int, float]:
        ys = [c.evidence.y for c in self.rows]
        logits = float(sum(float(np.sum(v)) for v in self.shares.values()))
        return (len(self.rows), round(float(np.sum(ys)), 12) if ys else 0.0, round(sum(c.fy for c in self.rows), 3),
                sum(len(v) for v in self.shares.values()), round(logits, 12))

    def _pairs(self, target: str) -> tuple[np.ndarray, np.ndarray, list[int]]:
        keep = [k for k, c in enumerate(self.rows) if (c.r if target == "R" else c.r_op) is not None
                and (target == "R" or c.evidence.y_op is not None)]
        y = np.array([self.rows[k].evidence.y if target == "R" else self.rows[k].evidence.y_op for k in keep], dtype=float)
        r = np.array([self.rows[k].r if target == "R" else self.rows[k].r_op for k in keep], dtype=float)
        return y, r, keep

    def carry(self, target: str) -> models.CarryFit | None:
        key = "carry" + target
        if key not in self._fits:
            y, r, keep = self._pairs(target)
            self._fits[key] = models.fit_carry(y, r, [self.sector[k] for k in keep])
        return self._fits[key]                  # type: ignore[return-value]

    def bayes(self, target: str) -> models.BayesFit | None:
        key = "bayes" + target
        if key not in self._fits:
            y, r, keep = self._pairs(target)
            m0, s0, use = [], [], []
            for slot, k in enumerate(keep):
                centre = prior_of(self.priors[k], self.rows[k].evidence, target)
                if centre is not None:
                    m0.append(centre[0]), s0.append(centre[1]), use.append(slot)        # type: ignore[func-returns-value]
            self._fits[key] = models.fit_bayes(y[use], r[use], np.array(m0), np.array(s0)) if use else None
        return self._fits[key]                  # type: ignore[return-value]

    def share(self) -> models.ShareFit | None:
        if "share" not in self._fits:
            self._fits["share"] = models.fit_share(self.shares, self.group)
        return self._fits["share"]              # type: ignore[return-value]

    def qreg(self, target: str) -> np.ndarray | None:
        """(19, 3) coefficients of the quantile lines of r on (1, y, |y|), or None with too few rows."""
        key = "qreg" + target
        if key not in self._fits:
            y, r, _ = self._pairs(target)
            lines = None
            if len(y) >= config.QREG_MIN_ROWS:
                design = np.column_stack([np.ones(len(y)), y, np.abs(y)])
                try:
                    lines = np.stack([quantile_line(design, r, level) for level in round1.QUANTILES])
                except ValueError:
                    lines = None
            self._fits[key] = lines
        return self._fits[key]                  # type: ignore[return-value]


def prior_of(prior: Prior | None, e: Evidence, target: str) -> tuple[float, float] | None:
    """Round 1's start-of-year distribution of the year's change, on the scale of y and r -> (centre, sd)."""
    if prior is None:
        return None
    if target == "R":
        if prior.growth_pool is None or prior.growth_sd is None:
            return None
        return prior.growth_pool, prior.growth_sd
    if prior.profit_pool is None or prior.margin_sd is None or e.op_fy_prev is None:
        return None
    return prior.profit_pool - e.op_fy_prev / e.fy_prev, prior.margin_sd


@dataclass
class Made:
    """One entry's forecast for one task and target, on the target's scale."""
    point: float
    native: np.ndarray | None = None            # its own 19 quantiles, where the entry has a distribution
    fell_back: bool = False                     # the rule could not be applied and the mechanical rule stands in


def _revenue(e: Evidence, r: float | np.ndarray) -> float | np.ndarray:
    return np.log(e.ytd + e.rest_prev * np.exp(r))


def _profit(e: Evidence, r: float | np.ndarray, rev0: float) -> float | np.ndarray:
    assert e.op_ytd is not None and e.op_rest_prev is not None
    return (e.op_ytd + e.op_rest_prev + e.rest_prev * r) / rev0


def _in_band(share: float | None) -> bool:
    lo, hi = config.PROGRESS_RATE_BETWEEN
    return share is not None and lo <= share <= hi


def forecastable(task: Task, target: str) -> str | None:
    """None when the task can be forecast for the target, else the reason (counted in the paper)."""
    if task.rev0 is None or task.rev_prev is None or task.scale is None:
        return "no_base_year"
    if target == "O" and task.op_prev is None:
        return "no_operating_income"            # last year's annual report gives none: there is no "no change" to start from
    if task.point != START:
        if task.evidence is None:
            return "no_evidence"
        if target == "O" and (task.evidence.op_ytd is None or task.evidence.op_rest_prev is None):
            return "no_operating_income"
    return None


def forecast(task: Task, target: str, training: Training | None) -> dict[str, Made]:
    """Every entry's forecast. `training` is None at the start point."""
    prior, e = task.prior or Prior(task.day), task.evidence
    assert task.rev0 is not None and task.rev_prev is not None and task.scale is not None
    made: dict[str, Made] = {}
    # Where round 1 made no start-of-year forecast (fewer than three usable years), `start` is "no change" under its
    # own name, counted: the baseline never removes a cell (protocol, Part I-A, A11).
    if target == "R":
        made["rw"] = Made(math.log(task.rev_prev))
        made["start"] = Made(made["rw"].point, fell_back=True) if prior.growth is None else Made(math.log(task.rev0) + prior.growth)
    else:
        assert task.op_prev is not None
        made["rw"] = Made(task.op_prev / task.scale)
        made["start"] = Made(made["rw"].point, fell_back=True) if prior.profit is None else Made(prior.profit)
    if task.point == START or e is None or training is None:
        if target == "R" and prior.growth_pool is not None:
            native = None if prior.growth_sd is None else math.log(task.rev0) + prior.growth_pool + prior.growth_sd * _Z
            made["bayes"] = Made(math.log(task.rev0) + prior.growth_pool, native)
        elif target == "O" and prior.profit_pool is not None:
            made["bayes"] = Made(prior.profit_pool)
        return made

    def level(r: float | np.ndarray) -> float | np.ndarray:
        return _revenue(e, r) if target == "R" else _profit(e, r, task.scale)      # type: ignore[arg-type]

    y = e.y if target == "R" else e.y_op
    assert y is not None
    mechanical = float(level(0.0))
    made["rest"] = Made(mechanical)
    if target == "R":
        made["carried"] = Made(float(level(y)))
        # with no past share of its own on file the rule is `carried` (last year's share from the comparative column)
        made["share"] = (Made(math.log(e.ytd / float(np.mean(task.shares)))) if len(task.shares) >= config.SHARE_MIN_YEARS
                         else Made(math.log(e.ytd / e.share), fell_back=True))
    else:
        assert e.op_ytd is not None
        ok = _in_band(e.op_progress_prev) and e.op_fy_prev is not None and e.op_fy_prev > 0
        made["carried"] = Made(e.op_ytd / e.op_progress_prev / task.scale) if ok and e.op_progress_prev else Made(mechanical, fell_back=True)
        rates = task.progress
        ok = len(rates) >= config.SHARE_MIN_YEARS and all(_in_band(rate) for rate in rates)
        made["share"] = (Made(e.op_ytd / float(np.mean([rate for rate in rates if rate is not None])) / task.scale) if ok
                         else Made(mechanical, fell_back=True))

    fit = training.carry(target)
    if fit is not None:                         # not fitted: no forecast under its name (a fall-back would sit in its error pool for good)
        made["carry"] = Made(float(level(fit.carry_of(task.sector) * y)), np.asarray(level(fit.quantiles(task.sector, y))))

    centre = prior_of(task.prior, e, target)
    bayes = training.bayes(target)
    if bayes is not None and centre is not None:
        made["bayes"] = Made(float(level(bayes.predict(y, *centre)[0])), np.asarray(level(bayes.quantiles(y, *centre))))

    lines = training.qreg(target)
    if lines is not None:
        native = np.sort(np.asarray(level(lines @ np.array([1.0, y, abs(y)]))))
        made["qreg"] = Made(float(native[len(native) // 2]), native)

    if target == "R":
        share = training.share()
        group = training.group.get(task.code)
        if share is not None and group is not None and group in share.means:
            own = np.array([models.logit(s) for s in task.shares])
            centre_z, scale, dof = share.predict(group, own)
            z = centre_z + scale * stats.t.ppf(models.LEVELS, dof)
            # log FY = log ytd + log(1 + exp(-z)) falls as the share rises: its q-quantile is the transform of z's (1 - q)-quantile
            native = math.log(e.ytd) + np.log1p(np.exp(-z[::-1]))
            made["sharepool"] = Made(math.log(e.ytd) + math.log1p(math.exp(-centre_z)), native)
    return made


def groups(sector: dict[str, str], counts: dict[str, int]) -> dict[str, str]:
    """Round 1's rule for a sector's statistics: a sector with too few companies or observations uses all companies."""
    members: dict[str, list[str]] = {}
    for code in counts:
        members.setdefault(sector.get(code, ""), []).append(code)
    out = {}
    for code in counts:
        own = members[sector.get(code, "")]
        enough = len(own) >= round1.SECTOR_MIN_COMPANIES and sum(counts[c] for c in own) >= round1.SECTOR_MIN_OBSERVATIONS
        out[code] = sector.get(code, "") if enough else models.ALL
    return out


def fitted(training: Training | None, target: str, sector: str) -> dict[str, float | None]:
    """The carry as fitted that day, for the fold table (the paper estimates it with an interval over years)."""
    fit = None if training is None else training.carry(target)
    if fit is None:
        return {"carry_b": None, "carry_b_sector": None, "carry_se": None, "carry_tau": None, "carry_n": None, "carry_winsorised": None}
    return {"carry_b": fit.b, "carry_b_sector": fit.carry_of(sector), "carry_se": fit.b_se, "carry_tau": fit.tau, "carry_n": float(fit.n),
            "carry_winsorised": float(fit.winsorised)}


def entries_of(target: str) -> Sequence[str]:
    return ENTRIES[target]
