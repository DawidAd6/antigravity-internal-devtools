// Zero-dependency SVG/HTML data visualization renderers for Internal DevTools v2.3.
// All dynamic strings are escaped via esc(), and all tooltips use '\n' separators inside data-tip.

import { getLocaleTag, plEn, t } from './i18n.mjs';
import {
  agentTypeMeta,
  esc,
  fmtDuration,
  fmtNum,
  fmtSec,
  fmtTps,
  fmtUsd,
  formatSubagentActivity,
  humanStatusCopy,
  localizeCategoryLabel,
  localizeConvTitle,
} from './formatters.mjs';

let _svgUid = 0;
function nextUid(prefix) {
  _svgUid = (_svgUid + 1) % 1000000;
  return `${prefix}-${_svgUid}`;
}

function polarToCartesian(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function niceCeil(value) {
  const v = Number(value) || 0;
  if (v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const pow = 10 ** exp;
  const frac = v / pow;
  let nice = 10;
  if (frac <= 1) nice = 1;
  else if (frac <= 1.5) nice = 1.5;
  else if (frac <= 2) nice = 2;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 5) nice = 5;
  else if (frac <= 7.5) nice = 7.5;
  return nice * pow;
}

/**
 * Converts a contiguous sequence of {x, y} points into a smooth cubic Bezier SVG path.
 * Uses clamped Catmull-Rom tangents to prevent overshoot outside plot bounds.
 */
function buildSmoothPath(pts, minY, maxY) {
  if (!pts.length) return '';
  if (pts.length === 1) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  }
  const clampY = (y) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const tension = 0.22;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = clampY(p1.y + (p2.y - p0.y) * tension);
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = clampY(p2.y - (p3.y - p1.y) * tension);
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

/**
 * Largest-remainder apportionment guaranteeing exact sum of totalCells
 * and at least 1 cell per non-zero category (when nonZero.length <= totalCells).
 *
 * @param {Array<{key?:string,label:string,tokens:number,color:string}>} categories
 * @param {number} [totalCells=100]
 * @returns {Array<object>}
 */
export function apportionGridCells(categories, totalCells = 100) {
  const target = Math.max(0, Math.round(Number(totalCells) || 0));
  if (target === 0) return [];

  const nonZero = (Array.isArray(categories) ? categories : [])
    .filter((c) => Number(c?.tokens) > 0)
    .map((c, idx) => ({ ...c, tokens: Number(c.tokens), _idx: idx }));

  const total = nonZero.reduce((sum, c) => sum + c.tokens, 0);
  if (!nonZero.length || total <= 0) return [];

  // Edge case: more non-zero categories than available cells -> pick top N by token count.
  if (nonZero.length > target) {
    return nonZero
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, target)
      .map(({ _idx, ...rest }) => ({
        ...rest,
        cells: 1,
        pct: Math.round((rest.tokens / total) * 1000) / 10,
      }));
  }

  const items = nonZero.map((c) => {
    const exact = (c.tokens / total) * target;
    const floorVal = Math.floor(exact);
    return {
      cat: c,
      exact,
      cells: floorVal,
      rem: exact - floorVal,
    };
  });

  // Ensure every non-zero category has at least 1 cell.
  for (const item of items) {
    if (item.cells < 1) {
      item.cells = 1;
      item.rem = -1; // mark as boosted so we don't accidentally give it extra before others
    }
  }

  let sum = items.reduce((acc, it) => acc + it.cells, 0);

  if (sum < target) {
    const byRemDesc = [...items].sort((a, b) => {
      if (b.rem !== a.rem) return b.rem - a.rem;
      return b.cat.tokens - a.cat.tokens;
    });
    let i = 0;
    while (sum < target && byRemDesc.length > 0) {
      byRemDesc[i % byRemDesc.length].cells += 1;
      sum += 1;
      i += 1;
    }
  } else if (sum > target) {
    const byRemAsc = [...items].sort((a, b) => {
      if (a.rem !== b.rem) return a.rem - b.rem;
      return a.cat.tokens - b.cat.tokens;
    });
    while (sum > target) {
      let reduced = false;
      for (const it of byRemAsc) {
        if (it.cells > 1) {
          it.cells -= 1;
          sum -= 1;
          reduced = true;
          if (sum === target) break;
        }
      }
      if (!reduced) break;
    }
  }

  return items.map(({ cat: { _idx, ...rest }, cells }) => ({
    ...rest,
    cells,
    pct: Math.round((rest.tokens / total) * 1000) / 10,
  }));
}

/**
 * 220-degree semicircular SVG radial gauge with gradient glow stroke and optional 72%/85% ticks.
 */
export function renderArcGauge({
  pct = 0,
  color = 'var(--ok)',
  centerText,
  subText = '',
  thresholds = true,
} = {}) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const safeColor = String(color || 'var(--ok)');
  const cx = 100;
  const cy = 92;
  const r = 72;
  const startDeg = 160;
  const sweepDeg = 220;
  const endDeg = startDeg + sweepDeg;

  const trackPath = describeArc(cx, cy, r, startDeg, endDeg);
  const fullLen = (2 * Math.PI * r * sweepDeg) / 360;
  const activeLen = (fullLen * clamped) / 100;
  const dashOffset = Math.max(0, fullLen - activeLen);

  const gradId = nextUid('arc-grad');
  const displayCenter = centerText !== undefined && centerText !== null ? String(centerText) : `${Math.round(clamped)}%`;

  const ticksSvg = thresholds
    ? [
        { at: 72, stroke: 'var(--warn)', label: '72%' },
        { at: 85, stroke: 'var(--danger)', label: '85%' },
      ]
        .map((t) => {
          const deg = startDeg + (sweepDeg * t.at) / 100;
          const pIn = polarToCartesian(cx, cy, r - 8, deg);
          const pOut = polarToCartesian(cx, cy, r + 9, deg);
          return `<line x1="${pIn.x.toFixed(1)}" y1="${pIn.y.toFixed(1)}" x2="${pOut.x.toFixed(1)}" y2="${pOut.y.toFixed(1)}" stroke="${t.stroke}" stroke-width="2" stroke-linecap="round" opacity="0.72" />`;
        })
        .join('')
    : '';

  const activeArc =
    clamped > 0.2
      ? `<path d="${trackPath}" fill="none" stroke="url(#${gradId})" stroke-width="11" stroke-linecap="round" stroke-dasharray="${fullLen.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" style="filter:drop-shadow(0 0 6px color-mix(in srgb, ${esc(safeColor)} 45%, transparent));transition:stroke-dashoffset .45s cubic-bezier(.23,1,.32,1);" />`
      : '';

  return `
    <div class="arc-gauge-wrap" role="img" aria-label="${esc(displayCenter)}${subText ? ` ${esc(subText)}` : ''}">
      <svg class="arc-gauge-svg" viewBox="0 0 200 132">
        <defs>
          <linearGradient id="${gradId}" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="${esc(safeColor)}" stop-opacity="0.82" />
            <stop offset="100%" stop-color="${esc(safeColor)}" stop-opacity="1" />
          </linearGradient>
        </defs>
        <path d="${trackPath}" fill="none" stroke="var(--track)" stroke-width="11" stroke-linecap="round" />
        ${activeArc}
        ${ticksSvg}
      </svg>
      <div class="arc-center">
        <div class="arc-value" style="color:${esc(safeColor)}">${esc(displayCenter)}</div>
        ${subText ? `<div class="arc-sub">${esc(subText)}</div>` : ''}
      </div>
    </div>
  `;
}

/**
 * Interactive SVG donut chart for context token breakdown.
 */
export function renderContextDonut(categories, totalTokens) {
  const cats = (Array.isArray(categories) ? categories : []).filter((c) => Number(c?.tokens) > 0);
  const sumCats = cats.reduce((acc, c) => acc + Number(c.tokens), 0);
  const denom = Number(totalTokens) > 0 ? Math.max(Number(totalTokens), sumCats) : sumCats;

  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 62;
  const strokeW = 19;
  const circ = 2 * Math.PI * r;
  const gap = cats.length > 1 ? 2 : 0;

  if (!cats.length || denom <= 0) {
    return `
      <div class="donut-wrap">
        <svg class="donut-svg" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${strokeW}" />
        </svg>
        <div class="donut-center">
          <strong class="mono">0</strong>
          <span>${esc(t('chart.tokensUnit'))}</span>
        </div>
      </div>
    `;
  }

  let accLen = 0;
  const segs = cats
    .map((c) => {
      const val = Number(c.tokens);
      const label = localizeCategoryLabel(c);
      const frac = val / denom;
      const rawLen = frac * circ;
      const segLen = Math.max(cats.length > 1 ? 1.5 : 0, rawLen - gap);
      const offset = -accLen;
      accLen += rawLen;
      const pct = Math.round(frac * 1000) / 10;
      const tip = `${label}\n${fmtNum(val)} tok · ${pct}%`;
      return `<circle class="hover-pt donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${esc(c.color || 'var(--brand-accent)')}" stroke-width="${strokeW}" stroke-dasharray="${segLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" data-tip="${esc(tip)}" />`;
    })
    .join('');

  const legend = cats
    .map((c) => {
      const val = Number(c.tokens);
      const label = localizeCategoryLabel(c);
      const pct = Math.round((val / denom) * 1000) / 10;
      return `
        <span class="legend-item hover-pt" data-tip-color="${esc(c.color || 'var(--brand-accent)')}" data-tip="${esc(`${label}\n${fmtNum(val)} tok · ${pct}%`)}">
          <span class="swatch" style="background:${esc(c.color || 'var(--brand-accent)')}"></span>
          <span>${esc(label)}</span>
          <b class="mono">${pct}%</b>
        </span>
      `;
    })
    .join('');

  return `
    <div class="donut-wrap">
      <svg class="donut-svg" viewBox="0 0 ${size} ${size}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${strokeW}" opacity="0.45" />
        ${segs}
      </svg>
      <div class="donut-center">
        <strong class="mono">${esc(fmtNum(denom))}</strong>
        <span>${esc(t('chart.tokensUnit'))}</span>
      </div>
    </div>
    <div class="legend">${legend}</div>
  `;
}

/**
 * 10x10 waffle grid representing exact 100-cell context apportionment.
 */
export function renderWaffleGrid(categories) {
  const apportioned = apportionGridCells(categories, 100);
  if (!apportioned.length) {
    const emptyCells = Array.from({ length: 100 }, () => '<div class="grid-cell"></div>').join('');
    return `<div class="grid-10x10">${emptyCells}</div>`;
  }

  const cells = [];
  for (const cat of apportioned) {
    const label = localizeCategoryLabel(cat);
    const tip = `${label}\n${fmtNum(cat.tokens)} tok · ${cat.pct}% (${cat.cells}/100)`;
    for (let i = 0; i < cat.cells; i++) {
      cells.push(
        `<div class="grid-cell hover-pt" style="background:${esc(cat.color || 'var(--brand-accent)')}" data-tip="${esc(tip)}"></div>`,
      );
    }
  }
  while (cells.length < 100) {
    cells.push('<div class="grid-cell"></div>');
  }

  const legend = apportioned
    .map((cat) => {
      const label = localizeCategoryLabel(cat);
      return `
      <span class="legend-item hover-pt" data-tip-color="${esc(cat.color || 'var(--brand-accent)')}" data-tip="${esc(`${label}\n${fmtNum(cat.tokens)} tok · ${cat.pct}%`)}">
        <span class="swatch" style="background:${esc(cat.color || 'var(--brand-accent)')}"></span>
        <span>${esc(label)}</span>
        <b class="mono">${cat.cells}%</b>
      </span>
    `;
    })
    .join('');

  return `
    <div class="grid-10x10" role="img" aria-label="${esc(t('chart.waffleAria'))}">${cells.slice(0, 100).join('')}</div>
    <div class="legend">${legend}</div>
  `;
}

/**
 * Smooth cubic Bezier TPS trend chart with null-gap breaking, dashed violet context line,
 * and dashed vertical /compact marker lines whenever s.compactedBefore === true.
 */
export function renderSmoothTrendChart(series) {
  const data = Array.isArray(series) ? series : [];
  if (!data.length) {
    return `<div class="empty-state">${esc(t('chart.noTrend'))}</div>`;
  }

  const W = 560;
  const H = 192;
  const padL = 44;
  const padR = 46;
  const padT = 24;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const tpsVals = data.map((s) => (Number.isFinite(Number(s?.tps)) && Number(s?.tps) > 0 ? Number(s.tps) : null));
  const ctxVals = data.map((s) => (Number.isFinite(Number(s?.contextUsed)) ? Number(s.contextUsed) : null));

  const nonNullTps = tpsVals.filter((v) => v !== null);
  const maxTpsRaw = Math.max(0, ...nonNullTps);
  const sortedTps = [...nonNullTps].sort((a, b) => a - b);
  const medianTps = sortedTps.length ? sortedTps[Math.floor(sortedTps.length / 2)] : 0;
  const scaledMaxTps = medianTps > 0 && maxTpsRaw > medianTps * 5 && maxTpsRaw > 600
    ? medianTps * 3.5
    : maxTpsRaw;
  const maxCtxRaw = Math.max(0, ...ctxVals.filter((v) => v !== null));
  const maxTps = niceCeil(scaledMaxTps || 10);
  const maxCtx = niceCeil(maxCtxRaw || 1000);

  const xAt = (i) => (data.length === 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW);
  const yTps = (v) => baseY - (Math.max(0, Math.min(maxTps, v)) / maxTps) * plotH;
  const yCtx = (v) => baseY - (Math.max(0, Math.min(maxCtx, v)) / maxCtx) * plotH;

  const areaGradId = nextUid('tps-area');

  // Horizontal gridlines & right-aligned Y-axis labels
  const gridSteps = 3;
  const gridSvg = [];
  for (let i = 0; i <= gridSteps; i++) {
    const frac = i / gridSteps;
    const y = baseY - frac * plotH;
    const tpsTick = Math.round(maxTps * frac);
    const ctxTick = fmtNum(maxCtx * frac);
    gridSvg.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="1" stroke-dasharray="${i === 0 ? 'none' : '2 3'}" opacity="${i === 0 ? '0.9' : '0.6'}" />`,
      `<text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--fg-muted)" font-size="9.5" font-family="var(--font-mono)">${tpsTick}</text>`,
    );
    if (maxCtxRaw > 0 && (i === 0 || i === gridSteps)) {
      gridSvg.push(
        `<text x="${W - padR + 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="start" fill="var(--violet)" font-size="9" font-family="var(--font-mono)" opacity="0.88">${esc(ctxTick)}</text>`,
      );
    }
  }

  // Split TPS into contiguous non-null segments so gaps NEVER plunge to 0.
  const tpsSegments = [];
  let curSeg = [];
  for (let i = 0; i < data.length; i++) {
    if (tpsVals[i] !== null) {
      curSeg.push({ x: xAt(i), y: yTps(tpsVals[i]), v: tpsVals[i] });
    } else if (curSeg.length) {
      tpsSegments.push(curSeg);
      curSeg = [];
    }
  }
  if (curSeg.length) tpsSegments.push(curSeg);

  const tpsPathsSvg = tpsSegments
    .map((seg) => {
      if (seg.length === 1) {
        return `<circle cx="${seg[0].x.toFixed(2)}" cy="${seg[0].y.toFixed(2)}" r="3" fill="var(--info)" />`;
      }
      const lineD = buildSmoothPath(seg, padT, baseY);
      const areaD = `${lineD} L ${seg[seg.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${seg[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`;
      return `
        <path d="${areaD}" fill="url(#${areaGradId})" />
        <path d="${lineD}" fill="none" stroke="var(--info)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      `;
    })
    .join('');

  // Context dashed violet segments (also gap-safe)
  const ctxSegments = [];
  let curCtx = [];
  for (let i = 0; i < data.length; i++) {
    if (ctxVals[i] !== null) {
      curCtx.push({ x: xAt(i), y: yCtx(ctxVals[i]) });
    } else if (curCtx.length) {
      ctxSegments.push(curCtx);
      curCtx = [];
    }
  }
  if (curCtx.length) ctxSegments.push(curCtx);

  const ctxPathsSvg = ctxSegments
    .map((seg) => {
      if (seg.length === 1) return '';
      const d = buildSmoothPath(seg, padT, baseY);
      return `<path d="${d}" fill="none" stroke="var(--violet)" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.88" />`;
    })
    .join('');

  // /compact vertical marker lines
  const compactMarkers = data
    .map((s, i) => {
      if (!s?.compactedBefore) return '';
      const x = xAt(i);
      const pillW = 42;
      const pillX = Math.max(padL, Math.min(W - padR - pillW, x - pillW / 2));
      return `
        <g opacity="0.92">
          <line x1="${x.toFixed(1)}" y1="${padT - 6}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="var(--warn)" stroke-width="1.2" stroke-dasharray="3 3" />
          <rect x="${pillX.toFixed(1)}" y="${padT - 17}" width="${pillW}" height="12" rx="6" fill="var(--muted-bg)" stroke="var(--warn)" stroke-width="0.8" />
          <text x="${(pillX + pillW / 2).toFixed(1)}" y="${padT - 8.2}" text-anchor="middle" fill="var(--warn)" font-size="8" font-family="var(--font-mono)" font-weight="600">compact</text>
        </g>
      `;
    })
    .join('');

  // Non-colliding X-axis ticks
  const maxLabels = 7;
  const step = Math.max(1, Math.ceil((data.length - 1) / (maxLabels - 1)));
  const xTickIndices = [];
  for (let i = 0; i < data.length; i += step) xTickIndices.push(i);
  if (data.length > 1 && xTickIndices[xTickIndices.length - 1] !== data.length - 1) {
    const lastIdx = data.length - 1;
    const prevIdx = xTickIndices[xTickIndices.length - 1];
    if (xAt(lastIdx) - xAt(prevIdx) < 34) xTickIndices.pop();
    xTickIndices.push(lastIdx);
  }
  const xLabelsSvg = xTickIndices
    .map((idx, pos) => {
      const anchor = pos === 0 ? 'start' : pos === xTickIndices.length - 1 && data.length > 2 ? 'end' : 'middle';
      const turnNum = data[idx]?.turn ?? idx + 1;
      return `<text x="${xAt(idx).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--fg-muted)" font-size="9.5" font-family="var(--font-mono)">#${turnNum}</text>`;
    })
    .join('');

  // Visible subtle dots + large r="9" invisible hover targets
  const pointsSvg = data
    .map((s, i) => {
      const x = xAt(i);
      const tps = tpsVals[i];
      const y = tps !== null ? yTps(tps) : ctxVals[i] !== null ? yCtx(ctxVals[i]) : baseY;
      const tipLines = [
        `${t('chart.turn', { n: s?.turn ?? i + 1 })}${s?.compactedBefore ? t('chart.afterCompact') : ''}`,
        `${t('chart.speed')}: ${tps !== null ? fmtTps(tps) : t('chart.noMeasure')}`,
        `TTFT: ${fmtSec(s?.ttftSec)}`,
        `${t('chart.context')}: ${fmtNum(s?.contextUsed)} tok`,
        `${t('chart.output')}: ${fmtNum(s?.outputTokens)} tok`,
        `${t('chart.cost')}: ${fmtUsd(s?.cost)}`,
      ];
      const dot =
        tps !== null
          ? `<circle cx="${x.toFixed(1)}" cy="${yTps(tps).toFixed(1)}" r="2.5" fill="var(--info)" stroke="var(--bg)" stroke-width="1" />`
          : '';
      const tipColor = s?.compactedBefore ? 'var(--warn)' : 'var(--info)';
      return `
        ${dot}
        <circle class="hover-pt" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="transparent" data-tip-color="${tipColor}" data-tip="${esc(tipLines.join('\n'))}" />
      `;
    })
    .join('');

  const hasCompact = data.some((s) => s?.compactedBefore);

  return `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="${areaGradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--info)" stop-opacity="0.24" />
            <stop offset="100%" stop-color="var(--info)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg.join('')}
        ${compactMarkers}
        ${ctxPathsSvg}
        ${tpsPathsSvg}
        ${xLabelsSvg}
        ${pointsSvg}
      </svg>
    </div>
    <div class="legend">
      <span class="legend-item"><span class="swatch" style="background:var(--info)"></span>${esc(t('chart.legendSpeed'))}</span>
      <span class="legend-item"><span class="swatch" style="background:var(--violet)"></span>${esc(t('chart.legendContext'))}</span>
      ${hasCompact ? `<span class="legend-item"><span class="swatch" style="background:var(--warn)"></span>${esc(t('chart.legendCompact'))}</span>` : ''}
    </div>
  `;
}

/**
 * Responsive SVG bar chart supporting up to 90+ buckets without clipping.
 * - metric === 'tokens': stacked bars (input / cache / output) with legend
 * - metric === 'cost': violet bars with dashed horizontal average cost line
 */
export function renderStackedBarChart(buckets, metric = 'tokens') {
  const list = Array.isArray(buckets) ? buckets : [];
  if (!list.length) {
    return `<div class="empty-state">${esc(t('chart.noBuckets'))}</div>`;
  }

  const isCost = metric === 'cost';
  const W = 560;
  const H = 196;
  const padL = 52;
  const padR = 14;
  const padT = 20;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const n = list.length;
  const slot = plotW / n;
  const barGap = slot > 8 ? Math.min(4, slot * 0.28) : slot > 3 ? 1 : slot > 1.8 ? 0.45 : 0.15;
  const barW = Math.max(0.8, slot - barGap);

  const values = list.map((b) => {
    if (isCost) return Math.max(0, Number(b?.cost) || 0);
    const inp = Math.max(0, Number(b?.input) || 0);
    const cache = Math.max(0, Number(b?.cache) || 0);
    const out = Math.max(0, Number(b?.output) || 0);
    return Math.max(inp + cache + out, Number(b?.totalTokens) || 0);
  });

  const maxRaw = Math.max(0, ...values);
  const maxVal = isCost ? (maxRaw > 0 ? niceCeil(maxRaw * 1.05) : 0.01) : niceCeil(maxRaw || 100);
  const yAt = (v) => baseY - (Math.max(0, Math.min(maxVal, v)) / maxVal) * plotH;

  // Gridlines + right-aligned Y-axis labels
  const gridSteps = 3;
  const gridSvg = [];
  for (let i = 0; i <= gridSteps; i++) {
    const frac = i / gridSteps;
    const y = baseY - frac * plotH;
    const rawTick = maxVal * frac;
    const label = isCost ? fmtUsd(rawTick) : fmtNum(rawTick);
    gridSvg.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="1" stroke-dasharray="${i === 0 ? 'none' : '2 3'}" opacity="${i === 0 ? '0.9' : '0.6'}" />`,
      `<text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--fg-muted)" font-size="9.5" font-family="var(--font-mono)">${esc(label)}</text>`,
    );
  }

  // Average dashed line for cost view (with high-contrast pill backdrop)
  let avgLineSvg = '';
  if (isCost && n > 0) {
    const sumCost = values.reduce((a, b) => a + b, 0);
    const avg = sumCost / n;
    if (avg > 0) {
      const yAvg = yAt(avg);
      const avgText = t('chart.avgPrefix', { val: fmtUsd(avg) });
      const pillW = Math.max(46, avgText.length * 5.6 + 10);
      const pillH = 14;
      const pillX = W - padR - pillW;
      const pillY = Math.max(2, yAvg - pillH - 3);
      avgLineSvg = `
        <line x1="${padL}" y1="${yAvg.toFixed(1)}" x2="${W - padR}" y2="${yAvg.toFixed(1)}" stroke="var(--violet)" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.85" />
        <rect x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="4" fill="var(--bg)" fill-opacity="0.94" stroke="var(--violet)" stroke-opacity="0.5" stroke-width="0.9" />
        <text x="${(pillX + pillW / 2).toFixed(1)}" y="${(pillY + 10).toFixed(1)}" text-anchor="middle" fill="var(--violet)" font-size="9" font-weight="600" font-family="var(--font-mono)">${esc(avgText)}</text>
      `;
    }
  }

  // Bars + full-height invisible hover targets
  const rx = barW >= 4 ? Math.min(2.5, barW / 3) : 0;
  const barsSvg = list
    .map((b, i) => {
      const slotX = padL + i * slot;
      const x = slotX + barGap / 2;
      const reqCount = Number(b?.requests) || 0;
      const reqLabel = `${reqCount} ${plEn(reqCount, 'zapytanie', 'zapytania', 'zapytań', 'request', 'requests')}`;

      if (isCost) {
        const c = Math.max(0, Number(b?.cost) || 0);
        const h = c > 0 ? Math.max(1.5, baseY - yAt(c)) : 0;
        const y = baseY - h;
        const tip = `${b?.label || b?.key || ''}\n${t('chart.cost')}: ${fmtUsd(c)}\n${t('chart.activity')}: ${reqLabel}`;
        return `
          ${h > 0 ? `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${h.toFixed(2)}" rx="${rx}" fill="var(--violet)" opacity="0.9" />` : ''}
          <rect class="hover-pt" x="${slotX.toFixed(2)}" y="${padT}" width="${slot.toFixed(2)}" height="${plotH}" fill="transparent" data-tip-color="var(--violet)" data-tip="${esc(tip)}" />
        `;
      }

      const inp = Math.max(0, Number(b?.input) || 0);
      const cache = Math.max(0, Number(b?.cache) || 0);
      const out = Math.max(0, Number(b?.output) || 0);
      const total = inp + cache + out;

      let curTop = baseY;
      const rects = [];
      const segments = [
        { val: inp, color: 'var(--brand-accent)' },
        { val: cache, color: 'var(--ok)' },
        { val: out, color: 'var(--info)' },
      ];
      for (const seg of segments) {
        if (seg.val <= 0) continue;
        const h = (seg.val / maxVal) * plotH;
        const clampedH = Math.max(0.8, h);
        const y = Math.max(padT, curTop - clampedH);
        const drawH = Math.max(0, curTop - y);
        rects.push(
          `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${drawH.toFixed(2)}" fill="${seg.color}" />`,
        );
        curTop = y;
      }

      const tip = [
        b?.label || b?.key || '',
        `${t('chart.total')}: ${fmtNum(total)} tok`,
        `${t('chart.input')}: ${fmtNum(inp)}`,
        `${t('chart.cache')}: ${fmtNum(cache)}`,
        `${t('chart.output')}: ${fmtNum(out)}`,
        `${t('chart.cost')}: ${fmtUsd(b?.cost)}`,
        reqLabel,
      ].join('\n');

      return `
        ${rects.join('')}
        <rect class="hover-pt" x="${slotX.toFixed(2)}" y="${padT}" width="${slot.toFixed(2)}" height="${plotH}" fill="transparent" data-tip-color="var(--brand-accent)" data-tip="${esc(tip)}" />
      `;
    })
    .join('');

  // Non-colliding X-axis ticks (always keep right-aligned last tick)
  const minLabelSpacing = 54;
  const stride = Math.max(1, Math.ceil(minLabelSpacing / Math.max(1, slot)));
  const tickIdx = [];
  for (let i = 0; i < n; i += stride) tickIdx.push(i);
  if (n > 1 && tickIdx[tickIdx.length - 1] !== n - 1) {
    const lastCenter = padL + (n - 0.5) * slot;
    const prevCenter = padL + (tickIdx[tickIdx.length - 1] + 0.5) * slot;
    if (lastCenter - prevCenter < 48) tickIdx.pop();
    tickIdx.push(n - 1);
  }

  const xLabelsSvg = tickIdx
    .map((idx, pos) => {
      const isFirst = pos === 0;
      const isLast = pos === tickIdx.length - 1;
      const x = isFirst ? padL : isLast && n > 1 ? W - padR : padL + (idx + 0.5) * slot;
      const anchor = isFirst ? 'start' : isLast && n > 1 ? 'end' : 'middle';
      return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--fg-muted)" font-size="9.5" font-family="var(--font-mono)">${esc(list[idx]?.label || '')}</text>`;
    })
    .join('');

  const legend = isCost
    ? `<div class="legend"><span class="legend-item"><span class="swatch" style="background:var(--violet)"></span>${esc(t('chart.legendCost'))}</span></div>`
    : `<div class="legend">
        <span class="legend-item"><span class="swatch" style="background:var(--brand-accent)"></span>${esc(t('chart.input'))}</span>
        <span class="legend-item"><span class="swatch" style="background:var(--ok)"></span>${esc(t('chart.cache'))}</span>
        <span class="legend-item"><span class="swatch" style="background:var(--info)"></span>${esc(t('chart.output'))}</span>
      </div>`;

  return `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        ${gridSvg.join('')}
        ${barsSvg}
        ${avgLineSvg}
        ${xLabelsSvg}
      </svg>
    </div>
    ${legend}
  `;
}

/**
 * Circular SVG donut gauge for 5h / weekly quota limits.
 */
export function renderQuotaDonut({
  remainingPct,
  color = 'var(--ok)',
  title = '',
  subtitle = '',
  disabled = false,
} = {}) {
  const hasVal = !disabled && remainingPct !== null && remainingPct !== undefined && Number.isFinite(Number(remainingPct));
  const pct = hasVal ? Math.max(0, Math.min(100, Number(remainingPct))) : 0;
  const drawColor = hasVal ? String(color || 'var(--ok)') : 'var(--fg-muted)';
  const size = 112;
  const cx = size / 2;
  const cy = size / 2;
  const r = 44;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);
  const centerLabel = hasVal ? `${Math.round(pct)}%` : '—';

  const activeCircle =
    hasVal && pct > 0.2
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${esc(drawColor)}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" style="filter:drop-shadow(0 0 5px color-mix(in srgb, ${esc(drawColor)} 40%, transparent));transition:stroke-dashoffset .45s cubic-bezier(.23,1,.32,1);" />`
      : '';

  return `
    <div class="quota-donut-card">
      <div class="donut-wrap" role="img" aria-label="${esc(title)}: ${esc(centerLabel)}">
        <svg class="donut-svg" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--track)" stroke-width="9" />
          ${activeCircle}
        </svg>
        <div class="donut-center">
          <strong class="mono" style="color:${esc(drawColor)}">${esc(centerLabel)}</strong>
          ${hasVal ? `<span>${esc(t('chart.free'))}</span>` : ''}
        </div>
      </div>
      ${title ? `<div class="quota-donut-title">${esc(title)}</div>` : ''}
      ${subtitle ? `<div class="quota-donut-sub">${esc(subtitle)}</div>` : ''}
    </div>
  `;
}

function statusPillHtml(status, mode) {
  if (mode === 'advanced') {
    if (status === 'running') {
      return '<span class="status-pill live"><span class="live-dot-sm"></span>LIVE</span>';
    }
    if (status === 'killed' || status === 'done') {
      return '<span class="status-pill done">DONE</span>';
    }
    return '<span class="status-pill idle">IDLE</span>';
  }
  const st = humanStatusCopy(status);
  const dot = st.tone === 'live' ? '<span class="live-dot-sm"></span>' : '';
  return `<span class="status-pill ${st.tone}">${dot}${esc(st.label)}</span>`;
}

function fmtTimeShort(ms) {
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleTimeString(getLocaleTag(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Compact parallel execution Gantt timeline for subagents sorted chronologically (ASC).
 */
export function renderAgentTimelineGantt(subagents) {
  const list = Array.isArray(subagents) ? subagents : [];
  const now = Date.now();

  const entries = list
    .map((s, idx) => {
      const startMs = s?.createdTime ? Date.parse(s.createdTime) : NaN;
      if (!Number.isFinite(startMs)) return null;
      const isRunning = s?.status === 'running';
      const parsedEnd = s?.lastModifiedTime ? Date.parse(s.lastModifiedTime) : NaN;
      const durHintMs =
        s?.durationSec !== null &&
        s?.durationSec !== undefined &&
        String(s.durationSec).trim() !== '' &&
        Number.isFinite(Number(s.durationSec)) &&
        Number(s.durationSec) > 0
          ? Number(s.durationSec) * 1000
          : 0;
      const rawEnd = isRunning ? now : Number.isFinite(parsedEnd) ? parsedEnd : startMs + (durHintMs || 1000);
      const endMs = Math.max(startMs, rawEnd);
      return { s, idx, startMs, endMs, isRunning };
    })
    .filter(Boolean)
    .sort((a, b) => a.startMs - b.startMs || a.idx - b.idx);

  if (!entries.length) {
    return `<div class="empty-state">${esc(t('chart.noGantt'))}</div>`;
  }

  const minStart = Math.min(...entries.map((e) => e.startMs));
  const maxEnd = Math.max(...entries.map((e) => e.endMs));
  const spanMs = Math.max(1000, maxEnd - minStart);
  const spanSec = spanMs / 1000;
  const midLabel = fmtDuration(spanSec / 2);
  const endLabel = fmtDuration(spanSec);

  const rowsHtml = entries
    .map(({ s, idx, startMs, endMs, isRunning }) => {
      const meta = agentTypeMeta(s?.agentType);
      const roleTitle = s?.title ? localizeConvTitle(s.title) : t('chart.subagentN', { n: idx + 1 });
      const rawLeftPct = ((startMs - minStart) / spanMs) * 100;
      const rawWidthPct = ((endMs - startMs) / spanMs) * 100;
      const widthPct = Math.min(100, Math.max(3, rawWidthPct));
      const leftPct = Math.max(0, Math.min(100 - widthPct, rawLeftPct));

      const hasDurationSec =
        s?.durationSec !== null &&
        s?.durationSec !== undefined &&
        String(s.durationSec).trim() !== '' &&
        Number.isFinite(Number(s.durationSec)) &&
        Number(s.durationSec) >= 0;
      const durText = hasDurationSec
        ? fmtDuration(s.durationSec)
        : fmtDuration(Math.max(0, (endMs - startMs) / 1000));

      const activity = formatSubagentActivity(s).trim();
      const costText = fmtUsd(s?.costUsd);
      const tipLines = [
        roleTitle,
        `${t('chart.type')}: ${meta.label}`,
        `${t('chart.model')}: ${s?.model || '—'}`,
        `${t('chart.start')}: ${fmtTimeShort(startMs)}`,
        `${t('chart.duration')}: ${durText}${isRunning ? ' (live)' : ''}`,
        activity ? `${t('chart.activity')}: ${activity}` : '',
        `${t('chart.cost')}: ${costText}`,
      ].filter(Boolean);

      return `
        <div class="gantt-row hover-pt" data-open-conv="${esc(s?.id || '')}" data-tip-color="${esc(meta.color)}" data-tip="${esc(tipLines.join('\n'))}" role="button" tabindex="0">
          <div class="gantt-label">
            <span class="swatch" style="background:${esc(meta.color)}" aria-hidden="true"></span>
            <span class="gantt-label-text">${esc(roleTitle)}</span>
          </div>
          <div class="gantt-track" aria-hidden="true">
            <div class="gantt-bar${isRunning ? ' is-running' : ''}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;background:${esc(meta.color)}"></div>
          </div>
          <div class="gantt-dur mono">${esc(durText)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="gantt-wrap" role="region" aria-label="${esc(t('chart.ganttAria'))}">
      <div class="gantt-axis">
        <span></span>
        <div class="gantt-axis-ticks mono">
          <span>0s</span>
          <span>${esc(midLabel)}</span>
          <span>${esc(endLabel)}</span>
        </div>
        <span></span>
      </div>
      ${rowsHtml}
    </div>
  `;
}

/**
 * Visual agent topology node graph: Root card at top -> animated SVG Bezier connectors
 * -> responsive subagent cards below (capped cleanly at 4 nodes).
 */
export function renderAgentTopology({
  root = {},
  subagents = [],
  newIds,
  justFinishedIds,
  mode = 'basic',
} = {}) {
  const subs = Array.isArray(subagents) ? subagents : [];
  const visibleSubs = subs.slice(0, 4);
  const hiddenCount = subs.length - visibleSubs.length;
  const isPro = mode === 'advanced';
  const newSet = newIds instanceof Set ? newIds : new Set(Array.isArray(newIds) ? newIds : []);
  const doneSet =
    justFinishedIds instanceof Set
      ? justFinishedIds
      : new Set(Array.isArray(justFinishedIds) ? justFinishedIds : []);

  const rootStatus = root.status || 'idle';
  const rootShare = Math.max(0, Math.min(100, Number(root.tokenSharePct ?? root.sharePct ?? 100) || 0));
  const rootTitle = isPro
    ? (root.title ? localizeConvTitle(root.title) : t('chart.mainAgent'))
    : t('chart.mainAssistant');
  const rootDur = root.durationSec !== null && root.durationSec !== undefined ? fmtDuration(root.durationSec) : '';

  const rootMeta = isPro
    ? [
        root.model ? esc(root.model) : '',
        Number.isFinite(Number(root.turns))
          ? `${esc(root.turns)} ${plEn(root.turns, 'tura', 'tury', 'tur', 'turn', 'turns')}`
          : '',
        `${esc(Math.round(rootShare))}% tok`,
        root.costUsd !== undefined ? esc(fmtUsd(root.costUsd)) : '',
        rootDur && rootDur !== '—' ? esc(rootDur) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : [
        rootDur && rootDur !== '—' ? `${esc(t('chart.duration'))}: ${esc(rootDur)}` : '',
        subs.length > 0 ? esc(t('chart.workShare', { pct: Math.round(rootShare) })) : esc(t('chart.leadsChat')),
      ]
        .filter(Boolean)
        .join(' · ');

  const rootOpenAttr = root.id ? ` data-open-conv="${esc(root.id)}"` : '';
  const rootHtml = `
    <div class="topo-root${rootStatus === 'running' ? ' is-running' : ''}"${rootOpenAttr}>
      <div class="topo-node-head">
        <span class="topo-node-title">${esc(rootTitle)}</span>
        ${statusPillHtml(rootStatus, mode)}
      </div>
      <div class="topo-node-meta">${rootMeta}</div>
      ${
        subs.length > 0
          ? `<div class="topo-node-bar"><div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round(rootShare))}%;background:var(--brand-accent)"></div></div></div>`
          : ''
      }
    </div>
  `;

  if (!visibleSubs.length) {
    return `<div class="topo-wrap">${rootHtml}</div>`;
  }

  // Find the lowest running branch so the main bus spine glows down to it.
  let lastRunningIdx = -1;
  visibleSubs.forEach((s, idx) => {
    if (s?.status === 'running') lastRunningIdx = idx;
  });
  const anyRunning = lastRunningIdx >= 0;

  const branchesHtml = visibleSubs
    .map((s, idx) => {
      const status = s?.status || 'idle';
      const isRunning = status === 'running';
      const isDone = status === 'killed' || status === 'done';
      const isFirst = idx === 0;
      const isLast = idx === visibleSubs.length - 1;
      const spineTopPowered = idx <= lastRunningIdx;
      const spineBottomPowered = idx < lastRunningIdx;

      const share = Math.max(0, Math.min(100, Number(s?.tokenSharePct) || 0));
      const meta = agentTypeMeta(s?.agentType);
      const classes = ['topo-node'];
      if (isRunning) classes.push('is-running');
      if (newSet.has(s?.id)) classes.push('is-new');
      if (doneSet.has(s?.id)) classes.push('is-just-done');

      const dur = fmtDuration(s?.durationSec);
      const activity = formatSubagentActivity(s).trim();
      const barColor = isRunning ? 'var(--info)' : isDone ? 'var(--ok)' : 'var(--brand-accent)';
      const activityHtml = activity ? `<div class="topo-node-activity">${esc(activity)}</div>` : '';

      const elbowStateCls = isRunning ? 'is-live' : isDone ? 'is-done' : 'is-idle';
      const railHtml = `
        <div class="topo-rail${isFirst ? ' is-first' : ''}${isLast ? ' is-last' : ''}" aria-hidden="true">
          <span class="topo-spine-top${spineTopPowered ? ' is-powered' : ''}"></span>
          ${!isLast ? `<span class="topo-spine-bottom${spineBottomPowered ? ' is-powered' : ''}"></span>` : ''}
          <svg class="topo-elbow ${elbowStateCls}" viewBox="0 0 18 16" fill="none">
            <path class="topo-elbow-base" d="M 1 0 L 1 4 Q 1 12 9 12 L 15 12" />
            ${isRunning ? '<path class="topo-elbow-flow" d="M 1 0 L 1 4 Q 1 12 9 12 L 15 12" />' : ''}
            <circle class="topo-port" cx="15" cy="12" r="2.6" />
          </svg>
        </div>
      `;

      let cardHtml = '';
      if (!isPro) {
        const friendlyTitle = s?.title ? localizeConvTitle(s.title) : t('chart.helperN', { n: idx + 1 });
        const metaParts = [
          dur !== '—' ? `${t('chart.duration')}: ${dur}` : '',
          `${t('chart.share')}: ${Math.round(share)}%`,
        ].filter(Boolean);
        const tip = [
          friendlyTitle,
          `${t('chart.type')}: ${meta.label}`,
          `${t('chart.status')}: ${humanStatusCopy(status).label}`,
          activity ? `${t('chart.step')}: ${activity}` : '',
          dur !== '—' ? `${t('chart.workTime')}: ${dur}` : '',
          t('chart.clickToInspect'),
        ]
          .filter(Boolean)
          .join('\n');

        cardHtml = `
          <div class="${classes.join(' ')} hover-pt" data-open-conv="${esc(s?.id || '')}" data-tip-color="${esc(meta.color)}" data-tip="${esc(tip)}" role="button" tabindex="0">
            <div class="topo-node-head">
              <span class="topo-node-title">
                <span class="topo-node-icon" style="color:${esc(meta.color)}">${meta.iconSvg}</span>
                <span>${esc(friendlyTitle)}</span>
              </span>
              ${statusPillHtml(status, 'basic')}
            </div>
            ${activityHtml}
            <div class="topo-node-meta">${esc(metaParts.join(' · '))}</div>
            <div class="topo-node-bar">
              <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round(share))}%;background:${barColor}"></div></div>
            </div>
          </div>
        `;
      } else {
        const proTitle = s?.title ? localizeConvTitle(s.title) : t('chart.subagentN', { n: idx + 1 });
        const turnsTxt = `${s?.turns ?? 0} ${plEn(s?.turns ?? 0, 'tura', 'tury', 'tur', 'turn', 'turns')}`;
        const tip = [
          proTitle,
          `${t('chart.type')}: ${meta.label}`,
          `${t('chart.model')}: ${s?.model || '—'}`,
          activity ? `${t('chart.step')}: ${activity}` : '',
          `${t('chart.tokens')}: ${fmtNum(s?.totalTokens)} (${share}%)`,
          `Cache: ${s?.cacheRatePct ?? 0}%`,
          `${t('chart.savings')}: ${fmtUsd(s?.cacheSavingsUsd)}`,
          `${t('chart.avgTps')}: ${fmtTps(s?.avgTps)}`,
          `${t('chart.cost')}: ${fmtUsd(s?.costUsd)} (${s?.costSharePct ?? 0}%)`,
          `${t('chart.duration')}: ${dur}`,
        ]
          .filter(Boolean)
          .join('\n');

        cardHtml = `
          <div class="${classes.join(' ')} hover-pt" data-open-conv="${esc(s?.id || '')}" data-tip-color="${esc(meta.color)}" data-tip="${esc(tip)}" role="button" tabindex="0">
            <div class="topo-node-head">
              <span class="topo-node-title">
                <span class="topo-node-icon" style="color:${esc(meta.color)}">${meta.iconSvg}</span>
                <span>${esc(proTitle)}</span>
              </span>
              ${statusPillHtml(status, 'advanced')}
            </div>
            ${activityHtml}
            <div class="topo-node-meta mono">${esc(s?.model || '—')} · ${esc(turnsTxt)} · ${esc(Math.round(share))}% · ${esc(fmtUsd(s?.costUsd))}${dur !== '—' ? ` · ${esc(dur)}` : ''}</div>
            <div class="topo-node-bar">
              <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round(share))}%;background:${barColor}"></div></div>
            </div>
          </div>
        `;
      }

      return `
        <div class="topo-branch${isFirst ? ' is-first' : ''}${isLast ? ' is-last' : ''}${isRunning ? ' is-running' : ''}">
          ${railHtml}
          ${cardHtml}
        </div>
      `;
    })
    .join('');

  const overflowNote =
    hiddenCount > 0 ? `<div class="card-note">${esc(t('chart.moreBelow', { n: hiddenCount }))}</div>` : '';

  return `
    <div class="topo-wrap${anyRunning ? ' has-live-branch' : ''}">
      ${rootHtml}
      <div class="topo-branch-list">
        ${branchesHtml}
      </div>
      ${overflowNote}
    </div>
  `;
}
