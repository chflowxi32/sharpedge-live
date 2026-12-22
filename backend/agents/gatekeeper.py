"""Gatekeeper (Muse): publish today's predictions, enforce R8, explain in plain words."""
from __future__ import annotations
import json
from backend.db import get_markets, save_memory
from backend.agents.base import PipelineContext, now_iso


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("gatekeeper", "working", 10, "building today's predictions")
    await ctx.think("gatekeeper", "Read audit verdict, apply R8: if EDGE_REFUTED or underdog bias blocked, never emit QUALIFIED_DEGRADED and disable live verification.", 94)

    try:
        with open("data/audit.json", "r", encoding="utf-8") as f:
            audit = json.load(f)
    except Exception:
        audit = {"verdict": "INSUFFICIENT_SAMPLE", "hard_gate_blocked": True, "reason": "no_audit"}

    verdict = audit.get("verdict", "INSUFFICIENT_SAMPLE")
    blocked = bool(audit.get("hard_gate_blocked", True))
    reasons = []
    if blocked:
        if verdict == "EDGE_REFUTED":
            reasons.append("verdict_refuted")
        if verdict == "INSUFFICIENT_SAMPLE":
            reasons.append("insufficient_sample")
        bias = audit.get("underdog_bias", {})
        if bias.get("triggered"):
            reasons.append(f"underdog_bias_{bias.get('ratio')}x")

    await ctx.tool("gatekeeper", "apply_r8", {"verdict": verdict, "blocked": blocked}, f"reasons={reasons}", True)

    rows = get_markets()
    out = []
    for m in rows:
        pm_prob = m.get("pm_prob") or 0.0
        shin = m.get("shin_fair_prob") or {}
        shin_max = max(shin.values()) if isinstance(shin, dict) and shin else None
        ml_prob = shin_max
        blend_w = 0.4
        blended = (blend_w * ml_prob + (1 - blend_w) * pm_prob) if ml_prob is not None else pm_prob
        status = m.get("status") or "EXCLUDED_NO_SHARP_LINE"
        if blocked and status == "QUALIFIED_DEGRADED":
            status = "WATCH"
        live_verify_allowed = (not blocked) and status == "QUALIFIED_DEGRADED"
        out.append({
            "match_id": m.get("match_id"),
            "fixture": m.get("fixture"),
            "league": m.get("league"),
            "kickoff_ts": m.get("kickoff_ts"),
            "pm_prob": pm_prob,
            "shin_sharp_prob": shin_max,
            "ml_model_prob": ml_prob,
            "blended_prob": round(blended, 4),
            "blend_weight_w": blend_w,
            "edge_pp": m.get("edge_pp"),
            "ev_taker_cents": m.get("ev_taker_cents"),
            "ev_maker_cents": m.get("ev_maker_cents"),
            "confidence": m.get("confidence", 20),
            "status": status,
            "flags": m.get("flags") or [],
            "live_verify_allowed": live_verify_allowed,
        })

    payload = {
        "generated_ts": now_iso(),
        "date_window": "today+48h",
        "verdict": verdict,
        "hard_gate": {
            "blocked": blocked,
            "reasons": reasons,
            "live_verify_disabled": blocked,
        },
        "rows": out,
    }
    with open("data/predictions.json", "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    save_memory("gatekeeper", "publish", {"rows": len(out), "verdict": verdict, "blocked": blocked})
    if blocked:
        await ctx.critique("gatekeeper", "promotions", f"Blocked {len(out)} rows from promotion: verdict={verdict}, reasons={reasons}.", "warn")
    await ctx.think("gatekeeper", f"Published {len(out)} plain-English prediction cards; hard_gate_blocked={blocked}.", 90)
    await ctx.send("gatekeeper", "blocked" if blocked else "passed", 100,
                   f"{len(out)} rows published",
                   detail=f"verdict={verdict} hard_gate_blocked={blocked}")
    return payload
