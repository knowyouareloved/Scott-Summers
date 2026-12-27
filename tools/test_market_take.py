"""tools/market_take.py takes a good census and nothing else. (The workflow that calls it: test_land_check.py.)

    python3 -m unittest tools/test_market_take.py        (standard library only)"""
from __future__ import annotations

import gzip
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import market_take as mt  # noqa: E402

REPORT = "2020-06-25,S100ABCD,120,E00001,12340,株式会社例,2020-06-25 09:00,2019-04-01,2020-03-31,有価証券報告書,010,030000,,,0,0,0,1"
FILER = f"E00001,{mt.group('E00001')},12340,株式会社例,2020-06-25,2020-06-25,1,0,0,0,0,0,"


class Take(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.put()

    def put(self, report: str = REPORT, filer: str = FILER, reports: int = 1, missing: int = 0, **more: object) -> None:
        (self.dir / "reports.csv.gz").write_bytes(gzip.compress((",".join(mt.REPORTS) + "\n" + report + "\n").encode()))
        (self.dir / "filers.csv").write_text(",".join(mt.FILERS) + "\n" + filer + "\n", encoding="utf-8")
        (self.dir / "census.json").write_text(json.dumps({
            **dict.fromkeys(mt.SAID, 0), "schema": "tokyo-comps/market-census@1", "reports": reports, "companies": 1, "days_missing": missing,
            "first_day": "2020-06-25", "last_day": "2020-06-26", "entries_by_type": {"120": 1, "none": 2}, "note": mt.NOTE,
            "reports_by_year": {"2020": {"annual": 1}}, "by_group": {mt.group("E00001"): {"annual": 1, "companies": 1}}, **more}))

    def test_a_good_census(self) -> None:
        self.assertEqual(set(mt.look(self.dir)), set(mt.LIMITS))

    def test_everything_else_is_left(self) -> None:
        for name, change in {
            "one file more": lambda: (self.dir / "x.py").write_text(""),
            "one file less": lambda: (self.dir / "filers.csv").unlink(),
            "a link": lambda: ((self.dir / "filers.csv").unlink(), os.symlink("/etc/hostname", self.dir / "filers.csv")),
            "a page": lambda: self.put(report=REPORT.replace("株式会社例", "<script>")),
            "another count": lambda: self.put(reports=2),
            "a census with holes": lambda: self.put(missing=4),
            "a word more in the counts": lambda: self.put(note2=1),
            "a figure among the counts": lambda: self.put(by_group={mt.group("E00001"): {"companies": 1, "sales": 5}}),
            "a sentence of its own": lambda: self.put(note="look here"),
            "a company moved to another group": lambda: self.put(filer=FILER.replace(mt.group("E00001"), "reader")),
            "another filer": lambda: self.put(filer=FILER.replace("E00001", "E00002")),
            "an odd document": lambda: self.put(report=REPORT.replace("S100ABCD", "../../x")),
            "a report twice": lambda: self.put(report=REPORT + "\n" + REPORT, reports=2),
            "a column more": lambda: self.put(report=REPORT + ",1"),
            "not packed": lambda: (self.dir / "reports.csv.gz").write_text("x"),
        }.items():
            with self.subTest(name):
                for p in self.dir.iterdir():
                    p.unlink()
                self.put()
                change()
                with self.assertRaises((ValueError, OSError)):
                    mt.look(self.dir)


if __name__ == "__main__":
    unittest.main()
