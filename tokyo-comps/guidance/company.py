"""A company's own number beside a model's distribution. Written and tested on INVENTED companies: no real number has been read here.

Everything is measured in the model's own terms. For one company-year let m be the model's middle and s its scale (its 80% range
over the 80% range of a standard normal); then

    y = (outcome - m) / s         how far the model was off
    x = (company's number - m) / s    how far the company disagrees with the model

`half_and_half` moves the model's distribution half of the way to the company's number and keeps its width. Nothing is fitted,
so it can be used in the first year. `fit` learns from finished years in which the company's number is known:

    y = w[k] x + a[company] + u[year] + e,    e ~ sigma Student-t(5),   k = revised on the day / standing from before
    a[company] ~ N(mu, ta^2),  u[year] ~ N(0, tu^2)

w = 0 is the model alone, w = 1 the company as it is, a = - w x (the company's habitual error). The company's number is thus
one more noisy measurement with a habit of its own, pooled over companies. Without a finished year there is nothing to
fit and `fit` refuses: the disagreements x alone do not say who is right (guidance/README.md, section 5).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np

W_MEAN, W_SD = 0.5, 0.25                        # priors: both weights lean to equal shares
MU_SD = 0.5
SPREAD = 0.5                                    # half-Cauchy scale of ta and tu
NU = 5.0
NORMAL80 = 2.5631031310892007                   # width of a standard normal's 80% range


@dataclass(frozen=True)
class Said:
    """What a company said. Only a point or a range is a number; everything else leaves the model alone."""
    kind: Literal["point", "range", "words", "none", "other_period", "withdrawn"]
    value: float | None = None
    low: float | None = None
    high: float | None = None

    def number(self) -> float | None:
        if self.kind == "point":
            if self.value is None:
                raise ValueError("a point without a value")
            return self.value
        if self.kind == "range":
            if self.low is None or self.high is None or self.high < self.low:
                raise ValueError("a range needs its two ends, in order")
            return (self.low + self.high) / 2
        return None


def half_and_half(margin: np.ndarray, number: float | None) -> np.ndarray:
    """The model's quantiles (an odd number of them, symmetric in level), moved half of the way to the company's number."""
    if number is None:
        return margin
    return margin + 0.5 * (number - margin[len(margin) // 2])


class NothingToLearn(ValueError):
    """No finished year in which both the company's number and the outcome are known."""


@dataclass(frozen=True)
class History:
    y: np.ndarray
    x: np.ndarray
    company: np.ndarray                         # integers from 0
    year: np.ndarray                            # integers from 0
    revised: np.ndarray                         # True: the number was new on that day


@dataclass(frozen=True)
class Learned:
    weights: np.ndarray                         # (draws, 2): standing, revised
    mu: np.ndarray
    ta: np.ndarray
    tu: np.ndarray
    sigma: np.ndarray
    a: np.ndarray                               # (draws, companies)

    def predictive(self, x: np.ndarray, company: np.ndarray, revised: np.ndarray, rng: np.random.Generator) -> np.ndarray:
        """(draws, cases) of y in one coming year: its shock is shared by all; a company never met (-1) comes from the population."""
        n = len(self.mu)
        met = company >= 0
        own = np.where(met, self.a[:, np.where(met, company, 0)], self.mu[:, None] + self.ta[:, None] * rng.normal(size=(n, len(x))))
        centre = np.where(revised, self.weights[:, 1:2], self.weights[:, 0:1]) * x + own + self.tu[:, None] * rng.normal(size=(n, 1))
        return centre + self.sigma[:, None] * rng.standard_t(NU, size=(n, len(x)))


def fit(history: History, rng: np.random.Generator, draws: int = 1000, warmup: int = 500) -> Learned:
    """Gibbs sampling: with the Student-t written as normals of unequal variance every step is a draw from a known distribution."""
    y, x, company, year = history.y, history.x, history.company, history.year
    if not len(y):
        raise NothingToLearn("no finished year with a company's number: use half_and_half, whose weight is fixed beforehand")
    companies, years, n = int(np.max(company)) + 1, int(np.max(year)) + 1, len(y)
    design = np.stack([np.where(history.revised, 0.0, x), np.where(history.revised, x, 0.0)], axis=1)
    w, mu, a, u = np.full(2, W_MEAN), 0.0, np.zeros(companies), np.zeros(years)
    va, vu, s2, qa, qu = 0.1, 0.1, 0.5, 1.0, 1.0
    out: list[tuple[np.ndarray, float, float, float, float, np.ndarray]] = []
    inverse_gamma = lambda shape, rate: rate / rng.gamma(shape)                                     # noqa: E731
    for step in range(warmup + draws):
        e = y - design @ w - a[company] - u[year]
        lam = rng.gamma((NU + 1) / 2, 1.0, size=n) / ((NU + e * e / s2) / 2)
        s2 = inverse_gamma(2 + n / 2, 0.5 + 0.5 * float(np.sum(lam * e * e)))
        p = lam / s2
        precision = design.T @ (p[:, None] * design) + np.eye(2) / W_SD ** 2
        root = np.linalg.cholesky(precision)
        middle = np.linalg.solve(precision, design.T @ (p * (y - a[company] - u[year])) + W_MEAN / W_SD ** 2)
        w = middle + np.linalg.solve(root.T, rng.normal(size=2))
        part = y - design @ w
        q = np.bincount(company, weights=p, minlength=companies) + 1 / va
        a = (np.bincount(company, weights=p * (part - u[year]), minlength=companies) + mu / va) / q + rng.normal(size=companies) / np.sqrt(q)
        q0 = companies / va + 1 / MU_SD ** 2
        mu = float(np.sum(a)) / va / q0 + float(rng.normal()) / float(np.sqrt(q0))
        q = np.bincount(year, weights=p, minlength=years) + 1 / vu
        u = np.bincount(year, weights=p * (part - a[company]), minlength=years) / q + rng.normal(size=years) / np.sqrt(q)
        # mu and the mean of u pull against each other: move both along the line the likelihood cannot see
        shift_q = companies / va + years / vu
        shift = (float(np.sum(u)) / vu - float(np.sum(a - mu)) / va) / shift_q + float(rng.normal()) / float(np.sqrt(shift_q))
        a, u = a + shift, u - shift
        va = inverse_gamma((companies + 1) / 2, 0.5 * float(np.sum((a - mu) ** 2)) + 1 / qa)
        qa = inverse_gamma(1.0, 1 / SPREAD ** 2 + 1 / va)
        vu = inverse_gamma((years + 1) / 2, 0.5 * float(np.sum(u ** 2)) + 1 / qu)
        qu = inverse_gamma(1.0, 1 / SPREAD ** 2 + 1 / vu)
        if step >= warmup:
            out.append((w, mu, va ** 0.5, vu ** 0.5, s2 ** 0.5, a))
    return Learned(np.array([o[0] for o in out]), *(np.array([o[k] for o in out]) for k in range(1, 6)))
