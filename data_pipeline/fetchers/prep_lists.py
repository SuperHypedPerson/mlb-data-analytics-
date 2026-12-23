"""High school rankings and event rosters, typed up from public pages into data_pipeline/drop_in/high_school/.

sources.csv: source, label, url, date
lists.csv:   source, draft, rank, name, aka, position, school, state, height_in, weight_lbs, bats, throws, commitment, grades

`aka` is the name other sources use for the same player. `grades` holds a publication's own tool grades, such as
"Hit=55 Power=60". Rows for past drafts teach the model what a rank is worth. The folder is git-ignored because
most of these players are minors.
"""
from __future__ import annotations

import csv
from pathlib import Path

from .. import config

FOLDER = config.DROP_IN_DIR / "high_school"
NUMBERS = ("draft", "rank", "height_in", "weight_lbs")


def load(folder: Path = FOLDER) -> tuple[list[dict], dict[str, dict]]:
    """(rows, sources by id). Both are empty when nothing has been typed up."""
    if not (folder / "lists.csv").exists() or not (folder / "sources.csv").exists():
        return [], {}
    with open(folder / "sources.csv", newline="", encoding="utf-8") as f:
        sources = {r["source"]: {"label": r["label"], "url": r["url"], "date": r["date"]} for r in csv.DictReader(f)}
    rows = []
    with open(folder / "lists.csv", newline="", encoding="utf-8") as f:
        for line, r in enumerate(csv.DictReader(f), 2):
            if r["source"] not in sources:
                raise ValueError(f"lists.csv line {line}: {r['source']!r} is not in sources.csv")
            row = {k: (v or "").strip() or None for k, v in r.items()}
            row |= {k: int(row[k]) if row.get(k) else None for k in NUMBERS}
            row["grades"] = {k: int(v) for k, v in (g.split("=") for g in (row.get("grades") or "").split())}
            rows.append(row)
    return rows, sources
