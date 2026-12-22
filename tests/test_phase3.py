import json
import os
from fastapi.testclient import TestClient
from backend.main import app

# Ensure audit.json exists (R8 gate) derived from existing backtest.json
def _ensure_audit():
    if os.path.exists("data/audit.json"):
        return
    if os.path.exists("data/backtest.json"):
        with open("data/backtest.json", "r", encoding="utf-8") as f:
            bt = json.load(f)
        verdict = bt.get("verdict", "INSUFFICIENT_SAMPLE")
        bias = bt.get("underdog_bias", {})
        blocked = (
            verdict in ("EDGE_REFUTED", "INSUFFICIENT_SAMPLE")
            or (verdict == "EDGE_UNPROVEN" and bias.get("triggered", False))
        )
        audit = {
            "verdict": verdict,
            "reason": bt.get("verdict_reason", ""),
            "hard_gate_blocked": blocked,
            "what_would_change": bt.get("what_would_change", ""),
            "underdog_bias": bias,
            "pooled": bt.get("pooled", {}),
            "leakage_audit": bt.get("leakage_audit", {}),
            "models": bt.get("models", []),
            "folds": bt.get("folds", []),
            "ran_ts": bt.get("ran_ts"),
        }
        os.makedirs("data", exist_ok=True)
        with open("data/audit.json", "w", encoding="utf-8") as f:
            json.dump(audit, f, indent=2)

_ensure_audit()
client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_settings_roundtrip():
    r = client.get("/api/settings")
    assert r.status_code == 200
    s = r.json()
    assert s["n_filtered_trade_gate"] == 500
    assert s["underdog_bias_gate"] == 1.5

    r2 = client.post("/api/settings", json={"favorites_only": True})
    assert r2.status_code == 200
    assert r2.json()["favorites_only"] is True

    r3 = client.post("/api/settings", json={"favorites_only": False})
    assert r3.json()["favorites_only"] is False


def test_sources_endpoint():
    r = client.get("/api/sources")
    assert r.status_code == 200
    assert "sources" in r.json()


def test_backtest_returns_refuted():
    r = client.get("/api/backtest")
    assert r.status_code == 200
    data = r.json()
    assert data["verdict"] == "EDGE_REFUTED"
    assert data["pooled"]["brier_delta_ci95"][1] <= 0


def test_predictions_hard_gate_blocked():
    r = client.get("/api/predictions/today")
    assert r.status_code == 200
    data = r.json()
    assert data["hard_gate"]["blocked"] is True
    assert data["hard_gate"]["live_verify_disabled"] is True


def test_live_book_blocked_by_r8():
    r = client.get("/api/match/nonexistent/live-book")
    assert r.status_code == 403
    body = r.json()
    assert body["error"] == "live_verify_blocked"


def test_agents_state_idle():
    r = client.get("/api/agents/state")
    assert r.status_code == 200
    d = r.json()
    assert d["pipeline_running"] is False
    assert len(d["agents"]) == 5
    names = {a["name"] for a in d["agents"]}
    assert names == {"scout", "sharp_quant", "trainer", "auditor", "gatekeeper"}


def test_matches_endpoint_empty_ok():
    r = client.get("/api/matches?limit=10")
    assert r.status_code == 200
    assert "rows" in r.json()


def test_logs_endpoint():
    r = client.get("/api/logs?limit=10")
    assert r.status_code == 200
    assert "rows" in r.json()


def test_no_banned_words_in_backtest():
    with open("data/backtest.json", "r", encoding="utf-8") as f:
        text = f.read().lower()
    for word in ("guaranteed", "sure shot", "lock", "fixed", "can't lose"):
        assert word not in text, f"banned word: {word}"
