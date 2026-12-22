"""Drop-in importer for high school, JUCO, showcase and summer-league spreadsheets.

There is no free API for this data, so export or type up a CSV and bring it in here:

    python -m data_pipeline.fetchers.amateur_csv_loader map my_export.csv     # confirm columns, writes a clean CSV
    python -m data_pipeline.fetchers.amateur_csv_loader check drop_in/x.csv   # list problems without exporting

Clean files belong in data_pipeline/drop_in/, where export_to_app.py picks them up.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

from rapidfuzz import fuzz, process

from .. import config

LEVELS = ("HS_PREP", "SHOWCASE", "JUCO", "CAPE_COD")
TEXT = ["name", "level", "state_region", "position", "bats", "throws", "school", "commitment", "class_year"]
HITTING = ["pa", "ab", "h", "doubles", "triples", "hr", "bb", "hbp", "so", "sb", "avg", "obp", "slg"]
PITCHING = ["ip", "er", "bf", "h_allowed", "bb_allowed", "k", "hr_allowed", "era", "whip"]
TRACKING = {  # CSV column -> (app metric, lowest and highest believable value)
    "ev90": ("ev90", 60, 118), "max_ev": ("maxEv", 60, 125), "bat_speed": ("batSpeed", 45, 90), "contact_pct": ("contactPct", 30, 100),
    "chase_pct": ("chasePct", 5, 70), "sixty_yd": ("sixty", 5.9, 9.5), "sprint_speed": ("sprintSpeed", 20, 32), "home_to_first": ("homeToFirst", 3.5, 6),
    "pop_time": ("popTime", 1.7, 2.8), "inf_velo": ("infVelo", 55, 105), "of_velo": ("ofVelo", 55, 108),
    "fb_velo_avg": ("fbVeloAvg", 60, 104), "fb_velo_max": ("fbVeloMax", 60, 106), "ivb": ("ivb", -5, 26), "spin_rate": ("spinRate", 1200, 3300),
    "extension": ("extension", 4, 8.2), "strike_pct": ("strikePct", 30, 80),
}
COLUMNS = ["name", "draft_year", "level", "state_region", "age", "position", "height_in", "weight_lbs", "bats", "throws",
           "school", "class_year", "commitment", *HITTING, *PITCHING, *TRACKING]

# Spellings seen in MaxPreps, Perfect Game, Prep Baseball Report, Cape League and FanGraphs exports.
ALIASES = {
    "name": ["player", "player name", "athlete", "athlete name", "full name"], "draft_year": ["grad year", "grad", "class", "graduation year", "yog", "eligible"],
    "state_region": ["state", "region", "st", "home state"], "position": ["pos", "primary position", "primary pos", "positions"],
    "height_in": ["height", "ht", "hgt"], "weight_lbs": ["weight", "wt", "wgt"], "bats": ["b", "bat", "bats hand"], "throws": ["t", "throw", "throws hand"],
    "school": ["high school", "team", "hs", "college"], "class_year": ["yr", "year", "cl"], "commitment": ["committed to", "college commitment", "commit"],
    "pa": ["plate appearances", "tpa"], "ab": ["at bats"], "h": ["hits"], "doubles": ["2b"], "triples": ["3b"], "hr": ["home runs", "homers"],
    "bb": ["walks", "base on balls"], "hbp": ["hit by pitch"], "so": ["strikeouts", "k batting"], "sb": ["stolen bases"], "avg": ["ba", "batting average"],
    "obp": ["on base pct", "on base percentage"], "slg": ["slugging", "slg pct"], "ip": ["innings pitched", "innings"], "er": ["earned runs"],
    "bf": ["batters faced", "tbf"], "h_allowed": ["hits allowed"], "bb_allowed": ["walks allowed"], "k": ["ks", "strikeouts pitching", "k pitching"],
    "hr_allowed": ["home runs allowed"], "ev90": ["90th ev", "90th percentile ev", "ev 90"], "max_ev": ["exit velo", "exit velocity", "max exit velo", "exit velo max"],
    "bat_speed": ["blast bat speed"], "contact_pct": ["contact%", "contact rate"], "chase_pct": ["chase%", "o swing%"], "sixty_yd": ["60", "60 yd", "60 yard", "60 yard dash", "60yd"],
    "sprint_speed": ["ft/s"], "home_to_first": ["home to 1b", "h-1b"], "pop_time": ["pop", "c pop", "catcher pop"], "inf_velo": ["if velo", "infield velo", "inf vel"],
    "of_velo": ["outfield velo", "of vel"], "fb_velo_avg": ["fb avg", "avg fb", "fastball avg", "fastball velocity"], "fb_velo_max": ["fb max", "fb", "fastball", "max fb", "top velo", "velo max"],
    "ivb": ["induced vertical break", "vert"], "spin_rate": ["fb spin", "spin"], "extension": ["ext"], "strike_pct": ["strike%"],
}
LEVEL_ALIASES = {"hs": "HS_PREP", "high school": "HS_PREP", "prep": "HS_PREP", "varsity": "HS_PREP", "pg": "SHOWCASE", "pbr": "SHOWCASE", "perfect game": "SHOWCASE",
                 "juco": "JUCO", "junior college": "JUCO", "njcaa": "JUCO", "cape": "CAPE_COD", "cape cod league": "CAPE_COD", "ccbl": "CAPE_COD"}
POSITIONS = {"RHP": "SP", "LHP": "SP", "P": "SP", "SP": "SP", "RP": "RP", "C": "C", "1B": "1B", "2B": "2B", "3B": "3B", "SS": "SS", "MIF": "SS", "INF": "2B",
             "IF": "2B", "CIF": "3B", "OF": "COF", "LF": "COF", "RF": "COF", "CF": "CF", "COF": "COF", "UT": "2B", "DH": "1B"}


def _clean(text) -> str:
    return re.sub(r"[^a-z0-9/%]+", " ", str(text).lower()).strip()


def suggest_mapping(headers: list[str]) -> dict[str, tuple[str, float]]:
    """{schema column: (file header, confidence 0-100)}. Exact aliases first, then fuzzy, one header per column."""
    names = {c: [_clean(c)] + [_clean(a) for a in ALIASES.get(c, [])] for c in COLUMNS}
    out: dict[str, tuple[str, float]] = {}
    free = list(headers)
    for col, options in names.items():
        for h in free:
            if _clean(h) in options:
                out[col] = (h, 100.0)
                free.remove(h)
                break
    for h in list(free):
        if len(_clean(h)) < 4:  # short headers such as "G" or "GP" match almost anything
            continue
        best = max(((process.extractOne(_clean(h), names[c], scorer=fuzz.token_sort_ratio)[1], c) for c in COLUMNS if c not in out), default=(0, ""))
        if best[0] >= 82:
            out[best[1]] = (h, best[0])
            free.remove(h)
    return out


def number(value) -> float | None:
    """'.412', '92 mph', '45%' and '' all show up in exports."""
    m = re.search(r"-?\d*\.?\d+", str(value if value is not None else "").replace(",", ""))
    return float(m.group()) if m else None


def height_inches(value) -> int | None:
    text = str(value or "").strip()
    m = re.match(r"^(\d)\s*(?:'|-|ft|’)\s*(\d{1,2})?", text)
    if m:
        return int(m.group(1)) * 12 + int(m.group(2) or 0)
    n = number(text)
    return int(n) if n and 58 <= n <= 84 else None


def _level(value) -> str | None:
    text = str(value or "").strip()
    return text.upper() if text.upper() in LEVELS else LEVEL_ALIASES.get(_clean(text))


def _outs_to_ip(ip: float) -> float:
    whole = int(ip)
    tenth = round((ip - whole) * 10)
    return whole + tenth / 3 if tenth in (1, 2) else ip


def _hitting(n: dict) -> tuple[float, dict] | None:
    ab, pa = n["ab"], n["pa"]
    if ab and n["h"] is not None:
        bb, hbp = n["bb"] or 0, n["hbp"] or 0
        pa = pa or ab + bb + hbp
        d, t, hr = n["doubles"] or 0, n["triples"] or 0, n["hr"] or 0
        tb = n["h"] + d + 2 * t + 3 * hr
        s = {"avg": n["h"] / ab, "obp": (n["h"] + bb + hbp) / (ab + bb + hbp), "slg": tb / ab, "iso": (tb - n["h"]) / ab}
    else:
        s = {k: (v / 1000 if v and v > 5 else v) for k, v in ((k, n[k]) for k in ("avg", "obp", "slg")) if v is not None}
        if "avg" in s and "slg" in s:
            s["iso"] = s["slg"] - s["avg"]
    if pa and n["so"] is not None:
        s["kPct"] = 100 * n["so"] / pa
    if pa and n["bb"] is not None:
        s["bbPct"] = 100 * n["bb"] / pa
    return (pa or ab or 0, s) if s else None


def _pitching(n: dict) -> tuple[float, dict] | None:
    if not n["ip"]:
        return None
    ip = _outs_to_ip(n["ip"])
    s = {k: n[k] for k in ("era", "whip") if n[k] is not None}
    if n["er"] is not None:
        s["era"] = 9 * n["er"] / ip
    if n["h_allowed"] is not None and n["bb_allowed"] is not None:
        s["whip"] = (n["h_allowed"] + n["bb_allowed"]) / ip
    bf = n["bf"] or (3 * ip + n["h_allowed"] + n["bb_allowed"] if n["h_allowed"] is not None and n["bb_allowed"] is not None else None)
    if bf and n["k"] is not None:
        s["kPct"] = 100 * n["k"] / bf
    if bf and n["bb_allowed"] is not None:
        s["bbPct"] = 100 * n["bb_allowed"] / bf
    if None not in (n["k"], n["bb_allowed"], n["hr_allowed"]):
        s["fip"] = (13 * n["hr_allowed"] + 3 * n["bb_allowed"] - 2 * n["k"]) / ip + 3.8
    return (ip, s) if s else None


def row_to_prospect(row: dict, where: str) -> tuple[dict | None, list[str]]:
    """One CSV row -> one app prospect, plus every problem found. Bad cells are dropped; bad rows are skipped."""
    problems = []
    n = {c: number(row.get(c)) for c in HITTING + PITCHING}
    name, level = (row.get("name") or "").strip(), _level(row.get("level"))
    if not name:
        return None, [f"{where}: no name, row skipped"]
    if not level:
        return None, [f"{where} {name}: level {row.get('level')!r} is not one of {', '.join(LEVELS)}, row skipped"]
    pos_text = re.split(r"[/,\s]+", (row.get("position") or "").strip().upper())[0]
    pos = POSITIONS.get(pos_text)
    if not pos:
        return None, [f"{where} {name}: position {row.get('position')!r} not recognised, row skipped"]
    age, year = number(row.get("age")), number(row.get("draft_year"))
    if year and year < 100:
        year += 2000
    if not year:
        return None, [f"{where} {name}: no draft_year, row skipped"]
    if age is not None and not 13 <= age <= 26:
        problems.append(f"{where} {name}: age {age} ignored")
        age = None
    tracking = {}
    for col, (metric, lo, hi) in TRACKING.items():
        v = number(row.get(col))
        if v is None:
            continue
        if lo <= v <= hi:
            tracking[metric] = v
        else:
            problems.append(f"{where} {name}: {col}={v} is outside {lo}-{hi}, ignored")
    kind = "pitcher" if pos in ("SP", "RP") else "hitter"
    is_hs = level in ("HS_PREP", "SHOWCASE")
    group = "HS" if is_hs else "JUCO" if level == "JUCO" else "COLLEGE"
    cls = str(row.get("class_year") or "").strip().upper()[:2]
    if cls not in ("FR", "SO", "JR", "SR"):
        cls = ["SR", "JR", "SO", "FR"][max(0, min(3, int(year) - config.NEXT_DRAFT_YEAR))] if is_hs else "SO"
    estimated = age is None
    if estimated:
        age = config.MODEL["referenceAges"][group][cls]
        problems.append(f"{where} {name}: no age, using the class average of {age}")
    line = (_pitching if kind == "pitcher" else _hitting)(n)
    state = (row.get("state_region") or "").strip().upper()[:2] or None
    if not line and not tracking:
        return None, problems + [f"{where} {name}: no stats and no tracking data, row skipped"]
    hand = lambda v: v.strip().upper()[:1] if v and v.strip().upper()[:1] in ("L", "R", "S", "B") else None  # noqa: E731
    p = {
        "id": "am-" + re.sub(r"[^a-z0-9]+", "-", f"{name}-{int(year)}".lower()).strip("-"),
        "name": name, "source": "amateur", "draftYear": int(year), "classYear": cls, "level": level, "kind": kind, "position": pos,
        "school": (row.get("school") or "").strip() or "Unknown school", "state": state, "commitment": (row.get("commitment") or "").strip() or None,
        "bats": hand(row.get("bats")), "throws": hand(row.get("throws")) or {"LHP": "L", "RHP": "R"}.get(pos_text), "age": age, "ageEstimated": estimated,
        "heightIn": height_inches(row.get("height_in")), "weightLbs": number(row.get("weight_lbs")),
        "lines": [{"level": level, "label": f"{int(year)} class", "state": state, "n": round(line[0], 1), "stats": {k: round(v, 4) for k, v in line[1].items()}}] if line else [],
        "tracking": tracking,
    }
    return {k: v for k, v in p.items() if v is not None}, problems


def load_csv(path: Path) -> tuple[list[dict], list[str]]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        missing = {"name", "draft_year", "level", "position"} - set(reader.fieldnames or [])
        if missing:
            return [], [f"{path.name}: missing columns {', '.join(sorted(missing))}. Run the `map` command on it first."]
        rows = [row_to_prospect(r, f"{path.name}:{i}") for i, r in enumerate(reader, 2)]
    return [p for p, _ in rows if p], [m for _, ms in rows for m in ms]


def load_json(path: Path) -> tuple[list[dict], list[str]]:
    """JSON drop-ins are a list of objects with the template's column names."""
    rows = [row_to_prospect({k: "" if v is None else str(v) for k, v in r.items()}, f"{path.name}[{i}]") for i, r in enumerate(json.loads(path.read_text()))]
    return [p for p, _ in rows if p], [m for _, ms in rows for m in ms]


def load_folder(folder: Path = config.DROP_IN_DIR) -> tuple[list[dict], list[str]]:
    prospects, problems = {}, []
    for path in sorted(folder.glob("*.csv")) + sorted(folder.glob("*.json")):
        found, msgs = (load_csv if path.suffix == ".csv" else load_json)(path)
        problems += msgs
        for p in found:
            if p["id"] in prospects:  # the same player in two files: keep both stat lines and all tracking
                old = prospects[p["id"]]
                old["lines"] += p["lines"]
                old["tracking"] = {**old["tracking"], **p["tracking"]}
            else:
                prospects[p["id"]] = p
    return list(prospects.values()), problems


def map_file(src: Path, dest: Path, defaults: dict[str, str], ask=input, interactive=True) -> dict[str, str]:
    """Confirm the column mapping, then write the file out again in the standard schema."""
    with open(src, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        headers, rows = list(reader.fieldnames or []), list(reader)
    mapping = {c: h for c, (h, _) in suggest_mapping(headers).items()}
    if interactive:
        print("Matched columns (press Enter to accept, type another header, or '-' to drop):")
        for col, (h, score) in suggest_mapping(headers).items():
            answer = ask(f"  {col:14s} <- {h!r} ({score:.0f}%) ").strip()
            if answer == "-":
                mapping.pop(col)
            elif answer in headers:
                mapping[col] = answer
        unused = [h for h in headers if h not in mapping.values()]
        if unused:
            print("Not used:", ", ".join(unused))
        for col in ("name", "draft_year", "level", "position"):
            while col not in mapping and col not in defaults:
                answer = ask(f"  {col} is required. Type a header, or '=value' to use one value for every row: ").strip()
                if answer.startswith("="):
                    defaults[col] = answer[1:]
                elif answer in headers:
                    mapping[col] = answer
    missing = [c for c in ("name", "draft_year", "level", "position") if c not in mapping and c not in defaults]
    if missing:
        raise SystemExit(f"No column for {', '.join(missing)}. Pass --set {missing[0]}=VALUE or run without --yes.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, COLUMNS)
        w.writeheader()
        for r in rows:
            w.writerow({c: (r.get(mapping[c]) if c in mapping else "") or defaults.get(c, "") for c in COLUMNS})
    return mapping


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("map", help="turn a messy export into the DiamondOS template")
    m.add_argument("file", type=Path)
    m.add_argument("--out", type=Path)
    m.add_argument("--set", action="append", default=[], metavar="COLUMN=VALUE", help="one value for every row, e.g. level=HS_PREP")
    m.add_argument("--yes", action="store_true", help="accept the suggested mapping without questions")
    c = sub.add_parser("check", help="validate a clean file")
    c.add_argument("file", type=Path)
    a = ap.parse_args(argv)
    if a.cmd == "map":
        bad = [s for s in a.set if "=" not in s or s.split("=", 1)[0] not in COLUMNS]
        if bad:
            ap.error(f"--set needs COLUMN=VALUE with a template column, got {bad[0]!r}")
        dest = a.out or config.DROP_IN_DIR / f"{a.file.stem}_mapped.csv"
        mapping = map_file(a.file, dest, dict(s.split("=", 1) for s in a.set), interactive=not a.yes)
        print(f"Mapped {len(mapping)} columns -> {dest}")
    else:
        dest = a.file
    found, problems = (load_json if dest.suffix == ".json" else load_csv)(dest)
    print(*problems, sep="\n")
    print(f"{len(found)} prospects ready")
    return 0 if found else 1


if __name__ == "__main__":
    sys.exit(main())
