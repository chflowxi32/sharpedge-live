"""FastAPI app — endpoints per API_CONTRACT.md + SSE stream."""
from __future__ import annotations
import asyncio
import json
import os
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, BackgroundTasks, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from backend.db import (
    init_db, get_sources, get_markets, get_market_by_id,
    get_logs, now_iso,
)
from backend.orchestrator import ORCHESTRATOR
from backend.fetchers.polymarket import get_book
from backend.models.registry import load_registry

app = FastAPI(title="SharpEdge Live", version="0.3.0")
FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
)

init_db()

DEFAULT_SETTINGS = {
    "venue_default": "global",
    "half_spread_cents": 0.5,
    "min_edge_pp": 3.0,
    "max_ts_skew_s": 60,
    "n_filtered_trade_gate": 500,
    "underdog_bias_gate": 1.5,
    "favorites_only": False,
    "odds_api_key_set": bool(os.environ.get("ODDS_API_KEY")),
    "leagues_enabled": ["EPL", "LaLiga", "Bundesliga", "SerieA", "Ligue1", "UCL", "MLS"],
}
SETTINGS_PATH = "data/settings.json"


def _load_settings():
    if os.path.exists(SETTINGS_PATH):
        try:
            with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            out = dict(DEFAULT_SETTINGS)
            out.update(data)
            return out
        except Exception:
            pass
    return dict(DEFAULT_SETTINGS)


def _save_settings(s):
    os.makedirs(os.path.dirname(SETTINGS_PATH), exist_ok=True)
    with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
        json.dump(s, f, indent=2)


def _audit_gate():
    """Return (blocked, reason) from audit.json, fallback backtest.json."""
    audit = None
    for p in ("data/audit.json", "data/backtest.json"):
        if os.path.exists(p):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    audit = json.load(f)
                break
            except Exception:
                continue
    if not audit:
        return True, "no_backtest"
    verdict = audit.get("verdict", "INSUFFICIENT_SAMPLE")
    if "hard_gate_blocked" in audit:
        blocked = bool(audit["hard_gate_blocked"])
    else:
        bias = audit.get("underdog_bias", {})
        blocked = (
            verdict in ("EDGE_REFUTED", "INSUFFICIENT_SAMPLE")
            or (verdict == "EDGE_UNPROVEN" and bias.get("triggered", False))
        )
    reason = audit.get("verdict_reason") or audit.get("reason") or verdict
    return blocked, f"verdict {verdict} ({reason})"


@app.get("/api/health")
def health():
    return {"status": "ok", "ts": now_iso(), "version": "0.3.0"}


@app.get("/api/settings")
def get_settings():
    return _load_settings()


@app.post("/api/settings")
async def post_settings(payload: dict):
    s = _load_settings()
    s.update(payload or {})
    _save_settings(s)
    return s


@app.get("/api/sources")
def sources():
    rows = get_sources()
    if not rows:
        rows = [
            {"name": "polymarket_gamma", "url": "https://gamma-api.polymarket.com/markets",
             "status": "unverified", "last_fetch_ts": None, "row_count": None, "error": None,
             "notes": "not fetched yet"},
            {"name": "football_data_co_uk", "url": "https://www.football-data.co.uk/mmz4281/",
             "status": "unverified", "last_fetch_ts": None, "row_count": None, "error": None,
             "notes": "historical only"},
        ]
    return {"sources": rows}


@app.post("/api/gather")
async def gather(payload: dict, bg: BackgroundTasks):
    league = (payload or {}).get("league") or "EPL"
    bg.add_task(ORCHESTRATOR.run_pipeline, league=league, retrain=True, backtest=True, predict_today=True)
    return {"run_id": ORCHESTRATOR.current_run_id, "started_ts": now_iso(),
            "note": "subscribe to /api/agents/stream"}


@app.get("/api/matches")
def matches(league: str | None = None, status: str | None = None,
            favorites_only: bool = False, limit: int = 200, offset: int = 0):
    rows = get_markets(league=league, status=status, favorites_only=favorites_only,
                       limit=limit, offset=offset)
    return {"count": len(rows), "rows": rows}


@app.get("/api/match/{match_id}")
def match_detail(match_id: str):
    m = get_market_by_id(match_id)
    if not m:
        raise HTTPException(status_code=404, detail="match not found")
    return m


@app.get("/api/match/{match_id}/live-book")
def live_book(match_id: str):
    blocked, reason = _audit_gate()
    if blocked:
        return JSONResponse(status_code=403, content={
            "error": "live_verify_blocked", "reason": reason,
        })
    m = get_market_by_id(match_id)
    if not m:
        raise HTTPException(status_code=404, detail="match not found")
    token_id = m.get("pm_token_id")
    if not token_id:
        raise HTTPException(status_code=400, detail="no token_id for market")
    try:
        book = get_book(token_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"clob book fetch failed: {e}")
    bids = book.get("bids") or []
    asks = book.get("asks") or []
    best_bid = max((float(b.get("price", 0)) for b in bids), default=0.0)
    positive_asks = [float(a.get("price", 1)) for a in asks if float(a.get("price", 1)) > 0]
    best_ask = min(positive_asks, default=0.0)
    ask_sizes = [float(a.get("size", 0)) for a in asks if abs(float(a.get("price", 0)) - best_ask) < 1e-9]
    bid_sizes = [float(b.get("size", 0)) for b in bids if abs(float(b.get("price", 0)) - best_bid) < 1e-9]
    return {
        "match_id": match_id,
        "ts": now_iso(),
        "best_bid": best_bid,
        "best_ask": best_ask,
        "ask_size_top": sum(ask_sizes),
        "bid_size_top": sum(bid_sizes),
        "depth_at_ask_usd": round(sum(ask_sizes) * best_ask, 2) if ask_sizes else 0.0,
        "source": "clob.polymarket.com/book",
    }


@app.get("/api/backtest")
def backtest():
    path = "data/backtest.json"
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="run backtest first")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


@app.post("/api/backtest/run")
async def backtest_run(payload: dict, bg: BackgroundTasks):
    from backend.backtest.walkforward import run_backtest
    seasons = (payload or {}).get("seasons")
    bg.add_task(run_backtest, seasons)
    return {"run_id": "sync", "note": "backtest running in background"}


@app.post("/api/train")
async def train(payload: dict, bg: BackgroundTasks):
    league = (payload or {}).get("league") or "EPL"
    bg.add_task(ORCHESTRATOR.run_pipeline, league=league, retrain=True, backtest=True, predict_today=False)
    return {"run_id": ORCHESTRATOR.current_run_id, "note": "trainer + auditor running"}


@app.get("/api/models")
def models():
    return load_registry()


@app.get("/api/predictions/today")
def predictions_today():
    path = "data/predictions.json"
    if not os.path.exists(path):
        try:
            with open("data/backtest.json", "r", encoding="utf-8") as f:
                bt = json.load(f)
            blocked, _ = _audit_gate()
            return {
                "generated_ts": now_iso(),
                "date_window": "today+48h",
                "verdict": bt.get("verdict"),
                "hard_gate": {
                    "blocked": blocked,
                    "reasons": [bt.get("verdict_reason", "")],
                    "live_verify_disabled": blocked,
                },
                "rows": [],
            }
        except Exception:
            raise HTTPException(status_code=404, detail="run pipeline first")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


@app.get("/api/agents/state")
def agents_state():
    return ORCHESTRATOR.snapshot()


@app.post("/api/pipeline/run")
async def pipeline_run(payload: dict, bg: BackgroundTasks):
    league = (payload or {}).get("league") or "EPL"
    retrain = (payload or {}).get("retrain", True)
    backtest = (payload or {}).get("backtest", True)
    predict = (payload or {}).get("predict_today", True)
    import uuid as _uuid
    run_id = str(_uuid.uuid4())
    ORCHESTRATOR.current_run_id = run_id
    bg.add_task(ORCHESTRATOR.run_pipeline, league=league,
                retrain=retrain, backtest=backtest, predict_today=predict,
                run_id=run_id)
    return {"run_id": run_id}


@app.get("/api/logs")
def logs(agent: str | None = None, level: str | None = None, limit: int = 300):
    rows = get_logs(agent=agent, level=level, limit=limit)
    return {"count": len(rows), "rows": rows}


@app.get("/api/agents/stream")
async def agents_stream(request: Request):
    async def gen():
        yield ("event: agent_update\n"
               "data: " + json.dumps({
                   "run_id": ORCHESTRATOR.current_run_id,
                   "agent": "orchestrator", "status": "idle",
                   "progress": 0, "step": "ready", "ts": now_iso(),
               }) + "\n\n")
        while True:
            if await request.is_disconnected():
                break
            try:
                evt = await asyncio.wait_for(ORCHESTRATOR.queue.get(), timeout=15.0)
            except asyncio.TimeoutError:
                yield f"event: heartbeat\ndata: {json.dumps({'ts': now_iso()})}\n\n"
                continue
            yield f"event: {evt['event']}\ndata: {json.dumps(evt['data'])}\n\n"
    return StreamingResponse(gen(), media_type="text/event-stream")

@app.get("/")
def _serve_index():
    idx = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.exists(idx):
        return FileResponse(idx)
    return JSONResponse(status_code=404, content={"error": "frontend_not_built"})


if os.path.isdir(FRONTEND_DIR):
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

@app.post("/api/cache/wipe")
def cache_wipe():
    from backend.db import wipe_markets
    wipe_markets()
    if os.path.exists("data/predictions.json"):
        try:
            os.remove("data/predictions.json")
        except Exception:
            pass
    return {"status": "ok", "ts": now_iso()}

@app.post("/api/agents/chat")
async def agents_chat(payload: dict):
    from backend.agents.muse_core import answer_chat
    from backend.db import save_memory
    agent = (payload or {}).get("agent") or "auditor"
    message = (payload or {}).get("message") or "Why is the verdict refuted?"
    if agent not in ("scout", "sharp_quant", "trainer", "auditor", "gatekeeper"):
        agent = "auditor"
    result = answer_chat(agent, message)
    try:
        save_memory(agent, "chat", {"question": message, "reply": result.get("reply", "")[:400]})
    except Exception:
        pass
    return result


@app.get("/api/agents/memory")
def agents_memory(agent: str | None = None, limit: int = 50):
    from backend.db import get_memories
    return {"count": len(get_memories(agent=agent, limit=limit)), "memories": get_memories(agent=agent, limit=limit)}
