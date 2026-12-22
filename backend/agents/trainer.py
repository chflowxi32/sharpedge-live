"""Trainer agent — run backtest, update model registry."""
from __future__ import annotations
import asyncio
from backend.backtest.walkforward import run_backtest, SEASON_ORDER
from backend.agents.base import PipelineContext


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("trainer", "working", 5, "starting walk-forward backtest")
    try:
        result = await asyncio.to_thread(run_backtest, SEASON_ORDER)
        n = result["pooled"]["n_rows"]
        await ctx.send("trainer", "passed", 100, f"backtest completed on {n} rows",
                       detail=f"verdict={result['verdict']} reason={result['verdict_reason']}")
        return result
    except Exception as e:
        await ctx.send("trainer", "error", 100, "backtest failed",
                       detail=str(e), level="error")
        return {"error": str(e)}
