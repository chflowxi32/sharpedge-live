# SharpEdge Live — API Contract

Base URL (local): http://localhost:8000
All timestamps ISO-8601 UTC. All probabilities in [0,1] unless suffixed _pp
(percentage points). All money in cents unless suffixed _usd.

## Common types

MarketStatus:
  "QUALIFIED_DEGRADED" | "WATCH" | "EXCLUDED_UNDERDOG_BIAS" |
  "EXCLUDED_NO_SHARP_LINE" | "EXCLUDED_STALE_TS" | "EXCLUDED_LOW_EV" |
  "EXCLUDED_ANOMALY" | "EXCLUDED_INSUFFICIENT_MODEL"

Verdict:
  "EDGE_PLAUSIBLE" | "EDGE_UNPROVEN" | "EDGE_REFUTED" | "INSUFFICIENT_SAMPLE"

AgentStatus:
  "idle" | "working" | "passed" | "blocked" | "error"

AgentName:
  "scout" | "sharp_quant" | "trainer" | "auditor" | "gatekeeper"

Venue:
  "global" | "us" | "unknown"

## GET /api/health
200 { "status": "ok", "ts": "2026-12-22T10:00:00Z", "version": "0.1.0" }

## GET /api/settings
200 {
  "venue_default": "global",
  "half_spread_cents": 0.5,
  "min_edge_pp": 3.0,
  "max_ts_skew_s": 60,
  "n_filtered_trade_gate": 500,
  "underdog_bias_gate": 1.5,
  "favorites_only": false,
  "odds_api_key_set": false,
  "leagues_enabled": ["EPL","LaLiga","Bundesliga","SerieA","Ligue1","UCL","MLS"]
}

## POST /api/settings
Body: partial settings object. Returns updated settings (same shape as GET).

## GET /api/sources
200 {
  "sources": [
    {
      "name": "polymarket_gamma",
      "url": "https://gamma-api.polymarket.com/markets",
      "status": "ok" | "error" | "unverified",
      "last_fetch_ts": "2026-12-22T09:55:00Z",
      "row_count": 39,
      "error": null,
      "notes": "series_id lookup for league markets"
    },
    {
      "name": "polymarket_price_history",
      "url": "https://data-api.polymarket.com/v2/prices-history",
      "status": "ok",
      "last_fetch_ts": "2026-12-22T09:55:00Z",
      "row_count": 15,
      "error": null,
      "notes": "v1 clob endpoint returns 410 Gone; use v2"
    },
    {
      "name": "polymarket_clob_book",
      "url": "https://clob.polymarket.com/book",
      "status": "ok",
      "last_fetch_ts": "2026-12-22T09:56:00Z",
      "row_count": null,
      "error": null,
      "notes": "live only; not cached long-term"
    },
    {
      "name": "football_data_co_uk",
      "url": "https://www.football-data.co.uk/mmz4281/",
      "status": "ok",
      "last_fetch_ts": "2026-12-22T09:50:00Z",
      "row_count": 1520,
      "error": null,
      "notes": "Pinnacle Close columns dropped in 2026-27; Betfair Exchange Close preferred fallback"
    },
    {
      "name": "the_odds_api",
      "url": "https://api.the-odds-api.com",
      "status": "unverified",
      "last_fetch_ts": null,
      "row_count": null,
      "error": "no key configured",
      "notes": "optional; user-supplied key"
    }
  ]
}

## POST /api/gather
Body: { "league": "EPL" | null, "refetch": false }
200 { "run_id": "uuid", "started_ts": "...", "note": "subscribe to /api/agents/stream" }

## GET /api/matches
Query: league, status, favorites_only (bool), limit (default 200), offset (default 0)
200 {
  "count": 13,
  "rows": [
    {
      "match_id": "pm_12345",
      "fixture": "ARS vs CHE",
      "league": "EPL",
      "kickoff_ts": "2026-12-26T15:00:00Z",
      "pm_token_id": "0xabc...",
      "pm_price": 0.42,
      "pm_prob": 0.42,
      "pm_ts": "2026-12-22T09:55:00Z",
      "sharp_book": "Pinnacle Close",
      "sharp_odds": { "home": 2.10, "draw": 3.40, "away": 3.60 },
      "sharp_ts": "2026-12-22T09:55:14Z",
      "ts_skew_s": 14,
      "shin_fair_prob": { "home": 0.436, "draw": 0.268, "away": 0.296 },
      "shin_z": 0.0130,
      "edge_pp": 1.6,
      "ev_taker_cents": -0.4,
      "ev_maker_cents": 0.3,
      "confidence": 44,
      "status": "WATCH",
      "venue": "global",
      "flags": ["ts_skew_ok", "book_pinnacle"],
      "source_urls": ["https://gamma-api.polymarket.com/...", "https://www.football-data.co.uk/..."],
      "unverified": []
    }
  ]
}

## GET /api/match/{match_id}
Returns full row (same shape as above) plus:
{
  "devig_breakdown": {
    "overround": 1.0432,
    "shin_z": 0.0130,
    "shin_probs": { "home": 0.436, "draw": 0.268, "away": 0.296 },
    "proportional_probs": { "home": 0.431, "draw": 0.265, "away": 0.304 },
    "method": "shin"
  },
  "ev_breakdown": {
    "pm_price": 0.42,
    "fee_rate": 0.01218,
    "fee_cents": 1.22,
    "half_spread_cents": 0.5,
    "ev_taker_cents": -0.4,
    "ev_maker_cents": 0.3
  },
  "model_features": {},
  "gate_reasons": ["edge_below_3pp"],
  "verified_live": false
}

## GET /api/match/{match_id}/live-book
Calls clob.polymarket.com/book live.
200 {
  "match_id": "pm_12345",
  "ts": "2026-12-22T10:01:00Z",
  "best_bid": 0.19,
  "best_ask": 0.20,
  "ask_size_top": 511.0,
  "bid_size_top": 220.0,
  "depth_at_ask_usd": 102.2,
  "source": "clob.polymarket.com/book"
}
If blocked by R8:
403 { "error": "live_verify_blocked", "reason": "verdict EDGE_UNPROVEN with underdog_bias 2.91x > 1.5x" }

## GET /api/backtest
Returns latest cached backtest result.
200 {
  "run_id": "uuid",
  "ran_ts": "2026-12-22T09:58:00Z",
  "verdict": "EDGE_UNPROVEN",
  "verdict_reason": "underdog_bias_gate_triggered",
  "what_would_change": "Resolve 5-6pp snapshot discrepancy with live CLOB; increase N_filtered_trades to >= 500.",
  "folds": [
    {
      "fold": 1,
      "train_seasons": ["2223","2324"],
      "test_season": "2425",
      "n_rows": 1140,
      "n_filtered_trades": 62,
      "brier_model": 0.598,
      "brier_market": 0.601,
      "brier_delta": 0.003,
      "log_loss_model": 0.677,
      "ece": 0.021,
      "roi_net_pct": -1.2,
      "clv_cents": -0.4
    }
  ],
  "pooled": {
    "n_rows": 3420,
    "n_filtered_trades": 214,
    "n_filtered_trades_gate": 500,
    "n_filtered_shortfall": 286,
    "brier_model": 0.599,
    "brier_market": 0.602,
    "brier_delta_ci95": [0.001, 0.005],
    "roi_net_pct_ci95": [-2.1, 0.4],
    "clv_cents": -0.3
  },
  "underdog_bias": {
    "favorite_edge_pp": 0.6,
    "underdog_edge_pp": 1.75,
    "ratio": 2.91,
    "gate": 1.5,
    "triggered": true
  },
  "calibration": {
    "bins": [
      { "bin": [0.0,0.1], "predicted": 0.052, "actual": 0.048, "count": 34 }
    ],
    "shin_fav_bias_pp": -0.018,
    "shin_dog_bias_pp": 0.009,
    "proportional_fav_bias_pp": -0.453,
    "proportional_dog_bias_pp": 0.227
  },
  "leakage_audit": {
    "same_match": "PASS",
    "cross_period": "PASS",
    "as_of_join": "PASS"
  },
  "models": [
    { "version": "v1", "desc": "Elo + Shin baseline", "oos_brier": 0.601, "weight": 0.0 },
    { "version": "v2", "desc": "Calibrated logistic", "oos_brier": 0.599, "weight": 0.4 },
    { "version": "v3", "desc": "Poisson / DC", "oos_brier": 0.598, "weight": 0.3 }
  ]
}

## POST /api/backtest/run
Body: { "league": "EPL", "seasons": ["2223","2324","2425","2526"] }
200 { "run_id": "uuid", "note": "subscribe to /api/agents/stream" }

## POST /api/train
Body: { "league": "EPL" }
200 { "run_id": "uuid", "note": "trainer + auditor agents will emit SSE events" }

## GET /api/models
200 {
  "models": [
    { "version": "v1", "trained_through": "2026-12-20", "oos_brier": 0.601, "blend_weight": 0.0, "artifact": "data/models/v1.json" }
  ]
}

## GET /api/predictions/today
Query: league, favorites_only, min_edge_pp, venue, maker (bool)
200 {
  "generated_ts": "2026-12-22T10:00:00Z",
  "date_window": "today+48h",
  "verdict": "EDGE_UNPROVEN",
  "hard_gate": {
    "blocked": true,
    "reasons": ["verdict_unproven", "underdog_bias_2.91x"],
    "live_verify_disabled": true
  },
  "rows": [
    {
      "match_id": "pm_12345",
      "fixture": "ARS vs CHE",
      "league": "EPL",
      "kickoff_ts": "2026-12-26T15:00:00Z",
      "pm_prob": 0.42,
      "shin_sharp_prob": 0.436,
      "ml_model_prob": 0.428,
      "blended_prob": 0.432,
      "blend_weight_w": 0.4,
      "edge_pp": 1.2,
      "ev_taker_cents": -0.5,
      "ev_maker_cents": 0.4,
      "confidence": 42,
      "status": "WATCH",
      "flags": [],
      "live_verify_allowed": false
    }
  ]
}

## GET /api/agents/state
200 {
  "run_id": "uuid" | null,
  "pipeline_running": false,
  "agents": [
    { "name": "scout", "status": "passed", "progress": 100, "step": "fetched 39 EPL rows", "last_ts": "..." },
    { "name": "sharp_quant", "status": "passed", "progress": 100, "step": "shin applied to 13 fixtures", "last_ts": "..." },
    { "name": "trainer", "status": "working", "progress": 62, "step": "refit v2 on 3420 rows", "last_ts": "..." },
    { "name": "auditor", "status": "idle", "progress": 0, "step": null, "last_ts": "..." },
    { "name": "gatekeeper", "status": "idle", "progress": 0, "step": null, "last_ts": "..." }
  ]
}

## GET /api/agents/stream (SSE)
Content-Type: text/event-stream
Events:

event: agent_update
data: {
  "run_id": "uuid",
  "agent": "sharp_quant",
  "status": "working",
  "progress": 62,
  "step": "shin_devig ARS vs CHE",
  "detail": "z=0.0130 residual=2.8e-13 ts_skew=14s",
  "ts": "2026-12-22T10:00:00Z"
}

event: log
data: {
  "run_id": "uuid",
  "agent": "auditor",
  "level": "info" | "warn" | "error",
  "message": "underdog_bias 2.91x > 1.5x gate triggered",
  "ts": "2026-12-22T10:00:05Z"
}

event: pipeline_done
data: {
  "run_id": "uuid",
  "verdict": "EDGE_UNPROVEN",
  "hard_gate_blocked": true,
  "duration_ms": 18420,
  "ts": "2026-12-22T10:00:18Z"
}

event: heartbeat
data: { "ts": "2026-12-22T10:00:20Z" }

## POST /api/pipeline/run
Body: { "league": "EPL", "retrain": true, "backtest": true, "predict_today": true }
200 { "run_id": "uuid" }

## GET /api/logs
Query: agent, level, limit
200 { "count": 240, "rows": [ { "ts": "...", "agent": "...", "level": "...", "message": "..." } ] }

## Error responses
All 4xx/5xx:
{ "error": "code", "message": "human readable", "details": {} }
Never return a 200 with an empty or fabricated body. Missing data → explicit "unverified" fields or 4xx with a reason.
