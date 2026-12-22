"""Run the pipeline and write JSON into src/data/generated/ for the app.

    python -m data_pipeline.export_to_app                 # everything
    python -m data_pipeline.export_to_app --only ncaa     # one step
    python -m data_pipeline.export_to_app --offline       # cached data only

Each step stands alone. If a source is down, that step is reported as skipped and the file from the last
good run stays in place.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import re
import sys

import pandas as pd

from . import config
from .fetchers import amateur_csv_loader, mlb_stats_api, ncaa_college, open_datasets, statcast_savant
from .http_client import HttpClient, SourceUnavailable
from .processors import entity_matcher, normalizer, team_needs_builder

log = logging.getLogger("diamondos")
STEPS = ("ncaa", "statcast", "teams", "draft", "milb", "amateur", "discovery")
CLASS = {"Fr.": "FR", "So.": "SO", "Jr.": "JR", "Sr.": "SR"}
POSITION = {"LF": "COF", "RF": "COF", "OF": "COF", "PH": "1B", "PR": "COF", "DH": "1B", "P": "1B"}


def write(name: str, data) -> None:
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path = config.OUTPUT_DIR / name
    partial = path.with_suffix(".part")
    partial.write_text(json.dumps(data, indent=1, ensure_ascii=False, allow_nan=False) + "\n")
    partial.replace(path)


def read(name: str, default):
    path = config.OUTPUT_DIR / name
    return json.loads(path.read_text()) if path.exists() else default


def update_baselines(section: str, values: dict) -> None:
    b = read("baselines.json", {})
    for key, sub in values.items():
        b.setdefault(section, {}).setdefault(key, {}).update(sub)
    write("baselines.json", b)


def step_ncaa(client: HttpClient, args) -> dict:
    hitters, pitchers = ncaa_college.fetch(client, args.ncaa_season)
    update_baselines("tiers", ncaa_college.tier_baselines(hitters, pitchers))
    baselines = normalizer.load_baselines()
    prospects = []
    for kind, frame, vol, minimum in (("hitter", hitters, "pa", ncaa_college.MIN_PA), ("pitcher", pitchers, "ip", ncaa_college.MIN_IP)):
        # A sophomore this spring is a draft-eligible junior next spring; a freshman is a year behind.
        for r in frame[(frame[vol] >= minimum) & frame["player_class"].isin(["So.", "Fr."])].to_dict("records"):
            sophomore = r["player_class"] == "So."
            cls = "JR" if sophomore else "SO"
            if kind == "pitcher":
                pos = "SP" if r["ip"] / r["g"] >= 3 else "RP"
            else:
                pos = POSITION.get(r["position"], r["position"]) if isinstance(r["position"], str) else "1B"
            home = str(r["hometown"] or "")
            state = home.rsplit(",", 1)[-1].strip().upper() if "," in home else ""
            stats = {s: round(float(r[s]), 4) for s in config.MODEL["stats"][kind] if pd.notna(r[s])}
            extra = {"hr": int(r["hr"]), "sb": int(r["sb"])} if kind == "hitter" else {"so": int(r["so"]), "g": int(r["g"])}
            p = {
                "id": f"ncaa-{r['player_id']}", "name": " ".join(w.capitalize() if w.isupper() and len(w) > 2 else w for w in _display(r["name"]).split()),
                "source": "ncaa", "draftYear": args.ncaa_season + (1 if sophomore else 2), "classYear": cls, "level": "NCAA_D1", "kind": kind, "position": pos,
                "school": r["school"], "conference": r["conference"], "age": config.MODEL["referenceAges"]["COLLEGE"][cls], "ageEstimated": True,
                "heightIn": mlb_stats_api.parse_height(r["height"]),
                "lines": [{"level": "NCAA_D1", "label": str(args.ncaa_season), "conference": r["conference"], "school": r["school"], "n": round(float(r[vol]), 1), "stats": stats, "extra": extra}],
                "tracking": {},
            }
            if re.fullmatch(r"[A-Z]{2}", state):
                p["state"] = state
            p["_d1e"] = normalizer.translate_prospect(p, baselines)["d1eScore"]
            prospects.append({k: v for k, v in p.items() if v is not None})
    prospects, removed = _drop_signed(prospects)
    prospects.sort(key=lambda p: -p["_d1e"])
    keep, quota = [], {}
    for p in prospects:
        key = (p["draftYear"], p["kind"])
        limit = args.max_ncaa // 3 if p["classYear"] == "JR" else args.max_ncaa // 6
        if quota.get(key, 0) < limit:
            quota[key] = quota.get(key, 0) + 1
            p.pop("_d1e")
            keep.append(p)
    write("ncaa_prospects.json", keep)
    return {"source": f"SportsDataverse NCAA box scores, {args.ncaa_season} season", "rows": len(hitters) + len(pitchers), "exported": len(keep), "removedAsDrafted": removed}


def _display(name: str) -> str:
    last, _, first = name.partition(", ")
    return f"{first} {last}" if first else name


def _drop_signed(prospects: list[dict]) -> tuple[list[dict], int]:
    """Remove players already in pro ball: signed draftees when draft history is available, and ranked farm prospects."""
    history = [d for d in read("draft_history.json", []) if d.get("signing_bonus")]
    teams = json.loads((config.APP_DATA_DIR / "teams.json").read_text())["teams"]
    pros = [{"name": p["name"]} for t in teams for p in t["topProspects"]]  # catches the best ones without the draft endpoint
    hits = entity_matcher.match_entities(prospects, history + pros, threshold=90)
    return [p for i, p in enumerate(prospects) if i not in hits], len(hits)


def step_statcast(client: HttpClient, args) -> dict:
    r = statcast_savant.fetch(client, args.mlb_season, args.games)
    update_baselines("mlbTracking", r["baselines"])
    twins = []
    for kind, frame, metrics in (("hitter", r["hitters"], ["ev90", "maxEv", "barrelPct", "contactPct", "chasePct"]),
                                 ("pitcher", r["pitchers"], ["fbVeloAvg", "fbVeloMax", "ivb", "hbAbs", "spinRate", "vaa", "extension", "whiffPct", "zonePct"])):
        frame = frame.dropna(subset=metrics + ["name"])
        for mlb_id, row in frame.iterrows():
            twins.append({"id": int(mlb_id), "name": row["name"], "kind": kind, "metrics": {m: round(float(row[m]), 2) for m in metrics}})
    write("mlb_metric_vectors.json", twins)
    return {"source": r["source"], "rows": r["pitches"], "exported": len(twins)}


def step_teams(client: HttpClient, args) -> dict:
    teams, players, source = mlb_stats_api.teams_and_rosters(client, args.mlb_season)
    by_id = {t["id"]: t["abbr"] for t in teams}
    picks = [{**d, "team_abbr": by_id.get(d["team_id"])} for d in read("draft_history.json", [])]
    needs = team_needs_builder.build_needs(players, picks)
    write("mlb_teams.json", [{**t, "needs": needs[t["abbr"]]} for t in sorted(teams, key=lambda t: t["abbr"])])
    return {"source": source, "rows": len(players), "exported": len(teams), "usedDraftHistory": bool(picks)}


def step_draft(client: HttpClient, args) -> dict:
    last = config.NEXT_DRAFT_YEAR - 1
    history = mlb_stats_api.draft_history(client, list(range(last - 3, last + 1)))
    if not history:
        raise SourceUnavailable("no draft class could be downloaded")
    write("draft_history.json", history)
    return {"source": "statsapi.mlb.com", "rows": len(history), "exported": len(history)}


def step_milb(client: HttpClient, args) -> dict:
    base = mlb_stats_api.milb_baselines(client, args.mlb_season)
    write("pro_baselines.json", base)
    return {"source": "statsapi.mlb.com", "rows": sum(k["kPct"]["n"] for v in base.values() for k in v.values()), "exported": len(base)}


def step_amateur(client: HttpClient, args) -> dict:
    prospects, problems = amateur_csv_loader.load_folder()
    for msg in problems:
        log.warning(msg)
    write("amateur_prospects.json", prospects)
    return {"source": "data_pipeline/drop_in", "rows": len(prospects), "exported": len(prospects), "problems": len(problems)}


def step_discovery(client: HttpClient, args) -> dict:
    found = open_datasets.discover(client)
    if not any(f["reachable"] for f in found):
        raise SourceUnavailable("the GitHub releases API could not be read")
    write("open_datasets.json", [{**f, "assets": f["assets"][:25], "total": len(f["assets"])} for f in found])
    return {"source": "GitHub releases", "rows": sum(len(f["assets"]) for f in found), "exported": sum(f["reachable"] for f in found)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", choices=STEPS, action="append", help="run one step; repeat for more")
    ap.add_argument("--offline", action="store_true", help="use cached responses only")
    ap.add_argument("--ncaa-season", type=int, default=config.NCAA_SEASON)
    ap.add_argument("--mlb-season", type=int, default=config.MLB_SEASON)
    ap.add_argument("--games", type=int, default=600, help="games to sample when Savant is unreachable")
    ap.add_argument("--max-ncaa", type=int, default=240, help="NCAA prospects to export")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    client = HttpClient(offline=args.offline)
    manifest = read("manifest.json", {"steps": {}})
    failed = 0
    # Draft history runs first because the NCAA and team steps use it.
    for step in sorted(args.only or STEPS, key=lambda s: ("draft", *STEPS).index(s)):
        now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        try:
            manifest["steps"][step] = {"status": "ok", "at": now, **globals()[f"step_{step}"](client, args)}
        except SourceUnavailable as e:
            failed += 1
            old = manifest["steps"].get(step, {})
            manifest["steps"][step] = {**old, "status": "stale" if old.get("exported") else "skipped", "reason": str(e), "triedAt": now}
        log.info("%s: %s", step, manifest["steps"][step])
    write("manifest.json", manifest)
    print(f"\n{len(args.only or STEPS) - failed} steps finished, {failed} skipped. Output: {config.OUTPUT_DIR.relative_to(config.REPO_DIR)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
