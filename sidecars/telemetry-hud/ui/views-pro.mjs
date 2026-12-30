/**
 * Pro DevTools Cockpit view renderers for Internal DevTools v2.0.
 * Pure ES module returning escaped HTML strings; event binding lives in app.js.
 */

import {
  RANGE_LABELS,
  pl,
  esc,
  fmtNum,
  fmtUsd,
  fmtSec,
  fmtDuration,
  fmtTps,
  fmtCountdownShort,
  fmtCountdownFull,
  gaugeColor,
  quotaColor,
  localizeBucketName,
  localizeGroupName,
  localizeGroupDesc,
} from './formatters.mjs';

import {
  renderArcGauge,
  renderContextDonut,
  renderWaffleGrid,
  renderSmoothTrendChart,
  renderStackedBarChart,
  renderQuotaDonut,
  renderAgentTopology,
} from './charts.mjs';

const EMPTY_CTX = {
  used: 0,
  max: 0,
  remaining: 0,
  pct: 0,
  compactedPending: false,
  compactionCount: 0,
  compactedAt: null,
  preCompactPct: null,
};

function fmtSharePct(value, total) {
  const denom = Number(total) || 0;
  if (denom <= 0) return '0%';
  const pct = ((Number(value) || 0) / denom) * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

function renderStatusPill(status) {
  if (status === 'running') {
    return '<span class="status-pill live" title="Agent aktualnie przetwarza turę"><span class="live-dot-sm"></span>LIVE</span>';
  }
  if (status === 'killed') {
    return '<span class="status-pill idle" title="Agent został zatrzymany">STOP</span>';
  }
  return '<span class="status-pill idle" title="Agent oczekuje na kolejne zadanie">IDLE</span>';
}

function renderContextAlert(ctx) {
  if (ctx.compactedPending) {
    const fromStr = ctx.preCompactPct !== null && ctx.preCompactPct !== undefined
      ? ` (spadek z <b>${Math.round(Number(ctx.preCompactPct))}%</b>)`
      : '';
    return `<div class="alert-banner ok">Skompaktowano (<b>/compact</b>)${fromStr} — szacunek przed kolejną turą; dokładny pomiar pojawi się po wysłaniu wiadomości.</div>`;
  }
  if (ctx.pct >= 85) {
    return `<div class="alert-banner danger">Kontekst przekroczył <b>${Math.round(ctx.pct)}%</b> (próg krytyczny 85%) — uruchom <b>/compact</b>, aby utrzymać precyzję odpowiedzi.</div>`;
  }
  if (ctx.pct >= 72) {
    return `<div class="alert-banner">Kontekst zapełniony w <b>${Math.round(ctx.pct)}%</b> (próg ostrzegawczy 72%) — warto rozważyć <b>/compact</b>.</div>`;
  }
  return '';
}

function renderTokenStrip(tokens) {
  const total = Number(tokens.total) || (
    (Number(tokens.inputUncached) || 0)
    + (Number(tokens.cacheRead) || 0)
    + (Number(tokens.output) || 0)
  );
  const cells = [
    { label: 'Nowy input', val: tokens.inputUncached, cls: '', desc: 'Tokeny wejściowe poza cache (pełna stawka)' },
    { label: 'Cache read', val: tokens.cacheRead, cls: 't-ok', desc: 'Tokeny odczytane z Prompt Cache (obniżona stawka)' },
    { label: 'Thinking', val: tokens.thinking, cls: 't-warn', desc: 'Tokeny wewnętrznego rozumowania modelu' },
    { label: 'Odpowiedź', val: tokens.response, cls: 't-info', desc: 'Widoczne tokeny wyjściowe odpowiedzi' },
  ];

  const html = cells.map((cell) => {
    const tip = `${cell.label}\n${fmtNum(cell.val)} tok (${fmtSharePct(cell.val, total)} sesji)\n${cell.desc}`;
    return `<div class="token-cell hover-pt" data-tip="${esc(tip)}"><span>${esc(cell.label)}</span><b class="${cell.cls}">${fmtNum(cell.val)}</b></div>`;
  }).join('');

  return `<div class="token-strip">${html}</div>`;
}

function renderAgentTopologyCard(c, liveDiff) {
  const tree = c.agentTree;
  if (!tree || !Array.isArray(tree.subagents) || tree.subagents.length === 0) return '';

  const tokens = c.tokens || {};
  const cache = c.cache || {};
  const speed = c.speed || {};
  const newIds = liveDiff?.newIds instanceof Set ? liveDiff.newIds : new Set();
  const justFinishedIds = liveDiff?.justFinishedIds instanceof Set ? liveDiff.justFinishedIds : new Set();

  const allSubs = tree.subagents;
  const latestPool = allSubs.filter((s) => s.status === 'running' || s.isLatestWave);
  const previewSource = latestPool.length > 0 ? latestPool : allSubs;
  const previewSubs = [...previewSource]
    .sort((a, b) => (b.status === 'running' ? 1 : 0) - (a.status === 'running' ? 1 : 0))
    .slice(0, 3);

  const rootNode = {
    id: c.id,
    title: c.title || 'Główny agent',
    model: c.model,
    status: tree.rootStatus || c.status || 'idle',
    durationSec: tree.rootDurationSec ?? c.durationSec ?? null,
    turns: c.turns ?? 0,
    totalTokens: tokens.total ?? 0,
    costUsd: c.costUsd ?? 0,
    cacheRatePct: cache.sessionRatePct ?? 0,
    avgTps: speed.avgTps ?? null,
    tokenSharePct: tree.rootTokenSharePct ?? 100,
    costSharePct: tree.rootCostSharePct ?? 100,
  };

  const topoSvg = renderAgentTopology({
    root: rootNode,
    subagents: previewSubs,
    newIds,
    justFinishedIds,
    mode: 'advanced',
  });

  const previewNote = allSubs.length > previewSubs.length
    ? `Ostatnia fala: ${previewSubs.length} z ${allSubs.length}`
    : `Razem: ${fmtNum(tree.totalTokensWithSubagents)} tok · ${fmtUsd(tree.totalCostWithSubagents)}`;

  return `
    <div class="card">
      <div class="card-head">
        <span class="card-label">Topologia agentów (${allSubs.length + 1})</span>
        <div class="card-actions">
          <span class="card-meta">${esc(previewNote)}</span>
          <button type="button" class="back-btn" id="openAgentsTabBtn">Pełny panel (${allSubs.length}) →</button>
        </div>
      </div>
      ${topoSvg}
    </div>
  `;
}

function renderStackedCategoryBar(categories, catSum) {
  const segs = categories.map((cat) => {
    const pct = ((Number(cat.tokens) || 0) / catSum) * 100;
    const tip = `${cat.label}\n${fmtNum(cat.tokens)} tok (${pct.toFixed(1)}%)`;
    return `<div class="bar-fill hover-pt" style="width:${pct.toFixed(2)}%;background:${esc(cat.color)}" data-tip="${esc(tip)}"></div>`;
  }).join('');
  return `<div class="bar-track tall">${segs}</div>`;
}

function renderInspectorRows(categories, catSum) {
  return categories.map((cat) => {
    const pctText = fmtSharePct(cat.tokens, catSum);
    const color = esc(cat.color || 'var(--brand-accent)');
    const children = Array.isArray(cat.children) ? cat.children.filter((ch) => (Number(ch.tokens) || 0) > 0) : [];

    if (children.length > 0) {
      const sorted = [...children].sort((a, b) => (Number(b.tokens) || 0) - (Number(a.tokens) || 0));
      const maxChild = Math.max(1, ...sorted.map((ch) => Number(ch.tokens) || 0));
      const catTotal = Number(cat.tokens) || sorted.reduce((acc, ch) => acc + (Number(ch.tokens) || 0), 0) || 1;
      const childRows = sorted.map((ch) => {
        const barPct = clampPct(((Number(ch.tokens) || 0) / maxChild) * 100);
        const childTip = `${cat.label}: ${ch.name}\n${fmtNum(ch.tokens)} tok (${fmtSharePct(ch.tokens, catTotal)} kategorii · ${fmtSharePct(ch.tokens, catSum)} kontekstu)`;
        return `
          <div class="inspector-child-row hover-pt" data-tip="${esc(childTip)}">
            <span class="model-cell">${esc(ch.name)}</span>
            <span class="inspector-child-bar"><span style="width:${barPct.toFixed(1)}%;background:${color}"></span></span>
            <span class="mono">${fmtNum(ch.tokens)}</span>
          </div>
        `;
      }).join('');

      return `
        <details class="inspector-group">
          <summary class="inspector-summary">
            <span class="legend-item"><span class="swatch" style="background:${color}"></span><span>${esc(cat.label)}</span> <span class="card-meta">(${sorted.length})</span></span>
            <span class="mono"><b>${fmtNum(cat.tokens)}</b> <span class="t-muted">${pctText}</span></span>
          </summary>
          <div class="inspector-children">${childRows}</div>
        </details>
      `;
    }

    const rowTip = `${cat.label}\n${fmtNum(cat.tokens)} tok (${pctText} kontekstu)`;
    return `
      <div class="inspector-group static hover-pt" data-tip="${esc(rowTip)}">
        <div class="inspector-summary">
          <span class="legend-item"><span class="swatch" style="background:${color}"></span><span>${esc(cat.label)}</span></span>
          <span class="mono"><b>${fmtNum(cat.tokens)}</b> <span class="t-muted">${pctText}</span></span>
        </div>
      </div>
    `;
  }).join('');
}

function renderTokenInspectorCard(c, catView) {
  const categories = Array.isArray(c.categories) ? c.categories.filter((x) => (Number(x.tokens) || 0) > 0) : [];
  if (categories.length === 0) return '';

  const active = catView === 'bar' || catView === 'grid' ? catView : 'donut';
  const catSum = categories.reduce((acc, x) => acc + (Number(x.tokens) || 0), 0) || 1;
  const totalForDonut = Number(c.context?.used) || catSum;

  let visualHtml = '';
  if (active === 'bar') {
    visualHtml = renderStackedCategoryBar(categories, catSum);
  } else if (active === 'grid') {
    visualHtml = renderWaffleGrid(categories);
  } else {
    visualHtml = renderContextDonut(categories, totalForDonut);
  }

  return `
    <div class="card">
      <div class="card-head">
        <span class="card-label">Podział kontekstu (${c.categoriesExact ? 'dokładny' : 'szacunek'})</span>
        <div class="seg-group" id="catViewGroup" role="group" aria-label="Widok podziału kontekstu">
          <button type="button" class="seg ${active === 'donut' ? 'active' : ''}" data-cat-view="donut" aria-pressed="${active === 'donut'}">Donut</button>
          <button type="button" class="seg ${active === 'bar' ? 'active' : ''}" data-cat-view="bar" aria-pressed="${active === 'bar'}">Pasek</button>
          <button type="button" class="seg ${active === 'grid' ? 'active' : ''}" data-cat-view="grid" aria-pressed="${active === 'grid'}">10×10</button>
        </div>
      </div>
      ${visualHtml}
      <div class="inspector-list">${renderInspectorRows(categories, catSum)}</div>
    </div>
  `;
}

function renderRecentTurnsCard(turns) {
  const list = Array.isArray(turns) ? turns : [];
  const rows = list.map((g) => {
    const inTok = Number(g.inputTokens) || 0;
    const cacheTok = Number(g.cacheReadTokens) || 0;
    const inTot = inTok + cacheTok;
    const hit = inTot > 0 ? `${((cacheTok / inTot) * 100).toFixed(0)}%` : '—';
    const ctxPct = g.contextUsed && g.contextMax ? Math.round((g.contextUsed / g.contextMax) * 100) : null;
    const ctxStr = g.contextUsed && g.contextMax
      ? `${fmtNum(g.contextUsed)} (${ctxPct}%)`
      : '—';
    const tip = [
      `Krok #${g.stepIndex ?? '—'} · ${g.model || '—'}`,
      `Kontekst: ${ctxStr}`,
      `Input nowy: ${fmtNum(inTok)} · Cache read: ${fmtNum(cacheTok)} (${hit})`,
      `Thinking: ${fmtNum(g.thinkingTokens)} · Odpowiedź: ${fmtNum(g.responseTokens)}`,
      `TPS: ${fmtTps(g.tps)} · TTFT: ${fmtSec(g.ttftSec)} · Koszt: ${fmtUsd(g.cost)}`,
    ].join('\n');

    return `
      <tr class="hover-pt" data-tip="${esc(tip)}">
        <td class="model-cell" title="${esc(g.model || '')}">${esc(g.model || '—')}</td>
        <td class="num">${ctxStr}</td>
        <td class="num">${fmtNum(inTok)} / <span class="t-ok">${hit}</span></td>
        <td class="num">${fmtNum(g.outputTokens)}</td>
        <td class="num t-info">${fmtTps(g.tps)}</td>
        <td class="num">${fmtSec(g.ttftSec)}</td>
        <td class="num">${fmtUsd(g.cost)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="card">
      <div class="card-head">
        <span class="card-label">Ostatnie tury modelu</span>
        <span class="card-meta">od najnowszej (${list.length})</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th class="num">Kontekst</th>
              <th class="num">Input / Cache</th>
              <th class="num">Out</th>
              <th class="num">TPS</th>
              <th class="num">TTFT</th>
              <th class="num">Koszt</th>
            </tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="7" class="empty-state">Brak tur</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  `;
}

/**
 * Render the Pro Context Telemetry cockpit view.
 */
export function renderProContextView({ data, catView = 'donut', liveDiff } = {}) {
  if (!data?.found || !data?.conversation) {
    return '<div class="empty-state">Brak danych dla wybranej rozmowy.</div>';
  }

  const c = data.conversation;
  const ctx = { ...EMPTY_CTX, ...(c.context || {}) };
  const speed = c.speed || {};
  const cache = c.cache || {};
  const tokens = c.tokens || {};
  const col = gaugeColor(ctx.pct);
  const pctWidth = clampPct(ctx.pct);
  const turnsWord = pl(c.turns, 'tura', 'tury', 'tur');
  const compactBadge = ctx.compactionCount > 0 ? ` · ${ctx.compactionCount}× compact` : '';
  const durationBadge = c.durationSec !== null && c.durationSec !== undefined
    ? ` · ${fmtDuration(c.durationSec)}`
    : '';
  const estPrefix = ctx.compactedPending ? '~' : '';

  const parentBtnHtml = c.parentConversationId
    ? `<div><button type="button" class="back-btn" data-open-conv="${esc(c.parentConversationId)}">← Wróć do głównego agenta</button></div>`
    : '';

  const cacheTip = [
    'Prompt Cache',
    `Średnia sesji: ${cache.sessionRatePct ?? 0}%`,
    `Ostatnia tura: ${cache.lastRatePct ?? 0}%`,
    `Oszczędność: ${fmtUsd(cache.savingsUsd)}`,
  ].join('\n');

  const trendHtml = Array.isArray(c.series) && c.series.length >= 2
    ? renderSmoothTrendChart(c.series)
    : '';

  return `
    ${parentBtnHtml}
    <div class="card hero-card pro">
      <div class="card-head">
        <div class="card-actions">
          <span class="ctx-model" title="${esc(c.model || '')}">${esc(c.model || 'Model')}</span>
          ${renderStatusPill(c.status)}
        </div>
        <div class="card-actions">
          <span class="card-meta">${c.turns ?? 0} ${turnsWord}${compactBadge}${durationBadge}</span>
          <button type="button" id="copyReportBtn" class="copy-btn" title="Kopiuj raport diagnostyczny w formacie Markdown">Kopiuj MD</button>
        </div>
      </div>

      <div class="ctx-hero">
        ${renderArcGauge({
          pct: ctx.pct,
          color: col,
          centerText: `${Math.round(ctx.pct)}%`,
          subText: 'kontekst',
          thresholds: true,
        })}
        <div class="ctx-details">
          <div class="bar-track">
            <div class="bar-fill" style="width:${pctWidth.toFixed(1)}%;background:${col}"></div>
            <span class="bar-tick hover-pt" style="left:72%" data-tip="Próg ostrzegawczy: 72%\nWarto rozważyć /compact"></span>
            <span class="bar-tick hover-pt" style="left:85%" data-tip="Próg krytyczny: 85%\nZalecane natychmiastowe /compact"></span>
          </div>
          <div class="ctx-nums">
            <span>${estPrefix}${fmtNum(ctx.used)} / ${fmtNum(ctx.max)}</span>
            <span>wolne: <b>${estPrefix}${fmtNum(ctx.remaining)}</b></span>
          </div>
          <div class="card-meta">Progi: 72% ostrzeżenie · 85% /compact</div>
        </div>
      </div>

      ${renderContextAlert(ctx)}
      ${renderTokenStrip(tokens)}
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Prędkość (TPS)</div>
        <div class="kpi-value t-info">${fmtTps(speed.lastTps)}</div>
        <div class="kpi-sub">Śr. sesji: ${fmtTps(speed.avgTps)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Opóźnienie (TTFT)</div>
        <div class="kpi-value">${fmtSec(speed.lastTtftSec)}</div>
        <div class="kpi-sub">Śr. sesji: ${fmtSec(speed.avgTtftSec)}</div>
      </div>
      <div class="kpi hover-pt" data-tip="${esc(cacheTip)}">
        <div class="kpi-label">Prompt Cache</div>
        <div class="kpi-value t-ok">${cache.sessionRatePct ?? 0}%</div>
        <div class="kpi-sub">Oszczędność: ${fmtUsd(cache.savingsUsd)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Koszt (API ekw.)</div>
        <div class="kpi-value">${fmtUsd(c.costUsd)}</div>
        <div class="kpi-sub">Suma: ${fmtNum(tokens.total)} tok</div>
      </div>
    </div>

    ${renderAgentTopologyCard(c, liveDiff)}
    ${renderTokenInspectorCard(c, catView)}
    ${trendHtml}
    ${renderRecentTurnsCard(c.recentTurns)}
  `;
}

/**
 * Render the Pro Analytics view with stacked token/cost charts, model breakdown, and recent conversations.
 */
export function renderProAnalyticsView({ data, metric = 'tokens' } = {}) {
  if (!data) {
    return '<div class="empty-state">Brak danych analitycznych.</div>';
  }

  const t = data.totals || {};
  const activeMetric = metric === 'cost' ? 'cost' : 'tokens';
  const rangeLabel = RANGE_LABELS[data.range] || data.range || '';
  const reqWord = pl(t.requests, 'zapytanie', 'zapytania', 'zapytań');
  const models = Array.isArray(data.models) ? data.models : [];
  const modelsWord = pl(models.length, 'model', 'modele', 'modeli');
  const convs = Array.isArray(data.recentConversations) ? data.recentConversations : [];

  const modelRows = models.map((m) => {
    const share = clampPct(m.sharePct);
    const tip = [
      m.model || 'Model',
      `Udział kosztu: ${share.toFixed(1)}%`,
      `Zapytania: ${m.requests ?? 0} · Tokeny: ${fmtNum(m.totalTokens)}`,
      `Cache Hit: ${m.cacheHitPct ?? 0}% · TPS: ${fmtTps(m.avgTps)} · TTFT: ${fmtSec(m.avgTtftSec)}`,
    ].join('\n');
    return `
      <tr class="hover-pt" data-tip="${esc(tip)}">
        <td class="model-cell" title="${esc(m.model || '')}">${esc(m.model || '—')}</td>
        <td class="num">${m.requests ?? 0}</td>
        <td class="num">${fmtNum(m.totalTokens)}</td>
        <td class="num t-ok">${m.cacheHitPct ?? 0}%</td>
        <td class="num t-info">${fmtTps(m.avgTps)}</td>
        <td class="num">${fmtSec(m.avgTtftSec)}</td>
        <td class="num">${fmtUsd(m.costUsd)}<span class="share-bar"><span style="width:${share.toFixed(1)}%"></span></span></td>
      </tr>
    `;
  }).join('');

  const convRows = convs.slice(0, 14).map((conv) => {
    const label = `${conv.isSubagent ? '↳ ' : ''}${conv.title || 'Rozmowa'}`;
    const tip = `${label}\nTury: ${conv.turns ?? 0}\nTokeny: ${fmtNum(conv.totalTokens)}\nKoszt API: ${fmtUsd(conv.totalCost)}`;
    return `
      <tr class="clickable hover-pt" data-open-conv="${esc(conv.id)}" data-tip="${esc(tip)}">
        <td class="title-cell" title="${esc(conv.title || '')}">${esc(label)}</td>
        <td class="num">${conv.turns ?? 0}</td>
        <td class="num">${fmtNum(conv.totalTokens)}</td>
        <td class="num">${fmtUsd(conv.totalCost)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Tokeny (${esc(rangeLabel)})</div>
        <div class="kpi-value">${fmtNum(t.totalTokens)}</div>
        <div class="kpi-sub">${t.requests ?? 0} ${reqWord} · Out: ${fmtNum(t.output)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Koszt API (ekw.)</div>
        <div class="kpi-value">${fmtUsd(t.costUsd)}</div>
        <div class="kpi-sub">Cache: <span class="t-ok">−${fmtUsd(t.cacheSavingsUsd)}</span></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Cache Hit</div>
        <div class="kpi-value t-ok">${t.cacheHitPct ?? 0}%</div>
        <div class="kpi-sub">${fmtNum(t.cacheRead)} tok</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Śr. szybkość</div>
        <div class="kpi-value t-info">${fmtTps(t.avgTps)}</div>
        <div class="kpi-sub">TTFT: ${fmtSec(t.avgTtftSec)}</div>
      </div>
    </div>

    ${renderStackedBarChart(data.buckets || [], activeMetric)}

    <div class="card">
      <div class="card-head">
        <span class="card-label">Podział na modele</span>
        <span class="card-meta">${models.length} ${modelsWord}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th class="num">Zap.</th>
              <th class="num">Tokeny</th>
              <th class="num">Cache</th>
              <th class="num">TPS</th>
              <th class="num">TTFT</th>
              <th class="num">Koszt ($)</th>
            </tr>
          </thead>
          <tbody>${modelRows || '<tr><td colspan="7" class="empty-state">Brak danych</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-label">Ostatnie rozmowy</span>
        <span class="card-meta">kliknij, aby otworzyć</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Rozmowa</th>
              <th class="num">Tury</th>
              <th class="num">Tokeny</th>
              <th class="num">Koszt ($)</th>
            </tr>
          </thead>
          <tbody>${convRows || '<tr><td colspan="4" class="empty-state">Brak rozmów</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  `;
}

/**
 * Render the Pro Quota Diagnostics view with dual donut gauges per model group and quota rules.
 */
export function renderProQuotaView({ quota } = {}) {
  const groups = quota?.data?.groups || [];
  const errorBanner = quota?.error
    ? `<div class="alert-banner danger">Nie udało się odświeżyć limitów: ${esc(quota.error)}${groups.length ? ' (wyświetlane ostatnie zapisane dane).' : '.'}</div>`
    : '';

  if (!groups.length) {
    return `${errorBanner}<div class="empty-state">${esc(quota?.error || 'Brak danych o limitach (quota).')}</div>`;
  }

  const fetchedStamp = quota?.fetchedAt
    ? new Date(quota.fetchedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';
  const isCached = Boolean(quota?.error || quota?.fromCache);
  const cardMetaText = isCached
    ? (fetchedStamp ? `Bufor · ${fetchedStamp}` : 'Bufor')
    : (fetchedStamp ? `Na żywo · ${fetchedStamp}` : 'Na żywo');

  const cards = groups.map((g) => {
    const descHtml = g.description
      ? `<div class="quota-group-desc">${esc(localizeGroupDesc(g.description))}</div>`
      : '';

    const donuts = (g.buckets || []).map((b) => {
      const col = quotaColor(b.remainingPct);
      const title = localizeBucketName(b);
      const shortReset = fmtCountdownShort(b.resetTime, b.remainingPct);
      const resetText = fmtCountdownFull(b.resetTime, b.remainingPct);
      const donutHtml = renderQuotaDonut({
        remainingPct: b.remainingPct,
        color: col,
        title,
        subtitle: shortReset,
        disabled: Boolean(b.disabled),
      });
      const serverDesc = b.description
        ? `<div class="quota-desc">${esc(b.description)}</div>`
        : '';
      return `
        <div class="quota-donut-card">
          ${donutHtml}
          <div class="quota-reset">${esc(resetText)}</div>
          ${serverDesc}
        </div>
      `;
    }).join('');

    return `
      <div class="card">
        <div class="card-head">
          <span class="card-label">${esc(localizeGroupName(g.displayName))}</span>
          <span class="card-meta">${esc(cardMetaText)}</span>
        </div>
        ${descHtml}
        <div class="quota-donuts-grid">${donuts}</div>
      </div>
    `;
  }).join('');

  const rulesCard = `
    <div class="card">
      <div class="card-head">
        <span class="card-label">Zasady limitów Antigravity</span>
      </div>
      <div class="card-meta">W ramach każdej grupy modele dzielą wspólny limit 5-godzinny oraz tygodniowy (zużycie jest proporcjonalne do kosztu tokenów). Limit 5h wygładza bieżące obciążenie, a tygodniowy wynika z planu konta.</div>
    </div>
  `;

  return errorBanner + cards + rulesCard;
}
