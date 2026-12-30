/**
 * Pro DevTools Cockpit view renderers for Internal DevTools v2.0.
 * Pure ES module returning escaped HTML strings; event binding lives in app.js.
 */

import { t, plEn, getLocaleTag } from './i18n.mjs';
import {
  rangeLabel,
  localizeCategoryLabel,
  localizeConvTitle,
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
    return `<span class="status-pill live" title="${esc(t('pro.statusLiveTitle'))}"><span class="live-dot-sm"></span>LIVE</span>`;
  }
  if (status === 'killed') {
    return `<span class="status-pill idle" title="${esc(t('pro.statusStopTitle'))}">STOP</span>`;
  }
  return `<span class="status-pill idle" title="${esc(t('pro.statusIdleTitle'))}">IDLE</span>`;
}

function renderContextAlert(ctx) {
  if (ctx.compactedPending) {
    const drop = ctx.preCompactPct !== null && ctx.preCompactPct !== undefined
      ? t('pro.compactDrop', { pct: Math.round(Number(ctx.preCompactPct)) })
      : '';
    return `<div class="alert-banner ok">${t('pro.compactAlertOk', { drop })}</div>`;
  }
  if (ctx.pct >= 85) {
    return `<div class="alert-banner danger">${t('pro.compactAlertCrit', { pct: Math.round(ctx.pct) })}</div>`;
  }
  if (ctx.pct >= 72) {
    return `<div class="alert-banner">${t('pro.compactAlertWarn', { pct: Math.round(ctx.pct) })}</div>`;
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
    { label: t('pro.newInput'), val: tokens.inputUncached, cls: '', desc: t('pro.newInputDesc') },
    { label: t('pro.cacheRead'), val: tokens.cacheRead, cls: 't-ok', desc: t('pro.cacheReadDesc') },
    { label: t('pro.thinking'), val: tokens.thinking, cls: 't-warn', desc: t('pro.thinkingDesc') },
    { label: t('pro.response'), val: tokens.response, cls: 't-info', desc: t('pro.responseDesc') },
  ];

  const html = cells.map((cell) => {
    const tip = `${cell.label}\n${fmtNum(cell.val)} tok (${t('pro.ofSession', { pct: fmtSharePct(cell.val, total) })})\n${cell.desc}`;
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
    title: c.title ? localizeConvTitle(c.title) : t('chart.mainAgent'),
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
    ? t('pro.latestWaveCount', { shown: previewSubs.length, total: allSubs.length })
    : t('pro.totalWithSubs', { tok: fmtNum(tree.totalTokensWithSubagents), cost: fmtUsd(tree.totalCostWithSubagents) });

  return `
    <div class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('pro.agentTopology', { n: allSubs.length + 1 }))}</span>
        <div class="card-actions">
          <span class="card-meta">${esc(previewNote)}</span>
          <button type="button" class="back-btn" id="openAgentsTabBtn">${esc(t('pro.fullPanel', { n: allSubs.length }))}</button>
        </div>
      </div>
      ${topoSvg}
    </div>
  `;
}

function renderStackedCategoryBar(categories, catSum) {
  const segs = categories.map((cat) => {
    const catLabel = localizeCategoryLabel(cat);
    const pct = ((Number(cat.tokens) || 0) / catSum) * 100;
    const tip = `${catLabel}\n${fmtNum(cat.tokens)} tok (${pct.toFixed(1)}%)`;
    return `<div class="bar-fill hover-pt" style="width:${pct.toFixed(2)}%;background:${esc(cat.color)}" data-tip="${esc(tip)}"></div>`;
  }).join('');
  return `<div class="bar-track tall">${segs}</div>`;
}

function renderInspectorRows(categories, catSum) {
  return categories.map((cat) => {
    const catLabel = localizeCategoryLabel(cat);
    const pctText = fmtSharePct(cat.tokens, catSum);
    const color = esc(cat.color || 'var(--brand-accent)');
    const children = Array.isArray(cat.children) ? cat.children.filter((ch) => (Number(ch.tokens) || 0) > 0) : [];

    if (children.length > 0) {
      const sorted = [...children].sort((a, b) => (Number(b.tokens) || 0) - (Number(a.tokens) || 0));
      const maxChild = Math.max(1, ...sorted.map((ch) => Number(ch.tokens) || 0));
      const catTotal = Number(cat.tokens) || sorted.reduce((acc, ch) => acc + (Number(ch.tokens) || 0), 0) || 1;
      const childRows = sorted.map((ch) => {
        const barPct = clampPct(((Number(ch.tokens) || 0) / maxChild) * 100);
        const childTip = `${catLabel}: ${ch.name}\n${fmtNum(ch.tokens)} tok (${t('pro.catShare', { catPct: fmtSharePct(ch.tokens, catTotal), ctxPct: fmtSharePct(ch.tokens, catSum) })})`;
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
            <span class="legend-item"><span class="swatch" style="background:${color}"></span><span>${esc(catLabel)}</span> <span class="card-meta">(${sorted.length})</span></span>
            <span class="mono"><b>${fmtNum(cat.tokens)}</b> <span class="t-muted">${pctText}</span></span>
          </summary>
          <div class="inspector-children">${childRows}</div>
        </details>
      `;
    }

    const rowTip = `${catLabel}\n${fmtNum(cat.tokens)} tok (${t('pro.ctxShare', { pct: pctText })})`;
    return `
      <div class="inspector-group static hover-pt" data-tip="${esc(rowTip)}">
        <div class="inspector-summary">
          <span class="legend-item"><span class="swatch" style="background:${color}"></span><span>${esc(catLabel)}</span></span>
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
        <span class="card-label">${esc(t('pro.ctxBreakdown', { kind: c.categoriesExact ? t('pro.exact') : t('pro.estimate') }))}</span>
        <div class="seg-group" id="catViewGroup" role="group" aria-label="${esc(t('pro.catViewAria'))}">
          <button type="button" class="seg ${active === 'donut' ? 'active' : ''}" data-cat-view="donut" aria-pressed="${active === 'donut'}">${esc(t('pro.viewDonut'))}</button>
          <button type="button" class="seg ${active === 'bar' ? 'active' : ''}" data-cat-view="bar" aria-pressed="${active === 'bar'}">${esc(t('pro.viewBar'))}</button>
          <button type="button" class="seg ${active === 'grid' ? 'active' : ''}" data-cat-view="grid" aria-pressed="${active === 'grid'}">${esc(t('pro.viewGrid'))}</button>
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
      `${t('pro.step', { n: g.stepIndex ?? '—' })} · ${g.model || '—'}`,
      `${t('chart.context')}: ${ctxStr}`,
      `${t('pro.newInput')}: ${fmtNum(inTok)} · ${t('pro.cacheRead')}: ${fmtNum(cacheTok)} (${hit})`,
      `${t('pro.thinking')}: ${fmtNum(g.thinkingTokens)} · ${t('pro.response')}: ${fmtNum(g.responseTokens)}`,
      `TPS: ${fmtTps(g.tps)} · TTFT: ${fmtSec(g.ttftSec)} · ${t('chart.cost')}: ${fmtUsd(g.cost)}`,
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
        <span class="card-label">${esc(t('pro.recentTurns'))}</span>
        <span class="card-meta">${esc(t('pro.newestFirst', { n: list.length }))}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th class="num">${esc(t('chart.context'))}</th>
              <th class="num">Input / Cache</th>
              <th class="num">Out</th>
              <th class="num">TPS</th>
              <th class="num">TTFT</th>
              <th class="num">${esc(t('chart.cost'))}</th>
            </tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="7" class="empty-state">${esc(t('pro.noTurns'))}</td></tr>`}</tbody>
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
    return `<div class="empty-state">${esc(t('pro.noConvData'))}</div>`;
  }

  const c = data.conversation;
  const ctx = { ...EMPTY_CTX, ...(c.context || {}) };
  const speed = c.speed || {};
  const cache = c.cache || {};
  const tokens = c.tokens || {};
  const col = gaugeColor(ctx.pct);
  const pctWidth = clampPct(ctx.pct);
  const turnsWord = plEn(c.turns, 'tura', 'tury', 'tur', 'turn', 'turns');
  const compactBadge = ctx.compactionCount > 0 ? ` · ${ctx.compactionCount}× compact` : '';
  const durationBadge = c.durationSec !== null && c.durationSec !== undefined
    ? ` · ${fmtDuration(c.durationSec)}`
    : '';
  const estPrefix = ctx.compactedPending ? '~' : '';

  const parentBtnHtml = c.parentConversationId
    ? `<div><button type="button" class="back-btn" data-open-conv="${esc(c.parentConversationId)}">${esc(t('pro.backToRoot'))}</button></div>`
    : '';

  const cacheTip = [
    'Prompt Cache',
    t('pro.sessionAvg', { val: `${cache.sessionRatePct ?? 0}%` }),
    t('pro.lastTurn', { val: `${cache.lastRatePct ?? 0}%` }),
    `${t('chart.savings')}: ${fmtUsd(cache.savingsUsd)}`,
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
          <span class="card-meta">${c.turns ?? 0} ${esc(turnsWord)}${compactBadge}${durationBadge}</span>
          <button type="button" id="copyReportBtn" class="copy-btn" title="${esc(t('copy.title'))}">${esc(t('copy.btn'))}</button>
        </div>
      </div>

      <div class="ctx-hero">
        ${renderArcGauge({
          pct: ctx.pct,
          color: col,
          centerText: `${Math.round(ctx.pct)}%`,
          subText: t('pro.contextSub'),
          thresholds: true,
        })}
        <div class="ctx-details">
          <div class="bar-track">
            <div class="bar-fill" style="width:${pctWidth.toFixed(1)}%;background:${col}"></div>
            <span class="bar-tick hover-pt" style="left:72%" data-tip="${esc(t('pro.warnTickTip'))}"></span>
            <span class="bar-tick hover-pt" style="left:85%" data-tip="${esc(t('pro.critTickTip'))}"></span>
          </div>
          <div class="ctx-nums">
            <span>${estPrefix}${fmtNum(ctx.used)} / ${fmtNum(ctx.max)}</span>
            <span>${esc(t('pro.freeLabel'))} <b>${estPrefix}${fmtNum(ctx.remaining)}</b></span>
          </div>
          <div class="card-meta">${esc(t('pro.thresholdsNote'))}</div>
        </div>
      </div>

      ${renderContextAlert(ctx)}
      ${renderTokenStrip(tokens)}
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.kpiTps'))}</div>
        <div class="kpi-value t-info">${fmtTps(speed.lastTps)}</div>
        <div class="kpi-sub">${esc(t('pro.sessionAvgShort', { val: fmtTps(speed.avgTps) }))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.kpiTtft'))}</div>
        <div class="kpi-value">${fmtSec(speed.lastTtftSec)}</div>
        <div class="kpi-sub">${esc(t('pro.sessionAvgShort', { val: fmtSec(speed.avgTtftSec) }))}</div>
      </div>
      <div class="kpi hover-pt" data-tip="${esc(cacheTip)}">
        <div class="kpi-label">Prompt Cache</div>
        <div class="kpi-value t-ok">${cache.sessionRatePct ?? 0}%</div>
        <div class="kpi-sub">${esc(t('chart.savings'))}: ${fmtUsd(cache.savingsUsd)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.kpiCost'))}</div>
        <div class="kpi-value">${fmtUsd(c.costUsd)}</div>
        <div class="kpi-sub">${esc(t('pro.sumTok', { tok: fmtNum(tokens.total) }))}</div>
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
    return `<div class="empty-state">${esc(t('pro.noAnalytics'))}</div>`;
  }

  const totals = data.totals || {};
  const activeMetric = metric === 'cost' ? 'cost' : 'tokens';
  const rangeText = rangeLabel(data.range);
  const reqWord = plEn(totals.requests, 'zapytanie', 'zapytania', 'zapytań', 'request', 'requests');
  const models = Array.isArray(data.models) ? data.models : [];
  const modelsWord = plEn(models.length, 'model', 'modele', 'modeli', 'model', 'models');
  const convs = Array.isArray(data.recentConversations) ? data.recentConversations : [];

  const modelRows = models.map((m) => {
    const share = clampPct(m.sharePct);
    const tip = [
      m.model || 'Model',
      t('pro.costShare', { pct: share.toFixed(1) }),
      `${t('pro.requests')}: ${m.requests ?? 0} · ${t('chart.tokens')}: ${fmtNum(m.totalTokens)}`,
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
    const convTitle = conv.title ? localizeConvTitle(conv.title) : t('pro.chatFallback');
    const label = `${conv.isSubagent ? '↳ ' : ''}${convTitle}`;
    const tip = `${label}\n${t('pro.turns')}: ${conv.turns ?? 0}\n${t('chart.tokens')}: ${fmtNum(conv.totalTokens)}\n${t('pro.apiCost')}: ${fmtUsd(conv.totalCost)}`;
    return `
      <tr class="clickable hover-pt" data-open-conv="${esc(conv.id)}" data-tip="${esc(tip)}">
        <td class="title-cell" title="${esc(convTitle)}">${esc(label)}</td>
        <td class="num">${conv.turns ?? 0}</td>
        <td class="num">${fmtNum(conv.totalTokens)}</td>
        <td class="num">${fmtUsd(conv.totalCost)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.tokensRange', { range: rangeText }))}</div>
        <div class="kpi-value">${fmtNum(totals.totalTokens)}</div>
        <div class="kpi-sub">${totals.requests ?? 0} ${esc(reqWord)} · Out: ${fmtNum(totals.output)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.apiCostEq'))}</div>
        <div class="kpi-value">${fmtUsd(totals.costUsd)}</div>
        <div class="kpi-sub">Cache: <span class="t-ok">−${fmtUsd(totals.cacheSavingsUsd)}</span></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Cache Hit</div>
        <div class="kpi-value t-ok">${totals.cacheHitPct ?? 0}%</div>
        <div class="kpi-sub">${fmtNum(totals.cacheRead)} tok</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${esc(t('pro.avgSpeed'))}</div>
        <div class="kpi-value t-info">${fmtTps(totals.avgTps)}</div>
        <div class="kpi-sub">TTFT: ${fmtSec(totals.avgTtftSec)}</div>
      </div>
    </div>

    ${renderStackedBarChart(data.buckets || [], activeMetric)}

    <div class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('pro.modelBreakdown'))}</span>
        <span class="card-meta">${models.length} ${esc(modelsWord)}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th class="num">${esc(t('pro.thReq'))}</th>
              <th class="num">${esc(t('pro.thTokens'))}</th>
              <th class="num">Cache</th>
              <th class="num">TPS</th>
              <th class="num">TTFT</th>
              <th class="num">${esc(t('pro.thCostUsd'))}</th>
            </tr>
          </thead>
          <tbody>${modelRows || `<tr><td colspan="7" class="empty-state">${esc(t('basic.noData'))}</td></tr>`}</tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('pro.recentChats'))}</span>
        <span class="card-meta">${esc(t('pro.clickToOpen'))}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${esc(t('pro.thChat'))}</th>
              <th class="num">${esc(t('pro.turns'))}</th>
              <th class="num">${esc(t('pro.thTokens'))}</th>
              <th class="num">${esc(t('pro.thCostUsd'))}</th>
            </tr>
          </thead>
          <tbody>${convRows || `<tr><td colspan="4" class="empty-state">${esc(t('pro.noChats'))}</td></tr>`}</tbody>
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
    ? `<div class="alert-banner danger">${esc(t('pro.quotaErrPrefix', { err: quota.error }))}${groups.length ? esc(t('pro.quotaErrCached')) : '.'}</div>`
    : '';

  if (!groups.length) {
    return `${errorBanner}<div class="empty-state">${esc(quota?.error || t('pro.quotaNoData'))}</div>`;
  }

  const fetchedStamp = quota?.fetchedAt
    ? new Date(quota.fetchedAt).toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';
  const isCached = Boolean(quota?.error || quota?.fromCache);
  const cardMetaText = isCached
    ? (fetchedStamp ? `${t('pro.cacheWord')} · ${fetchedStamp}` : t('pro.cacheWord'))
    : (fetchedStamp ? `${t('pro.liveWord')} · ${fetchedStamp}` : t('pro.liveWord'));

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
        <span class="card-label">${esc(t('pro.quotaRulesTitle'))}</span>
      </div>
      <div class="card-meta">${esc(t('pro.quotaRulesDesc'))}</div>
    </div>
  `;

  return errorBanner + cards + rulesCard;
}
