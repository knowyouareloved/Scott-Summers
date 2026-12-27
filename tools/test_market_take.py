"""tools/market_take.py takes a good census and nothing else; the draft workflow keeps the rules of refresh.yml.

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
import land_check as lc  # noqa: E402
import market_take as mt  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
REPORT = "2020-06-25,S100ABCD,120,E00001,12340,株式会社例,2020-06-25 09:00,2019-04-01,2020-03-31,有価証券報告書,010,030000,,,0,0,0,1"
FILER = "E00001,sealed,12340,株式会社例,2020-06-25,2020-06-25,1,0,0,0,0,0"


class Take(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.put()

    def put(self, report: str = REPORT, filer: str = FILER, reports: int = 1, missing: int = 0) -> None:
        (self.dir / "reports.csv.gz").write_bytes(gzip.compress((",".join(mt.REPORTS) + "\n" + report + "\n").encode()))
        (self.dir / "filers.csv").write_text(",".join(mt.FILERS) + "\n" + filer + "\n", encoding="utf-8")
        (self.dir / "census.json").write_text(json.dumps({"schema": "tokyo-comps/market-census@1", "reports": reports, "companies": 1, "days_missing": missing}))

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

    def test_the_draft_keeps_every_rule_of_the_refresh(self) -> None:
        text = (ROOT / "tokyo-comps/market/census-workflow.draft.yml").read_text(encoding="utf-8")
        self.assertEqual(lc.refresh_rules("draft", text), [])

    def test_the_draft_is_not_in_use(self) -> None:
        self.assertFalse((ROOT / ".github/workflows/market.yml").exists())


if __name__ == "__main__":
    unittest.main()
