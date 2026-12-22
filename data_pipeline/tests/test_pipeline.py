import json
import time

import pandas as pd
import pytest
import requests

from data_pipeline import config, export_to_app
from data_pipeline.fetchers import amateur_csv_loader as amateur
from data_pipeline.fetchers import mlb_stats_api, ncaa_college, statcast_savant
from data_pipeline.http_client import HttpClient, SourceUnavailable
from data_pipeline.processors import entity_matcher, normalizer, team_needs_builder


# ---------- translation ----------
def test_translation_matches_the_app():
    base = json.loads((config.APP_DATA_DIR / "baselines.json").read_text())
    cases = json.loads((config.REPO_DIR / "tests/fixtures/translation_parity.json").read_text())
    assert len(cases) >= 10
    for c in cases:
        got = normalizer.translate_prospect(c["prospect"], base)
        assert got["d1eScore"] == pytest.approx(c["d1eScore"], abs=1e-6), c["prospect"]["id"]
        assert got["rawScore"] == pytest.approx(c["rawScore"], abs=1e-6)


# ---------- HTTP ----------
class FakeResponse:
    def __init__(self, status, content=b"", headers=None):
        self.status_code, self.content, self.headers = status, content, headers or {}


class FakeSession:
    def __init__(self, *replies):
        self.replies, self.headers, self.calls = list(replies), {}, 0

    def get(self, url, timeout):
        self.calls += 1
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def client(tmp_path, *replies):
    return HttpClient(cache_dir=tmp_path, session=FakeSession(*replies), sleep=lambda s: None)


def test_second_request_comes_from_cache(tmp_path):
    c = client(tmp_path, FakeResponse(200, b"x"))
    assert c.get("https://a.test/1") == c.get("https://a.test/1") == b"x"
    assert c.session.calls == 1
    assert c.session.headers["User-Agent"] == config.USER_AGENT


def test_stale_cache_beats_a_failure(tmp_path):
    c = client(tmp_path, FakeResponse(200, b"old"), *[FakeResponse(503)] * 3)
    c.get("https://a.test/1")
    assert c.get("https://a.test/1", ttl=0) == b"old"


def test_retries_then_succeeds(tmp_path):
    c = client(tmp_path, requests.ConnectionError(), FakeResponse(429, headers={"Retry-After": "1"}), FakeResponse(200, b"ok"))
    assert c.get("https://a.test/1") == b"ok"


def test_forbidden_host_is_not_asked_again(tmp_path):
    c = client(tmp_path, FakeResponse(403))
    for path in "12":
        with pytest.raises(SourceUnavailable):
            c.get(f"https://a.test/{path}")
    assert c.session.calls == 1


def test_requests_to_one_host_are_spaced(tmp_path):
    waits = []
    c = HttpClient(cache_dir=tmp_path, session=FakeSession(FakeResponse(200), FakeResponse(200)), sleep=waits.append)
    c.get("https://a.test/1")
    c.get("https://a.test/2")
    assert waits and waits[0] == pytest.approx(config.DEFAULT_RATE_LIMIT, abs=0.3)


# ---------- matching ----------
@pytest.mark.parametrize("a,b", [("Peña Jr., José", "Jose Pena"), ("O'Brien, Pat", "Pat OBrien"), ("Smith, John, Jr.", "John Smith Jr."), ("J.T. Realmuto", "JT Realmuto")])
def test_names_normalize_to_the_same_key(a, b):
    assert entity_matcher.normalize_name(a) == entity_matcher.normalize_name(b)


def test_matching_uses_school_and_birth_date():
    a = {"name": "Matt Jones", "school": "Texas State University"}
    assert entity_matcher.match_score(a, {"name": "Matthew Jones", "school": "Texas State"}) > 86
    assert entity_matcher.match_score({"name": "Al Roe", "birth_date": "2005-01-01"}, {"name": "Al Roe", "birth_date": "2004-01-01"}) == 0
    left = [a, {"name": "Chris Lee", "school": "Rice"}]
    right = [{"name": "Chris Lee", "school": "Rice"}, {"name": "Matt Jones", "school": "Texas St."}]
    assert entity_matcher.match_entities(left, right) == {0: 1, 1: 0}


# ---------- NCAA ----------
def test_ncaa_aggregation_drops_team_totals():
    rows = []
    for contest, side in (("1", "10"), ("2", "20")):  # the side id changes every game
        rows += [
            {"contest_id": contest, "team_id": side, "name": "Doe, Sam", "position": "SS", "category": "batting", "ab": "4", "h": "2", "2b": "1", "hr": "1", "bb": "1", "k": "1"},
            {"contest_id": contest, "team_id": side, "name": "Texas", "position": None, "category": "batting", "ab": "30", "h": "9"},
            {"contest_id": contest, "team_id": side, "name": "Arm, Ty", "position": "P", "category": "pitching", "ip": "5.2", "er": "2", "so": "7", "bb": "1", "bf": "22", "h": "4", "hr_a": "0"},
        ]
    stats = pd.DataFrame(rows).reindex(columns=["contest_id", "team_id", "name", "position", "category", "ip", *dict.fromkeys(ncaa_college.BAT + ncaa_college.PIT)])
    roster = pd.DataFrame([{"team_id": "99", "player_name": "Sam Doe", "player_class": "So.", "height": "6-1", "hometown": "Austin, TX", "high_school": "X", "player_id": "7"}])
    lookup = pd.DataFrame([{"team_name": "Texas", "conference": "SEC", "division": 1, "season_team_id": "99"}])
    h, p = ncaa_college.season_lines(stats, roster, lookup)
    assert len(h) == len(p) == 1
    s = h.iloc[0]
    assert (s["pa"], s["avg"], s["slg"], s["player_class"], s["tier"], s["position"]) == (10, 0.5, 1.5, "So.", "P4", "SS")
    assert p.iloc[0]["ip"] == pytest.approx(34 / 3)
    assert p.iloc[0]["fip"] == pytest.approx(p.iloc[0]["era"])  # one pitcher is the whole league


def test_conference_tiers():
    assert config.conference_tier("SEC") == "P4"
    assert config.conference_tier("Sun Belt") == config.conference_tier("Unknown League") == "MID"
    assert config.conference_tier("SEC", division=3) == "D3"
    assert config.conference_tier("DI Independent", school="Oregon St.") == "P4"


# ---------- Statcast ----------
def test_barrels_and_approach_angle():
    assert list(statcast_savant.is_barrel(pd.Series([98, 98, 97, 116, 110]), pd.Series([28, 40, 28, 45, 5]))) == [True, False, False, True, False]
    vaa = statcast_savant.vertical_approach_angle(-138.0, -5.0, 28.0, -13.0)
    assert -6.5 < vaa < -3


# ---------- MLB API ----------
def test_draft_class_parses_api_json(tmp_path):
    pick = {"pickRound": "1", "pickNumber": 1, "pickValue": "10570600", "signingBonus": "8950000", "isPass": False, "school": {"name": "State", "schoolClass": "4YR JR", "state": "OR"},
            "person": {"id": 5, "fullName": "A B", "birthDate": "2002-08-28", "height": "5' 11\"", "weight": 199, "primaryPosition": {"abbreviation": "2B"}, "batSide": {"code": "L"}, "pitchHand": {"code": "R"}},
            "team": {"id": 114, "name": "Cleveland Guardians"}}
    c = client(tmp_path, FakeResponse(200, json.dumps({"drafts": {"rounds": [{"round": "1", "picks": [pick, {"isPass": True}]}]}}).encode()))
    (d,) = mlb_stats_api.draft_class(c, 2024)
    assert (d["height_in"], d["signing_bonus"], d["position"], d["team_id"]) == (71, 8950000, "2B", 114)


def test_team_needs_find_the_weak_spot():
    players = [{"team": t, "id": i, "name": "x", "position": pos, "age": 27, "pa": 500, "ops": ops, "ip": 0, "era": None, "gs": 0, "g": 0}
               for i, (t, pos, ops) in enumerate([("AAA", "SS", 0.550), ("BBB", "SS", 0.720), ("CCC", "SS", 0.860), ("AAA", "C", 0.9), ("BBB", "C", 0.7), ("CCC", "C", 0.6)])]
    needs = team_needs_builder.build_needs(players)
    assert needs["AAA"]["SS"] > needs["BBB"]["SS"] > needs["CCC"]["SS"]
    assert needs["AAA"]["C"] < 50
    invested = team_needs_builder.build_needs(players, [{"team_abbr": "AAA", "round": "1", "position": "SS"}])
    assert invested["AAA"]["SS"] < needs["AAA"]["SS"] and invested["BBB"]["SS"] > needs["BBB"]["SS"]
    assert sum(t["SS"] for t in invested.values()) == pytest.approx(sum(t["SS"] for t in needs.values()), abs=2)  # 50 stays average


# ---------- amateur CSV ----------
def test_template_round_trips():
    found, problems = amateur.load_csv(config.PIPELINE_DIR / "templates/amateur_prospects_template.csv")
    assert not problems and len(found) == 2
    hitter, pitcher = found
    assert hitter["lines"][0]["stats"]["avg"] == pytest.approx(44 / 98, abs=1e-4)
    assert hitter["tracking"]["sixty"] == 6.62
    assert pitcher["throws"] == "R" and pitcher["lines"][0]["n"] == 22.3
    assert set(pitcher["lines"][0]["stats"]) == {"era", "whip", "kPct", "bbPct", "fip"}
    assert normalizer.translate_prospect(hitter, normalizer.load_baselines())["d1eScore"]


def test_messy_export_is_mapped(tmp_path):
    src = tmp_path / "pg.csv"
    src.write_text("Player Name,Grad Year,Pos,Ht,Wt,State,60 yd,Exit Velo,B,T,GP\nJo Ray,2027,SS/2B,6-2,180 lbs,tx,6.71,98 mph,L,R,30\n,2027,OF,,,,,,,,\nBo Oz,2028,RHP,\"6'4\"\"\",200,FL,,,R,R,3\n")
    out = tmp_path / "out.csv"
    mapping = amateur.map_file(src, out, {"level": "SHOWCASE"}, interactive=False)
    assert mapping["name"] == "Player Name" and mapping["max_ev"] == "Exit Velo" and "GP" not in mapping.values()
    found, problems = amateur.load_csv(out)
    assert [p["name"] for p in found] == ["Jo Ray"]
    assert (found[0]["heightIn"], found[0]["state"], found[0]["tracking"]["maxEv"]) == (74, "TX", 98)
    assert any("no name" in m for m in problems) and any("Bo Oz" in m and "no stats" in m for m in problems)


def test_interactive_mapping_asks_for_required_columns(tmp_path):
    src = tmp_path / "x.csv"
    src.write_text("Athlete,Pos,60\nJo Ray,SS,6.7\n")
    answers = iter(["", "", "", "=2028", "=HS_PREP"])
    defaults = {}
    amateur.map_file(src, tmp_path / "o.csv", defaults, ask=lambda _: next(answers))
    assert defaults == {"draft_year": "2028", "level": "HS_PREP"}


def test_bad_values_are_reported_and_dropped():
    p, problems = amateur.row_to_prospect({"name": "A B", "draft_year": "2027", "level": "hs", "position": "C", "age": "45", "pop_time": "19.5", "max_ev": "99"}, "f:2")
    assert p["tracking"] == {"maxEv": 99} and p["ageEstimated"] and len(problems) == 3
    assert amateur.row_to_prospect({"name": "A", "draft_year": "2027", "level": "MLB", "position": "C"}, "f:2")[0] is None


# ---------- CLI ----------
def test_a_dead_source_keeps_the_last_good_file(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(config, "REPO_DIR", tmp_path)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "cache")
    export_to_app.write("draft_history.json", [{"name": "kept"}])
    export_to_app.write("manifest.json", {"steps": {"draft": {"status": "ok", "exported": 1, "source": "s", "at": str(time.time())}}})
    assert export_to_app.main(["--only", "draft", "--offline"]) == 0
    assert export_to_app.read("draft_history.json", None) == [{"name": "kept"}]
    assert export_to_app.read("manifest.json", {})["steps"]["draft"]["status"] == "stale"
