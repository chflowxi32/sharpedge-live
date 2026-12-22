'use strict';

(function () {
  const SPRITES = {
    scout: [
      "....TTTT....", "...TCCCC T...", "..TCCKCCKC T.", "..TCCCCCCC T.",
      "...TSSSSS T..", "..TTGGGGGTT..", ".TGGGGGGGGGT.", ".TGGGGGGGGGT.",
      "..TGGGGGGG T.", "...SSSSSS....", "...S....S....", "..TT....TT..."
    ],
    sharp_quant: [
      "....VVVV....", "...VVVVVV...", "..VVKVVKV V..", "..VVVVVVVVV..",
      "...VSSSSSV...", "..VPPPVPPPV..", ".VPPPVVVPPPV.", ".VPPPVVVPPPV.",
      "..VPPPVPPPV..", "...SSSSSS....", "...S....S....", "..VV....VV..."
    ],
    trainer: [
      "....AAAA....", "...AAAAAA...", "..AAKAAKAA..", "..AAAAAAAA..",
      "...ASSSSA...", "..AEEEEEEA..", ".AEEEEEEEEA.", ".AEEEEEEEEA.",
      "..AEEEEEEA..", "...SSSSSS...", "...S....S...", "..AA....AA.."
    ],
    auditor: [
      "....RRRR....", "...RRRRRR...", "..RRKRRKRR..", "..RRRRRRRR..",
      "...RSSSSR...", "..RRRRRRRR..", ".RRRYYYYRRR.", ".RRRYRRYRRR.",
      "..RRRYYRRR..", "...SSSSSS...", "...S....S...", "..RR....RR.."
    ],
    gatekeeper: [
      "....BBBB....", "...BBBBBB...", "..BBKBBKBB..", "..BBBBBBBB..",
      "...BSSSSB...", "..BBSSSSBB..", ".BBSSGGSSBB.", ".BBSSGGSSBB.",
      "..BBSSSSBB..", "...SSSSSS...", "...S....S...", "..BB....BB.."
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
    state[a] = { status: 'idle', progress: 0, step: 'waiting', thought: '', tool: '', critique: '', confidence: 0, tick: Math.random() * 10 };
  });

  let canvases = {};

  function drawSprite(ctx, agent, frame, st) {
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
    if (st.status === 'working' || st.status === 'thinking') {
      dy = Math.sin(frame * 0.45) > 0 ? -2 : 0;
      dx = Math.sin(frame * 0.3) * 1;
    } else if (st.status === 'passed') {
      dy = Math.abs(Math.sin(frame * 0.35)) * -4;
    } else if (st.status === 'blocked' || st.status === 'error') {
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

    // Muse thinking dots / spark above head
    if (st.status === 'working' || st.status === 'thinking') {
      ctx.fillStyle = '#38BDF8';
      for (let d = 0; d < 3; d++) {
        const ph = (frame + d * 3) % 9;
        if (ph < 5) {
          ctx.fillRect(ox + 10 + d * 7, oy - 4 - (ph % 3), 4, 4);
        }
      }
    }

    // Tool wrench pixel if tool active
    if (st.tool) {
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(ox + w - 6, oy + h * 0.55, 6, 4);
      ctx.fillRect(ox + w - 4, oy + h * 0.55 - 4, 3, 4);
    }

    if (st.status === 'passed') {
      ctx.fillStyle = '#10B981';
      ctx.fillRect(w - 6, 0, 6, 6);
    } else if (st.status === 'blocked' || st.status === 'error') {
      ctx.fillStyle = '#F43F5E';
      ctx.fillRect(w - 6, 0, 6, 6);
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(w - 4, 2, 2, 2);
    } else if (st.critique) {
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(w - 6, 1, 5, 5);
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
          '<div class="pixel-station" data-agent="' + a + '" title="Click to talk to ' + LABELS[a] + '">' +
            '<div class="pixel-bubble" id="bubble-' + a + '">waiting</div>' +
            '<div class="pixel-thought hidden" id="thought-' + a + '"></div>' +
            '<canvas class="pixel-canvas" id="canvas-' + a + '" width="86" height="96"></canvas>' +
            '<div class="pixel-desk"></div>' +
            '<div class="agent-name">' + LABELS[a] + '</div>' +
            '<div class="agent-status" id="status-' + a + '">IDLE · 0%</div>' +
            '<div class="pixel-tool" id="tool-' + a + '"></div>' +
          '</div>'
        );
      }).join('');

    canvases = {};
    AGENTS.forEach(function (a) {
      const c = document.getElementById('canvas-' + a);
      if (c) canvases[a] = c.getContext('2d');
      const st = cards.querySelector('.pixel-station[data-agent="' + a + '"]');
      if (st) {
        st.addEventListener('click', function () {
          if (window.MuseChat && typeof window.MuseChat.open === 'function') {
            window.MuseChat.open(a);
          }
        });
      }
    });
  }

  function ensureRoom() {
    if (!document.getElementById('canvas-scout')) buildPixelRoom();
  }

  function updatePixelAgents(incoming) {
    ensureRoom();
    if (!incoming) return;
    Object.keys(incoming).forEach(function (name) {
      if (!state[name]) state[name] = { status: 'idle', progress: 0, step: 'waiting', thought: '', tool: '', critique: '', confidence: 0, tick: 0 };
      const d = incoming[name];
      state[name].status = d.status || 'idle';
      state[name].progress = d.progress || 0;
      state[name].step = d.step || d.status || '';
      renderStation(name);
    });
  }

  function renderStation(name) {
    const st = state[name];
    const stEl = document.getElementById('status-' + name);
    const bubEl = document.getElementById('bubble-' + name);
    const thEl = document.getElementById('thought-' + name);
    const toolEl = document.getElementById('tool-' + name);
    const station = document.querySelector('.pixel-station[data-agent="' + name + '"]');
    if (stEl) stEl.textContent = (st.status || 'IDLE').toUpperCase() + ' · ' + st.progress + '%';
    if (bubEl) bubEl.textContent = (st.step || st.status).slice(0, 24);
    if (thEl) {
      if (st.thought) {
        thEl.classList.remove('hidden');
        thEl.textContent = '💭 ' + st.thought.slice(0, 70);
        thEl.title = st.thought;
      } else if (st.critique) {
        thEl.classList.remove('hidden');
        thEl.textContent = '⚡ ' + st.critique.slice(0, 70);
        thEl.title = st.critique;
      } else {
        thEl.classList.add('hidden');
      }
    }
    if (toolEl) toolEl.textContent = st.tool ? ('🔧 ' + st.tool) : '';
    if (station) {
      station.className = 'pixel-station ' + st.status + (st.thought ? ' thinking' : '');
    }
  }

  function onThought(d) {
    ensureRoom();
    if (!d || !state[d.agent]) return;
    state[d.agent].thought = d.thought || '';
    state[d.agent].confidence = d.confidence || 0;
    renderStation(d.agent);
  }

  function onTool(d) {
    ensureRoom();
    if (!d || !state[d.agent]) return;
    state[d.agent].tool = d.tool || '';
    renderStation(d.agent);
    const log = document.getElementById('console-log');
    if (log && window.appendLog) {
      window.appendLog(d.agent, d.ok ? 'info' : 'warn', '🔧 ' + d.tool + ' -> ' + (d.result_summary || ''));
    }
  }

  function onCritique(d) {
    ensureRoom();
    if (!d) return;
    if (state[d.agent]) {
      state[d.agent].critique = d.issue || '';
      renderStation(d.agent);
    }
    const log = document.getElementById('console-log');
    if (log && window.appendLog) {
      window.appendLog(d.agent, d.severity === 'error' ? 'error' : 'warn', '⚡ critique[' + d.target + ']: ' + d.issue);
    }
  }

  function onHandoff(d) {
    ensureRoom();
    if (!d) return;
    const log = document.getElementById('console-log');
    if (log && window.appendLog) {
      window.appendLog(d.from + '->' + d.to, 'info', '🤝 ' + d.message);
    }
  }

  function loop() {
    const anyWorking = AGENTS.some(function (a) { return state[a].status === 'working' || state[a].status === 'thinking'; });
    const packet = document.getElementById('pixel-packet');
    if (packet) packet.style.opacity = anyWorking ? '1' : '0.15';

    AGENTS.forEach(function (a) {
      state[a].tick += 1;
      if (!canvases[a]) {
        const c = document.getElementById('canvas-' + a);
        if (c) canvases[a] = c.getContext('2d');
      }
      const ctx = canvases[a];
      if (ctx) drawSprite(ctx, a, state[a].tick, state[a]);
    });
    requestAnimationFrame(loop);
  }

  window.PixelAgents = {
    init: function () {
      buildPixelRoom();
      requestAnimationFrame(loop);
    },
    update: updatePixelAgents,
    onThought: onThought,
    onTool: onTool,
    onCritique: onCritique,
    onHandoff: onHandoff
  };
})();
