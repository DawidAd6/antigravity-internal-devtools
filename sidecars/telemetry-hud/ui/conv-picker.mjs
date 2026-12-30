import { plEn, t } from './i18n.mjs';
import { agentTypeMeta, localizeConvTitle } from './formatters.mjs';

const CHAT_ICON_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.2A2.2 2.2 0 0 1 4.7 2h6.6a2.2 2.2 0 0 1 2.2 2.2v4.6a2.2 2.2 0 0 1-2.2 2.2H7l-3.2 2.4c-.4.3-.9 0-.9-.5V11h-.2A2.2 2.2 0 0 1 2.5 8.8V4.2z"/></svg>';

const CHECK_ICON_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3 3.1 6.6-6.8"/></svg>';

const SUB_CHEVRON_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';

function calcCtxPct(c) {
  if (!c) return null;
  const used = c.contextUsed;
  const max = c.contextMax;
  if (used === null || used === undefined || max === null || max === undefined) return null;
  const u = Number(used);
  const m = Number(max);
  if (!Number.isFinite(u) || !Number.isFinite(m) || m <= 0) return null;
  const oneDec = Number(Math.min(100, (u / m) * 100).toFixed(1));
  return Math.max(0, Math.min(100, Math.round(oneDec)));
}

function ctxToneClass(pct) {
  if (pct >= 85) return 'tone-danger';
  if (pct >= 72) return 'tone-warn';
  return 'tone-ok';
}

function formatTurnsLabel(c, mode) {
  const turns = Math.max(0, Math.trunc(Number(c?.turns) || 0));
  if (mode === 'advanced') {
    return `${turns} ${plEn(turns, 'tura', 'tury', 'tur', 'turn', 'turns')}`;
  }
  return `${turns} ${plEn(turns, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'reply', 'replies')}`;
}

function formatTriggerSub(c, mode) {
  if (!c) return '';
  if (mode === 'advanced') {
    const parts = [];
    if (c.model) parts.push(String(c.model));
    parts.push(formatTurnsLabel(c, 'advanced'));
    return parts.join(' · ');
  }
  const parts = [];
  if (c.status === 'running') parts.push(t('picker.workingNow'));
  parts.push(formatTurnsLabel(c, 'basic'));
  return parts.join(' · ');
}

function formatItemMeta(c, mode) {
  if (!c) return '';
  if (mode === 'advanced') {
    const parts = [];
    if (c.model) parts.push(String(c.model));
    parts.push(formatTurnsLabel(c, 'advanced'));
    return parts.join(' · ');
  }
  const parts = [];
  if (c.status === 'running') parts.push(t('picker.workingNow'));
  parts.push(formatTurnsLabel(c, 'basic'));
  return parts.join(' · ');
}

function renderLeadContent(el, c) {
  el.textContent = '';
  el.style.color = '';
  if (c && c.status === 'running') {
    const dot = document.createElement('span');
    dot.className = 'picker-live-dot';
    dot.setAttribute('aria-hidden', 'true');
    el.appendChild(dot);
    return;
  }
  if (c && c.isSubagent) {
    const meta = agentTypeMeta(c.agentType);
    el.style.color = meta.color;
    // Static trusted SVG constant from formatters.mjs
    el.innerHTML = meta.iconSvg;
    return;
  }
  // Static trusted SVG constant
  el.innerHTML = CHAT_ICON_SVG;
}

function matchesQuery(c, lowerQuery) {
  if (!lowerQuery) return true;
  const haystacks = [c.title, c.title ? localizeConvTitle(c.title) : '', c.role, c.model, c.agentType, c.id];
  if (c.isSubagent) {
    const meta = agentTypeMeta(c.agentType);
    haystacks.push(meta.label, meta.shortLabel);
  }
  return haystacks.some((val) => val && String(val).toLowerCase().includes(lowerQuery));
}

export function createConvPicker({ onSelect } = {}) {
  const picker = document.getElementById('convPicker');
  const btn = document.getElementById('convPickerBtn');
  const leadEl = document.getElementById('convPickerLead');
  const titleEl = document.getElementById('convPickerTitle');
  const subEl = document.getElementById('convPickerSub');
  const pctEl = document.getElementById('convPickerPct');
  const menu = document.getElementById('convPickerMenu');
  const searchEl = document.getElementById('convPickerSearch');
  const clearBtn = document.getElementById('convPickerClear');
  const listEl = document.getElementById('convPickerList');

  if (!picker || !btn || !menu || !listEl) {
    return {
      update() {},
      close() {},
      isOpen() {
        return false;
      },
    };
  }

  const supportsPopover =
    typeof HTMLElement !== 'undefined' &&
    'popover' in HTMLElement.prototype &&
    typeof menu.showPopover === 'function' &&
    typeof menu.hidePopover === 'function';

  let conversations = [];
  let activeId = '';
  let mode = 'basic';
  let open = false;
  let focusedIndex = -1;
  let prevQuery = '';
  // null = follow smart default (collapsed when search empty); boolean = user manually toggled this session
  let subagentsManualState = null;
  let optionIdSeq = 0;

  function isPopoverCurrentlyOpen() {
    if (!supportsPopover) return false;
    try {
      return menu.matches(':popover-open');
    } catch {
      return false;
    }
  }

  function syncStaticLabels() {
    btn.setAttribute('aria-label', t('picker.aria'));
    menu.setAttribute('aria-label', t('picker.dialogAria'));
    listEl.setAttribute('aria-label', t('picker.listAria'));
    if (searchEl) {
      searchEl.placeholder = t('picker.searchPlaceholder');
      searchEl.setAttribute('aria-label', t('picker.searchAria'));
    }
    if (clearBtn) {
      clearBtn.setAttribute('aria-label', t('picker.clearAria'));
    }
  }

  function renderTrigger() {
    const active = conversations.find((c) => c.id === activeId) || conversations[0] || null;
    if (leadEl) renderLeadContent(leadEl, active);

    if (titleEl) {
      titleEl.textContent = active
        ? active.title
          ? localizeConvTitle(active.title)
          : t('picker.untitled')
        : t('picker.none');
    }
    if (subEl) {
      subEl.textContent = active ? formatTriggerSub(active, mode) : '';
    }
    if (pctEl) {
      const pct = calcCtxPct(active);
      pctEl.classList.remove('tone-ok', 'tone-warn', 'tone-danger');
      if (pct === null) {
        pctEl.hidden = true;
        pctEl.textContent = '';
      } else {
        pctEl.hidden = false;
        pctEl.textContent = `${pct}%`;
        pctEl.classList.add(ctxToneClass(pct));
      }
    }
  }

  function createItemButton(c) {
    const isSelected = c.id === activeId;
    const isRunning = c.status === 'running';
    const pct = calcCtxPct(c);

    const item = document.createElement('button');
    item.type = 'button';
    item.id = `convPickerOpt-${++optionIdSeq}`;
    item.className = 'picker-item';
    if (isSelected) item.classList.add('is-selected');
    if (isRunning) item.classList.add('is-running');
    if (c.isSubagent) item.classList.add('is-subagent');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    item.dataset.convId = c.id || '';

    const lead = document.createElement('span');
    lead.className = 'picker-item-lead';
    lead.setAttribute('aria-hidden', 'true');
    renderLeadContent(lead, c);

    const body = document.createElement('span');
    body.className = 'picker-item-body';

    const top = document.createElement('span');
    top.className = 'picker-item-top';

    const title = document.createElement('span');
    title.className = 'picker-item-title';
    title.textContent = c.title ? localizeConvTitle(c.title) : t('picker.untitled');
    top.appendChild(title);

    if (isRunning) {
      const liveTag = document.createElement('span');
      liveTag.className = 'picker-live-tag';
      liveTag.textContent = 'LIVE';
      top.appendChild(liveTag);
    }

    const meta = document.createElement('span');
    meta.className = 'picker-item-meta';

    const metaText = document.createElement('span');
    metaText.className = 'picker-item-meta-text';
    metaText.textContent = formatItemMeta(c, mode);
    meta.appendChild(metaText);

    if (pct !== null) {
      const tone = ctxToneClass(pct);
      const miniWrap = document.createElement('span');
      miniWrap.className = 'picker-mini-wrap';

      const miniBar = document.createElement('span');
      miniBar.className = 'picker-mini-bar';

      const miniFill = document.createElement('span');
      miniFill.className = `picker-mini-fill ${tone}`;
      miniFill.style.width = `${pct}%`;
      miniBar.appendChild(miniFill);

      const miniPct = document.createElement('span');
      miniPct.className = `picker-mini-pct ${tone}`;
      miniPct.textContent = `${pct}%`;

      miniWrap.appendChild(miniBar);
      miniWrap.appendChild(miniPct);
      meta.appendChild(miniWrap);
    }

    body.appendChild(top);
    body.appendChild(meta);

    const check = document.createElement('span');
    check.className = 'picker-item-check';
    check.setAttribute('aria-hidden', 'true');
    if (isSelected) {
      // Static trusted SVG constant
      check.innerHTML = CHECK_ICON_SVG;
    }

    item.appendChild(lead);
    item.appendChild(body);
    item.appendChild(check);
    return item;
  }

  function createSectionTitle(label, count) {
    const title = document.createElement('div');
    title.className = 'picker-section-title';

    const name = document.createElement('span');
    name.textContent = label;

    const badge = document.createElement('span');
    badge.className = 'picker-section-count';
    badge.textContent = String(count);

    title.appendChild(name);
    title.appendChild(badge);
    return title;
  }

  function renderList() {
    optionIdSeq = 0;
    const rawQuery = searchEl ? searchEl.value.trim() : '';
    const lowerQuery = rawQuery.toLowerCase();
    const hasQuery = rawQuery.length > 0;

    const filtered = conversations.filter((c) => matchesQuery(c, lowerQuery));
    const mainList = filtered.filter((c) => !c.isSubagent);
    const subList = filtered.filter((c) => Boolean(c.isSubagent));

    listEl.textContent = '';
    focusedIndex = -1;
    if (searchEl) searchEl.removeAttribute('aria-activedescendant');

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'picker-empty';
      empty.textContent = t('picker.empty');
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();

    if (mainList.length > 0) {
      const mainSection = document.createElement('div');
      mainSection.className = 'picker-section';
      mainSection.appendChild(createSectionTitle(t('picker.sectionMain'), mainList.length));
      for (const c of mainList) {
        mainSection.appendChild(createItemButton(c));
      }
      frag.appendChild(mainSection);
    }

    if (subList.length > 0) {
      const details = document.createElement('details');
      details.className = 'picker-subagents';

      // Collapsed by default whenever search is empty and user hasn't manually opened it this session.
      const shouldOpen =
        subagentsManualState !== null
          ? subagentsManualState
          : (hasQuery && subList.length > 0) || mainList.length === 0;

      details.open = shouldOpen;
      details.dataset.expectedOpen = String(shouldOpen);

      const summary = document.createElement('summary');
      summary.className = 'picker-subagents-toggle';

      const chevron = document.createElement('span');
      chevron.className = 'picker-sub-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      // Static trusted SVG constant
      chevron.innerHTML = SUB_CHEVRON_SVG;

      const label = document.createElement('span');
      label.textContent = t('picker.sectionSub');

      const count = document.createElement('span');
      count.className = 'picker-section-count';
      count.textContent = String(subList.length);

      summary.appendChild(chevron);
      summary.appendChild(label);
      summary.appendChild(count);

      const liveCount = subList.filter((c) => c.status === 'running').length;
      if (liveCount > 0) {
        const livePill = document.createElement('span');
        livePill.className = 'picker-live-pill';
        livePill.textContent = liveCount > 1 ? `${liveCount} LIVE` : 'LIVE';
        summary.appendChild(livePill);
      }

      details.appendChild(summary);
      for (const c of subList) {
        details.appendChild(createItemButton(c));
      }

      details.addEventListener('toggle', () => {
        const expected = details.dataset.expectedOpen === 'true';
        if (details.open === expected) return;
        details.dataset.expectedOpen = String(details.open);
        subagentsManualState = details.open;
        if (!details.open) {
          const items = Array.from(listEl.querySelectorAll('.picker-item.is-focused'));
          for (const el of items) {
            if (details.contains(el)) {
              el.classList.remove('is-focused');
              focusedIndex = -1;
              if (searchEl) searchEl.removeAttribute('aria-activedescendant');
            }
          }
        }
      });

      frag.appendChild(details);
    }

    listEl.appendChild(frag);
  }

  function getVisibleItems() {
    return Array.from(listEl.querySelectorAll('.picker-item')).filter((el) => {
      const details = el.closest('details');
      return !details || details.open;
    });
  }

  function setFocusedItem(nextIdx) {
    const items = getVisibleItems();
    for (const el of listEl.querySelectorAll('.picker-item.is-focused')) {
      el.classList.remove('is-focused');
    }
    if (items.length === 0 || nextIdx < 0 || nextIdx >= items.length) {
      focusedIndex = -1;
      if (searchEl) searchEl.removeAttribute('aria-activedescendant');
      return;
    }
    focusedIndex = nextIdx;
    const target = items[focusedIndex];
    target.classList.add('is-focused');
    if (searchEl && target.id) {
      searchEl.setAttribute('aria-activedescendant', target.id);
    }
    target.scrollIntoView({ block: 'nearest' });
  }

  function positionMenu() {
    if (!open) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.innerHeight || document.documentElement.clientHeight || 640;
    const gap = 6;
    const margin = 8;

    const width = Math.max(0, Math.min(rect.width, vw - margin * 2));
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;

    menu.style.left = `${Math.round(left)}px`;
    menu.style.width = `${Math.round(width)}px`;

    if (spaceBelow < 220 && spaceAbove > spaceBelow) {
      menu.classList.add('is-above');
      const maxH = Math.max(140, Math.min(420, spaceAbove));
      menu.style.maxHeight = `${Math.round(maxH)}px`;
      menu.style.top = 'auto';
      menu.style.bottom = `${Math.round(vh - rect.top + gap)}px`;
    } else {
      menu.classList.remove('is-above');
      const maxH = Math.max(140, Math.min(420, spaceBelow));
      menu.style.maxHeight = `${Math.round(maxH)}px`;
      menu.style.bottom = 'auto';
      menu.style.top = `${Math.round(rect.bottom + gap)}px`;
    }
  }

  function onReposition(ev) {
    if (ev && ev.type === 'scroll' && ev.target && menu.contains(ev.target)) return;
    positionMenu();
  }

  function onOutsidePointerDown(ev) {
    if (!open) return;
    if (menu.contains(ev.target) || btn.contains(ev.target)) return;
    closeMenu({ returnFocus: false });
  }

  function syncClosedState() {
    open = false;
    picker.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
    menu.classList.remove('is-open', 'is-above');
    subagentsManualState = null;
    focusedIndex = -1;
    prevQuery = '';
    if (searchEl) searchEl.removeAttribute('aria-activedescendant');
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    if (!supportsPopover) {
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    }
  }

  function openMenu() {
    if (open) return;
    if (searchEl) searchEl.value = '';
    if (clearBtn) clearBtn.hidden = true;
    prevQuery = '';
    subagentsManualState = null;
    focusedIndex = -1;
    renderList();

    open = true;
    picker.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    menu.classList.add('is-open');

    if (supportsPopover) {
      try {
        if (!isPopoverCurrentlyOpen()) menu.showPopover();
      } catch {
        // Fallback keeps .is-open active
      }
    } else {
      document.addEventListener('pointerdown', onOutsidePointerDown, true);
    }

    positionMenu();
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { capture: true, passive: true });

    if (searchEl) {
      searchEl.focus({ preventScroll: true });
    }
  }

  function closeMenu({ returnFocus = false } = {}) {
    if (!open && !isPopoverCurrentlyOpen()) return;
    syncClosedState();
    if (supportsPopover) {
      try {
        if (isPopoverCurrentlyOpen()) menu.hidePopover();
      } catch {
        // Ignore if already detached/hidden
      }
    }
    if (returnFocus) {
      btn.focus({ preventScroll: true });
    }
  }

  function selectConversation(id) {
    if (!id) return;
    closeMenu({ returnFocus: true });
    if (typeof onSelect === 'function') {
      onSelect(id);
    }
  }

  let wasOpenOnPointerDown = false;

  btn.addEventListener('pointerdown', () => {
    wasOpenOnPointerDown = open || isPopoverCurrentlyOpen();
  });

  btn.addEventListener('click', () => {
    const shouldClose = wasOpenOnPointerDown || open;
    wasOpenOnPointerDown = false;
    if (shouldClose) {
      closeMenu({ returnFocus: false });
    } else {
      openMenu();
    }
  });

  btn.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!open) openMenu();
    }
  });

  if (supportsPopover) {
    menu.addEventListener('toggle', (ev) => {
      if (ev.newState === 'closed' && open && !isPopoverCurrentlyOpen()) {
        syncClosedState();
      }
    });
  }

  if (searchEl) {
    searchEl.addEventListener('input', () => {
      const nextQuery = searchEl.value.trim();
      if (clearBtn) clearBtn.hidden = searchEl.value.length === 0;
      // Starting a new search from empty should auto-expand matching subagents even if collapsed earlier
      if (prevQuery.length === 0 && nextQuery.length > 0) {
        subagentsManualState = null;
      }
      prevQuery = nextQuery;
      renderList();
      if (open) positionMenu();
    });
  }

  if (clearBtn && searchEl) {
    clearBtn.addEventListener('click', () => {
      searchEl.value = '';
      clearBtn.hidden = true;
      prevQuery = '';
      renderList();
      searchEl.focus({ preventScroll: true });
      if (open) positionMenu();
    });
  }

  menu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeMenu({ returnFocus: true });
      return;
    }

    if (ev.key === 'ArrowDown') {
      const items = getVisibleItems();
      if (items.length === 0) return;
      ev.preventDefault();
      const next = focusedIndex < 0 ? 0 : (focusedIndex + 1) % items.length;
      setFocusedItem(next);
      return;
    }

    if (ev.key === 'ArrowUp') {
      const items = getVisibleItems();
      if (items.length === 0) return;
      ev.preventDefault();
      const next = focusedIndex <= 0 ? items.length - 1 : focusedIndex - 1;
      setFocusedItem(next);
      return;
    }

    if (ev.key === 'Enter') {
      if (ev.target && ev.target.closest && ev.target.closest('summary')) {
        return;
      }
      const items = getVisibleItems();
      if (focusedIndex >= 0 && items[focusedIndex]) {
        ev.preventDefault();
        selectConversation(items[focusedIndex].dataset.convId);
        return;
      }
      if (searchEl && ev.target === searchEl && searchEl.value.trim() && items.length > 0) {
        ev.preventDefault();
        selectConversation(items[0].dataset.convId);
      }
    }
  });

  listEl.addEventListener('click', (ev) => {
    const item = ev.target && ev.target.closest ? ev.target.closest('.picker-item') : null;
    if (!item || !listEl.contains(item)) return;
    selectConversation(item.dataset.convId);
  });

  syncStaticLabels();
  renderTrigger();

  return {
    update(next = {}) {
      conversations = Array.isArray(next.conversations) ? next.conversations : [];
      if (typeof next.activeId === 'string') activeId = next.activeId;
      if (next.mode === 'advanced' || next.mode === 'basic') mode = next.mode;
      syncStaticLabels();
      renderTrigger();
      // While open, preserve user's search query, focus, scroll position, and open popover state.
      if (!open) {
        renderList();
      }
    },
    close() {
      closeMenu({ returnFocus: false });
    },
    isOpen() {
      return open;
    },
  };
}
