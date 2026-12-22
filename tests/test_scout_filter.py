from backend.agents.scout import _is_sports_market, _infer_league


def test_rejects_political():
    m = {"question": "Will Adam Hamilton win the 2028 Democratic presidential nomination?",
         "_event_title": "2028 Democratic Nomination", "_event_tags": []}
    assert _is_sports_market(m) is False


def test_accepts_soccer_event():
    m = {"question": "Will Arsenal win?",
         "_event_title": "Arsenal vs. Chelsea",
         "_event_tags": ["sports", "epl", "premier-league"]}
    assert _is_sports_market(m) is True
    assert _infer_league(m) == "EPL"


def test_accepts_nfl_event():
    m = {"question": "Will the Bills beat the Broncos?",
         "_event_title": "Buffalo Bills vs Denver Broncos",
         "_event_tags": ["sports", "nfl"]}
    assert _is_sports_market(m) is True
    assert _infer_league(m) == "NFL"


def test_moneyline_filter_excludes_props():
    from backend.agents.scout import _is_moneyline_market
    assert _is_moneyline_market({"question": "Will Manchester United FC win on 2026-12-27?"}) is True
    assert _is_moneyline_market({"question": "Will Manchester United FC vs. Nottingham Forest FC end in a draw?"}) is True
    assert _is_moneyline_market({"question": "Exact Score: Tottenham Hotspur FC 0 - 0 Brighton & Hove Albion FC?"}) is False
    assert _is_moneyline_market({"question": "Will both teams score?"}) is False
    assert _is_moneyline_market({"question": "Total goals over 2.5?"}) is False
