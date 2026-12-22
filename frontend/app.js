'use strict';

const AGENT_ORDER = ['scout', 'sharp_quant', 'trainer', 'auditor', 'gatekeeper'];
let sse = null;
let agents = {};
let sources = [];
let matches = [];
let backtest = null;
let predictionsData = null;
let hardGateBlocked = true;

function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, function (m) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
  });
}
function fmtPct(v) {
  if (v === null || v === undefined || isNaN(Number(v))) return '—';
  return (Number(v) * 100).toFixed(1) + '%';
}
function fmtNum(v, digits) {
  if (v === null || v === undefined || isNaN(Number(v))) return '—';
  return Number(v).toFixed(digits === undefined ? 2 : digits);
}
function fmtTs(ts) {
  if (!ts) return '—';
  return String(ts).replace('T', ' ').replace('Z', ' UTC').slice(0, 22);
}
function statusBadge(status) {
  const s = String(status || 'UNKNOWN');
  let cls = 'badge-neutral';
  if (s === 'QUALIFIED_DEGRADED') cls = 'badge-qualified';
  else if (s === 'WATCH') cls = 'badge-watch';
  else if (s.indexOf('EXCLUDED') === 0) cls = 'badge-excluded';
  return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
}

function appendLog(agent, level, message) {
  const log = document.getElementById('console-log');
  if (!log) return;
  const empty = log.querySelector('.log-empty');
  if (empty) log.innerHTML = '<div class="activity-head">Activity</div>';
  const div = document.createElement('div');
  div.className = 'log-line ' + (level || 'info');
  const ts = new Date().toISOString().slice(11, 19);
  div.innerHTML = '<span class="log-ts">' + ts + '</span>' +
    '<span class="log-agent">' + esc(agent || 'sys') + '</span>' +
    '<span class="log-msg">' + esc(message || '') + '</span>';
  log.appendChild(div);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}
window.appendLog = appendLog;

function updateHeaderAndSummary(verdict, hardGate) {
  const pill = document.getElementById('verdict-pill');
  if (pill && verdict) {
    pill.textContent = 'VERDICT · ' + verdict;
    pill.className = 'pill-verdict' + (verdict === 'EDGE_PLAUSIBLE' ? ' ok' : (verdict === 'EDGE_REFUTED' ? '' : ' warn'));
  }
  const bSub = document.getElementById('floor-backtest-sub');
  if (bSub && verdict) bSub.textContent = verdict;

  const banner = document.getElementById('gate-banner');
  const reasons = document.getElementById('gate-reasons');
  if (banner && reasons && hardGate) {
    if (hardGate.blocked) {
      hardGateBlocked = true;
      banner.classList.remove('hidden');
      reasons.textContent = (hardGate.reasons || []).join(' · ') || 'blocked';
    } else {
      hardGateBlocked = false;
      banner.classList.add('hidden');
      reasons.textContent = '';
    }
  }

  const waitingBox = document.getElementById('waiting-box');
  if (waitingBox) {
    if (hardGateBlocked) {
      waitingBox.innerHTML = '<b>Hard gate blocked</b><br>Backtest says model does not beat sharp books. Live verification & promotions are disabled.';
    } else {
      waitingBox.textContent = 'No blockers. Verify live book before acting.';
    }
  }
}

function recomputeSummaryCounts() {
  let working = 0, waiting = 0, errors = 0, resting = 0, finished = 0;
  AGENT_ORDER.forEach(function (name) {
    const a = agents[name] || { status: 'idle' };
    const st = a.status || 'idle';
    if (st === 'working') working++;
    else if (st === 'idle') { waiting++; resting++; }
    else if (st === 'blocked' || st === 'error') errors++;
    else if (st === 'passed') { resting++; finished++; }
    else resting++;
  });
  const set = function (id, v) { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('sum-working', working);
  set('sum-waiting', waiting);
  set('sum-errors', errors);
  set('sum-resting', resting);
  set('finished-count', finished);
  set('waiting-count', errors + (hardGateBlocked ? 1 : 0));

  const finList = document.getElementById('finished-list');
  if (finList) {
    const passed = AGENT_ORDER.filter(function (n) { return (agents[n] || {}).status === 'passed'; });
    finList.innerHTML = passed.length
      ? passed.map(function (n) { return '<div>✓ ' + n.replace('_', ' ') + '</div>'; }).join('')
      : 'None yet';
  }

  const heroCard = document.getElementById('right-hero-card');
  const heroBig = document.getElementById('hero-status-big');
  const heroSub = document.getElementById('hero-status-sub');
  if (heroBig) {
    if (hardGateBlocked) {
      heroBig.textContent = 'Blocked';
      heroSub.textContent = 'waiting ' + waiting + ' · blocked ' + errors;
      if (heroCard) heroCard.className = 'hero-card red';
    } else if (working > 0) {
      heroBig.textContent = working + ' working';
      heroSub.textContent = 'waiting ' + waiting + ' · blocked ' + errors;
      if (heroCard) heroCard.className = 'hero-card green';
    } else {
      heroBig.textContent = 'Ready';
      heroSub.textContent = 'waiting ' + waiting + ' · blocked ' + errors;
      if (heroCard) heroCard.className = 'hero-card green';
    }
  }
}

function renderAgentCards() {
  if (window.PixelAgents) {
    window.PixelAgents.update(agents);
    if (window.PixelAgents.refreshRoster) window.PixelAgents.refreshRoster();
  }
  recomputeSummaryCounts();
}

function showTab(tab) {
  document.querySelectorAll('.floor-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.stage-panel').forEach(function (p) {
    p.classList.toggle('active', p.id === 'panel-' + tab);
  });
  const label = document.getElementById('hero-floor-label');
  if (label) {
    const map = { office: 'Office Floor', backtest: 'Backtest Audit', simple: 'Upcoming Predictions', predictions: 'Data Sources' };
    label.textContent = map[tab] || 'Floor';
  }
  if (tab === 'simple') renderSimplePredictions();
  if (tab === 'backtest') renderBacktest();
  if (tab === 'predictions') { renderSources(); renderMatches(); renderPredictions(); }
}

function renderSources() {
  const grid = document.getElementById('sources-grid');
  if (!grid) return;
  if (!sources.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-desc">No sources yet. Run pipeline.</div></div>';
    return;
  }
  grid.innerHTML = sources.map(function (s) {
    const st = String(s.status || 'unverified').toLowerCase();
    const cls = (st === 'ok' || st === 'error') ? st : 'unverified';
    return '<div class="source-card">' +
      '<div class="source-card-header"><span class="source-name">' + esc(s.name) + '</span>' +
      '<span class="source-status-dot ' + cls + '"></span></div>' +
      '<div class="source-meta">status: ' + esc(s.status || 'unverified') + '<br>rows: ' +
      esc(s.row_count === null || s.row_count === undefined ? '—' : s.row_count) + '</div></div>';
  }).join('');
}

function renderMatches() {
  const tbody = document.getElementById('matches-tbody');
  const count = document.getElementById('matches-count');
  const dataCount = document.getElementById('floor-data-count');
  if (dataCount) dataCount.textContent = matches.length;
  if (!tbody) return;
  if (count) count.textContent = matches.length + ' rows';
  if (!matches.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-row">No matches loaded.</td></tr>';
    return;
  }
  tbody.innerHTML = matches.slice(0, 80).map(function (m) {
    return '<tr>' +
      '<td>' + esc(m.fixture) + '</td>' +
      '<td>' + esc(m.league || '—') + '</td>' +
      '<td>' + esc(fmtTs(m.kickoff_ts)) + '</td>' +
      '<td>' + fmtPct(m.pm_prob) + '</td>' +
      '<td>' + esc(m.sharp_book || '—') + '</td>' +
      '<td>' + statusBadge(m.status) + '</td>' +
      '</tr>';
  }).join('');
}

function statCard(label, value, sub, cls) {
  return '<div class="stat-card"><div class="stat-label">' + esc(label) + '</div>' +
    '<div class="stat-value ' + (cls || '') + '">' + esc(value) + '</div>' +
    (sub ? '<div class="stat-sub">' + esc(sub) + '</div>' : '') + '</div>';
}

function renderBacktest() {
  const root = document.getElementById('backtest-content');
  if (!root) return;
  if (!backtest) {
    root.innerHTML = '<div class="empty-state"><div class="empty-title">No backtest data yet</div><div class="empty-desc">Click Run Full Pipeline.</div></div>';
    return;
  }
  const bt = backtest;
  const p = bt.pooled || {};
  const bias = bt.underdog_bias || {};
  const v = bt.verdict || 'INSUFFICIENT_SAMPLE';
  const vcls = v === 'EDGE_REFUTED' ? 'refuted' : (v === 'EDGE_PLAUSIBLE' ? 'plausible' : 'unproven');

  updateHeaderAndSummary(v, { blocked: v === 'EDGE_REFUTED' || v === 'INSUFFICIENT_SAMPLE', reasons: [bt.verdict_reason || v] });

  let html = '<div class="backtest-verdict-card ' + vcls + '">' +
    '<div style="font-size:12px;color:#9CA3AF;font-family:monospace">WALK-FORWARD VERDICT</div>' +
    '<div style="font-size:20px;font-weight:700;margin-top:4px">' + esc(v) + '</div>' +
    '<div style="font-size:12px;color:#D1D5DB;margin-top:4px">' + esc(bt.verdict_reason || '') + '</div>' +
    '<div style="font-size:12px;color:#9CA3AF;margin-top:6px">' + esc(bt.what_would_change || '') + '</div>' +
    '</div>';

  html += '<div class="backtest-grid">' +
    statCard('Rows tested', String(p.n_rows || 0), 'OOS walk-forward') +
    statCard('N_filtered_trades', (p.n_filtered_trades || 0) + ' / ' + (p.n_filtered_trades_gate || 500), 'shortfall ' + (p.n_filtered_shortfall || 0), (p.n_filtered_trades || 0) >= 500 ? 'positive' : 'warning') +
    statCard('Brier Δ (market − model)', fmtNum(p.brier_delta, 5), 'CI95 ' + JSON.stringify(p.brier_delta_ci95 || []), (p.brier_delta || 0) > 0 ? 'positive' : 'blocked') +
    statCard('ROI net (filtered)', fmtNum(p.roi_net_pct, 2) + '%', 'CI95 ' + JSON.stringify(p.roi_net_pct_ci95 || []), (p.roi_net_pct || 0) > 0 ? 'positive' : 'blocked') +
    statCard('CLV', fmtNum(p.clv_cents, 2) + '¢', 'entry vs closing mid', (p.clv_cents || 0) > 0 ? 'positive' : 'blocked') +
    statCard('Underdog bias', fmtNum(bias.ratio, 2) + '×', 'gate ' + (bias.gate || 1.5) + '×', bias.triggered ? 'blocked' : 'positive') +
    '</div>';

  root.innerHTML = html;
}

function plainStatusText(status, blocked) {
  var s = String(status || 'UNKNOWN');
  if (blocked && s === 'QUALIFIED_DEGRADED') return 'Blocked by backtest gate — research only';
  if (s === 'QUALIFIED_DEGRADED') return 'Strongest candidate (verify live book first)';
  if (s === 'WATCH') return 'Watchlist — small edge, fees may eat it';
  if (s === 'EXCLUDED_NO_SHARP_LINE') return 'No live sharp bookmaker line available';
  if (s === 'EXCLUDED_STALE_TS') return 'Price timestamp too old vs sharp line';
  if (s === 'EXCLUDED_LOW_EV') return 'No value left after fees and spread';
  if (s === 'EXCLUDED_UNDERDOG_BIAS') return 'Excluded — underdog bias flag';
  if (s === 'EXCLUDED_ANOMALY') return 'Excluded — unusual price movement';
  return s.replace(/_/g, ' ').toLowerCase();
}

function renderSimplePredictions() {
  var grid = document.getElementById('simple-grid');
  var gateNote = document.getElementById('simple-gate-note');
  if (!grid) return;
  if (!predictionsData || !predictionsData.rows) {
    if (gateNote) { gateNote.className = 'simple-gate-note'; gateNote.textContent = 'No predictions yet. Run pipeline in Routines.'; }
    grid.innerHTML = '<div class="empty-state"><div class="empty-title">No upcoming matches yet</div></div>';
    return;
  }
  var rows = predictionsData.rows.slice();
  var upcomingOnly = document.getElementById('simple-upcoming-only') ? document.getElementById('simple-upcoming-only').checked : true;
  var favOnly = document.getElementById('simple-favorites-only') ? document.getElementById('simple-favorites-only').checked : false;
  var sortBy = document.getElementById('simple-sort') ? document.getElementById('simple-sort').value : 'kickoff';
  var hg = predictionsData.hard_gate || {};
  var blocked = !!hg.blocked;
  var now = Date.now();

  rows = rows.filter(function (r) {
    if (favOnly && Number(r.pm_prob || 0) < 0.5) return false;
    if (upcomingOnly && r.kickoff_ts) {
      var t = Date.parse(r.kickoff_ts);
      if (!isNaN(t) && t < now - 86400000 * 2) return false;
    }
    return true;
  });
  rows.sort(function (a, b) {
    if (sortBy === 'prob') return Number(b.blended_prob || 0) - Number(a.blended_prob || 0);
    if (sortBy === 'edge') return Number(b.edge_pp || -99) - Number(a.edge_pp || -99);
    var ta = a.kickoff_ts ? Date.parse(a.kickoff_ts) : 9e15;
    var tb = b.kickoff_ts ? Date.parse(b.kickoff_ts) : 9e15;
    return ta - tb;
  });

  const fc = document.getElementById('floor-simple-count');
  if (fc) fc.textContent = rows.length;

  if (gateNote) {
    if (blocked) {
      gateNote.className = 'simple-gate-note';
      gateNote.textContent = 'Heads-up: Our walk-forward backtest says this model does NOT beat sharp bookmakers (' + (predictionsData.verdict || 'EDGE_REFUTED') + '). Research & learning only.';
    } else {
      gateNote.className = 'simple-gate-note open';
      gateNote.textContent = 'Backtest gates open — verify live order book before acting.';
    }
  }
  if (!rows.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-title">No matches match filters</div></div>';
    return;
  }
  grid.innerHTML = rows.slice(0, 48).map(function (r) {
    var pm = Number(r.pm_prob || 0);
    var sharp = (r.shin_sharp_prob !== null && r.shin_sharp_prob !== undefined) ? Number(r.shin_sharp_prob) : null;
    var blended = Number(r.blended_prob !== undefined && r.blended_prob !== null ? r.blended_prob : pm);
    var pmPct = (pm * 100).toFixed(1);
    var sharpPct = sharp !== null ? (sharp * 100).toFixed(1) : null;
    var blendPct = (blended * 100).toFixed(1);
    var edge = (r.edge_pp !== null && r.edge_pp !== undefined) ? Number(r.edge_pp).toFixed(1) : null;
    var evT = (r.ev_taker_cents !== null && r.ev_taker_cents !== undefined) ? Number(r.ev_taker_cents).toFixed(2) : null;
    var sentence = '<strong>Polymarket crowd says ' + pmPct + '% chance.</strong> ';
    if (sharp !== null) sentence += 'Sharp bookmakers fair estimate is ' + sharpPct + '%. ';
    sentence += 'Blended research estimate is <strong>' + blendPct + '%</strong>. ';
    if (edge !== null) sentence += (Number(edge) >= 0 ? 'Raw edge +' + edge + ' pts. ' : 'Raw edge ' + edge + ' pts. ');
    if (evT !== null) sentence += 'EV after fees ' + evT + '¢/share. ';
    sentence += '<br><em>' + plainStatusText(r.status, blocked) + '</em>';

    return '<div class="simple-card">' +
      '<div class="simple-card-head"><div><div class="simple-match-title">' + esc(r.fixture) + '</div>' +
      '<div class="simple-meta">' + esc(r.league || 'SPORTS') + ' · ' + esc(fmtTs(r.kickoff_ts)) + '</div></div>' +
      statusBadge(r.status) + '</div>' +
      '<div class="simple-prob-row">' +
        '<div class="simple-prob-box"><div class="simple-prob-label">Crowd</div><div class="simple-prob-val accent">' + pmPct + '%</div>' +
        '<div class="simple-prob-bar"><div class="simple-prob-bar-inner" style="width:' + Math.min(100, Math.max(0, pm * 100)) + '%"></div></div></div>' +
        '<div class="simple-prob-box"><div class="simple-prob-label">Blended model</div><div class="simple-prob-val sharp">' + blendPct + '%</div>' +
        '<div class="simple-prob-bar"><div class="simple-prob-bar-inner sharp" style="width:' + Math.min(100, Math.max(0, blended * 100)) + '%"></div></div></div>' +
      '</div>' +
      '<div class="simple-explain">' + sentence + '</div>' +
      '<div class="simple-card-foot"><span>Conf ' + (r.confidence || '—') + '/100</span><span>Maker EV ' +
      (r.ev_maker_cents !== null && r.ev_maker_cents !== undefined ? Number(r.ev_maker_cents).toFixed(2) + '¢' : '—') + '</span></div>' +
      '</div>';
  }).join('');
}

function renderPredictions() {
  const tbody = document.getElementById('predictions-tbody');
  if (!tbody) return;
  if (!predictionsData || !predictionsData.rows) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-row">No predictions yet.</td></tr>';
    return;
  }
  const league = document.getElementById('filter-league') ? document.getElementById('filter-league').value : '';
  const fav = document.getElementById('filter-favorites') && document.getElementById('filter-favorites').checked;
  const hideEx = document.getElementById('filter-hide-excluded') && document.getElementById('filter-hide-excluded').checked;
  const filtered = predictionsData.rows.filter(function (r) {
    if (league && r.league !== league) return false;
    if (fav && Number(r.pm_prob || 0) < 0.5) return false;
    if (hideEx && String(r.status || '').indexOf('EXCLUDED') === 0) return false;
    return true;
  });
  tbody.innerHTML = filtered.slice(0, 100).map(function (r) {
    return '<tr>' +
      '<td>' + esc(r.fixture) + '</td>' +
      '<td>' + esc(fmtTs(r.kickoff_ts)) + '</td>' +
      '<td>' + fmtPct(r.pm_prob) + '</td>' +
      '<td>' + fmtPct(r.shin_sharp_prob) + '</td>' +
      '<td>' + fmtPct(r.blended_prob) + '</td>' +
      '<td>' + (r.edge_pp === null || r.edge_pp === undefined ? '—' : fmtNum(r.edge_pp, 2)) + '</td>' +
      '<td>' + esc(r.confidence || '—') + '</td>' +
      '<td>' + statusBadge(r.status) + '</td>' +
      '<td><button class="btn-sm btn-inspect" data-id="' + esc(r.match_id) + '">Inspect</button></td>' +
      '</tr>';
  }).join('');
  tbody.querySelectorAll('.btn-inspect').forEach(function (b) {
    b.addEventListener('click', function () { openInspector(b.dataset.id); });
  });
}

async function refreshSources() {
  try { const r = await fetch('/api/sources'); const d = await r.json(); sources = d.sources || []; renderSources(); } catch (e) {}
}
async function refreshMatches() {
  try { const r = await fetch('/api/matches?limit=200'); const d = await r.json(); matches = d.rows || []; renderMatches(); } catch (e) {}
}
async function refreshBacktest() {
  try { const r = await fetch('/api/backtest'); backtest = r.ok ? await r.json() : null; renderBacktest(); } catch (e) {}
}
async function refreshPredictions() {
  try {
    const r = await fetch('/api/predictions/today');
    if (r.status === 404) { predictionsData = null; renderPredictions(); renderSimplePredictions(); return; }
    predictionsData = await r.json();
    updateHeaderAndSummary(predictionsData.verdict, predictionsData.hard_gate);
    renderPredictions();
    renderSimplePredictions();
  } catch (e) {}
}
async function refreshAgentsState() {
  try {
    const r = await fetch('/api/agents/state');
    const d = await r.json();
    (d.agents || []).forEach(function (a) { agents[a.name] = a; });
    renderAgentCards();
  } catch (e) {}
}

async function refreshLogs() {
  try {
    const r = await fetch('/api/logs?limit=18');
    const d = await r.json();
    const rows = d.rows || [];
    if (!rows.length) return;
    const log = document.getElementById('console-log');
    if (!log) return;
    log.innerHTML = '<div class="activity-head">Activity</div>';
    rows.forEach(function (row) {
      const div = document.createElement('div');
      div.className = 'log-line ' + (row.level || 'info');
      const ts = (row.ts || '').slice(11, 19);
      div.innerHTML = '<span class="log-ts">' + esc(ts) + '</span>' +
        '<span class="log-agent">' + esc(row.agent || 'sys') + '</span>' +
        '<span class="log-msg">' + esc(row.message || '') + '</span>';
      log.appendChild(div);
    });
    log.scrollTop = log.scrollHeight;
  } catch (e) {}
}

async function refreshAll() {
  await Promise.allSettled([refreshSources(), refreshMatches(), refreshBacktest(), refreshPredictions(), refreshAgentsState(), refreshLogs()]);
}

async function triggerPipeline() {
  appendLog('ui', 'info', 'pipeline requested');
  try {
    await fetch('/api/pipeline/run', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ league: 'EPL', retrain: true, backtest: true, predict_today: true }),
    });
  } catch (e) { appendLog('ui', 'error', String(e)); }
}
async function triggerRetrain() {
  appendLog('ui', 'info', 'retrain requested');
  try {
    await fetch('/api/train', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ league: 'EPL' }) });
  } catch (e) {}
}
async function triggerRunBacktest() {
  appendLog('ui', 'info', 'backtest requested');
  try {
    await fetch('/api/backtest/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  } catch (e) {}
}

function connectSSE() {
  const dot = document.getElementById('live-dot');
  if (sse) { try { sse.close(); } catch (e) {} }
  sse = new EventSource('/api/agents/stream');
  sse.onopen = function () { if (dot) dot.className = 'live-dot connected'; };
  sse.onerror = function () { if (dot) dot.className = 'live-dot reconnecting'; };
  sse.addEventListener('agent_update', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (d.agent && d.agent !== 'orchestrator') {
        agents[d.agent] = { name: d.agent, status: d.status, progress: d.progress, step: d.step, last_ts: d.ts };
        renderAgentCards();
      }
    } catch (e) {}
  });
  sse.addEventListener('log', function (ev) {
    try { const d = JSON.parse(ev.data); appendLog(d.agent || 'log', d.level || 'info', d.message || ''); } catch (e) {}
  });
  sse.addEventListener('pipeline_done', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      appendLog('pipeline', 'info', 'done verdict=' + d.verdict + ' blocked=' + d.hard_gate_blocked);
      setTimeout(refreshAll, 300);
    } catch (e) {}
  });
  sse.addEventListener('agent_thought', function (ev) {
    try { const d = JSON.parse(ev.data); if (window.PixelAgents) window.PixelAgents.onThought(d); appendLog(d.agent, 'info', '💭 ' + (d.thought || '')); } catch (e) {}
  });
  sse.addEventListener('agent_tool', function (ev) {
    try { const d = JSON.parse(ev.data); if (window.PixelAgents) window.PixelAgents.onTool(d); } catch (e) {}
  });
  sse.addEventListener('agent_critique', function (ev) {
    try { const d = JSON.parse(ev.data); if (window.PixelAgents) window.PixelAgents.onCritique(d); appendLog(d.agent, 'warn', '⚡ ' + (d.issue || '')); } catch (e) {}
  });
  sse.addEventListener('agent_handoff', function (ev) {
    try { const d = JSON.parse(ev.data); if (window.PixelAgents) window.PixelAgents.onHandoff(d); appendLog(d.from + '->' + d.to, 'info', '🤝 ' + d.message); } catch (e) {}
  });
  sse.addEventListener('heartbeat', function () { if (dot) dot.className = 'live-dot connected'; });
}

async function openInspector(matchId) {
  const modal = document.getElementById('inspector-modal');
  const title = document.getElementById('modal-title');
  const subtitle = document.getElementById('modal-subtitle');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;
  modal.classList.remove('hidden');
  title.textContent = 'Loading…';
  subtitle.textContent = matchId;
  body.innerHTML = 'Fetching…';
  try {
    const r = await fetch('/api/match/' + encodeURIComponent(matchId));
    const m = await r.json();
    title.textContent = m.fixture || matchId;
    subtitle.textContent = (m.league || 'UNKNOWN') + ' · ' + (m.kickoff_ts || '—');
    body.innerHTML = '<div class="kv-grid">' +
      '<div class="kv-item"><div class="kv-k">PM prob</div><div class="kv-v">' + fmtPct(m.pm_prob) + '</div></div>' +
      '<div class="kv-item"><div class="kv-k">Status</div><div class="kv-v">' + esc(m.status || '—') + '</div></div>' +
      '<div class="kv-item"><div class="kv-k">Sharp book</div><div class="kv-v">' + esc(m.sharp_book || '—') + '</div></div>' +
      '<div class="kv-item"><div class="kv-k">Timestamp skew</div><div class="kv-v">' + esc(m.ts_skew_s ?? '—') + 's</div></div>' +
      '</div>';
  } catch (e) {
    body.textContent = 'Failed: ' + e;
  }
}

(function () {
  let currentAgent = 'auditor';
  let modal = null;
  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'muse-chat-modal hidden';
    modal.innerHTML =
      '<div class="muse-chat-header"><span id="muse-chat-title">MUSE AGENT</span>' +
      '<button id="muse-chat-close" class="btn-sm">✕</button></div>' +
      '<div class="muse-chat-body" id="muse-chat-body"></div>' +
      '<div class="muse-chat-footer"><input id="muse-chat-input" placeholder="Ask: Why refuted? Underdog bias?" />' +
      '<button id="muse-chat-send" class="btn-sm">Send</button></div>';
    document.body.appendChild(modal);
    modal.querySelector('#muse-chat-close').addEventListener('click', function () { modal.classList.add('hidden'); });
    modal.querySelector('#muse-chat-send').addEventListener('click', function () { sendMessage(modal.querySelector('#muse-chat-input').value); });
    modal.querySelector('#muse-chat-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') sendMessage(modal.querySelector('#muse-chat-input').value); });
    return modal;
  }
  function addMsg(role, text, tools) {
    const body = modal.querySelector('#muse-chat-body');
    const div = document.createElement('div');
    div.className = 'muse-msg ' + role;
    div.textContent = text;
    if (tools && tools.length) {
      const t = document.createElement('div');
      t.className = 'muse-msg-tools';
      t.textContent = 'tools: ' + tools.join(', ');
      div.appendChild(t);
    }
    body.appendChild(div);
    body.scrollTop = body.scrollHeight;
  }
  function sendMessage(text) {
    const q = (text || '').trim();
    if (!q) return;
    modal.querySelector('#muse-chat-input').value = '';
    addMsg('user', q);
    addMsg('agent', 'Thinking with live data…');
    fetch('/api/agents/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: currentAgent, message: q }),
    }).then(function (r) { return r.json(); }).then(function (d) {
      const body = modal.querySelector('#muse-chat-body');
      body.removeChild(body.lastChild);
      addMsg('agent', d.reply || 'No reply', d.tools_used || []);
    }).catch(function (e) {
      const body = modal.querySelector('#muse-chat-body');
      body.removeChild(body.lastChild);
      addMsg('agent', 'Error: ' + String(e));
    });
  }
  window.MuseChat = {
    open: function (agent) {
      ensureModal();
      currentAgent = agent || 'auditor';
      modal.classList.remove('hidden');
      modal.querySelector('#muse-chat-title').textContent = 'MUSE · ' + currentAgent.toUpperCase();
      addMsg('agent', 'Hi, I am ' + currentAgent + '. Ask me about verdict, upcoming matches, fees, underdog bias, sample gate, or sources.');
    }
  };
})();

function updateClock() {
  const el = document.getElementById('utc-clock');
  if (el) el.textContent = new Date().toISOString().slice(11, 19) + ' UTC';
}

function init() {
  updateClock();
  setInterval(updateClock, 1000);
  if (window.PixelAgents) window.PixelAgents.init();

  document.querySelectorAll('.floor-btn').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });
  document.getElementById('btn-pipeline').addEventListener('click', triggerPipeline);
  document.getElementById('btn-retrain').addEventListener('click', triggerRetrain);
  document.getElementById('btn-run-backtest').addEventListener('click', triggerRunBacktest);
  document.getElementById('btn-refetch').addEventListener('click', function () {
    fetch('/api/gather', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ league: 'EPL' }) });
  });
  document.getElementById('btn-wipe').addEventListener('click', function () {
    fetch('/api/cache/wipe', { method: 'POST' }).then(refreshAll);
  });
  document.getElementById('btn-simple-refresh').addEventListener('click', refreshPredictions);
  ['simple-upcoming-only', 'simple-favorites-only', 'simple-sort'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', renderSimplePredictions);
  });
  ['filter-league', 'filter-favorites', 'filter-hide-excluded'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', renderPredictions);
  });
  document.getElementById('modal-close').addEventListener('click', function () {
    document.getElementById('inspector-modal').classList.add('hidden');
  });
  document.getElementById('inspector-modal').addEventListener('click', function (e) {
    if (e.target.id === 'inspector-modal') this.classList.add('hidden');
  });

  connectSSE();
  refreshAll();
}
document.addEventListener('DOMContentLoaded', init);
