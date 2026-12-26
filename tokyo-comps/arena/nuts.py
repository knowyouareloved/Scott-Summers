"""The No-U-Turn sampler, written out (Hoffman and Gelman 2014, with the multinomial draw and the
momentum-sum stopping rule of Betancourt 2017), and the two numbers that say whether to believe it.

A chain moves a point q through the posterior like a puck on a frictionless surface of height
-log p(q): give it a random push p, follow Hamilton's equations with the leapfrog rule, and take one of
the points passed, each in proportion to exp(-energy). The path is doubled, forwards or backwards at
random, until its two ends start to come back towards each other (the U-turn), so nobody has to choose
its length. The step size is tuned to a wanted acceptance rate (dual averaging) and the masses to
the posterior's variances (three growing windows) during the warm-up, then both are frozen.

A step on which the energy error exceeds DIVERGED is a divergence: the surface bends faster than the
step can follow, and the draws near there cannot be trusted. They are counted, never hidden.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Iterator

import numpy as np
from scipy import stats

LogDensity = Callable[[np.ndarray], tuple[float, np.ndarray]]      # q -> (log p(q) up to a constant, gradient, a new array)
# the same move in C (arena/hier.c), from the same random numbers: (q, gradient, log p, inverse masses, step, deepest, normals, coins)
FastMove = Callable[[np.ndarray, np.ndarray, float, np.ndarray, float, int, np.ndarray, np.ndarray],
                    tuple[np.ndarray, np.ndarray, float, float, int, bool]]
DIVERGED = 1000.0


def dot(a: np.ndarray, b: np.ndarray) -> float:
    """Not np.dot: a linear-algebra library's last digit depends on the processor, numpy's plain sum does not."""
    return float(np.sum(a * b))


@dataclass
class _State:
    q: np.ndarray
    p: np.ndarray
    lp: float
    grad: np.ndarray


@dataclass
class _Tree:
    left: _State
    right: _State
    momentum: np.ndarray                # sum of the momenta along the path
    chosen: _State
    log_weight: float                   # log of the summed exp(-energy) of its points
    going: bool                         # no U-turn and no divergence inside
    accept: float
    steps: int
    diverged: bool


@dataclass(frozen=True)
class Chain:
    draws: np.ndarray                   # (kept draws, dimension)
    lp: np.ndarray
    step: float
    mass_inverse: np.ndarray
    divergences: int                    # after the warm-up
    depth: np.ndarray
    accept: float


class Nuts:
    def __init__(self, density: LogDensity, rng: np.random.Generator, max_depth: int = 9, fast: "FastMove | None" = None) -> None:
        self.density, self.rng, self.max_depth, self.fast = density, rng, max_depth, fast
        self.coins: Iterator[float] = iter(())
        self.inverse = np.ones(0)
        self.step = 0.1

    def _leap(self, s: _State, direction: int) -> _State:
        e = direction * self.step
        p = s.p + 0.5 * e * s.grad
        q = s.q + e * self.inverse * p
        lp, grad = self.density(q)
        return _State(q, p + 0.5 * e * grad, lp, grad)

    def _energy(self, s: _State) -> float:
        value = 0.5 * dot(s.p * s.p, self.inverse) - s.lp
        return value if math.isfinite(value) else math.inf

    def _onward(self, first: np.ndarray, last: np.ndarray, momentum: np.ndarray) -> bool:
        flow = self.inverse * momentum
        return dot(first, flow) > 0 and dot(last, flow) > 0

    def _join(self, a: _Tree, b: _Tree, direction: int, biased: bool) -> _Tree:
        """Two neighbouring paths as one. `biased` prefers the newer half (the outer loop's rule)."""
        total = _add_logs(a.log_weight, b.log_weight)
        log_take = b.log_weight - (a.log_weight if biased else total)
        coin = next(self.coins)                     # taken whether it is needed or not, so the C version sees the same ones
        chosen = b.chosen if b.going and math.log(max(coin, 1e-300)) < log_take else a.chosen
        left, right = (a, b) if direction > 0 else (b, a)
        momentum = a.momentum + b.momentum
        going = (a.going and b.going and self._onward(left.left.p, right.right.p, momentum)
                 # the seam between the halves can turn while the ends do not (seen on nearly round targets)
                 and self._onward(left.left.p, right.left.p, left.momentum + right.left.p)
                 and self._onward(left.right.p, right.right.p, right.momentum + left.right.p))
        return _Tree(left.left, right.right, momentum, chosen, total, going, a.accept + b.accept, a.steps + b.steps, a.diverged or b.diverged)

    def _grow(self, start: _State, direction: int, depth: int, energy0: float) -> _Tree:
        if depth == 0:
            s = self._leap(start, direction)
            error = self._energy(s) - energy0
            diverged = not error < DIVERGED
            return _Tree(s, s, s.p, s, -error, not diverged, math.exp(min(0.0, -error)) if not diverged else 0.0, 1, diverged)
        first = self._grow(start, direction, depth - 1, energy0)
        if not first.going:
            return first
        second = self._grow(first.right if direction > 0 else first.left, direction, depth - 1, energy0)
        return self._join(first, second, direction, biased=False)

    def move(self, s: _State) -> tuple[_State, float, int, bool]:
        """One draw -> (new point, mean acceptance, depth, diverged)."""
        normals = self.rng.normal(size=len(s.q))
        self.coins = iter(coins := self.rng.random(2 ** self.max_depth + 2 * self.max_depth))
        if self.fast is not None:
            return self._fast_move(s, normals, coins)
        start = _State(s.q, normals / np.sqrt(self.inverse), s.lp, s.grad)
        energy0 = self._energy(start)
        path = _Tree(start, start, start.p, start, 0.0, True, 0.0, 0, False)
        depth = 0
        while path.going and depth < self.max_depth:
            direction = 1 if next(self.coins) < 0.5 else -1
            grown = self._grow(path.right if direction > 0 else path.left, direction, depth, energy0)
            path = self._join(path, grown, direction, biased=True)
            depth += 1
        return path.chosen, path.accept / max(path.steps, 1), depth, path.diverged

    def _fast_move(self, s: _State, normals: np.ndarray, coins: np.ndarray) -> tuple[_State, float, int, bool]:
        assert self.fast is not None
        q, grad, lp, accept, depth, diverged = self.fast(s.q, s.grad, s.lp, self.inverse, self.step, self.max_depth, normals, coins)
        return _State(q, normals, lp, grad), accept, depth, diverged

    def first_step(self, s: _State) -> None:
        """Double or halve the step until one leap is accepted about 8 times in 10."""
        self.step = 0.1
        start = _State(s.q, self.rng.normal(size=len(s.q)) / np.sqrt(self.inverse), s.lp, s.grad)
        energy0 = self._energy(start)
        up = energy0 - self._energy(self._leap(start, 1)) > math.log(0.8)
        for _ in range(40):
            self.step *= 2.0 if up else 0.5
            if (energy0 - self._energy(self._leap(start, 1)) > math.log(0.8)) != up:
                break


def _add_logs(a: float, b: float) -> float:
    hi, lo = (a, b) if a > b else (b, a)
    return hi if lo == -math.inf else hi + math.log1p(math.exp(lo - hi))


def windows(warmup: int) -> list[int]:
    """The ends of the windows after which the masses are estimated afresh: a short start, doubling windows, a short end."""
    start, end = max(15, warmup // 8), max(10, warmup // 10)
    ends, width, at = [], 25, start
    while at + 3 * width < warmup - end:
        at += width
        ends.append(at)
        width *= 2
    return ends + [warmup - end]


def sample(density: LogDensity, start: np.ndarray, warmup: int, draws: int, rng: np.random.Generator, target: float = 0.9,
           max_depth: int = 9, fast: FastMove | None = None) -> Chain:
    engine = Nuts(density, rng, max_depth, fast)
    engine.inverse = np.ones(len(start))
    lp, grad = density(np.array(start, dtype=float))
    if not math.isfinite(lp):
        raise ValueError("the chain starts where the density is not finite")
    state = _State(np.array(start, dtype=float), np.zeros(len(start)), lp, grad)
    engine.first_step(state)
    ends = windows(warmup)
    seen: list[np.ndarray] = []
    centre, gap, log_mean, count = math.log(10 * engine.step), 0.0, 0.0, 0
    kept, kept_lp, depths, divergences, accepted = np.empty((draws, len(start))), np.empty(draws), np.empty(draws, dtype=int), 0, 0.0
    for k in range(warmup + draws):
        state, accept, depth, diverged = engine.move(state)
        if k >= warmup:
            slot = k - warmup
            kept[slot], kept_lp[slot], depths[slot] = state.q, state.lp, depth
            divergences += diverged
            accepted += accept / draws
            continue
        # dual averaging (Nesterov): the step follows the running gap between the wanted and the seen acceptance
        count += 1
        accept = round(accept, 9)           # so that a last digit cannot send two versions of one chain apart
        gap += (target - accept - gap) / (count + 10)
        log_step = centre - math.sqrt(count) / 0.05 * gap
        eta = count ** -0.75
        log_mean = eta * log_step + (1 - eta) * log_mean
        engine.step = math.exp(log_step)
        if k + 1 > ends[0] - 25 or len(ends) == 1:
            seen.append(state.q)
        if k + 1 in ends:
            block = np.array(seen)
            n = len(block)
            variance = np.sum((block - np.mean(block, axis=0)) ** 2, axis=0) / max(n - 1, 1)
            engine.inverse = (n * variance + 5 * 1e-3) / (n + 5)            # shrunk towards a small value, as Stan does
            seen = []
            engine.first_step(state)
            centre, gap, log_mean, count = math.log(10 * engine.step), 0.0, 0.0, 0
        if k + 1 == warmup:
            engine.step = math.exp(log_mean)
    return Chain(kept, kept_lp, engine.step, engine.inverse, divergences, depths, accepted)


# ---------- whether to believe it (Vehtari, Gelman, Simpson, Carpenter and Buerkner 2021) ----------

def _split(x: np.ndarray) -> np.ndarray:
    half = x.shape[1] // 2
    return np.concatenate([x[:, :half], x[:, -half:]])


def _normal_scores(x: np.ndarray) -> np.ndarray:
    ranks = stats.rankdata(x, method="average").reshape(x.shape)
    return stats.norm.ppf((ranks - 0.375) / (x.size + 0.25))


def _rhat(x: np.ndarray) -> float:
    n = x.shape[1]
    within = float(np.mean(np.var(x, axis=1, ddof=1)))
    between = n * float(np.var(np.mean(x, axis=1), ddof=1))
    return math.sqrt(((n - 1) / n * within + between / n) / within) if within > 0 else math.inf


def rhat(x: np.ndarray) -> float:
    """(chains, draws) of one quantity -> the larger of the rank-normalised split R-hat of its level and of its spread."""
    split = _split(x)
    return max(_rhat(_normal_scores(split)), _rhat(_normal_scores(np.abs(split - np.median(split)))))


def ess(x: np.ndarray, normalised: bool = True) -> float:
    """Effective sample size: Geyer's initial monotone sequence on the split, rank-normalised chains (the "bulk" size)."""
    z = _normal_scores(_split(x)) if normalised else _split(x)
    chains, n = z.shape
    centred = z - z.mean(axis=1, keepdims=True)
    size = 2 ** math.ceil(math.log2(2 * n))
    spectrum = np.fft.rfft(centred, size, axis=1)
    covariance = np.fft.irfft(spectrum * np.conj(spectrum), size, axis=1)[:, :n] / n
    within = float(np.mean(covariance[:, 0]) * n / (n - 1))
    if not within > 0:
        return float("nan")
    total = within * (n - 1) / n + (float(np.var(z.mean(axis=1), ddof=1)) if chains > 1 else 0.0)
    rho = 1 - (within - covariance.mean(axis=0) * n / (n - 1)) / total
    tau, last = -1.0, math.inf
    for k in range(0, n - 1, 2):
        pair = float(rho[k] + rho[k + 1]) if k else 1.0 + float(rho[1])
        if pair < 0:
            break
        last = min(last, pair)
        tau += 2 * last
    return chains * n / max(tau, 1 / math.log10(chains * n))
