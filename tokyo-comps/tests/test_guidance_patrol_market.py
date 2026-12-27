"""Where market/ meets what reads its panels: the study's reader needs the pinned packages, so this test stands with those of guidance/."""
import gzip
import shutil

from market import census as ce, fetch as fe, panel as mp, rehearse as rh
from nowcast import panel as inyear
from pipeline import synthetic as sy
from test_market_patrol import NEVER, quiet, table


def test_the_panel_of_new_companies_can_be_read_by_what_reads_panels(tmp_path):
    """market/panel.py promised a companies.csv that says who is a bank, and wrote none; nowcast/panel.py cannot read a panel without one."""
    world = sy.generate()
    clock = rh.Clock()
    server = rh.Server(world, clock)
    days = ce.Days(tmp_path)
    ce.ask(rh.client(server, world["today"]), days, NEVER, clock, quiet)
    rows, parts = ce.reports(days), fe.Parts(tmp_path, "reader")
    fe.run(rh.client(server, world["today"]), fe.wanted(rows, "reader"), parts, NEVER, 200, clock, quiet)
    codes = sorted({r["edinet_code"] for r in parts.reports().values()})
    listed = {codes[0]: {"industry": "銀行業"}, codes[1]: {"industry": "化学"}}         # of the third nothing is known
    mp.build(parts, rows, tmp_path / "out", listed)
    who = {r["edinet_code"]: r for r in table(tmp_path / "out", "companies.csv")}
    assert [who[c]["financial"] for c in codes[:3]] == ["1", "0", ""] and who[codes[1]]["industry"] == "化学" and len(who) == len(codes)
    with gzip.open(tmp_path / "out" / "inyear.csv.gz") as packed, (tmp_path / "out" / "facts.csv").open("wb") as plain:
        shutil.copyfileobj(packed, plain)
    assert set(inyear.read(tmp_path / "out").codes) <= {r["code"] for r in who.values()}
