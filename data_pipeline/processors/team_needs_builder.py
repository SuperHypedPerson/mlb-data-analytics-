"""Positional needs for each club, from big-league production and recent draft investment."""
from __future__ import annotations

import pandas as pd

GROUPS = ("C", "1B", "2B", "3B", "SS", "CF", "COF", "SP", "RP")
_POS = {"LF": "COF", "RF": "COF", "OF": "COF", "DH": "1B"}


def position_group(row) -> str:
    if row["position"] in ("P", "SP", "RP", "TWP"):
        return "SP" if row["g"] and row["gs"] / row["g"] >= 0.5 else "RP"
    return _POS.get(row["position"], row["position"])


def _weighted(g: pd.DataFrame, value: str, weight: str) -> float | None:
    g = g[g[value].notna() & (g[weight] > 0)]
    return float((g[value] * g[weight]).sum() / g[weight].sum()) if len(g) else None


def build_needs(players: list[dict], picks: list[dict] | None = None) -> dict[str, dict]:
    """{team: {group: need 0-100}}, where 50 is an average club and higher means a bigger hole.

    Hitters are judged on playing-time-weighted OPS and pitchers on innings-weighted ERA, each against
    the same position on the other 29 clubs. An older incumbent raises the need. When draft history is
    available, a position is marked down where the club has spent more high picks than most, and up where fewer.
    """
    df = pd.DataFrame(players)
    df["group"] = df.apply(position_group, axis=1)
    rows = []
    for (team, group), g in df.groupby(["team", "group"]):
        pitching = group in ("SP", "RP")
        value, weight = ("era", "ip") if pitching else ("ops", "pa")
        quality = _weighted(g, value, weight)
        rows.append({"team": team, "group": group, "quality": None if quality is None else (-quality if pitching else quality), "age": _weighted(g, "age", weight)})
    q = pd.DataFrame(rows)
    q["quality"] = q["quality"].astype(float)
    q["age"] = q["age"].astype(float)
    z = lambda s: ((s - s.mean()) / s.std()).clip(-2.5, 2.5) if s.std() else s * 0  # noqa: E731
    q["qz"] = q.groupby("group")["quality"].transform(z)
    q["az"] = q.groupby("group")["age"].transform(z)
    invested: dict[tuple[str, str], int] = {}
    for p in picks or []:
        if str(p.get("round")) in ("1", "2", "3"):
            pos = p["position"] or ""
            key = "SP" if pos in ("P", "SP", "RP", "RHP", "LHP") else _POS.get(pos, pos)
            invested[p["team_abbr"], key] = invested.get((p["team_abbr"], key), 0) + 1
    teams = sorted(df["team"].unique())
    spent = {(t, g): min(3, invested.get((t, g), 0)) for t in teams for g in GROUPS}
    typical = {g: sum(spent[t, g] for t in teams) / len(teams) for g in GROUPS}  # keeps 50 as the average club
    out: dict[str, dict] = {}
    for team in teams:
        have = q[q["team"] == team].set_index("group")
        out[team] = {}
        for group in GROUPS:
            if group in have.index:
                r = have.loc[group]
                need = 50 - 14 * (0 if pd.isna(r["qz"]) else r["qz"]) + 5 * (0 if pd.isna(r["az"]) else r["az"])
            else:
                need = 70  # nobody on the roster is listed there
            need -= 5 * (spent[team, group] - typical[group])
            out[team][group] = int(round(max(5, min(95, need))))
    return out
