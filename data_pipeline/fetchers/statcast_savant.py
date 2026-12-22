"""MLB tracking baselines and per-player metric vectors.

Primary: Baseball Savant leaderboard CSVs for sprint speed, bat speed and pop time, and pitch-level
Statcast through pybaseball.
Fallback for pitch-level data: SportsDataverse's capture of MLB game feeds. It carries exit velocity,
launch angle, velocity, movement, spin and extension, but not sprint speed, bat speed or pop time.
"""
from __future__ import annotations

import datetime as dt
import io
import logging

import numpy as np
import pandas as pd

from .. import config
from ..http_client import HttpClient, SourceUnavailable
from . import mlb_stats_api

log = logging.getLogger("diamondos.statcast")
SAVANT = "https://baseballsavant.mlb.com"
MIN_BBE, MIN_FASTBALLS, MIN_PITCHES = 40, 60, 150

SWING = {"S", "W", "F", "T", "L", "O", "M", "Q", "X", "D", "E", "R"}
WHIFF = {"S", "W", "M", "Q"}  # swinging, blocked, missed bunt, pitchout swing
_SAVANT_DESCRIPTIONS = {
    "swinging_strike": "S", "swinging_strike_blocked": "W", "foul": "F", "foul_tip": "T", "hit_into_play": "X",
    "called_strike": "C", "ball": "B", "blocked_ball": "B", "missed_bunt": "M", "foul_bunt": "L", "hit_by_pitch": "H", "pitchout": "P",
}


def is_barrel(ev, la):
    """Statcast's barrel: 98+ mph in a launch window that opens from 26-30 degrees at 98 to 8-50 at 116."""
    x = np.clip(ev, 98, 116) - 98
    return (ev >= 98) & (la >= np.maximum(8, 26 - x)) & (la <= np.minimum(50, 30 + x * 1.2))


def vertical_approach_angle(vy0, vz0, ay, az):
    """Degrees at the front of the plate, from the 50-foot release-frame velocity and acceleration."""
    vy_f = -np.sqrt(vy0**2 - 2 * ay * (50 - 17 / 12))
    t = (vy_f - vy0) / ay
    return -np.degrees(np.arctan((vz0 + az * t) / vy_f))


def _feed_pitches(feed: dict) -> list[dict]:
    rows = []
    for play in feed["liveData"]["plays"]["allPlays"]:
        for e in play["playEvents"]:
            pd_ = e.get("pitchData")
            if not e.get("isPitch") or not pd_ or "startSpeed" not in pd_:
                continue
            br, co, hit = pd_.get("breaks", {}), pd_.get("coordinates", {}), e.get("hitData", {})
            rows.append({
                "batter": play["matchup"]["batter"]["id"], "batter_name": play["matchup"]["batter"]["fullName"],
                "pitcher": play["matchup"]["pitcher"]["id"], "pitcher_name": play["matchup"]["pitcher"]["fullName"],
                "type": e["details"].get("type", {}).get("code"), "code": e["details"].get("code"), "zone": pd_.get("zone"),
                "velo": pd_["startSpeed"], "ivb": br.get("breakVerticalInduced"), "hb": br.get("breakHorizontal"),
                "spin": br.get("spinRate"), "ext": pd_.get("extension"),
                "vy0": co.get("vY0"), "vz0": co.get("vZ0"), "ay": co.get("aY"), "az": co.get("aZ"),
                "ev": hit.get("launchSpeed"), "la": hit.get("launchAngle"),
            })
    return rows


def _pitches_from_mirror(client: HttpClient, season: int, games: int) -> pd.DataFrame:
    m = mlb_stats_api.manifest(client, season)
    sample = m.iloc[np.unique(np.linspace(0, len(m) - 1, min(games, len(m))).astype(int))]
    rows = []
    for n, path in enumerate(sample["statsapi_path"], 1):
        rows += _feed_pitches(mlb_stats_api.game_feed(client, path))
        if n % 100 == 0:
            log.info("Statcast mirror: %d/%d games", n, len(sample))
    return pd.DataFrame(rows)


def _pitches_from_savant(client: HttpClient, season: int) -> pd.DataFrame:
    """Two four-day windows per month through pybaseball, which has its own disk cache."""
    client.get(f"{SAVANT}/leaderboard/sprint_speed", {"year": season, "min": 10, "csv": "true"})  # cheap reachability check
    import pybaseball

    pybaseball.cache.enable()
    frames = []
    for month in (4, 5, 6, 7, 8, 9):
        for day in (5, 19):
            start = dt.date(season, month, day)
            frames.append(pybaseball.statcast(str(start), str(start + dt.timedelta(days=3)), verbose=False, parallel=False))
    d = pd.concat(frames)
    return pd.DataFrame({
        "batter": d["batter"], "pitcher": d["pitcher"], "pitcher_name": d["player_name"], "batter_name": None,
        "type": d["pitch_type"], "code": d["description"].map(_SAVANT_DESCRIPTIONS), "zone": d["zone"], "velo": d["release_speed"],
        "ivb": d["pfx_z"] * 12, "hb": d["pfx_x"] * 12, "spin": d["release_spin_rate"], "ext": d["release_extension"],
        "vy0": d["vy0"], "vz0": d["vz0"], "ay": d["ay"], "az": d["az"], "ev": d["launch_speed"], "la": d["launch_angle"],
    }).astype({c: float for c in ("zone", "velo", "ivb", "hb", "spin", "ext", "vy0", "vz0", "ay", "az", "ev", "la")})


def pitches(client: HttpClient, season: int, games: int) -> tuple[pd.DataFrame, str]:
    try:
        return _pitches_from_savant(client, season), "Baseball Savant via pybaseball"
    except SourceUnavailable as e:
        log.warning("Baseball Savant unavailable (%s); using the SportsDataverse game-feed mirror", e)
    return _pitches_from_mirror(client, season, games), f"SportsDataverse game feeds ({games} sampled games)"


def player_metrics(p: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    p = p.assign(swing=p["code"].isin(SWING), whiff=p["code"].isin(WHIFF), in_zone=p["zone"].between(1, 9))
    bbe = p[p["ev"].notna() & p["la"].notna()]
    b = bbe.groupby("batter")
    hit = pd.DataFrame({"name": b["batter_name"].first(), "n": b.size(), "ev90": b["ev"].quantile(0.9), "maxEv": b["ev"].max()})
    hit["barrelPct"] = 100 * bbe.assign(x=is_barrel(bbe["ev"], bbe["la"])).groupby("batter")["x"].mean()
    swings = p[p["swing"]].groupby("batter")
    hit["contactPct"] = 100 * (1 - swings["whiff"].mean())
    hit["chasePct"] = 100 * p[~p["in_zone"]].groupby("batter")["swing"].mean()
    hit = hit[hit["n"] >= MIN_BBE]

    fb = p[p["type"].isin(["FF", "SI"])].groupby("pitcher")
    ff = p[p["type"] == "FF"]  # sinkers would blur the ride and approach-angle baselines
    ff = ff.assign(vaa=vertical_approach_angle(ff["vy0"], ff["vz0"], ff["ay"], ff["az"]), hbAbs=ff["hb"].abs())
    f = ff.groupby("pitcher")
    total = p.groupby("pitcher").size()
    pit = pd.DataFrame({
        "name": f["pitcher_name"].first(), "n": f.size(), "fbVeloAvg": fb["velo"].mean(), "fbVeloMax": fb["velo"].max(),
        "ivb": f["ivb"].mean(), "hbAbs": f["hbAbs"].mean(), "spinRate": f["spin"].mean(), "vaa": f["vaa"].mean(), "extension": f["ext"].mean(),
    })
    pit["whiffPct"] = 100 * p[p["swing"]].groupby("pitcher")["whiff"].mean()
    pit["zonePct"] = 100 * p.groupby("pitcher")["in_zone"].mean()
    # The velocity floor removes position players who pitched; they would drag every baseline down.
    return hit, pit[(pit["n"] >= MIN_FASTBALLS) & (total.reindex(pit.index) >= MIN_PITCHES) & (pit["fbVeloAvg"] > 82)]


def _savant_only(client: HttpClient, season: int) -> dict:
    """Metrics that only Savant publishes. Each leaderboard may fail without stopping the others."""
    boards = {
        "sprintSpeed": (f"{SAVANT}/leaderboard/sprint_speed", {"year": season, "min": 10, "csv": "true"}, "sprint_speed"),
        "batSpeed": (f"{SAVANT}/leaderboard/bat-tracking", {"year": season, "minSwings": "q", "csv": "true"}, "avg_bat_speed"),
        "popTime": (f"{SAVANT}/leaderboard/poptime", {"year": season, "min2b": 5, "min3b": 0, "csv": "true"}, "pop_2b_sba"),
    }
    out = {}
    for metric, (url, params, column) in boards.items():
        try:
            s = pd.to_numeric(pd.read_csv(io.BytesIO(client.get(url, params, ttl=config.CACHE_TTL["weekly"])))[column], errors="coerce").dropna()
            out[metric] = {"mean": round(float(s.mean()), 3), "sd": round(float(s.std()), 3), "n": len(s)}
        except (SourceUnavailable, KeyError, pd.errors.ParserError, pd.errors.EmptyDataError) as e:
            log.warning("Savant %s skipped: %s", metric, e)
    return out


def fetch(client: HttpClient, season: int = config.MLB_SEASON, games: int = 300) -> dict:
    p, source = pitches(client, season, games)
    hit, pit = player_metrics(p)

    def baseline(frame, metrics):
        return {m: {"mean": round(float(frame[m].mean()), 3), "sd": round(float(frame[m].std()), 3), "n": len(frame)} for m in metrics}

    base = {
        "hitter": {**baseline(hit, ["ev90", "maxEv", "barrelPct"]), **_savant_only(client, season)},
        "pitcher": baseline(pit, ["fbVeloAvg", "fbVeloMax", "ivb", "hbAbs", "spinRate", "vaa", "extension"]),
    }
    log.info("Statcast: %d pitches, %d hitters, %d pitchers from %s", len(p), len(hit), len(pit), source)
    return {"baselines": base, "hitters": hit, "pitchers": pit, "source": source, "pitches": len(p)}
