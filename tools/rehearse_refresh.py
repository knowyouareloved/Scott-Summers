#!/usr/bin/env python3
"""The whole refresh, for real but offline: `python3 tools/rehearse_refresh.py SCRATCH_DIR [--key-refused]`.

The refresh cannot run on GitHub until the repository has its EDINET key. This runs everything else: the same
command the workflow runs, with the project's own pipeline and studies, on a fresh clone of the last commit, against
a stand-in for EDINET that lists three MADE-UP filings (reports this repository holds, moved on by one year or
filed again) and against yesterday's prices. Then it does the second job's part on another fresh clone, and runs there
the checks CI would run on the pull request. About ten minutes; not part of CI. Nothing it makes is data: the
clones stay in the scratch directory.

    2695 Kura Sushi     its annual report for the year to October 2026 (an outcome the record waits for)
    3349 Cosmos         its half-year report to November 2026
    7203 Toyota         its last annual report filed again, so that the comparison page has something new
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KEY = "MADE/UP+KEY"

# Python runs a file of this name at every start. It answers in EDINET's place and in the price feed's.
STAND_IN = '''
import csv, datetime as dt, gzip, io, json, os, re, sys, zipfile
from pathlib import Path
if Path("pipeline/edinet.py").exists():
    sys.path.insert(0, "")
    import requests
    from pipeline import edinet as ed, facts as fs, prices as px
    today = dt.datetime.now(ed.JST).date()
    filed = next(d for d in (today - dt.timedelta(days=i) for i in range(1, 5)) if d.weekday() < 5).isoformat()

    def later(text):            # one year on, for a day anywhere in a text (29 February has no next year)
        return re.sub(r"\\b(20\\d\\d)-(\\d\\d-\\d\\d)\\b", lambda m: f"{int(m[1]) + 1}-{m[2].replace('02-29', '02-28')}", text)

    def newest(part, code, kinds):
        docs = json.loads(Path(f"data/{part}/filings.json").read_text(encoding="utf-8"))["filings"].values()
        rec = max((r for r in docs if r["code"] == code and r["doc_type"] in kinds), key=lambda r: r["filing_date"])
        return rec, fs.from_tsv(gzip.decompress(Path(f"data/{part}/filings/{rec['doc_id']}.tsv.gz").read_bytes()).decode())

    def lines(facts, moved=str):
        return [(f.element, f.label, f.context, "", "", "", "", f.unit, moved(f.raw) if f.element.startswith("jpdei") else f.raw) for f in facts]

    def held(doc):              # a report the comparison page already stands on, asked for again
        store = fs.FactStore(Path("data/facts"))
        return lines(next(store.get(c).facts for c, meta in store.manifest.items() if meta["doc_id"] == doc))

    def made():
        for doc, part, code, kinds, move in (("S100ZZZ1", "history", "2695", ("120",), True), ("S100ZZZ3", "inyear", "3349", ("160",), True),
                                              ("S100ZZZ2", "comps", "7203", ("120",), False)):
            if part == "comps":
                facts = fs.FactStore(Path("data/facts")).get(code).facts
                rec = {**json.loads(Path("data/filings.json").read_text())["originals"][code], "code": code}
            else:
                rec, facts = newest(part, code, kinds)
            rows = lines(facts, later if move else str)
            entry = {"docID": doc, "secCode": code + "0", "docTypeCode": rec["doc_type"], "edinetCode": rec["edinet_code"], "filerName": rec["filer_name"],
                     "submitDateTime": filed + " 15:00", "periodStart": rec.get("period_start"), "docDescription": "MADE UP: a rehearsal",
                     "periodEnd": later(rec["period_end"]) if move else rec["period_end"], "csvFlag": "1", "withdrawalStatus": "0"}
            yield entry, rows

    class Answer:
        status_code, headers = 200, {}
        def __init__(self, body=None, content=b""):
            self.body, self.content = body, content or json.dumps(body).encode()
        def json(self):
            return self.body

    class Session:
        def get(self, url, params=None, timeout=None):
            assert params["Subscription-Key"] == os.environ["EDINET_API_KEY"]
            if os.environ.get("REFUSE"):
                return Answer({"StatusCode": 401, "message": "Access denied due to invalid subscription key " + params["Subscription-Key"]})
            if url.endswith("documents.json"):
                hits = [e for e, _ in made()] if params["date"] == filed else []
                hits += [{"docID": "S100ZZZ9", "secCode": None, "docTypeCode": "350", "submitDateTime": params["date"]}]
                return Answer({"metadata": {"status": "200", "resultset": {"count": len(hits)}}, "results": hits})
            doc = url.rsplit("/", 1)[1]
            rows = next((r for e, r in made() if e["docID"] == doc), None) or held(doc)
            text = "要素ID\\t項目名\\tコンテキストID\\t相対年度\\t連結・個別\\t期間・時点\\tユニットID\\t単位\\t値\\n" + "".join("\\t".join(r) + "\\n" for r in rows)
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("XBRL_TO_CSV/jpcrp-MADE-UP.csv", text.encode("utf-16"))
            return Answer(content=buf.getvalue())

    ed.requests.Session = Session
    ed.time.sleep = lambda seconds: None        # nobody to be polite to
    quotes = json.loads(Path("data/quotes.json").read_text(encoding="utf-8"))["quotes"]
    px.fetch_all = lambda codes: {c: {**quotes[c], "price_date": filed} for c in codes if c in quotes}
'''
CHECKS = (
    ("tokyo-comps", "python -m pipeline.build --from-facts --check"), ("tokyo-comps", "python -m pipeline.extend --check"),
    ("tokyo-comps", "python -m pipeline.inyear --check"), ("tokyo-comps", "python -m pipeline.inyear --frozen"),
    ("tokyo-comps", "python -m tools.snapshot --check"), ("tokyo-comps", "python -m pytest -q"),
    ("tokyo-comps", "node --test tests/*.test.mjs"), ("spendscape", "npm test --silent"), ("spendscape", "npm run --silent check:companies"),
    (".", "python home/tools/cases.py --check"), (".", "python home/tools/shape.py --check"), (".", "python home/tools/trace.py --check"),
    (".", "python home/tools/company.py --check"), (".", "python home/tools/sky.py --check"), (".", "python home/tools/tide.py --check"),
    ("tokyo-comps", "python ../home/tools/machine.py --check"), (".", "node home/build.mjs --check"), (".", "node --test home/tests/*.test.mjs"),
    (".", "tools/land-check.sh"), (".", "python3 tools/checksums.py"),
    ("tokyo-comps", "python -m warehouse.build --out cache/warehouse && python ../home/tools/warehouse_page.py --check"),     # needs duckdb
    (".", "test ! -e tokyo-comps/arena/score.py || (cd tokyo-comps && python -m arena.score --check)"),
)


def main() -> int:
    scratch = Path(sys.argv[1]).resolve()
    if scratch.exists() and any(scratch.iterdir()):
        print(f"{scratch} is not empty", file=sys.stderr)
        return 2
    (scratch / "bin").mkdir(parents=True)
    (scratch / "stand-in").mkdir()
    (scratch / "stand-in/sitecustomize.py").write_text(STAND_IN, encoding="utf-8")
    (scratch / "bin/python").symlink_to(sys.executable)
    for clone in ("fetch", "propose"):
        subprocess.run(["git", "clone", "-q", "--no-hardlinks", "--depth", "1", f"file://{ROOT}", str(scratch / clone)], check=True)
    path = f"{scratch / 'bin'}:{os.environ['PATH']}"
    env = {**os.environ, "PATH": path, "PYTHONPATH": str(scratch / "stand-in"), "EDINET_API_KEY": KEY, "RUNNER_TEMP": str(scratch)}
    if "--key-refused" in sys.argv:
        env["REFUSE"] = "1"
    with open(scratch / "log", "w", encoding="utf-8") as log:       # (to follow it: tail -f SCRATCH_DIR/log)
        done = subprocess.run([sys.executable, "-u", "tools/refresh.py", "--out", str(scratch / "out")], cwd=scratch / "fetch", env=env,
                              stdout=log, stderr=subprocess.STDOUT)
    said = (scratch / "log").read_text(encoding="utf-8")
    print(said[-3500:])
    if KEY in said:
        print("THE KEY WAS PRINTED")
        return 1
    if done.returncode or not (scratch / "out/refresh.patch").exists():
        return done.returncode
    subprocess.run([sys.executable, "tools/refresh.py", "--apply", str(scratch / "out")], cwd=scratch / "propose", check=True)
    subprocess.run("python3 tools/checksums.py --write && git add SHA256SUMS", shell=True, cwd=scratch / "propose", check=True)
    subprocess.run(["git", "-c", "user.name=rehearsal", "-c", "user.email=r@example.com", "commit", "-qm", "made-up data: a rehearsal"], cwd=scratch / "propose", check=True)
    failed = []
    for folder, command in CHECKS:
        got = subprocess.run(["bash", "-c", command], cwd=scratch / "propose" / folder, env={**os.environ, "PATH": path}, text=True, capture_output=True)
        print(f"{'ok    ' if not got.returncode else 'FAILED'} {folder}: {command}")
        if got.returncode:
            failed.append(command)
            print("\n".join((got.stdout + got.stderr).splitlines()[-40:]))
    print(json.dumps({"checks": len(CHECKS), "failed": failed}))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
