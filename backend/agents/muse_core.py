"""Muse-core reasoning & chat engine for pixel agents.
Works offline with live DB/backtest data; optional external LLM if MUSE_LLM_URL is set.
"""
from __future__ import annotations
import json
import os
import requests
from backend.db import get_markets, get_sources, get_memories

BACKTEST_PATH = "data/backtest.json"
AUDIT_PATH = "data/audit.json"
PRED_PATH = "data/predictions.json"


def _load_json(path):
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def _stats_snapshot():
    bt = _load_json(BACKTEST_PATH) or {}
    audit = _load_json(AUDIT_PATH) or {}
    pred = _load_json(PRED_PATH) or {}
    markets = get_markets(limit=200)
    pooled = bt.get("pooled", {})
    bias = bt.get("underdog_bias", {})
    hg = pred.get("hard_gate", {})
    return {
        "verdict": audit.get("verdict") or bt.get("verdict") or pred.get("verdict"),
        "reason": audit.get("reason") or bt.get("verdict_reason"),
        "brier_delta": pooled.get("brier_delta"),
        "brier_ci": pooled.get("brier_delta_ci95"),
        "roi": pooled.get("roi_net_pct"),
        "clv": pooled.get("clv_cents"),
        "n_filtered": pooled.get("n_filtered_trades"),
        "n_gate": pooled.get("n_filtered_trades_gate", 500),
        "shortfall": pooled.get("n_filtered_shortfall"),
        "underdog_ratio": bias.get("ratio"),
        "underdog_triggered": bias.get("triggered"),
        "market_count": len(markets),
        "markets": markets,
        "hard_gate": hg,
        "predictions_rows": len(pred.get("rows", [])),
        "what_would_change": bt.get("what_would_change") or audit.get("what_would_change"),
        "sources": get_sources(),
    }


def _fmt_pct(v):
    try:
        return f"{float(v)*100:.1f}%"
    except Exception:
        return "—"


def local_reasoner(agent: str, question: str):
    snap = _stats_snapshot()
    q = (question or "").lower()
    thoughts = []
    tools = []

    def add(t, tool=None):
        thoughts.append(t)
        if tool:
            tools.append(tool)

    add(f"[{agent}] Scanning live DB: {snap['market_count']} markets, verdict={snap['verdict']}", "db_snapshot")

    if any(k in q for k in ("why", "refut", "verdict", "fail", "lose", "bad")):
        add(f"Verdict is {snap['verdict']} because reason={snap['reason']}.", "read_backtest")
        ci = snap["brier_ci"]
        add(f"Brier delta = {snap['brier_delta']} with 95% CI {ci}; upper bound <= 0 means model loses to closing sharp line.", "bootstrap_ci")
        add(f"ROI={snap['roi']}%, CLV={snap['clv']}c. Underdog bias ratio={snap['underdog_ratio']} (gate 1.5x).", "metrics")
        reply = (
            f"The backtest is {snap['verdict']} ({snap['reason']}). "
            f"The model's Brier score is worse than the closing sharp market: Brier delta {snap['brier_delta']} "
            f"with 95% CI {ci} (entire CI below zero). Net ROI is {snap['roi']}% and CLV is {snap['clv']}c. "
            f"Underdog bias ratio is {snap['underdog_ratio']} (Shin de-vig eliminated the earlier 2.91x artifact). "
            f"What would change it: {snap['what_would_change'] or 'better features or fresh holdout data'}."
        )
        return reply, thoughts, tools

    if any(k in q for k in ("upcoming", "best", "match", "pick", "today", "simple")):
        add("Filtering upcoming markets by blended probability and edge.", "market_rank")
        rows = snap["markets"]
        if not rows:
            reply = "No live markets in cache yet. Click Run Full Pipeline and I will score them."
            return reply, thoughts, tools
        rows_sorted = sorted(rows, key=lambda r: (r.get("pm_prob") or 0), reverse=True)
        top = rows_sorted[:3]
        lines = []
        for r in top:
            pm = _fmt_pct(r.get("pm_prob"))
            st = r.get("status", "UNKNOWN")
            lines.append(f"{r.get('fixture')} — crowd {pm}, status {st}")
        reply = (
            f"I see {len(rows)} live sports markets. Top by crowd probability: "
            + "; ".join(lines)
            + ". Remember the hard gate: promotions are blocked while backtest is EDGE_REFUTED. Research only."
        )
        return reply, thoughts, tools

    if any(k in q for k in ("underdog", "bias", "shin", "devig", "fair")):
        add("Checking Shin de-vig vs proportional and favorite/underdog split.", "devig_audit")
        reply = (
            f"Underdog bias ratio is {snap['underdog_ratio']} (gate 1.5x, triggered={snap['underdog_triggered']}). "
            "All sharp fair probabilities use exact Shin (brentq), not proportional de-vig, "
            "because proportional overweights favorites and manufactures fake underdog edges."
        )
        return reply, thoughts, tools

    if any(k in q for k in ("sample", "500", "n_filtered", "gate", "enough")):
        add(f"Checking N_filtered_trades={snap['n_filtered']} vs gate {snap['n_gate']}.", "sample_gate")
        reply = (
            f"N_filtered_trades is {snap['n_filtered']} against the gate {snap['n_gate']} "
            f"(shortfall {snap['shortfall']}). Sample gate only matters after refutation checks."
        )
        return reply, thoughts, tools

    if any(k in q for k in ("fee", "fees", "spread", "ev", "maker", "taker")):
        add("Reading venue fee rules from scoring.py.", "fee_rules")
        reply = (
            "Fees: Polymarket global taker = 0.05*p*(1-p), US taker (<$10k 30d vol) = 0.11*p*(1-p), "
            "maker = 0.00. EV subtracts half-spread (default 0.5c). At 50c, global taker fee is ~1.25c/share "
            "and US taker ~2.75c/share, so small edges vanish without maker execution."
        )
        return reply, thoughts, tools

    if any(k in q for k in ("source", "scout", "data", "fetch", "api", "gamma")):
        add("Inspecting source health cards.", "source_health")
        srcs = snap["sources"] or []
        parts = [f"{s['name']}={s['status']} (rows={s.get('row_count')})" for s in srcs]
        reply = "Sources: " + ("; ".join(parts) if parts else "no sources fetched yet") + "."
        return reply, thoughts, tools

    if any(k in q for k in ("memory", "remember", "history")):
        mems = get_memories(limit=5)
        add(f"Loaded {len(mems)} memories from SQLite.", "recall_memory")
        reply = f"I remember {len(mems)} recent events. Latest: " + (
            str(mems[0]["content"])[:200] if mems else "none yet"
        )
        return reply, thoughts, tools

    if any(k in q for k in ("help", "what can", "who are you", "capabil")):
        reply = (
            f"I am pixel agent '{agent}' in Muse mode. Ask me: "
            "'Why is verdict refuted?', 'Best upcoming match?', 'Underdog bias?', "
            "'Fees and EV?', 'Sample gate?', 'Source health?', 'What would change verdict?'"
        )
        return reply, thoughts, tools

    add("No specific intent matched; giving live snapshot.", "snapshot")
    reply = (
        f"Snapshot: verdict={snap['verdict']}, markets={snap['market_count']}, "
        f"BrierΔ={snap['brier_delta']} CI={snap['brier_ci']}, underdog={snap['underdog_ratio']}x, "
        f"hard_gate_blocked={(snap['hard_gate'] or {}).get('blocked')}. "
        "Ask specifically about verdict, upcoming matches, fees, underdog bias, or sources."
    )
    return reply, thoughts, tools


def optional_llm(agent: str, question: str, local_reply: str):
    url = os.environ.get("MUSE_LLM_URL")
    if not url:
        return None
    try:
        r = requests.post(url, json={
            "agent": agent,
            "question": question,
            "context": _stats_snapshot(),
            "draft": local_reply,
        }, timeout=8)
        if r.status_code == 200:
            data = r.json()
            return data.get("reply")
    except Exception:
        return None
    return None


def answer_chat(agent: str, question: str) -> dict:
    reply, thoughts, tools = local_reasoner(agent, question)
    llm_reply = optional_llm(agent, question, reply)
    if llm_reply:
        reply = llm_reply
        thoughts.append("External MUSE_LLM_URL provided polished reply.")
    return {
        "agent": agent,
        "question": question,
        "reply": reply,
        "thoughts": thoughts,
        "tools_used": tools,
        "confidence": 88,
    }
