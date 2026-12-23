"""NCAA Division I season totals.

Source: SportsDataverse release assets (free, no key), which are per-game box scores captured from
stats.ncaa.org. We aggregate them to season lines, tag each conference with its competition tier and
attach class year from the rosters.

Quirk worth knowing: `team_id` in the box scores is a per-contest id, not a school id. Each box score
also carries a team-total row whose `name` is the school name; that row is how a contest side is
resolved to a school, and it has to be dropped before players are summed.
"""
from __future__ import annotations

import io
import logging

import numpy as np
import pandas as pd

from .. import config
from ..http_client import HttpClient
from ..processors.entity_matcher import normalize_name

log = logging.getLogger("diamondos.ncaa")

RELEASES = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download"
TEAM_LOOKUP = "https://raw.githubusercontent.com/sportsdataverse/baseballr-data/main/ncaa/teams_info/ncaa_team_lookup.csv"
MIN_PA, MIN_IP = 100, 25

BAT = ["ab", "h", "2b", "3b", "hr", "bb", "hbp", "sf", "sh", "k", "sb"]
PIT = ["h", "er", "bb", "so", "bf", "hr_a", "hb"]


def innings_to_outs(ip) -> int:
    """'6.2' means six innings and two outs."""
    try:
        whole, _, part = str(ip).partition(".")
        return int(whole) * 3 + (int(part[:1]) if part else 0)
    except ValueError:
        return 0


def fetch_raw(client: HttpClient, season: int):
    ttl = config.CACHE_TTL["weekly"]

    def pq(name):
        return pd.read_parquet(io.BytesIO(client.get(f"{RELEASES}/ncaa_baseball_{name}/ncaa_baseball_{name}_{season}.parquet", ttl=ttl)))

    lookup = pd.read_csv(io.BytesIO(client.get(TEAM_LOOKUP, ttl=ttl)), dtype={"season_team_id": str})
    return pq("player_stats"), pq("rosters"), lookup[lookup["year"] == season]


def _with_school(stats: pd.DataFrame, lookup: pd.DataFrame) -> pd.DataFrame:
    schools = set(lookup["team_name"])
    totals = stats["name"].isin(schools)
    side = stats[totals].drop_duplicates(["contest_id", "team_id"]).set_index(["contest_id", "team_id"])["name"].rename("school")
    return stats[~totals].join(side, on=["contest_id", "team_id"]).dropna(subset=["school"])


def season_lines(stats: pd.DataFrame, rosters: pd.DataFrame, lookup: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(hitters, pitchers), one row per player season."""
    df = _with_school(stats, lookup)
    df = df.assign(key=df["name"].map(normalize_name))
    df = df[df["key"] != ""]
    ids = ["school", "key"]

    bat = df[df["category"] == "batting"].copy()
    bat[BAT] = bat[BAT].apply(pd.to_numeric, errors="coerce").fillna(0)
    h = bat.groupby(ids)[BAT].sum()
    h["name"] = bat.groupby(ids)["name"].first()
    played = bat[~bat["position"].fillna("").str.upper().isin(["", "PH", "PR", "DH", "P"])]
    h["position"] = played.groupby(ids)["position"].agg(lambda s: s.str.split("/").str[0].str.upper().mode().iat[0])
    h["pa"] = h[["ab", "bb", "hbp", "sf", "sh"]].sum(axis=1)
    h = h[h["pa"] > 0]
    ab = h["ab"].replace(0, np.nan)
    singles = h["h"] - h["2b"] - h["3b"] - h["hr"]
    h["avg"] = h["h"] / ab
    h["obp"] = (h["h"] + h["bb"] + h["hbp"]) / (h["ab"] + h["bb"] + h["hbp"] + h["sf"]).replace(0, np.nan)
    h["slg"] = (singles + 2 * h["2b"] + 3 * h["3b"] + 4 * h["hr"]) / ab
    h["iso"] = h["slg"] - h["avg"]
    h["kPct"], h["bbPct"] = 100 * h["k"] / h["pa"], 100 * h["bb"] / h["pa"]

    pit = df[df["category"] == "pitching"].copy()
    pit[PIT] = pit[PIT].apply(pd.to_numeric, errors="coerce").fillna(0)
    pit["outs"] = pit["ip"].map(innings_to_outs)
    p = pit.groupby(ids)[PIT + ["outs"]].sum()
    p["name"] = pit.groupby(ids)["name"].first()
    p["g"] = pit.groupby(ids).size()
    p = p[(p["outs"] > 0) & (p["bf"] > 0)]
    p["ip"] = p["outs"] / 3
    p["era"] = 9 * p["er"] / p["ip"]
    p["whip"] = (p["h"] + p["bb"]) / p["ip"]
    p["kPct"], p["bbPct"] = 100 * p["so"] / p["bf"], 100 * p["bb"] / p["bf"]
    core = (13 * p["hr_a"] + 3 * (p["bb"] + p["hb"]) - 2 * p["so"]) / p["ip"]
    league_core = (13 * p["hr_a"].sum() + 3 * (p["bb"].sum() + p["hb"].sum()) - 2 * p["so"].sum()) / p["ip"].sum()
    p["fip"] = core + 9 * p["er"].sum() / p["ip"].sum() - league_core  # constant set so league FIP = league ERA

    schools = lookup.drop_duplicates("team_name").set_index("team_name")[["conference", "division", "season_team_id"]]
    names = schools.reset_index().dropna(subset=["season_team_id"]).set_index("season_team_id")["team_name"]
    ros = rosters.assign(school=rosters["team_id"].astype(str).map(names), key=rosters["player_name"].map(normalize_name))
    ros = ros.dropna(subset=["school"]).drop_duplicates(ids).set_index(ids)[["player_class", "height", "hometown", "high_school", "player_id"]]
    out = []
    for frame in (h, p):
        f = frame.join(ros).reset_index().join(schools, on="school")
        f = f[f["division"] == 1].copy()
        f["tier"] = [config.conference_tier(c, school=s) for c, s in zip(f["conference"], f["school"])]
        out.append(f)
    log.info("NCAA: %d hitters, %d pitchers; %.0f%% matched to a roster", len(out[0]), len(out[1]), 100 * pd.concat(out)["player_class"].notna().mean())
    return out[0], out[1]


def tier_baselines(hitters: pd.DataFrame, pitchers: pd.DataFrame) -> dict:
    """Mean and SD of every translated stat among qualified players, per tier."""
    out: dict = {}
    for kind, frame, qual in (("hitter", hitters[hitters["pa"] >= MIN_PA], "pa"), ("pitcher", pitchers[pitchers["ip"] >= MIN_IP], "ip")):
        for tier, g in frame.groupby("tier"):
            out.setdefault(tier, {})[kind] = {
                s: {"mean": round(float(g[s].mean()), 4), "sd": round(float(g[s].std()), 4), "n": int(len(g))}
                for s in config.MODEL["stats"][kind]
            }
    return out


def first_seasons(client: HttpClient, years) -> dict[tuple[str, str], int]:
    """(name key, home state) -> first year on an NCAA roster, which separates redshirts from true freshmen."""
    first: dict[tuple[str, str], int] = {}
    for year in sorted(years, reverse=True):
        r = pd.read_parquet(io.BytesIO(client.get(f"{RELEASES}/ncaa_baseball_rosters/ncaa_baseball_rosters_{year}.parquet", ttl=config.CACHE_TTL["weekly"])))
        first.update(dict.fromkeys(zip(r["player_name"].map(normalize_name), home_state(r["hometown"])), year))
    return first


def home_state(hometown: pd.Series) -> pd.Series:
    """'Damascus, MD' -> 'MD'."""
    text = hometown.fillna("").astype(str)
    return text.str.rsplit(",", n=1).str[-1].str.strip().str.upper().where(text.str.contains(","), "")


def fetch(client: HttpClient, season: int = config.NCAA_SEASON):
    return season_lines(*fetch_raw(client, season))
