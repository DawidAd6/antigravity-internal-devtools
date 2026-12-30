const ROW_LINE_RE = /^([^:]{1,30}):\s*(.+)$/;
const TRANSPARENT_RGBA_RE = /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*0(?:\.0+)?\s*\)$/i;
const SIMPLE_COLOR_RE = /^(?:#[0-9a-f]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|oklch\([^)]+\)|color-mix\([^)]+\)|var\(--[^)]+\)|[a-z]+)$/i;

const SHOW_DELAY_MS = 65;
const GRACE_MS = 120;

export function parseTooltipData(rawText) {
  const lines = String(rawText ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { title: '', rows: [], notes: [] };
  }

  const title = lines[0];
  const rows = [];
  const notes = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    const match = ROW_LINE_RE.exec(line);
    if (match) {
      rows.push({ key: match[1].trim(), value: match[2].trim() });
    } else {
      notes.push(line);
    }
  }

  return { title, rows, notes };
}

function normalizeAccentColor(raw) {
  if (!raw) return '';
  const val = String(raw).trim();
  if (!val) return '';
  const lower = val.toLowerCase();
  if (
    lower === 'none' ||
    lower === 'transparent' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset' ||
    lower === 'currentcolor' ||
    TRANSPARENT_RGBA_RE.test(val) ||
    lower.includes('url(') ||
    lower.includes('gradient(')
  ) {
    return '';
  }
  return SIMPLE_COLOR_RE.test(val) ? val : '';
}

function detectAccentColor(target) {
  if (!target) return '';

  const candidates = [
    target.dataset ? target.dataset.tipColor : '',
    target.style ? target.style.backgroundColor : '',
    target.style ? target.style.background : '',
    typeof target.getAttribute === 'function' ? target.getAttribute('stroke') : '',
    typeof target.getAttribute === 'function' ? target.getAttribute('fill') : '',
  ];

  for (const candidate of candidates) {
    const valid = normalizeAccentColor(candidate);
    if (valid) return valid;
  }

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const cssVar = window.getComputedStyle(target).getPropertyValue('--tip-accent');
      const valid = normalizeAccentColor(cssVar);
      if (valid) return valid;
    } catch {
      // Ignore detached or non-Element nodes
    }
  }

  return '';
}

function buildTooltipFragment(data, accentColor) {
  const frag = document.createDocumentFragment();

  const arrow = document.createElement('div');
  arrow.className = 'tip-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  frag.appendChild(arrow);

  const head = document.createElement('div');
  head.className = 'tip-head';

  if (accentColor) {
    const dot = document.createElement('span');
    dot.className = 'tip-dot';
    dot.style.background = accentColor;
    head.appendChild(dot);
  }

  const titleEl = document.createElement('span');
  titleEl.className = 'tip-title';
  titleEl.textContent = data.title;
  head.appendChild(titleEl);
  frag.appendChild(head);

  if (data.rows.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'tip-grid';
    for (const row of data.rows) {
      const rowEl = document.createElement('div');
      rowEl.className = 'tip-row';

      const keyEl = document.createElement('span');
      keyEl.className = 'tip-key';
      keyEl.textContent = row.key;

      const valEl = document.createElement('span');
      valEl.className = 'tip-val';
      valEl.textContent = row.value;

      rowEl.appendChild(keyEl);
      rowEl.appendChild(valEl);
      grid.appendChild(rowEl);
    }
    frag.appendChild(grid);
  }

  if (data.notes.length > 0) {
    const notesWrap = document.createElement('div');
    notesWrap.className = 'tip-notes';
    for (const note of data.notes) {
      const noteEl = document.createElement('div');
      noteEl.className = 'tip-note';
      noteEl.textContent = note;
      notesWrap.appendChild(noteEl);
    }
    frag.appendChild(notesWrap);
  }

  return frag;
}

export function initTooltips({ container, tooltipEl } = {}) {
  if (!container || !tooltipEl) {
    return { hide() {} };
  }

  let showTimer = null;
  let visible = false;
  let activeTarget = null;
  let escDismissedTarget = null;
  let lastClosedAt = 0;
  let lastAnchorX = 0;
  let lastAnchorY = 0;

  function findTarget(node) {
    if (!node || typeof node.closest !== 'function') return null;
    const el = node.closest('.hover-pt, [data-tip]');
    if (!el || !container.contains(el)) return null;
    const raw = el.getAttribute('data-tip');
    if (!raw || !raw.trim()) return null;
    return el;
  }

  function clearShowTimer() {
    if (showTimer !== null) {
      clearTimeout(showTimer);
      showTimer = null;
    }
  }

  function isWarm() {
    return visible || (lastClosedAt > 0 && Date.now() - lastClosedAt <= GRACE_MS);
  }

  function positionAt(anchorX, anchorY) {
    const rect = tooltipEl.getBoundingClientRect();
    const tw = tooltipEl.offsetWidth || rect.width || 0;
    const th = tooltipEl.offsetHeight || rect.height || 0;
    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const margin = 8;

    let top = anchorY - th - 12;
    let isBelow = false;
    if (top < margin) {
      top = anchorY + 14;
      isBelow = true;
    }

    const maxLeft = Math.max(margin, vw - tw - margin);
    const left = Math.max(margin, Math.min(anchorX - tw / 2, maxLeft));
    const rawArrowX = anchorX - left;
    const arrowX = tw > 28 ? Math.max(14, Math.min(rawArrowX, tw - 14)) : Math.round(tw / 2);

    tooltipEl.classList.toggle('is-below', isBelow);
    tooltipEl.style.left = `${Math.round(left)}px`;
    tooltipEl.style.top = `${Math.round(top)}px`;
    tooltipEl.style.setProperty('--tip-arrow-x', `${Math.round(arrowX)}px`);
  }

  function hideTooltip(keepWarm = false) {
    clearShowTimer();
    if (visible && keepWarm) {
      lastClosedAt = Date.now();
    } else if (!keepWarm) {
      lastClosedAt = 0;
    }
    visible = false;
    activeTarget = null;
    tooltipEl.classList.remove('is-visible', 'is-below');
    tooltipEl.setAttribute('aria-hidden', 'true');
    tooltipEl.hidden = true;
  }

  function showNow(target, anchorX, anchorY) {
    clearShowTimer();
    const raw = target.getAttribute('data-tip');
    const data = parseTooltipData(raw);
    if (!data.title && data.rows.length === 0 && data.notes.length === 0) {
      hideTooltip(false);
      return;
    }

    lastAnchorX = anchorX;
    lastAnchorY = anchorY;

    if (!visible || activeTarget !== target) {
      const accent = detectAccentColor(target);
      tooltipEl.textContent = '';
      tooltipEl.appendChild(buildTooltipFragment(data, accent));
      activeTarget = target;
    }

    tooltipEl.hidden = false;
    tooltipEl.setAttribute('aria-hidden', 'false');
    positionAt(anchorX, anchorY);
    tooltipEl.classList.add('is-visible');
    visible = true;
  }

  function getElementAnchor(target) {
    const rect = target.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  function scheduleShow(target, anchorX, anchorY) {
    clearShowTimer();
    if (isWarm()) {
      showNow(target, anchorX, anchorY);
    } else {
      activeTarget = target;
      showTimer = setTimeout(() => {
        showTimer = null;
        if (activeTarget === target) {
          showNow(target, lastAnchorX, lastAnchorY);
        }
      }, SHOW_DELAY_MS);
    }
  }

  container.addEventListener('mouseover', (ev) => {
    const target = findTarget(ev.target);
    if (!target) return;

    if (escDismissedTarget && escDismissedTarget !== target) {
      escDismissedTarget = null;
    }
    if (target === escDismissedTarget) return;

    lastAnchorX = ev.clientX;
    lastAnchorY = ev.clientY;

    if (visible && activeTarget === target) {
      positionAt(lastAnchorX, lastAnchorY);
      return;
    }

    scheduleShow(target, lastAnchorX, lastAnchorY);
  });

  container.addEventListener('mousemove', (ev) => {
    const target = findTarget(ev.target);
    if (!target) return;

    if (target === escDismissedTarget) return;

    lastAnchorX = ev.clientX;
    lastAnchorY = ev.clientY;

    if (visible && activeTarget === target) {
      positionAt(lastAnchorX, lastAnchorY);
    } else if (!visible && showTimer === null) {
      scheduleShow(target, lastAnchorX, lastAnchorY);
    }
  });

  container.addEventListener('mouseout', (ev) => {
    const target = findTarget(ev.target);
    if (target && target === escDismissedTarget) {
      if (!ev.relatedTarget || !target.contains(ev.relatedTarget)) {
        escDismissedTarget = null;
      }
    }
    if (!activeTarget) return;
    if (!target || target !== activeTarget) return;
    if (ev.relatedTarget && activeTarget.contains(ev.relatedTarget)) return;

    const nextTarget = findTarget(ev.relatedTarget);
    if (nextTarget && nextTarget !== activeTarget) {
      return;
    }
    hideTooltip(true);
  });

  container.addEventListener('focusin', (ev) => {
    const target = findTarget(ev.target);
    if (!target) return;
    escDismissedTarget = null;
    const anchor = getElementAnchor(target);
    showNow(target, anchor.x, anchor.y);
  });

  container.addEventListener('focusout', (ev) => {
    if (!activeTarget) return;
    if (ev.relatedTarget && activeTarget.contains(ev.relatedTarget)) return;
    hideTooltip(false);
  });

  function onDismiss() {
    hideTooltip(false);
  }

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && (visible || showTimer !== null)) {
      escDismissedTarget = activeTarget;
      hideTooltip(false);
    }
  });

  window.addEventListener('scroll', onDismiss, { capture: true, passive: true });
  window.addEventListener('resize', onDismiss, { passive: true });
  window.addEventListener('blur', onDismiss);
  document.addEventListener('pointerdown', onDismiss, { passive: true });

  return {
    hide() {
      hideTooltip(false);
    },
  };
}
