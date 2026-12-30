import {
  RANGE_LABELS,
  pl,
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
  if (!fetchedAt) return 'Oczekiwanie na odświeżenie';
  const time = new Date(fetchedAt).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return fromCache ? `Bufor · ${time}` : `Na żywo · ${time}`;
}

function friendlyModelName(raw) {
  const text = String(raw || '').trim();
  return text || 'Nieznany model';
}

function renderBackButton(parentId) {
  if (!parentId) return '';
  return `
    <button type="button" class="back-btn" data-open-conv="${esc(parentId)}">
      ← Wróć do głównej rozmowy
    </button>
  `;
}

function renderMiniQuotaCard(quota, modelName) {
  const groups = Array.isArray(quota?.data?.groups) ? quota.data.groups : [];
  const head = `
    <div class="card-head">
      <span class="card-label">Twoje limity</span>
      <button type="button" class="back-btn" id="openQuotaTabBtn">Wszystkie limity →</button>
    </div>
  `;

  if (quota?.error && !groups.length) {
    return `
      <section class="card">
        ${head}
        <div class="empty-state">Nie udało się teraz sprawdzić limitów. Otwórz zakładkę „Limity”, aby spróbować ponownie.</div>
      </section>
    `;
  }

  const group = pickRelevantQuotaGroup(groups, modelName);
  if (!group) {
    return `
      <section class="card">
        ${head}
        <div class="empty-state">Brak danych o limitach dla aktywnego asystenta.</div>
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
        ? 'Ten limit jest obecnie wyłączony.'
        : humanQuotaCopy(pct, b.resetTime);
      const tip = [
        `${groupTitle} · ${label}`,
        disabled ? 'Status: wyłączony' : `Pozostało: ${Math.round(pct)}%`,
        disabled ? '' : fmtCountdownFull(b.resetTime, pct),
      ].filter(Boolean).join('\n');

      return `
        <div class="hover-pt" data-tip="${esc(tip)}" style="display:grid;gap:6px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:600;">${esc(label)}</span>
            <span style="font-size:12px;font-weight:700;color:${color};">${disabled ? 'Wyłączony' : `${Math.round(pct)}%`}</span>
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
        ${rows || '<div class="empty-state">Brak aktywnych limitów w tej grupie.</div>'}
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
    pillText = `${runningHelpers} ${pl(runningHelpers, 'pomocnik pracuje', 'pomocnicy pracują', 'pomocników pracuje')}`;
  }

  const rootCardMeta = [
    friendlyModelName(conv.model),
    Number.isFinite(Number(conv.durationSec)) && conv.durationSec > 0
      ? `czas: ${fmtDuration(conv.durationSec)}`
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
        title: 'Główny asystent',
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

    const helperLabel = `${subagents.length} ${pl(subagents.length, 'pomocnik', 'pomocników', 'pomocników')}`;
    const previewNote = subagents.length > previewSubs.length
      ? `Podgląd najnowszej fali (${previewSubs.length} z ${subagents.length})`
      : helperLabel;

    return `
      <section class="card">
        <div class="card-head">
          <span class="card-label">Kto teraz pracuje</span>
          <div class="card-actions">
            <span class="status-pill ${esc(pillTone)}">${rootDot}${esc(pillText)}</span>
            <button type="button" class="back-btn" id="openAgentsTabBtn">Otwórz zespół (${subagents.length}) →</button>
          </div>
        </div>
        ${topologyHtml}
        <div class="card-note">
          ${esc(previewNote)} · kliknij wybraną kartę, żeby podejrzeć szczegóły pracy
        </div>
      </section>
    `;
  }

  return `
    <section class="card">
      <div class="card-head">
        <span class="card-label">Kto teraz pracuje</span>
        <span class="status-pill ${esc(rootStatus.tone)}">${rootStatus.tone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : ''}${esc(rootStatus.label)}</span>
      </div>
      <div class="topo-node ${rootRawStatus === 'running' ? 'is-running' : ''}" style="cursor:default;">
        <div class="topo-node-head">
          <strong>Główny asystent</strong>
          <span class="status-pill ${esc(rootStatus.tone)}">${rootStatus.tone === 'live' ? '<span class="live-dot-sm" aria-hidden="true"></span>' : ''}${esc(rootStatus.label)}</span>
        </div>
        <div class="topo-node-meta">${esc(rootCardMeta)}</div>
      </div>
      <div class="card-note">
        Gdy zadanie jest większe, asystent może poprosić o wsparcie pomocników — zobaczysz ich tutaj na żywo.
      </div>
    </section>
  `;
}

export function renderBasicContextView({ data, quota, liveDiff } = {}) {
  const c = data?.conversation;
  if (!c) {
    return `
      <section class="card">
        <div class="empty-state">Wybierz rozmowę powyżej, aby zobaczyć, jak radzi sobie asystent.</div>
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
    'Kondycja pamięci rozmowy',
    `Zajęte miejsce: ${Math.round(pct)}%`,
    hCtx.pagesLabel ? `Objętość: ${hCtx.pagesLabel}` : '',
    'Im więcej wolnego miejsca, tym łatwiej asystent pamięta szczegóły.',
  ].filter(Boolean).join('\n');

  const compactBanner = ctx.compactedPending
    ? `<div class="alert-banner ok">Asystent właśnie odświeżył pamięć rozmowy — wszystko jest lekkie i gotowe na kolejne pytania.</div>`
    : pct >= 72
      ? `<div class="alert-banner ${pct >= 85 ? 'danger' : ''}">Wpisz <strong>/compact</strong> na czacie, żeby asystent odświeżył pamięć i dalej był precyzyjny.</div>`
      : '';

  const speedTip = [
    'Tempo odpowiedzi asystenta',
    hSpeed.label,
    hSpeed.detail,
  ].filter(Boolean).join('\n');

  const valueTip = [
    'Szacunkowa wartość pracy',
    `Ta rozmowa: ${fmtUsd(c.costUsd)}`,
    savingsUsd > 0 ? `Zaoszczędzono dzięki pamięci: ${fmtUsd(savingsUsd)}` : '',
    'Orientacyjne wyliczenie dla przejrzystości — nie oznacza dodatkowego rachunku.',
  ].filter(Boolean).join('\n');

  const turnsTip = [
    'Liczba odpowiedzi w tej rozmowie',
    `${turns} ${pl(turns, 'odpowiedź', 'odpowiedzi', 'odpowiedzi')}`,
    c.durationSec > 0 ? `Łączny czas: ${fmtDuration(c.durationSec)}` : '',
  ].filter(Boolean).join('\n');

  const metaChips = [
    hCtx.pagesLabel
      ? `<span class="meta-chip hover-pt" data-tip="${esc('Przybliżona objętość całej rozmowy przeliczona na strony tekstu.')}">${esc(hCtx.pagesLabel)}</span>`
      : '',
    `<span class="meta-chip">${turns} ${esc(pl(turns, 'odpowiedź', 'odpowiedzi', 'odpowiedzi'))}</span>`,
    compactionCount > 0
      ? `<span class="meta-chip hover-pt" data-tip="${esc('Tyle razy pamięć rozmowy została uporządkowana, żeby utrzymać wysoką trafność odpowiedzi.')}">Odświeżona ${compactionCount}×</span>`
      : '',
    Number.isFinite(Number(c.durationSec)) && c.durationSec > 0
      ? `<span class="meta-chip">Czas: ${esc(fmtDuration(c.durationSec))}</span>`
      : '',
  ].filter(Boolean).join('');

  return `
    ${renderBackButton(c.parentConversationId)}

    <section class="card hero-card">
      <div class="card-head">
        <span class="card-label">Kondycja rozmowy</span>
        <span class="card-meta">${esc(friendlyModelName(c.model))}</span>
      </div>

      <div class="activity-hero-row">
        <div class="hover-pt" data-tip="${esc(heroTip)}">
          ${renderArcGauge({
            pct,
            color: gaugeCol,
            centerText: `${Math.round(pct)}%`,
            subText: 'pamięci',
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
        <div class="kpi-label">Tempo odpowiedzi</div>
        <div class="kpi-value" style="color:${speedToneCol};">${esc(hSpeed.label)}</div>
        <div class="kpi-sub">${esc(hSpeed.detail)}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc(valueTip)}">
        <div class="kpi-label">Szacunkowa wartość</div>
        <div class="kpi-value">${esc(fmtUsd(c.costUsd))}</div>
        <div class="kpi-sub">${savingsUsd > 0 ? `Zaoszczędzono dzięki pamięci: ${esc(fmtUsd(savingsUsd))}` : 'Orientacyjna wartość pracy'}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc(turnsTip)}">
        <div class="kpi-label">Liczba odpowiedzi</div>
        <div class="kpi-value">${esc(String(turns))}</div>
        <div class="kpi-sub">${esc(pl(turns, 'odpowiedź asystenta', 'odpowiedzi asystenta', 'odpowiedzi asystenta'))}</div>
      </div>
    </div>

    ${renderMiniQuotaCard(quota, c.model)}
  `;
}

export function renderBasicAnalyticsView({ data } = {}) {
  if (!data || !data.totals) {
    return `
      <section class="card">
        <div class="empty-state">Brak danych o aktywności dla wybranego okresu.</div>
      </section>
    `;
  }

  const t = data.totals;
  const buckets = Array.isArray(data.buckets) ? data.buckets : [];
  const models = Array.isArray(data.models) ? data.models : [];
  const topModel = models[0] || null;
  const rangeLabel = RANGE_LABELS[data.range] || data.range || '';
  const savingsUsd = Math.max(0, Number(t.cacheSavingsUsd) || 0);
  const requests = Math.max(0, Number(t.requests) || 0);
  const hasActivity = buckets.some((b) => (Number(b.cost) || 0) > 0 || (Number(b.requests) || 0) > 0);

  const modelsHtml = models.length
    ? models
        .map((m) => {
          const share = clampPct(m.sharePct);
          const count = Math.max(0, Number(m.requests) || 0);
          const modelName = friendlyModelName(m.model);
          const tip = [
            modelName,
            `Liczba odpowiedzi: ${count}`,
            `Udział: ${Math.round(share)}%`,
            `Szacunkowa wartość: ${fmtUsd(m.costUsd)}`,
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
                  ${esc(fmtNum(count))} ${esc(pl(count, 'odpowiedź', 'odpowiedzi', 'odpowiedzi'))}
                </span>
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state">Brak użytych modeli w tym okresie.</div>';

  return `
    <div class="kpi-grid cols-3">
      <div class="card kpi">
        <div class="kpi-label">Odpowiedzi</div>
        <div class="kpi-value">${esc(fmtNum(requests))}</div>
        <div class="kpi-sub">${rangeLabel ? `Okres: ${esc(rangeLabel)}` : 'Łącznie'}</div>
      </div>

      <div class="card kpi hover-pt" data-tip="${esc('Orientacyjna wartość pracy wykonanej przez asystenta w wybranym okresie.')}">
        <div class="kpi-label">Szacunkowa wartość</div>
        <div class="kpi-value">${esc(fmtUsd(t.costUsd))}</div>
        <div class="kpi-sub">${savingsUsd > 0 ? `Zaoszczędzono dzięki pamięci: ${esc(fmtUsd(savingsUsd))}` : 'Orientacyjna wartość pracy'}</div>
      </div>

      <div class="card kpi">
        <div class="kpi-label">Ulubiony model</div>
        <div class="kpi-value" style="font-size:15px;">${esc(topModel ? friendlyModelName(topModel.model) : '—')}</div>
        <div class="kpi-sub">${topModel && requests > 0 ? `${Math.round((Number(topModel.requests || 0) / requests) * 100)}% wszystkich odpowiedzi` : 'Brak danych'}</div>
      </div>
    </div>

    <section class="card">
      <div class="card-head">
        <span class="card-label">Aktywność asystenta</span>
        <span class="card-meta">${esc(rangeLabel)}</span>
      </div>
      ${
        hasActivity
          ? `
            ${renderStackedBarChart(buckets, 'cost')}
            <div class="card-note">
              Wyższy słupek oznacza intensywniejszą pracę asystenta w danym czasie.
            </div>
          `
          : '<div class="empty-state">W tym okresie nie było jeszcze żadnej aktywności.</div>'
      }
    </section>

    <section class="card">
      <div class="card-head">
        <span class="card-label">Najczęściej używane modele</span>
        <span class="card-meta">${models.length} ${esc(pl(models.length, 'model', 'modele', 'modeli'))}</span>
      </div>
      <div>${modelsHtml}</div>
    </section>
  `;
}

export function renderBasicQuotaView({ quota } = {}) {
  if (!quota) {
    return `
      <section class="card">
        <div class="empty-state">Ładowanie Twoich limitów…</div>
      </section>
    `;
  }

  const groups = Array.isArray(quota?.data?.groups) ? quota.data.groups : [];
  const fetchMeta = formatFetchMeta(quota.fetchedAt, quota.fromCache);

  const errorBanner = quota.error
    ? `<div class="alert-banner danger">Nie udało się odświeżyć limitów (${esc(quota.error)}). Spróbuj ponownie za chwilę.</div>`
    : '';

  if (!groups.length) {
    return `
      ${errorBanner}
      <section class="card">
        <div class="card-head">
          <span class="card-label">Twoje limity</span>
          <span class="card-meta">${esc(fetchMeta)}</span>
        </div>
        <div class="empty-state">Brak informacji o limitach dla tego konta.</div>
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
          const subtitle = disabled ? 'Wyłączony' : fmtCountdownShort(b.resetTime, pct);
          const humanNote = disabled
            ? 'Ten limit jest obecnie wyłączony.'
            : humanQuotaCopy(pct, b.resetTime);
          const resetFull = disabled ? 'Brak aktywnego okna odnawiania' : fmtCountdownFull(b.resetTime, pct);

          const tip = [
            `${groupName} · ${title}`,
            disabled ? 'Status: wyłączony' : `Pozostało: ${Math.round(pct)}%`,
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
            ${donutsHtml || '<div class="empty-state">Brak aktywnych limitów w tej grupie.</div>'}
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
        <span class="card-label">Jak działają Twoje limity?</span>
      </div>
      <div style="font-size:12.5px;color:var(--fg-2, currentColor);line-height:1.5;">
        Asystent korzysta z dwóch odnawialnych zapasów: krótszego (5-godzinnego) oraz dłuższego (tygodniowego).
        Gdy któryś z nich się wyczerpie, odnowi się automatycznie o wskazanej godzinie.
      </div>
    </section>
  `;
}
