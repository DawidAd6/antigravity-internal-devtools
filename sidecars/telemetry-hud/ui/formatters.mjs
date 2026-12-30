// Pure formatting, localization, and human-friendly copy helpers for Internal DevTools v2.3.

import { getLang, getLocaleTag, plEn, t } from './i18n.mjs';

export const RANGE_LABELS = {
  '24h': '24h',
  '7d': '7d',
  '30d': '30d',
  all: 'Wszystko',
};

/**
 * Live localized range label helper.
 * @param {string} range
 * @returns {string}
 */
export function rangeLabel(range) {
  return range === 'all' ? t('range.all') : String(range || '');
}

/**
 * Polish pluralization helper (kept exported for backwards compatibility).
 * @param {number} n
 * @param {string} one - singular form (1)
 * @param {string} few - paucal form (2-4, except 12-14)
 * @param {string} many - plural genitive form (0, 5+)
 * @returns {string}
 */
export function pl(n, one, few, many) {
  const abs = Math.abs(Math.trunc(Number(n) || 0));
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (abs === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
}

/**
 * Escapes untrusted strings for safe HTML text and attribute interpolation.
 * @param {unknown} str
 * @returns {string}
 */
export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isBlankNumeric(v) {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

export function fmtNum(n) {
  if (isBlankNumeric(n) || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

export function fmtUsd(v) {
  if (isBlankNumeric(v) || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs === 0) return '$0.00';
  if (abs < 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs < 1) return `${sign}$${abs.toFixed(3)}`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function fmtSec(v) {
  if (isBlankNumeric(v) || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toFixed(2)}s`;
}

export function fmtDuration(sec) {
  if (isBlankNumeric(sec) || !Number.isFinite(Number(sec)) || Number(sec) < 0) return '—';
  const total = Math.max(0, Math.round(Number(sec)));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const remSec = total % 60;
  if (hours === 0) return `${mins}m ${String(remSec).padStart(2, '0')}s`;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

export function fmtTps(v) {
  if (isBlankNumeric(v) || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toFixed(1)} tok/s`;
}

export function fmtCountdownShort(iso, remainingPct) {
  if (!iso) {
    return remainingPct !== null && remainingPct !== undefined && remainingPct < 100
      ? t('quota.activeWindow')
      : t('quota.fullWord');
  }
  const diff = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return t('quota.soon');
  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && remMins > 0) parts.push(`${remMins}m`);
  return t('quota.inTime', { time: parts.join(' ') || '<1m' });
}

export function fmtCountdownFull(iso, remainingPct) {
  if (!iso) {
    if (remainingPct !== null && remainingPct !== undefined && remainingPct < 100) {
      return t('quota.noServerReset');
    }
    return t('quota.fullNoWindow');
  }
  const short = fmtCountdownShort(iso, remainingPct);
  const ts = new Date(iso).toLocaleString(getLocaleTag(), {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return t('quota.resetFull', { short, ts });
}

export function gaugeColor(pct) {
  const v = Number(pct) || 0;
  if (v >= 85) return 'var(--danger)';
  if (v >= 72) return 'var(--warn)';
  return 'var(--ok)';
}

export function quotaColor(remainingPct) {
  if (remainingPct === null || remainingPct === undefined || !Number.isFinite(Number(remainingPct))) {
    return 'var(--fg-muted)';
  }
  const v = Number(remainingPct);
  if (v <= 20) return 'var(--danger)';
  if (v <= 50) return 'var(--warn)';
  return 'var(--ok)';
}

export function localizeBucketName(b) {
  if (!b) return t('quota.bucketDefault');
  if (b.window === '5h') return t('quota.bucket5h');
  if (b.window === 'weekly') return t('quota.bucketWeekly');
  const raw = String(b.displayName || t('quota.bucketDefault'));
  if (/five\s*hour/i.test(raw)) return t('quota.bucket5h');
  if (/weekly/i.test(raw)) return t('quota.bucketWeekly');
  return raw;
}

export function localizeGroupName(name) {
  const raw = String(name || t('quota.groupDefault'));
  if (/^gemini models$/i.test(raw)) return t('quota.groupGemini');
  if (/^claude and gpt models$/i.test(raw)) return t('quota.groupClaudeGpt');
  return raw;
}

export function localizeGroupDesc(desc) {
  const raw = String(desc || '');
  return raw.replace(/^Models within this group:\s*/i, t('quota.modelsInGroup'));
}

const KNOWN_CATEGORY_KEYS = new Set([
  'system',
  'tools_def',
  'checkpoint',
  'tool_results',
  'tools',
  'assistant',
  'thinking',
  'user',
  'other',
]);

/**
 * Localizes a context breakdown category label using its key.
 * @param {{ key?: string, label?: string }} cat
 * @returns {string}
 */
export function localizeCategoryLabel(cat) {
  if (!cat) return '';
  const key = String(cat.key || '').trim();
  const rawLabel = String(cat.label || '');
  if (key === 'system') {
    return /MCP/i.test(rawLabel) ? t('cat.systemEst') : t('cat.system');
  }
  if (KNOWN_CATEGORY_KEYS.has(key)) {
    return t(`cat.${key}`);
  }
  return rawLabel;
}

function formatActivityKind(kind, target) {
  switch (kind) {
    case 'read':
      return t('act.read', { target: target || '' });
    case 'edit':
      return t('act.edit', { target: target || '' });
    case 'write':
      return t('act.write', { target: target || '' });
    case 'command':
      return target ? t('act.command', { target }) : t('act.command_generic');
    case 'command_generic':
      return t('act.command_generic');
    case 'send_report':
      return t('act.send_report');
    case 'search_web':
      return t('act.search_web');
    case 'browser':
      return t('act.browser');
    case 'tool':
      return t('act.tool', { target: target || '' });
    case 'analyzing':
      return t('act.analyzing');
    case 'stopped':
      return t('act.stopped');
    case 'sent_report':
      return t('act.sent_report');
    case 'finished':
      return t('act.finished');
    case 'text':
      return String(target || '');
    default:
      return String(target || '');
  }
}

function mapLegacyActivityString(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s === 'Analizuje interfejs w przeglądarce') return t('act.browser');
  if (s === 'Wysłał raport do koordynatora ✓') return t('act.sent_report');
  if (s === 'Wysyła raport do koordynatora') return t('act.send_report');
  if (s === 'Przeszukuje sieć') return t('act.search_web');
  if (s === 'Uruchamia polecenie') return t('act.command_generic');
  if (s === 'Zakończył zadanie ✓') return t('act.finished');
  if (s === 'Zatrzymany') return t('act.stopped');
  if (s === 'Analizuje zadanie…') return t('act.analyzing');
  if (s.startsWith('Ostatnio: ')) {
    const inner = s.slice('Ostatnio: '.length).trim();
    return t('act.last', { text: mapLegacyActivityString(inner) });
  }
  if (s.startsWith('Czyta ')) return t('act.read', { target: s.slice('Czyta '.length) });
  if (s.startsWith('Edytuje ')) return t('act.edit', { target: s.slice('Edytuje '.length) });
  if (s.startsWith('Zapisuje ')) return t('act.write', { target: s.slice('Zapisuje '.length) });
  if (s.startsWith('Komenda: ')) return t('act.command', { target: s.slice('Komenda: '.length) });
  if (s.startsWith('Narzędzie: ')) return t('act.tool', { target: s.slice('Narzędzie: '.length) });
  return s;
}

/**
 * Formats a subagent's current activity using structured activityMeta when available,
 * with fallback mapping for older cached Polish strings.
 * @param {object} subagent
 * @returns {string}
 */
export function formatSubagentActivity(subagent) {
  if (!subagent) return '';
  const meta = subagent.activityMeta;
  if (meta && typeof meta === 'object' && meta.kind) {
    if (meta.kind === 'text') return String(meta.target ?? '');
    if (meta.kind === 'last') {
      return t('act.last', { text: formatActivityKind(meta.subKind, meta.target) });
    }
    return formatActivityKind(meta.kind, meta.target);
  }
  return mapLegacyActivityString(subagent.currentActivity);
}

/**
 * Localizes auto-generated default conversation titles like "Rozmowa abcd1234" in EN mode.
 * @param {string} title
 * @returns {string}
 */
export function localizeConvTitle(title) {
  const raw = String(title ?? '');
  if (getLang() === 'en') {
    return raw.replace(/^Rozmowa ([0-9a-f]{8})$/i, 'Chat $1');
  }
  return raw;
}

export function pickRelevantQuotaGroup(groups, modelName) {
  const list = Array.isArray(groups) ? groups : [];
  if (!list.length) return null;
  const m = String(modelName || '');
  if (/claude|gpt|opus|sonnet|haiku|openai/i.test(m)) {
    return (
      list.find(
        (g) =>
          /claude|gpt|3p/i.test(g.displayName || '') ||
          (g.buckets || []).some((b) => /3p/i.test(b.bucketId || '')),
      ) || list[0]
    );
  }
  if (/gemini|neon|carbon|helium|hydrogen|orchestrator/i.test(m)) {
    return list.find((g) => /gemini/i.test(g.displayName || '')) || list[0];
  }
  return list[0];
}

/**
 * Plain-language context health summary (strictly zero technical jargon).
 * @param {object} ctx - conversation.context object
 * @returns {{ badge: string, headline: string, advice: string, pagesLabel: string, tone: 'ok'|'info'|'warn'|'danger' }}
 */
export function humanContextCopy(ctx) {
  const safe = ctx || {};
  const used = Number(safe.used) || 0;
  const pct = Number(safe.pct) || 0;
  const pages = Math.max(1, Math.round(used / 550));
  const pagesLabel =
    used <= 0
      ? t('ctx.newChat')
      : t('ctx.pages', {
          n: pages,
          unit: plEn(pages, 'strona', 'strony', 'stron', 'page', 'pages'),
        });

  if (safe.compactedPending) {
    const before =
      safe.preCompactPct !== null && safe.preCompactPct !== undefined && Number.isFinite(Number(safe.preCompactPct))
        ? t('ctx.before', { pct: Math.round(Number(safe.preCompactPct)) })
        : '';
    return {
      badge: t('ctx.refreshed.badge'),
      headline: t('ctx.refreshed.head'),
      advice: t('ctx.refreshed.advice', { before }),
      pagesLabel,
      tone: 'info',
    };
  }

  if (pct >= 85) {
    return {
      badge: t('ctx.almostFull.badge'),
      headline: t('ctx.almostFull.head'),
      advice: t('ctx.almostFull.advice'),
      pagesLabel,
      tone: 'danger',
    };
  }

  if (pct >= 72) {
    return {
      badge: t('ctx.filling.badge'),
      headline: t('ctx.filling.head'),
      advice: t('ctx.filling.advice'),
      pagesLabel,
      tone: 'warn',
    };
  }

  if (pct >= 40) {
    return {
      badge: t('ctx.normal.badge'),
      headline: t('ctx.normal.head'),
      advice: t('ctx.normal.advice'),
      pagesLabel,
      tone: 'info',
    };
  }

  return {
    badge: t('ctx.plenty.badge'),
    headline: t('ctx.plenty.head'),
    advice: t('ctx.plenty.advice'),
    pagesLabel,
    tone: 'ok',
  };
}

/**
 * Plain-language responsiveness description (strictly zero technical jargon).
 * @param {object} speed - conversation.speed object
 * @returns {{ label: string, detail: string, tone: 'ok'|'info'|'warn' }}
 */
export function humanSpeedCopy(speed) {
  const safe = speed || {};
  const tps = Number(safe.lastTps || safe.avgTps || 0);
  const ttft = safe.lastTtftSec ?? safe.avgTtftSec;
  const startNote =
    ttft !== null && ttft !== undefined && Number.isFinite(Number(ttft))
      ? Number(ttft) < 1.5
        ? t('speed.startFast')
        : t('speed.startSec', { sec: Math.max(1, Math.round(Number(ttft))) })
      : '';

  if (!Number.isFinite(tps) || tps <= 0) {
    return {
      label: t('speed.waiting.label'),
      detail: t('speed.waiting.detail'),
      tone: 'info',
    };
  }

  if (tps >= 60) {
    return {
      label: t('speed.blazing.label'),
      detail: t('speed.blazing.detail', { start: startNote }),
      tone: 'ok',
    };
  }

  if (tps >= 28) {
    return {
      label: t('speed.fast.label'),
      detail: t('speed.fast.detail', { start: startNote }),
      tone: 'ok',
    };
  }

  if (tps >= 12) {
    return {
      label: t('speed.steady.label'),
      detail: t('speed.steady.detail', { start: startNote }),
      tone: 'info',
    };
  }

  return {
    label: t('speed.deep.label'),
    detail: t('speed.deep.detail', { start: startNote }),
    tone: 'warn',
  };
}

/**
 * Plain-language quota status sentence.
 * @param {number|null|undefined} remainingPct
 * @param {string|null|undefined} resetTime
 * @returns {string}
 */
export function humanQuotaCopy(remainingPct, resetTime) {
  if (remainingPct === null || remainingPct === undefined || !Number.isFinite(Number(remainingPct))) {
    return t('quota.noData');
  }
  const pct = Math.max(0, Math.min(100, Math.round(Number(remainingPct))));
  const when = resetTime ? fmtCountdownShort(resetTime, pct) : '';
  const resetSuffix =
    when && when !== t('quota.fullWord') && when !== t('quota.activeWindow')
      ? t('quota.renewsSuffix', { when })
      : '';

  if (pct >= 99) return t('quota.full');
  if (pct >= 65) return t('quota.high', { pct, suffix: resetSuffix });
  if (pct >= 40) return t('quota.half', { pct, suffix: resetSuffix });
  if (pct > 20) return t('quota.low', { pct, suffix: resetSuffix });
  if (pct > 0) return t('quota.critical', { pct, suffix: resetSuffix });
  return t('quota.exhausted', { suffix: resetSuffix });
}

/**
 * Plain-language live agent status badge metadata.
 * @param {string} status - 'running' | 'idle' | 'killed' | 'done'
 * @returns {{ label: string, tone: 'live'|'done'|'idle' }}
 */
export function humanStatusCopy(status) {
  if (status === 'running') return { label: t('status.working'), tone: 'live' };
  if (status === 'killed' || status === 'done') return { label: t('status.done'), tone: 'done' };
  return { label: t('status.ready'), tone: 'idle' };
}

/**
 * Display metadata (localized label, color variable, inline 13x13 SVG icon) for subagent types.
 * @param {string} agentType
 * @returns {{ key: string, label: string, shortLabel: string, color: string, iconSvg: string }}
 */
export function agentTypeMeta(agentType) {
  const raw = String(agentType || '').trim();
  const key = raw.toLowerCase();

  if (key === 'research') {
    return {
      key: 'research',
      label: t('agentType.research'),
      shortLabel: 'Research',
      color: 'var(--info)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
    };
  }

  if (key === 'browser') {
    return {
      key: 'browser',
      label: t('agentType.browser'),
      shortLabel: 'Browser',
      color: 'var(--violet)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2a9.5 9.5 0 0 1 0 12M8 2a9.5 9.5 0 0 0 0 12"/></svg>',
    };
  }

  if (key === 'self') {
    return {
      key: 'self',
      label: t('agentType.self'),
      shortLabel: 'Agent',
      color: 'var(--ok)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.6 4.1L14 7.5l-4.4 1.6L8 13.2l-1.6-4.1L2 7.5l4.4-1.6L8 1.8z"/></svg>',
    };
  }

  return {
    key: key || 'default',
    label: t('agentType.default'),
    shortLabel: raw || 'Agent',
    color: 'var(--brand-accent)',
    iconSvg:
      '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5M9.2 3L6.8 13"/></svg>',
  };
}

/**
 * Generates a crisp Markdown telemetry report for clipboard export in Pro mode.
 * @param {object} conv - data.conversation object
 * @returns {string}
 */
export function buildSessionMarkdownReport(conv) {
  const c = conv || {};
  const ctx = c.context || {};
  const spd = c.speed || {};
  const cache = c.cache || {};
  const tok = c.tokens || {};
  const tree = c.agentTree || {};
  const subs = Array.isArray(tree.subagents) ? tree.subagents : [];

  const title = c.title ? localizeConvTitle(c.title) : t('picker.untitled');
  const ctxPct = Number.isFinite(Number(ctx.pct)) ? `${Number(ctx.pct).toFixed(1)}%` : '—';
  const compactPart = Number(ctx.compactionCount) > 0 ? ` (${ctx.compactionCount}× compact)` : '';

  const lines = [
    t('md.title', { title }),
    '',
    `- **${t('md.sessionId')}:** \`${c.id || '—'}\``,
    `- **${t('md.model')}:** ${c.model || '—'}`,
    `- **${t('md.status')}:** ${c.status || 'idle'} · **${t('md.duration')}:** ${fmtDuration(c.durationSec)}`,
    `- **${t('md.turns')}:** ${c.turns ?? 0}`,
    `- **${t('md.context')}:** ${fmtNum(ctx.used)} / ${fmtNum(ctx.max)} (${ctxPct})${compactPart}`,
    `- **${t('md.speed')}:** ${t('md.speedVal', {
      last: fmtTps(spd.lastTps),
      avg: fmtTps(spd.avgTps),
      ttftLast: fmtSec(spd.lastTtftSec),
      ttftAvg: fmtSec(spd.avgTtftSec),
    })}`,
    `- **${t('md.totalTokens')}:** ${fmtNum(tok.total)} (${t('md.tokensBreakdown', {
      inp: fmtNum(tok.inputUncached),
      cache: fmtNum(tok.cacheRead),
      think: fmtNum(tok.thinking),
      resp: fmtNum(tok.response),
    })})`,
    `- **${t('md.promptCache')}:** ${t('md.cacheVal', {
      sess: cache.sessionRatePct ?? 0,
      last: cache.lastRatePct ?? 0,
      sav: fmtUsd(cache.savingsUsd),
    })}`,
    `- **${t('md.apiCost')}:** ${fmtUsd(c.costUsd)}`,
  ];

  if (subs.length > 0) {
    lines.push(
      '',
      t('md.subagentsHead', { n: subs.length }),
      '',
      `- **${t('md.totalWithSubs')}:** ${fmtNum(tree.totalTokensWithSubagents)} tok · ${fmtUsd(tree.totalCostWithSubagents)}`,
      '',
      t('md.tableHead'),
      '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const s of subs) {
      const safeTitle = String(s.title ? localizeConvTitle(s.title) : t('agents.subFallback')).replace(/\|/g, '/');
      lines.push(
        `| ${safeTitle} | ${s.model || '—'} | ${s.status || 'idle'} | ${s.turns ?? 0} | ${fmtNum(s.totalTokens)} (${s.tokenSharePct ?? 0}%) | ${s.cacheRatePct ?? 0}% | ${fmtUsd(s.costUsd)} (${s.costSharePct ?? 0}%) | ${fmtDuration(s.durationSec)} |`,
      );
    }
  }

  lines.push('', t('md.footer', { ts: new Date().toLocaleString(getLocaleTag()) }));
  return lines.join('\n');
}
