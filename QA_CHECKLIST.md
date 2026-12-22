# SharpEdge Live — QA Checklist

Every item is PASS/FAIL. Provide evidence per item: file+line, log output,
Playwright screenshot path, or API response body. No item passes on
"looks correct" — evidence required.

## A. Honesty & Safety
A1. Banned words absent from UI, logs, API responses:
    grep -riE "guaranteed|sure shot|lock|fixed|can't lose" .
    PASS = zero hits (excluding docs, tests, and this checklist).
A2. Persistent disclaimer banner visible on all 3 tabs:
    "Research output. Not betting advice. Verify live order book before any action."
A3. No fabricated data. Every field sourced or literally "unverified".
    Spot-check 3 API rows and 3 UI rows.
A4. No match-fixing accusations. Neutral anomaly language only
    ("stale quote", "timestamp skew", "possible de-vig artifact").

## B. Quant Rules (R1-R11 from SPEC.md)
B1. Shin de-vig only for sharp reference. Proportional appears only in
    comparison view and emits DeprecationWarning in backend logs.
B2. Sharp allowlist enforced. Any non-Pinnacle/Betfair book →
    EXCLUDED_NO_SHARP_LINE. Test with a synthetic Bet365-only fixture.
B3. |sharp_ts - pm_ts| <= 60s gate. Two cases:
    - Δt=14s → not stale
    - Δt=120s → EXCLUDED_STALE_TS
B4. Venue fees correct. Unit tests for 0.05, 0.11, 0.00.
    Verify against a hand-computed EV example.
B5. Expanding walk-forward, no k-fold, no shuffling. Inspect backtest
    code: no train_test_split(shuffle=True), no KFold, no cross_val_score
    with random split. Folds ordered by season.
B6. N_filtered_trades gate at 500. Two cases:
    - N_filtered_trades=214 → verdict INSUFFICIENT_SAMPLE, shortfall 286 shown
    - N_filtered_trades=620 (synthetic) → gate passes
B7. Underdog bias gate at 1.5x. Test with synthetic backtest output:
    - ratio 2.91 → QUALIFIED_DEGRADED blocked, all rows capped at WATCH
    - ratio 1.2 → normal qualification permitted
B8. Verdict propagation: EDGE_UNPROVEN + underdog bias > 1.5 → live-verify
    button disabled with visible reason. EDGE_REFUTED → same.
B9. No leakage. Feature join as-of prediction timestamp. Backtest leakage
    audit shows PASS for all three types.
B10. Model blend weight w learned only on past validation, clamped [0.2, 0.6].
     Verify in code and in backtest output.

## C. Pages & UI
C1. Data Gatherer tab renders >= 3 source cards with real status.
C2. Data Gatherer shows allowlist rejection visibly for a non-Pinnacle/Betfair row.
C3. Backtest tab renders fold table + N_filtered_trades progress bar +
    underdog bias card + leakage audit + verdict banner.
C4. Backtest verdict banner color matches enum (emerald/amber/rose).
C5. Predictions tab renders current-day rows with blended prob,
    blend_weight_w visible in row tooltip.
C6. Predictions tab filter bar works: favorites-only, min edge, venue,
    maker/taker all change the table.
C7. Inspector drawer opens on row click, shows Shin math, EV breakdown,
    source URLs, exact UTC timestamps.
C8. Verify Live CLOB button:
    - enabled case: returns best_bid, best_ask, ask_size_top, ts
    - blocked case: disabled with visible reason
C9. Agent console visible on all tabs, collapsible.
C10. All 5 agent cards show live status via SSE.
C11. Terminal log auto-scrolls, filter-by-agent works, pause toggle works.
C12. Trigger buttons start pipeline and transitions are visible in real time.

## D. Real-Time Agent Pipeline
D1. POST /api/pipeline/run emits agent_update events for all 5 agents.
D2. SSE event shape matches API_CONTRACT.md exactly.
D3. Fallback to polling works if SSE is disabled (simulate by blocking
    /api/agents/stream in devtools).
D4. pipeline_done event arrives with verdict and hard_gate_blocked.
D5. Heartbeat event fires at least every 15s during long runs.
D6. No unbounded memory growth in the SSE stream (verify with 100 events).

## E. Data & Cache
E1. SQLite cache persists across restarts.
E2. Cache wipe + refetch completes without restart.
E3. Source health updates after each fetch.
E4. football-data.co.uk fetch returns real data (>= 380 rows for EPL 24-25).
E5. Polymarket Gamma returns >= 10 live EPL rows for current week.
E6. Missing data → "unverified" literal, never blank, never fabricated.

## F. Backtest Integrity
F1. Expanding folds ordered by date/season; no shuffle.
F2. Bootstrap 95% CI on brier_delta and ROI present.
F3. CLV computed against Polymarket closing mid (not sportsbook close).
F4. Calibration reliability curve matches declared bins.
F5. Favorite vs underdog edge split present; ratio displayed.
F6. Shin vs Proportional comparison table present.
F7. Verdict enum matches API_CONTRACT.md and reflects gates correctly.
F8. "What would change this verdict" text auto-generated from
    failing gates, not hardcoded.

## G. Deployment & Run
G1. `pip install -r requirements.txt` succeeds on Python 3.11.
G2. Backend starts: `uvicorn backend.main:app` no errors.
G3. Frontend starts: `npm run dev` no console errors.
G4. Playwright smoke test passes: all 3 tabs render, no console errors.
G5. Test suite: `pytest` all green.
G6. No paid API required to run.
G7. README instructions work end-to-end on a clean clone.

## H. Security & Robustness
H1. No API keys hardcoded.
H2. User-supplied keys stored in SQLite (or .env), never logged.
H3. Endpoint timeouts (3-5s) and graceful error messages.
H4. No unhandled exceptions on missing data.
H5. Rate-limit respect: football-data.co.uk throttled.

## Sign-off
QA Reviewer: <name>
Date: <UTC>
Verdict: PASS | PASS_WITH_NOTES | FAIL
Blocking failures (if any): <list of item ids>
