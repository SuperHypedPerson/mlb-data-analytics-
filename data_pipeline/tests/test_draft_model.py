import numpy as np
import pandas as pd
import pytest

from data_pipeline.fetchers import mlb_stats_api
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


def test_prospect_list_keeps_undrafted_players(monkeypatch):
    p = lambda i, **kw: {"person": {"id": i, "fullName": f"P {i}", "birthDate": "2005-01-01"}, "school": {"name": "X", "schoolClass": "4YR JR"}, "home": {"state": "Ohio"}, **kw}
    monkeypatch.setattr(mlb_stats_api, "_json", lambda *a, **k: {"prospects": [p(1), p(2, pickNumber=5, pickRound="1"), p(2)]})
    rows = mlb_stats_api.prospect_list(None, 2026)
    assert [(r["mlb_id"], r["drafted"], r["state"]) for r in rows] == [(1, False, "OH"), (2, True, "OH")]
