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

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(8, h - 2, w - 4, 4);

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

    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        ctx.fillStyle = pal[ch] || '#E6EDF7';
        ctx.fillRect(ox + c * scale, oy + r * scale, scale, scale);
      }
    }

    if (status === 'working') {
      ctx.fillStyle = '#38BDF8';
      const lx = ox + w - 4;
      const ly = oy + h * 0.55 + (frame % 4) * 2;
      ctx.fillRect(lx, ly, 4, 4);
    }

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
    if (!document.getElementById('canvas-scout')) { buildPixelRoom(); }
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
    if (packet) packet.style.opacity = anyWorking ? '1' : '0.15';

    AGENTS.forEach(function (a) {
      state[a].tick += 1;
      if (!canvases[a]) {
        const c = document.getElementById('canvas-' + a);
        if (c) canvases[a] = c.getContext('2d');
      }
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
