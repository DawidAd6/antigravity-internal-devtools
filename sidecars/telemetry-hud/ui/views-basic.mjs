import { t, plEn, getLocaleTag } from './i18n.mjs';
import {
  rangeLabel,
  esc,
  fmtNum,
  fmtUsd,
  fmtDuration,
  fmtCountdownShort,
  fmtCountdownFull,
  gaugeColor,
  quotaColor,
  localizeBucketName,
  localizeGroupName,
  localizeGroupDesc,
  pickRelevantQuotaGroup,
  humanContextCopy,
  humanSpeedCopy,
  humanQuotaCopy,
  humanStatusCopy,
} from './formatters.mjs';

import {
  renderArcGauge,
  renderStackedBarChart,
  renderQuotaDonut,
  renderAgentTopology,
} from './charts.mjs';

function toneColor(tone) {
  if (tone === 'danger') return 'var(--danger)';
  if (tone === 'warn') return 'var(--warn)';
  if (tone === 'info') return 'var(--info)';
  return 'var(--ok)';
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function formatFetchMeta(fetchedAt, fromCache) {
  if (!fetchedAt) return t('basic.waitingRefresh');
  const time = new Date(fetchedAt).toLocaleTimeString(getLocaleTag(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return fromCache ? t('basic.cacheMeta', { time }) : t('basic.liveMeta', { time });
}

function friendlyModelName(raw) {
  const text = String(raw || '').trim();
  return text || t('basic.unknownModel');
}

function renderBackButton(parentId) {
  if (!parentId) return '';
  return `
    <button type="button" class="back-btn" data-open-conv="${esc(parentId)}">
      ${esc(t('basic.backToMain'))}
    </button>
  `;
}

function renderMiniQuotaCard(quota, modelName) {
  const groups = Array.isArray(quota?.data?.groups) ? quota.data.groups : [];
  const head = `
    <div class="card-head">
      <span class="card-label">${esc(t('basic.yourLimits'))}</span>
      <button type="button" class="back-btn" id="openQuotaTabBtn">${esc(t('basic.allLimits'))}</button>
    </div>
  `;

  if (quota?.error && !groups.length) {
    return `
      <section class="card">
        ${head}
        <div class="empty-state">${esc(t('basic.quotaErrShort'))}</div>
      </section>
    `;
  }

  const group = pickRelevantQuotaGroup(groups, modelName);
  if (!group) {
    return `
      <section class="card">
        ${head}
        <div class="empty-state">${esc(t('basic.quotaNoActive'))}</div>
      </section>
    `;
  }

  const buckets = Array.isArray(group.buckets) ? group.buckets : [];
  const groupTitle = localizeGroupName(group.displayName);

  const rows = buckets
    .map((b) => {
      const disabled = Boolean(b.disabled);
      const pct = disabled ? 0 : clampPct(b.remainingPct);
      const color = disabled ? 'var(--fg-muted, #94a3b8)' : quotaColor(pct);
      const label = localizeBucketName(b);
      const humanNote = disabled
        ? t('basic.limitDisabled')
        : humanQuotaCopy(pct, b.resetTime);
      const tip = [
        `${groupTitle} · ${label}`,
        disabled ? t('basic.statusDisabled') : t('basic.remainingPct', { pct: Math.round(pct) }),
        disabled ? '' : fmtCountdownFull(b.resetTime, pct),
      ].filter(Boolean).join('\n');

      return `
        <div class="hover-pt" data-tip="${esc(tip)}" style="display:grid;gap:6px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:600;">${esc(label)}</span>
            <span style="font-size:12px;font-weight:700;color:${color};">${disabled ? esc(t('basic.disabledWord')) : `${Math.round(pct)}%`}</span>
          </div>
          <div class="bar-track" aria-hidden="true">
            <div class="bar-fill" style="width:${disabled ? 0 : pct.toFixed(1)}%;background:${color};"></div>
          </div>
          <div style="font-size:11.5px;color:var(--fg-2, currentColor);opacity:.85;line-height:1.35;">${esc(humanNote)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="card">
      ${head}
      <div class="card-meta" style="margin-top:-2px;margin-bottom:10px;">${esc(groupTitle)}</div>
      <div style="display:grid;gap:12px;">
        ${rows || `<div class="empty-state">${esc(t('basic.noGroupLimits'))}</div>`}
      </div>
    </section>
  `;
}

function renderActiveTeamCard({ conv, tree, subagents, newIds, justFinishedIds }) {
  const rootRawStatus = tree.rootStatus || conv.status || 'idle';
  const rootStatus = humanStatusCopy(rootRawStatus);
  const runningHelpers = subagents.filter((s) => s.status === 'running').length;

  let pillTone = rootStatus.tone;
  let pillText = rootStatus.label;
  if (runningHelpers > 0) {
    pillTone = 'live';
    pillText = `${runningHelpers} ${plEn(runningHelpers, 'pomocnik pracuje', 'pomocnicy pracują', 'pomocników pracuje', 'helper working', 'helpers working')}`;
  }

  const rootCardMeta = [
    friendlyModelName(conv.model),
    Number.isFinite(Number(conv.durationSec)) && conv.durationSec > 0
      ? t('basic.timeChip', { dur: fmtDuration(conv.durationSec) })
      : '',
  ].filter(Boolean).join(' · ');

  const rootDot = pillTone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : '';

  if (subagents.length > 0) {
    const latestPool = subagents.filter((s) => s.status === 'running' || s.isLatestWave);
    const previewSource = latestPool.length > 0 ? latestPool : subagents;
    const previewSubs = [...previewSource]
      .sort((a, b) => (b.status === 'running' ? 1 : 0) - (a.status === 'running' ? 1 : 0))
      .slice(0, 3);

    const topologyHtml = renderAgentTopology({
      root: {
        id: conv.id,
        title: t('chart.mainAssistant'),
        model: conv.model,
        status: rootRawStatus,
        durationSec: tree.rootDurationSec ?? conv.durationSec,
        turns: conv.turns,
        tokenSharePct: tree.rootTokenSharePct,
        costSharePct: tree.rootCostSharePct,
      },
      subagents: previewSubs,
      newIds,
      justFinishedIds,
      mode: 'basic',
    });

    const helperLabel = `${subagents.length} ${plEn(subagents.length, 'pomocnik', 'pomocników', 'pomocników', 'helper', 'helpers')}`;
    const previewNote = subagents.length > previewSubs.length
      ? t('basic.previewWave', { shown: previewSubs.length, total: subagents.length })
      : helperLabel;

    return `
      <section class="card">
        <div class="card-head">
          <span class="card-label">${esc(t('basic.whoWorks'))}</span>
          <div class="card-actions">
            <span class="status-pill ${esc(pillTone)}">${rootDot}${esc(pillText)}</span>
            <button type="button" class="back-btn" id="openAgentsTabBtn">${esc(t('basic.openTeam', { n: subagents.length }))}</button>
          </div>
        </div>
        ${topologyHtml}
        <div class="card-note">
          ${esc(previewNote)} · ${esc(t('basic.clickCardNote'))}
        </div>
      </section>
    `;
  }

  return `
    <section class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('basic.whoWorks'))}</span>
        <span class="status-pill ${esc(rootStatus.tone)}">${rootStatus.tone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : ''}${esc(rootStatus.label)}</span>
      </div>
      <div class="topo-node ${rootRawStatus === 'running' ? 'is-running' : ''}" style="cursor:default;">
        <div class="topo-node-head">
          <strong>${esc(t('chart.mainAssistant'))}</strong>
          <span class="status-pill ${esc(rootStatus.tone)}">${rootStatus.tone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : ''}${esc(rootStatus.label)}</span>
        </div>
        <div class="topo-node-meta">${esc(rootCardMeta)}</div>
      </div>
      <div class="card-note">
        ${esc(t('basic.helpersIntro'))}
      </div>
    </section>
  `;
}

export function renderBasicContextView({ data, quota, liveDiff } = {}) {
  const c = data?.conversation;
  if (!c) {
    return `
      <section class="card">
        <div class="empty-state">${esc(t('basic.selectChatEmpty'))}</div>
      </section>
    `;
  }

  const ctx = c.context || {};
  const pct = clampPct(ctx.pct);
  const hCtx = humanContextCopy(ctx);
  const hSpeed = humanSpeedCopy(c.speed);
  const tree = c.agentTree || {};
  const subagents = Array.isArray(tree.subagents) ? tree.subagents : [];
  const newIds = liveDiff?.newIds instanceof Set ? liveDiff.newIds : new Set();
  const justFinishedIds = liveDiff?.justFinishedIds instanceof Set ? liveDiff.justFinishedIds : new Set();

  const turns = Math.max(0, Number(c.turns) || 0);
  const savingsUsd = Math.max(0, Number(c.cache?.savingsUsd) || 0);
  const compactionCount = Math.max(0, Number(ctx.compactionCount) || 0);
  const gaugeCol = gaugeColor(pct);
  const ctxToneCol = toneColor(hCtx.tone);
  const speedToneCol = toneColor(hSpeed.tone);

  const heroTip = [
    t('basic.heroTipTitle'),
    t('basic.usedSpace', { pct: Math.round(pct) }),
    hCtx.pagesLabel ? t('basic.volume', { pages: hCtx.pagesLabel }) : '',
    t('basic.heroTipNote'),
  ].filter(Boolean).join('\n');

  const compactBanner = ctx.compactedPending
    ? `<div class="alert-banner ok">${esc(t('basic.compactDoneBanner'))}</div>`
    : pct >= 72
      ? `<div class="alert-banner ${pct >= 85 ? 'danger' : ''}">${t('basic.compactWarnBanner')}</div>`
      : '';

  const speedTip = [
    t('basic.speedTipTitle'),
    hSpeed.label,
    hSpeed.detail,
  ].filter(Boolean).join('\n');

  const valueTip = [
    t('basic.valueTipTitle'),
    t('basic.thisChat', { cost: fmtUsd(c.costUsd) }),
    savingsUsd > 0 ? t('basic.savedByCache', { val: fmtUsd(savingsUsd) }) : '',
    t('basic.valueTipNote'),
  ].filter(Boolean).join('\n');

  const turnsTip = [
    t('basic.turnsTipTitle'),
    `${turns} ${plEn(turns, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'reply', 'replies')}`,
    c.durationSec > 0 ? t('basic.totalTime', { dur: fmtDuration(c.durationSec) }) : '',
  ].filter(Boolean).join('\n');

  const metaChips = [
    hCtx.pagesLabel
      ? `<span class="meta-chip hover-pt" data-tip="${esc(t('basic.pagesChipTip'))}">${esc(hCtx.pagesLabel)}</span>`
      : '',
    `<span class="meta-chip">${turns} ${esc(plEn(turns, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'reply', 'replies'))}</span>`,
    compactionCount > 0
      ? `<span class="meta-chip hover-pt" data-tip="${esc(t('basic.refreshedChipTip'))}">${esc(t('basic.refreshedChip', { n: compactionCount }))}</span>`
      : '',
    Number.isFinite(Number(c.durationSec)) && c.durationSec > 0
      ? `<span class="meta-chip">${esc(t('basic.timeChip', { dur: fmtDuration(c.durationSec) }))}</span>`
      : '',
  ].filter(Boolean).join('');

  return `
    ${renderBackButton(c.parentConversationId)}

    <section class="card hero-card">
      <div class="card-head">
        <span class="card-label">${esc(t('basic.chatHealth'))}</span>
        <span class="card-meta">${esc(friendlyModelName(c.model))}</span>
      </div>

      <div class="activity-hero-row">
        <div class="hover-pt" data-tip="${esc(heroTip)}">
          ${renderArcGauge({
            pct,
            color: gaugeCol,
            centerText: `${Math.round(pct)}%`,
            subText: t('basic.memory'),
            thresholds: false,
          })}
        </div>

        <div class="human-hero">
          <div class="meta-chip" style="width:fit-content;border-color:${ctxToneCol};color:${ctxToneCol};">
            <span class="live-dot-sm" style="background:${ctxToneCol};animation:none;" aria-hidden="true"></span>
            ${esc(hCtx.badge)}
          </div>
          <div class="human-headline">${esc(hCtx.headline)}</div>
          <div class="human-advice">${esc(hCtx.advice)}</div>
          <div class="human-meta-chips">${metaChips}</div>
        </div>
      </div>

      ${compactBanner}
    </section>

    ${renderActiveTeamCard({ conv: c, tree, subagents, newIds, justFinishedIds })}

    <div class="kpi-grid cols-3">
      <div class="card kpi hover-pt" data-tip="${esc(speedTip)}">
        <div class="kpi-label">${esc(t('basic.kpiSpeed'))}</div>
        <div class="kpi-value" style="color:${speedToneCol};">${esc(hSpeed.label)}</div>
        <div class="kpi-sub">${esc(hSpeed.detail)}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc(valueTip)}">
        <div class="kpi-label">${esc(t('basic.kpiValue'))}</div>
        <div class="kpi-value">${esc(fmtUsd(c.costUsd))}</div>
        <div class="kpi-sub">${savingsUsd > 0 ? esc(t('basic.savedByCache', { val: fmtUsd(savingsUsd) })) : esc(t('basic.kpiValueSub'))}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc(turnsTip)}">
        <div class="kpi-label">${esc(t('basic.kpiTurns'))}</div>
        <div class="kpi-value">${esc(String(turns))}</div>
        <div class="kpi-sub">${esc(plEn(turns, 'odpowiedź asystenta', 'odpowiedzi asystenta', 'odpowiedzi asystenta', 'assistant reply', 'assistant replies'))}</div>
      </div>
    </div>

    ${renderMiniQuotaCard(quota, c.model)}
  `;
}

export function renderBasicAnalyticsView({ data } = {}) {
  if (!data || !data.totals) {
    return `
      <section class="card">
        <div class="empty-state">${esc(t('basic.noActivityData'))}</div>
      </section>
    `;
  }

  const totals = data.totals;
  const buckets = Array.isArray(data.buckets) ? data.buckets : [];
  const models = Array.isArray(data.models) ? data.models : [];
  const topModel = models[0] || null;
  const rangeText = rangeLabel(data.range);
  const savingsUsd = Math.max(0, Number(totals.cacheSavingsUsd) || 0);
  const requests = Math.max(0, Number(totals.requests) || 0);
  const hasActivity = buckets.some((b) => (Number(b.cost) || 0) > 0 || (Number(b.requests) || 0) > 0);

  const modelsHtml = models.length
    ? models
        .map((m) => {
          const share = clampPct(m.sharePct);
          const count = Math.max(0, Number(m.requests) || 0);
          const modelName = friendlyModelName(m.model);
          const tip = [
            modelName,
            `${t('basic.responses')}: ${count}`,
            `${t('chart.share')}: ${Math.round(share)}%`,
            `${t('basic.kpiValue')}: ${fmtUsd(m.costUsd)}`,
          ].join('\n');

          return `
            <div class="hover-pt" data-tip="${esc(tip)}" style="display:grid;gap:6px;padding:8px 0;border-bottom:1px solid var(--line, color-mix(in srgb, currentColor 10%, transparent));">
              <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;">
                <span class="model-cell" style="font-weight:600;font-size:13px;">${esc(modelName)}</span>
                <span style="font-size:12.5px;font-weight:700;">${esc(fmtUsd(m.costUsd))}</span>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                <div class="bar-track" style="flex:1;" aria-hidden="true">
                  <div class="bar-fill" style="width:${share.toFixed(1)}%;background:var(--brand-accent);"></div>
                </div>
                <span style="font-size:11.5px;color:var(--fg-muted, currentColor);white-space:nowrap;">
                  ${esc(fmtNum(count))} ${esc(plEn(count, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'reply', 'replies'))}
                </span>
              </div>
            </div>
          `;
        })
        .join('')
    : `<div class="empty-state">${esc(t('basic.noModelsUsed'))}</div>`;

  return `
    <div class="kpi-grid cols-3">
      <div class="card kpi">
        <div class="kpi-label">${esc(t('basic.responses'))}</div>
        <div class="kpi-value">${esc(fmtNum(requests))}</div>
        <div class="kpi-sub">${rangeText ? esc(t('basic.period', { range: rangeText })) : esc(t('basic.overall'))}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc(t('basic.valuePeriodTip'))}">
        <div class="kpi-label">${esc(t('basic.kpiValue'))}</div>
        <div class="kpi-value">${esc(fmtUsd(totals.costUsd))}</div>
        <div class="kpi-sub">${savingsUsd > 0 ? esc(t('basic.savedByCache', { val: fmtUsd(savingsUsd) })) : esc(t('basic.kpiValueSub'))}</div>
      </div>

      <div class="card kpi">
        <div class="kpi-label">${esc(t('basic.favModel'))}</div>
        <div class="kpi-value" style="font-size:15px;">${esc(topModel ? friendlyModelName(topModel.model) : '—')}</div>
        <div class="kpi-sub">${topModel && requests > 0 ? esc(t('basic.pctAllResponses', { pct: Math.round((Number(topModel.requests || 0) / requests) * 100) })) : esc(t('basic.noData'))}</div>
      </div>
    </div>

    <section class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('basic.assistantActivity'))}</span>
        <span class="card-meta">${esc(rangeText)}</span>
      </div>
      ${
        hasActivity
          ? `
            ${renderStackedBarChart(buckets, 'cost')}
            <div class="card-note">
              ${esc(t('basic.barNote'))}
            </div>
          `
          : `<div class="empty-state">${esc(t('basic.noPeriodActivity'))}</div>`
      }
    </section>

    <section class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('basic.topModels'))}</span>
        <span class="card-meta">${models.length} ${esc(plEn(models.length, 'model', 'modele', 'modeli', 'model', 'models'))}</span>
      </div>
      <div>${modelsHtml}</div>
    </section>
  `;
}

export function renderBasicQuotaView({ quota } = {}) {
  if (!quota) {
    return `
      <section class="card">
        <div class="empty-state">${esc(t('basic.loadingLimits'))}</div>
      </section>
    `;
  }

  const groups = Array.isArray(quota?.data?.groups) ? quota.data.groups : [];
  const fetchMeta = formatFetchMeta(quota.fetchedAt, quota.fromCache);

  const errorBanner = quota.error
    ? `<div class="alert-banner danger">${esc(t('basic.limitsRefreshErr', { err: quota.error }))}</div>`
    : '';

  if (!groups.length) {
    return `
      ${errorBanner}
      <section class="card">
        <div class="card-head">
          <span class="card-label">${esc(t('basic.yourLimits'))}</span>
          <span class="card-meta">${esc(fetchMeta)}</span>
        </div>
        <div class="empty-state">${esc(t('basic.noAccountLimits'))}</div>
      </section>
    `;
  }

  const groupCards = groups
    .map((group) => {
      const groupName = localizeGroupName(group.displayName);
      const groupDesc = localizeGroupDesc(group.description);
      const buckets = Array.isArray(group.buckets) ? group.buckets : [];

      const donutsHtml = buckets
        .map((b) => {
          const disabled = Boolean(b.disabled);
          const pct = disabled ? 0 : clampPct(b.remainingPct);
          const color = disabled ? 'var(--fg-muted, #94a3b8)' : quotaColor(pct);
          const title = localizeBucketName(b);
          const subtitle = disabled ? t('basic.disabledWord') : fmtCountdownShort(b.resetTime, pct);
          const humanNote = disabled
            ? t('basic.limitDisabled')
            : humanQuotaCopy(pct, b.resetTime);
          const resetFull = disabled ? t('basic.noActiveReset') : fmtCountdownFull(b.resetTime, pct);

          const tip = [
            `${groupName} · ${title}`,
            disabled ? t('basic.statusDisabled') : t('basic.remainingPct', { pct: Math.round(pct) }),
            resetFull,
          ].join('\n');

          return `
            <div class="quota-donut-card hover-pt" data-tip="${esc(tip)}">
              ${renderQuotaDonut({
                remainingPct: b.remainingPct,
                color,
                title,
                subtitle,
                disabled,
              })}
              <div style="font-size:12.5px;font-weight:600;text-align:center;line-height:1.35;">${esc(humanNote)}</div>
              <div class="card-meta" style="text-align:center;">${esc(resetFull)}</div>
            </div>
          `;
        })
        .join('');

      return `
        <section class="card">
          <div class="card-head">
            <span class="card-label">${esc(groupName)}</span>
            <span class="card-meta">${esc(fetchMeta)}</span>
          </div>
          ${groupDesc ? `<div class="card-meta" style="margin-top:-2px;margin-bottom:12px;">${esc(groupDesc)}</div>` : ''}
          <div class="quota-donuts-grid">
            ${donutsHtml || `<div class="empty-state">${esc(t('basic.noGroupLimits'))}</div>`}
          </div>
        </section>
      `;
    })
    .join('');

  return `
    ${errorBanner}
    ${groupCards}
    <section class="card">
      <div class="card-head">
        <span class="card-label">${esc(t('basic.howLimitsWork'))}</span>
      </div>
      <div style="font-size:12.5px;color:var(--fg-2, currentColor);line-height:1.5;">
        ${esc(t('basic.howLimitsText'))}
      </div>
    </section>
  `;
}
