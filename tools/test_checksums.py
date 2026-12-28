"""tools/checksums.py and tools/find_keys.py see what they are there for, in a repository made for it.

    python3 -m unittest tools/test_checksums.py        (standard library and git)"""
from __future__ import annotations

import gzip
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import checksums  # noqa: E402
import find_keys  # noqa: E402

# Shaped like keys and none; put together here, so that this file does not hold one.
FAKES = {"EDINET (32 hexadecimal digits)": "0123456789abcdef" * 2, "GitHub": "ghp" + "_" + "a1B2" * 9, "Amazon": "AKIA" + "ABCD1234" * 2, "Google": "AIza" + "abcde" * 7,
         "Slack": "xoxb" + "-12345678901", "a model provider": "sk" + "-ant-" + "a1b2" * 9, "a private key": "-----BEGIN " + "RSA PRIVATE KEY-----",
         "a key in an address or a setting": "Subscription-Key" + "=" + "Zz9" * 10}


class InARepository(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q", "-b", "main")
        self.put("tokyo-comps/data/a.csv", b"1\n")
        self.put("README.md", b"hello\n")
        self.commit("first")

    def git(self, *args: str) -> str:
        return subprocess.run(["git", "-C", str(self.root), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args], check=True, capture_output=True, text=True).stdout

    def put(self, name: str, data: bytes) -> None:
        (self.root / name).parent.mkdir(parents=True, exist_ok=True)
        (self.root / name).write_bytes(data)

    def commit(self, message: str) -> str:
        self.git("add", "-A")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "--short", "HEAD").strip()

    def test_a_data_file_changed_gone_or_new(self) -> None:
        with mock.patch.object(checksums, "ROOT", self.root), mock.patch("builtins.print"):
            self.assertEqual(checksums.main([]), 1)                 # no list yet
            self.assertEqual(checksums.main(["--write"]), 0)
            self.assertEqual(checksums.main([]), 0)
            subprocess.run(["sha256sum", "--quiet", "-c", checksums.LIST], cwd=self.root, check=True)
            self.put("tokyo-comps/data/a.csv", b"2\n")
            self.assertEqual(checksums.compare(self.root), ["tokyo-comps/data/a.csv: changed"])
            (self.root / "tokyo-comps/data/a.csv").unlink()
            self.assertEqual(checksums.compare(self.root), ["tokyo-comps/data/a.csv: not there"])
            self.put("tokyo-comps/data/a.csv", b"1\n")
            self.put("tokyo-comps/data/b.csv", b"")
            self.assertEqual(checksums.compare(self.root), ["tokyo-comps/data/b.csv: not in the list"])
            self.put(".gitignore", b"b.csv\n")
            self.assertEqual(checksums.main([]), 0)

    def test_every_kind_of_key_in_the_tree_packed_ones_too_and_never_the_key_itself(self) -> None:
        self.assertEqual(find_keys.tree(self.root), [])
        for i, (kind, fake) in enumerate(FAKES.items()):
            for name, data in ((f"x{i}.txt", f"k = {fake}\n".encode()), (f"x{i}.csv.gz", gzip.compress(f"a,{fake}\n".encode()))):
                with self.subTest(kind=kind, name=name):
                    self.put(name, data)
                    self.git("add", "-A")
                    found = find_keys.tree(self.root)
                    self.assertIn(f"{name}: {kind}", found)
                    self.assertNotIn(fake, " ".join(found))
                    (self.root / name).unlink()
                    self.git("add", "-A")

    def test_a_key_right_behind_an_escape(self) -> None:
        fake = FAKES["EDINET (32 hexadecimal digits)"]
        for text in (json.dumps(f"key:\n{fake}\n"), f"documents.json?date=x&k%3D{fake}", f'"\\u003d{fake}"'):
            with self.subTest(text.replace(fake, "...")):
                self.assertEqual(find_keys.keys_in(text), ["EDINET (32 hexadecimal digits)"])

    def test_a_damaged_packed_file_does_not_end_the_search(self) -> None:
        data = gzip.compress(b"abc" * 1000)
        self.put("a.csv.gz", data[:20] + b"\xff\xff\xff" + data[23:])
        self.put("b.txt", FAKES["Amazon"].encode())
        self.git("add", "-A")
        self.assertEqual(find_keys.tree(self.root), ["b.txt: Amazon"])

    def test_what_only_looks_a_little_like_one(self) -> None:
        for text in ("a" * 64, "0" * 31, "EDINET_API_KEY: ${{ secrets.EDINET_API_KEY }}", "Subscription-Key=***", "KEY = 'MADE/UP+KEY'", "api_key = read_the_key_from_the_environment"):
            with self.subTest(text):
                self.assertEqual(find_keys.keys_in(text), [])

    def test_a_key_taken_out_again_is_still_found_in_the_history(self) -> None:
        fake = FAKES["EDINET (32 hexadecimal digits)"]
        self.put("notes/a b.txt", fake.encode())
        planted = self.commit("notes")
        (self.root / "notes/a b.txt").unlink()
        self.commit("gone again")
        self.assertEqual(find_keys.tree(self.root), [])
        self.assertEqual(find_keys.history(self.root), [f"commit {planted}, notes/a b.txt: EDINET (32 hexadecimal digits)"])
        said = self.commit_empty(f"the key is {fake}")
        self.assertIn(f"message of commit {said}: EDINET (32 hexadecimal digits)", find_keys.history(self.root))

    def commit_empty(self, message: str) -> str:
        self.git("commit", "-qm", message, "--allow-empty")
        return self.git("rev-parse", "--short", "HEAD").strip()


if __name__ == "__main__":
    unittest.main()
