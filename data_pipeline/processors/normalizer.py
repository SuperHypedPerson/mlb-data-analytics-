"""Z-scores, the 20-80 scale and the D1-Equivalent translation.

This is the Python twin of src/models/translationEngine.ts. Both read src/data/modelConfig.json and
tests/fixtures/translation_parity.json holds them to the same answers.
"""
from __future__ import annotations

import json

from .. import config

MODEL = config.MODEL


def load_baselines() -> dict:
    """Shipped baselines, overlaid with whatever the pipeline has measured."""
    base = json.loads((config.APP_DATA_DIR / "baselines.json").read_text())
    path = config.OUTPUT_DIR / "baselines.json"
    return merge_baselines(base, json.loads(path.read_text())) if path.exists() else base


def merge_baselines(base: dict, measured: dict) -> dict:
    out = json.loads(json.dumps(base))
    for section in ("tiers", "mlbTracking"):
        for a, sub in measured.get(section, {}).items():
            for b, val in sub.items():
                node = out[section].setdefault(a, {})
                if isinstance(val, dict) and "mean" not in val and isinstance(node.get(b), dict):
                    node[b].update(val)
                else:
                    node[b] = val
    return out


def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def z_score(x: float, b: dict, sign: int = 1) -> float:
    return clamp(sign * (x - b["mean"]) / b["sd"], -3.5, 3.5) if b["sd"] else 0.0


def scale_2080(z: float) -> float:
    """50 is average and each 10 points is one SD."""
    return clamp(50 + 10 * z, 20, 80)


def tier_key(line: dict) -> str:
    level = line["level"]
    if level == "NCAA_D1":
        return config.conference_tier(line.get("conference"), school=line.get("school"))
    if level == "JUCO":
        return "JUCO_ELITE" if line.get("elite") else "JUCO"
    return {"NCAA_D2": "D2", "NCAA_D3": "D3", "CAPE_COD": "CAPE", "SHOWCASE": "SHOWCASE", "HS_PREP": "HS"}[level]


def multiplier(line: dict) -> float:
    m = MODEL["tiers"][tier_key(line)]["multiplier"]
    if line["level"] == "NCAA_D1":
        m += MODEL["conferences"].get(line.get("conference") or "", {}).get("adj", 0)
    elif line["level"] == "HS_PREP":
        m += MODEL["stateAdjustments"].get(line.get("state") or "", 0)
    return clamp(m, 0.3, 1.15)


def anchors(kind: str, tracking: dict, baselines: dict) -> dict:
    """Tracking composites as z-scores against D1. Metrics do not depend on the opponent, so no level discount."""
    out = {}
    for name, weights in MODEL["anchors"][kind].items():
        total = acc = 0.0
        for metric, w in weights.items():
            if tracking.get(metric) is not None:
                sign = -1 if metric in ("whiffPct", "chasePct") and kind == "hitter" else 1
                acc += w * z_score(tracking[metric], baselines["d1Tracking"][kind][metric], sign)
                total += w
        out[name] = acc / total if total else None
    return out


def translate_line(line: dict, kind: str, tracking: dict, baselines: dict) -> dict:
    key = tier_key(line)
    tier = MODEL["tiers"][key]
    shift = (1 - multiplier(line)) * MODEL["gapScaleSD"]
    n0 = tier["n0Pa"] if kind == "hitter" else tier["n0Ip"]
    reliability = line["n"] / (line["n"] + n0) if line["n"] else 0.0
    anchor = anchors(kind, tracking, baselines)
    raw = d1e = total = 0.0
    stats = {}
    for name, cfg in MODEL["stats"][kind].items():
        x = line["stats"].get(name)
        if x is None:
            continue
        ref = baselines["tiers"]["P4"][kind][name]
        z_raw = z_score(x, ref, cfg["sign"])
        z_stat = z_score(x, baselines["tiers"][key][kind][name], cfg["sign"]) * reliability * tier["spread"] - shift
        a = anchor[cfg["anchor"]]
        w = tier["statWeight"] if a is not None else 1.0
        z = w * z_stat + (1 - w) * (a or 0.0)
        stats[name] = {"raw": x, "translated": clamp(ref["mean"] + cfg["sign"] * z * ref["sd"], cfg["min"], cfg["max"])}
        raw += cfg["weight"] * z_raw
        d1e += cfg["weight"] * z
        total += cfg["weight"]
    if not total:
        return {"tier": key, "rawScore": None, "d1eScore": None, "stats": {}}
    return {"tier": key, "rawScore": scale_2080(raw / total), "d1eScore": scale_2080(d1e / total), "stats": stats}


def translate_prospect(p: dict, baselines: dict) -> dict:
    """Combine every stat line, weighted by sample size and by the level it was earned at."""
    done = [(line, translate_line(line, p["kind"], p.get("tracking") or {}, baselines)) for line in p["lines"]]
    done = [(line, t, line["n"] * multiplier(line)) for line, t in done if t["d1eScore"] is not None]
    total = sum(w for *_, w in done)
    if not total:
        return {"rawScore": None, "d1eScore": None}
    return {k: sum(t[k] * w for _, t, w in done) / total for k in ("rawScore", "d1eScore")}
