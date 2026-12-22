'use strict';

(function () {
  const SPRITES = { blob: ["1111", "1111"] };
  const AGENTS = ['scout', 'sharp_quant', 'trainer', 'auditor', 'gatekeeper'];
  const LABELS = {
    scout: 'Scout',
    sharp_quant: 'Sharp Quant',
    trainer: 'Trainer',
    auditor: 'Auditor',
    gatekeeper: 'Gatekeeper'
  };
  const COLORS = {
    scout: '#3B82F6',
    sharp_quant: '#22C55E',
    trainer: '#F59E0B',
    auditor: '#EF4444',
    gatekeeper: '#0EA5E9'
  };

  // Bot positions on the isometric floor / desks
  const POS = {
    scout:       { x: 222, y: 244 },
    sharp_quant: { x: 322, y: 244 },
    trainer:     { x: 422, y: 244 },
    auditor:     { x: 258, y: 294 },
    gatekeeper:  { x: 376, y: 294 }
  };

  const state = {};
  AGENTS.forEach(function (a) {
    state[a] = { status: 'idle', progress: 0, step: 'Resting', thought: '', tool: '', critique: '' };
  });

  function buildIsometricOffice() {
    const wrap = document.getElementById('agent-cards');
    if (!wrap) return;

    // Tight viewBox so the room fills the SVG box
    wrap.innerHTML = `
<svg class="iso-svg" viewBox="88 96 544 406" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="floorGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F9FAFB"/>
      <stop offset="100%" stop-color="#E5E7EB"/>
    </linearGradient>
    <linearGradient id="deskTop" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F5E9D6"/>
      <stop offset="100%" stop-color="#E5CFB0"/>
    </linearGradient>
    <linearGradient id="wallWin" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
    </linearGradient>
  </defs>

  <!-- Drop shadow base -->
  <polygon points="360,490 120,355 360,220 600,355" fill="#000" opacity="0.12"/>

  <!-- 2-step building slab -->
  <polygon points="360,505 100,360 360,215 620,360" fill="#1F242D"/>
  <polygon points="360,496 108,356 360,216 612,356" fill="#2D3542"/>
  <!-- Slab side windows stripes -->
  <g fill="#E5E7EB" opacity="0.85">
    <polygon points="150,382 185,402 185,425 150,405"/>
    <polygon points="200,410 235,430 235,453 200,433"/>
    <polygon points="250,438 285,458 285,481 250,461"/>
    <polygon points="300,466 335,486 335,506 300,486"/>
    <polygon points="505,400 540,380 540,403 505,423"/>
    <polygon points="455,428 490,408 490,431 455,451"/>
    <polygon points="405,456 440,436 440,459 405,479"/>
  </g>

  <!-- Main floor -->
  <polygon points="360,482 118,350 360,218 602,350" fill="url(#floorGrad)" stroke="#D1D5DB" stroke-width="2"/>

  <!-- Left interior wall (whiteboard) -->
  <polygon points="118,350 360,218 360,120 118,252" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2"/>
  <polygon points="150,245 235,198 235,240 150,287" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.5"/>
  <line x1="162" y1="252" x2="222" y2="219" stroke="#CBD5E1" stroke-width="2"/>
  <line x1="162" y1="265" x2="212" y2="237" stroke="#94A3B8" stroke-width="2"/>
  <line x1="162" y1="278" x2="205" y2="254" stroke="#65A30D" stroke-width="3"/>

  <!-- Right interior wall + tall windows -->
  <polygon points="360,218 602,350 602,252 360,120" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="2"/>
  <g fill="url(#wallWin)" stroke="#64748B" stroke-width="2">
    <polygon points="378,212 438,245 438,185 378,152"/>
    <polygon points="448,250 508,283 508,223 448,190"/>
    <polygon points="518,288 578,321 578,261 518,228"/>
  </g>

  <!-- Back corner monitor board -->
  <polygon points="280,150 340,183 340,135 280,102" fill="#18191C" stroke="#334155" stroke-width="2"/>
  <text x="292" y="148" fill="#84CC16" font-size="11" font-family="monospace">EV: GATE</text>

  <!-- Plants -->
  <g>
    <ellipse cx="148" cy="335" rx="14" ry="8" fill="#CBD5E1"/>
    <rect x="143" y="300" width="10" height="30" fill="#E5E7EB"/>
    <circle cx="148" cy="290" r="18" fill="#4D7C0F"/>
    <circle cx="136" cy="296" r="12" fill="#65A30D"/>
    <circle cx="160" cy="296" r="12" fill="#3F6212"/>
  </g>
  <g>
    <ellipse cx="548" cy="332" rx="14" ry="8" fill="#CBD5E1"/>
    <rect x="543" y="297" width="10" height="30" fill="#E5E7EB"/>
    <circle cx="548" cy="287" r="18" fill="#65A30D"/>
    <circle cx="536" cy="293" r="12" fill="#84CC16"/>
    <circle cx="560" cy="293" r="12" fill="#3F6212"/>
  </g>

  <!-- Glass elevator on right -->
  <g opacity="0.9">
    <polygon points="530,355 578,381 578,465 530,439" fill="#E0F2FE" stroke="#64748B" stroke-width="2"/>
    <polygon points="578,381 592,373 592,457 578,465" fill="#BAE6FD" stroke="#64748B" stroke-width="1.5"/>
    <line x1="552" y1="368" x2="552" y2="452" stroke="#64748B" stroke-width="1.5"/>
  </g>

  <!-- DESK ROW 1 (back) -->
  <g>
    <polygon points="215,238 465,238 450,264 200,264" fill="url(#deskTop)" stroke="#C4A47C" stroke-width="1.5"/>
    <polygon points="200,264 450,264 450,272 200,272" fill="#C4A47C"/>
    <polygon points="255,224 278,224 285,240 262,240" fill="#1E293B"/>
    <rect x="266" y="238" width="4" height="8" fill="#475569"/>
    <polygon points="340,224 363,224 370,240 347,240" fill="#1E293B"/>
    <polygon points="425,224 448,224 455,240 432,240" fill="#1E293B"/>
  </g>

  <!-- DESK ROW 2 (mid) -->
  <g>
    <polygon points="180,292 430,292 415,318 165,318" fill="url(#deskTop)" stroke="#C4A47C" stroke-width="1.5"/>
    <polygon points="165,318 415,318 415,326 165,326" fill="#C4A47C"/>
    <ellipse cx="235" cy="278" rx="10" ry="5" fill="#F8FAFC" stroke="#CBD5E1"/>
    <ellipse cx="315" cy="278" rx="10" ry="5" fill="#F8FAFC" stroke="#CBD5E1"/>
    <ellipse cx="395" cy="278" rx="10" ry="5" fill="#F8FAFC" stroke="#CBD5E1"/>
  </g>

  <!-- Lounge couches (front right) -->
  <g>
    <polygon points="410,355 505,390 485,406 390,371" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
    <polygon points="390,371 485,406 485,422 390,387" fill="#E5E7EB"/>
    <polygon points="360,390 392,402 382,414 350,402" fill="#27272A"/>
    <polygon points="430,415 462,427 452,439 420,427" fill="#27272A"/>
    <ellipse cx="415" cy="408" rx="18" ry="9" fill="#F5E9D6" stroke="#C4A47C"/>
  </g>

  <!-- BOT AGENTS: outer <g> holds SVG translate; inner <g class="bot-anim"> holds CSS animation -->
  ${AGENTS.map(function (a) {
    const p = POS[a];
    return `
      <g class="bot-group" id="bot-${a}" data-agent="${a}" transform="translate(${p.x}, ${p.y})">
        <ellipse cx="0" cy="18" rx="15" ry="6" fill="rgba(0,0,0,0.18)"/>
        <g class="bot-anim" id="anim-${a}">
          <path d="M-13,4 C-15,-8 -8,-16 0,-16 C8,-16 15,-8 13,4 C12,12 6,16 0,16 C-6,16 -12,12 -13,4 Z"
                fill="${COLORS[a]}" stroke="rgba(0,0,0,0.22)" stroke-width="1.5"/>
          <circle cx="-4.5" cy="-3" r="2.3" fill="#FFF"/>
          <circle cx="4.5" cy="-3" r="2.3" fill="#FFF"/>
          <circle cx="-4" cy="-3" r="1.1" fill="#111827"/>
          <circle cx="5" cy="-3" r="1.1" fill="#111827"/>
          <ellipse cx="-5" cy="-10" rx="4" ry="2" fill="#FFF" opacity="0.28"/>
        </g>
        <text x="0" y="31" text-anchor="middle" fill="#111827" font-size="10.5" font-weight="700" font-family="Inter,sans-serif">${LABELS[a]}</text>
        <g class="bot-bubble-g" transform="translate(0, -34)">
          <rect x="-32" y="-14" width="64" height="17" rx="5" fill="#18191C" opacity="0.94"/>
          <text id="svg-step-${a}" class="iso-bubble" x="0" y="-2" text-anchor="middle" fill="#E5E7EB" font-size="8.5">Resting</text>
        </g>
      </g>
    `;
  }).join('')}
</svg>`;

    AGENTS.forEach(function (a) {
      const g = document.getElementById('bot-' + a);
      if (g) {
        g.addEventListener('click', function () {
          if (window.MuseChat && typeof window.MuseChat.open === 'function') {
            window.MuseChat.open(a);
          }
        });
      }
    });
  }

  function ensureRoom() {
    if (!document.getElementById('bot-scout')) buildIsometricOffice();
  }

  function renderBot(a) {
    const st = state[a];
    const anim = document.getElementById('anim-' + a);
    const txt = document.getElementById('svg-step-' + a);
    if (anim) {
      anim.classList.remove('bot-working', 'bot-blocked', 'bot-passed');
      if (st.status === 'working') anim.classList.add('bot-working');
      else if (st.status === 'blocked' || st.status === 'error') anim.classList.add('bot-blocked');
      else if (st.status === 'passed') anim.classList.add('bot-passed');
    }
    if (txt) {
      let label = st.step || st.status || 'Resting';
      if (st.thought && st.status === 'working') label = st.thought;
      else if (st.critique && (st.status === 'blocked' || st.status === 'error')) label = st.critique;
      txt.textContent = String(label).slice(0, 14);
    }
  }

  function updatePixelAgents(incoming) {
    ensureRoom();
    if (!incoming) return;
    Object.keys(incoming).forEach(function (name) {
      if (!state[name]) state[name] = { status: 'idle', progress: 0, step: 'Resting', thought: '', tool: '', critique: '' };
      const d = incoming[name];
      state[name].status = d.status || 'idle';
      state[name].progress = d.progress || 0;
      state[name].step = d.step || d.status || 'Resting';
      renderBot(name);
    });
    renderRoster();
  }

  function onThought(d) {
    ensureRoom();
    if (!d || !state[d.agent]) return;
    state[d.agent].thought = d.thought || '';
    renderBot(d.agent);
  }
  function onTool(d) {
    ensureRoom();
    if (!d || !state[d.agent]) return;
    state[d.agent].tool = d.tool || '';
    renderBot(d.agent);
  }
  function onCritique(d) {
    ensureRoom();
    if (!d || !state[d.agent]) return;
    state[d.agent].critique = d.issue || '';
    renderBot(d.agent);
  }
  function onHandoff() { ensureRoom(); }

  function renderRoster() {
    const list = document.getElementById('roster-list');
    if (!list) return;
    list.innerHTML = AGENTS.map(function (a) {
      const st = state[a];
      const desc = st.step || st.status || 'Resting';
      return '<div class="roster-row" data-agent="' + a + '">' +
        '<div class="roster-blob" style="background:' + COLORS[a] + ';color:#fff">●</div>' +
        '<div class="roster-info">' +
          '<div class="roster-name">' + LABELS[a] + '</div>' +
          '<div class="roster-desc">' + desc + '</div>' +
        '</div>' +
        '<span class="roster-dot ' + st.status + '"></span>' +
      '</div>';
    }).join('');
    list.querySelectorAll('.roster-row').forEach(function (row) {
      row.addEventListener('click', function () {
        if (window.MuseChat) window.MuseChat.open(row.dataset.agent);
      });
    });
  }

  window.PixelAgents = {
    init: function () {
      buildIsometricOffice();
      renderRoster();
      AGENTS.forEach(renderBot);
    },
    update: updatePixelAgents,
    onThought: onThought,
    onTool: onTool,
    onCritique: onCritique,
    onHandoff: onHandoff,
    refreshRoster: renderRoster
  };
})();
