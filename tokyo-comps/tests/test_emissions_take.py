"""tools/emissions_take.py takes what emissions/load.py makes and nothing else. (The workflow that calls it: tools/test_land_check.py.)"""
import contextlib
import csv
import gzip
import importlib.util
import io
import json
import shutil
from pathlib import Path

import pytest

pytest.importorskip("openpyxl")
from emissions import load     # noqa: E402
from test_emissions_load import Names, book, code_of, rows, work     # noqa: E402

spec = importlib.util.spec_from_file_location("emissions_take", Path(__file__).resolve().parents[2] / "tools" / "emissions_take.py")
take = importlib.util.module_from_spec(spec)
spec.loader.exec_module(take)


@pytest.fixture
def handed(tmp_path):
    w = work(tmp_path, [(2019, "2023-10-27", book(rows(2019))), (2020, "2023-10-27", book(rows()))])
    load.build(w, tmp_path / "in" / "table", Names(), fewest=1)
    (tmp_path / "in" / "files").mkdir()
    for p in w.glob("*.xlsx"):
        shutil.copy(p, tmp_path / "in" / "files")
    census = tmp_path / "root" / "tokyo-comps" / "data" / "market" / "census"
    census.mkdir(parents=True)
    (census / "filers.csv").write_text("edinet_code\n" + "\n".join(code_of(g) for g in ("known", "reader", "sealed")) + "\n")
    return tmp_path


def go(tmp_path):
    said = io.StringIO()
    with contextlib.redirect_stderr(said), contextlib.redirect_stdout(said):
        code = take.main(["--apply", str(tmp_path / "in"), "--tag", "emissions-1", "--root", str(tmp_path / "root")])
    return code, said.getvalue()


def test_what_the_loader_makes_is_taken(handed):
    assert go(handed)[0] == 0
    into = handed / "root/tokyo-comps/data/emissions"
    assert {p.name for p in into.iterdir()} == {"emission.csv.gz", "summary.json"}
    body = (handed / "in" / "body.md").read_text(encoding="utf-8")
    assert "of 2 companies" in body and "| 2020 | 4 | 0 | 2023-10-27 |" in body and "環境省" in body


def cells(column, value):
    def change(folder):
        path = folder / "table" / "emission.csv.gz"
        held = list(csv.DictReader(io.StringIO(gzip.decompress(path.read_bytes()).decode())))
        held[0][column] = value
        out = io.StringIO()
        w = csv.DictWriter(out, held[0])
        w.writeheader()
        w.writerows(held)
        path.write_bytes(gzip.compress(out.getvalue().encode()))
    return change


def summary(**more):
    def change(folder):
        path = folder / "table" / "summary.json"
        path.write_text(json.dumps({**json.loads(path.read_text()), **more}))
    return change


def in_a_file(**more):
    def change(folder):
        path = folder / "table" / "summary.json"
        said = json.loads(path.read_text())
        said["files"][0] |= more
        path.write_text(json.dumps(said))
    return change


@pytest.mark.parametrize("change, says", [
    (in_a_file(t_co2e={code_of("sealed"): 123456}), "other things"),         # a sealed company's figure, by the side door
    (in_a_file(match={f"{code_of('sealed')} 123456": 1}), "odd match"),
    (in_a_file(withheld=123456), "other things"),
    (lambda d: (d / "files" / "x.py").write_text("x"), "not those of the summary"),
    (lambda d: (d / "table" / "x.py").write_text("x"), "expected the table"),
    (lambda d: next((d / "files").iterdir()).write_bytes(b"PK other"), "not those of the summary"),
    (lambda d: [p.unlink() for p in (d / "files").iterdir()], "not those of the summary"),
    (cells("edinet_code", code_of("sealed")), "may not stand here"),
    (cells("edinet_code", code_of("workshop")), "may not stand here"),       # not in this census
    (cells("emitter_name", "<script>"), "odd emitter_name"),
    (cells("emitter_name", "=HYPERLINK(1)"), "odd emitter_name"),
    (cells("t_co2e", "=1+1"), "odd t_co2e"),
    (cells("t_co2e", ""), "stated without a figure"),
    (cells("source_sha256", "0" * 64), "does not name"),
    (summary(rows=1), "does not count"),
    (summary(note="<b>"), "other things")])
def test_everything_else_is_left(handed, change, says):
    change(handed / "in")
    code, said = go(handed)
    assert code == 1 and says in said and not (handed / "root/tokyo-comps/data/emissions").exists()
