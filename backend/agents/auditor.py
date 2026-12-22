"""Auditor (Muse): enforce hard gates, challenge Trainer, publish verdict."""
from __future__ import annotations
import json
import os
from backend.agents.base import PipelineContext
from backend.db import save_memory

BACKTEST_PATH = "data/backtest.json"


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("auditor", "working", 10, "auditing backtest output")
    await ctx.think("auditor", "Challenge Trainer: verify Brier delta CI, ROI, CLV, leakage audit, N_filtered_trades>=500, underdog bias <=1.5x.", 95)
    if not os.path.exists(BACKTEST_PATH):
        await ctx.critique("auditor", "trainer", "backtest.json missing; cannot audit.", "error")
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
    ci = pooled.get("brier_delta_ci95")

    await ctx.tool("auditor", "check_gates", {
        "brier_ci": ci, "underdog_ratio": bias.get("ratio"),
        "n_filtered": pooled.get("n_filtered_trades"), "leakage": leakage
    }, f"verdict={verdict} reason={reason}", True)

    if ci and ci[1] is not None and ci[1] <= 0:
        await ctx.critique("auditor", "trainer_model", f"Brier delta CI {ci} upper bound <= 0 -> EDGE_REFUTED.", "error")
    if bias.get("triggered"):
        await ctx.critique("auditor", "sharp_quant", f"Underdog bias ratio {bias.get('ratio')}x > 1.5x gate triggered.", "warn")
    if (pooled.get("n_filtered_trades") or 0) < 500:
        await ctx.critique("auditor", "sample_size", f"N_filtered_trades={pooled.get('n_filtered_trades')} < 500 (shortfall {pooled.get('n_filtered_shortfall')}).", "warn")

    hard_gate_blocked = (
        verdict in ("EDGE_REFUTED", "INSUFFICIENT_SAMPLE")
        or (verdict == "EDGE_UNPROVEN" and bias.get("triggered", False))
    )

    await ctx.send("auditor", "working", 60, f"verdict={verdict}",
                   detail=f"reason={reason} underdog_ratio={bias.get('ratio')} hard_gate_blocked={hard_gate_blocked}")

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
    save_memory("auditor", "verdict", {"verdict": verdict, "blocked": hard_gate_blocked, "reason": reason})

    await ctx.handoff("auditor", "gatekeeper", f"Verdict {verdict}; hard_gate_blocked={hard_gate_blocked}. Publish predictions under R8.")
    await ctx.send("auditor", "passed" if not hard_gate_blocked else "blocked",
                   100, f"verdict={verdict}",
                   detail=f"hard_gate_blocked={hard_gate_blocked}")
    ctx.results["verdict"] = verdict
    ctx.results["hard_gate_blocked"] = hard_gate_blocked
    return audit
