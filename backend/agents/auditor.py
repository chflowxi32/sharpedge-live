"""Auditor — read backtest, enforce gates, propagate verdict."""
from __future__ import annotations
import json
import os
from backend.agents.base import PipelineContext

BACKTEST_PATH = "data/backtest.json"


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("auditor", "working", 10, "auditing backtest output")
    if not os.path.exists(BACKTEST_PATH):
        await ctx.send("auditor", "error", 100, "backtest.json missing",
                       detail=f"path={BACKTEST_PATH}", level="error")
        return {"verdict": "INSUFFICIENT_SAMPLE", "error": "no_backtest"}

    with open(BACKTEST_PATH, "r", encoding="utf-8") as f:
        bt = json.load(f)

    verdict = bt.get("verdict", "INSUFFICIENT_SAMPLE")
    reason = bt.get("verdict_reason", "")
    bias = bt.get("underdog_bias", {})
    pooled = bt.get("pooled", {})
    leakage = bt.get("leakage_audit", {})

    # R8 propagation
    hard_gate_blocked = (
        verdict in ("EDGE_REFUTED", "INSUFFICIENT_SAMPLE")
        or (verdict == "EDGE_UNPROVEN" and bias.get("triggered", False))
    )

    await ctx.send("auditor", "working", 60, f"verdict={verdict}",
                   detail=f"reason={reason} underdog_ratio={bias.get('ratio')} "
                          f"hard_gate_blocked={hard_gate_blocked}")

    audit = {
        "verdict": verdict,
        "reason": reason,
        "hard_gate_blocked": hard_gate_blocked,
        "what_would_change": bt.get("what_would_change", ""),
        "underdog_bias": bias,
        "pooled": pooled,
        "leakage_audit": leakage,
        "models": bt.get("models", []),
        "folds": bt.get("folds", []),
        "ran_ts": bt.get("ran_ts"),
    }
    with open("data/audit.json", "w", encoding="utf-8") as f:
        json.dump(audit, f, indent=2)

    await ctx.send("auditor", "passed" if not hard_gate_blocked else "blocked",
                   100, f"verdict={verdict}",
                   detail=f"hard_gate_blocked={hard_gate_blocked}")
    ctx.results["verdict"] = verdict
    ctx.results["hard_gate_blocked"] = hard_gate_blocked
    return audit
