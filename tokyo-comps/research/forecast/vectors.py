"""Numbers that src/forecast.js has to reproduce.

    python -m research.forecast.vectors     # writes tests/fixtures/SYNTHETIC_forecast_vectors.json

The formula is written twice, in Python for the study and in JavaScript for the
page. Both test suites read this file, so they can't drift apart. The inputs are
made up."""
from __future__ import annotations

import itertools
import json
from pathlib import Path
from typing import Any

from . import required as rq

OUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "SYNTHETIC_forecast_vectors.json"


def build() -> dict[str, Any]:
    rows = []
    for pb, roe, phi, (r, g) in itertools.product((0.4, 1.0, 2.7), (-0.05, 0.08, 0.2), (0.0, 0.6, 0.95),
                                                  ((0.08, 0.01), (0.06, 0.0), (0.1, 0.03))):
        rows.append({"pb": pb, "roe": roe, "phi": phi, "r": r, "g": g,
                     "required_level": round(rq.required_level(pb, roe, phi, r, g), 12),
                     "reading": round(rq.reading(pb, roe, phi, r, g), 12),
                     "pb_at_level_9_percent": round(rq.pb_of_fade(roe, 0.09, phi, r, g), 12)})
    return {"note": "SYNTHETIC inputs. Written by research/forecast/vectors.py; read by both test suites.", "rows": rows}


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), indent=1) + "\n", encoding="utf-8")
    print(f"{OUT.name}: {len(build()['rows'])} rows")
