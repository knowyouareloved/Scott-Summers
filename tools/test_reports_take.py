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
import shutil
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import reports_take as rt  # noqa: E402
import warehouse_page as wp  # noqa: E402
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


def with_page(root: Path, out: Path, holds: bool = True) -> Path:
    """The tables of the page before (nothing held) and, in out/page, after: the one report and, if every gate holds, its figure."""
    gates = json.loads((out / "quality.json").read_text())
    (out / "quality.json").write_text(json.dumps({**gates, "holds": holds}))
    data, group = root / "tokyo-comps/data", gates["group"]
    for name in wp.INPUTS:
        if not (data / name).exists():
            (data / name).parent.mkdir(parents=True, exist_ok=True)
            (data / name).write_text("x")
    (data / "market/census/census.json").write_text('{"reports": 2, "note": ""}')

    def write(folder: Path, after: bool) -> None:
        folder.mkdir(parents=True)
        states = {"known": "held", group: ("held" if holds else "unchecked") if after else "not held", "sealed": "sealed"}
        codes = {"known": sorted(wp_known())[0], group: E[group], "sealed": E["sealed"]}
        tables = {"companies": {"edinet": list(codes.values()), "state": [states[g] for g in codes], "held": [1, int(after), 0]}, "reports": {"edinet": [E[group]], "doc": ["S100ABCD"], "held": [after]},
                  **{t: {"edinet": [E[group]] if after and holds else [codes["known"]], "sales": [5], "doc sales": ["S100ABCD" if after and holds else None], "element sales": {"of": ["x:Sales"], "at": [0]}} for t in ("years", "periods")},
                  "emissions": {"edinet": [codes["known"]], "year": [2020], "tonnes": [5], "file": ["FY2020_0.xlsx"], "row": [7]}}
        index = {"schema": "s", "source": "x", "census": {"reports": 2}, "inputs": {}, "tables": {}}
        for t, columns in tables.items():
            body = json.dumps(columns).encode()
            (folder / f"{t}-00.json").write_bytes(body)
            index["tables"][t] = {"rows": len(columns["edinet"]), "parts": [{"file": f"{t}-00.json", "rows": len(columns["edinet"]), "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}]}
        if after:
            for name in ("manifest.json", "quality.json"):          # as the writing job has them in place by then
                index["inputs"][f"market/{group}/{name}"] = hashlib.sha256((out / name).read_bytes()).hexdigest()
            index["inputs"] |= {name: hashlib.sha256((data / name).read_bytes()).hexdigest() for name in wp.INPUTS}
        (folder / "index.json").write_text(json.dumps(index))
    write(root / "home/warehouse/data", False)
    write(out / "page", True)
    return out / "page"


def wp_known() -> frozenset[str]:
    from market.split import known_filers
    return known_filers()


def column(table: str, **more: object):
    """The page with a column changed, and an index that agrees with it."""
    def change(folder: Path) -> None:
        path, index = folder / f"{table}-00.json", json.loads((folder / "index.json").read_text())
        body = json.dumps({**json.loads(path.read_text()), **{k.replace("_", " "): v for k, v in more.items()}}).encode()
        path.write_bytes(body)
        index["tables"][table]["parts"][0] |= {"bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}
        (folder / "index.json").write_text(json.dumps(index))
    return change


def index_says(table: str, **more: object):
    def change(folder: Path) -> None:
        index = json.loads((folder / "index.json").read_text())
        index["tables"][table] |= more
        (folder / "index.json").write_text(json.dumps(index))
    return change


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

    def test_the_page_comes_with_the_group_and_without_its_figures_if_a_gate_fails(self) -> None:
        for holds in (True, False):
            with self.subTest(holds=holds):
                root = self.root / str(holds)
                out = made(root)
                with_page(root, out, holds)
                self.assertEqual(self.run_it(root, out), (0, "taken: 1 reports, 2 files in the tar\n"))
                there = root / "home/warehouse/data"
                self.assertEqual({p.name: p.read_bytes() for p in there.iterdir()}, {p.name: p.read_bytes() for p in (out / "page").iterdir()})
                body = (out / "body.md").read_text()
                self.assertIn("is renewed with these companies", body)
                self.assertEqual("no figure" in body, not holds)
        self.assertIn("is not renewed", self.without_a_page())

    def test_an_old_page_with_figures_of_a_group_whose_gates_fail_now_is_named(self) -> None:
        for holds in (True, False):
            root = self.root / str(holds)
            out = made(root)
            folder, there = with_page(root, out), root / "home/warehouse/data"
            shutil.rmtree(there)
            folder.rename(there)                            # merged earlier, with every gate holding; now the group again, and no tables
            (out / "quality.json").write_text(json.dumps({**json.loads((out / "quality.json").read_text()), "holds": holds}))
            self.assertEqual(self.run_it(root, out)[0], 0)
            self.assertEqual("Do not merge" in (out / "body.md").read_text(), not holds)

    def without_a_page(self) -> str:
        out = made(self.root / "none")
        self.assertEqual(self.run_it(self.root / "none", out)[0], 0)
        return (out / "body.md").read_text()

    def test_every_other_page_is_left(self) -> None:
        fake = "0123456789abcdef" * 2
        for name, (holds, change, word) in {
            "a figure of a group that may not show any": (False, column("years", edinet=[E["reader"]]), "may not stand there"),
            "a figure of a group that was never checked": (True, column("periods", edinet=[E["workshop"]], doc_sales=[None]), "may not stand there"),
            "a figure of a sealed company": (True, column("years", edinet=[E["sealed"]], doc_sales=[None]), "may not stand there"),
            "a report of a sealed company": (True, column("reports", edinet=[E["sealed"]], doc=[None]), "may not stand there"),
            "a sealed company that is called held": (True, column("companies", state=["held", "held", "held"]), "wrong group"),
            "a sealed company with reports here": (True, column("companies", held=[1, 1, 1]), "wrong group"),
            "a figure with the report of another company": (True, column("years", doc_sales=["S100ABCE"]), "another company's report"),
            "a page in the page": (True, column("years", element_sales=["<img src=x>"]), "more than text"),
            "a key in the page": (True, column("years", element_sales=[fake]), "shaped like a key"),
            "text for the page in a number of rows": (True, index_says("reports", rows="<script>"), "its own rows"),
            "figures promised for a group that shows none": (False, column("companies", state=["held", "held", "sealed"]), "wrong group"),
            "a column more": (True, column("years", note=["x"]), "other columns"),
            "a column too short": (True, column("years", sales=[]), "other columns"),
            "emissions of a sealed company": (True, column("emissions", edinet=[E["sealed"]]), "may not stand there"),
            "emissions of a group that was never checked": (True, column("emissions", edinet=[E["workshop"]]), "may not stand there"),
            "a report of another company in the short form": (True, column("years", doc_sales={"of": "element sales", "where": "sales", "but": [[0], ["S100ABCE"]]}), "another company's report"),
            "a short form that points nowhere": (True, column("years", doc_sales={"of": "doc", "where": "sales", "but": [[], []]}), "odd column"),
            "a short form that points behind the end": (True, column("years", doc_sales={"of": "element sales", "where": "sales", "but": [[1], ["S100ABCD"]]}), "odd column"),
            "a short form with a page in it": (True, column("years", doc_sales={"of": "element sales", "where": "sales", "but": [[0], ["<b>"]]}), "more than text"),
            "a place that is not there": (True, column("years", element_sales={"of": ["a"], "at": [4]}), "odd column"),
            "one file more": (True, lambda d: (d / "x.js").write_text("x"), "other files"),
            "one file less": (True, lambda d: (d / "years-00.json").unlink(), "other files"),
            "one byte": (True, lambda d: (d / "years-00.json").write_bytes((d / "years-00.json").read_bytes() + b" "), "not what the index names"),
            "made from other files": (True, lambda d: (d / "index.json").write_text((d / "index.json").read_text().replace("market/reader/manifest.json", "market/reader/other.json")), "made from other files"),
            "a link": (True, lambda d: ((d / "years-00.json").unlink(), os.symlink("/etc/hostname", d / "years-00.json")), "not plain files"),
        }.items():
            with self.subTest(name):
                root = self.root / re.sub(r"\W", "_", name)
                out = made(root)
                folder = with_page(root, out, holds)
                before = {p.name: p.read_bytes() for p in (root / "home/warehouse/data").iterdir()}
                change(folder)
                code, said = self.run_it(root, out)
                self.assertEqual(code, 1)
                self.assertIn(word, said)
                self.assertNotIn(fake, said)
                self.assertEqual(before, {p.name: p.read_bytes() for p in (root / "home/warehouse/data").iterdir()})

    def test_the_short_form_is_read_as_the_page_reads_it(self) -> None:
        raw = {"doc": ["A", "B", "B"], "doc own": ["A", "X", "Y"], "sales": [4, None, 5], "operating_income": [1, 2, None], "doc sales": {"of": "doc", "where": "sales", "but": [[2], ["C"]]},
               "operating_margin": {"of": "operating_income", "by": "sales", "but": [[2], [0.3]]}, "doc operating_income": {"of": "doc own", "where": "operating_income", "but": [[], []]}}
        self.assertEqual(rt.unpacked(raw), {**raw, "doc sales": ["A", None, "C"], "operating_margin": [0.25, None, 0.3], "doc operating_income": ["A", "X", None]})

    def test_the_sealed_group_brings_no_page(self) -> None:
        out = made(self.root, "sealed")
        (out / "page").mkdir()
        self.assertIn("was handed", self.run_it(self.root, out, "sealed")[1])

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
