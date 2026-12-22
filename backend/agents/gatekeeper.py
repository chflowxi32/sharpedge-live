"""Gatekeeper — build today's predictions, apply R8 hard gate."""
from __future__ import annotations
import json
from backend.db import get_markets
from backend.agents.base import PipelineContext, now_iso


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("gatekeeper", "working", 10, "building today's predictions")

    # Load audit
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

    rows = get_markets()
    out = []
    for m in rows:
        pm_prob = m.get("pm_prob") or 0.0
        shin = m.get("shin_fair_prob") or {}
        shin_max = max(shin.values()) if isinstance(shin, dict) and shin else None

        # ML model = Poisson not live-available; use shin as reference when present
        ml_prob = shin_max
        blend_w = 0.4
        blended = (blend_w * ml_prob + (1 - blend_w) * pm_prob) if ml_prob is not None else pm_prob

        edge_pp = m.get("edge_pp")
        ev_t = m.get("ev_taker_cents")
        ev_m = m.get("ev_maker_cents")
        confidence = m.get("confidence", 20)
        status = m.get("status") or "EXCLUDED_NO_SHARP_LINE"

        # R8: never allow QUALIFIED_DEGRADED when blocked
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
            "edge_pp": edge_pp,
            "ev_taker_cents": ev_t,
            "ev_maker_cents": ev_m,
            "confidence": confidence,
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

    await ctx.send("gatekeeper", "blocked" if blocked else "passed", 100,
                   f"{len(out)} rows published",
                   detail=f"verdict={verdict} hard_gate_blocked={blocked}")
    return payload
