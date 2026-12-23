"""Pipeline settings. Model constants live in src/data/modelConfig.json, which the app reads too."""
from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_DIR = PIPELINE_DIR.parent
APP_DATA_DIR = REPO_DIR / "src" / "data"
OUTPUT_DIR = APP_DATA_DIR / "generated"
CACHE_DIR = Path(os.environ.get("DIAMONDOS_CACHE_DIR", PIPELINE_DIR / "cache"))
DROP_IN_DIR = PIPELINE_DIR / "drop_in"

MODEL = json.loads((APP_DATA_DIR / "modelConfig.json").read_text())

USER_AGENT = os.environ.get("DIAMONDOS_USER_AGENT", "DiamondOS-DataPipeline/1.0 (non-commercial research)")
TIMEOUT_S = 45
MAX_RETRIES = 3

# Minimum seconds between two requests to the same host.
RATE_LIMITS = {
    "statsapi.mlb.com": 0.6,
    "baseballsavant.mlb.com": 4.0,
    "www.fangraphs.com": 6.0,
    "raw.githubusercontent.com": 0.15,
    "github.com": 1.0,
}
DEFAULT_RATE_LIMIT = 2.0

HOUR = 3600
CACHE_TTL = {"live": 12 * HOUR, "daily": 24 * HOUR, "weekly": 7 * 24 * HOUR, "frozen": 3650 * 24 * HOUR}

# College seasons run February to June; before March the last full season is the previous year.
_today = date.today()
NCAA_SEASON = _today.year if _today.month >= 6 else _today.year - 1
MLB_SEASON = _today.year if _today.month >= 7 else _today.year - 1
NEXT_DRAFT_YEAR = _today.year if _today.month <= 7 else _today.year + 1

# The free NCAA box scores carry batting and pitching numbers from 2024 on. Rosters and MLB's draft lists go back further.
FIRST_STATS_SEASON = 2024
FIRST_ROSTER_SEASON = 2021
FIRST_DRAFT_LIST = 2019

CONFERENCES: dict[str, dict] = MODEL["conferences"]
DEFAULT_D1_TIER = "MID"


def conference_tier(conference: str | None, division: int = 1, school: str | None = None) -> str:
    """Tier key for a conference. SEC, ACC, Big 12 and Big Ten are Tier 1; all other D1 is Tier 2."""
    if school in MODEL["schoolTierOverrides"]:  # independents that play a Power 4 schedule
        return MODEL["schoolTierOverrides"][school]
    if division == 2:
        return "D2"
    if division == 3:
        return "D3"
    return CONFERENCES.get(conference or "", {}).get("tier", DEFAULT_D1_TIER)
