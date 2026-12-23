"""Who gets drafted? Learned from past MLB drafts, then applied to the players eligible for the next one.

Each training row is one eligible NCAA Division I player, described only by what was known before the draft
year's season (or, once that season is over, before the draft itself). The label is whether a club picked him.
A ridge logistic regression keeps every prediction explainable: a player's chance is a sum of parts.

High school players have no public stats feed, so stats cannot judge them. A scouting list's fall ranking can:
given the same list for past drafts, the chance is the drafted rate around that rank. Without lists, only MLB's
High School All-American Game players are kept, at that event's historical draft rate.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date

import numpy as np
import pandas as pd

from .. import config
from ..fetchers.mlb_stats_api import parse_height
from ..fetchers.ncaa_college import home_state
from .entity_matcher import normalize_name

LIKELY, BUBBLE, POOL = 0.50, 0.20, 0.10  # chance cut-offs for the verdicts and for making the board at all
RIDGE = 10.0
MIN_VOLUME = {"hitter": 75, "pitcher": 15}
VOLUME = {"hitter": "pa", "pitcher": "ip"}
REGULAR = {"hitter": 100, "pitcher": 25}  # who the z-scores are measured against
STATS = {"hitter": ["kPct", "bbPct", "iso", "avg", "sbRate"], "pitcher": ["kPct", "bbPct", "fip", "hrRate", "era"]}
BARS = {"hitter": {"obp": 1, "iso": 1, "kPct": -1, "bbPct": 1}, "pitcher": {"kPct": 1, "bbPct": -1, "fip": -1, "whip": -1}}
MIN_BAR_PLAYERS = 12
ALL_AMERICAN_TEAMS = {"National", "American"}
PREP_BANDS = [(1, 10), (11, 25), (26, 50), (51, 75), (76, 100), (101, 200)]
CAPE = "CCBL"

# What each input is called when the app explains a prediction.
REASONS = {
    "kPct": "Strikeouts", "bbPct": "Walks", "iso": "Power", "avg": "Batting average", "sbRate": "Stolen bases", "fip": "Run prevention",
    "hrRate": "Run prevention", "era": "Run prevention", "power4": "Conference", "conference": "Conference", "volume": "Playing time",
    "starter": "Role", "C": "Position", "SS": "Position", "CF": "Position", "1B": "Position", "height": "Height", "freshman": "Class and age",
    "older": "Class and age", "years": "Class and age", "age": "Class and age", "listed": "Scouting history", "ranked": "Scouting history",
    "cape": "Summer league", "otherSummer": "Summer league",
}


def name_keys(person: dict) -> set[str]:
    return {normalize_name(person.get("name")), normalize_name(person.get("alt_name"))} - {""}


def draft_age(birth_date: str | None, year: int) -> float:
    """Age on 10 July of the draft year."""
    return (date(year, 7, 10) - date.fromisoformat(birth_date)).days / 365.25 if birth_date else np.nan


def school_map(frame: pd.DataFrame, listed: list[dict]) -> dict[str, str]:
    """MLB's school names to the NCAA's ('USC' -> 'Southern California'), learned from the players both sources share."""
    schools = frame.groupby("key")["school"].agg(set).to_dict()
    votes: dict[str, Counter] = defaultdict(Counter)
    for p in listed:
        if p["school_class"].startswith("4YR"):
            for school in set().union(*(schools.get(k, set()) for k in name_keys(p))):
                votes[p["school"]][school] += 1
    best = {mlb: c.most_common(1)[0] for mlb, c in votes.items()}
    return {mlb: school for mlb, (school, n) in best.items() if n >= 2}


def link(frame: pd.DataFrame, persons: list[dict], schools: dict[str, str]) -> dict[int, dict]:
    """Row label -> person. The name has to match, and so does the school or, for transfers and summer players, the home state."""
    by_name = defaultdict(list)
    for i, key, school, state in zip(frame.index, frame["key"], frame["school"], frame["state"]):
        by_name[key].append((i, school, state))
    claims = defaultdict(list)
    for p in persons:
        found = {x for k in name_keys(p) for x in by_name.get(k, ())}
        school = schools.get(p.get("school", ""))
        hits = [x for x in found if school and x[1] == school] or [x for x in found if p["state"] and x[2] == p["state"]]
        if len(hits) == 1:
            claims[hits[0][0]].append(p)
    # Two different people claiming one row means the match cannot be trusted.
    return {i: ps[0] for i, ps in claims.items() if len({p["mlb_id"] for p in ps}) == 1}


@dataclass
class Sources:
    """Everything the model reads, keyed by year."""
    seasons: dict[int, dict[str, pd.DataFrame]]  # year -> {"hitter": frame, "pitcher": frame}
    lists: dict[int, list[dict]]  # MLB's prospect list for each draft
    summer: dict[int, list[dict]] = field(default_factory=dict)  # Cape Cod and other summer league players
    first_season: dict[tuple[str, str], int] = field(default_factory=dict)  # (name key, home state) -> first year on an NCAA roster
    signed: set[int] = field(default_factory=set)  # MLB ids of players now in a pro organization

    def __post_init__(self):
        for frames in self.seasons.values():
            for kind, f in frames.items():
                frames[kind] = f.reset_index(drop=True).assign(state=home_state(f["hometown"]).to_numpy())
        self.schools = {y: school_map(pd.concat(f.values()), self.lists[y]) for y, f in self.seasons.items() if self.lists.get(y)}


def candidates(src: Sources, season: int, draft: int, kind: str) -> pd.DataFrame:
    """Players from one season who can be picked in `draft`, with history and, for past drafts, the outcome."""
    f = src.seasons[season][kind].copy()
    before = draft - season == 1  # judged a year ahead, so last season's draft has already happened
    schools = src.schools.get(season) or (src.schools[max(src.schools)] if src.schools else {})
    n = len(f)
    listed, ranked, cape, other, gone = (np.zeros(n) for _ in range(5))
    birth: list = [None] * n
    last_pick: list = [None] * n
    next_list = {p["mlb_id"] for p in src.lists.get(draft, [])}
    for year, persons in sorted(src.lists.items()):
        if year > season or (year == season and not before):
            continue
        for i, p in link(f, persons, src.schools.get(year, schools)).items():
            listed[i], birth[i] = 1, p["birth_date"] or birth[i]
            if p["rank"]:
                ranked[i] = max(ranked[i], np.log(260 / min(p["rank"], 250)))
            # Signed players are out. Someone on the next list plainly did not sign, and a past pick missing from it did.
            if p["mlb_id"] not in next_list and (p["mlb_id"] in src.signed or (p["drafted"] and next_list)):
                gone[i] = 1
            if p["drafted"]:
                last_pick[i] = {"year": year, "round": p["round"]}
    for year, persons in src.summer.items():
        if year > season or (year == season and not before):
            continue
        for i, p in link(f, persons, {}).items():
            birth[i] = p["birth_date"] or birth[i]
            (cape if p["league"] == CAPE else other)[i] = 1
            if p["mlb_id"] in src.signed and p["mlb_id"] not in next_list:
                gone[i] = 1
    f = f.assign(listed=listed, ranked=ranked, cape=cape, otherSummer=other, lastPick=last_pick, birth_date=birth,
                 age=[draft_age(b, draft) for b in birth], sbRate=100 * f["sb"] / f["pa"] if kind == "hitter" else 0.0,
                 hrRate=100 * f["hr_a"] / f["bf"] if kind == "pitcher" else 0.0)
    f["years"] = [draft - src.first_season.get(k, season) for k in zip(f["key"], f["state"])]
    # Four-year players can be picked after their junior year, or once they turn 21 within 45 days of the draft.
    by_age = (f["age"] >= 21 - 45 / 365.25) | (f["years"] >= 2)
    by_class = f["player_class"].isin(["So.", "Jr."] if before else ["Jr.", "Sr."])
    young = f["player_class"].isin(["Fr."] if before else ["Fr.", "So."])
    f["eligible"] = (by_class | (young & by_age)) & (gone == 0)
    f["before"] = before
    f["drafted"], f["topTen"], f["round"] = 0, 0, None
    for i, p in link(f, [p for p in src.lists.get(draft, []) if p["drafted"]], src.schools.get(draft, schools)).items():
        f.at[i, "drafted"], f.at[i, "round"] = 1, p["round"]
        f.at[i, "topTen"] = int(not str(p["round"]).isdigit() or int(p["round"]) <= 10)  # lettered rounds are early extra picks
    return f


def features(f: pd.DataFrame, kind: str) -> pd.DataFrame:
    """Stats are z-scores against that season's regulars, pulled toward average when the sample is small."""
    vol = VOLUME[kind]
    n, regular = f[vol], f[f[vol] >= REGULAR[kind]]
    trust = np.sqrt(n / (n + (80 if kind == "hitter" else 20)))
    x = pd.DataFrame({s: ((f[s] - regular[s].mean()) / regular[s].std()).clip(-3, 3).fillna(0) * trust for s in STATS[kind]})
    x["power4"] = f["tier"] == "P4"
    x["conference"] = [config.CONFERENCES.get(c, {}).get("adj", -0.02) for c in f["conference"]]
    x["volume"] = np.log(n.clip(lower=1))
    if kind == "pitcher":
        x["starter"] = f["ip"] / f["g"] >= 3
    else:
        for pos in ("C", "SS", "CF"):
            x[pos] = f["position"] == pos
        x["1B"] = f["position"].isin(["1B", "DH"]) | f["position"].isna()
    x["height"] = f["height"].map(parse_height).fillna(72 if kind == "hitter" else 74)
    x["freshman"] = f["player_class"] == "Fr."
    x["older"] = f["player_class"].isin(["Jr.", "Sr."] if f["before"].iat[0] else ["Sr."])
    x["years"] = f["years"].clip(1, 5)
    x["age"] = f["age"].fillna(21.6).clip(20, 24)
    for c in ("listed", "ranked", "cape", "otherSummer"):
        x[c] = f[c]
    return x.astype(float)


@dataclass
class Logistic:
    columns: list[str]
    mean: np.ndarray
    sd: np.ndarray
    coef: np.ndarray
    intercept: float

    @classmethod
    def fit(cls, x: pd.DataFrame, y, ridge: float = RIDGE) -> "Logistic":
        mean, sd = x.mean().to_numpy(), x.std().replace(0, 1).to_numpy()
        a = np.column_stack([np.ones(len(x)), (x.to_numpy() - mean) / sd])
        y = np.asarray(y, dtype=float)
        penalty = np.diag([0.0] + [ridge] * x.shape[1])
        b = np.zeros(a.shape[1])
        for _ in range(50):  # Newton's method
            p = 1 / (1 + np.exp(-a @ b))
            step = np.linalg.solve((a.T * (p * (1 - p))) @ a + penalty, a.T @ (y - p) - penalty @ b)
            b += step
            if np.abs(step).max() < 1e-8:
                break
        return cls(list(x.columns), mean, sd, b[1:], float(b[0]))

    def parts(self, x: pd.DataFrame) -> np.ndarray:
        """Log-odds each input adds compared with the average eligible player."""
        return (x[self.columns].to_numpy() - self.mean) / self.sd * self.coef

    def predict(self, x: pd.DataFrame) -> np.ndarray:
        return 1 / (1 + np.exp(-(self.intercept + self.parts(x).sum(axis=1))))


def verdict(chance: float) -> str:
    return "likely" if chance >= LIKELY else "bubble" if chance >= BUBBLE else "unlikely"


def bar_group(kind: str, position, starter: bool = False) -> str:
    if kind == "pitcher":
        return "SP" if starter else "RP"
    if position in ("C", "CF"):
        return position
    return "MI" if position in ("SS", "2B") else "CORNER"


def _groups(f: pd.DataFrame, kind: str) -> list[str]:
    if kind == "pitcher":
        return [bar_group(kind, None, s) for s in f["ip"] / f["g"] >= 3]
    return [bar_group(kind, p) for p in f["position"]]


def stat_bars(drafted: pd.DataFrame, kind: str) -> dict:
    """Per position group and competition tier: the line three in four drafted players beat, and the middle one."""
    out: dict = {}
    groups = pd.Series(_groups(drafted, kind), index=drafted.index)
    for g in sorted(set(groups)):
        for tier in ("P4", "MID"):
            rows = drafted[(groups == g) & (drafted["tier"] == tier)]
            if len(rows) < MIN_BAR_PLAYERS:  # too few picks to draw a line, so use every position at this tier
                rows = drafted[drafted["tier"] == tier]
            out.setdefault(g, {})[tier] = {"n": len(rows), "stats": {
                s: {"bar": round(float(rows[s].quantile(0.25 if sign > 0 else 0.75)), 4), "typical": round(float(rows[s].median()), 4)}
                for s, sign in BARS[kind].items()}}
    return out


def _qualified(src: Sources, draft: int, gap: int, kind: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    f = candidates(src, draft - gap, draft, kind)
    x = features(f, kind)  # scaled before filtering, so every year is measured the same way
    keep = f["eligible"] & (f[VOLUME[kind]] >= MIN_VOLUME[kind])
    return f[keep], x[keep]


def _backtest(tables: dict, target: int, src: Sources) -> tuple[dict, pd.DataFrame]:
    """Predict one draft with a model that never saw it."""
    parts = []
    for kind in STATS:
        train = [d for d in tables if d != target]
        m = Logistic.fit(pd.concat([tables[d][kind][1] for d in train]), pd.concat([tables[d][kind][0]["drafted"] for d in train]))
        f, x = tables[target][kind]
        parts.append(f.assign(kind=kind, chance=m.predict(x)))
    r = pd.concat(parts).sort_values("chance", ascending=False)
    v = r["chance"].map(verdict)
    edges = [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 1.0]
    bins = r.groupby(pd.cut(r["chance"], edges), observed=True).agg(n=("drafted", "size"), said=("chance", "mean"), happened=("drafted", "mean"))
    picks = [p for p in src.lists[target] if p["drafted"]]
    return {
        "draft": target, "trainedOn": [d for d in tables if d != target], "players": len(r), "drafted": int(r["drafted"].sum()), "allPicks": len(picks),
        "highSchoolPicks": sum(p["school_class"].startswith("HS") for p in picks),
        "verdicts": {k: {"n": int((v == k).sum()), "drafted": int(r.loc[v == k, "drafted"].sum())} for k in ("likely", "bubble", "unlikely")},
        "top": [{"n": k, "drafted": int(r.head(k)["drafted"].sum())} for k in (50, 100, 200)],
        "boardCaught": int(r.loc[r["chance"] >= POOL, "drafted"].sum()), "boardSize": int((r["chance"] >= POOL).sum()),
        "calibration": [{"from": i.left if i.left > 0 else 0, "to": i.right, "n": int(b.n), "said": round(b.said, 3), "happened": round(b.happened, 3)} for i, b in bins.iterrows()],
    }, r


def run(src: Sources, season: int, draft: int) -> dict:
    """Fit on every past draft with stats, check on each in turn, and score the players eligible for `draft`."""
    gap = draft - season
    past = [d for d in sorted(src.lists) if d < draft and d - gap in src.seasons and any(p["drafted"] for p in src.lists[d])]
    if len(past) < 2:
        raise ValueError("the draft model needs at least two past drafts with stats")
    tables = {d: {k: _qualified(src, d, gap, k) for k in STATS} for d in past}
    tests = [_backtest(tables, d, src) for d in past]
    scored, bars = [], {}
    for kind in STATS:
        f = pd.concat([tables[d][kind][0] for d in past], ignore_index=True)
        x = pd.concat([tables[d][kind][1] for d in past], ignore_index=True)
        bars.update(stat_bars(f[f["drafted"] == 1], kind))
        model, early = Logistic.fit(x, f["drafted"]), Logistic.fit(x, f["topTen"])
        now, nx = _qualified(src, draft, gap, kind)
        chance = model.predict(nx)
        parts = pd.DataFrame(model.parts(nx), columns=[REASONS[c] for c in model.columns], index=now.index).T.groupby(level=0).sum().T
        scored.append(now.assign(kind=kind, chance=chance, early=np.minimum(early.predict(nx), chance), group=_groups(now, kind),
                                 why=[r.sort_values(key=np.abs, ascending=False).round(2).to_dict() for _, r in parts.iterrows()]))
    return {"past": past, "tests": [t for t, _ in tests], "lookback": tests[-1][1], "bars": bars, "scored": pd.concat(scored, ignore_index=True)}


def check_bars(row: dict, bars: dict) -> list[dict]:
    b = bars[row["group"]]["P4" if row["tier"] == "P4" else "MID"]["stats"]
    return [{"stat": s, "value": round(float(row[s]), 4), **b[s], "clears": bool((row[s] - b[s]["bar"]) * sign >= 0)} for s, sign in BARS[row["kind"]].items()]


def high_school(events: dict[int, list[dict]], bios: dict[int, dict], lists: dict[int, list[dict]], draft: int) -> dict:
    """Draft rate of past High School All-American Game players, and the current ones it applies to."""
    def invited(year):
        rows = [e for e in events.get(year, []) if e["team"] in ALL_AMERICAN_TEAMS]
        return [bios[i] for i in _eligible_showcase(rows, bios, year + 1)]

    n = drafted = 0
    years = []
    for year in sorted(events):
        picks = {p["mlb_id"] for p in lists.get(year + 1, []) if p["drafted"]}
        group = invited(year)
        if year + 1 < draft and picks and group:
            years.append(year + 1)
            n, drafted = n + len(group), drafted + sum(p["mlb_id"] in picks for p in group)
    now = invited(draft - 1) if n else []
    return {"drafts": years, "n": n, "drafted": drafted, "rate": round(drafted / n, 3) if n else None, "players": sorted(now, key=lambda p: p["name"])}


def _eligible_showcase(events: list[dict], bios: dict[int, dict], draft: int) -> dict[int, list[dict]]:
    """MLB id -> showcase rows, for players of high school senior age on draft day."""
    out = defaultdict(list)
    for e in events:
        b = bios.get(e["mlb_id"])
        if b and 17.5 <= draft_age(b["birth_date"], draft) <= 19.5:
            out[e["mlb_id"]].append(e)
    return out


def prep_class(entries: list[dict], events: list[dict], bios: dict[int, dict], draft: int) -> list[dict]:
    """One row per high school player, merged by name from every list and MLB's showcases."""
    players: dict[str, dict] = {}
    for e in entries:
        key = normalize_name(e.get("aka") or e["name"])
        p = players.setdefault(key, {"key": key, "name": e["name"], "lists": [], "bio": None, "showcase": [], "allAmerican": False})
        p["lists"].append(e)
    for i, rows in _eligible_showcase(events, bios, draft).items():
        key = next((k for k in sorted(name_keys(bios[i])) if k in players), normalize_name(bios[i]["name"]))
        p = players.setdefault(key, {"key": key, "name": bios[i]["name"], "lists": [], "bio": None, "showcase": [], "allAmerican": False})
        p["bio"], p["allAmerican"] = bios[i], any(r["team"] in ALL_AMERICAN_TEAMS for r in rows)
        p["showcase"] += rows
    return list(players.values())


def _rank_curve(ranks) -> pd.DataFrame:
    return pd.DataFrame({"rank": np.sqrt(np.asarray(ranks, dtype=float))})


def prep_odds(entries: list[dict], events: dict[int, list[dict]], bios: dict[int, dict], lists: dict[int, list[dict]], draft: int) -> dict | None:
    """Score this year's high school players from how the same ranking did before earlier drafts.

    The ranking used is the one source that has ranks for the coming draft and at least two past ones. Players it
    leaves out get the drafted rate of past showcase players it left out.
    """
    ranked = defaultdict(set)
    for e in entries:
        if e["rank"]:
            ranked[e["source"]].add(e["draft"])
    picked = {y for y in lists if y < draft and any(p["drafted"] for p in lists[y])}
    usable = [s for s, years in ranked.items() if draft in years and len(years & picked) >= 2]
    if not usable:
        return None
    source = max(usable, key=lambda s: len(ranked[s] & picked))
    rank_of = lambda p: next((e["rank"] for e in p["lists"] if e["source"] == source and e["rank"]), None)

    past = {}
    for y in sorted(ranked[source] & picked):
        picks = [p for p in lists[y] if p["drafted"]]
        names, ids = set().union(*(name_keys(p) for p in picks)), {p["mlb_id"] for p in picks}
        group = prep_class([e for e in entries if e["draft"] == y and e["source"] == source], events.get(y - 1, []), bios, y)
        past[y] = pd.DataFrame([{"rank": rank_of(p), "drafted": p["bio"]["mlb_id"] in ids if p["bio"] else p["key"] in names} for p in group])

    def fit(years):
        f = pd.concat([past[y] for y in years], ignore_index=True)
        on, off = f[f["rank"].notna()], f[f["rank"].isna()]
        curve, base = Logistic.fit(_rank_curve(on["rank"]), on["drafted"], ridge=1), float(off["drafted"].mean()) if len(off) else 0.0

        def score(ranks: pd.Series) -> np.ndarray:
            return np.where(ranks.isna(), base, curve.predict(_rank_curve(ranks.fillna(1))))
        return score, on, off

    tests = []
    for y in past:
        chance = fit([z for z in past if z != y])[0](past[y]["rank"])
        v = np.array([verdict(c) for c in chance])
        tests.append({"draft": y, "expected": round(float(chance.sum()), 1), "drafted": int(past[y]["drafted"].sum()),
                      "verdicts": {k: {"n": int((v == k).sum()), "drafted": int(past[y].loc[v == k, "drafted"].sum())} for k in ("likely", "bubble", "unlikely")}})
    score, on, off = fit(past)
    bands = [{"from": a, "to": b, "n": len(g), "drafted": int(g["drafted"].sum())} for a, b in PREP_BANDS if len(g := on[on["rank"].between(a, b)])]

    now = prep_class([e for e in entries if e["draft"] == draft], events.get(draft - 1, []), bios, draft)
    gone = {p["mlb_id"] for y in lists if y < draft for p in lists[y] if p["drafted"] and p["school_class"].startswith("HS")}
    now = [p for p in now if not (p["bio"] and p["bio"]["mlb_id"] in gone)]
    for p, c in zip(now, score(pd.Series([rank_of(p) for p in now], dtype=float))):
        p["rank"], p["chance"] = rank_of(p), float(c)
    now.sort(key=lambda p: (p["rank"] or 999, -len(p["lists"]) - p["allAmerican"], p["name"]))
    return {"source": source, "drafts": list(past), "bands": bands, "unranked": {"n": len(off), "drafted": int(off["drafted"].sum())}, "tests": tests, "players": now}
