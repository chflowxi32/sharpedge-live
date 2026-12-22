# SharpEdge Live — Product Specification

## 1. Purpose
Free-to-run web app that screens Polymarket sports moneyline markets against sharp sportsbook references, continuously backtests itself with expanding walk-forward validation, and surfaces current-day predictions under strict honesty and statistical gates.

Research output only. Not betting advice.

## 2. Non-Negotiable Quant Rules
Enforced in backend + UI. No agent may weaken these.

R1. Shin de-vig only for sharp reference (2-way and 3-way, solved via scipy.optimize.brentq). Proportional de-vig is deprecated and used only for calibration comparison.
R2. Sharp-line allowlist: Pinnacle Close or Betfair Exchange Close ONLY. Any other book (Market Avg, Bet365, etc.) → status EXCLUDED_NO_SHARP_LINE.
R3. Timestamp match: |sharp_ts - pm_ts| <= 60s required for any qualified status. Exceeding → EXCLUDED_STALE_TS. Log both timestamps on every row.
R4. Venue-aware fees:
      global taker = 0.05 * p * (1 - p)
      US taker (<$10k 30d vol) = 0.11 * p * (1 - p)
      maker = 0.00
    Read venue from Polymarket market metadata. Unknown venue → assumed global, labeled ASSUMED in the row.
R5. Walk-forward only. Expanding-window folds by season/date. No k-fold, no shuffling, no future leakage. Features must be joined as-of the prediction timestamp.
R6. Sample gate: N_filtered_trades >= 500 where filtered trade = edge >= 3pp AND EV_after_costs > 0. If below, verdict = INSUFFICIENT_SAMPLE and show exact shortfall. Total resolved rows are reported separately and never substitute for N_filtered_trades.
R7. Underdog-bias hard gate: if favorite-vs-underdog edge ratio > 1.5x on the backtest, block QUALIFIED_DEGRADED entirely. All rows cap at WATCH or EXCLUDED_UNDERDOG_BIAS. Recommend favorites-only filter.
R8. Verdict propagation: when verdict is EDGE_REFUTED, or (EDGE_UNPROVEN AND underdog_bias_ratio > 1.5), disable the "Verify Live" action and any promotion button. Show blocking explanation.
R9. No fabricated data. Missing field → literal string "unverified". Never invent dates, odds, injuries, URLs, or tracker names.
R10. Banned words anywhere in UI, logs, or API: guaranteed, sure shot, lock, fixed, can't lose. Never accuse match-fixing; use neutral anomaly labels.
R11. Persistent banner on every page: "Research output. Not betting advice. Verify live order book before any action."

## 3. Pages (exactly three tabs + persistent agent console)

### Tab 1 — DATA GATHERER
- Source health cards: Polymarket Gamma API, data-api.polymarket.com/v2/prices-history, clob.polymarket.com/book, football-data.co.uk, optional The Odds API. Each card: status dot, last fetch UTC, row count, error message if any.
- Controls: "Run Full Pipeline", "Refetch Sources", "Wipe Cache", league selector.
- Table of fetched fixtures: Fixture | League | Kickoff UTC | PM Token/ID | PM Price | PM TS | Sharp Book (Pinnacle|Betfair) | Sharp Odds | Sharp TS | Δt (s) | Status | Cache
- Row click → raw JSON preview + source URLs.
- Allowlist enforcement visible: any row using a non-allowlisted book shows EXCLUDED_NO_SHARP_LINE with reason.
- SQLite cache controls: wipe, refetch, view DB stats.

### Tab 2 — BACKTEST & CONTINUOUS TRAINING
- Verdict banner (color-coded): EDGE_PLAUSIBLE (emerald), EDGE_UNPROVEN (amber), EDGE_REFUTED (rose), INSUFFICIENT_SAMPLE (amber). Includes one-line "What would change this verdict".
- Walk-forward fold table: Fold | Train window | Test window | N rows | N_filtered_trades | Brier(model) | Brier(closing market) | Brier Δ | LogLoss | ECE | ROI net fees | CLV
- Model version table: Version | Description | Trained through | OOS Brier | Weight in blend
- Charts: Reliability / calibration curve (model vs closing market), Brier over time by fold, ROI and CLV per fold, Favorite vs Underdog edge bar chart (with 1.5x gate line), Shin vs Proportional calibration comparison.
- Gates panel: N_filtered_trades progress bar (threshold 500), Underdog bias ratio card (threshold 1.5x), Leakage audit (same-match / cross-period / as-of) PASS|FAIL.
- Buttons: "Run Backtest", "Retrain Model".

### Tab 3 — TODAY'S PREDICTIONS
- Hard-gate banner if applicable (see R8). Blocks actions.
- Filter bar: League, Date window (today / next 24h / next 48h), Favorites only toggle, Min edge (pp), Venue (Global/US), Maker/Taker.
- Predictions table: Match | Kickoff UTC | PM Prob | Shin Sharp Prob | ML Model Prob | Blended Prob | Edge (pp) | EV taker (¢) | EV maker (¢) | Confidence (0-100) | Status | Action
- Blended probability formula: p_blend = w * p_ml_calibrated + (1 - w) * p_shin_sharp where w is learned from past OOS Brier performance, clamped to [0.2, 0.6].
- Row click opens inspector drawer: Source URLs + exact UTC timestamps, Shin z math (overround, z, fair probs) vs proportional comparison, EV breakdown (price, fee rate, half-spread, taker EV, maker EV), ML feature contributions (if logreg/GBDT) or Elo/form table, "Verify Live CLOB" button with states (enabled / loading / verified / blocked), Live CLOB result (best_bid, best_ask, ask_size_top, top_of_book_depth, ts).
- Action buttons disabled if hard gate blocks (R8).

### Persistent — AGENT PIPELINE CONSOLE (bottom panel, collapsible)
- Five agent cards: Scout (data fetch), Sharp Quant (allowlist + Shin + TS sync), Trainer (feature build + model refit), Auditor (walk-forward + gates), Gatekeeper (today predictions + final statuses).
- Each card: name, status, progress %, current step, last update UTC.
- Terminal log below (auto-scroll, filter by agent, pause toggle).
- Trigger buttons: "Run Full Pipeline", "Retrain Model", "Run Backtest", "Predict Today".
- Subscription: SSE /api/agents/stream. Fallback to 1s polling if EventSource unsupported.

## 4. Model Architecture (Continuous Training)
Three model versions, all trained with expanding-window chronological refit:
- V1: Elo + Shin Sharp Baseline
- V2: Calibrated Logistic Regression (Platt / isotonic on OOS only). Features: Elo diff, form (last 5/10), rest days, home advantage, PM vs sharp gap at T-24h, PM line movement, sharp vs sharp dispersion, PM order-book depth, volume24hr.
- V3: Poisson / Dixon-Coles (soccer 1X2) or GBDT (if lightgbm/xgboost available).
Blend weight w chosen ONLY on a past validation slice (never the test slice), clamped [0.2, 0.6], stored per league.
Model registry persists: version_id, description, trained_through_date, oos_brier, oos_logloss, blend_weight, artifact_path, created_ts.

## 5. Status & Verdict Enums
Market status: QUALIFIED_DEGRADED | WATCH | EXCLUDED_UNDERDOG_BIAS | EXCLUDED_NO_SHARP_LINE | EXCLUDED_STALE_TS | EXCLUDED_LOW_EV | EXCLUDED_ANOMALY | EXCLUDED_INSUFFICIENT_MODEL
Backtest verdict: EDGE_PLAUSIBLE | EDGE_UNPROVEN | EDGE_REFUTED | INSUFFICIENT_SAMPLE
Agent status: idle | working | passed | blocked | error

## 6. Visual Theme
Dark slate analytical theme. Tokens:
--bg-base: #0B1220
--bg-panel: #111827
--bg-panel-alt: #162032
--border-subtle: #1F2A3C
--border-strong: #2C3E57
--text-primary: #E6EDF7
--text-secondary: #93A4BE
--text-muted: #64748B
--accent: #3B82F6
--accent-sharp: #8B5CF6
--positive: #10B981
--warning: #F59E0B
--blocked: #F43F5E
--neutral: #64748B

Typography: Inter (body) + JetBrains Mono (numbers, timestamps, logs). High legibility, generous spacing, clear hierarchy. No 3D node graph. No 12-box telemetry grid. Standard tables, badges, bar/line/heatmap charts.

## 7. Repo Structure
sharpedge-live/
├── backend/
│   ├── main.py
│   ├── orchestrator.py
│   ├── agents/ (scout.py, sharp_quant.py, trainer.py, auditor.py, gatekeeper.py)
│   ├── quant/ (devig.py, scoring.py, features.py)
│   ├── models/ (registry.py, train.py)
│   ├── fetchers/ (polymarket.py, sportsbook.py)
│   └── db.py
├── frontend/
│   ├── src/pages/ (DataGatherer.tsx, Backtest.tsx, Predictions.tsx)
│   └── src/components/ (AgentConsole.tsx, StatusBadge.tsx)
├── fixtures/
├── tests/
├── SPEC.md
├── API_CONTRACT.md
├── QA_CHECKLIST.md
├── requirements.txt
└── README.md
