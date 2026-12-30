// Pure formatting, localization, and human-friendly Polish copy helpers for Internal DevTools v2.0.

export const RANGE_LABELS = {
  '24h': '24h',
  '7d': '7d',
  '30d': '30d',
  all: 'Wszystko',
};

/**
 * Polish pluralization helper.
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
    return remainingPct !== null && remainingPct !== undefined && remainingPct < 100 ? 'aktywne okno' : 'pełny';
  }
  const diff = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return 'wkrótce';
  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && remMins > 0) parts.push(`${remMins}m`);
  return `za ${parts.join(' ') || '<1m'}`;
}

export function fmtCountdownFull(iso, remainingPct) {
  if (!iso) {
    if (remainingPct !== null && remainingPct !== undefined && remainingPct < 100) {
      return 'Brak czasu resetu z serwera';
    }
    return 'Pełny limit (brak aktywnego okna)';
  }
  const short = fmtCountdownShort(iso, remainingPct);
  const ts = new Date(iso).toLocaleString('pl-PL', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Reset ${short} (${ts})`;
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
  if (!b) return 'Limit';
  if (b.window === '5h') return 'Limit 5-godzinny (pozostało)';
  if (b.window === 'weekly') return 'Limit tygodniowy (pozostało)';
  const raw = String(b.displayName || 'Limit');
  if (/five\s*hour/i.test(raw)) return 'Limit 5-godzinny (pozostało)';
  if (/weekly/i.test(raw)) return 'Limit tygodniowy (pozostało)';
  return raw;
}

export function localizeGroupName(name) {
  const raw = String(name || 'Modele');
  if (/^gemini models$/i.test(raw)) return 'Modele Gemini';
  if (/^claude and gpt models$/i.test(raw)) return 'Modele Claude i GPT';
  return raw;
}

export function localizeGroupDesc(desc) {
  const raw = String(desc || '');
  return raw.replace(/^Models within this group:\s*/i, 'Modele w tej grupie: ');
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
 * Plain-Polish context health summary (strictly zero technical jargon).
 * @param {object} ctx - conversation.context object
 * @returns {{ badge: string, headline: string, advice: string, pagesLabel: string, tone: 'ok'|'info'|'warn'|'danger' }}
 */
export function humanContextCopy(ctx) {
  const safe = ctx || {};
  const used = Number(safe.used) || 0;
  const pct = Number(safe.pct) || 0;
  const pages = Math.max(1, Math.round(used / 550));
  const pagesLabel = used <= 0 ? 'Nowa rozmowa' : `≈ ${pages} ${pl(pages, 'strona', 'strony', 'stron')} tekstu`;

  if (safe.compactedPending) {
    const before =
      safe.preCompactPct !== null && safe.preCompactPct !== undefined && Number.isFinite(Number(safe.preCompactPct))
        ? ` (wcześniej ${Math.round(Number(safe.preCompactPct))}%)`
        : '';
    return {
      badge: 'Odświeżona',
      headline: 'Pamięć właśnie odświeżona',
      advice: `Starsza część rozmowy została zwięźle streszczona${before}, więc możecie spokojnie kontynuować wątek.`,
      pagesLabel,
      tone: 'info',
    };
  }

  if (pct >= 85) {
    return {
      badge: 'Prawie pełna',
      headline: 'Rozmowa jest już bardzo długa',
      advice: 'Aby asystent nadal odpowiadał trafnie i szybko, najlepiej dokończyć temat i otworzyć nową rozmowę.',
      pagesLabel,
      tone: 'danger',
    };
  }

  if (pct >= 72) {
    return {
      badge: 'Zapełnia się',
      headline: 'W pamięci robi się coraz ciaśniej',
      advice: 'Wszystko działa dobrze, ale przy kolejnym dużym zadaniu warto rozważyć nową rozmowę.',
      pagesLabel,
      tone: 'warn',
    };
  }

  if (pct >= 40) {
    return {
      badge: 'W normie',
      headline: 'Swobodna przestrzeń do pracy',
      advice: 'Asystent dobrze pamięta przebieg rozmowy i ma jeszcze sporo miejsca na nowe pytania.',
      pagesLabel,
      tone: 'info',
    };
  }

  return {
    badge: 'Dużo miejsca',
    headline: 'Świeża i lekka rozmowa',
    advice: 'Możesz śmiało zadawać kolejne pytania i dodawać materiały bez obaw o utratę wątku.',
    pagesLabel,
    tone: 'ok',
  };
}

/**
 * Plain-Polish responsiveness description (strictly zero technical jargon).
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
        ? ' Zaczyna odpowiadać niemal od razu.'
        : ` Pierwsze słowa pojawiają się po ok. ${Math.max(1, Math.round(Number(ttft)))} s.`
      : '';

  if (!Number.isFinite(tps) || tps <= 0) {
    return {
      label: 'Czeka na start',
      detail: 'Wyślij wiadomość, aby zobaczyć tempo odpowiedzi.',
      tone: 'info',
    };
  }

  if (tps >= 60) {
    return {
      label: 'Błyskawiczny',
      detail: `Tekst pojawia się wyjątkowo płynnie.${startNote}`,
      tone: 'ok',
    };
  }

  if (tps >= 28) {
    return {
      label: 'Szybki',
      detail: `Wygodne, sprawne tempo odpowiadania.${startNote}`,
      tone: 'ok',
    };
  }

  if (tps >= 12) {
    return {
      label: 'Spokojny',
      detail: `Stabilne tempo — asystent starannie układa odpowiedź.${startNote}`,
      tone: 'info',
    };
  }

  return {
    label: 'Głębokie myślenie',
    detail: `Chwila namysłu przy bardziej złożonym zadaniu.${startNote}`,
    tone: 'warn',
  };
}

/**
 * Plain-Polish quota status sentence.
 * @param {number|null|undefined} remainingPct
 * @param {string|null|undefined} resetTime
 * @returns {string}
 */
export function humanQuotaCopy(remainingPct, resetTime) {
  if (remainingPct === null || remainingPct === undefined || !Number.isFinite(Number(remainingPct))) {
    return 'Brak danych o limicie.';
  }
  const pct = Math.max(0, Math.min(100, Math.round(Number(remainingPct))));
  const when = resetTime ? fmtCountdownShort(resetTime, pct) : '';
  const resetSuffix = when && when !== 'pełny' && when !== 'aktywne okno' ? ` — odnowi się ${when}` : '';

  if (pct >= 99) return 'Pełny zapas';
  if (pct >= 65) return `Duży zapas (${pct}% wolne)${resetSuffix}`;
  if (pct >= 40) return `Została ok. połowa (${pct}%)${resetSuffix}`;
  if (pct > 20) return `Mniej niż połowa (${pct}%)${resetSuffix}`;
  if (pct > 0) return `Prawie wyczerpany (${pct}%)${resetSuffix}`;
  return `Limit chwilowo wyczerpany${resetSuffix}`;
}

/**
 * Plain-Polish live agent status badge metadata.
 * @param {string} status - 'running' | 'idle' | 'killed' | 'done'
 * @returns {{ label: string, tone: 'live'|'done'|'idle' }}
 */
export function humanStatusCopy(status) {
  if (status === 'running') return { label: 'Pracuje teraz…', tone: 'live' };
  if (status === 'killed' || status === 'done') return { label: 'Zakończył ✓', tone: 'done' };
  return { label: 'Gotowy', tone: 'idle' };
}

/**
 * Display metadata (Polish label, color variable, inline 13x13 SVG icon) for subagent types.
 * @param {string} agentType
 * @returns {{ key: string, label: string, shortLabel: string, color: string, iconSvg: string }}
 */
export function agentTypeMeta(agentType) {
  const raw = String(agentType || '').trim();
  const key = raw.toLowerCase();

  if (key === 'research') {
    return {
      key: 'research',
      label: 'Audyt / Research',
      shortLabel: 'Research',
      color: 'var(--info)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
    };
  }

  if (key === 'browser') {
    return {
      key: 'browser',
      label: 'Przeglądarka',
      shortLabel: 'Browser',
      color: 'var(--violet)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2a9.5 9.5 0 0 1 0 12M8 2a9.5 9.5 0 0 0 0 12"/></svg>',
    };
  }

  if (key === 'self') {
    return {
      key: 'self',
      label: 'Agent',
      shortLabel: 'Agent',
      color: 'var(--ok)',
      iconSvg:
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.6 4.1L14 7.5l-4.4 1.6L8 13.2l-1.6-4.1L2 7.5l4.4-1.6L8 1.8z"/></svg>',
    };
  }

  return {
    key: key || 'default',
    label: 'Wykonawca',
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

  const title = c.title || 'Bez tytułu';
  const ctxPct = Number.isFinite(Number(ctx.pct)) ? `${Number(ctx.pct).toFixed(1)}%` : '—';
  const compactPart = Number(ctx.compactionCount) > 0 ? ` (${ctx.compactionCount}× compact)` : '';

  const lines = [
    `# Raport telemetrii: ${title}`,
    '',
    `- **ID sesji:** \`${c.id || '—'}\``,
    `- **Model:** ${c.model || '—'}`,
    `- **Status:** ${c.status || 'idle'} · **Czas trwania:** ${fmtDuration(c.durationSec)}`,
    `- **Tury:** ${c.turns ?? 0}`,
    `- **Kontekst:** ${fmtNum(ctx.used)} / ${fmtNum(ctx.max)} (${ctxPct})${compactPart}`,
    `- **Prędkość:** ostatnia ${fmtTps(spd.lastTps)} · śr. ${fmtTps(spd.avgTps)} · TTFT ostatni ${fmtSec(spd.lastTtftSec)} · śr. ${fmtSec(spd.avgTtftSec)}`,
    `- **Tokeny łącznie:** ${fmtNum(tok.total)} (wejście: ${fmtNum(tok.inputUncached)}, cache: ${fmtNum(tok.cacheRead)}, thinking: ${fmtNum(tok.thinking)}, odpowiedź: ${fmtNum(tok.response)})`,
    `- **Prompt Cache:** ${cache.sessionRatePct ?? 0}% hit (ostatnia tura: ${cache.lastRatePct ?? 0}%) · oszczędność ${fmtUsd(cache.savingsUsd)}`,
    `- **Koszt API (ekw.):** ${fmtUsd(c.costUsd)}`,
  ];

  if (subs.length > 0) {
    lines.push(
      '',
      `## Subagenci (${subs.length})`,
      '',
      `- **Łącznie z subagentami:** ${fmtNum(tree.totalTokensWithSubagents)} tok · ${fmtUsd(tree.totalCostWithSubagents)}`,
      '',
      '| Agent | Model | Status | Tury | Tokeny (udział) | Cache | Koszt (udział) | Czas |',
      '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const s of subs) {
      const safeTitle = String(s.title || 'Subagent').replace(/\|/g, '/');
      lines.push(
        `| ${safeTitle} | ${s.model || '—'} | ${s.status || 'idle'} | ${s.turns ?? 0} | ${fmtNum(s.totalTokens)} (${s.tokenSharePct ?? 0}%) | ${s.cacheRatePct ?? 0}% | ${fmtUsd(s.costUsd)} (${s.costSharePct ?? 0}%) | ${fmtDuration(s.durationSec)} |`,
      );
    }
  }

  lines.push('', `_Wygenerowano przez Internal DevTools v2.0 · ${new Date().toLocaleString('pl-PL')}_`);
  return lines.join('\n');
}
