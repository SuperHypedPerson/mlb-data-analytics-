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
from .fetchers import amateur_csv_loader, mlb_stats_api, ncaa_college, open_datasets, prep_lists, statcast_savant
from .http_client import HttpClient, SourceUnavailable
from .processors import draft_model, team_needs_builder

log = logging.getLogger("diamondos")
STEPS = ("ncaa", "prospects", "statcast", "teams", "draft", "milb", "amateur", "discovery")
CLASS = {"Fr.": "FR", "So.": "SO", "Jr.": "JR", "Sr.": "SR"}
POSITION = {"LF": "COF", "RF": "COF", "OF": "COF", "PH": "1B", "PR": "COF", "DH": "1B", "P": "1B"}
PREP_POSITION = {"RHP": "SP", "LHP": "SP", "P": "SP", "TWP": "SP", "IF": "SS", "OF": "COF", "LF": "COF", "RF": "COF", "DH": "1B"}


def write(name: str, data, indent: int | None = 1) -> None:
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path = config.OUTPUT_DIR / name
    partial = path.with_suffix(".part")
    partial.write_text(json.dumps(data, indent=indent, ensure_ascii=False, allow_nan=False) + "\n")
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
    """Competition-tier baselines for the translation engine. The players themselves come from the prospects step."""
    hitters, pitchers = ncaa_college.fetch(client, args.ncaa_season)
    baselines = ncaa_college.tier_baselines(hitters, pitchers)
    update_baselines("tiers", baselines)
    return {"source": f"SportsDataverse NCAA box scores, {args.ncaa_season} season", "rows": len(hitters) + len(pitchers), "exported": len(baselines)}


def draft_sources(client: HttpClient, season: int, draft: int) -> tuple[draft_model.Sources, dict, dict]:
    """(what the draft model reads, showcase players by year, bios by MLB id)"""
    seasons = {}
    for y in range(config.FIRST_STATS_SEASON, season + 1):
        hitters, pitchers = ncaa_college.fetch(client, y)
        seasons[y] = {"hitter": hitters, "pitcher": pitchers}
    lists = {y: mlb_stats_api.prospect_list(client, y) for y in range(config.FIRST_DRAFT_LIST, draft + 1)}
    summer = {y: [p for p in mlb_stats_api.event_players(client, mlb_stats_api.COLLEGE_SPORT, y) if p["league"] not in (None, "CBB")]
              for y in range(config.FIRST_STATS_SEASON - 2, season + 1)}
    showcases = {y: mlb_stats_api.event_players(client, mlb_stats_api.HIGH_SCHOOL_SPORT, y) for y in range(config.FIRST_ROSTER_SEASON, draft)}
    ids = {p["mlb_id"] for group in (summer, showcases) for players in group.values() for p in players}
    ids |= {p["mlb_id"] for y in range(config.FIRST_STATS_SEASON, draft + 1) for p in lists[y]}
    bios = mlb_stats_api.people(client, ids)
    summer = {y: [{**bios[p["mlb_id"]], "league": p["league"]} for p in players if p["mlb_id"] in bios] for y, players in summer.items()}
    first = ncaa_college.first_seasons(client, range(config.FIRST_ROSTER_SEASON, season + 1))
    return draft_model.Sources(seasons, lists, summer, first, {i for i, b in bios.items() if b["signed"]}), showcases, bios


def step_prospects(client: HttpClient, args) -> dict:
    """The board: everyone eligible for the next draft whose record matches players who were picked before."""
    season, draft = args.ncaa_season, config.NEXT_DRAFT_YEAR
    src, showcases, bios = draft_sources(client, season, draft)
    result = draft_model.run(src, season, draft)
    scored = result["scored"]
    board = scored[scored["chance"] >= draft_model.POOL].sort_values("chance", ascending=False)
    write("draft_prospects.json", [_college_prospect(r, result["bars"], season, draft) for r in board.to_dict("records")], indent=None)

    entries, lists = prep_lists.load()
    prep = draft_model.prep_odds(entries, showcases, bios, src.lists, draft)
    if prep:
        players = [p for p in (_listed_prep(p, lists, draft) for p in prep["players"]) if p]
        used = [e["source"] for p in prep["players"] for e in p["lists"]]
        high_school = {"basis": "rank", "ranking": lists[prep["source"]]["label"], **{k: prep[k] for k in ("drafts", "bands", "unranked", "tests")},
                       "sources": [{**v, "players": used.count(k)} for k, v in lists.items() if k in used], "noPosition": len(prep["players"]) - len(players)}
    else:
        event = draft_model.high_school(showcases, bios, src.lists, draft)
        players = [_prep_prospect(b, event["rate"], "event", draft) for b in event["players"]]
        high_school = {"basis": "event", **{k: v for k, v in event.items() if k != "players"}}
    write("draft_prospects_hs.json", players)

    past = result["lookback"].head(200)
    write("draft_model.json", {
        "draft": draft, "season": season, "learnedFrom": result["past"], "eligible": len(scored), "onBoard": len(board),
        "cutoffs": {"likely": draft_model.LIKELY, "bubble": draft_model.BUBBLE, "board": draft_model.POOL},
        "bars": result["bars"], "tests": result["tests"], "highSchool": {**high_school, "onBoard": len(players)},
        "lookback": [{"name": _clean_name(r["name"]), "school": r["school"], "position": _position(r), "chance": round(r["chance"], 3),
                      "round": r["round"] if r["drafted"] else None} for r in past.to_dict("records")],
    })
    return {"source": "MLB draft lists and showcase rosters, SportsDataverse NCAA box scores", "rows": len(scored), "exported": len(board) + len(players)}


def _position(r: dict) -> str:
    if r["kind"] == "pitcher":
        return "SP" if r["ip"] / r["g"] >= 3 else "RP"
    return POSITION.get(r["position"], r["position"]) if isinstance(r["position"], str) else "1B"


def _college_prospect(r: dict, bars: dict, season: int, draft: int) -> dict:
    kind, before = r["kind"], draft > season
    cls = CLASS[r["player_class"]]
    if before:  # last spring's sophomore is this spring's junior
        cls = {"FR": "SO", "SO": "JR"}.get(cls, "SR")
    volume = r[draft_model.VOLUME[kind]]
    stats = {s: round(float(r[s]), 4) for s in config.MODEL["stats"][kind] if pd.notna(r[s])}
    extra = {"hr": int(r["hr"]), "sb": int(r["sb"])} if kind == "hitter" else {"so": int(r["so"]), "g": int(r["g"])}
    age_known = pd.notna(r["age"])
    checks = draft_model.check_bars(r, bars)
    p = {
        "id": f"ncaa-{r['player_id']}", "name": _clean_name(r["name"]), "source": "prospects", "draftYear": draft, "classYear": cls, "level": "NCAA_D1",
        "kind": kind, "position": _position(r), "school": r["school"], "conference": r["conference"], "state": r["state"] if re.fullmatch(r"[A-Z]{2}", r["state"]) else None,
        "age": round(float(r["age"]), 1) if age_known else config.MODEL["referenceAges"]["COLLEGE"][cls], "ageEstimated": None if age_known else True,
        "heightIn": mlb_stats_api.parse_height(r["height"]),
        "lines": [{"level": "NCAA_D1", "label": str(season), "conference": r["conference"], "school": r["school"], "n": round(float(volume), 1), "stats": stats, "extra": extra}],
        "tracking": {},
        "draft": {"basis": "stats", "chance": round(r["chance"], 3), "topTen": round(r["early"], 3), "verdict": draft_model.verdict(r["chance"]),
                  "group": r["group"], "bars": checks, "why": [{"label": k, "effect": v} for k, v in r["why"].items() if abs(v) >= 0.05], "lastPick": r["lastPick"]},
    }
    return {k: v for k, v in p.items() if v is not None}


def _prep_prospect(b: dict, chance: float, basis: str, draft: int, **outlook) -> dict:
    position = PREP_POSITION.get(b["position"], b["position"])
    p = {
        "id": f"mlb-{b['mlb_id']}" if b.get("mlb_id") else f"hs-{draft_model.normalize_name(b['name']).replace(' ', '-')}",
        "name": b["name"], "source": "prospects", "draftYear": draft, "classYear": "SR", "level": "HS_PREP",
        "kind": "pitcher" if position == "SP" else "hitter", "position": position, "school": b.get("school") or "High school", "state": b["state"] or None,
        "commitment": b.get("commitment"), "bats": b["bats"], "throws": b["throws"],
        "age": round(draft_model.draft_age(b["birth_date"], draft), 1) if b.get("birth_date") else config.MODEL["referenceAges"]["HS"]["SR"],
        "ageEstimated": None if b.get("birth_date") else True, "heightIn": b["height_in"], "weightLbs": b["weight_lbs"], "lines": [], "tracking": {},
        "draft": {"basis": basis, "chance": round(chance, 3), "verdict": draft_model.verdict(chance), "bars": [], "why": [], **outlook},
    }
    return {k: v for k, v in p.items() if v is not None}


def _listed_prep(p: dict, sources: dict, draft: int) -> dict | None:
    """A merged high school player for the app. The first list to give a detail wins; None if nobody gives a position."""
    pick = lambda field: next((e[field] for e in p["lists"] if e.get(field)), None) or (p["bio"] or {}).get(field)
    details = {k: pick(k) for k in ("school", "state", "position", "height_in", "weight_lbs", "bats", "throws", "commitment", "birth_date", "mlb_id")}
    if not details["position"]:
        return None
    lists = [{"label": sources[e["source"]]["label"], "url": sources[e["source"]]["url"], **({"rank": e["rank"]} if e["rank"] else {})} for e in p["lists"]]
    if p["showcase"]:
        lists.append({"label": "MLB High School All-American Game" if p["allAmerican"] else "Showcase scored by MLB"})
    graded = next((e for e in p["lists"] if e["grades"]), None)
    extra = {"rank": p["rank"], "lists": lists, "showcase": _showcase_line(p["showcase"]),
             "tools": graded and {"by": sources[graded["source"]]["label"], "url": sources[graded["source"]]["url"], "grades": graded["grades"]}}
    return _prep_prospect({"name": p["name"], **details}, p["chance"], "rank" if p["rank"] else "roster", draft, **{k: v for k, v in extra.items() if v})


def _showcase_line(rows: list[dict]) -> dict:
    total = lambda group, field: sum(r[group].get(field) or 0 for r in rows if group in r)
    out = {}
    if total("hitting", "plateAppearances"):
        out["hitting"] = {k: total("hitting", f) for k, f in {"pa": "plateAppearances", "ab": "atBats", "h": "hits", "hr": "homeRuns", "bb": "baseOnBalls", "so": "strikeOuts"}.items()}
    if total("pitching", "battersFaced"):
        out["pitching"] = {k: total("pitching", f) for k, f in {"outs": "outs", "h": "hits", "er": "earnedRuns", "bb": "baseOnBalls", "so": "strikeOuts"}.items()}
    return out


def _clean_name(name: str) -> str:
    return " ".join(w.capitalize() if w.isupper() and len(w) > 2 else w for w in _display(name).split())


def _display(name: str) -> str:
    last, _, first = name.partition(", ")
    return f"{first} {last}" if first else name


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
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    client = HttpClient(offline=args.offline)
    manifest = read("manifest.json", {"steps": {}})
    failed = 0
    # Draft history runs first because the team step uses it.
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
