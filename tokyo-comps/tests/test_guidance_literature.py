"""docs/LITERATURE.md: a paper that the round's documents lean on stands there too, with how far it was read."""
import re
from pathlib import Path

import pytest

DOCS = Path(__file__).resolve().parents[1] / "docs"
LINK = re.compile(r"\[([^\]]+)\]\((https?://(?:[^()\s]|\([^()\s]*\))+)\)")
PAPER = re.compile(r"\b(?:19|20)\d\d$")                       # "Kuang 2023": a name and a year
HOSTS = ("doi.org", "arxiv.org", "ideas.repec.org", "econpapers.repec.org", "papers.ssrn.com")
FIRST = re.compile(r"\b(?:for the first time|nobody has (?:compared|tested|asked)|never been (?:compared|tested)|no study has)\b", re.I)


def papers(text: str) -> dict[str, str]:
    return {name: url for name, url in LINK.findall(text) if PAPER.search(name)}


def surname_year(name: str) -> tuple[str, str]:
    return re.split(r"[ ,]", name)[0].lower().replace("ü", "ue"), name[-4:]


def test_every_paper_has_one_address():
    links = [(n, u) for n, u in LINK.findall((DOCS / "LITERATURE.md").read_text(encoding="utf-8")) if PAPER.search(n)]
    assert len(links) > 20
    assert len({u for _, u in links}) == len(links) == len({n for n, _ in links})


def test_a_paper_seen_only_as_a_record_carries_no_figure():
    """'(record)' means title, authors and year. A sentence that cites one may not state a result in per cent."""
    text = (DOCS / "LITERATURE.md").read_text(encoding="utf-8")
    found = re.findall(r"\)\s\(record\)([^\n]*)", text)
    assert found and not any("%" in rest for rest in found)


@pytest.mark.parametrize("name", ["GUIDANCE.md", "UNSEEN.md", "MARKET.md"])
def test_papers_of_the_protocols_stand_in_the_notes(name):
    path = DOCS / name
    if not path.exists():
        pytest.skip(f"{name} is not here yet")
    held = {surname_year(n) for n in papers((DOCS / "LITERATURE.md").read_text(encoding="utf-8"))}
    text = path.read_text(encoding="utf-8")
    missing = [n for n, u in papers(text).items() if any(h in u for h in HOSTS) and surname_year(n) not in held]
    assert not missing, f"cited in {name}, not in LITERATURE.md: {missing}"


@pytest.mark.parametrize("name", ["LITERATURE.md", "GUIDANCE.md", "UNSEEN.md", "MARKET.md"])
def test_nothing_claims_to_be_the_first(name):
    path = DOCS / name
    if not path.exists():
        pytest.skip(f"{name} is not here yet")
    assert not FIRST.search(path.read_text(encoding="utf-8"))
