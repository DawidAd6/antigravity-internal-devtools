// Dedicated Subagents Panel view renderer (Basic & Pro) for Internal DevTools v2.3.
// Zero-dependency ES module returning escaped HTML strings; event binding lives in controller.mjs.

import {
  plEn,
  t,
} from './i18n.mjs';

import {
  agentTypeMeta,
  esc,
  fmtDuration,
  fmtNum,
  fmtTps,
  fmtUsd,
  formatSubagentActivity,
  humanStatusCopy,
  localizeConvTitle,
} from './formatters.mjs';

import {
  renderAgentTimelineGantt,
  renderAgentTopology,
} from './charts.mjs';

function toIdSet(value) {
  if (value instanceof Set) return value;
  if (Array.isArray(value)) return new Set(value);
  return new Set();
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function statusPillHtml(status, isPro) {
  if (isPro) {
    if (status === 'running') {
      return '<span class="status-pill live"><span class="live-dot-sm" aria-hidden="true"></span>LIVE</span>';
    }
    if (status === 'killed' || status === 'done') {
      return '<span class="status-pill done">DONE</span>';
    }
    return '<span class="status-pill idle">IDLE</span>';
  }
  const st = humanStatusCopy(status);
  const dot = st.tone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : '';
  return `<span class="status-pill ${esc(st.tone)}">${dot}${esc(st.label)}</span>`;
}

function filterSubagents(subagents, filter) {
  if (filter === 'active') {
    return subagents.filter((s) => s.status === 'running');
  }
  if (filter === 'latest') {
    const wave = subagents.filter((s) => s.status === 'running' || s.isLatestWave);
    return wave.length > 0 ? wave : subagents;
  }
  return subagents;
}

function sortSubagentsForDisplay(list) {
  return [...list].sort((a, b) => {
    const runDiff = (b.status === 'running' ? 1 : 0) - (a.status === 'running' ? 1 : 0);
    if (runDiff !== 0) return runDiff;
    const waveDiff = (Number(b.waveId) || 0) - (Number(a.waveId) || 0);
    if (waveDiff !== 0) return waveDiff;
    const tA = a.createdTime ? Date.parse(a.createdTime) : 0;
    const tB = b.createdTime ? Date.parse(b.createdTime) : 0;
    return (Number.isFinite(tB) ? tB : 0) - (Number.isFinite(tA) ? tA : 0);
  });
}

function pickTopologySubagents(subagents, displayed, filter) {
  if (filter !== 'all') return displayed;
  const wave = subagents.filter((s) => s.status === 'running' || s.isLatestWave);
  return wave.length > 0 ? wave : displayed;
}

function renderSummaryHero({ subagents, tree, isPro, activeFilter, activeCount }) {
  const waveCount = Math.max(
    1,
    Number(tree.waveCount) || new Set(subagents.map((s) => Number(s.waveId) || 1)).size,
  );
  const subTokensSum = subagents.reduce((acc, s) => acc + (Number(s.totalTokens) || 0), 0);
  const subCostSum = subagents.reduce((acc, s) => acc + (Number(s.costUsd) || 0), 0);
  const totalTokensAll = Number(tree.totalTokensWithSubagents) || 0;
  const totalCostAll = Number(tree.totalCostWithSubagents) || 0;

  const subTokenShare = totalTokensAll > 0 ? Math.round((subTokensSum / totalTokensAll) * 100) : 0;
  const subCostShare = totalCostAll > 0 ? Math.round((subCostSum / totalCostAll) * 100) : 0;

  const liveTone = activeCount > 0 ? 'live' : 'done';
  const liveDot = activeCount > 0 ? '<span class="live-dot-sm" aria-hidden="true"></span>' : '';
  const liveText = activeCount > 0
    ? t('agents.liveCount', { n: activeCount })
    : t('agents.allReady');

  const title = isPro ? t('agents.panelPro') : t('agents.panelBasic');
  const totalLabel = isPro ? t('agents.subsLabel') : t('agents.helpersLabel');
  const totalSub = `${waveCount} ${plEn(waveCount, 'fala', 'fale', 'fal', 'wave', 'waves')}`;
  const activeLabel = t('agents.activeNow');
  const activeSub = activeCount > 0 ? t('agents.parallelWork') : t('agents.allFinished');

  const thirdStat = isPro
    ? `
      <div class="agents-summary-stat hover-pt" data-tip="${esc(t('agents.teamUsageTip', { tok: fmtNum(subTokensSum), tokShare: subTokenShare, cost: fmtUsd(subCostSum), costShare: subCostShare }))}">
        <span>${esc(t('agents.teamUsage'))}</span>
        <strong class="mono">${esc(fmtNum(subTokensSum))}</strong>
        <small>${esc(fmtUsd(subCostSum))} · ${subTokenShare}%</small>
      </div>
    `
    : `
      <div class="agents-summary-stat hover-pt" data-tip="${esc(t('agents.estValueTip', { share: subCostShare || subTokenShare }))}">
        <span>${esc(t('agents.estValueShort'))}</span>
        <strong>${esc(fmtUsd(subCostSum))}</strong>
        <small>${esc(t('agents.shareInline', { pct: subCostShare || subTokenShare }))}</small>
      </div>
    `;

  const fLatest = activeFilter === 'latest';
  const fActive = activeFilter === 'active';
  const fAll = activeFilter === 'all';

  return `
    <section class="card hero-card${isPro ? ' pro' : ''}">
      <div class="card-head">
        <span class="card-label">${esc(title)}</span>
        <span class="status-pill ${esc(liveTone)}">${liveDot}${esc(liveText)}</span>
      </div>

      <div class="agents-summary-strip">
        <div class="agents-summary-stat">
          <span>${esc(totalLabel)}</span>
          <strong>${subagents.length}</strong>
          <small>${esc(totalSub)}</small>
        </div>
        <div class="agents-summary-stat">
          <span>${esc(activeLabel)}</span>
          <strong style="color:${activeCount > 0 ? 'var(--brand-accent)' : 'var(--ok)'}">${activeCount}</strong>
          <small>${esc(activeSub)}</small>
        </div>
        ${thirdStat}
      </div>

      <div class="filter-bar">
        <div class="seg-group" id="agentFilterGroup" role="group" aria-label="${esc(t('agents.filterAria'))}">
          <button type="button" class="seg${fLatest ? ' active' : ''}" data-agent-filter="latest" aria-pressed="${fLatest}">${esc(t('agents.filterLatest'))}</button>
          <button type="button" class="seg${fActive ? ' active' : ''}" data-agent-filter="active" aria-pressed="${fActive}">${esc(t('agents.filterActive', { n: activeCount }))}</button>
          <button type="button" class="seg${fAll ? ' active' : ''}" data-agent-filter="all" aria-pressed="${fAll}">${esc(t('agents.filterAll', { n: subagents.length }))}</button>
        </div>
      </div>
    </section>
  `;
}

function renderSubagentCard(s, { isPro, newSet, doneSet }) {
  const status = s.status || 'idle';
  const meta = agentTypeMeta(s.agentType);
  const classes = ['agent-card', 'hover-pt'];
  if (status === 'running') classes.push('is-running');
  if (newSet.has(s.id)) classes.push('is-new');
  if (doneSet.has(s.id)) classes.push('is-just-done');

  const roleTitle = localizeConvTitle(s.title) || (isPro ? t('agents.subFallback') : t('agents.helperFallback'));
  const sharePct = isPro
    ? clampPct(s.tokenSharePct ?? s.costSharePct ?? 0)
    : clampPct(s.costSharePct || s.tokenSharePct || 0);
  const barColor = status === 'running'
    ? 'var(--brand-accent)'
    : status === 'killed' || status === 'done'
      ? 'var(--ok)'
      : meta.color;

  const badgeStyle = `color:${meta.color};border-color:color-mix(in srgb, ${meta.color} 38%, transparent);background:color-mix(in srgb, ${meta.color} 11%, transparent);`;
  const dotColor = status === 'running' ? 'var(--brand-accent)' : status === 'killed' || status === 'done' ? 'var(--ok)' : 'var(--fg-muted)';

  const taskHtml = s.taskSummary
    ? `<div class="agent-task hover-pt" data-tip="${esc(s.taskSummary)}">${esc(s.taskSummary)}</div>`
    : '';

  const formattedActivity = formatSubagentActivity(s);
  const activityText = formattedActivity || (status === 'running' ? t('agents.workingTask') : t('agents.readyForMore'));
  const activityDot = status === 'running'
    ? '<span class="live-dot-sm" aria-hidden="true"></span>'
    : `<span class="live-dot-sm" style="background:${dotColor};animation:none;" aria-hidden="true"></span>`;
  const activityHtml = `
    <div class="agent-activity">
      ${activityDot}
      <span>${esc(activityText)}</span>
    </div>
  `;

  let metricsHtml = '';
  let cardTip = '';

  if (isPro) {
    const turns = Math.max(0, Number(s.turns) || 0);
    const tools = Math.max(0, Number(s.toolCallsCount) || 0);
    metricsHtml = `
      <span class="agent-metric-chip">${esc(s.model || '—')}</span>
      <span class="agent-metric-chip mono">${turns} ${esc(plEn(turns, 'tura', 'tury', 'tur', 'turn', 'turns'))} · ${tools} ${esc(t('agents.toolsShort'))}</span>
      <span class="agent-metric-chip mono">${esc(fmtNum(s.totalTokens))} (${Math.round(clampPct(s.tokenSharePct))}%)</span>
      <span class="agent-metric-chip mono t-ok">Cache ${Math.round(clampPct(s.cacheRatePct))}%</span>
      <span class="agent-metric-chip mono">${esc(fmtUsd(s.costUsd))}</span>
    `;
    cardTip = [
      roleTitle,
      `${t('chart.type')}: ${meta.label} · ${t('chart.model')}: ${s.model || '—'}`,
      `${t('chart.status')}: ${status === 'running' ? 'LIVE' : status === 'killed' ? 'STOP' : 'DONE'} · ${t('chart.duration')}: ${fmtDuration(s.durationSec)}`,
      `${t('pro.turns')}: ${turns} · ${t('agents.toolsFull')}: ${tools}`,
      `${t('chart.tokens')}: ${fmtNum(s.totalTokens)} (${s.tokenSharePct ?? 0}%) · ${t('chart.cache')}: ${s.cacheRatePct ?? 0}%`,
      `TPS: ${fmtTps(s.avgTps)} · ${t('chart.cost')}: ${fmtUsd(s.costUsd)} (${s.costSharePct ?? 0}%)`,
      s.taskSummary ? `${t('agents.task')}: ${s.taskSummary}` : '',
      t('agents.clickOpenSession'),
    ].filter(Boolean).join('\n');
  } else {
    metricsHtml = `
      <span class="agent-metric-chip">${esc(t('chart.duration'))}: ${esc(fmtDuration(s.durationSec))}</span>
      <span class="agent-metric-chip">${esc(t('agents.shareInline', { pct: Math.round(sharePct) }))}</span>
      <span class="agent-metric-chip" style="margin-left:auto;color:var(--brand-accent);border-color:color-mix(in srgb, var(--brand-accent) 30%, transparent);">${esc(t('agents.previewLink'))}</span>
    `;
    cardTip = [
      roleTitle,
      `${t('chart.status')}: ${humanStatusCopy(status).label}`,
      `${t('chart.workTime')}: ${fmtDuration(s.durationSec)} · ${t('agents.shareInline', { pct: Math.round(sharePct) })}`,
      formattedActivity ? `${t('agents.lastStep')}: ${formattedActivity}` : '',
      t('agents.clickInspectWork'),
    ].filter(Boolean).join('\n');
  }

  return `
    <div class="${classes.join(' ')}" data-open-conv="${esc(s.id)}" data-tip="${esc(cardTip)}" data-tip-color="${esc(meta.color)}" role="button" tabindex="0">
      <div class="agent-card-head">
        <span class="agent-type-badge" style="${badgeStyle}" title="${esc(meta.label)}">
          ${meta.iconSvg}
          <span>${esc(meta.shortLabel)}</span>
        </span>
        <span class="agent-card-title">${esc(roleTitle)}</span>
        ${statusPillHtml(status, isPro)}
      </div>
      ${taskHtml}
      ${activityHtml}
      <div class="agent-metrics-row">
        ${metricsHtml}
      </div>
      <div class="topo-node-bar">
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.max(4, Math.round(sharePct))}%;background:${barColor};"></div>
        </div>
      </div>
    </div>
  `;
}

function renderComparisonTable(displayed) {
  if (displayed.length < 2) return '';

  const rows = displayed.map((s) => {
    const roleTitle = localizeConvTitle(s.title) || t('agents.subFallback');
    const dot = s.status === 'running'
      ? `<span class="live-dot-sm" aria-label="${esc(t('agents.workingAria'))}"></span> `
      : '';
    const tip = [
      roleTitle,
      `${t('chart.model')}: ${s.model || '—'}`,
      `${t('chart.status')}: ${s.status === 'running' ? 'LIVE' : s.status === 'killed' ? 'STOP' : 'IDLE'} · ${t('chart.duration')}: ${fmtDuration(s.durationSec)}`,
      `Input: ${fmtNum(s.inputUncached)} · Cache: ${fmtNum(s.cacheRead)} · Out: ${fmtNum(s.output)}`,
      `${t('agents.cacheSavings')}: ${fmtUsd(s.cacheSavingsUsd)}`,
    ].join('\n');

    return `
      <tr class="clickable hover-pt" data-open-conv="${esc(s.id)}" data-tip="${esc(tip)}">
        <td class="model-cell">${dot}${esc(roleTitle)}</td>
        <td class="model-cell">${esc(s.model || '—')}</td>
        <td class="num">${s.turns ?? 0}</td>
        <td class="num">${s.toolCallsCount ?? 0}</td>
        <td class="num">${fmtNum(s.totalTokens)} (${s.tokenSharePct ?? 0}%)</td>
        <td class="num t-ok">${s.cacheRatePct ?? 0}%</td>
        <td class="num t-info">${fmtTps(s.avgTps)}</td>
        <td class="num">${fmtUsd(s.costUsd)}</td>
      </tr>
    `;
  }).join('');

  return `
    <section class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('agents.compareTitle'))}</span>
        <span class="card-meta">${displayed.length} ${esc(plEn(displayed.length, 'wpis', 'wpisy', 'wpisów', 'entry', 'entries'))} · ${esc(t('agents.clickRow'))}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${esc(t('agents.thRole'))}</th>
              <th>${esc(t('chart.model'))}</th>
              <th class="num">${esc(t('pro.turns'))}</th>
              <th class="num">${esc(t('agents.thTools'))}</th>
              <th class="num">${esc(t('chart.tokens'))}</th>
              <th class="num">${esc(t('chart.cache'))}</th>
              <th class="num">TPS</th>
              <th class="num">${esc(t('chart.cost'))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

/**
 * Render the dedicated Subagents Panel view (Tab 2).
 * @param {{ data?: object, mode?: 'basic'|'advanced', filter?: 'latest'|'active'|'all', liveDiff?: object }} params
 * @returns {string}
 */
export function renderAgentsView({ data, mode = 'basic', filter = 'latest', liveDiff } = {}) {
  const isPro = mode === 'advanced';
  const activeFilter = filter === 'active' || filter === 'all' ? filter : 'latest';
  const conv = data?.conversation;

  if (!conv) {
    return `
      <section class="card">
        <div class="empty-state">${esc(t(isPro ? 'agents.selectChatEmptyPro' : 'agents.selectChatEmptyBasic'))}</div>
      </section>
    `;
  }

  const tree = conv.agentTree || {};
  const subagents = Array.isArray(tree.subagents) ? tree.subagents : [];

  if (subagents.length === 0) {
    return `
      <section class="card">
        <div class="card-head">
          <span class="card-label">${esc(t(isPro ? 'agents.panelPro' : 'agents.panelBasic'))}</span>
          <span class="status-pill idle">${esc(t('agents.noneActive'))}</span>
        </div>
        <div class="empty-state">
          ${esc(t(isPro ? 'agents.emptyPro' : 'agents.emptyBasic'))}
        </div>
      </section>
    `;
  }

  const newSet = toIdSet(liveDiff?.newIds);
  const doneSet = toIdSet(liveDiff?.justFinishedIds);
  const activeCount = Number.isFinite(Number(tree.activeCount))
    ? Number(tree.activeCount)
    : subagents.filter((s) => s.status === 'running').length;

  const filtered = filterSubagents(subagents, activeFilter);
  const displayed = sortSubagentsForDisplay(filtered);
  const topoList = sortSubagentsForDisplay(pickTopologySubagents(subagents, displayed, activeFilter));

  const rootNode = {
    id: conv.id,
    title: isPro ? (localizeConvTitle(conv.title) || t('chart.mainAgent')) : t('chart.mainAssistant'),
    model: conv.model,
    status: tree.rootStatus || conv.status || 'idle',
    durationSec: tree.rootDurationSec ?? conv.durationSec ?? null,
    turns: conv.turns ?? 0,
    totalTokens: conv.tokens?.total ?? 0,
    costUsd: conv.costUsd ?? 0,
    tokenSharePct: tree.rootTokenSharePct ?? 100,
    costSharePct: tree.rootCostSharePct ?? 100,
  };

  const summaryHtml = renderSummaryHero({
    subagents,
    tree,
    isPro,
    activeFilter,
    activeCount,
  });

  if (activeFilter === 'active' && displayed.length === 0) {
    return `
      ${summaryHtml}
      <section class="card">
        <div class="empty-state">${esc(t('agents.noneRunningNow'))}</div>
      </section>
    `;
  }

  const topologyCardHtml = displayed.length > 0
    ? `
      <section class="card">
        <div class="card-head">
          <span class="card-label">${esc(t(isPro ? 'agents.waveTopology' : 'agents.howSplit'))}</span>
          <span class="card-meta">${topoList.length} ${esc(isPro ? plEn(topoList.length, 'podagent', 'podagentów', 'podagentów', 'subagent', 'subagents') : plEn(topoList.length, 'pomocnik', 'pomocników', 'pomocników', 'helper', 'helpers'))}</span>
        </div>
        ${renderAgentTopology({
          root: rootNode,
          subagents: topoList,
          newIds: newSet,
          justFinishedIds: doneSet,
          mode,
        })}
      </section>
    `
    : '';

  const hasTimestamps = displayed.some((s) => Boolean(s.createdTime));
  const ganttCardHtml = isPro && displayed.length > 0 && hasTimestamps
    ? `
      <section class="card">
        <div class="card-head">
          <span class="card-label">${esc(t('agents.ganttTitle'))}</span>
          <span class="card-meta">${esc(t('agents.ganttSub'))}</span>
        </div>
        ${renderAgentTimelineGantt(displayed)}
      </section>
    `
    : '';

  const cardsGridHtml = `
    <section class="agents-card-grid">
      ${displayed.map((s) => renderSubagentCard(s, { isPro, newSet, doneSet })).join('')}
    </section>
  `;

  const compareTableHtml = isPro ? renderComparisonTable(displayed) : '';

  return [
    summaryHtml,
    topologyCardHtml,
    ganttCardHtml,
    cardsGridHtml,
    compareTableHtml,
  ].filter(Boolean).join('\n');
}
