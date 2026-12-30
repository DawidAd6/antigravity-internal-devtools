import {
  getLang,
  getLocaleTag,
  setLang,
  t,
} from './ui/i18n.mjs';
import {
  buildSessionMarkdownReport,
} from './ui/formatters.mjs';
import {
  createConvPicker,
} from './ui/conv-picker.mjs';
import {
  initTooltips,
} from './ui/tooltip.mjs';
import {
  renderBasicContextView,
  renderBasicAnalyticsView,
  renderBasicQuotaView,
} from './ui/views-basic.mjs';
import {
  renderProContextView,
  renderProAnalyticsView,
  renderProQuotaView,
} from './ui/views-pro.mjs';
import {
  renderAgentsView,
} from './ui/views-agents.mjs';

const STORAGE_MODE_KEY = 'telemetry_hud_mode_v2';
const STORAGE_CAT_VIEW_KEY = 'telemetry_hud_cat_view_v2';
const QUOTA_AUTO_REFRESH_MS = 15000;
const TOAST_TTL_MS = 4200;

const VALID_CAT_VIEWS = new Set(['donut', 'bar', 'grid']);
const VALID_AGENT_FILTERS = new Set(['latest', 'active', 'all']);
const savedCatView = localStorage.getItem(STORAGE_CAT_VIEW_KEY);

const state = {
  tab: 'context',
  mode: localStorage.getItem(STORAGE_MODE_KEY) === 'advanced' ? 'advanced' : 'basic',
  catView: VALID_CAT_VIEWS.has(savedCatView) ? savedCatView : 'donut',
  agentFilter: 'latest',
  range: '7d',
  metric: 'tokens',
  autoRefresh: true,
  selectedConvId: window.sidecar?.conversationId || new URLSearchParams(location.search).get('conversationId') || '',
  timer: null,
  reqSeq: 0,
  inFlight: false,
  lastConvData: null,
  lastAnalyticsData: null,
  lastQuotaData: null,
  lastQuotaFetchedAt: 0,
  lastStatusLive: true,
  lastStatusTime: null,
  lastStatusErrorKey: null,
  lastStatusErrorMsg: '',
  prevSubagentStatusByConv: new Map(),
};

const $ = (id) => document.getElementById(id);

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function runViewTransition(updateDom, { animate = true } = {}) {
  if (!animate || !document.startViewTransition || prefersReducedMotion()) {
    updateDom();
    return;
  }
  try {
    document.startViewTransition(() => updateDom());
  } catch {
    updateDom();
  }
}

function syncThemeTone() {
  const root = document.documentElement;
  const explicit = (root.dataset.theme || '').toLowerCase();
  let tone = explicit === 'light' || explicit === 'dark' ? explicit : '';

  if (!tone) {
    const bg = getComputedStyle(document.body).backgroundColor || '';
    const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      const lum = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      tone = lum > 0.52 ? 'light' : 'dark';
    } else {
      tone = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
  }
  root.dataset.hudTone = tone;
  root.style.colorScheme = tone;
}

function setStatus(live, text) {
  $('liveDot')?.classList.toggle('offline', !live);
  const el = $('statusLine');
  if (el) el.textContent = text;
}

function setLiveStatus(live) {
  state.lastStatusLive = live;
  state.lastStatusTime = new Date();
  state.lastStatusErrorKey = null;
  state.lastStatusErrorMsg = '';
  setStatus(live, `${statusPrefix()} · ${state.lastStatusTime.toLocaleTimeString(getLocaleTag())}`);
}

function setErrorStatus(key, msg) {
  state.lastStatusLive = false;
  state.lastStatusErrorKey = key;
  state.lastStatusErrorMsg = msg;
  setStatus(false, t(key, { msg }));
}

function refreshStatusLine() {
  if (state.lastStatusErrorKey) {
    setStatus(false, t(state.lastStatusErrorKey, { msg: state.lastStatusErrorMsg }));
  } else if (state.lastStatusTime) {
    setStatus(state.lastStatusLive, `${statusPrefix()} · ${state.lastStatusTime.toLocaleTimeString(getLocaleTag())}`);
  } else {
    setStatus(true, t('status.connecting'));
  }
}

let tooltipCtrl = { hide() {} };
let convPicker = { update() {}, close() {}, isOpen() { return false; } };

function hideTooltip() {
  tooltipCtrl.hide();
}

function showToast({ tone = 'live', title, body }) {
  const stack = $('toastStack');
  if (!stack) return;

  while (stack.children.length >= 3) {
    stack.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast tone-${tone}`;

  const dot = document.createElement('span');
  dot.className = 'live-dot-sm';
  dot.setAttribute('aria-hidden', 'true');

  const content = document.createElement('div');
  content.className = 'toast-body';
  const strong = document.createElement('strong');
  strong.textContent = title;
  content.appendChild(strong);
  if (body) {
    const span = document.createElement('span');
    span.textContent = ` · ${body}`;
    content.appendChild(span);
  }

  toast.appendChild(dot);
  toast.appendChild(content);
  stack.appendChild(toast);

  setTimeout(async () => {
    if (!toast.isConnected) return;
    toast.setAttribute('data-closing', '');
    toast.hidden = true;
    const anims = toast.getAnimations?.() || [];
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 450)),
      ]);
    }
    toast.remove();
  }, TOAST_TTL_MS);
}

function syncAgentsTabBadge(conv) {
  const badge = $('agentsTabBadge');
  if (!badge) return;
  const subs = conv?.agentTree?.subagents || [];
  const total = subs.length;
  const active = subs.filter((s) => s.status === 'running').length;
  if (total === 0) {
    badge.hidden = true;
    badge.classList.remove('live');
    return;
  }
  badge.hidden = false;
  badge.classList.toggle('live', active > 0);
  badge.textContent = active > 0 ? `${active}/${total}` : String(total);
  badge.title = active > 0
    ? t('tab.agentsBadgeActive', { active, total })
    : t('tab.agentsBadgeTotal', { total });
}

function computeSubagentLiveDiff(conv) {
  const newIds = new Set();
  const justFinishedIds = new Set();
  if (!conv?.id) return { newIds, justFinishedIds };

  const subagents = conv.agentTree?.subagents || [];
  const prevMap = state.prevSubagentStatusByConv.get(conv.id);
  const nextMap = new Map();

  for (const s of subagents) {
    nextMap.set(s.id, s.status || 'idle');
  }

  if (prevMap) {
    for (const s of subagents) {
      const prevStatus = prevMap.get(s.id);
      if (prevStatus === undefined) {
        newIds.add(s.id);
        showToast({
          tone: 'live',
          title: state.mode === 'basic' ? t('toast.spawn.basic') : t('toast.spawn.pro'),
          body: s.title,
        });
      } else if (prevStatus === 'running' && s.status !== 'running') {
        justFinishedIds.add(s.id);
        showToast({
          tone: 'done',
          title: state.mode === 'basic' ? t('toast.done.basic') : t('toast.done.pro'),
          body: s.title,
        });
      }
    }
  }

  state.prevSubagentStatusByConv.set(conv.id, nextMap);
  return { newIds, justFinishedIds };
}

async function apiGet(path) {
  const res = await fetch(path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function syncLangUi() {
  const lang = getLang();
  document.documentElement.lang = lang;

  const langBtn = $('langToggle');
  if (langBtn) {
    langBtn.textContent = lang.toUpperCase();
    langBtn.title = t('lang.title');
    langBtn.setAttribute('aria-label', t('lang.aria'));
  }

  const modeSwitch = $('modeSwitch');
  if (modeSwitch) {
    modeSwitch.setAttribute('aria-label', t('mode.aria'));
    modeSwitch.title = t('mode.title');
  }
  const modeBasicBtn = $('modeBasicBtn');
  const modeProBtn = $('modeProBtn');
  if (modeBasicBtn) modeBasicBtn.textContent = t('mode.basic');
  if (modeProBtn) modeProBtn.textContent = t('mode.pro');

  const autoToggle = $('autoToggle');
  if (autoToggle) {
    autoToggle.title = state.autoRefresh ? t('auto.onTitle') : t('auto.offTitle');
    autoToggle.setAttribute('aria-label', t('auto.aria'));
  }

  const refreshBtn = $('refreshBtn');
  if (refreshBtn) {
    refreshBtn.title = t('refresh.title');
    refreshBtn.setAttribute('aria-label', t('refresh.aria'));
  }

  const tabsNav = document.querySelector('.tabs');
  if (tabsNav) tabsNav.setAttribute('aria-label', t('tabs.aria'));

  const rangeAllBtn = $('rangeAllBtn');
  const metricTokensBtn = $('metricTokensBtn');
  const metricCostBtn = $('metricCostBtn');
  if (rangeAllBtn) rangeAllBtn.textContent = t('range.all');
  if (metricTokensBtn) metricTokensBtn.textContent = t('metric.tokens');
  if (metricCostBtn) metricCostBtn.textContent = t('metric.cost');
}

function syncModeUi() {
  const isAdv = state.mode === 'advanced';
  const shell = $('hudShell');
  if (shell) shell.dataset.mode = state.mode;

  const titleEl = $('brandTitle');
  const badgeEl = $('internalBadge');
  if (titleEl) titleEl.textContent = isAdv ? t('brand.pro') : t('brand.basic');
  if (badgeEl) badgeEl.hidden = !isAdv;

  const tabCtx = $('tabBtnContext');
  const tabAgt = $('tabAgentsLabel');
  const tabAna = $('tabBtnAnalytics');
  const tabQuo = $('tabBtnQuota');
  if (tabCtx) tabCtx.textContent = isAdv ? t('tab.context.pro') : t('tab.context.basic');
  if (tabAgt) tabAgt.textContent = isAdv ? t('tab.agents.pro') : t('tab.agents.basic');
  if (tabAna) tabAna.textContent = isAdv ? t('tab.analytics.pro') : t('tab.analytics.basic');
  if (tabQuo) tabQuo.textContent = t('tab.quota');

  const metricGroup = $('metricGroup');
  if (metricGroup) metricGroup.hidden = !isAdv;

  $('modeSwitch')?.querySelectorAll('.mode-opt').forEach((btn) => {
    const active = btn.dataset.mode === state.mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function toggleLang() {
  const next = getLang() === 'pl' ? 'en' : 'pl';
  setLang(next);
  hideTooltip();
  runViewTransition(() => {
    syncLangUi();
    syncModeUi();
    syncConvPicker();
    syncAgentsTabBadge(state.lastConvData?.conversation);
    rerenderCurrent();
    refreshStatusLine();
  });
}

function setMode(next) {
  const resolved = next === 'advanced' ? 'advanced' : 'basic';
  if (resolved === state.mode) return;
  state.mode = resolved;
  localStorage.setItem(STORAGE_MODE_KEY, state.mode);
  hideTooltip();
  convPicker.close();
  runViewTransition(() => {
    syncModeUi();
    syncConvPicker();
    rerenderCurrent();
    refreshStatusLine();
  });
}

function syncConvToolbarVisibility() {
  const bar = $('convToolbar');
  if (!bar) return;
  const visible = state.tab === 'context' || state.tab === 'agents';
  bar.hidden = !visible;
  if (!visible) convPicker.close();
}

function syncConvPicker(list, activeId) {
  const conversations = Array.isArray(list) ? list : (state.lastConvData?.conversations || []);
  const resolvedActive = activeId || state.lastConvData?.conversation?.id || state.selectedConvId || '';
  convPicker.update({
    conversations,
    activeId: resolvedActive,
    mode: state.mode,
  });
}

function bindDynamicActions(root) {
  root.querySelectorAll('[data-open-conv]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextId = el.dataset.openConv;
      if (!nextId) return;
      state.selectedConvId = nextId;
      if (state.tab !== 'context') {
        switchTab('context', { animate: true });
      }
      refresh(true, { animate: true });
    });
  });

  const catGroup = $('catViewGroup');
  if (catGroup) {
    catGroup.querySelectorAll('[data-cat-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextView = btn.dataset.catView;
        if (!VALID_CAT_VIEWS.has(nextView) || nextView === state.catView) return;
        state.catView = nextView;
        localStorage.setItem(STORAGE_CAT_VIEW_KEY, state.catView);
        runViewTransition(() => renderContextView(state.lastConvData, { newIds: new Set(), justFinishedIds: new Set() }));
      });
    });
  }

  const filterGroup = $('agentFilterGroup');
  if (filterGroup) {
    filterGroup.querySelectorAll('[data-agent-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.agentFilter;
        if (!VALID_AGENT_FILTERS.has(nextFilter) || nextFilter === state.agentFilter) return;
        state.agentFilter = nextFilter;
        runViewTransition(() => renderAgentsPanel(state.lastConvData, { newIds: new Set(), justFinishedIds: new Set() }));
      });
    });
  }

  const openAgentsBtn = $('openAgentsTabBtn');
  if (openAgentsBtn) {
    openAgentsBtn.addEventListener('click', () => {
      switchTab('agents', { animate: true });
      if (state.lastConvData) renderAgentsPanel(state.lastConvData);
      else refresh(false);
    });
  }

  const qBtn = $('openQuotaTabBtn');
  if (qBtn) {
    qBtn.addEventListener('click', () => {
      switchTab('quota', { animate: true });
      refresh(false);
    });
  }

  const copyBtn = $('copyReportBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const conv = state.lastConvData?.conversation;
      if (!conv) return;
      const md = buildSessionMarkdownReport(conv);
      try {
        await navigator.clipboard.writeText(md);
        copyBtn.textContent = t('copy.done');
        copyBtn.classList.add('copied');
        setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = t('copy.btn');
            copyBtn.classList.remove('copied');
          }
        }, 1800);
      } catch {
        copyBtn.textContent = t('copy.err');
        setTimeout(() => {
          if (copyBtn.isConnected) copyBtn.textContent = t('copy.btn');
        }, 1800);
      }
    });
  }
}

function renderContextView(data, liveDiff = { newIds: new Set(), justFinishedIds: new Set() }) {
  hideTooltip();
  state.lastConvData = data;
  syncAgentsTabBadge(data?.conversation);
  syncConvPicker(data?.conversations, data?.conversation?.id);
  const root = $('contextContent');
  if (!root) return;

  root.innerHTML = state.mode === 'advanced'
    ? renderProContextView({ data, catView: state.catView, liveDiff })
    : renderBasicContextView({ data, quota: state.lastQuotaData, liveDiff });

  bindDynamicActions(root);
}

function renderAgentsPanel(data, liveDiff = { newIds: new Set(), justFinishedIds: new Set() }) {
  hideTooltip();
  state.lastConvData = data;
  syncAgentsTabBadge(data?.conversation);
  syncConvPicker(data?.conversations, data?.conversation?.id);
  const root = $('agentsContent');
  if (!root) return;

  root.innerHTML = renderAgentsView({
    data,
    mode: state.mode,
    filter: state.agentFilter,
    liveDiff,
  });

  bindDynamicActions(root);
}

function renderAnalyticsView(data) {
  hideTooltip();
  state.lastAnalyticsData = data;
  const root = $('analyticsContent');
  if (!root) return;

  root.innerHTML = state.mode === 'advanced'
    ? renderProAnalyticsView({ data, metric: state.metric })
    : renderBasicAnalyticsView({ data });

  bindDynamicActions(root);
}

function renderQuotaView(q) {
  hideTooltip();
  state.lastQuotaData = q;
  const root = $('quotaContent');
  if (!root) return;

  root.innerHTML = state.mode === 'advanced'
    ? renderProQuotaView({ quota: q })
    : renderBasicQuotaView({ quota: q });

  bindDynamicActions(root);
}

function rerenderCurrent() {
  if (state.tab === 'context' && state.lastConvData) {
    renderContextView(state.lastConvData);
  } else if (state.tab === 'agents' && state.lastConvData) {
    renderAgentsPanel(state.lastConvData);
  } else if (state.tab === 'analytics' && state.lastAnalyticsData) {
    renderAnalyticsView(state.lastAnalyticsData);
  } else if (state.tab === 'quota' && state.lastQuotaData) {
    renderQuotaView(state.lastQuotaData);
  }
}

function switchTab(next, { animate = true } = {}) {
  if (!next || next === state.tab) return;
  hideTooltip();
  convPicker.close();
  state.tab = next;
  runViewTransition(() => {
    syncConvToolbarVisibility();
    document.querySelectorAll('.tab').forEach((t) => {
      const active = t.dataset.tab === next;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${next}`);
    });
  }, { animate });
}

function setRefreshingUi(active) {
  $('refreshBtn')?.classList.toggle('spinning', active);
}

function statusPrefix() {
  return state.mode === 'advanced' ? t('status.livePro') : t('status.liveBasic');
}

async function refresh(force = false, { animate = false } = {}) {
  const seq = ++state.reqSeq;
  const targetTab = state.tab;
  state.inFlight = true;
  if (force) setRefreshingUi(true);

  try {
    const f = force ? '&force=1' : '';
    if (targetTab === 'context' || targetTab === 'agents') {
      const q = state.selectedConvId
        ? `conversationId=${encodeURIComponent(state.selectedConvId)}${f}`
        : (force ? 'force=1' : '');
      const needQuota = targetTab === 'context' && (
        force
        || !state.lastQuotaData
        || Boolean(state.lastQuotaData.error)
        || (Date.now() - state.lastQuotaFetchedAt >= QUOTA_AUTO_REFRESH_MS)
      );

      const [data, quota] = await Promise.all([
        apiGet(`/api/conversation${q ? `?${q}` : ''}`),
        needQuota ? apiGet(`/api/quota${force ? '?force=1' : ''}`) : Promise.resolve(state.lastQuotaData),
      ]);
      if (seq !== state.reqSeq || state.tab !== targetTab) return;

      if (needQuota) {
        state.lastQuotaData = quota;
        if (!quota?.error) state.lastQuotaFetchedAt = Date.now();
      }

      const liveDiff = computeSubagentLiveDiff(data?.conversation);
      const hasLiveChange = liveDiff.newIds.size > 0 || liveDiff.justFinishedIds.size > 0;
      runViewTransition(
        () => {
          if (targetTab === 'agents') renderAgentsPanel(data, liveDiff);
          else renderContextView(data, liveDiff);
        },
        { animate: animate || hasLiveChange }
      );
      setLiveStatus(data.sync?.live !== false);
    } else if (targetTab === 'analytics') {
      const analytics = await apiGet(`/api/analytics?range=${encodeURIComponent(state.range)}${f}`);
      if (seq !== state.reqSeq || state.tab !== 'analytics') return;
      runViewTransition(() => renderAnalyticsView(analytics), { animate });
      setLiveStatus(analytics.sync?.live !== false);
    } else {
      const q = await apiGet(`/api/quota${force ? '?force=1' : ''}`);
      if (seq !== state.reqSeq || state.tab !== 'quota') return;
      if (!q?.error) state.lastQuotaFetchedAt = Date.now();
      runViewTransition(() => renderQuotaView(q), { animate });
      if (q.error) setErrorStatus('status.quotaErr', q.error);
      else setLiveStatus(true);
    }
  } catch (err) {
    if (seq !== state.reqSeq) return;
    setErrorStatus('status.connErr', err.message);
  } finally {
    if (seq === state.reqSeq) {
      state.inFlight = false;
      setRefreshingUi(false);
    }
  }
}

function resetAutoTimer() {
  if (state.timer) clearInterval(state.timer);
  if (state.autoRefresh) {
    state.timer = setInterval(() => {
      if (!document.hidden && !state.inFlight) refresh(false);
    }, 5000);
  }
}

$('modeSwitch')?.querySelectorAll('.mode-opt').forEach((btn) => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchTab(btn.dataset.tab, { animate: true });
    if (btn.dataset.tab === 'agents' && state.lastConvData) {
      renderAgentsPanel(state.lastConvData);
    }
    refresh(false);
  });
});

convPicker = createConvPicker({
  onSelect: (nextId) => {
    state.selectedConvId = nextId;
    refresh(true, { animate: true });
  },
});

tooltipCtrl = initTooltips({
  container: $('hudMain'),
  tooltipEl: $('chartTooltip'),
});

$('rangeGroup')?.querySelectorAll('.seg').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.range = btn.dataset.range;
    $('rangeGroup').querySelectorAll('.seg').forEach((b) => b.classList.toggle('active', b === btn));
    refresh(false, { animate: true });
  });
});

$('metricGroup')?.querySelectorAll('.seg').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.metric = btn.dataset.metric;
    $('metricGroup').querySelectorAll('.seg').forEach((b) => b.classList.toggle('active', b === btn));
    if (state.lastAnalyticsData) {
      runViewTransition(() => renderAnalyticsView(state.lastAnalyticsData));
    } else {
      refresh(false);
    }
  });
});

$('langToggle')?.addEventListener('click', toggleLang);

$('refreshBtn')?.addEventListener('click', () => refresh(true));

$('autoToggle')?.addEventListener('click', () => {
  state.autoRefresh = !state.autoRefresh;
  $('liveChip')?.classList.toggle('active', state.autoRefresh);
  const chip = $('liveChip');
  if (chip) chip.textContent = state.autoRefresh ? '5s' : 'Off';
  const toggle = $('autoToggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(state.autoRefresh));
    toggle.title = state.autoRefresh
      ? t('auto.onTitle')
      : t('auto.offTitle');
  }
  resetAutoTimer();
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.key === '1') { switchTab('context', { animate: true }); refresh(false); }
  else if (e.key === '2') { switchTab('agents', { animate: true }); refresh(false); }
  else if (e.key === '3') { switchTab('analytics', { animate: true }); refresh(false); }
  else if (e.key === '4') { switchTab('quota', { animate: true }); refresh(false); }
  else if (e.key.toLowerCase() === 'm') { setMode(state.mode === 'basic' ? 'advanced' : 'basic'); }
  else if (e.key.toLowerCase() === 'l') { toggleLang(); }
  else if (e.key.toLowerCase() === 'r') { refresh(true); }
});

window.sidecar?.onThemeChange?.(() => requestAnimationFrame(syncThemeTone));
new MutationObserver(() => syncThemeTone()).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['style', 'data-theme', 'class'],
});
window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', syncThemeTone);

syncThemeTone();
syncLangUi();
syncModeUi();
setStatus(true, t('status.connecting'));
syncConvToolbarVisibility();
refresh(true);
resetAutoTimer();
