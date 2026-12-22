# SharpEdge Live

Polymarket Sports Moneyline EV Screener & Walk-Forward Auditor.

**Research output only. Not betting advice. Verify live order book before any action.**

---

## What this is

A free-to-run web app that:
1. Fetches live Polymarket sports moneyline markets (Gamma API + CLOB).
2. Joins historical sharp closing lines from `football-data.co.uk` (Pinnacle Close / Betfair Exchange Close allowlist).
3. De-vigs sharp odds using **Shin (1992/1993)** (proportional is deprecated comparison-only).
4. Runs **expanding-window walk-forward backtests** by season (no k-fold, no leakage).
5. Surfaces current-day predictions with blended probabilities and a **live 5-agent SSE pipeline console**.
6. Enforces hard statistical gates:
   - `|sharp_ts - pm_ts| <= 60s`
   - Venue-aware fees: global taker `0.05·p·(1−p)`, US taker `0.11·p·(1−p)`, maker `0.00`
   - `N_filtered_trades >= 500`
   - Underdog bias ratio `> 1.5×` blocks `QUALIFIED_DEGRADED`
   - `EDGE_REFUTED` / `EDGE_UNPROVEN + bias` disables live verification and promotion buttons (R8)

## Current honest verdict

The bundled EPL 2022–2026 walk-forward backtest returns:

- **Verdict: `EDGE_REFUTED`** (`brier_delta_ci_negative`)
- Brier Δ (market − model): **−0.00167**, 95% CI **[-0.00267, −0.00065]**
- ROI net: **−10.2%**, CLV: **−3.62¢**
- Underdog bias ratio: **0.0×** (Shin de-vig fixed the prior 2.91× artifact)
- Leakage audit: **PASS** (same-match, cross-period, as-of join)

This is the expected outcome: a simple public model does not beat closing Pinnacle/Betfair lines. The app correctly propagates that verdict to the Screen and Predictions pages via the hard gate.

## What this does NOT do

- Does not guarantee wins or claim a profitable edge.
- Does not invent or fabricate missing data (missing fields show `unverified`).
- Does not accuse teams/players of match-fixing (uses neutral anomaly labels).
- Does not require paid APIs to run (optional `ODDS_API_KEY` for The Odds API).

## How to run locally

Requires Python 3.11+.

```bash
git clone https://github.com/chflowxi32/sharpedge-live.git
cd sharpedge-live
pip install -r requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000
http://localhost:8000
cd /workspaces/sharpedge-live

# 1) Create pixel-agents.js
cat > frontend/pixel-agents.js << 'EOF'
'use strict';

(function () {
  const SPRITES = {
    scout: [
      "....TTTT....",
      "...TCCCC T...",
      "..TCCKCCKC T.",
      "..TCCCCCCC T.",
      "...TSSSSS T..",
      "..TTGGGGGTT..",
      ".TGGGGGGGGGT.",
      ".TGGGGGGGGGT.",
      "..TGGGGGGG T.",
      "...SSSSSS....",
      "...S....S....",
      "..TT....TT..."
    ],
    sharp_quant: [
      "....VVVV....",
      "...VVVVVV...",
      "..VVKVVKV V..",
      "..VVVVVVVVV..",
      "...VSSSSSV...",
      "..VPPPVPPPV..",
      ".VPPPVVVPPPV.",
      ".VPPPVVVPPPV.",
      "..VPPPVPPPV..",
      "...SSSSSS....",
      "...S....S....",
      "..VV....VV..."
    ],
    trainer: [
      "....AAAA....",
      "...AAAAAA...",
      "..AAKAAKAA..",
      "..AAAAAAAA..",
      "...ASSSSA...",
      "..AEEEEEEA..",
      ".AEEEEEEEEA.",
      ".AEEEEEEEEA.",
      "..AEEEEEEA..",
      "...SSSSSS...",
      "...S....S...",
      "..AA....AA.."
    ],
    auditor: [
      "....RRRR....",
      "...RRRRRR...",
      "..RRKRRKRR..",
      "..RRRRRRRR..",
      "...RSSSSR...",
      "..RRRRRRRR..",
      ".RRRYYYYRRR.",
      ".RRRYRRYRRR.",
      "..RRRYYRRR..",
      "...SSSSSS...",
      "...S....S...",
      "..RR....RR.."
    ],
    gatekeeper: [
      "....BBBB....",
      "...BBBBBB...",
      "..BBKBBKBB..",
      "..BBBBBBBB..",
      "...BSSSSB...",
      "..BBSSSSBB..",
      ".BBSSGGSSBB.",
      ".BBSSGGSSBB.",
      "..BBSSSSBB..",
      "...SSSSSS...",
      "...S....S...",
      "..BB....BB.."
    ]
  };

  const PALETTES = {
    scout: { T: '#38BDF8', C: '#0EA5E9', K: '#0B1220', S: '#FDBA74', G: '#10B981' },
    sharp_quant: { V: '#8B5CF6', K: '#0B1220', S: '#FDE68A', P: '#4C1D95' },
    trainer: { A: '#F59E0B', K: '#0B1220', S: '#FDBA74', E: '#10B981' },
    auditor: { R: '#F43F5E', K: '#0B1220', S: '#FDE68A', Y: '#FBBF24' },
    gatekeeper: { B: '#3B82F6', K: '#0B1220', S: '#FDE68A', G: '#10B981' }
  };

  const AGENTS = ['scout', 'sharp_quant', 'trainer', 'auditor', 'gatekeeper'];
  const LABELS = {
    scout: 'SCOUT',
    sharp_quant: 'SHARP QUANT',
    trainer: 'TRAINER',
    auditor: 'AUDITOR',
    gatekeeper: 'GATEKEEPER'
  };

  const state = {};
  AGENTS.forEach(function (a) {
    state[a] = { status: 'idle', progress: 0, step: 'waiting', tick: Math.random() * 10 };
  });

  let canvases = {};

  function drawSprite(ctx, agent, frame, status) {
    const grid = SPRITES[agent] || SPRITES.scout;
    const pal = PALETTES[agent] || PALETTES.scout;
    const scale = 5;
    const w = grid[0].length * scale;
    const h = grid.length * scale;

    ctx.clearRect(0, 0, w + 10, h + 14);
    ctx.imageSmoothingEnabled = false;

    // Shadow / floor
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(8, h - 2, w - 4, 4);

    // Animation offsets
    let dx = 0, dy = 0;
    if (status === 'working') {
      dy = Math.sin(frame * 0.45) > 0 ? -2 : 0;
      dx = Math.sin(frame * 0.3) * 1;
    } else if (status === 'passed') {
      dy = Math.abs(Math.sin(frame * 0.35)) * -4;
    } else if (status === 'blocked' || status === 'error') {
      dx = Math.sin(frame * 1.8) * 2;
    } else {
      dy = Math.sin(frame * 0.08) > 0.9 ? -1 : 0;
    }

    const ox = 5 + dx;
    const oy = 8 + dy;

    // Draw pixels
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        ctx.fillStyle = pal[ch] || '#E6EDF7';
        ctx.fillRect(ox + c * scale, oy + r * scale, scale, scale);
      }
    }

    // Working tool / action pixels
    if (status === 'working') {
      ctx.fillStyle = '#38BDF8';
      const lx = ox + w - 4;
      const ly = oy + h * 0.55 + (frame % 4) * 2;
      ctx.fillRect(lx, ly, 4, 4);
    }

    // Status icon bubble
    if (status === 'passed') {
      ctx.fillStyle = '#10B981';
      ctx.fillRect(w - 6, 0, 6, 6);
    } else if (status === 'blocked' || status === 'error') {
      ctx.fillStyle = '#F43F5E';
      ctx.fillRect(w - 6, 0, 6, 6);
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(w - 4, 2, 2, 2);
    } else if (status === 'working') {
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(w - 5, 1, 4, 4);
    }
  }

  function buildPixelRoom() {
    const cards = document.getElementById('agent-cards');
    if (!cards) return;

    cards.classList.add('pixel-room');
    cards.innerHTML =
      '<div class="pixel-track">' +
        '<div class="pixel-track-line"></div>' +
        '<div class="pixel-packet" id="pixel-packet"></div>' +
      '</div>' +
      AGENTS.map(function (a) {
        return (
          '<div class="pixel-station" data-agent="' + a + '">' +
            '<div class="pixel-bubble" id="bubble-' + a + '">waiting</div>' +
            '<canvas class="pixel-canvas" id="canvas-' + a + '" width="86" height="82"></canvas>' +
            '<div class="pixel-desk"></div>' +
            '<div class="agent-name">' + LABELS[a] + '</div>' +
            '<div class="agent-status" id="status-' + a + '">IDLE · 0%</div>' +
          '</div>'
        );
      }).join('');

    canvases = {};
    AGENTS.forEach(function (a) {
      const c = document.getElementById('canvas-' + a);
      if (c) canvases[a] = c.getContext('2d');
    });
  }

  function updatePixelAgents(incoming) {
    if (!incoming) return;
    Object.keys(incoming).forEach(function (name) {
      if (!state[name]) state[name] = { status: 'idle', progress: 0, step: 'waiting', tick: 0 };
      const d = incoming[name];
      state[name].status = d.status || 'idle';
      state[name].progress = d.progress || 0;
      state[name].step = d.step || d.status || '';

      const stEl = document.getElementById('status-' + name);
      const bubEl = document.getElementById('bubble-' + name);
      const station = document.querySelector('.pixel-station[data-agent="' + name + '"]');
      if (stEl) stEl.textContent = (state[name].status || 'IDLE').toUpperCase() + ' · ' + state[name].progress + '%';
      if (bubEl) bubEl.textContent = (state[name].step || state[name].status).slice(0, 22);
      if (station) {
        station.className = 'pixel-station ' + state[name].status;
      }
    });
  }

  function loop() {
    const anyWorking = AGENTS.some(function (a) { return state[a].status === 'working'; });
    const packet = document.getElementById('pixel-packet');
    if (packet) {
      packet.style.opacity = anyWorking ? '1' : '0.15';
    }
    AGENTS.forEach(function (a, idx) {
      state[a].tick += 1;
      const ctx = canvases[a];
      if (ctx) drawSprite(ctx, a, state[a].tick, state[a].status);
    });
    requestAnimationFrame(loop);
  }

  window.PixelAgents = {
    init: function () {
      buildPixelRoom();
      requestAnimationFrame(loop);
    },
    update: updatePixelAgents
  };
})();
