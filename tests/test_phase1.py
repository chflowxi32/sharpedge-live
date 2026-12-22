import pytest
from backend.quant.devig import shin_devig, shin_devig_with_z, proportional_devig
from backend.quant.scoring import (
    fee_per_share, compute_edge_pp, compute_ev_cents,
    confidence_score, classify_status,
)


def test_shin_known_line():
    z, probs = shin_devig_with_z([1.85, 3.80, 4.50])
    assert abs(sum(probs) - 1.0) < 1e-10
    assert abs(probs[0] - 0.5306) < 5e-4
    assert abs(probs[1] - 0.2550) < 5e-4
    assert abs(probs[2] - 0.2144) < 5e-4
    assert abs(z - 0.012991) < 5e-4


def test_shin_2way():
    probs = shin_devig([2.10, 1.80])
    assert abs(sum(probs) - 1.0) < 1e-10
    assert all(0 < p < 1 for p in probs)


def test_shin_three_examples_residual():
    for odds in ([1.85, 3.80, 4.50], [2.10, 3.40, 3.60], [1.50, 4.20, 6.50]):
        p = shin_devig(odds)
        assert abs(sum(p) - 1.0) < 1e-10


def test_proportional_deprecated():
    with pytest.warns(DeprecationWarning):
        p = proportional_devig([1.85, 3.80, 4.50])
    assert abs(sum(p) - 1.0) < 1e-12


def test_fees():
    assert fee_per_share(0.5, "global") == pytest.approx(0.0125)
    assert fee_per_share(0.5, "us") == pytest.approx(0.0275)
    assert fee_per_share(0.5, "global", maker=True) == 0.0


def test_ev_hand_example():
    ev_t = compute_ev_cents(0.286, 0.25, venue="global", maker=False, half_spread_cents=0.5)
    ev_m = compute_ev_cents(0.286, 0.25, venue="global", maker=True, half_spread_cents=0.5)
    assert ev_t == pytest.approx(2.16, abs=0.02)
    assert ev_m == pytest.approx(3.10, abs=0.02)


def test_allowlist_parsing():
    from backend.fetchers.sportsbook import parse_football_data_csv
    header = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR,PSCH,PSCD,PSCA,B365CH,B365CD,B365CA\n"
    csv = header + "E0,25/12/2026,15:00,Arsenal,Chelsea,2,1,H,2.10,3.40,3.60,2.00,3.50,3.80\n" \
                  "E0,26/12/2026,15:00,Spurs,Fulham,0,0,D,,,,2.50,3.20,2.90\n"
    rows = parse_football_data_csv(csv)
    assert rows[0]["allowlisted"] is True
    assert rows[0]["sharp_book"] == "Pinnacle Close"
    assert rows[1]["allowlisted"] is False
    assert rows[1]["sharp_book"] is None


def test_timestamp_gate_and_status():
    assert classify_status(allowlist_ok=True, ts_skew_s=14, anomaly=False,
        model_available=True, edge_pp=3.5, ev_cents=1.0, confidence=50,
        underdog_gate_blocked=False) == "QUALIFIED_DEGRADED"
    assert classify_status(allowlist_ok=True, ts_skew_s=120, anomaly=False,
        model_available=True, edge_pp=3.5, ev_cents=1.0, confidence=50,
        underdog_gate_blocked=False) == "EXCLUDED_STALE_TS"
    assert classify_status(allowlist_ok=False, ts_skew_s=14, anomaly=False,
        model_available=True, edge_pp=3.5, ev_cents=1.0, confidence=50,
        underdog_gate_blocked=False) == "EXCLUDED_NO_SHARP_LINE"
    assert classify_status(allowlist_ok=True, ts_skew_s=14, anomaly=False,
        model_available=True, edge_pp=3.5, ev_cents=1.0, confidence=50,
        underdog_gate_blocked=True) == "WATCH"
    assert classify_status(allowlist_ok=True, ts_skew_s=14, anomaly=False,
        model_available=True, edge_pp=-0.5, ev_cents=-0.2, confidence=50,
        underdog_gate_blocked=False) == "EXCLUDED_LOW_EV"
    assert classify_status(allowlist_ok=True, ts_skew_s=14, anomaly=False,
        model_available=True, edge_pp=3.5, ev_cents=1.0, confidence=30,
        underdog_gate_blocked=False) == "WATCH"


def test_confidence_floor():
    c = confidence_score(live_book_verified=False, model_tier="sharp_consensus",
                         volume_verified=False, ts_skew_s=14)
    assert c == 50
