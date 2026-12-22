from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_pixel_agents_served_and_wired():
    js = client.get("/static/pixel-agents.js")
    assert js.status_code == 200
    assert "PixelAgents" in js.text
    assert "SPRITES" in js.text
    html = client.get("/").text
    assert "pixel-agents.js" in html


def test_simple_page_tab_and_panel():
    html = client.get("/").text
    assert 'data-tab="simple"' in html
    assert 'id="panel-simple"' in html
    assert 'id="simple-grid"' in html


def test_pixel_room_not_overwritten_by_agent_render():
    js = client.get("/static/app.js").text
    # renderAgentCards must return early when PixelAgents exists
    idx = js.find("function renderAgentCards")
    assert idx != -1
    snippet = js[idx:idx + 350]
    assert "window.PixelAgents" in snippet
    assert "return;" in snippet
