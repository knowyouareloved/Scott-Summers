"""What would have to be true for today's price? Residual income, read backwards.

Residual income says a share is worth its book value plus every future year's
profit beyond what shareholders require (Ohlson 1995). Per yen of book value,
with ROE on opening equity, cost of equity r and book value growing at g:

    P/B = 1 + sum over t of (ROE[t] - r) (1+g)^(t-1) / (1+r)^t

Let ROE fade as in model.py, ROE[t] = L + phi^t (ROE[0] - L). Both sums are
geometric series, so the whole thing is one line:

    P/B = (L - g) / (r - g)  +  phi (ROE[0] - L) / (1 + r - phi (1 + g))
          `-- long run ---'     `---- what is left of today's gap ----'

It is linear in L, so it can be turned round: given the P/B the shares trade
on, which long-run ROE L does the price require? That is the only direction
used here. The other direction, putting in our L and calling the result a
value, would dress up two guesses (r and g) as a price target.
"""
from __future__ import annotations


def _weights(phi: float, r: float, g: float) -> tuple[float, float]:
    if not r > g:
        raise ValueError("the cost of equity must be above the growth of book value")
    if not -1 < phi < 1:
        raise ValueError("phi must be between -1 and 1")
    return 1 / (r - g), phi / (1 + r - phi * (1 + g))


def opening_roe(closing_roe: float, g: float) -> float:
    """The site shows profit over year-end equity; the formula wants profit over
    equity at the start of the year, which is smaller by a factor (1 + g)."""
    return closing_roe * (1 + g)


def pb_of_fade(roe0: float, level: float, phi: float, r: float, g: float) -> float:
    long_run, gap = _weights(phi, r, g)
    return (level - g) * long_run + gap * (roe0 - level)


def required_level(pb: float, roe0: float, phi: float, r: float, g: float) -> float:
    """The long-run ROE at which pb_of_fade gives back the traded P/B."""
    long_run, gap = _weights(phi, r, g)
    return (pb + g * long_run - gap * roe0) / (long_run - gap)


def required_phi(pb: float, roe0: float, level: float, r: float, g: float) -> float | None:
    """The persistence of today's ROE gap that the price requires if the long
    run is `level`; None when no phi in [0, 1) can explain the price."""
    long_run, _ = _weights(0.0, r, g)
    rest = pb - (level - g) * long_run
    if roe0 == level:
        return None
    denominator = roe0 - level + rest * (1 + g)
    phi = rest * (1 + r) / denominator if denominator else -1.0
    return phi if 0 <= phi < 1 else None


def pb_by_adding_up(roe0: float, level: float, phi: float, r: float, g: float, years: int = 4000) -> float:
    """The definition, summed year by year. Only here to check the formula."""
    total, book, discount, roe = 1.0, 1.0, 1.0, roe0
    for _ in range(years):
        roe = level + phi * (roe - level)
        discount *= 1 + r
        total += (roe - r) * book / discount
        book *= 1 + g
    return total


def reading(pb: float, roe_now: float, phi: float, r: float, g: float) -> float:
    """What the site prints: both the ROE going in and the one coming out are
    profit over year-end equity, so they can be compared."""
    return required_level(pb, opening_roe(roe_now, g), phi, r, g) / (1 + g)
