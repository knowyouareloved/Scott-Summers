"""A second implementation of Spendscape's spending forecast, in Python.

Spendscape ships its forecast as JavaScript (src/engine/forecast.js, explained in its
docs/DESIGN.md, section 11). This module computes the same result from the same ledger,
written from that description and checked line by line against the code. It exists so that
two programs in two languages have to agree: ``oracle.py`` writes seeded ledgers with the
results computed here, and a test in Spendscape replays them through the shipped engine.

The method in two sentences. Spending is split into bills (a merchant that charged three
times in a row a month or a quarter apart, or twice a year apart, for about the same amount)
and everything else; a bill is added in the months its schedule says, at its latest amount,
and everything else at its median over the last six complete months. The range is how far
that same recipe missed when it was replayed on the ledger's own earlier months, measured on
square roots, separately below and above.

Deliberate differences from the JavaScript, none of which may change a result (the oracle
test is what proves that):

* The engine reads only the months its replay can reach and lists the charges only of
  merchants that pass a cheap pre-filter. Here every month is read and every merchant is
  examined: the reference is the rule, the engine is the rule made fast.
* The day the statement was made (``through``) is told to this program as one more row of amount
  zero on that day, which is the definition; the engine moves the end of its calendar instead.
* Results are plain dicts shaped like ``JSON.parse(JSON.stringify(result))``.

Money comes in as integer cents (spending is negative, as in the ledger) and goes out in
currency units rounded to cents the way JavaScript's Math.round does it.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Sequence

# The numbers the method is made of (FORECAST in forecast.js).
WINDOW = 6
BILL_CHARGES = 3
BILL_SPREAD = 1.25
YEARLY_SPREAD = 1.1
BILL_LOOKBACK = 24
GRACE_DAYS = 3
MIN_MONTHS = 4
MAX_LAG = 2
REPLAY_MONTHS = 24
PRIOR_SCALE = 0.1
PRIOR_WEIGHT = 3
MAX_HORIZON = 24
MIN_CHECKS = 5
UNLIKELY = 0.05
MAX_MISS = 3.0
MIN_ORIGIN = MIN_MONTHS - 2
CADENCE = {1: "monthly", 3: "quarterly", 12: "yearly"}


# ---------- calendar (proleptic Gregorian, days since 1970-01-01) ----------

def is_leap(year: int) -> bool:
    return (year % 4 == 0 and year % 100 != 0) or year % 400 == 0


def days_in_month(year: int, month: int) -> int:
    if month == 2:
        return 29 if is_leap(year) else 28
    return 30 if month in (4, 6, 9, 11) else 31


def days_from_civil(year: int, month: int, day: int) -> int:
    y = year - 1 if month <= 2 else year
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (month + (-3 if month > 2 else 9)) + 2) // 5 + day - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def civil_from_day(day_number: int) -> tuple[int, int, int]:
    z = day_number + 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    shifted = (5 * doy + 2) // 153
    day = doy - (153 * shifted + 2) // 5 + 1
    month = shifted + 3 if shifted < 10 else shifted - 9
    return yoe + era * 400 + (1 if month <= 2 else 0), month, day


def month_key(ordinal: int) -> str:
    return f"{ordinal // 12:04d}-{ordinal % 12 + 1:02d}"


def iso_day(day_number: int) -> str:
    year, month, day = civil_from_day(day_number)
    return f"{year:04d}-{month:02d}-{day:02d}"


# ---------- small numerics ----------

def js_round(x: float) -> float:
    """Math.round: to the nearest whole number, a half goes up (towards +infinity)."""
    low = math.floor(x)
    return float(low + 1 if x - low >= 0.5 else low)


def units(cents: float) -> float:
    return js_round(cents) / 100


def round4(value: float) -> float:
    return js_round(value * 1e4) / 1e4


def median(values: list[float]) -> float:
    n = len(values)
    if not n:
        return 0.0
    values = sorted(values)
    mid = n >> 1
    return values[mid] if n % 2 else (values[mid - 1] + values[mid]) / 2


def _cos_power_integral(power: int, up_to: float) -> float:
    """Simpson's rule, 64 steps, for the integral of cos(x)^power from 0 to up_to."""
    steps = 64
    width = up_to / steps
    total = 1 + math.cos(up_to) ** power
    for k in range(1, steps):
        total += (4 if k % 2 else 2) * math.cos(k * width) ** power
    return total * width / 3


def t_quantile(p: float, dof: int) -> float:
    """The p-quantile (p >= 0.5) of Student's t, the way the engine computes it.

    With t = sqrt(dof) tan(theta) the density is proportional to cos(theta)^(dof - 1), so the
    quantile is the theta at which the integral from 0 reaches (2p - 1) of the integral to a
    right angle. Newton's method from 0. tests/lab compare it with scipy's.
    """
    power = dof - 1
    target = (2 * p - 1) * _cos_power_integral(power, math.pi / 2)
    theta = 0.0
    for _ in range(100):
        step = (target - _cos_power_integral(power, theta)) / math.cos(theta) ** power
        theta += step
        if not step > 1e-13:
            break
    return math.sqrt(dof) * math.tan(min(theta, math.pi / 2 - 1e-6))


def chance_of_at_most(hits: int, n: int, level: float) -> float:
    """P(at most `hits` of `n` land inside) when each lands inside with probability `level`."""
    term = (1 - level) ** n
    total = 0.0
    for k in range(hits + 1):
        total += term
        term *= ((n - k) / (k + 1)) * (level / (1 - level))
    return total


def miss_of(actual: float, expected: float, typical: float) -> float:
    """(sqrt(actual) - sqrt(expected)) / sqrt(typical), held to +-3."""
    return max(-MAX_MISS, min(MAX_MISS, (math.sqrt(actual) - math.sqrt(expected)) / math.sqrt(typical)))


def range_around(expected: float, typical: float, misses: Sequence[float], level: float) -> tuple[float, float]:
    """The central `level` range of an amount still to come; the spread is measured per side."""
    below = PRIOR_WEIGHT * PRIOR_SCALE * PRIOR_SCALE
    above = below
    for miss in misses:
        if miss < 0:
            below += 2 * miss * miss
        else:
            above += 2 * miss * miss
    dof = PRIOR_WEIGHT + len(misses)
    reach = t_quantile((1 + level) / 2, dof) * math.sqrt(typical / dof)
    root = math.sqrt(expected)
    return max(0.0, root - reach * math.sqrt(below)) ** 2, (root + reach * math.sqrt(above)) ** 2


# ---------- the ledger ----------

@dataclass(frozen=True)
class Ledger:
    """Rows sorted by day. cents < 0 is spending. merchant[i] indexes `merchants`."""
    day: Sequence[int]
    cents: Sequence[int]
    merchant: Sequence[int]
    merchants: Sequence[str]

    def __post_init__(self) -> None:
        if not (len(self.day) == len(self.cents) == len(self.merchant)):
            raise ValueError("day, cents and merchant must have one entry per row")
        if any(b < a for a, b in zip(self.day, self.day[1:])):
            raise ValueError("the ledger must be sorted by day")


@dataclass
class Month:
    ordinal: int
    key: str
    start: int
    end: int
    day_zero: int
    first_day: int
    last_day: int
    length: int
    up_to: list[float] = field(default_factory=list)   # up_to[d]: spent on days 1..d, cents
    spend: float = 0.0


@dataclass
class Charges:
    month: list[int] = field(default_factory=list)
    day: list[int] = field(default_factory=list)
    cents: list[float] = field(default_factory=list)


@dataclass
class Bill:
    code: int
    period: int
    amount: float
    last_month: int
    usual_day: int
    stopped: bool


@dataclass
class View:
    """What is known at the end of one complete month."""
    i: int
    as_of: int
    first: int
    bills: list[Bill]
    stopped: list[Bill]
    taken: list[tuple[list[int], list[float]]]
    everyday: float = 0.0
    typical: float = 0.0


def outline_months(ledger: Ledger) -> list[Month]:
    months: list[Month] = []
    n = len(ledger.day)
    i = 0
    while i < n:
        year, month, first = civil_from_day(ledger.day[i])
        day_zero = ledger.day[i] - first
        length = days_in_month(year, month)
        j = i
        while j < n and ledger.day[j] <= day_zero + length:
            j += 1
        months.append(Month(year * 12 + month - 1, f"{year:04d}-{month:02d}", i, j, day_zero, first,
                            ledger.day[j - 1] - day_zero, length))
        i = j
    return months


def complete_months(months: list[Month]) -> list[Month]:
    """A month is complete in the middle of the ledger; at an edge or beside a hole only if its
    rows start in its first three days (and reach its last three)."""
    out = []
    for m, month in enumerate(months):
        follows = m > 0 and months[m - 1].ordinal == month.ordinal - 1
        followed = m < len(months) - 1 and months[m + 1].ordinal == month.ordinal + 1
        if (follows or month.first_day <= 3) and (followed or month.last_day >= month.length - 2):
            out.append(month)
    return out


def read_months(ledger: Ledger, months: list[Month]) -> dict[int, Charges]:
    """Fill every month's running totals and list every merchant's charges, oldest first."""
    charges: dict[int, Charges] = {}
    for month in months:
        up_to = [0.0] * 32
        for i in range(month.start, month.end):
            out = -ledger.cents[i]
            if not out > 0:
                continue
            day = ledger.day[i] - month.day_zero
            up_to[day] += out
            entry = charges.setdefault(ledger.merchant[i], Charges())
            entry.month.append(month.ordinal)
            entry.day.append(day)
            entry.cents.append(float(out))
        for d in range(1, 32):
            up_to[d] += up_to[d - 1]
        month.up_to = up_to
        month.spend = up_to[31]
    return charges


def count_up_to(values: Sequence[int], limit: int) -> int:
    lo, hi = 0, len(values)
    while lo < hi:
        mid = (lo + hi) >> 1
        if values[mid] <= limit:
            lo = mid + 1
        else:
            hi = mid
    return lo


def last_row_day(ledger: Ledger, month: Month, cut: int) -> int:
    """Day of the month of the last row (of any sign) of `month` on or before day `cut`; 0 if none."""
    last = 0
    for i in range(month.start, month.end):
        if ledger.day[i] <= month.day_zero + cut:
            last = ledger.day[i] - month.day_zero
        else:
            break
    return last


def bill_from(code: int, charges: Charges, as_of: int) -> Bill | None:
    """The bill a merchant's charges make as of the end of month `as_of`, or None."""
    n = count_up_to(charges.month, as_of)
    if n < 2:
        return None
    last_month = charges.month[n - 1]
    period = last_month - charges.month[n - 2]
    oldest = as_of - BILL_LOOKBACK
    if period == 12:
        first = n - 2
        if first > 0 and charges.month[first - 1] >= oldest and charges.month[first] - charges.month[first - 1] != 12:
            return None
    elif period in (1, 3):
        first = n - BILL_CHARGES
        for k in range(first, n - 2):
            if k < 0 or charges.month[k + 1] - charges.month[k] != period:
                return None
    else:
        return None
    if first < 0 or charges.month[first] < oldest:
        return None
    run = charges.cents[first:n]
    if max(run) > (YEARLY_SPREAD if period == 12 else BILL_SPREAD) * min(run):
        return None
    return Bill(code, period, charges.cents[n - 1], last_month, max(charges.day[first:n]),
                as_of >= last_month + period)


def due_in(bill: Bill, ordinal: int) -> bool:
    return ordinal > bill.last_month and (ordinal - bill.last_month) % bill.period == 0


# ---------- the forecast of a ledger as it ended at some point ----------

class Forecaster:
    def __init__(self, ledger: Ledger, history: list[Month], charges: dict[int, Charges], day_known: bool = False) -> None:
        self.ledger = ledger
        self.day_known = day_known
        self.history = history
        self.charges = charges
        self.index_of = {month.ordinal: i for i, month in enumerate(history)}
        self._views: dict[int, View] = {}
        self._missed: dict[tuple[str, int, int], float | None] = {}

    def view_at(self, i: int) -> View:
        view = self._views.get(i)
        if view is not None:
            return view
        history = self.history
        as_of = history[i].ordinal
        first = max(0, i - WINDOW + 1)
        window_start = history[first].ordinal
        bills: list[Bill] = []
        stopped: list[Bill] = []
        taken: list[tuple[list[int], list[float]]] = [([], []) for _ in range(i - first + 1)]
        for code, entry in self.charges.items():
            bill = bill_from(code, entry, as_of)
            if bill is None:
                continue
            if bill.stopped and bill.last_month < window_start:
                continue
            (stopped if bill.stopped else bills).append(bill)
            k = count_up_to(entry.month, as_of) - 1
            while k >= 0 and entry.month[k] >= window_start:
                slot = self.index_of.get(entry.month[k])
                if slot is not None:
                    taken[slot - first][0].append(entry.day[k])
                    taken[slot - first][1].append(entry.cents[k])
                k -= 1
        view = View(i, as_of, first, bills, stopped, taken)
        self._views[i] = view
        view.everyday = self.everything_else_after(view, 0)
        view.typical = view.everyday + sum(bill.amount for bill in bills if bill.period == 1)
        return view

    def everything_else_after(self, view: View, cut: int) -> float:
        rest = []
        for j in range(view.first, view.i + 1):
            up_to = self.history[j].up_to
            days, cents = view.taken[j - view.first]
            value = up_to[31] - up_to[cut]
            for day, amount in zip(days, cents):
                if day > cut:
                    value -= amount
            rest.append(value)
        return js_round(median(rest))

    def bills_due(self, view: View, ordinal: int) -> float:
        return sum(bill.amount for bill in view.bills if due_in(bill, ordinal))

    def still_to_come(self, view: View, target: Month, cut: int) -> dict[str, Any]:
        states: dict[int, str] = {}
        due = 0.0
        for bill in view.bills:
            if not due_in(bill, target.ordinal):
                continue
            entry = self.charges[bill.code]
            arrived = any(month == target.ordinal and day <= cut for month, day in zip(entry.month, entry.day))
            state = "arrived" if arrived else "due" if cut <= bill.usual_day + GRACE_DAYS else "missed"
            if state == "due":
                due += bill.amount
            states[bill.code] = state
        return {"spentSoFar": target.up_to[cut], "billsDue": due,
                "everydayRest": self.everything_else_after(view, cut), "states": states}

    def cut_station(self, u: int, cut: int) -> tuple[View, Month, int] | None:
        target = self.history[u]
        # An earlier month stands on the terms of today: on the calendar day when the statement's day
        # is known, otherwise on the day of its last row by then.
        day = cut if self.day_known else last_row_day(self.ledger, target, min(cut, target.length))
        if not day or day >= target.length - 2:
            return None
        if target.ordinal - self.history[u - 1].ordinal - 1 > MAX_LAG:
            return None
        view = self.view_at(u - 1)
        return (view, target, day) if view.typical > 0 else None

    def month_misses(self, i: int, lead: int) -> list[float]:
        misses = []
        for origin in range(max(MIN_ORIGIN, i - REPLAY_MONTHS), i):
            j = self.index_of.get(self.history[origin].ordinal + lead)
            if j is None or j > i:
                continue
            key = ("month", origin, lead)
            if key not in self._missed:
                view = self.view_at(origin)
                self._missed[key] = None if not view.typical > 0 else miss_of(
                    self.history[j].spend, view.everyday + self.bills_due(view, self.history[j].ordinal), view.typical)
            miss = self._missed[key]
            if miss is not None:
                misses.append(miss)
        return misses

    def cut_misses(self, i: int, cut: int) -> list[float]:
        misses = []
        for u in range(max(MIN_ORIGIN + 1, i + 1 - REPLAY_MONTHS), i + 1):
            station = self.cut_station(u, cut)
            if station is None:
                continue
            view, target, day = station
            key = ("cut", u, day)
            if key not in self._missed:
                guess = self.still_to_come(view, target, day)
                self._missed[key] = miss_of(target.spend - guess["spentSoFar"],
                                            guess["billsDue"] + guess["everydayRest"], view.typical)
            miss = self._missed[key]
            assert miss is not None
            misses.append(miss)
        return misses

    def forecast_at(self, i: int, target: Month | None, cut: int, first_ordinal: int, count: int,
                    level: float) -> tuple[View, list[dict[str, Any]], dict[str, Any] | None]:
        view = self.view_at(i)
        months = []
        for k in range(count):
            ordinal = first_ordinal + k
            lead = ordinal - view.as_of
            bills = self.bills_due(view, ordinal)
            point = bills + view.everyday
            lo, hi = range_around(point, view.typical, self.month_misses(i, lead), level)
            months.append({"ordinal": ordinal, "lead": lead, "point": point, "lo": lo, "hi": hi,
                           "bills": bills, "everyday": view.everyday})
        current = None
        if target is not None:
            guess = self.still_to_come(view, target, cut)
            expected = guess["billsDue"] + guess["everydayRest"]
            lo, hi = range_around(expected, view.typical, self.cut_misses(i, cut), level)
            current = {**guess, "point": guess["spentSoFar"] + expected,
                       "lo": guess["spentSoFar"] + lo, "hi": guess["spentSoFar"] + hi}
        return view, months, current


# ---------- the result ----------

def _score(folds: list[dict[str, Any]]) -> dict[str, Any]:
    errors, baseline, misses, baseline_misses = [], [], [], []
    inside = 0
    for fold in folds:
        if fold["inside"]:
            inside += 1
        misses.append(abs(fold["point"] - fold["actual"]))
        if "baseline" in fold:
            baseline_misses.append(abs(fold["baseline"] - fold["actual"]))
        if not fold["actual"] > 0:
            continue
        errors.append(abs(fold["point"] - fold["actual"]) / fold["actual"])
        if "baseline" in fold:
            baseline.append(abs(fold["baseline"] - fold["actual"]) / fold["actual"])
    summary: dict[str, Any] = {
        "n": len(folds), "inside": inside,
        "medianError": round4(median(errors)) if errors else None,
        "meanMiss": units(100 * _mean(misses)) if misses else None,
    }
    if baseline:
        summary["baselineMedianError"] = round4(median(baseline))
    if baseline_misses:
        summary["baselineMeanMiss"] = units(100 * _mean(baseline_misses))
    return summary


def _mean(values: list[float]) -> float:
    total = 0.0
    for value in values:        # left to right, as Array.prototype.reduce adds
        total += value
    return total / len(values)


def _verdict(about: str | None, summary: dict[str, Any] | None, level: float) -> dict[str, Any]:
    n = (summary or {}).get("n", 0)
    inside = (summary or {}).get("inside", 0)
    mean_miss = (summary or {}).get("meanMiss")
    holds = chance_of_at_most(inside, n, level) >= UNLIKELY if n >= MIN_CHECKS else None
    return {"about": about, "n": n, "inside": inside, "meanMiss": mean_miss, "holds": holds}


def _insufficient(as_of: str | None, reason: str, complete: int = 0) -> dict[str, Any]:
    return {
        "status": "insufficient", "reason": reason, "asOf": as_of, "currentMonth": None, "months": [],
        "backtest": {"completeMonths": complete, "requiredMonths": MIN_MONTHS, "firstLead": None, "monthsAhead": [],
                     "folds": [], "currentMonth": None, "verdict": _verdict(None, None, 0.8)},
    }


def _js_number(value: float) -> str:
    """String(value) for the plain numbers an option can be."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    return repr(value)


def _published(entry: dict[str, Any]) -> dict[str, float]:
    return {"point": units(entry["point"]), "lo": units(entry["lo"]), "hi": units(entry["hi"])}


def _utf16(text: str) -> bytes:
    return text.encode("utf-16-be", "surrogatepass")     # JavaScript compares strings by UTF-16 code unit


def forecast_spend(ledger: Ledger, horizon: int = 3, level: float = 0.8, through: int | None = None) -> dict[str, Any]:
    """forecastSpend(batch, { horizon, level, through }) of src/engine/forecast.js, as plain data."""
    n = len(ledger.day)
    if not n:
        return _insufficient(None, "There are no transactions to forecast from.")
    if through is not None:
        if isinstance(through, bool) or not isinstance(through, int) or through < ledger.day[n - 1]:
            return _insufficient(iso_day(ledger.day[n - 1]), "No forecast: the day the statement was made must be a day, "
                                                             "and not before its last row.")
        ledger = Ledger([*ledger.day, through], [*ledger.cents, 0], [*ledger.merchant, ledger.merchant[n - 1]], ledger.merchants)
        n += 1
    last_day_number = ledger.day[n - 1]
    as_of = iso_day(last_day_number)
    whole = isinstance(horizon, int) or (isinstance(horizon, float) and horizon.is_integer())
    if isinstance(horizon, bool) or not whole or horizon < 1 or horizon > MAX_HORIZON:
        return _insufficient(as_of, f"No forecast: the horizon must be a whole number of months from 1 to "
                                    f"{MAX_HORIZON}, and {_js_number(horizon)} was asked for.")
    if isinstance(level, bool) or not isinstance(level, (int, float)) or not 0 < level < 1:
        return _insufficient(as_of, "No forecast: the level of the range must be a number between 0 and 1 "
                                    f"(0.8 is 8 times in 10), and {_js_number(level)} was asked for.")
    horizon = int(horizon)
    year, month, day_of_month = civil_from_day(last_day_number)
    in_progress = day_of_month < days_in_month(year, month) - 2
    first_ahead = year * 12 + month

    months = outline_months(ledger)
    history = complete_months(months)
    count = len(history)
    last = count - 1
    if count < MIN_MONTHS:
        return _insufficient(as_of, f"A forecast needs {MIN_MONTHS} complete months of history, three to learn from "
                                    f"and one to check itself against. This ledger has {count}.", count)
    newest = history[last]
    first_lead = first_ahead - newest.ordinal
    lag = first_lead - (2 if in_progress else 1)
    if lag > MAX_LAG:
        return _insufficient(as_of, f"The last complete month is {newest.key}, and the {lag} months after it are "
                                    "missing or partial. A forecast from history that old would be a guess.", count)

    target = months[-1] if in_progress else None
    charges = read_months(ledger, months)
    forecaster = Forecaster(ledger, history, charges, through is not None)

    if not sum(entry.spend for entry in history[-WINDOW:]) > 0:
        return _insufficient(as_of, "There is no spending in the recent months of this ledger.", count)
    if not forecaster.view_at(last).typical > 0:
        return _insufficient(as_of, "Most recent months of this ledger have no spending, so there is no typical "
                                    "month to project.", count)

    view, now_months, now_current = forecaster.forecast_at(last, target, day_of_month, first_ahead, horizon, level)

    def within(actual: float, rng: dict[str, float]) -> bool:
        return rng["lo"] <= actual <= rng["hi"]

    # ---- replay: the forecast as it stood at the end of each earlier month ----
    max_lead = first_lead + horizon - 1
    folds: list[dict[str, Any]] = []
    for origin in range(max(MIN_ORIGIN, last - REPLAY_MONTHS), last):
        if not forecaster.view_at(origin).typical > 0:
            continue
        _, then_months, _ = forecaster.forecast_at(origin, None, 0, history[origin].ordinal + 1, max_lead, level)
        for entry in then_months:
            j = forecaster.index_of.get(entry["ordinal"])
            if j is None:
                continue
            rng = _published(entry)
            actual = units(history[j].spend)
            folds.append({"month": history[j].key, "madeAfter": history[origin].key, "lead": entry["lead"], **rng,
                          "baseline": units(history[origin].spend), "actual": actual, "inside": within(actual, rng)})
    months_ahead = [{"lead": lead, **_score([fold for fold in folds if fold["lead"] == lead])}
                    for lead in range(1, max_lead + 1)]

    # ---- the month in progress, and its replay ----
    current_month = None
    replay_current = None
    if target is not None:
        assert now_current is not None
        cut_folds = []
        for u in range(max(MIN_ORIGIN + 1, count - REPLAY_MONTHS), last + 1):
            station = forecaster.cut_station(u, day_of_month)
            if station is None:
                continue
            _, station_target, station_day = station
            _, _, then = forecaster.forecast_at(u - 1, station_target, station_day, 0, 0, level)
            assert then is not None
            rng = _published(then)
            actual = units(station_target.spend)
            cut_folds.append({"month": station_target.key, "day": station_day, "spentSoFar": units(then["spentSoFar"]),
                              **rng, "actual": actual, "inside": within(actual, rng)})
        current_month = {"month": target.key, "spentSoFar": units(now_current["spentSoFar"]),
                         **_published(now_current), "billsDue": units(now_current["billsDue"]),
                         "everydayRest": units(now_current["everydayRest"])}
        replay_current = {"day": day_of_month, **_score(cut_folds), "folds": cut_folds}

    def named(bill: Bill) -> dict[str, Any]:
        return {"merchant": ledger.merchants[bill.code], "cadence": CADENCE[bill.period], "amount": units(bill.amount)}

    def since(bill: Bill) -> dict[str, Any]:
        entry = charges[bill.code]
        if entry.month[-1] > view.as_of:
            return {"since": {"month": month_key(entry.month[-1]), "amount": units(entry.cents[-1])}}
        return {}

    def by_amount(row: dict[str, Any]) -> tuple[float, bytes]:
        return -row["amount"], _utf16(row["merchant"])

    states = now_current["states"] if now_current is not None else {}
    basis_bills = sorted(({**named(bill), "usualDay": bill.usual_day, "lastCharged": month_key(bill.last_month),
                           "due": [month_key(entry["ordinal"]) for entry in now_months if due_in(bill, entry["ordinal"])],
                           "state": states.get(bill.code), **since(bill)} for bill in view.bills), key=by_amount)
    basis_stopped = sorted(({**named(bill), "lastCharged": month_key(bill.last_month), **since(bill)}
                            for bill in view.stopped), key=by_amount)
    return {
        "status": "ok", "asOf": as_of, **({"dayKnown": True} if through is not None else {}), "level": level, "horizon": horizon,
        "currentMonth": current_month,
        "months": [{"month": month_key(entry["ordinal"]), **_published(entry), "bills": units(entry["bills"]),
                    "everyday": units(entry["everyday"])} for entry in now_months],
        "basis": {
            "months": [entry.key for entry in history[view.first:last + 1]],
            "everyday": units(view.everyday),
            "bills": basis_bills,
            "stopped": basis_stopped,
            "currentMonth": {"day": day_of_month} if target is not None else None,
        },
        "backtest": {
            "completeMonths": count, "requiredMonths": MIN_MONTHS, "firstLead": first_lead,
            "monthsAhead": months_ahead, "folds": folds, "currentMonth": replay_current,
            "verdict": (_verdict("currentMonth", replay_current, level) if target is not None
                        else _verdict("months", months_ahead[first_lead - 1], level)),
        },
    }
