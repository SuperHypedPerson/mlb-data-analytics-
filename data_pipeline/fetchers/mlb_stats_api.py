"""Official MLB data: teams, rosters, draft classes and MiLB reference stats.

Primary: the public JSON at statsapi.mlb.com (no key).
Fallback for teams and rosters: SportsDataverse's daily capture of the same API's game feeds on GitHub.
The draft and MiLB endpoints have no open mirror, so those steps are skipped when the API is unreachable.
"""
from __future__ import annotations

import gzip
import io
import json
import logging

import pandas as pd

from .. import config
from ..http_client import HttpClient, SourceUnavailable

log = logging.getLogger("diamondos.mlb")

API = "https://statsapi.mlb.com/api/v1"
RAW = "https://raw.githubusercontent.com/sportsdataverse/baseballr-mlb-raw/main/mlb/raw"


def _json(client: HttpClient, path: str, ttl="daily", **params) -> dict:
    return json.loads(client.get(f"{API}/{path}", params or None, ttl=config.CACHE_TTL[ttl]))


def parse_height(text) -> int | None:
    """6' 1\" -> 73"""
    digits = [int(x) for x in "".join(c if c.isdigit() else " " for c in str(text or "")).split()]
    return digits[0] * 12 + (digits[1] if len(digits) > 1 else 0) if digits else None


def _num(x) -> float | None:
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _team(t: dict) -> dict:
    return {"id": t["id"], "name": t["name"], "abbr": t["abbreviation"], "league": t["league"]["name"], "division": t["division"]["name"]}


def _player(team: str, person: dict, pos: str, bat: dict, pit: dict) -> dict:
    return {
        "team": team, "id": person["id"], "name": person["fullName"], "position": pos, "age": person.get("currentAge"),
        "pa": _num(bat.get("plateAppearances")) or 0, "ops": _num(bat.get("ops")),
        "ip": _num(pit.get("inningsPitched")) or 0, "era": _num(pit.get("era")),
        "gs": _num(pit.get("gamesStarted")) or 0, "g": _num(pit.get("gamesPitched")) or 0,
    }


def manifest(client: HttpClient, season: int) -> pd.DataFrame:
    m = pd.read_csv(io.BytesIO(client.get(f"{RAW}/manifest/{season}.csv")))
    m = m[(m["game_type"] == "R") & m["statsapi_path"].notna()]
    return m.drop_duplicates("game_pk").sort_values(["game_date", "game_pk"])


def game_feed(client: HttpClient, path: str) -> dict:
    return json.loads(gzip.decompress(client.get(f"{RAW}/{path}", ttl=config.CACHE_TTL["frozen"])))


def teams_and_rosters(client: HttpClient, season: int = config.MLB_SEASON) -> tuple[list[dict], list[dict], str]:
    try:
        return *_rosters_from_api(client, season), "statsapi.mlb.com"
    except SourceUnavailable as e:
        log.warning("MLB Stats API unavailable (%s); using the SportsDataverse game-feed mirror", e)
        return *_rosters_from_mirror(client, season), "SportsDataverse mirror of statsapi.mlb.com"


def _rosters_from_api(client, season):
    teams = [_team(t) for t in _json(client, "teams", "weekly", sportId=1, season=season)["teams"]]
    players = []
    for t in teams:
        hydrate = f"person(stats(type=season,season={season},group=[hitting,pitching]))"
        for r in _json(client, f"teams/{t['id']}/roster", rosterType="40Man", hydrate=hydrate)["roster"]:
            stats = {"hitting": {}, "pitching": {}}
            for s in r["person"].get("stats", []):
                if s.get("splits"):
                    stats[s["group"]["displayName"]] = s["splits"][-1]["stat"]
            players.append(_player(t["abbr"], r["person"], r["position"]["abbreviation"], stats["hitting"], stats["pitching"]))
    return teams, players


def _rosters_from_mirror(client, season):
    """The box score of a team's last game lists its roster with season-to-date stats."""
    m = manifest(client, season)
    teams, players = {}, {}
    for abbr in sorted(set(m["home_abbr"]) | set(m["away_abbr"])):
        for path in m[(m["home_abbr"] == abbr) | (m["away_abbr"] == abbr)]["statsapi_path"].tail(5):  # five games covers the rotation
            feed = game_feed(client, path)
            for side in ("home", "away"):
                t = _team(feed["gameData"]["teams"][side])
                if t["abbr"] != abbr:
                    continue
                teams[abbr] = t
                for pl in feed["liveData"]["boxscore"]["teams"][side]["players"].values():
                    person = feed["gameData"]["players"].get(f"ID{pl['person']['id']}", pl["person"])
                    season_stats = pl.get("seasonStats", {})
                    pos = person.get("primaryPosition", pl["position"])["abbreviation"]
                    players[abbr, person["id"]] = _player(abbr, person, pos, season_stats.get("batting", {}), season_stats.get("pitching", {}))
    return list(teams.values()), list(players.values())


def draft_class(client: HttpClient, year: int) -> list[dict]:
    """Every pick of one draft, flattened."""
    out = []
    for rnd in _json(client, f"draft/{year}", "weekly")["drafts"].get("rounds", []):
        for p in rnd["picks"]:
            if p.get("isPass") or not p.get("person"):
                continue
            person, school = p["person"], p.get("school", {})
            out.append({
                "year": year, "round": p.get("pickRound"), "pick": p.get("pickNumber"), "team": p["team"]["name"], "team_id": p["team"]["id"],
                "mlb_id": person["id"], "name": person["fullName"], "position": person.get("primaryPosition", {}).get("abbreviation"),
                "birth_date": person.get("birthDate"), "height_in": parse_height(person.get("height")), "weight_lbs": person.get("weight"),
                "bats": person.get("batSide", {}).get("code"), "throws": person.get("pitchHand", {}).get("code"),
                "school": school.get("name"), "school_class": school.get("schoolClass"), "state": school.get("state"),
                "slot_value": _num(p.get("pickValue")), "signing_bonus": _num(p.get("signingBonus")), "mlb_debut": person.get("mlbDebutDate"),
            })
    return out


def draft_history(client: HttpClient, years: list[int]) -> list[dict]:
    out = []
    for y in years:
        try:
            out += draft_class(client, y)
        except SourceUnavailable as e:
            log.warning("Draft %s skipped: %s", y, e)
    return out


STATES = dict(zip(
    ("Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,"
     "Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,"
     "New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,"
     "Virginia,Washington,West Virginia,Wisconsin,Wyoming").split(","),
    ("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV "
     "WI WY").split()))


def _bio(person: dict) -> dict:
    """Name variants, birth date and size. Some amateur records carry only an id."""
    return {
        "mlb_id": person["id"], "name": person.get("fullName"),
        "alt_name": f"{person.get('firstName', '')} {person.get('lastName', '')}".strip() or None,
        "birth_date": person.get("birthDate"), "state": STATES.get(person.get("birthStateProvince"), person.get("birthStateProvince")) or "",
        "height_in": parse_height(person.get("height")), "weight_lbs": person.get("weight"),
        "position": person.get("primaryPosition", {}).get("abbreviation"),
        "bats": person.get("batSide", {}).get("code"), "throws": person.get("pitchHand", {}).get("code"),
    }


def prospect_list(client: HttpClient, year: int) -> list[dict]:
    """Everyone MLB put on its list for one draft, picked or not. This is what makes "not drafted" knowable."""
    out: dict[int, dict] = {}
    for p in _json(client, f"draft/prospects/{year}", "weekly").get("prospects", []):
        school, home = p.get("school") or {}, (p.get("home") or {}).get("state")
        row = {**_bio(p["person"]), "school": school.get("name") or "", "school_class": school.get("schoolClass") or "",
               "rank": p.get("rank"), "drafted": bool(p.get("pickNumber")), "round": p.get("pickRound"), "pick": p.get("pickNumber")}
        if home:
            row["state"] = STATES.get(home, home)
        if row["mlb_id"] not in out or row["drafted"]:  # a few players are listed twice
            out[row["mlb_id"]] = row
    return list(out.values())


def people(client: HttpClient, ids) -> dict[int, dict]:
    """Bio plus `signed`, which is true when the player's current team belongs to an MLB organization."""
    ids, out = sorted(set(ids)), {}
    for i in range(0, len(ids), 150):
        for p in _json(client, "people", "weekly", personIds=",".join(map(str, ids[i:i + 150])), hydrate="currentTeam").get("people", []):
            out[p["id"]] = {**_bio(p), "signed": "parentOrgId" in (p.get("currentTeam") or {})}
    return out


COLLEGE_SPORT, HIGH_SCHOOL_SPORT = 22, 586


def event_players(client: HttpClient, sport: int, year: int) -> list[dict]:
    """One row per player and league (or showcase team) for the amateur events MLB scores itself, with the raw stat lines."""
    seen: dict[tuple, dict] = {}
    for group in ("hitting", "pitching"):
        data = _json(client, "stats", "weekly", stats="season", group=group, season=year, sportId=sport, playerPool="ALL", limit=5000)
        for s in (data.get("stats") or [{}])[0].get("splits", []):
            key = (s["player"]["id"], s.get("league", {}).get("name"), s.get("team", {}).get("name"))
            seen.setdefault(key, {"mlb_id": key[0], "league": key[1], "team": key[2]})[group] = s.get("stat", {})
    return list(seen.values())


def milb_baselines(client: HttpClient, season: int = config.MLB_SEASON) -> dict:
    """Mean and SD of qualified hitters and pitchers at MLB and each full-season minor league level."""
    out = {}
    for label, sport in {"MLB": 1, "AAA": 11, "AA": 12, "A+": 13, "A": 14}.items():
        out[label] = {}
        for group, kind in (("hitting", "hitter"), ("pitching", "pitcher")):
            data = _json(client, "stats", "weekly", stats="season", group=group, season=season, sportId=sport, playerPool="QUALIFIED", limit=2000)
            rows = []
            for s in data["stats"][0]["splits"]:
                st = s["stat"]
                pa = _num(st.get("plateAppearances" if kind == "hitter" else "battersFaced"))
                if not pa:
                    continue
                row = {"kPct": 100 * st["strikeOuts"] / pa, "bbPct": 100 * st["baseOnBalls"] / pa}
                for k in ("avg", "obp", "slg") if kind == "hitter" else ("era", "whip"):
                    row[k] = _num(st.get(k))
                rows.append(row)
            f = pd.DataFrame(rows, dtype=float)
            out[label][kind] = {c: {"mean": round(f[c].mean(), 4), "sd": round(f[c].std(), 4), "n": len(f)} for c in f}
    return out
