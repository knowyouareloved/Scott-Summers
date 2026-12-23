"""The fade model, and a sampler small enough to read in one sitting.

In words: a company's ROE (or margin, or growth) has a long-run level of its
own. Each year it is some distance away from that level, a fixed share of the
distance survives into the next year, and then news arrives, part of it common
to every company and part of it its own.

    x[i,t+1] - a[i]  =  phi * (x[i,t] - a[i])  +  lam[t+1]  +  eps[i,t+1]

    phi      persistence. 0: last year says nothing. 1: a random walk.
             The half-life of a good year is log(1/2) / log(phi) years.
    a[i]     long-run level. With five data points a company's own average is
             mostly luck, so it is shrunk towards its sector:
                 a[i] ~ N(m[sector], tau^2),   m[sector] ~ N(m, omega^2)
    lam[t]   the year everybody shares (yen, demand, a pandemic) ~ N(0, kappa^2)
    eps      the company's own news ~ N(0, sigma[i]^2), where the sigma[i]^2
             come from one inverse-gamma distribution. That gives a steady
             railway and a jumpy chip maker their own widths, and fat tails.

Why not simply regress this year on last year?
- One regression line for everybody mixes up "good companies stay good" (a[i])
  with "good years last" (phi) and finds too much persistence.
- A separate average per company does the opposite: the average already
  contains the year being explained, so persistence comes out too low, by about
  (1 + phi) / T (Nickell 1981). With T = 5 that destroys the answer.
simulate.py shows both. Estimating the levels and phi together, with the levels
partly pooled, is the standard cure.

The first year needs care too: where did x[i,1] come from? If nothing unusual
happened it is a draw from the process's own long-run spread,
a[i] +/- sigma[i] / sqrt(1 - phi^2). But the first year here is the one after
the pandemic, so that spread is multiplied by a factor psi, estimated along with
the rest. Without it, an unusually spread-out first year passes for persistence
(simulate.py, "misfit").

How it is fitted: Gibbs sampling. Draw each unknown given all the others, over
and over; the visited values are the posterior distribution. Every step below
is a textbook one (a normal, an inverse gamma, or a one-dimensional grid).
Arrays have a leading axis R of independent problems, which hold either
several chains on one data set or hundreds of simulated data sets at once.

The baselines are the same model with switches, so they get the same fat tails
and the same common shocks and differ only in the idea being tested.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

PHI_RANGE = (-0.6, 0.98)               # flat prior on this range
_edges = np.linspace(*PHI_RANGE, 41)
PHI = (_edges[1:] + _edges[:-1]) / 2   # midpoints of 40 cells
PSI = np.exp(np.linspace(-1.75, 1.75, 57))
PSI_SD = 0.5                           # log(psi) ~ N(0, 0.5^2): 95% between 0.4 and 2.7
NU = np.array([3.0, 4.0, 6.0, 10.0, 20.0, 50.0])
RELATIVE = np.exp(np.linspace(math.log(0.02), math.log(5.0), 60))   # grid for scales, times the prior scale
# The typical sigma is known to about 7%, so its grid has to be finer: a coarse
# one widens its posterior (the calibration test in simulate.py caught that).
FINE = np.exp(np.linspace(math.log(0.02), math.log(5.0), 200))


@dataclass(frozen=True)
class Prior:
    """Weak priors, in the units of the variable. The scales are the sizes of
    half-normal priors: 'probably below about twice this'."""
    centre: float      # where a typical company sits
    centre_sd: float
    tau: float         # spread of companies inside a sector
    omega: float       # spread of sectors
    kappa: float       # a year's common shock
    sigma: float       # a company's own yearly news

    def scaled(self, **factors: float) -> "Prior":
        return Prior(**{**self.__dict__, **{k: getattr(self, k) * f for k, f in factors.items()}})


@dataclass
class Fit:
    """Posterior draws. First axis: kept draws; second: the R problems."""
    phi: np.ndarray        # (D, R)
    level: np.ndarray      # (D, R, N)  a[i]
    sector: np.ndarray     # (D, R, S)
    centre: np.ndarray     # (D, R)
    tau: np.ndarray        # (D, R)
    omega: np.ndarray      # (D, R)
    kappa: np.ndarray      # (D, R)
    sigma: np.ndarray      # (D, R, N)  sigma[i]
    scale: np.ndarray      # (D, R)     typical sigma
    nu: np.ndarray         # (D, R)
    psi: np.ndarray        # (D, R)     how unusual the first year's spread was
    last: np.ndarray       # (R, N)     latest observation


def _pick(logp: np.ndarray, u: Any) -> np.ndarray:
    """Index drawn from unnormalised log probabilities along the last axis."""
    p = np.exp(logp - logp.max(axis=-1, keepdims=True))
    c = np.cumsum(p, axis=-1)
    return np.minimum((c < u[..., None] * c[..., -1:]).sum(axis=-1), logp.shape[-1] - 1)


def _scale_draw(rng: np.random.Generator, ss: np.ndarray, n: np.ndarray, prior: np.ndarray) -> np.ndarray:
    """A spread given n centred values with sum of squares ss, prior half-normal."""
    grid = RELATIVE * prior[:, None]
    logp = (1 - n)[:, None] * np.log(grid) - ss[:, None] / (2 * grid**2) - grid**2 / (2 * prior[:, None]**2)
    k = _pick(logp, rng.random(len(ss)))
    step = math.log(RELATIVE[1] / RELATIVE[0])
    return np.take_along_axis(grid, k[:, None], 1)[:, 0] * np.exp(step * (rng.random(len(ss)) - 0.5))


def fit(x: np.ndarray, sector: np.ndarray, priors: list[Prior], rng: np.random.Generator, *,
        phi: float | None = None, levels: str = "company", draws: int = 1500, burn: int = 500,
        thin: int = 1) -> Fit:
    """Sample the model.

    x        (R, N, T), last column = latest year, NaN where there is no data.
             A company's data must be one unbroken run up to the last column.
    sector   (N,) integers 0..S-1
    priors   one per problem in R
    phi      None to estimate it, or a fixed value
    levels   "company" (partial pooling), "sector" (tau = 0), "zero" (a = 0)
    """
    R, N, T = x.shape
    S = int(sector.max()) + 1
    seen = ~np.isnan(x)
    if not seen[:, :, -1].all():
        raise ValueError("every company needs its latest year")
    if (np.diff(seen.astype(int), axis=2) < 0).any():
        raise ValueError("gap inside a company's run of years")
    first = seen.argmax(axis=2)                                    # (R, N) first observed column
    init = np.zeros_like(seen)
    np.put_along_axis(init, first[:, :, None], True, axis=2)       # is this the first year?
    move = seen & ~init                                            # is there a year before it?
    X = np.where(seen, x, 0.0)
    P = np.concatenate([np.zeros((R, N, 1)), X[:, :, :-1]], axis=2) * move   # last year's value
    n_obs = seen.sum(axis=2)
    used, starts = move.any(axis=1), init.any(axis=1)              # (R, T) columns with data
    onehot = np.eye(S)[sector]                                     # (N, S)
    n_sector = onehot.sum(axis=0)

    pr = {k: np.array([getattr(p, k) for p in priors]) for k in Prior.__dataclass_fields__}
    if len(priors) != R:
        raise ValueError("one prior per problem")

    # starting values: anything reasonable, the burn-in forgets them
    f = np.full(R, 0.5 if phi is None else phi)
    m = pr["centre"].copy()
    ms = np.repeat(m[:, None], S, 1)
    a = np.zeros((R, N)) if levels == "zero" else np.repeat(m[:, None], N, 1)
    tau, omega, kappa, s = pr["tau"].copy(), pr["omega"].copy(), pr["kappa"].copy(), pr["sigma"].copy()
    nu = np.full(R, 6.0)
    var = np.repeat(s[:, None] ** 2, N, 1)
    lam, start = np.zeros((R, T)), np.zeros((R, T))
    psi = np.ones(R)                       # stays 1 when phi is fixed: the baselines have no such notion

    keep: dict[str, list[np.ndarray]] = {k: [] for k in
                                         ("phi", "level", "sector", "centre", "tau", "omega", "kappa",
                                          "sigma", "scale", "nu", "psi")}
    for it in range(burn + draws * thin):
        # -- phi and the levels a[i], as one block ---------------------------
        # For a given phi each company is a small regression with known
        # variance, so a[i] can be integrated out and phi drawn on a grid.
        x0 = ((X - start[:, None, :]) * init).sum(axis=2)          # first year minus its common part
        d = (X - lam[:, None, :]) * move
        Sd, Sp = d.sum(2), P.sum(2)
        Sdd, Sdp, Spp = (d * d).sum(2), (d * P).sum(2), (P * P).sum(2)
        n_move = n_obs - 1
        if phi is None:
            g, q = PHI, (1 - PHI**2) / psi[:, None, None] ** 2      # q = 1 / (spread of the first year)^2
            A = q + n_move[..., None] * (1 - g) ** 2                                       # (R, N, G)
            B = q * x0[..., None] + (1 - g) * (Sd[..., None] - g * Sp[..., None])
            C = q * x0[..., None] ** 2 + Sdd[..., None] - 2 * g * Sdp[..., None] + g**2 * Spp[..., None]
            v = var[..., None]
            if levels == "company":
                mu, t2 = ms[:, sector][..., None], tau[:, None, None] ** 2
                prec = A / v + 1 / t2
                ll = -0.5 * (np.log(prec * t2) + C / v + mu**2 / t2 - (B / v + mu / t2) ** 2 / prec)
            else:
                mu = a[..., None]
                ll = -0.5 * (C - 2 * mu * B + mu**2 * A) / v
            logp = (ll + 0.5 * np.log(q)).sum(axis=1)
            q = q[:, 0]
            # the common part of the first year depends on phi as well
            logp += (0.5 * np.log(q) * starts.sum(1)[:, None]
                     - 0.5 * q * ((start**2 * starts).sum(1) / kappa**2)[:, None])
            f = PHI[_pick(logp, rng.random(R))] + (PHI[1] - PHI[0]) * (rng.random(R) - 0.5)
        q = (1 - f**2) / psi**2
        A = q[:, None] + n_move * ((1 - f) ** 2)[:, None]
        B = q[:, None] * x0 + (1 - f)[:, None] * (Sd - f[:, None] * Sp)
        if levels == "company":
            prec = A / var + 1 / tau[:, None] ** 2
            a = (B / var + ms[:, sector] / tau[:, None] ** 2) / prec + rng.standard_normal((R, N)) / np.sqrt(prec)

        # -- where sectors and companies sit ---------------------------------
        if levels != "zero":
            if levels == "company":
                w, target = np.repeat(1 / tau[:, None] ** 2, N, 1), a / tau[:, None] ** 2
            else:
                w, target = A / var, B / var
            prec = w @ onehot + 1 / omega[:, None] ** 2
            ms = ((target @ onehot + (m / omega**2)[:, None]) / prec
                  + rng.standard_normal((R, S)) / np.sqrt(prec))
            prec_m = S / omega**2 + 1 / pr["centre_sd"] ** 2
            m = ((ms.sum(1) / omega**2 + pr["centre"] / pr["centre_sd"] ** 2) / prec_m
                 + rng.standard_normal(R) / np.sqrt(prec_m))
            # Spreads: once given the levels, once given the standardised
            # levels. Alternating the two stops the sampler from getting stuck
            # when a spread is close to zero (Yu & Meng 2011 call it interweaving).
            omega = _scale_draw(rng, ((ms - m[:, None]) ** 2).sum(1), np.full(R, S), pr["omega"])
            z = (ms - m[:, None]) / omega[:, None]
            prec = ((w @ onehot) * z**2).sum(1) + 1 / pr["omega"] ** 2
            omega = np.abs(((target @ onehot - (w @ onehot) * m[:, None]) * z).sum(1) / prec
                           + rng.standard_normal(R) / np.sqrt(prec))
            omega = np.maximum(omega, 1e-3 * pr["omega"])
            ms = m[:, None] + omega[:, None] * z
            if levels == "company":
                tau = _scale_draw(rng, ((a - ms[:, sector]) ** 2).sum(1), np.full(R, N), pr["tau"])
                z = (a - ms[:, sector]) / tau[:, None]
                prec = (z**2 * A / var).sum(1) + 1 / pr["tau"] ** 2
                draw = (z * (B - A * ms[:, sector]) / var).sum(1) / prec + rng.standard_normal(R) / np.sqrt(prec)
                # a negative draw means tau = |draw| with every z flipped
                tau, z = np.maximum(np.abs(draw), 1e-3 * pr["tau"]), z * np.where(draw < 0, -1, 1)[:, None]
                a = ms[:, sector] + tau[:, None] * z
            else:
                a = ms[:, sector]

        # -- the common part of each year ------------------------------------
        e0 = (X - a[..., None]) * init
        e1 = (X - a[..., None] - f[:, None, None] * (P - a[..., None])) * move
        w1, w0 = (move / var[..., None]).sum(1), (init / var[..., None]).sum(1)          # (R, T)
        r1, r0 = (e1 / var[..., None]).sum(1), (e0 / var[..., None]).sum(1)
        prec = w1 + 1 / kappa[:, None] ** 2
        lam = r1 / prec + rng.standard_normal((R, T)) / np.sqrt(prec)
        prec = q[:, None] * (w0 + 1 / kappa[:, None] ** 2)
        start = q[:, None] * r0 / prec + rng.standard_normal((R, T)) / np.sqrt(prec)
        ss = (lam**2 * used).sum(1) + q * (start**2 * starts).sum(1)
        kappa = _scale_draw(rng, ss, used.sum(1) + starts.sum(1), pr["kappa"])
        z1, z0 = lam / kappa[:, None], start * np.sqrt(q)[:, None] / kappa[:, None]
        prec = (z1**2 * w1 + z0**2 * w0).sum(1) + 1 / pr["kappa"] ** 2
        draw = ((z1 * r1 + z0 * np.sqrt(q)[:, None] * r0).sum(1) / prec + rng.standard_normal(R) / np.sqrt(prec))
        kappa = np.maximum(np.abs(draw), 1e-3 * pr["kappa"])
        sign = np.where(draw < 0, -1, 1)[:, None] * kappa[:, None]
        lam, start = z1 * sign, z0 * sign / np.sqrt(q)[:, None]

        # -- how unusual the first year was ----------------------------------
        if phi is None:
            ss = (((e0 - start[:, None, :]) * init) ** 2 / var[..., None]).sum((1, 2))
            ss = (1 - f**2) * (ss + (start**2 * starts).sum(1) / kappa**2)
            logp = (-(N + starts.sum(1))[:, None] * np.log(PSI) - ss[:, None] / (2 * PSI**2)
                    - np.log(PSI) ** 2 / (2 * PSI_SD**2))
            psi = PSI[_pick(logp, rng.random(R))] * np.exp(math.log(PSI[1] / PSI[0]) * (rng.random(R) - 0.5))
            q = (1 - f**2) / psi**2

        # -- how noisy each company is ---------------------------------------
        ssr = (q[:, None, None] * ((e0 - start[:, None, :]) * init) ** 2
               + ((e1 - lam[:, None, :]) * move) ** 2).sum(2)
        var = (nu[:, None] * s[:, None] ** 2 + ssr) / (2 * rng.standard_gamma((nu[:, None] + n_obs) / 2))
        inv, logs = (1 / var).sum(1), np.log(var).sum(1)
        sg = FINE * pr["sigma"][:, None]                                              # (R, G)
        half = NU / 2
        logp = (N * (half * np.log(half * sg[..., None] ** 2) - np.array([math.lgamma(h) for h in half]))
                - half * logs[:, None, None] - half * sg[..., None] ** 2 * inv[:, None, None]
                - sg[..., None] ** 2 / (2 * pr["sigma"][:, None, None] ** 2) + np.log(sg[..., None]))
        k = _pick(logp.reshape(R, -1), rng.random(R))
        nu = NU[k % len(NU)]
        s = np.take_along_axis(sg, (k // len(NU))[:, None], 1)[:, 0]
        s = s * np.exp(math.log(FINE[1] / FINE[0]) * (rng.random(R) - 0.5))

        if it >= burn and (it - burn) % thin == 0:
            for name, value in (("phi", f), ("level", a), ("sector", ms), ("centre", m), ("tau", tau),
                                ("omega", omega), ("kappa", kappa), ("sigma", np.sqrt(var)), ("scale", s),
                                ("nu", nu), ("psi", psi)):
                keep[name].append(value.copy())
    return Fit(**{k: np.array(v) for k, v in keep.items()}, last=X[:, :, -1])


def paths(fit_: Fit, horizon: int, rng: np.random.Generator) -> np.ndarray:
    """One simulated future per posterior draw: (D, R, N, horizon).

    All companies of a draw live through the same common shocks, so sums and
    comparisons across companies are right too. Uncertainty about phi, the
    levels and the spreads is included because every draw has its own."""
    D, R, N = fit_.level.shape
    out = np.empty((D, R, N, horizon))
    gap = fit_.last[None] - fit_.level
    for h in range(horizon):
        shock = fit_.kappa[..., None] * rng.standard_normal((D, R, 1))
        gap = fit_.phi[..., None] * gap + shock + fit_.sigma * rng.standard_normal((D, R, N))
        out[..., h] = fit_.level + gap
    return out


def rhat(draws: np.ndarray) -> float:
    """Gelman-Rubin statistic of (D, chains), each chain split in two: close to
    1 when all chains tell the same story."""
    D = draws.shape[0] // 2
    halves = np.concatenate([draws[:D], draws[D: 2 * D]], axis=1)
    within = halves.var(axis=0, ddof=1).mean()
    between = halves.mean(axis=0).var(ddof=1)
    return float(np.sqrt((D - 1) / D + between / within)) if within > 0 else 1.0
