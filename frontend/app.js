'use strict';

const AGENT_ORDER = ['scout', 'sharp_quant', 'trainer', 'auditor', 'gatekeeper'];
const AGENT_LABELS = {
  scout: 'SCOUT',
  sharp_quant: 'SHARP QUANT',
  trainer: 'TRAINER',
  auditor: 'AUDITOR',
  gatekeeper: 'GATEKEEPER',
};

let sse = null;
let agents = {};
let sources = [];
let matches = [];
let backtest = null;
let predictionsData = null;
let hardGateBlocked = true;
let activeMatchId = null;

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
  return String(ts).replace('T', ' ').replace('Z', ' UTC').slice(0, 24);
}

function statusBadge(status) {
  const s = String(status || 'UNKNOWN');
  let cls = 'badge-neutral';
  if (s === 'QUALIFIED_DEGRADED') cls = 'badge-qualified';
  else if (s === 'WATCH') cls = 'badge-watch';
  else if (s.indexOf('EXCLUDED') === 0) cls = 'badge-excluded';
  return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
}

function updateHeaderVerdict(verdict) {
  const pill = document.getElementById('verdict-pill');
  if (!pill) return;
  let cls = 'pill-neutral';
  if (verdict === 'EDGE_REFUTED') cls = 'pill-blocked';
  else if (verdict === 'EDGE_PLAUSIBLE') cls = 'pill-positive';
  else if (verdict === 'EDGE_UNPROVEN' || verdict === 'INSUFFICIENT_SAMPLE') cls = 'pill-warning';
  pill.className = 'pill ' + cls;
  pill.textContent = 'VERDICT · ' + (verdict || '—');
}

function updateGateBanner(hardGate) {
  const banner = document.getElementById('gate-banner');
  const reasons = document.getElementById('gate-reasons');
  if (!banner || !reasons) return;
  if (hardGate && hardGate.blocked) {
    hardGateBlocked = true;
    banner.classList.remove('hidden');
    const list = (hardGate.reasons || []).filter(Boolean);
    reasons.textContent = list.length ? list.join(' · ') : 'blocked';
  } else {
    hardGateBlocked = false;
    banner.classList.add('hidden');
    reasons.textContent = '';
  }
}

function setConsoleStatus(text, active) {
  const el = document.getElementById('console-status');
  const dot = document.getElementById('pulse-dot');
  if (el) el.textContent = text;
  if (dot) dot.classList.toggle('active', !!active);
}

function appendLog(agent, level, message) {
  const log = document.getElementById('console-log');
  if (!log) return;
  const empty = log.querySelector('.log-empty');
  if (empty) log.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'log-line ' + (level || 'info');
  const ts = new Date().toISOString().slice(11, 19);
  div.innerHTML = '<span class="log-ts">' + ts + '</span>' +
    '<span class="log-agent">[' + esc(agent || 'sys') + ']</span>' +
    '<span class="log-msg">' + esc(message || '') + '</span>';
  log.appendChild(div);
  while (log.children.length > 220) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}

function showTab(tab) {
  document.querySelectorAll('.tab').forEach(function (b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  if (tab === 'simple' && typeof renderSimplePredictions === 'function') renderSimplePredictions();
  document.querySelectorAll('.tab-panel').forEach(function (p) {
    p.classList.toggle('active', p.id === 'panel-' + tab);
  });
}

function renderSources() {
  const grid = document.getElementById('sources-grid');
  if (!grid) return;
  if (!sources.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-title">No source data</div><div class="empty-desc">Run the pipeline to populate source health.</div></div>';
    return;
  }
  grid.innerHTML = sources.map(function (s) {
    const st = String(s.status || 'unverified').toLowerCase();
    const cls = (st === 'ok' || st === 'error' || st === 'working') ? st : 'unverified';
    return '<div class="source-card">' +
      '<div class="source-card-header"><span class="source-name">' + esc(s.name) + '</span>' +
      '<span class="source-status-dot ' + cls + '" title="' + esc(s.status) + '"></span></div>' +
      '<div class="source-meta">' +
      '<div>status: ' + esc(s.status || 'unverified') + '</div>' +
      '<div>rows: ' + esc(s.row_count === null || s.row_count === undefined ? '—' : s.row_count) + '</div>' +
      '<div>last: ' + esc(fmtTs(s.last_fetch_ts)) + '</div>' +
      (s.notes ? '<div>note: ' + esc(s.notes) + '</div>' : '') +
      (s.error ? '<div style="color:var(--blocked)">err: ' + esc(s.error) + '</div>' : '') +
      '</div></div>';
  }).join('');
}

function renderMatches() {
  const tbody = document.getElementById('matches-tbody');
  const count = document.getElementById('matches-count');
  if (!tbody) return;
  if (count) count.textContent = matches.length ? (matches.length + ' rows') : '—';
  if (!matches.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-row">No data. Click Run Full Pipeline below.</td></tr>';
    return;
  }
  tbody.innerHTML = matches.map(function (m) {
    const odds = m.sharp_odds ? [m.sharp_odds.home, m.sharp_odds.draw, m.sharp_odds.away].join(' / ') : '—';
    return '<tr data-id="' + esc(m.match_id) + '" style="cursor:pointer">' +
      '<td class="fix-name" title="' + esc(m.fixture) + '">' + esc(m.fixture) + '</td>' +
      '<td>' + esc(m.league || '—') + '</td>' +
      '<td>' + esc(fmtTs(m.kickoff_ts)) + '</td>' +
      '<td>' + fmtPct(m.pm_prob) + '</td>' +
      '<td>' + esc(m.sharp_book || '—') + '</td>' +
      '<td>' + esc(odds) + '</td>' +
      '<td>' + esc(m.ts_skew_s === null || m.ts_skew_s === undefined ? '—' : m.ts_skew_s) + '</td>' +
      '<td>' + statusBadge(m.status) + '</td>' +
      '</tr>';
  }).join('');
  tbody.querySelectorAll('tr[data-id]').forEach(function (tr) {
    tr.addEventListener('click', function () { openInspector(tr.dataset.id); });
  });
}

function statCard(label, value, sub, cls) {
  return '<div class="stat-card">' +
    '<div class="stat-label">' + esc(label) + '</div>' +
    '<div class="stat-value ' + (cls || '') + '">' + esc(value) + '</div>' +
    (sub ? '<div class="stat-sub">' + esc(sub) + '</div>' : '') +
    '</div>';
}

function renderBacktest() {
  const root = document.getElementById('backtest-content');
  if (!root) return;
  if (!backtest) {
    root.innerHTML = '<div class="empty-state"><div class="empty-icon">◔</div>' +
      '<div class="empty-title">No backtest data yet</div>' +
      '<div class="empty-desc">Click Run Full Pipeline below to run walk-forward on real EPL data.</div></div>';
    return;
  }
  const bt = backtest;
  const p = bt.pooled || {};
  const bias = bt.underdog_bias || {};
  const folds = bt.folds || [];
  const models = bt.models || [];
  const v = bt.verdict || 'INSUFFICIENT_SAMPLE';
  let vcls = 'insufficient';
  if (v === 'EDGE_REFUTED') vcls = 'refuted';
  else if (v === 'EDGE_PLAUSIBLE') vcls = 'plausible';
  else if (v === 'EDGE_UNPROVEN') vcls = 'unproven';

  updateHeaderVerdict(v);
  const gBlocked = (v === 'EDGE_REFUTED' || v === 'INSUFFICIENT_SAMPLE' ||
    (v === 'EDGE_UNPROVEN' && bias.triggered));
  updateGateBanner({ blocked: gBlocked, reasons: [bt.verdict_reason || v] });

  const nFiltered = Number(p.n_filtered_trades || 0);
  const gate = Number(p.n_filtered_trades_gate || 500);
  const pct = Math.min(100, Math.round((nFiltered / gate) * 100));
  const ci = p.brier_delta_ci95 ? '[' + p.brier_delta_ci95[0] + ', ' + p.brier_delta_ci95[1] + ']' : '—';
  const roiCi = p.roi_net_pct_ci95 ? '[' + p.roi_net_pct_ci95[0] + ', ' + p.roi_net_pct_ci95[1] + ']' : '—';

  let html = '';
  html += '<div class="verdict-banner ' + vcls + '"><div>' +
    '<div><span class="badge badge-' + (v === 'EDGE_REFUTED' ? 'excluded' : v === 'EDGE_PLAUSIBLE' ? 'qualified' : 'watch') + '" style="font-size:13px;padding:5px 12px">' + esc(v) + '</span></div>' +
    '<div class="verdict-reason">' + esc(bt.verdict_reason || '') + '</div>' +
    '<div class="verdict-would">' + esc(bt.what_would_change || '') + '</div>' +
    '</div><div class="mono muted" style="font-size:11px;text-align:right">ran: ' + esc(fmtTs(bt.ran_ts)) + '</div></div>';

  html += '<div class="backtest-grid">';
  html += statCard('Rows tested', String(p.n_rows || 0), 'walk-forward OOS', '');
  html += '<div class="stat-card"><div class="stat-label">N_filtered_trades</div>' +
    '<div class="stat-value ' + (nFiltered >= gate ? 'positive' : 'warning') + '">' + nFiltered + ' / ' + gate + '</div>' +
    '<div class="stat-sub">shortfall: ' + (p.n_filtered_shortfall === undefined ? '—' : p.n_filtered_shortfall) + '</div>' +
    '<div class="progress-bar-outer"><div class="progress-bar-inner ' + (nFiltered >= gate ? 'positive' : 'warning') + '" style="width:' + pct + '%"></div></div>' +
    '</div>';
  html += statCard('Brier Δ (market − model)', fmtNum(p.brier_delta, 5), 'CI95: ' + ci,
    (p.brier_delta !== undefined && p.brier_delta > 0) ? 'positive' : 'blocked');
  html += statCard('ROI net (filtered)', fmtNum(p.roi_net_pct, 2) + '%', 'CI95: ' + roiCi,
    (p.roi_net_pct !== undefined && p.roi_net_pct > 0) ? 'positive' : 'blocked');
  html += statCard('CLV', fmtNum(p.clv_cents, 2) + '¢', 'entry vs closing mid',
    (p.clv_cents !== undefined && p.clv_cents > 0) ? 'positive' : 'blocked');
  html += statCard('Underdog bias ratio', fmtNum(bias.ratio, 2) + '×', 'gate: ' + (bias.gate || 1.5) + '×',
    bias.triggered ? 'blocked' : 'positive');
  html += statCard('ECE', fmtNum(p.ece, 4), 'calibration error', '');
  html += statCard('Leakage audit',
    (bt.leakage_audit && bt.leakage_audit.cross_period === 'PASS') ? 'PASS' : 'FAIL',
    'same-match · cross-period · as-of', (bt.leakage_audit && bt.leakage_audit.cross_period === 'PASS') ? 'positive' : 'blocked');
  html += '</div>';

  if (folds.length) {
    html += '<div class="section-header"><h2>Walk-Forward Folds</h2></div>';
    html += '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th>Fold</th><th>Train</th><th>Test</th><th>N</th><th>N_filtered</th>' +
      '<th>Brier model</th><th>Brier market</th><th>Brier Δ</th><th>ROI %</th><th>CLV ¢</th>' +
      '</tr></thead><tbody>';
    folds.forEach(function (f) {
      html += '<tr>' +
        '<td>' + esc(f.fold) + '</td>' +
        '<td>' + esc((f.train_seasons || []).join(',')) + '</td>' +
        '<td>' + esc(f.test_season) + '</td>' +
        '<td>' + esc(f.n_rows) + '</td>' +
        '<td>' + esc(f.n_filtered_trades) + '</td>' +
        '<td>' + esc(f.brier_model) + '</td>' +
        '<td>' + esc(f.brier_market) + '</td>' +
        '<td>' + esc(f.brier_delta) + '</td>' +
        '<td>' + esc(f.roi_net_pct) + '</td>' +
        '<td>' + esc(f.clv_cents) + '</td>' +
        '</tr>';
    });
    html += '</tbody></table></div>';
  }

  if (models.length) {
    html += '<div class="section-header"><h2>Model Versions</h2></div>';
    html += '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th>Version</th><th>Description</th><th>OOS Brier</th><th>Blend weight</th>' +
      '</tr></thead><tbody>';
    models.forEach(function (m) {
      html += '<tr><td>' + esc(m.version) + '</td><td>' + esc(m.desc) + '</td>' +
        '<td>' + esc(m.oos_brier) + '</td><td>' + esc(m.weight) + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  root.innerHTML = html;
}

function renderPredictions() {
  if (typeof renderSimplePredictions === 'function') { setTimeout(renderSimplePredictions, 0); }
  const tbody = document.getElementById('predictions-tbody');
  const summary = document.getElementById('predictions-summary');
  if (!tbody) return;
  if (!predictionsData) {
    if (summary) summary.textContent = 'No predictions data. Run the pipeline.';
    tbody.innerHTML = '<tr><td colspan="12" class="empty-row">No predictions yet.</td></tr>';
    return;
  }
  const rows = predictionsData.rows || [];
  const league = document.getElementById('filter-league').value;
  const fav = document.getElementById('filter-favorites').checked;
  const hideEx = document.getElementById('filter-hide-excluded').checked;
  const minEdge = Number(document.getElementById('filter-min-edge').value || 0);

  const filtered = rows.filter(function (r) {
    if (league && r.league !== league) return false;
    if (fav && Number(r.pm_prob || 0) < 0.5) return false;
    if (hideEx && String(r.status || '').indexOf('EXCLUDED') === 0) return false;
    const edge = (r.edge_pp === null || r.edge_pp === undefined) ? -999 : Number(r.edge_pp);
    if (minEdge > 0 && edge < minEdge) return false;
    return true;
  });

  if (summary) {
    const hg = predictionsData.hard_gate || {};
    summary.textContent = 'Verdict: ' + (predictionsData.verdict || '—') +
      ' · hard gate: ' + (hg.blocked ? 'BLOCKED' : 'open') +
      ((hg.reasons && hg.reasons.length) ? (' (' + hg.reasons.join(', ') + ')') : '') +
      ' · showing ' + filtered.length + ' of ' + rows.length + ' rows';
  }

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="12" class="empty-row">No rows match filters. Loosen filters or run pipeline.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(function (r) {
    const allowed = !!r.live_verify_allowed;
    return '<tr>' +
      '<td class="fix-name" title="' + esc(r.fixture) + '">' + esc(r.fixture) + '</td>' +
      '<td>' + esc(fmtTs(r.kickoff_ts)) + '</td>' +
      '<td>' + fmtPct(r.pm_prob) + '</td>' +
      '<td>' + fmtPct(r.shin_sharp_prob) + '</td>' +
      '<td>' + fmtPct(r.ml_model_prob) + '</td>' +
      '<td>' + fmtPct(r.blended_prob) + '</td>' +
      '<td>' + (r.edge_pp === null || r.edge_pp === undefined ? '—' : fmtNum(r.edge_pp, 2)) + '</td>' +
      '<td>' + (r.ev_taker_cents === null || r.ev_taker_cents === undefined ? '—' : fmtNum(r.ev_taker_cents, 2)) + '</td>' +
      '<td>' + (r.ev_maker_cents === null || r.ev_maker_cents === undefined ? '—' : fmtNum(r.ev_maker_cents, 2)) + '</td>' +
      '<td>' + esc(r.confidence === null || r.confidence === undefined ? '—' : r.confidence) + '</td>' +
      '<td>' + statusBadge(r.status) + '</td>' +
      '<td style="white-space:nowrap">' +
        '<button class="btn btn-sm btn-inspect" data-id="' + esc(r.match_id) + '">Inspect</button> ' +
        '<button class="btn btn-sm btn-live" data-id="' + esc(r.match_id) + '" ' +
          (allowed ? '' : 'disabled title="Blocked by hard gate"') + '>Verify Live</button>' +
      '</td>' +
      '</tr>';
  }).join('');

  tbody.querySelectorAll('.btn-inspect').forEach(function (b) {
    b.addEventListener('click', function () { openInspector(b.dataset.id); });
  });
  tbody.querySelectorAll('.btn-live').forEach(function (b) {
    b.addEventListener('click', function () {
      openInspector(b.dataset.id).then(function () { verifyLive(b.dataset.id); });
    });
  });
}

function renderAgentCards() {
  if (window.PixelAgents) {
    window.PixelAgents.update(agents);
    return;
  }
  const container = document.getElementById('agent-cards');
  if (!container) return;
  container.innerHTML = AGENT_ORDER.map(function (name) {
    const a = agents[name] || { name: name, status: 'idle', progress: 0, step: null };
    const st = String(a.status || 'idle');
    const pct = Math.max(0, Math.min(100, Number(a.progress || 0)));
    let innerCls = '';
    if (st === 'passed') innerCls = 'positive';
    else if (st === 'blocked' || st === 'error') innerCls = 'warning';
    return '<div class="agent-card ' + esc(st) + '">' +
      '<div class="agent-name">' + esc(AGENT_LABELS[name] || name) + '</div>' +
      '<div class="agent-status">' + esc(st.toUpperCase()) + ' · ' + pct + '%</div>' +
      '<div class="progress-bar-outer" style="height:4px;margin-top:6px">' +
      '<div class="progress-bar-inner ' + innerCls + '" style="width:' + pct + '%"></div></div>' +
      '<div class="agent-step">' + esc(a.step || '—') + '</div>' +
      '</div>';
  }).join('');
}

async function refreshSources() {
  try {
    const r = await fetch('/api/sources');
    const d = await r.json();
    sources = d.sources || [];
    renderSources();
  } catch (e) {
    sources = [];
    renderSources();
  }
}

async function refreshMatches() {
  try {
    const r = await fetch('/api/matches?limit=200');
    const d = await r.json();
    matches = d.rows || [];
    renderMatches();
  } catch (e) {
    matches = [];
    renderMatches();
  }
}

async function refreshBacktest() {
  try {
    const r = await fetch('/api/backtest');
    if (!r.ok) {
      backtest = null;
    } else {
      backtest = await r.json();
    }
    renderBacktest();
  } catch (e) {
    backtest = null;
    renderBacktest();
  }
}

async function refreshPredictions() {
  try {
    const r = await fetch('/api/predictions/today');
    if (r.status === 404) {
      predictionsData = null;
      updateGateBanner({ blocked: true, reasons: ['no_predictions_yet'] });
      renderPredictions();
  renderSimplePredictions();
      return;
    }
    const d = await r.json();
    predictionsData = d;
    updateHeaderVerdict(d.verdict);
    updateGateBanner(d.hard_gate || { blocked: true, reasons: ['unknown'] });
    renderPredictions();
  renderSimplePredictions();
  } catch (e) {
    predictionsData = null;
    renderPredictions();
  renderSimplePredictions();
  }
}

async function refreshAgentsState() {
  try {
    const r = await fetch('/api/agents/state');
    const d = await r.json();
    (d.agents || []).forEach(function (a) { agents[a.name] = a; });
    renderAgentCards();
    if (d.pipeline_running) setConsoleStatus('running', true);
  } catch (e) {
    /* ignore */
  }
}

async function refreshAll() {
  await Promise.allSettled([
    refreshSources(),
    refreshMatches(),
    refreshBacktest(),
    refreshPredictions(),
    refreshAgentsState(),
  ]);
}

async function triggerPipeline() {
  setConsoleStatus('running', true);
  appendLog('ui', 'info', 'pipeline requested');
  try {
    const r = await fetch('/api/pipeline/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ league: 'EPL', retrain: true, backtest: true, predict_today: true }),
    });
    const j = await r.json();
    appendLog('ui', 'info', 'run_id=' + (j.run_id || '—'));
  } catch (e) {
    appendLog('ui', 'error', String(e));
    setConsoleStatus('error', false);
  }
}

async function triggerRetrain() {
  setConsoleStatus('running', true);
  appendLog('ui', 'info', 'retrain requested');
  try {
    const r = await fetch('/api/train', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ league: 'EPL' }),
    });
    const j = await r.json();
    appendLog('ui', 'info', 'train run_id=' + (j.run_id || '—'));
  } catch (e) {
    appendLog('ui', 'error', String(e));
  }
}

async function triggerRunBacktest() {
  setConsoleStatus('running', true);
  appendLog('ui', 'info', 'backtest requested');
  try {
    await fetch('/api/backtest/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  } catch (e) {
    appendLog('ui', 'error', String(e));
  }
}

function connectSSE() {
  const dot = document.getElementById('live-dot');
  if (sse) {
    try { sse.close(); } catch (e) {}
  }
  sse = new EventSource('/api/agents/stream');
  sse.onopen = function () {
    if (dot) dot.className = 'live-dot connected';
    appendLog('sse', 'info', 'stream connected');
  };
  sse.onerror = function () {
    if (dot) dot.className = 'live-dot reconnecting';
  };
  sse.addEventListener('agent_update', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (d.agent && d.agent !== 'orchestrator') {
        agents[d.agent] = {
          name: d.agent,
          status: d.status,
          progress: d.progress,
          step: d.step,
          last_ts: d.ts,
        };
        renderAgentCards();
        setConsoleStatus(d.status === 'working' ? 'running' : d.status, d.status === 'working');
      }
    } catch (e) {}
  });
  sse.addEventListener('log', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      appendLog(d.agent || 'log', d.level || 'info', d.message || '');
    } catch (e) {}
  });
  sse.addEventListener('pipeline_done', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      appendLog('pipeline', 'info', 'done verdict=' + d.verdict + ' blocked=' + d.hard_gate_blocked + ' duration=' + d.duration_ms + 'ms');
      setConsoleStatus('done', false);
      setTimeout(refreshAll, 300);
    } catch (e) {}
  });
  sse.addEventListener('agent_thought', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (window.PixelAgents && window.PixelAgents.onThought) window.PixelAgents.onThought(d);
      appendLog(d.agent || 'muse', 'info', '💭 ' + (d.thought || ''));
    } catch (e) {}
  });
  sse.addEventListener('agent_tool', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (window.PixelAgents && window.PixelAgents.onTool) window.PixelAgents.onTool(d);
    } catch (e) {}
  });
  sse.addEventListener('agent_critique', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (window.PixelAgents && window.PixelAgents.onCritique) window.PixelAgents.onCritique(d);
    } catch (e) {}
  });
  sse.addEventListener('agent_handoff', function (ev) {
    try {
      const d = JSON.parse(ev.data);
      if (window.PixelAgents && window.PixelAgents.onHandoff) window.PixelAgents.onHandoff(d);
    } catch (e) {}
  });
  sse.addEventListener('heartbeat', function () {
    if (dot) dot.className = 'live-dot connected';
  });
}

function kvItem(k, v) {
  return '<div class="kv-item"><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>';
}

async function openInspector(matchId, opts) {
  if (!matchId) return;
  activeMatchId = matchId;
  const modal = document.getElementById('inspector-modal');
  const title = document.getElementById('modal-title');
  const subtitle = document.getElementById('modal-subtitle');
  const body = document.getElementById('modal-body');
  if (!modal || !body) return;
  modal.classList.remove('hidden');
  title.textContent = 'Loading…';
  subtitle.textContent = matchId;
  body.innerHTML = '<div class="empty-state"><div class="empty-desc">Fetching match details…</div></div>';

  try {
    const r = await fetch('/api/match/' + encodeURIComponent(matchId));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const m = await r.json();
    title.textContent = m.fixture || matchId;
    subtitle.textContent = (m.league || 'UNKNOWN') + ' · ' + (m.kickoff_ts || '—');

    const so = m.sharp_odds ? [m.sharp_odds.home, m.sharp_odds.draw, m.sharp_odds.away].join(' / ') : '—';
    const shin = m.shin_fair_prob ? [m.shin_fair_prob.home, m.shin_fair_prob.draw, m.shin_fair_prob.away].map(function (x) { return fmtPct(x); }).join(' / ') : '—';
    const flags = (m.flags || []).join(', ') || '—';
    const unv = (m.unverified || []).join(', ') || '—';
    const urls = (m.source_urls || []).join(', ') || '—';

    let html = '<div class="kv-grid">';
    html += kvItem('PM prob', fmtPct(m.pm_prob));
    html += kvItem('PM price', m.pm_price === null || m.pm_price === undefined ? '—' : String(m.pm_price));
    html += kvItem('PM timestamp', fmtTs(m.pm_ts));
    html += kvItem('Sharp book', m.sharp_book || '—');
    html += kvItem('Sharp odds H/D/A', so);
    html += kvItem('Sharp timestamp', fmtTs(m.sharp_ts));
    html += kvItem('Timestamp skew (s)', m.ts_skew_s === null || m.ts_skew_s === undefined ? '—' : String(m.ts_skew_s));
    html += kvItem('Shin fair probs', shin);
    html += kvItem('Shin z', m.shin_z === null || m.shin_z === undefined ? '—' : String(m.shin_z));
    html += kvItem('Edge (pp)', m.edge_pp === null || m.edge_pp === undefined ? '—' : fmtNum(m.edge_pp, 3));
    html += kvItem('EV taker (¢)', m.ev_taker_cents === null || m.ev_taker_cents === undefined ? '—' : fmtNum(m.ev_taker_cents, 3));
    html += kvItem('EV maker (¢)', m.ev_maker_cents === null || m.ev_maker_cents === undefined ? '—' : fmtNum(m.ev_maker_cents, 3));
    html += kvItem('Confidence', m.confidence === null || m.confidence === undefined ? '—' : String(m.confidence));
    html += kvItem('Status', m.status || '—');
    html += kvItem('Venue', m.venue || 'global');
    html += kvItem('Flags', flags);
    html += kvItem('Unverified', unv);
    html += kvItem('Source URLs', urls);
    html += '</div>';

    const blocked = hardGateBlocked;
    html += '<div style="margin-top:14px;display:flex;gap:8px;align-items:center">' +
      '<button id="btn-verify-live" class="btn btn-primary" ' + (blocked ? 'disabled title="Blocked by hard gate"' : '') + '>Verify Live CLOB</button>' +
      (blocked ? '<span class="mono muted" style="font-size:11px">Hard gate blocked — live verification disabled.</span>' : '') +
      '</div>';
    html += '<div id="live-result" class="live-result-box hidden"></div>';

    body.innerHTML = html;

    const btn = document.getElementById('btn-verify-live');
    if (btn) {
      btn.addEventListener('click', function () { verifyLive(matchId); });
      if (opts && opts.autoVerify && !blocked) verifyLive(matchId);
    }
  } catch (e) {
    body.innerHTML = '<div class="empty-state"><div class="empty-title">Failed to load match</div><div class="empty-desc">' + esc(String(e)) + '</div></div>';
  }
}

async function verifyLive(matchId) {
  const box = document.getElementById('live-result');
  if (!box) return;
  box.classList.remove('hidden');
  box.className = 'live-result-box';
  box.textContent = 'Fetching live CLOB book…';
  try {
    const r = await fetch('/api/match/' + encodeURIComponent(matchId) + '/live-book');
    const j = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      box.className = 'live-result-box blocked';
      box.textContent = 'Blocked (HTTP ' + r.status + '): ' + (j.reason || j.detail || j.error || 'unknown');
      return;
    }
    box.className = 'live-result-box';
    box.textContent = 'best_bid=' + j.best_bid +
      ' · best_ask=' + j.best_ask +
      ' · ask_size_top=' + j.ask_size_top +
      ' · depth_at_ask_usd=' + j.depth_at_ask_usd +
      ' · ts=' + j.ts;
  } catch (e) {
    box.className = 'live-result-box blocked';
    box.textContent = 'Fetch error: ' + String(e);
  }
}

function updateClock() {
  const el = document.getElementById('utc-clock');
  if (el) el.textContent = new Date().toISOString().slice(11, 19) + ' UTC';
}

function init() {
  updateClock();
  setInterval(updateClock, 1000);

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });

  document.getElementById('btn-pipeline').addEventListener('click', triggerPipeline);
  document.getElementById('btn-retrain').addEventListener('click', triggerRetrain);
  document.getElementById('btn-run-backtest').addEventListener('click', triggerRunBacktest);
  document.getElementById('btn-toggle-console').addEventListener('click', function () {
    const c = document.getElementById('agent-console');
    c.classList.toggle('collapsed');
    this.textContent = c.classList.contains('collapsed') ? '▸' : '▾';
  });
  document.getElementById('btn-refetch').addEventListener('click', function () {
    setConsoleStatus('running', true);
    appendLog('ui', 'info', 'refetch requested');
    fetch('/api/gather', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ league: 'EPL' }),
    }).catch(function (e) { appendLog('ui', 'error', String(e)); });
  });
  document.getElementById('btn-wipe').addEventListener('click', function () {
    appendLog('ui', 'warn', 'cache wipe requested');
    fetch('/api/cache/wipe', { method: 'POST' }).then(function () { refreshAll(); });
  });
  document.getElementById('btn-refresh-predictions').addEventListener('click', refreshPredictions);
  ['filter-league', 'filter-favorites', 'filter-hide-excluded', 'filter-min-edge'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', renderPredictions);
  });

  const modal = document.getElementById('inspector-modal');
  document.getElementById('modal-close').addEventListener('click', function () {
    modal.classList.add('hidden');
  });
  modal.addEventListener('click', function (e) {
    if (e.target === modal) modal.classList.add('hidden');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') modal.classList.add('hidden');
  });

  ['simple-upcoming-only','simple-favorites-only','simple-sort'].forEach(function(id){ var el=document.getElementById(id); if(el) el.addEventListener('change', renderSimplePredictions); });
var sr = document.getElementById('btn-simple-refresh'); if (sr) sr.addEventListener('click', refreshPredictions);
connectSSE();
  refreshAll();
}

document.addEventListener('DOMContentLoaded', function() { init(); if (window.PixelAgents) window.PixelAgents.init(); });


function plainStatusText(status, blocked) {
  var s = String(status || 'UNKNOWN');
  if (blocked && s === 'QUALIFIED_DEGRADED') return 'Blocked by backtest gate — research only';
  if (s === 'QUALIFIED_DEGRADED') return 'Strongest candidate (verify live order book first)';
  if (s === 'WATCH') return 'Watchlist — small edge, fees may eat it';
  if (s === 'EXCLUDED_NO_SHARP_LINE') return 'No live sharp bookmaker line available';
  if (s === 'EXCLUDED_STALE_TS') return 'Price timestamp too old vs sharp line';
  if (s === 'EXCLUDED_LOW_EV') return 'No value left after fees and spread';
  if (s === 'EXCLUDED_UNDERDOG_BIAS') return 'Excluded — underdog bias flag';
  if (s === 'EXCLUDED_ANOMALY') return 'Excluded — unusual price movement';
  if (s === 'EXCLUDED_INSUFFICIENT_MODEL') return 'No calibrated model available yet';
  return s.replace(/_/g, ' ').toLowerCase();
}

function renderSimplePredictions() {
  var grid = document.getElementById('simple-grid');
  var gateNote = document.getElementById('simple-gate-note');
  if (!grid) return;

  if (!predictionsData || !predictionsData.rows) {
    if (gateNote) {
      gateNote.className = 'simple-gate-note';
      gateNote.textContent = 'No predictions loaded yet. Click Run Full Pipeline at the bottom.';
    }
    grid.innerHTML = '<div class="empty-state"><div class="empty-title">No upcoming matches yet</div><div class="empty-desc">Run the pipeline to fetch live Polymarket sports markets.</div></div>';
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

  if (gateNote) {
    if (blocked) {
      gateNote.className = 'simple-gate-note';
      gateNote.textContent = 'Heads-up: Our walk-forward backtest says this model does NOT beat sharp bookmakers (' + (predictionsData.verdict || 'EDGE_REFUTED') + '). These probabilities are for research and learning only — do not treat them as betting tips.';
    } else {
      gateNote.className = 'simple-gate-note open';
      gateNote.textContent = 'Backtest gates are open — verify live order book before doing anything with real money.';
    }
  }

  if (!rows.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-title">No matches match your filters</div><div class="empty-desc">Try unchecking Upcoming only / Favorites only or running the pipeline.</div></div>';
    return;
  }

  grid.innerHTML = rows.slice(0, 60).map(function (r) {
    var pm = Number(r.pm_prob || 0);
    var sharp = r.shin_sharp_prob !== null && r.shin_sharp_prob !== undefined ? Number(r.shin_sharp_prob) : null;
    var ml = r.ml_model_prob !== null && r.ml_model_prob !== undefined ? Number(r.ml_model_prob) : null;
    var blended = Number(r.blended_prob !== undefined && r.blended_prob !== null ? r.blended_prob : pm);
    var pmPct = (pm * 100).toFixed(1);
    var sharpPct = sharp !== null ? (sharp * 100).toFixed(1) : null;
    var blendPct = (blended * 100).toFixed(1);
    var edge = r.edge_pp !== null && r.edge_pp !== undefined ? Number(r.edge_pp).toFixed(1) : null;
    var evT = r.ev_taker_cents !== null && r.ev_taker_cents !== undefined ? Number(r.ev_taker_cents).toFixed(2) : null;

    var sentence = '<strong>Polymarket crowd says ' + pmPct + '% chance.</strong> ';
    if (sharp !== null) {
      sentence += 'Sharp bookmakers fair estimate is ' + sharpPct + '%. ';
    } else {
      sentence += 'No live sharp bookmaker line configured yet, so model uses market baseline. ';
    }
    sentence += 'Our blended research estimate is <strong>' + blendPct + '%</strong>. ';
    if (edge !== null) {
      sentence += (Number(edge) >= 0 ? 'Raw edge: +' + edge + ' pts. ' : 'Raw edge: ' + edge + ' pts. ');
    }
    if (evT !== null) {
      sentence += 'After fees/spread, expected value is ' + evT + '¢ per $1 share. ';
    }
    sentence += '<br><em>Plain status: ' + plainStatusText(r.status, blocked) + '.</em>';

    return '<div class="simple-card">' +
      '<div class="simple-card-head">' +
        '<div>' +
          '<div class="simple-match-title">' + esc(r.fixture) + '</div>' +
          '<div class="simple-meta">' + esc(r.league || 'SPORTS') + ' · ' + esc(fmtTs(r.kickoff_ts)) + '</div>' +
        '</div>' +
        statusBadge(r.status) +
      '</div>' +
      '<div class="simple-prob-row">' +
        '<div class="simple-prob-box">' +
          '<div class="simple-prob-label">Polymarket crowd</div>' +
          '<div class="simple-prob-val accent">' + pmPct + '%</div>' +
          '<div class="simple-prob-bar"><div class="simple-prob-bar-inner" style="width:' + Math.min(100, Math.max(0, pm * 100)) + '%"></div></div>' +
        '</div>' +
        '<div class="simple-prob-box">' +
          '<div class="simple-prob-label">Our blended model</div>' +
          '<div class="simple-prob-val sharp">' + blendPct + '%</div>' +
          '<div class="simple-prob-bar"><div class="simple-prob-bar-inner sharp" style="width:' + Math.min(100, Math.max(0, blended * 100)) + '%"></div></div>' +
        '</div>' +
      '</div>' +
      '<div class="simple-explain">' + sentence + '</div>' +
      '<div class="simple-card-foot">' +
        '<span>Confidence: ' + (r.confidence !== null && r.confidence !== undefined ? r.confidence : '—') + '/100</span>' +
        '<span>' + (r.ev_maker_cents !== null && r.ev_maker_cents !== undefined ? ('Maker EV: ' + Number(r.ev_maker_cents).toFixed(2) + '¢') : 'Maker EV: —') + '</span>' +
      '</div>' +
      '<details><summary>Show raw data</summary><pre>' + esc(JSON.stringify(r, null, 2)) + '</pre></details>' +
    '</div>';
  }).join('');
}

window.appendLog = appendLog;


(function () {
  var currentAgent = 'auditor';
  var modal = null;

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'muse-chat-modal hidden';
    modal.id = 'muse-chat-modal';
    modal.innerHTML =
      '<div class="muse-chat-header">' +
        '<span id="muse-chat-title">MUSE AGENT</span>' +
        '<button id="muse-chat-close" class="btn btn-icon">✕</button>' +
      '</div>' +
      '<div class="muse-chat-body" id="muse-chat-body"></div>' +
      '<div class="muse-chat-footer">' +
        '<input id="muse-chat-input" placeholder="Ask: Why refuted? Best upcoming? Underdog bias?" />' +
        '<button id="muse-chat-send" class="btn btn-primary">Send</button>' +
      '</div>';
    document.body.appendChild(modal);
    modal.querySelector('#muse-chat-close').addEventListener('click', function () {
      modal.classList.add('hidden');
    });
    var sendBtn = modal.querySelector('#muse-chat-send');
    var input = modal.querySelector('#muse-chat-input');
    sendBtn.addEventListener('click', function () { sendMessage(input.value); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') sendMessage(input.value); });
    return modal;
  }

  function addMsg(role, text, tools) {
    var body = modal.querySelector('#muse-chat-body');
    var div = document.createElement('div');
    div.className = 'muse-msg ' + role;
    div.textContent = text;
    if (tools && tools.length) {
      var t = document.createElement('div');
      t.className = 'muse-msg-tools';
      t.textContent = 'tools: ' + tools.join(', ');
      div.appendChild(t);
    }
    body.appendChild(div);
    body.scrollTop = body.scrollHeight;
  }

  function sendMessage(text) {
    var q = (text || '').trim();
    if (!q) return;
    var input = modal.querySelector('#muse-chat-input');
    input.value = '';
    addMsg('user', q);
    addMsg('agent', 'Thinking with live data...');
    fetch('/api/agents/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: currentAgent, message: q }),
    }).then(function (r) { return r.json(); }).then(function (d) {
      var body = modal.querySelector('#muse-chat-body');
      body.removeChild(body.lastChild);
      addMsg('agent', d.reply || 'No reply', d.tools_used || []);
    }).catch(function (e) {
      var body = modal.querySelector('#muse-chat-body');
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
      addMsg('agent', 'Hi, I am pixel agent ' + currentAgent + '. Ask me about verdict, matches, fees, underdog bias, sample gate, or source health.');
    },
    close: function () { if (modal) modal.classList.add('hidden'); },
  };
})();
