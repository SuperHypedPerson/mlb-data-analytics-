"""Decide whether two records from different sources are the same player."""
from __future__ import annotations

import re
import unicodedata

from rapidfuzz import fuzz

_SUFFIX = re.compile(r"\b(jr|sr|ii|iii|iv)\b")
_SCHOOL_NOISE = re.compile(r"\b(university|college|of|the|high school|hs)\b")


def normalize_name(name: str | None) -> str:
    """'Peña Jr., José' -> 'jose pena'."""
    if not isinstance(name, str):
        return ""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    parts = [p.strip() for p in text.split(",")]
    parts = [p for p in parts if p and _SUFFIX.sub("", p).strip(" .")]
    if len(parts) == 2:
        text = f"{parts[1]} {parts[0]}"
    else:
        text = " ".join(parts)
    text = _SUFFIX.sub(" ", text.replace(".", "").replace("'", ""))
    return " ".join(re.sub(r"[^a-z ]", " ", text).split())


def normalize_school(school: str | None) -> str:
    text = (school or "").lower().replace("st.", "state").replace("&", "and")
    return " ".join(_SCHOOL_NOISE.sub(" ", re.sub(r"[^a-z ]", " ", text)).split())


def match_score(a: dict, b: dict) -> float:
    """0-100. Name leads. A matching birth date confirms; a different one rules the pair out."""
    na, nb = normalize_name(a.get("name")), normalize_name(b.get("name"))
    if not na or not nb:
        return 0.0
    name = fuzz.token_sort_ratio(na, nb)
    if na.split()[-1] == nb.split()[-1] and na[0] == nb[0]:  # Matt / Matthew
        name = max(name, 88.0)
    dob_a, dob_b = a.get("birth_date"), b.get("birth_date")
    if dob_a and dob_b:
        return min(100.0, name + 10) if dob_a == dob_b else 0.0
    sa, sb = normalize_school(a.get("school")), normalize_school(b.get("school"))
    if sa and sb:
        return 0.7 * name + 0.3 * fuzz.token_set_ratio(sa, sb)
    return name * 0.9  # name only: never enough for a confident match on a fuzzy name


def match_entities(left: list[dict], right: list[dict], threshold: float = 86.0) -> dict[int, int]:
    """One-to-one map of left index -> right index, best scores first."""
    blocks: dict[str, list[int]] = {}
    for j, r in enumerate(right):
        n = normalize_name(r.get("name"))
        if n:
            blocks.setdefault(n.split()[-1][:2], []).append(j)
    pairs = []
    for i, rec in enumerate(left):
        n = normalize_name(rec.get("name"))
        for j in blocks.get(n.split()[-1][:2], []) if n else []:
            s = match_score(rec, right[j])
            if s >= threshold:
                pairs.append((s, i, j))
    out: dict[int, int] = {}
    used: set[int] = set()
    for _, i, j in sorted(pairs, key=lambda p: -p[0]):
        if i not in out and j not in used:
            out[i] = j
            used.add(j)
    return out
