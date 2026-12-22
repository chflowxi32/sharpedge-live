import os
import re
from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_root_serves_index():
    r = client.get("/")
    assert r.status_code == 200
    assert "SharpEdge Live" in r.text
    assert "Research output" in r.text


def test_static_css_and_js():
    assert client.get("/static/styles.css").status_code == 200
    assert client.get("/static/app.js").status_code == 200


def test_required_ids_present():
    html = client.get("/").text
    for el_id in [
        "sources-grid", "matches-tbody", "backtest-content", "predictions-tbody",
        "agent-cards", "console-log", "gate-banner", "inspector-modal",
        "verdict-pill", "btn-pipeline",
    ]:
        assert f'id="{el_id}"' in html, f"missing id {el_id}"


def test_no_banned_words_in_frontend():
    text = ""
    for path in ("frontend/index.html", "frontend/styles.css", "frontend/app.js"):
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                text += f.read().lower() + "\n"
    patterns = [r"\bguaranteed\b", r"\bsure shot\b", r"\block\b", r"\bfixed\b", r"can't lose"]
    sanitized = re.sub(r"position\s*:\s*fixed", "", text)
    for pat in patterns:
        assert not re.search(pat, sanitized), f"banned pattern present: {pat}"
