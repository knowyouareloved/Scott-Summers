"""home/tools/machine.py, the export behind "Inside the forecaster". Its content is checked by its own --check; here only what that check costs."""
import datetime as dt
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

from arena import entrants

TOOL = Path(__file__).resolve().parents[2] / "home" / "tools" / "machine.py"


def test_a_posterior_is_sampled_once_however_many_companies_stand_on_it(monkeypatch):
    """It was sampled once per company, 119 times over. With a full cache nobody noticed; on GitHub the job was stopped after 25 minutes."""
    spec = importlib.util.spec_from_file_location("machine_export", TOOL)
    machine = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, machine)
    spec.loader.exec_module(machine)
    sampled = []
    monkeypatch.setattr(entrants, "believed", lambda known, *rest: sampled.append(known) or f"posterior of {known}")
    open_cases = [SimpleNamespace(code=f"{k:04d}", fy_end=dt.date(2027, 3, 31)) for k in range(119)]
    use = {(c.code, c.fy_end): 1 + (k > 3) for k, c in enumerate(open_cases)}
    found = machine.posteriors(open_cases, ["april", "june", "july", "august"], use, None)
    assert sampled == ["june", "july", "august"] and found[3] == "posterior of august"
