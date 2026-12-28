"""tools/packages.py, by planting what it is there for; and the list for CI against what the requirement files ask.

    python3 -m unittest tools/test_packages.py        (standard library only, no network)"""
from __future__ import annotations

import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import packages as pk  # noqa: E402

HASH = " \\\n    --hash=sha256:" + "0" * 64


class Packages(unittest.TestCase):
    def test_this_repository_is_pinned(self) -> None:
        self.assertEqual(pk.offline(pk.ROOT), [])

    def test_a_line_without_one_version_or_without_a_checksum(self) -> None:
        self.assertEqual(pk.pinned(f"# words\na==1.0{HASH}{HASH}\nb-c==2{HASH}\n"), {"a": "1.0", "b-c": "2"})
        for text in ("a==1.0\n", f"a>=1.0{HASH}\n", f"a==1.0{HASH}\nb==2\n", "-r other.txt\n", f"--index-url https://example.org\na==1{HASH}\n", f"a @ https://example.org/a.whl{HASH}\n"):
            with self.subTest(text), self.assertRaises(ValueError):
                pk.pinned(text)

    def test_an_npm_package_from_elsewhere_or_without_a_checksum(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            for name in (*pk.PYTHON, *pk.NODE):
                (Path(tmp) / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(pk.ROOT / name, Path(tmp) / name)
            path = Path(tmp) / pk.NODE[1]
            good = json.loads(path.read_text(encoding="utf-8"))
            for change in ({"integrity": ""}, {"resolved": "https://example.org/x.tgz"}):
                bad = json.loads(json.dumps(good))
                bad["packages"]["node_modules/playwright"].update(change)
                path.write_text(json.dumps(bad))
                self.assertEqual(len(pk.offline(Path(tmp))), 1)

    def test_a_known_weakness_is_said_once_and_one_taken_back_is_not(self) -> None:
        answer = {"vulnerabilities": [{"id": "GHSA-1", "aliases": ["CVE-1"], "fixed_in": ["2"], "withdrawn": None},
                                      {"id": "PYSEC-1", "aliases": ["CVE-1"], "fixed_in": ["2"], "withdrawn": None},
                                      {"id": "GHSA-2", "aliases": [], "fixed_in": [], "withdrawn": "2026-01-01"}]}
        self.assertEqual(pk.weak_python({"a": "1"}, lambda n, v: answer), ["a 1: GHSA-1, mended in 2"])
        with mock.patch.dict(pk.ACCEPTED, {"CVE-1": "not used here"}):
            self.assertEqual(pk.weak_python({"a": "1"}, lambda n, v: answer), ["a 1: GHSA-1, mended in 2"])       # a mended version ends the excuse
            for v in answer["vulnerabilities"]:
                v["fixed_in"] = []
            self.assertEqual(pk.weak_python({"a": "1"}, lambda n, v: answer), [])

    def test_no_answer_is_no_pass(self) -> None:
        with mock.patch.object(pk, "weak_python", side_effect=OSError("no route")), mock.patch("builtins.print"):
            self.assertEqual(pk.main([]), 2)

    def test_the_list_for_ci_gives_what_the_requirement_files_ask(self) -> None:
        have = {k: v for f in pk.PYTHON for k, v in pk.pinned((pk.ROOT / f).read_text(encoding="utf-8")).items()}
        number = lambda text: tuple(int(n) for n in re.findall(r"\d+", text))  # noqa: E731
        for path in sorted((pk.ROOT / "tokyo-comps").glob("**/requirements*.txt")):
            if path.name == "requirements.txt" or path.name == "requirements-dev.txt":
                for name, how, version in re.findall(r"^([\w.-]+)(==|>=)([\w.]+)", path.read_text(encoding="utf-8"), re.M):
                    with self.subTest(file=str(path.relative_to(pk.ROOT)), package=name):
                        given = have.get(name.lower().replace("_", "-"), "0")
                        self.assertTrue(given == version if how == "==" else number(given) >= number(version), given)


if __name__ == "__main__":
    unittest.main()
