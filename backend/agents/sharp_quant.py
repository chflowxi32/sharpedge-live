"""Sharp Quant — allowlist, Shin, TS gate, EV, status."""
from __future__ import annotations
import os
from datetime import datetime, timezone
from backend.db import get_markets, upsert_market
from backend.quant.devig import shin_devig
from backend.quant.scoring import compute_edge_pp, compute_ev_cents, confidence_score, classify_status
from backend.agents.base import PipelineContext, now_iso

ODDS_API_KEY_ENV = "ODDS_API_KEY"


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("sharp_quant", "working", 10, "loading live markets")
    rows = get_markets()
    if not rows:
        await ctx.send("sharp_quant", "passed", 100, "no live markets to score")
        return {"processed": 0}

    live_sharp_configured = bool(os.environ.get(ODDS_API_KEY_ENV))
    processed = 0

    for i, m in enumerate(rows):
        try:
            pm_prob = m.get("pm_prob")
            if pm_prob is None:
                continue

            if not live_sharp_configured:
                # Honest fallback: no live sharp source configured
                updated = dict(m)
                updated["status"] = "EXCLUDED_NO_SHARP_LINE"
                updated["sharp_book"] = None
                updated["sharp_odds"] = None
                updated["ts_skew_s"] = None
                updated["edge_pp"] = None
                updated["ev_taker_cents"] = None
                updated["ev_maker_cents"] = None
                updated["confidence"] = 20
                flags = list(updated.get("flags") or [])
                if "no_live_sharp_source" not in flags:
                    flags.append("no_live_sharp_source")
                updated["flags"] = flags
                unv = list(updated.get("unverified") or [])
                if "no_live_sharp_source" not in unv:
                    unv.append("no_live_sharp_source")
                updated["unverified"] = unv
                upsert_market(updated)
                processed += 1
                continue

            # If sharp odds were already attached in a future connector, evaluate here
            sharp_odds = m.get("sharp_odds")
            sharp_book = m.get("sharp_book") or ""
            if not sharp_odds or not any(k in sharp_book for k in ("Pinnacle", "Betfair")):
                updated = dict(m)
                updated["status"] = "EXCLUDED_NO_SHARP_LINE"
                upsert_market(updated)
                processed += 1
                continue

            try:
                probs = shin_devig([sharp_odds["home"], sharp_odds["draw"], sharp_odds["away"]])
            except Exception as e:
                await ctx.send("sharp_quant", "working", 50, "shin failed",
                               detail=str(e), level="warn")
                continue

            # For side of interest: pick outcome with highest edge vs pm
            edges = [compute_edge_pp(probs[k], pm_prob) for k in range(3)]
            best_k = max(range(3), key=lambda k: edges[k])
            edge = edges[best_k]
            ev_t = compute_ev_cents(probs[best_k], pm_prob, venue=m.get("venue", "global"), maker=False)
            ev_m = compute_ev_cents(probs[best_k], pm_prob, venue=m.get("venue", "global"), maker=True)

            ts_skew = m.get("ts_skew_s") or 999
            conf = confidence_score(
                live_book_verified=bool(m.get("live_verified")),
                model_tier="sharp_consensus",
                volume_verified=False,
                ts_skew_s=ts_skew,
                source_disagreement_pp=0.0,
                anomaly=False,
            )
            status = classify_status(
                allowlist_ok=True,
                ts_skew_s=ts_skew,
                anomaly=False,
                model_available=True,
                edge_pp=edge,
                ev_cents=ev_t,
                confidence=conf,
                underdog_gate_blocked=False,
            )

            updated = dict(m)
            updated.update({
                "shin_fair_prob": {"home": probs[0], "draw": probs[1], "away": probs[2]},
                "shin_z": None,
                "edge_pp": round(edge, 3),
                "ev_taker_cents": round(ev_t, 3),
                "ev_maker_cents": round(ev_m, 3),
                "confidence": conf,
                "status": status,
            })
            upsert_market(updated)
            processed += 1
        except Exception as e:
            await ctx.send("sharp_quant", "working", 60, "row error", detail=str(e), level="warn")

        if i % 20 == 0:
            await ctx.send("sharp_quant", "working", 40 + int(50 * i / max(1, len(rows))),
                           f"scored {i}/{len(rows)}")

    await ctx.send("sharp_quant", "passed", 100, f"processed {processed} rows",
                   detail=f"live_sharp_configured={live_sharp_configured}")
    return {"processed": processed}
