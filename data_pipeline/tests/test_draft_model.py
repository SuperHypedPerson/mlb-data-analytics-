import numpy as np
import pandas as pd
import pytest

from data_pipeline.fetchers import mlb_stats_api, prep_lists
from data_pipeline.processors import draft_model as dm


def person(i, name, **kw):
    return {"mlb_id": i, "name": name, "alt_name": None, "birth_date": None, "state": "", "school": "", "school_class": "", "rank": None,
            "drafted": False, "round": None, "pick": None, **kw}


def hitters(rows):
    base = {"school": "Tech", "player_class": "So.", "hometown": "Tampa, FL", "height": "6-0", "position": "SS", "tier": "P4", "conference": "SEC",
            "pa": 200, "sb": 5, "kPct": 18.0, "bbPct": 10.0, "iso": 0.18, "avg": 0.3}
    return pd.DataFrame([{**base, **r} for r in rows])


def sources(rows, lists, **kw):
    f = hitters(rows)
    empty = f.iloc[:0].assign(ip=0.0, bf=1, g=1, hr_a=0)
    return dm.Sources({2025: {"hitter": f, "pitcher": empty}}, lists, **kw)


def one(src, key, draft=2026):
    f = dm.candidates(src, 2025, draft, "hitter")
    return f[f["key"] == key].iloc[0]


def test_school_names_are_learned_from_shared_players():
    f = hitters([{"key": "al a", "school": "Southern California"}, {"key": "bo b", "school": "Southern California"}, {"key": "cy c", "school": "Rice"}])
    listed = [person(1, "Al A", school="USC", school_class="4YR JR"), person(2, "Bo B", school="USC", school_class="4YR JR"), person(3, "Cy C", school="Elsewhere", school_class="4YR JR")]
    assert dm.school_map(f, listed) == {"USC": "Southern California"}  # one shared name is not enough


def test_link_needs_more_than_a_name():
    f = hitters([{"key": "sam hill", "state": "FL"}, {"key": "joe day", "state": "TX", "school": "A"}, {"key": "joe day", "state": "TX", "school": "B"}])
    assert set(dm.link(f, [person(1, "Sam Hill", state="FL")], {})) == {0}
    assert dm.link(f, [person(1, "Sam Hill", state="OH")], {}) == {}
    assert dm.link(f, [person(2, "Joe Day", state="TX")], {}) == {}  # two candidates, so no guess
    assert set(dm.link(f, [person(2, "Joe Day", state="TX", school="b")], {"b": "B"})) == {2}
    assert dm.link(f, [person(1, "Sam Hill", state="FL"), person(9, "Sam Hill", state="FL")], {}) == {}


def test_eligibility_and_signed_players():
    rows = [{"key": "soph"}, {"key": "frosh", "player_class": "Fr."}, {"key": "redshirt", "player_class": "Fr."}, {"key": "old frosh", "player_class": "Fr."},
            {"key": "senior", "player_class": "Sr."}, {"key": "signed", "player_class": "Jr."}, {"key": "went back", "player_class": "Jr."}]
    lists = {2024: [person(4, "Old Frosh", state="FL", birth_date="2005-01-01")],
             2025: [person(6, "Signed", state="FL", drafted=True, round="3"), person(7, "Went Back", state="FL", drafted=True, round="19")],
             2026: [person(7, "Went Back", state="FL", drafted=True, round="2")]}
    src = sources(rows, lists, first_season={("redshirt", "FL"): 2024}, signed={6, 7})
    f = dm.candidates(src, 2025, 2026, "hitter").set_index("key")
    assert f["eligible"].to_dict() == {"soph": True, "frosh": False, "redshirt": True, "old frosh": True, "senior": False, "signed": False, "went back": True}
    assert f.loc["went back", "drafted"] == 1 and f.loc["went back", "lastPick"] == {"year": 2025, "round": "19"}


def test_the_draft_being_predicted_never_feeds_the_inputs():
    rows = [{"key": "star"}, {"key": "other"}]
    quiet = sources(rows, {2025: [], 2026: []})
    loud = sources(rows, {2025: [], 2026: [person(1, "Star", state="FL", rank=1, birth_date="2004-01-01", drafted=True, round="1")]})
    a, b = (dm.candidates(s, 2025, 2026, "hitter") for s in (quiet, loud))
    pd.testing.assert_frame_equal(dm.features(a, "hitter"), dm.features(b, "hitter"))
    assert b["drafted"].tolist() == [1, 0] and b["topTen"].tolist() == [1, 0]


def test_logistic_recovers_known_odds_and_explains_them():
    rng = np.random.default_rng(1)
    x = pd.DataFrame({"a": rng.normal(size=20000), "b": rng.normal(size=20000)})
    truth = 1 / (1 + np.exp(-(-2 + 1.5 * x["a"])))
    m = dm.Logistic.fit(x, rng.random(len(x)) < truth, ridge=1)
    assert m.coef == pytest.approx([1.5, 0], abs=0.08)
    p = m.predict(x)
    assert p.mean() == pytest.approx(truth.mean(), abs=0.01)
    assert np.log(p / (1 - p)) == pytest.approx(m.intercept + m.parts(x).sum(axis=1))


def test_bar_is_the_line_three_in_four_beat():
    picks = hitters([{"kPct": float(k), "obp": 0.3 + k / 1000} for k in range(1, 21)])
    b = dm.stat_bars(picks, "hitter")["MI"]["P4"]["stats"]
    assert (picks["kPct"] <= b["kPct"]["bar"]).mean() == pytest.approx(0.75)
    assert (picks["obp"] >= b["obp"]["bar"]).mean() == pytest.approx(0.75)
    row = {"group": "MI", "tier": "P4", "kind": "hitter", "obp": 0.5, "iso": 0.0, "kPct": 1.0, "bbPct": 10.0}
    assert [c["clears"] for c in dm.check_bars(row, {"MI": {"P4": {"stats": b}}})] == [True, False, True, True]


def test_high_school_rate_uses_only_the_all_american_game():
    ev = lambda i, team: {"mlb_id": i, "league": "SG", "team": team}
    bios = {i: person(i, f"P{i}", birth_date=b) for i, b in {1: "2007-09-01", 2: "2007-09-01", 3: "2007-09-01", 4: "2008-09-01", 5: "2011-01-01"}.items()}
    r = dm.high_school({2025: [ev(1, "National"), ev(2, "American"), ev(3, "Red")], 2026: [ev(4, "National"), ev(5, "American")]}, bios,
                       {2026: [person(1, "P1", drafted=True), person(3, "P3", drafted=True)]}, 2027)
    assert (r["n"], r["drafted"], r["rate"]) == (2, 1, 0.5)
    assert [p["mlb_id"] for p in r["players"]] == [4]  # the 16-year-old is a later class


def entry(draft, name, rank=None, source="list", **kw):
    return {"source": source, "draft": draft, "rank": rank, "name": name, "aka": None, "grades": {}, **kw}


def letters(i):
    return chr(97 + i // 26) + chr(97 + i % 26)


def test_prep_odds_follow_rank_and_merge_sources():
    past = [entry(y, f"Prep {letters(i)}{'xy'[y - 2025]}", i + 1) for y in (2025, 2026) for i in range(100)]
    lists = {y: [person(y * 1000 + i, f"Prep {letters(i)}{'xy'[y - 2025]}", drafted=i < 30) for i in range(100)] for y in (2025, 2026)}
    now = [entry(2027, "Ace One", 1), entry(2027, "Ace One", 9, "other"), entry(2027, "Nick Name", 90, aka="Legal Name"), entry(2027, "Only Listed", source="other")]
    bios = {i: person(i, n, birth_date=b) for i, n, b in [(1, "Legal Name", "2008-09-01"), (2, "Show Case", "2008-09-01"), (3, "Too Young", "2011-01-01"), (4, "Past Kid", "2007-09-01")]}
    row = lambda i, team: {"mlb_id": i, "league": "SG", "team": team}
    r = dm.prep_odds(past + now, {2026: [row(1, "National"), row(2, "Red"), row(3, "Red")], 2025: [row(4, "Red")]}, bios, lists, 2027)
    by = {p["name"]: p for p in r["players"]}
    assert set(by) == {"Ace One", "Nick Name", "Only Listed", "Show Case"}
    assert by["Ace One"]["chance"] > 0.8 > 0.2 > by["Nick Name"]["chance"]
    assert len(by["Ace One"]["lists"]) == 2 and by["Nick Name"]["allAmerican"]
    assert by["Only Listed"]["chance"] == by["Show Case"]["chance"] == 0  # the one unranked past player went undrafted
    assert r["bands"][0] == {"from": 1, "to": 10, "n": 20, "drafted": 20} and r["unranked"] == {"n": 1, "drafted": 0}


def test_prep_odds_need_the_same_ranking_for_two_past_drafts():
    lists = {y: [person(y, "Prep Star", drafted=True)] for y in (2025, 2026)}
    assert dm.prep_odds([entry(2026, "Prep Star", 1), entry(2027, "Next Star", 1)], {}, {}, lists, 2027) is None
    assert dm.prep_odds([], {}, {}, lists, 2027) is None


def test_prep_lists_load(tmp_path):
    assert prep_lists.load(tmp_path) == ([], {})
    (tmp_path / "sources.csv").write_text("source,label,url,date\na,A list,https://example.com,2026-01-01\n")
    (tmp_path / "lists.csv").write_text("source,draft,rank,name,aka,position,grades\na,2027,3,José Example,,SS,Hit=55 Run=60\n")
    rows, sources = prep_lists.load(tmp_path)
    assert rows[0]["rank"] == 3 and rows[0]["aka"] is None and rows[0]["grades"] == {"Hit": 55, "Run": 60} and sources["a"]["label"] == "A list"
    (tmp_path / "lists.csv").write_text("source,draft,name,grades\nb,2027,X,\n")
    with pytest.raises(ValueError, match="line 2"):
        prep_lists.load(tmp_path)


def test_prospect_list_keeps_undrafted_players(monkeypatch):
    p = lambda i, **kw: {"person": {"id": i, "fullName": f"P {i}", "birthDate": "2005-01-01"}, "school": {"name": "X", "schoolClass": "4YR JR"}, "home": {"state": "Ohio"}, **kw}
    monkeypatch.setattr(mlb_stats_api, "_json", lambda *a, **k: {"prospects": [p(1), p(2, pickNumber=5, pickRound="1"), p(2)]})
    rows = mlb_stats_api.prospect_list(None, 2026)
    assert [(r["mlb_id"], r["drafted"], r["state"]) for r in rows] == [(1, False, "OH"), (2, True, "OH")]
