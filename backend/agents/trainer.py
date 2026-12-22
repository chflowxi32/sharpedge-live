"""Trainer (Muse): walk-forward backtest, leakage check, model registry."""
from __future__ import annotations
import asyncio
from backend.backtest.walkforward import run_backtest, SEASON_ORDER
from backend.agents.base import PipelineContext
from backend.db import save_memory


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("trainer", "working", 5, "starting walk-forward backtest")
    await ctx.think("trainer", "Plan: expanding-window seasons (2223->2324->2425->2526), fit beta & blend weights only on past seasons, never shuffle or peek forward.", 94)
    try:
        await ctx.tool("trainer", "walkforward", {"seasons": SEASON_ORDER}, "running expanding folds", True)
        result = await asyncio.to_thread(run_backtest, SEASON_ORDER)
        n = result["pooled"]["n_rows"]
        ci = result["pooled"].get("brier_delta_ci95")
        verdict = result.get("verdict")
        await ctx.think("trainer", f"Walk-forward finished: N={n}, Brier delta={result['pooled'].get('brier_delta')}, CI95={ci}, verdict={verdict}.", 90)
        if ci and ci[1] is not None and ci[1] <= 0:
            await ctx.critique("trainer", "model", f"Brier delta CI {ci} is entirely below zero — model is worse than closing sharp line.", "error")
        leakage = result.get("leakage_audit", {})
        if leakage.get("cross_period") != "PASS":
            await ctx.critique("trainer", "leakage", "Cross-period leakage check failed.", "error")
        save_memory("trainer", "backtest", {
            "n_rows": n, "verdict": verdict, "brier_delta": result["pooled"].get("brier_delta"),
            "ci95": ci,
        })
        await ctx.handoff("trainer", "auditor", f"Backtest complete: verdict={verdict}; audit gates next.")
        await ctx.send("trainer", "passed", 100, f"backtest completed on {n} rows",
                       detail=f"verdict={verdict} reason={result['verdict_reason']}")
        return result
    except Exception as e:
        await ctx.critique("trainer", "backtest", f"Backtest failed: {e}", "error")
        await ctx.send("trainer", "error", 100, "backtest failed", detail=str(e), level="error")
        return {"error": str(e)}
