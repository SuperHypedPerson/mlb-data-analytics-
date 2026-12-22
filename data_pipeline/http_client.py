"""Polite HTTP: one cache, one rate limiter, and stale data instead of a crash when a source is down."""
from __future__ import annotations

import hashlib
import logging
import sqlite3
import time
from urllib.parse import urlencode, urlparse

import requests

from . import config

log = logging.getLogger("diamondos.http")


class SourceUnavailable(RuntimeError):
    """The source could not be reached and there is no cached copy."""


class HttpClient:
    def __init__(self, cache_dir=None, session=None, sleep=time.sleep, offline: bool = False):
        self.cache_dir = cache_dir or config.CACHE_DIR
        self.files = self.cache_dir / "files"
        self.files.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.cache_dir / "http_cache.sqlite")
        self.db.execute("CREATE TABLE IF NOT EXISTS responses (key TEXT PRIMARY KEY, url TEXT, fetched_at REAL)")
        self.session = session or requests.Session()
        self.session.headers.update({"User-Agent": config.USER_AGENT})
        self.sleep = sleep
        self.offline = offline
        self._last: dict[str, float] = {}
        self._down: set[str] = set()

    def get(self, url: str, params: dict | None = None, ttl: float = config.CACHE_TTL["daily"]) -> bytes:
        full = f"{url}?{urlencode(sorted(params.items()))}" if params else url
        key = hashlib.sha256(full.encode()).hexdigest()
        path = self.files / key
        row = self.db.execute("SELECT fetched_at FROM responses WHERE key=?", (key,)).fetchone()
        cached = row is not None and path.exists()
        if cached and (self.offline or time.time() - row[0] < ttl):
            return path.read_bytes()
        try:
            body = self._download(full)
        except SourceUnavailable:
            if cached:
                log.warning("Using stale cache for %s", full)
                return path.read_bytes()
            raise
        partial = path.with_suffix(".part")
        partial.write_bytes(body)
        partial.replace(path)
        self.db.execute("REPLACE INTO responses VALUES (?,?,?)", (key, full, time.time()))
        self.db.commit()
        return body

    def _download(self, url: str) -> bytes:
        host = urlparse(url).netloc
        if self.offline:
            raise SourceUnavailable(f"offline and not cached: {url}")
        if host in self._down:
            raise SourceUnavailable(f"{host} already failed in this run")
        error: object = None
        for attempt in range(config.MAX_RETRIES):
            wait = self._last.get(host, 0) + config.RATE_LIMITS.get(host, config.DEFAULT_RATE_LIMIT) - time.time()
            if wait > 0:
                self.sleep(wait)
            self._last[host] = time.time()
            try:
                r = self.session.get(url, timeout=config.TIMEOUT_S)
            except requests.exceptions.ProxyError as e:  # blocked by network policy: retrying cannot help
                self._down.add(host)
                raise SourceUnavailable(f"{host} is blocked by a proxy") from e
            except requests.RequestException as e:
                error = e
            else:
                if r.status_code == 200:
                    return r.content
                error = f"HTTP {r.status_code}"
                if r.status_code in (401, 403):  # the site said no; do not hammer it
                    self._down.add(host)
                    break
                if r.status_code < 500 and r.status_code != 429:
                    break
                retry_after = r.headers.get("Retry-After", "")
                if retry_after.isdigit():
                    self.sleep(min(int(retry_after), 60))
                    continue
            self.sleep(2**attempt)
        raise SourceUnavailable(f"{url}: {error}")
