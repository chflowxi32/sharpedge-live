"""Simple JSON model registry for continuous training versions."""
from __future__ import annotations
import json
import os
from datetime import datetime, timezone

REG_PATH = "data/models/registry.json"


def _load(path: str = REG_PATH):
    if not os.path.exists(path):
        return {"models": []}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"models": []}


def save_model_record(version, desc, trained_through, oos_brier, blend_weight, artifact="", path: str = REG_PATH):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = _load(path)
    rec = {
        "version": version,
        "desc": desc,
        "trained_through": trained_through,
        "oos_brier": round(oos_brier, 5) if oos_brier is not None else None,
        "blend_weight": round(blend_weight, 4) if blend_weight is not None else None,
        "artifact": artifact,
        "created_ts": datetime.now(timezone.utc).isoformat(),
    }
    models = [m for m in data.get("models", []) if m.get("version") != version]
    models.append(rec)
    data["models"] = models
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    return rec


def load_registry(path: str = REG_PATH):
    return _load(path)
