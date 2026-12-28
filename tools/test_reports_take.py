"""tools/reports_take.py takes a whole group and nothing else. (The workflow that calls it: test_land_check.py.)

    python3 -m unittest tools/test_reports_take.py        (standard library only)"""
from __future__ import annotations

import contextlib
import gzip
import hashlib
import io
import json
import os
import re
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import reports_take as rt  # noqa: E402
from market import release  # noqa: E402

TAG = "reports-reader-7"
E = {g: next(f"E{i:05d}" for i in range(1, 9999) if rt.group_of(f"E{i:05d}") == g) for g in rt.GROUPS}
LINE = "S100ABCD\tjppfs_cor:NetSales\tCurrentYearDuration\tJPY\t1000\n"


def made(root: Path, group: str = "reader", lines: str = LINE, **row: object) -> Path:
    """A hand-over of one report, and the census of the checkout it goes into."""
    census, parts, out = root / "tokyo-comps/data/market/census", root / "parts", root / "out"
    census.mkdir(parents=True)
    parts.mkdir()
    (census / "reports.csv.gz").write_bytes(gzip.compress(f"doc_id,edinet_code\nS100ABCD,{E[group]}\nS100ABCE,{E['reader' if group != 'reader' else 'workshop']}\n".encode()))
    report = {"doc_id": "S100ABCD", "edinet_code": E[group], "doc_type": "120", "listed_on": "2024-06-20", "standard": "IFRS", "status": "held", "zip_bytes": 9, "zip_sha256": "0" * 64, "lines": 1, "read": "yes", "checks": {"sales": "pass"}, "gives": ["revenue"], **row}
    packed = gzip.compress((rt.HEAD + "\n" + lines).encode())
    (parts / ("00001.sealed" if group == "sealed" else "00001.lines.gz")).write_bytes(rt.SEAL + packed if group == "sealed" else packed)
    (parts / "00001.ledger.json").write_text(json.dumps({"part": 1, "group": group, "file": "x", "bytes": 1, "sha256": "0" * 64, "labels": {}, "reports": [report]}))
    tag = f"reports-{group}-7"
    release.pack(parts, {str(report["doc_id"]): {**report, "part": 1}}, group, tag, out)
    gates = {"schema": "x", "group": group, "reader_sha256": "0" * 64, "hand_over": True, "holds": False,
             "checks": [{"name": "adds up", "bad": 1, "of": 9, "most": 0.005, "holds": False}]}
    if group == "reader":
        gates["sheet_sha256"] = "0" * 64
        (out / "read_by_hand.csv").write_text("no,doc_id,company\n1,S100ABCD,株式会社例\n", encoding="utf-8")
    (out / "quality.json").write_text(json.dumps(gates))
    return out


class Take(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def run_it(self, root: Path, out: Path, group: str = "reader", tag: str = "") -> tuple[int, str]:
        said = io.StringIO()
        with contextlib.redirect_stderr(said), contextlib.redirect_stdout(said):
            code = rt.main(["--apply", str(out), "--group", group, "--tag", tag or f"reports-{group}-7", "--root", str(root)])
        return code, said.getvalue()

    def test_a_whole_group_goes_in_and_says_what_does_not_hold(self) -> None:
        for group in rt.GROUPS:
            with self.subTest(group):
                root = self.root / group
                out = made(root, group)
                self.assertEqual(self.run_it(root, out, group)[0], 0)
                into = root / "tokyo-comps/data/market" / group
                self.assertEqual({p.name for p in into.iterdir()}, {*rt.SMALL, *(rt.SHEET if group == "reader" else {})})
                body = (out / "body.md").read_text(encoding="utf-8")
                self.assertIn("Not to be used yet", body)
                self.assertIn("| adds up | 1 | 9 | 0.5% | **fails** |", body)
                self.assertEqual("read_by_hand.csv" in body, group == "reader")

    def test_everything_else_is_left(self) -> None:
        def repack(out: Path, change) -> None:
            """The tar changed, and the manifest made to agree with it: a consistent forgery."""
            members = {}
            with tarfile.open(out / "reader-parts.tar") as t:
                for m in t:
                    members[m.name] = t.extractfile(m).read()
            change(members)
            with tarfile.open(out / "reader-parts.tar", "w") as t:
                for name, data in members.items():
                    info = tarfile.TarInfo(name)
                    info.size = len(data)
                    t.addfile(info, io.BytesIO(data))
            said = json.loads((out / "manifest.json").read_text())
            data = (out / "reader-parts.tar").read_bytes()
            said.update(bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), files={n: hashlib.sha256(d).hexdigest() for n, d in members.items()})
            (out / "manifest.json").write_text(json.dumps(said))

        def edit(name: str, change):
            def go(out: Path) -> None:
                said = json.loads((out / name).read_text())
                change(said)
                (out / name).write_text(json.dumps(said))
            return go
        lines = lambda text: lambda out: repack(out, lambda m: m.update({"00001.lines.gz": gzip.compress((rt.HEAD + "\n" + text).encode())}))
        cell = lambda text: lambda out: (out / "read_by_hand.csv").write_text(f"no,company\n1,{text}\n", encoding="utf-8")
        fake = "0123456789abcdef" * 2       # shaped like a key and none
        for name, (change, word) in {
            "one file more": (lambda out: (out / "x.py").write_text(""), "was handed"),
            "one file less": (lambda out: (out / "read_by_hand.csv").unlink(), "was handed"),
            "a link": (lambda out: ((out / "quality.json").unlink(), os.symlink("/etc/hostname", out / "quality.json")), "not a plain file"),
            "one byte of the tar": (lambda out: (out / "reader-parts.tar").write_bytes((out / "reader-parts.tar").read_bytes()[:-1] + b"x"), "not the manifest's"),
            "a way out of the folder": (lambda out: repack(out, lambda m: m.update({"../../x": b"x"})), "not a part"),
            "a program among the parts": (lambda out: repack(out, lambda m: m.update({"00002.py": b"x"})), "not a part"),
            "a sealed company in a ledger": (lambda out: repack(out, lambda m: m.update({"00001.ledger.json": m["00001.ledger.json"].replace(E["reader"].encode(), E["sealed"].encode())})), "another group"),
            "a sealed part among open ones": (lambda out: repack(out, lambda m: m.update({"00002.sealed": rt.SEAL})), "not a part"),
            "another address": (edit("manifest.json", lambda s: s.update(url="https://example.org/reader-parts.tar")), "odd address"),
            "another tag": (edit("manifest.json", lambda s: s.update(tag="v1")), "other things"),
            "gates that say no": (edit("quality.json", lambda s: s.update(hand_over=False)), "does not let"),
            "a figure among the gates": (edit("quality.json", lambda s: s["checks"][0].update(sales=5)), "else than counts"),
            "a line too much": (lines(LINE + LINE.replace("ABCD", "ABCF")), "same reports"),
            "no line at all": (lines(""), "same reports"),
            "a key in a line": (lines(LINE.replace("1000", fake)), "shaped like a key"),
            "five columns no more": (lines(LINE.replace("\tJPY", "")), "odd line"),
            "a formula in the sheet": (cell('"=HYPERLINK(1)"'), "more than text"),
            "a page in the sheet": (cell("<script>"), "more than text"),
        }.items():
            with self.subTest(name):
                root = self.root / re.sub(r"\W", "_", name)
                out = made(root)
                change(out)
                code, said = self.run_it(root, out)
                self.assertEqual(code, 1)
                self.assertIn(word, said)
                self.assertNotIn(fake, said)
                self.assertFalse((root / "tokyo-comps/data/market/reader").exists())

    def test_a_report_of_another_group_or_of_nobody(self) -> None:
        out = made(self.root / "a", doc_id="S100ABCE", lines=LINE.replace("ABCD", "ABCE"))
        self.assertIn("another group", self.run_it(self.root / "a", out)[1])
        out = made(self.root / "b", doc_id="S100ZZZZ", lines=LINE.replace("ABCD", "ZZZZ"))
        self.assertIn("the census here does not", self.run_it(self.root / "b", out)[1])

    def test_a_figure_of_a_sealed_report_does_not_leave_with_the_ledger(self) -> None:
        for n, more in enumerate(({"sales": 123456789}, {"why": "sales of 123456789 yen"}, {"checks": {"sales": "123456789"}}, {"gives": ["123456789"]})):
            with self.subTest(more):
                root = self.root / str(n)
                code, said = self.run_it(root, made(root, "sealed", **more), "sealed")
                self.assertEqual(code, 1)
                self.assertNotIn("123456789", said)

    def test_a_part_of_the_sealed_group_that_is_not_sealed(self) -> None:
        out = made(self.root, "sealed")
        tar = out / "sealed-parts.tar"
        data = tar.read_bytes().replace(rt.SEAL, b"x" * len(rt.SEAL))
        said = json.loads((out / "manifest.json").read_text())
        with tarfile.open(fileobj=io.BytesIO(data)) as t:
            files = {m.name: hashlib.sha256(t.extractfile(m).read()).hexdigest() for m in t}
        tar.write_bytes(data)
        (out / "manifest.json").write_text(json.dumps({**said, "sha256": hashlib.sha256(data).hexdigest(), "files": files}))
        self.assertIn("is not sealed", self.run_it(self.root, out, "sealed")[1])


if __name__ == "__main__":
    unittest.main()
