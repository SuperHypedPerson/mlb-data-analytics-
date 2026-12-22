"""Check whether open GitHub datasets have newer draft or college files than we already use."""
from __future__ import annotations

import json
import logging
import re

from .. import config
from ..http_client import HttpClient, SourceUnavailable

log = logging.getLogger("diamondos.discovery")
REPOS = ("sportsdataverse/sportsdataverse-data", "cbwinslow/mlb-baseball")
WANTED = re.compile(r"(draft|ncaa|college|prospect).*\.(csv|parquet)(\.gz)?$", re.I)


def discover(client: HttpClient) -> list[dict]:
    """Every matching release asset, newest first. A repository that cannot be read is reported, not fatal."""
    out = []
    for repo in REPOS:
        entry: dict = {"repo": repo, "reachable": True, "assets": []}
        try:
            for page in (1, 2):
                releases = json.loads(client.get(f"https://api.github.com/repos/{repo}/releases", {"per_page": 100, "page": page}, ttl=config.CACHE_TTL["daily"]))
                for r in releases:
                    entry["assets"] += [{"name": a["name"], "url": a["browser_download_url"], "updated": a["updated_at"]} for a in r["assets"] if WANTED.search(a["name"])]
                if len(releases) < 100:
                    break
            entry["assets"].sort(key=lambda a: a["updated"], reverse=True)
        except SourceUnavailable as e:
            entry["reachable"] = False
            log.warning("Could not list releases of %s: %s", repo, e)
        out.append(entry)
    return out
