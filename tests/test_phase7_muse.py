from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_muse_chat_endpoint():
    r = client.post("/api/agents/chat", json={"agent": "auditor", "message": "Why is the verdict refuted?"})
    assert r.status_code == 200
    data = r.json()
    assert data["agent"] == "auditor"
    assert len(data["reply"]) > 20
    assert len(data["tools_used"]) >= 1


def test_muse_chat_upcoming():
    r = client.post("/api/agents/chat", json={"agent": "gatekeeper", "message": "Best upcoming match?"})
    assert r.status_code == 200
    assert "reply" in r.json()


def test_muse_memory_endpoint():
    r = client.get("/api/agents/memory")
    assert r.status_code == 200
    assert "memories" in r.json()


def test_pixel_agents_muse_hooks():
    js = client.get("/static/pixel-agents.js").text
    assert "onThought" in js
    assert "onTool" in js
    assert "onCritique" in js
    assert "MuseChat" in js
