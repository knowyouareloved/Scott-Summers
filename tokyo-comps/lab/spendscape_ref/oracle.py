"""Seeded ledgers and the forecast the Python reference makes of each: the file Spendscape's
shipped engine has to reproduce (tests/forecast-oracle.test.js there).

    python -m lab.spendscape_ref.oracle            # prints the file's sha256
    python -m lab.spendscape_ref.oracle --write PATH

The file (format "spendscape-forecast-oracle@1"):

    { format, generator,
      ledgers: { id: { merchants: [str], day: [int], cents: [int], merchant: [int] } },
      cases: [ { name, why, ledger: id, upTo: int | null, drop: [int],
                 calls: [ { opts: { horizon?, level?, through? }, expected } ] } ] }

In a ledger, `day` is days since 1970-01-01 and the rows are sorted by it; `cents` is negative
for spending; `merchant[i]` indexes `merchants`. A case forecasts the rows of its ledger whose
day is at most `upTo` (null: all of them), without the rows whose index is in `drop`: several
cases look at one household on different days. `through` is the day number of the day the
statement was made; without it the last row is the last thing known. `expected` is forecastSpend's whole result
after a JSON round trip. Every case names the branch of the method it is there for.

The ledgers come from Python's Mersenne Twister through random.Random(seed).random() only,
whose stream is fixed by the language, so the file is the same on every machine; a test pins
its hash. They are invented households: no real statement is in here.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
from typing import Any, Callable, Sequence

from .forecast import Ledger, civil_from_day, days_from_civil, days_in_month, forecast_spend

FORMAT = "spendscape-forecast-oracle@1"
Row = tuple[int, int, str]          # day number, cents (negative: spending), merchant


class Sim:
    """A household, month by month. Everything random comes from one seeded stream."""

    def __init__(self, seed: int, start: tuple[int, int] = (2023, 1), yen: bool = False) -> None:
        self.rand = random.Random(seed).random
        self.rows: list[Row] = []
        self.ordinal = start[0] * 12 + start[1] - 1
        self.scale = 150 if yen else 1          # yen ledgers: whole yen, so cents end in 00
        self.yen = yen

    def between(self, lo: float, hi: float) -> float:
        return lo + self.rand() * (hi - lo)

    def money(self, amount: float) -> int:
        """Currency units -> integer cents of spending (negative)."""
        if self.yen:
            return -int(round(amount * self.scale)) * 100
        return -int(round(amount * 100))

    def ym(self, k: int) -> tuple[int, int]:
        ordinal = self.ordinal + k
        return ordinal // 12, ordinal % 12 + 1

    def add(self, k: int, day: int, merchant: str, amount: float) -> None:
        year, month = self.ym(k)
        day = min(day, days_in_month(year, month))
        self.rows.append((days_from_civil(year, month, day), self.money(amount), merchant))

    def income(self, k: int, day: int, amount: float) -> None:
        year, month = self.ym(k)
        self.rows.append((days_from_civil(year, month, day), -self.money(amount), "PAYROLL"))

    def everyday(self, k: int, level: float, shops: list[str], per_day: float = 0.8) -> None:
        year, month = self.ym(k)
        for day in range(1, days_in_month(year, month) + 1):
            if self.rand() < per_day:
                shop = shops[int(self.rand() * len(shops))]
                self.add(k, day, shop, level * (0.3 + 1.4 * self.rand()) / (30 * per_day))

    def ledger(self) -> Ledger:
        rows = sorted(self.rows, key=lambda row: (row[0], row[2].encode("utf-16-be"), row[1]))
        names: list[str] = []
        index: dict[str, int] = {}
        for _, _, name in rows:
            if name not in index:
                index[name] = len(names)
                names.append(name)
        return Ledger([row[0] for row in rows], [row[1] for row in rows], [index[row[2]] for row in rows], names)


def cut(ledger: Ledger, up_to: int | None, drop: Sequence[int] = ()) -> Ledger:
    """The rows of `ledger` up to day `up_to`, without the rows whose index is in `drop`."""
    gone = set(drop)
    keep = [i for i, day in enumerate(ledger.day) if (up_to is None or day <= up_to) and i not in gone]
    return Ledger([ledger.day[i] for i in keep], [ledger.cents[i] for i in keep],
                  [ledger.merchant[i] for i in keep], ledger.merchants)


SHOPS = ["MERCADONA", "CARREFOUR", "LIDL", "STARBUCKS", "GLOVO", "AMAZON", "ZARA", "RENFE"]
SHOPS_JA = ["セブン-イレブン", "ファミリーマート", "ローソン", "イオン", "ユニクロ", "マツモトキヨシ", "すき家", "JR東日本"]


def household(seed: int, months: int, *, start: tuple[int, int] = (2023, 1), yen: bool = False,
              growth: float = 0.0, lumpy: float = 0.1, yearly: bool = True, quarterly: bool = True,
              rent_rise_at: int = -1, sub_stops_at: int = -1, per_day: float = 0.3) -> Sim:
    sim = Sim(seed, start, yen)
    shops = SHOPS_JA if yen else SHOPS
    rent = round(sim.between(600, 1400))
    level = sim.between(400, 1200)
    subs = [("NETFLIX", 15.99, 7), ("SPOTIFY", 10.99, 12), ("GYM", 29.99, 2)]
    yearly_month = int(sim.between(0, 12))
    for k in range(months):
        _, month = sim.ym(k)
        sim.add(k, 1 + int(sim.between(0, 3)), "家賃" if yen else "RENT", rent * (1.4 if 0 <= rent_rise_at <= k else 1))
        sim.income(k, 25, 2500)
        for j, (name, amount, day) in enumerate(subs):
            if j == 0 and 0 <= sub_stops_at <= k:
                continue
            sim.add(k, day, name, amount)
        sim.add(k, 5 + int(sim.between(0, 3)), "ELECTRIC", sim.between(50, 90))
        if yearly and month - 1 == yearly_month:
            sim.add(k, 10, "INSURANCE YEARLY", 480)
        if quarterly and k % 3 == 1:
            sim.add(k, 15, "COMMUNITY QUARTERLY", 120)
        sim.everyday(k, level * (1 + growth) ** k, shops, per_day)
        if sim.rand() < lumpy:
            sim.add(k, 1 + int(sim.between(0, 27)), "APPLE STORE", sim.between(300, 2500))
    return sim


def build() -> dict[str, Any]:
    ledgers: dict[str, Ledger] = {}
    cases: list[dict[str, Any]] = []

    def case(name: str, why: str, ledger_id: str, until: tuple[int, int, int] | None = None,
             drop: Callable[[int, str], bool] | None = None, calls: Sequence[dict[str, Any]] = ({"horizon": 1},)) -> None:
        """One month ahead unless a case asks for more: every further month repeats the folds."""
        base = ledgers[ledger_id]
        up_to = None if until is None else days_from_civil(*until)
        dropped = [] if drop is None else [i for i, day in enumerate(base.day)
                                           if (up_to is None or day <= up_to) and drop(day, base.merchants[base.merchant[i]])]
        ledger = cut(base, up_to, dropped)
        cases.append({"name": name, "why": why, "ledger": ledger_id, "upTo": up_to, "drop": dropped,
                      "calls": [{"opts": opts, "expected": forecast_spend(ledger, **opts)} for opts in calls]})

    ledgers["empty"] = Ledger([], [], [], [])
    case("empty", "no rows at all", "empty")

    ledgers["steady"] = household(101, 30).ledger()
    march = days_from_civil(2025, 3, 1)
    case("steady, month in progress", "the ordinary case: bills of all three cadences, a month in progress on the 14th",
         "steady", (2025, 6, 14), calls=({}, {"horizon": 1, "level": 0.95}))
    case("steady, ends on the last day", "no month in progress: the verdict is about the months ahead",
         "steady", (2025, 5, 31), calls=({},))
    case("steady, ends two days before the end", "the last three days count as a complete month", "steady", (2025, 4, 28))
    case("steady, ends three days before the end", "one day earlier the month is still in progress", "steady", (2025, 4, 27))
    case("steady, cut on the 1st", "a month in progress with almost nothing spent", "steady", (2025, 3, 1))
    case("steady, cut on the 4th, rent not yet in", "a bill due and not charged yet counts as still to come",
         "steady", (2025, 3, 4), drop=lambda day, name: name == "RENT" and day >= march)
    case("steady, rent missed", "a bill more than three days late is no longer expected this month",
         "steady", (2025, 3, 12), drop=lambda day, name: name == "RENT" and day >= march)
    case("options refused", "a horizon or a level that cannot be honoured is refused with a reason", "steady", (2024, 3, 14),
         calls=({"horizon": 0}, {"horizon": 25}, {"horizon": 1.5}, {"level": 0}, {"level": 1}))

    for months, until in ((3, (2023, 4, 10)), (4, (2023, 5, 10)), (5, (2023, 5, 31)), (6, (2023, 7, 20))):
        ledgers[f"short{months}"] = household(102 + months, 8).ledger()
        case(f"short ledger, {months} complete months", "three months refuse, four forecast; few misses, wide t",
             f"short{months}", until, calls=({}, {"horizon": 24, "level": 0.5}))

    ledgers["long"] = household(103, 84, start=(2019, 1), lumpy=0.15, per_day=0.2).ledger()
    case("seven years, month in progress", "longer than the replay reaches: the engine reads only part, the reference all",
         "long", (2025, 11, 9))
    case("seven years, complete", "the same without a month in progress", "long", (2025, 12, 31), calls=({"horizon": 6},))

    ledgers["growing"] = household(104, 28, growth=0.02).ledger()
    case("growing", "everyday spending rises 2% a month: misses above the forecast", "growing", (2025, 4, 18))
    ledgers["shrinking"] = household(105, 28, growth=-0.03).ledger()
    case("shrinking", "everyday spending falls 3% a month: misses below", "shrinking", (2025, 4, 30))
    ledgers["lumpy"] = household(106, 30, lumpy=0.7).ledger()
    case("lumpy", "a large one-off most months: the two sides of the range differ, misses reach the cap",
         "lumpy", (2025, 5, 22))
    ledgers["rent rise"] = household(107, 26, rent_rise_at=20).ledger()
    case("rent rises 40%", "a bill out of its spread stops being a bill until three charges agree again",
         "rent rise", (2025, 2, 11), calls=({"horizon": 2},))
    case("rent rose two months ago", "the month the rule waits", "rent rise", (2024, 10, 31))
    ledgers["stopped"] = household(108, 36, sub_stops_at=18).ledger()
    case("subscription stopped", "a bill that did not come when due is in no forecast and out of the medians",
         "stopped", (2024, 9, 30))
    case("subscription stopped long ago", "a stopped bill that has left the window is not listed any more",
         "stopped", (2025, 12, 20))

    ledgers["yen"] = household(109, 30, yen=True, start=(2024, 4)).ledger()
    case("Tokyo household in yen", "Japanese merchant names, whole yen", "yen", (2026, 8, 17), calls=({"level": 0.9},))

    ledgers["sparse"] = household(110, 30, per_day=0.12, lumpy=0.0).ledger()
    case("sparse rows, month in progress", "a replayed month in progress stands on the day of its last row",
         "sparse", (2025, 5, 16))

    ledgers["holes"] = household(111, 36).ledger()
    gone = {2024 * 12 + 2, 2024 * 12 + 3, 2025 * 12 + 0}
    case("holes in the history", "months missing in the middle: leads that land in a hole are skipped",
         "holes", (2025, 11, 30), drop=lambda day, name: _ordinal(day) in gone, calls=({"horizon": 4},))
    case("one month missing before today", "a lag of one month is tolerated",
         "holes", (2025, 12, 12), drop=lambda day, name: _ordinal(day) == 2025 * 12 + 10)
    case("two months missing before today", "and so is a lag of two",
         "holes", (2025, 12, 12), drop=lambda day, name: 2025 * 12 + 9 <= _ordinal(day) <= 2025 * 12 + 10)
    case("three months missing before today", "history that old is refused",
         "holes", (2025, 12, 12), drop=lambda day, name: 2025 * 12 + 8 <= _ordinal(day) <= 2025 * 12 + 10)
    case("first month starts on the 9th", "a first month whose rows start late is not complete",
         "holes", (2023, 9, 30), drop=lambda day, name: day < days_from_civil(2023, 1, 9))

    income_only = Sim(112)
    for k in range(8):
        income_only.income(k, 25, 2500)
    ledgers["income only"] = income_only.ledger()
    case("income only", "no spending in the recent months", "income only")

    idle = Sim(113)
    for k in range(14):
        idle.income(k, 27, 2000)
        if k % 3 == 0:
            idle.everyday(k, 900, SHOPS, 0.5)
    ledgers["idle"] = idle.ledger()
    case("most months empty", "a year where most months hold a salary and nothing else", "idle", (2024, 2, 29))
    stopped_spending = Sim(114)
    for k in range(12):
        stopped_spending.income(k, 27, 2000)
        if k < 5:
            stopped_spending.everyday(k, 700, SHOPS, 0.5)
    ledgers["spending stopped"] = stopped_spending.ledger()
    case("spending stopped", "the window is mostly empty: no typical month", "spending stopped")

    near = Sim(115)
    for k in range(12):
        near.income(k, 28, 2000)
        near.add(k, 3, "FURNITURE SHOP", 560 + 10 * (k % 2))
        if k in (4, 5, 9):
            near.add(k, 17, "FURNITURE SHOP", 565)
        if k in (2, 3):
            near.add(k, 11, "PAIR ONLY", 80)
        near.add(k, 20, "DRIFTER", 100 * 1.12 ** k)
        near.everyday(k, 500, SHOPS[:3], 0.3)
    ledgers["near-bills"] = near.ledger()
    case("near-bills", "two charges are not a bill, two in one month break a run, a price that drifts 12% a month "
                       "leaves the spread", "near-bills", calls=({"horizon": 2},))

    yearly = Sim(116, start=(2022, 1))
    for k in range(40):
        yearly.income(k, 28, 2000)
        yearly.everyday(k, 600, SHOPS[:4], 0.3)
        if k % 12 == 3:
            yearly.add(k, 9, "INSURANCE", 400 + 15 * (k // 12))
        if k % 12 == 6 or k == 30:
            yearly.add(k, 9, "CAR TAX", 150)
        if k % 12 == 8:
            yearly.add(k, 9, "CLUB FEE", 100 * 1.2 ** (k // 12))
    ledgers["yearly"] = yearly.ledger()
    case("yearly bills", "within 10% is a yearly bill; an extra charge in between, or a 20% rise, is not",
         "yearly", (2025, 2, 28), calls=({"horizon": 12},))
    case("yearly bill due this month", "a yearly bill in the month in progress, before it arrives", "yearly", (2025, 4, 6))
    case("yearly bill arrived", "and after", "yearly", (2025, 4, 12))

    grace = Sim(117)
    for k in range(10):
        grace.income(k, 28, 2000)
        grace.add(k, 5, "RENT", 900)
        grace.everyday(k, 500, SHOPS[:4], 0.9)
    ledgers["grace"] = grace.ledger()
    october = days_from_civil(2023, 10, 1)
    no_rent: Callable[[int, str], bool] = lambda day, name: name == "RENT" and day >= october
    case("bill three days late", "rent comes on the 5th; on the 8th it is still expected", "grace", (2023, 10, 8), drop=no_rent)
    case("bill four days late", "on the 9th it is not", "grace", (2023, 10, 9), drop=no_rent)

    windfall = Sim(118)
    for k in range(14):
        windfall.income(k, 28, 2000)
        windfall.everyday(k, 400, SHOPS[:4], 0.9)
        if k == 8:
            windfall.add(k, 12, "CAR DEALER", 18000)
    ledgers["windfall"] = windfall.ledger()
    case("a month forty times the usual", "a miss is held to three typical months on the square-root scale",
         "windfall", (2024, 2, 20), calls=({"horizon": 2},))

    # What the Upstream card hands to the forecast: one company's rows, every other row still in the calendar at
    # amount zero. Three "companies": a shop visited every month, one in two or three of the last six, one that stopped.
    masked = Sim(119)
    for k in range(16):
        masked.income(k, 27, 2000)
        masked.everyday(k, 0, SHOPS[:5], 0.5)                       # rows with amount zero: they only keep the months complete
        masked.add(k, 8, "CONVENIENCE", 20 + 3 * (k % 4))
        masked.add(k, 21, "CONVENIENCE", 12 + k % 5)
        if k % 2 == 0 or k == 13:
            masked.add(k, 14, "DRUGSTORE", 30 + 7 * (k % 3))
        if k < 9:
            masked.add(k, 3, "BOOKSHOP", 18)
    ledgers["one company"] = masked.ledger()
    for name in ("CONVENIENCE", "DRUGSTORE", "BOOKSHOP"):
        def other(day: int, merchant: str, name: str = name) -> bool:
            return merchant not in (name, "PAYROLL") and merchant not in SHOPS

        case(f"one company's rows: {name.lower()}", "most rows are zero; spending at one name only, every month, some months, or stopped",
             "one company", (2024, 5, 18), drop=other)

    # The day the statement was made is known (`through`). The same ledgers as above, so each case has a twin that
    # was not told: the two differ only by what the days without a row say.
    def told(*day: int, **opts: Any) -> dict[str, Any]:
        return {"through": days_from_civil(*day), **opts}

    case("told: made on the day of the last row", "nothing new about this month, but the earlier ones are replayed on the day itself",
         "steady", (2025, 6, 14), calls=(told(2025, 6, 14), told(2025, 6, 14, horizon=1, level=0.95)))
    case("told: made five days after the last row", "five quiet days are five days without spending", "sparse", (2025, 5, 11),
         calls=(told(2025, 5, 16),))
    case("told: replayed months without a row by that day", "on the 1st and the 2nd many earlier months had nothing yet",
         "sparse", (2025, 5, 2), calls=(told(2025, 5, 2),))
    case("told: made in the next month", "the last row's month is complete and the new month has nothing in it yet",
         "steady", (2025, 5, 27), calls=(told(2025, 6, 3),))
    case("told: the last row's month would not have been complete", "a last row on the 20th, and a statement of the 4th after it",
         "steady", (2025, 5, 20), calls=(told(2025, 6, 4),))
    case("told: made in the month's last three days", "no month in progress, as for a last row there", "steady", (2025, 4, 25),
         calls=(told(2025, 4, 28),))
    case("told: a whole month without a row", "a month without rows stays a month that was not exported", "steady", (2025, 3, 30),
         calls=(told(2025, 5, 12),))
    case("told: four months later", "history that old is refused, whoever says the day", "steady", (2025, 1, 30),
         calls=(told(2025, 6, 12),))
    case("told: rent four days late", "the day makes the bill late, where the last row did not", "grace", (2023, 10, 7), drop=no_rent,
         calls=(told(2023, 10, 9),))
    case("told: a day before the last row is refused", "it cannot be", "steady", (2025, 6, 14), calls=(told(2025, 6, 1),))
    case("told: seven years", "longer than the replay reaches", "long", (2025, 11, 7), calls=(told(2025, 11, 9),))
    case("told: one company's rows", "the Upstream card tells its forecasts the same day", "one company", (2024, 5, 18),
         drop=lambda day, merchant: merchant not in ("CONVENIENCE", "PAYROLL") and merchant not in SHOPS, calls=(told(2024, 5, 20),))

    return {"format": FORMAT, "generator": "tokyo-comps lab/spendscape_ref/oracle.py",
            "ledgers": {key: {"merchants": list(ledger.merchants), "day": list(ledger.day), "cents": list(ledger.cents),
                              "merchant": list(ledger.merchant)} for key, ledger in ledgers.items()},
            "cases": cases}


def _ordinal(day_number: int) -> int:
    year, month, _ = civil_from_day(day_number)
    return year * 12 + month - 1


def dumps(oracle: dict[str, Any]) -> str:
    """One case per line, so a change shows up as a readable diff."""
    def compact(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    head = {k: v for k, v in oracle.items() if k not in ("ledgers", "cases")}
    ledgers = ",\n".join(f"{compact(key)}:{compact(value)}" for key, value in oracle["ledgers"].items())
    cases = ",\n".join(compact(case) for case in oracle["cases"])
    return compact(head)[:-1] + ',"ledgers":{\n' + ledgers + '\n},"cases":[\n' + cases + "\n]}\n"


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--write", metavar="PATH", help="write the oracle file there")
    args = parser.parse_args(argv)
    text = dumps(build())
    if args.write:
        with open(args.write, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
    print(f"{sha256(text)}  {len(text.encode('utf-8'))} bytes  {len(build()['cases'])} cases")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
