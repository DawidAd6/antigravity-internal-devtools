/**
 * Telemetry HUD data layer.
 * Zero-dependency client for Antigravity's local Language Server RPCs + local transcript analyzer.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { estimateCost } from './pricing.mjs';

const SERVICE_PREFIX = '/exa.language_server_pb.LanguageServerService/';
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const SYNC_COOLDOWN_MS = 3500;
const QUOTA_CACHE_TTL_MS = 15000;

const BRAIN_DIR = join(homedir(), '.gemini', 'antigravity', 'brain');
const DATA_DIR = process.env.PLUGIN_DATA || join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'telemetry-hud');
const CACHE_FILE = join(DATA_DIR, 'cache.json');

const CACHE_VERSION = 4;
let resolvedProtocol = null;
let diskCache = loadDiskCache();
let lastSyncAt = 0;
let lastSyncError = null;
let syncInFlight = null;
let quotaCache = { at: 0, fetchedAt: null, data: null, error: null };
let quotaInFlight = null;
let quotaReqSeq = 0;
const subagentActivityCache = new Map();

function loadDiskCache() {
  try {
    if (existsSync(CACHE_FILE)) {
      const parsed = JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.version === CACHE_VERSION && parsed.conversations) {
        return parsed;
      }
    }
  } catch {
    // Ignore corrupted cache and rebuild cleanly.
  }
  return { version: CACHE_VERSION, updatedAt: null, conversations: {} };
}

function saveDiskCache() {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    diskCache.updatedAt = new Date().toISOString();
    const tmpFile = `${CACHE_FILE}.tmp`;
    writeFileSync(tmpFile, JSON.stringify(diskCache), 'utf8');
    renameSync(tmpFile, CACHE_FILE);
  } catch {
    // Non-fatal; in-memory cache still works.
  }
}

function toNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseDurationSeconds(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.endsWith('ms')) {
      const n = Number(trimmed.slice(0, -2));
      return Number.isFinite(n) ? n / 1000 : null;
    }
    if (trimmed.endsWith('s')) {
      const n = Number(trimmed.slice(0, -1));
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  if (raw && typeof raw === 'object') {
    const sec = toNumber(raw.seconds);
    const nanos = toNumber(raw.nanos);
    return sec + nanos / 1e9;
  }
  return null;
}

function parseAddress(rawAddress) {
  const raw = String(rawAddress || 'localhost:5387').trim();
  if (/^https?:\/\//i.test(raw)) {
    const u = new URL(raw);
    return {
      host: u.hostname,
      port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)),
      explicitProtocol: u.protocol.replace(':', ''),
    };
  }
  const idx = raw.lastIndexOf(':');
  if (idx > 0) {
    return {
      host: raw.slice(0, idx).replace(/^\[|\]$/g, ''),
      port: Number(raw.slice(idx + 1)),
      explicitProtocol: null,
    };
  }
  return { host: raw, port: 5387, explicitProtocol: null };
}

function isProtocolMismatch(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === 'EPROTO' ||
    code === 'ERR_SSL_WRONG_VERSION_NUMBER' ||
    code === 'ERR_SSL_PACKET_LENGTH_MISMATCH' ||
    /wrong version number|ssl|tls|socket hang up|http request to an https server/i.test(msg)
  );
}

function requestOnce(address, protocol, method, body) {
  const payload = Buffer.from(JSON.stringify(body ?? {}), 'utf8');
  const transport = protocol === 'https' ? https : http;
  const csrfToken = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        host: address.host,
        port: address.port,
        path: SERVICE_PREFIX + method,
        method: 'POST',
        rejectUnauthorized: false,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': payload.length,
          ...(csrfToken ? { 'x-codeium-csrf-token': csrfToken } : {}),
        },
      },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_RESPONSE_BYTES) {
            req.destroy(new Error(`Response too large (${method})`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(text || '{}'));
          } catch {
            reject(new Error(`Invalid JSON (${method})`));
          }
        });
      }
    );
    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(Object.assign(new Error('Language server timeout'), { code: 'ETIMEDOUT' }));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

export async function lsRpc(method, body = {}) {
  const address = parseAddress(process.env.ANTIGRAVITY_LS_ADDRESS);
  const firstProto = address.explicitProtocol || resolvedProtocol || 'http';
  try {
    const out = await requestOnce(address, firstProto, method, body);
    resolvedProtocol = firstProto;
    return out;
  } catch (err) {
    if (!address.explicitProtocol && isProtocolMismatch(err)) {
      const alt = firstProto === 'http' ? 'https' : 'http';
      const out = await requestOnce(address, alt, method, body);
      resolvedProtocol = alt;
      return out;
    }
    throw err;
  }
}

function normalizeTrajectoryStatus(summary) {
  if (!summary) return 'idle';
  if (summary.killed) return 'killed';
  const raw = String(summary.status || '').toUpperCase();
  if (raw.includes('RUNNING') || summary.notFullyIdle) return 'running';
  return 'idle';
}

function computeDurationSec(createdTime, lastModifiedTime, status) {
  const start = Date.parse(createdTime);
  if (!Number.isFinite(start)) return null;
  const end = status === 'running' ? Date.now() : Date.parse(lastModifiedTime);
  if (!Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 1000);
}

function parseTokenBreakdown(tb) {
  const groups = Array.isArray(tb?.groups) ? tb.groups : [];
  if (groups.length === 0) return null;

  let systemRules = 0;
  let toolsSkillsMcp = 0;
  let checkpoint = 0;
  let toolResults = 0;
  let assistant = 0;
  let user = 0;
  let otherChat = 0;
  let otherUnknown = 0;

  const kids = {
    system: [],
    tools_def: [],
    checkpoint: [],
    tool_results: [],
    assistant: [],
    user: [],
    other: [],
  };

  const pushGroupChildren = (bucketKey, group) => {
    const chList = Array.isArray(group.children) ? group.children : [];
    if (chList.length > 0) {
      for (const ch of chList) {
        const t = Math.round(toNumber(ch.numTokens));
        if (t > 0) kids[bucketKey].push({ name: String(ch.name || group.name || 'item'), tokens: t });
      }
    } else {
      const t = Math.round(toNumber(group.numTokens));
      if (t > 0) kids[bucketKey].push({ name: String(group.name || 'item'), tokens: t });
    }
  };

  for (const g of groups) {
    const type = String(g.type || '');
    const tokens = toNumber(g.numTokens);
    if (type === 'TOKEN_TYPE_SYSTEM_PROMPT' || type === 'TOKEN_TYPE_RULES') {
      systemRules += tokens;
      pushGroupChildren('system', g);
    } else if (
      type === 'TOKEN_TYPE_TOOLS' ||
      type === 'TOKEN_TYPE_MCP_TOOLS' ||
      type === 'TOKEN_TYPE_SKILLS' ||
      type === 'TOKEN_TYPE_PLUGINS' ||
      type === 'TOKEN_TYPE_SUBAGENTS'
    ) {
      toolsSkillsMcp += tokens;
      pushGroupChildren('tools_def', g);
    } else if (type === 'TOKEN_TYPE_CHAT_MESSAGES') {
      const children = Array.isArray(g.children) ? g.children : [];
      if (children.length > 0) {
        for (const ch of children) {
          const name = String(ch.name || '');
          const up = name.toUpperCase();
          const ct = Math.round(toNumber(ch.numTokens));
          if (up.includes('CHECKPOINT')) {
            checkpoint += ct;
            if (ct > 0) kids.checkpoint.push({ name, tokens: ct });
          } else if (up.includes('USER_INPUT')) {
            user += ct;
            if (ct > 0) kids.user.push({ name, tokens: ct });
          } else if (up.includes('PLANNER_RESPONSE')) {
            assistant += ct;
            if (ct > 0) kids.assistant.push({ name, tokens: ct });
          } else {
            toolResults += ct;
            if (ct > 0) kids.tool_results.push({ name, tokens: ct });
          }
        }
      } else {
        otherChat += tokens;
      }
    } else {
      otherUnknown += tokens;
      pushGroupChildren('other', g);
    }
  }

  const topChildren = (arr) =>
    arr
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 10);

  const systemOverhead = systemRules + toolsSkillsMcp;
  const categories = [
    { key: 'system', label: 'System / Reguły', tokens: Math.round(systemRules), color: '#8b5cf6', children: topChildren(kids.system) },
    { key: 'tools_def', label: 'Narzędzia / Skille / MCP', tokens: Math.round(toolsSkillsMcp), color: '#06b6d4', children: topChildren(kids.tools_def) },
    { key: 'checkpoint', label: 'Podsumowanie (/compact)', tokens: Math.round(checkpoint), color: '#6366f1', children: topChildren(kids.checkpoint) },
    { key: 'tool_results', label: 'Wyniki narzędzi', tokens: Math.round(toolResults + otherChat), color: '#14b8a6', children: topChildren(kids.tool_results) },
    { key: 'assistant', label: 'Odpowiedzi agenta', tokens: Math.round(assistant), color: '#10b981', children: topChildren(kids.assistant) },
    { key: 'user', label: 'Wiadomości użytkownika', tokens: Math.round(user), color: '#3b82f6', children: topChildren(kids.user) },
    { key: 'other', label: 'Inne', tokens: Math.round(otherUnknown), color: '#94a3b8', children: topChildren(kids.other) },
  ].filter((c) => c.tokens > 0);

  return {
    totalTokens: toNumber(tb.totalTokens) || categories.reduce((s, c) => s + c.tokens, 0),
    systemOverhead: Math.round(systemOverhead),
    categories,
  };
}

function extractGenerations(rawMeta, createdTime, lastModifiedTime) {
  const list = Array.isArray(rawMeta?.generatorMetadata) ? rawMeta.generatorMetadata : [];
  const valid = [];
  let lastTokenBreakdown = null;
  let lastTokenBreakdownStep = -1;
  let lastSystemOverheadTokens = 0;

  for (const entry of list) {
    const cm = entry?.chatModel;
    if (!cm) continue;
    const u = cm.usage || {};
    const inputTokens = toNumber(u.inputTokens);
    const cacheReadTokens = toNumber(u.cacheReadTokens);
    const outputTokens = toNumber(u.outputTokens);
    const thinkingTokens = toNumber(u.thinkingOutputTokens);
    const responseTokens = toNumber(u.responseOutputTokens) || Math.max(0, outputTokens - thinkingTokens);
    const totalTokens = inputTokens + cacheReadTokens + outputTokens;
    if (totalTokens === 0 && !cm.chatStartMetadata?.contextWindowMetadata) continue;

    const model = cm.modelDisplayName || cm.responseModel || u.model || 'Unknown Model';
    const responseModel = cm.responseModel || u.model || '';
    const ttftSec = parseDurationSeconds(cm.timeToFirstToken);
    const streamingSec = parseDurationSeconds(cm.streamingDuration);
    const tps = streamingSec && streamingSec >= 0.2 && outputTokens > 0
      ? Number((outputTokens / streamingSec).toFixed(1))
      : null;

    const ctxMeta = cm.chatStartMetadata?.contextWindowMetadata;
    const contextUsed = ctxMeta ? toNumber(ctxMeta.estimatedTokensUsed) : null;
    const contextMax = ctxMeta ? toNumber(ctxMeta.maxContextTokens) : null;
    const costInfo = estimateCost({ model, responseModel, inputTokens, cacheReadTokens, outputTokens });
    const indices = Array.isArray(entry.stepIndices) && entry.stepIndices.length > 0
      ? entry.stepIndices.map(toNumber)
      : [valid.length];
    const stepIndex = indices[0];
    const lastStepIndex = Math.max(...indices);

    if (ctxMeta?.tokenBreakdown) {
      const parsedTb = parseTokenBreakdown(ctxMeta.tokenBreakdown);
      if (parsedTb) {
        lastTokenBreakdown = parsedTb;
        lastTokenBreakdownStep = lastStepIndex;
        if (parsedTb.systemOverhead > 0) lastSystemOverheadTokens = parsedTb.systemOverhead;
      }
    }

    valid.push({
      stepIndex,
      lastStepIndex,
      model,
      responseModel,
      inputTokens,
      cacheReadTokens,
      outputTokens,
      thinkingTokens,
      responseTokens,
      totalTokens,
      ttftSec: ttftSec !== null ? Number(ttftSec.toFixed(2)) : null,
      streamingSec: streamingSec !== null ? Number(streamingSec.toFixed(2)) : null,
      tps,
      contextUsed,
      contextMax,
      cost: costInfo.totalCost,
      cacheSavings: costInfo.cacheSavings,
    });
  }

  const createdMs = Date.parse(createdTime);
  const modifiedMs = Date.parse(lastModifiedTime);
  const start = Number.isFinite(createdMs) && createdMs > 0 ? createdMs : modifiedMs || Date.now();
  const end = Number.isFinite(modifiedMs) && modifiedMs >= start ? modifiedMs : start;
  const count = valid.length;

  const generations = valid.map((g, idx) => {
    const ratio = count <= 1 ? 1 : idx / (count - 1);
    const ts = Math.round(start + (end - start) * ratio);
    return { ...g, timestamp: new Date(ts).toISOString() };
  });

  return { generations, lastTokenBreakdown, lastTokenBreakdownStep, lastSystemOverheadTokens };
}

async function fetchSingleConversation(id, summary) {
  const meta = await lsRpc('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id });
  const annotations = summary?.annotations || {};
  const subSpec = summary?.trajectoryMetadata?.subagentSpec || {};
  const role = String(subSpec.role || '').trim();
  const agentType = String(subSpec.typeName || summary?.trajectoryMetadata?.agentScript?.name || '').trim();
  const modelOption = String(subSpec.modelOption || '').trim();
  const title = role || annotations.title || summary?.title || summary?.summary || `Rozmowa ${id.slice(0, 8)}`;
  const createdTime = summary?.createdTime || summary?.lastModifiedTime || new Date().toISOString();
  const lastModifiedTime = summary?.lastModifiedTime || createdTime;
  const stepCount = toNumber(summary?.stepCount);
  const status = normalizeTrajectoryStatus(summary);
  const parentConversationId = summary?.parentConversationId || summary?.trajectoryMetadata?.parentConversationId || '';
  const isSubagent = Boolean(parentConversationId || toNumber(summary?.nestingDepth) > 0 || role);
  const {
    generations,
    lastTokenBreakdown,
    lastTokenBreakdownStep,
    lastSystemOverheadTokens,
  } = extractGenerations(meta, createdTime, lastModifiedTime);

  return {
    id,
    title,
    role,
    agentType,
    modelOption,
    status,
    createdTime,
    lastModifiedTime,
    stepCount,
    parentConversationId,
    isSubagent,
    generations,
    lastTokenBreakdown,
    lastTokenBreakdownStep,
    lastSystemOverheadTokens,
  };
}

export async function syncConversations({ force = false, priorityId = '' } = {}) {
  const now = Date.now();
  if (!force && lastSyncAt && now - lastSyncAt < SYNC_COOLDOWN_MS) {
    return { live: !lastSyncError, error: lastSyncError };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      const response = await lsRpc('GetAllCascadeTrajectories', {});
      const map = response?.trajectorySummaries || {};
      const entries = Object.entries(map).sort((a, b) => {
        if (priorityId && a[0] === priorityId) return -1;
        if (priorityId && b[0] === priorityId) return 1;
        return Date.parse(b[1]?.lastModifiedTime || 0) - Date.parse(a[1]?.lastModifiedTime || 0);
      });

      let dirty = false;

      // Prune conversations that no longer exist in Language Server
      for (const cachedId of Object.keys(diskCache.conversations)) {
        if (!Object.prototype.hasOwnProperty.call(map, cachedId)) {
          delete diskCache.conversations[cachedId];
          dirty = true;
        }
      }

      const forceTopIds = force && !priorityId
        ? new Set(entries.slice(0, 3).map(([id]) => id))
        : new Set();

      const queue = [...entries];
      const WORKERS = 4;

      async function worker() {
        while (queue.length > 0) {
          const [id, summary] = queue.shift();
          const prev = diskCache.conversations[id];
          const stepCount = toNumber(summary?.stepCount);
          const lastMod = summary?.lastModifiedTime || '';
          const liveStatus = normalizeTrajectoryStatus(summary);
          const isPriority = (priorityId && id === priorityId) || forceTopIds.has(id) || liveStatus === 'running';

          if (!isPriority && prev && prev.stepCount === stepCount && prev.lastModifiedTime === lastMod && prev.status === liveStatus && Array.isArray(prev.generations)) {
            continue;
          }
          try {
            const fresh = await fetchSingleConversation(id, summary);
            diskCache.conversations[id] = fresh;
            dirty = true;
          } catch {
            // Keep cached copy if single conversation fails.
          }
        }
      }

      await Promise.all(Array.from({ length: WORKERS }, () => worker()));
      if (dirty) saveDiskCache();
      lastSyncAt = Date.now();
      lastSyncError = null;
      return { live: true, error: null };
    } catch (err) {
      lastSyncError = err.message || 'Sync error';
      lastSyncAt = Date.now();
      return { live: false, error: lastSyncError };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

function inspectTranscript(conversationId) {
  if (!conversationId || !/^[0-9a-f-]{8,}$/i.test(conversationId)) return null;
  const logDir = join(BRAIN_DIR, conversationId, '.system_generated', 'logs');
  const fullPath = join(logDir, 'transcript_full.jsonl');
  const compactPath = join(logDir, 'transcript.jsonl');
  const filePath = existsSync(fullPath) ? fullPath : existsSync(compactPath) ? compactPath : null;
  if (!filePath) return null;

  try {
    const raw = readFileSync(filePath, 'utf8');
    const lines = raw.split('\n');
    const rows = [];
    let compactionCount = 0;
    let lastCheckpointIdx = -1;
    let lastCheckpointStepIndex = null;
    let lastCheckpointAt = null;

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line);
        const idx = rows.length;
        rows.push(row);
        if (String(row.type || '') === 'CHECKPOINT') {
          compactionCount += 1;
          lastCheckpointIdx = idx;
          const hasStepIdx = row.step_index !== undefined && row.step_index !== null && row.step_index !== '';
          const stepIdx = hasStepIdx ? Number(row.step_index) : NaN;
          lastCheckpointStepIndex = Number.isFinite(stepIdx) ? stepIdx : null;
          lastCheckpointAt = row.created_at || null;
        }
      } catch {
        // Skip malformed line
      }
    }

    const activeRows = lastCheckpointIdx >= 0 ? rows.slice(lastCheckpointIdx) : rows;
    const chars = { checkpoint: 0, user: 0, assistant: 0, thinking: 0, tools: 0 };

    for (const row of activeRows) {
      const type = String(row.type || '');
      const source = String(row.source || '');
      if (type === 'CHECKPOINT') {
        chars.checkpoint += String(row.content || '').length;
      } else if (type === 'USER_INPUT' || source === 'USER_EXPLICIT') {
        chars.user += String(row.content || '').length;
      } else if (type === 'PLANNER_RESPONSE') {
        chars.assistant += String(row.content || '').length;
        chars.thinking += String(row.thinking || '').length;
        if (row.tool_calls) chars.tools += JSON.stringify(row.tool_calls).length;
      } else {
        chars.tools += String(row.content || '').length;
      }
    }

    const totalActiveChars = chars.checkpoint + chars.user + chars.assistant + chars.thinking + chars.tools;
    return {
      compactionCount,
      lastCheckpointStepIndex,
      lastCheckpointAt,
      chars,
      totalActiveChars,
    };
  } catch {
    return null;
  }
}

function cleanTaskSummary(rawContent) {
  let text = String(rawContent || '');
  const contentMatch = text.match(/content=([\s\S]*?)<\/SYSTEM_MESSAGE>/i);
  if (contentMatch) text = contentMatch[1];
  text = text
    .replace(/<\/?SYSTEM_MESSAGE>/gi, ' ')
    .replace(/The following is a <SYSTEM_MESSAGE>[\s\S]*?\[Message\][^\n]*?content=/i, '')
    .replace(/`?[A-Za-z]:\\[^\s`'",)]+\\([^\\/\s`'",)]+)`?/g, '$1')
    .replace(/`?\/[^\s`'",)]+\/([^\\/\s`'",)]+)`?/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 145) {
    text = `${text.slice(0, 142).trimEnd()}…`;
  }
  return text;
}

function describeToolCall(tc) {
  if (!tc || !tc.name) return null;
  const name = String(tc.name);
  const args = tc.args || {};
  const stripQ = (v) => String(v || '').replace(/^"|"$/g, '');
  const baseName = (p) => {
    const s = stripQ(p).replace(/\\/g, '/');
    return s.split('/').filter(Boolean).pop() || s;
  };
  if (name === 'read_file' && args.Path) {
    const target = baseName(args.Path);
    return { kind: 'read', target, text: `Czyta ${target}` };
  }
  if (name === 'edit_file' && args.Path) {
    const target = baseName(args.Path);
    return { kind: 'edit', target, text: `Edytuje ${target}` };
  }
  if (name === 'write_file' && args.Path) {
    const target = baseName(args.Path);
    return { kind: 'write', target, text: `Zapisuje ${target}` };
  }
  if (name === 'run_command') {
    const summary = stripQ(args.toolSummary);
    return summary
      ? { kind: 'command', target: summary.slice(0, 48), text: `Komenda: ${summary.slice(0, 48)}` }
      : { kind: 'command_generic', target: '', text: 'Uruchamia polecenie' };
  }
  if (name === 'send_message') return { kind: 'send_report', target: '', text: 'Wysyła raport do koordynatora' };
  if (name === 'search_web') return { kind: 'search_web', target: '', text: 'Przeszukuje sieć' };
  if (name.includes('browser') || name.includes('page') || name.includes('screenshot')) {
    return { kind: 'browser', target: '', text: 'Analizuje interfejs w przeglądarce' };
  }
  return { kind: 'tool', target: name, text: `Narzędzie: ${name}` };
}

function inspectSubagentActivity(conversationId, status) {
  if (!conversationId || !/^[0-9a-f-]{8,}$/i.test(conversationId)) {
    return { taskSummary: '', currentActivity: '', activityMeta: null, toolCallsCount: 0 };
  }
  const logPath = join(BRAIN_DIR, conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(logPath)) {
    return { taskSummary: '', currentActivity: '', activityMeta: null, toolCallsCount: 0 };
  }

  try {
    const mtimeMs = statSync(logPath).mtimeMs;
    const cached = subagentActivityCache.get(conversationId);
    if (cached && cached.mtimeMs === mtimeMs && cached.status === status) {
      return cached.result;
    }

    const raw = readFileSync(logPath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim());
    let taskSummary = '';
    let lastTool = null;
    let lastTextSummary = '';
    let toolCallsCount = 0;

    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (!taskSummary && (row.type === 'SYSTEM_MESSAGE' || row.type === 'USER_INPUT')) {
          taskSummary = cleanTaskSummary(row.content);
        }
        if (Array.isArray(row.tool_calls) && row.tool_calls.length > 0) {
          toolCallsCount += row.tool_calls.length;
          const desc = describeToolCall(row.tool_calls[row.tool_calls.length - 1]);
          if (desc) lastTool = desc;
        }
        if (row.type === 'PLANNER_RESPONSE' && row.content) {
          const clean = String(row.content).replace(/\s+/g, ' ').trim();
          if (clean) lastTextSummary = clean.length > 70 ? `${clean.slice(0, 67)}…` : clean;
        }
      } catch {
        // Ignore malformed line
      }
    }

    let currentActivity = '';
    let activityMeta = null;
    if (status === 'running') {
      if (lastTool) {
        currentActivity = lastTool.text;
        activityMeta = { kind: lastTool.kind, target: lastTool.target };
      } else {
        currentActivity = 'Analizuje zadanie…';
        activityMeta = { kind: 'analyzing', target: '' };
      }
    } else if (status === 'killed') {
      currentActivity = 'Zatrzymany';
      activityMeta = { kind: 'stopped', target: '' };
    } else if (lastTool?.kind === 'send_report') {
      currentActivity = 'Wysłał raport do koordynatora ✓';
      activityMeta = { kind: 'sent_report', target: '' };
    } else if (lastTextSummary) {
      currentActivity = lastTextSummary;
      activityMeta = { kind: 'text', target: lastTextSummary };
    } else if (lastTool) {
      currentActivity = `Ostatnio: ${lastTool.text}`;
      activityMeta = { kind: 'last', target: lastTool.target, subKind: lastTool.kind };
    } else {
      currentActivity = 'Zakończył zadanie ✓';
      activityMeta = { kind: 'finished', target: '' };
    }

    const result = { taskSummary, currentActivity, activityMeta, toolCallsCount };
    subagentActivityCache.set(conversationId, { mtimeMs, status, result });
    return result;
  } catch {
    return { taskSummary: '', currentActivity: '', activityMeta: null, toolCallsCount: 0 };
  }
}

export function analyzeTranscriptCategories(transcriptInfo, targetTotalTokens) {
  if (!transcriptInfo || transcriptInfo.totalActiveChars <= 0) return null;
  const { chars, totalActiveChars } = transcriptInfo;

  // Estimate system/instructions overhead as remainder if targetTotalTokens > active transcript estimate
  const transcriptEstTokens = Math.round(totalActiveChars / 3.6);
  const total = Math.max(targetTotalTokens || 0, transcriptEstTokens);
  const systemTokens = targetTotalTokens && targetTotalTokens > transcriptEstTokens
    ? Math.max(0, targetTotalTokens - transcriptEstTokens)
    : 0;
  const scale = total > systemTokens ? (total - systemTokens) / totalActiveChars : 0;

  return [
    { key: 'system', label: 'System / Reguły / MCP', tokens: Math.round(systemTokens), color: '#8b5cf6' },
    { key: 'checkpoint', label: 'Podsumowanie (/compact)', tokens: Math.round(chars.checkpoint * scale), color: '#6366f1' },
    { key: 'tools', label: 'Narzędzia i wyniki', tokens: Math.round(chars.tools * scale), color: '#06b6d4' },
    { key: 'assistant', label: 'Odpowiedzi agenta', tokens: Math.round(chars.assistant * scale), color: '#10b981' },
    { key: 'thinking', label: 'Myślenie (Thinking)', tokens: Math.round(chars.thinking * scale), color: '#f59e0b' },
    { key: 'user', label: 'Wiadomości użytkownika', tokens: Math.round(chars.user * scale), color: '#3b82f6' },
  ].filter((c) => c.tokens > 0);
}

export async function getConversationDetails(requestedId, force = false) {
  const sync = await syncConversations({ force, priorityId: requestedId || '' });
  const all = Object.values(diskCache.conversations || {})
    .sort((a, b) => Date.parse(b.lastModifiedTime || 0) - Date.parse(a.lastModifiedTime || 0));

  const toListSummary = (c) => {
    const gens = c.generations || [];
    const last = gens[gens.length - 1];
    let totalCost = 0;
    let totalTokens = 0;
    for (const g of gens) {
      totalCost += g.cost || 0;
      totalTokens += g.totalTokens || 0;
    }
    return {
      id: c.id,
      title: c.title,
      role: c.role || '',
      agentType: c.agentType || '',
      status: c.status || 'idle',
      lastModifiedTime: c.lastModifiedTime,
      isSubagent: c.isSubagent,
      turns: gens.length,
      model: last?.model || '—',
      contextUsed: last?.contextUsed ?? null,
      contextMax: last?.contextMax ?? null,
      totalTokens,
      totalCost,
    };
  };

  const conversationsList = all.slice(0, 60).map(toListSummary);

  const target = (requestedId && diskCache.conversations[requestedId])
    || all.find((c) => !c.isSubagent && (c.generations?.length || 0) > 0)
    || all[0]
    || null;

  if (target && !conversationsList.some((x) => x.id === target.id)) {
    conversationsList.unshift(toListSummary(target));
  }

  if (!target) {
    return { found: false, sync, conversations: conversationsList };
  }

  const gens = target.generations || [];
  let sumInput = 0;
  let sumCache = 0;
  let sumOutput = 0;
  let sumThinking = 0;
  let sumResponse = 0;
  let sumCost = 0;
  let sumSavings = 0;
  let streamTokensSum = 0;
  let streamSecSum = 0;
  let ttftSum = 0;
  let ttftCount = 0;

  for (const g of gens) {
    sumInput += g.inputTokens;
    sumCache += g.cacheReadTokens;
    sumOutput += g.outputTokens;
    sumThinking += g.thinkingTokens;
    sumResponse += g.responseTokens;
    sumCost += g.cost;
    sumSavings += g.cacheSavings;
    if (g.streamingSec !== null && g.streamingSec >= 0.2 && g.outputTokens > 0) {
      streamTokensSum += g.outputTokens;
      streamSecSum += g.streamingSec;
    }
    if (g.ttftSec !== null && g.ttftSec >= 0) {
      ttftSum += g.ttftSec;
      ttftCount += 1;
    }
  }

  const last = gens[gens.length - 1] || null;
  const lastInputTotal = last ? last.inputTokens + last.cacheReadTokens : 0;
  const lastCacheRate = lastInputTotal > 0 ? (last.cacheReadTokens / lastInputTotal) * 100 : 0;
  const sessionInputTotal = sumInput + sumCache;
  const sessionCacheRate = sessionInputTotal > 0 ? (sumCache / sessionInputTotal) * 100 : 0;

  const rawContextUsed = last?.contextUsed ?? (last ? last.inputTokens + last.cacheReadTokens + last.outputTokens : 0);
  const contextMax = last?.contextMax ?? 256000;
  const lastGenStep = last ? Math.max(toNumber(last.stepIndex), toNumber(last.lastStepIndex)) : -1;

  const transcriptInfo = inspectTranscript(target.id);
  const compactionCount = transcriptInfo?.compactionCount || 0;
  const compactedPending = Boolean(
    transcriptInfo &&
    transcriptInfo.lastCheckpointStepIndex !== null &&
    transcriptInfo.lastCheckpointStepIndex > lastGenStep
  );

  let contextUsed = rawContextUsed;
  if (compactedPending) {
    const baseSystem = toNumber(target.lastSystemOverheadTokens) || 26000;
    const estActive = Math.round((transcriptInfo.totalActiveChars || 0) / 3.4);
    contextUsed = Math.min(contextMax, Math.max(1000, baseSystem + estActive));
    // Also reflect the post-compact estimate in the conversation selector entry
    const listItem = conversationsList.find((x) => x.id === target.id);
    if (listItem) listItem.contextUsed = contextUsed;
  }

  const contextPct = contextMax > 0 ? Math.min(100, (contextUsed / contextMax) * 100) : 0;
  const preCompactPct = compactedPending && contextMax > 0
    ? Number(Math.min(100, (rawContextUsed / contextMax) * 100).toFixed(1))
    : null;

  const hasFreshExactBreakdown = Boolean(
    !compactedPending &&
    target.lastTokenBreakdown?.categories?.length > 0 &&
    target.lastTokenBreakdownStep >= (transcriptInfo?.lastCheckpointStepIndex ?? -1) &&
    lastGenStep - target.lastTokenBreakdownStep <= 6
  );

  const categories = hasFreshExactBreakdown
    ? target.lastTokenBreakdown.categories
    : analyzeTranscriptCategories(transcriptInfo, contextUsed);
  const categoriesExact = hasFreshExactBreakdown;

  // Build subagent tree belonging to this conversation (direct + nested children)
  const childrenByParent = new Map();
  for (const c of all) {
    if (!c.parentConversationId) continue;
    if (!childrenByParent.has(c.parentConversationId)) childrenByParent.set(c.parentConversationId, []);
    childrenByParent.get(c.parentConversationId).push(c);
  }

  const subagents = [];
  const visited = new Set([target.id]);
  const walkChildren = (parentId, depth) => {
    const kids = childrenByParent.get(parentId) || [];
    for (const kid of kids) {
      if (visited.has(kid.id)) continue;
      visited.add(kid.id);
      const kgens = kid.generations || [];
      let kIn = 0, kCache = 0, kOut = 0, kCost = 0, kSavings = 0, kStreamTok = 0, kStreamSec = 0;
      for (const g of kgens) {
        kIn += g.inputTokens;
        kCache += g.cacheReadTokens;
        kOut += g.outputTokens;
        kCost += g.cost;
        kSavings += g.cacheSavings;
        if (g.streamingSec !== null && g.streamingSec >= 0.2 && g.outputTokens > 0) {
          kStreamTok += g.outputTokens;
          kStreamSec += g.streamingSec;
        }
      }
      const kLast = kgens[kgens.length - 1];
      const kTot = kIn + kCache + kOut;
      const kStatus = kid.status || 'idle';
      const activity = inspectSubagentActivity(kid.id, kStatus);
      subagents.push({
        id: kid.id,
        title: kid.title,
        role: kid.role || '',
        agentType: kid.agentType || '',
        depth,
        status: kStatus,
        createdTime: kid.createdTime || null,
        lastModifiedTime: kid.lastModifiedTime || null,
        durationSec: computeDurationSec(kid.createdTime, kid.lastModifiedTime, kStatus),
        taskSummary: activity.taskSummary,
        currentActivity: activity.currentActivity,
        activityMeta: activity.activityMeta,
        toolCallsCount: activity.toolCallsCount,
        model: kLast?.model || kid.modelOption || '—',
        turns: kgens.length,
        inputUncached: kIn,
        cacheRead: kCache,
        output: kOut,
        totalTokens: kTot,
        cacheRatePct: (kIn + kCache) > 0 ? Number(((kCache / (kIn + kCache)) * 100).toFixed(1)) : 0,
        avgTps: kStreamSec > 0 ? Number((kStreamTok / kStreamSec).toFixed(1)) : null,
        costUsd: kCost,
        cacheSavingsUsd: kSavings,
      });
      walkChildren(kid.id, depth + 1);
    }
  };
  walkChildren(target.id, 1);

  // Assign execution waves (agents started within 45s of each other belong to the same wave)
  const byCreatedAsc = [...subagents].sort((a, b) => Date.parse(a.createdTime || 0) - Date.parse(b.createdTime || 0));
  let currentWave = 0;
  let prevStartMs = -Infinity;
  const waveById = new Map();
  for (const s of byCreatedAsc) {
    const ts = Date.parse(s.createdTime || 0);
    if (!Number.isFinite(ts) || currentWave === 0 || ts - prevStartMs > 45_000) {
      currentWave += 1;
    }
    if (Number.isFinite(ts)) prevStartMs = ts;
    waveById.set(s.id, currentWave);
  }
  const latestWaveId = currentWave;

  // Sort for display: running first, then newest createdTime DESC
  subagents.sort((a, b) => {
    const aRun = a.status === 'running' ? 1 : 0;
    const bRun = b.status === 'running' ? 1 : 0;
    if (aRun !== bRun) return bRun - aRun;
    return Date.parse(b.createdTime || 0) - Date.parse(a.createdTime || 0);
  });

  const rootTotalTokens = sumInput + sumCache + sumOutput;
  const subTotalTokens = subagents.reduce((s, x) => s + x.totalTokens, 0);
  const subTotalCost = subagents.reduce((s, x) => s + x.costUsd, 0);
  const treeTotalTokens = rootTotalTokens + subTotalTokens;
  const treeTotalCost = sumCost + subTotalCost;

  const subagentsWithShare = subagents.map((s) => {
    const waveId = waveById.get(s.id) || 1;
    return {
      ...s,
      waveId,
      isLatestWave: waveId === latestWaveId,
      tokenSharePct: treeTotalTokens > 0 ? Number(((s.totalTokens / treeTotalTokens) * 100).toFixed(1)) : 0,
      costSharePct: treeTotalCost > 0 ? Number(((s.costUsd / treeTotalCost) * 100).toFixed(1)) : 0,
    };
  });
  const activeCount = subagentsWithShare.filter((s) => s.status === 'running').length;

  const rootStatus = target.status || 'idle';
  const rootDurationSec = computeDurationSec(target.createdTime, target.lastModifiedTime, rootStatus);

  return {
    found: true,
    sync,
    conversation: {
      id: target.id,
      title: target.title,
      status: rootStatus,
      createdTime: target.createdTime || null,
      durationSec: rootDurationSec,
      parentConversationId: target.parentConversationId || '',
      isSubagent: Boolean(target.isSubagent),
      lastModifiedTime: target.lastModifiedTime,
      model: last?.model || '—',
      turns: gens.length,
      context: {
        used: contextUsed,
        max: contextMax,
        remaining: Math.max(0, contextMax - contextUsed),
        pct: Number(contextPct.toFixed(1)),
        compactedPending,
        compactionCount,
        compactedAt: transcriptInfo?.lastCheckpointAt || null,
        preCompactPct,
      },
      speed: {
        lastTps: last?.tps ?? null,
        avgTps: streamSecSum > 0 ? Number((streamTokensSum / streamSecSum).toFixed(1)) : null,
        lastTtftSec: last?.ttftSec ?? null,
        avgTtftSec: ttftCount > 0 ? Number((ttftSum / ttftCount).toFixed(2)) : null,
      },
      cache: {
        lastRatePct: Number(lastCacheRate.toFixed(1)),
        sessionRatePct: Number(sessionCacheRate.toFixed(1)),
        savingsUsd: sumSavings,
      },
      tokens: {
        inputUncached: sumInput,
        cacheRead: sumCache,
        thinking: sumThinking,
        response: sumResponse,
        output: sumOutput,
        total: rootTotalTokens,
      },
      costUsd: sumCost,
      agentTree: {
        rootStatus,
        rootDurationSec,
        activeCount,
        waveCount: latestWaveId,
        latestWaveId,
        rootTokenSharePct: treeTotalTokens > 0 ? Number(((rootTotalTokens / treeTotalTokens) * 100).toFixed(1)) : 100,
        rootCostSharePct: treeTotalCost > 0 ? Number(((sumCost / treeTotalCost) * 100).toFixed(1)) : 100,
        totalTokensWithSubagents: treeTotalTokens,
        totalCostWithSubagents: treeTotalCost,
        subagents: subagentsWithShare,
      },
      categories,
      categoriesExact,
      recentTurns: gens.slice(-40).reverse(),
      series: (() => {
        const slice = gens.slice(-30);
        const offset = Math.max(0, gens.length - slice.length);
        return slice.map((g, i) => {
          const prevCtx = i > 0 ? slice[i - 1].contextUsed : null;
          const compactedBefore = Boolean(
            prevCtx && g.contextUsed && prevCtx > 60000 && g.contextUsed < prevCtx * 0.55
          );
          return {
            turn: offset + i + 1,
            tps: g.tps,
            ttftSec: g.ttftSec,
            contextUsed: g.contextUsed,
            outputTokens: g.outputTokens,
            cost: g.cost,
            compactedBefore,
          };
        });
      })(),
    },
    conversations: conversationsList,
  };
}

function getRangeConfig(range) {
  const now = Date.now();
  const H = 3600_000;
  const D = 24 * H;
  switch (range) {
    case '24h': return { cutoff: now - 24 * H, granularity: 'hour', days: 1 };
    case '7d': return { cutoff: now - 7 * D, granularity: 'day', days: 7 };
    case '30d': return { cutoff: now - 30 * D, granularity: 'day', days: 30 };
    default: return { cutoff: 0, granularity: 'day', days: null };
  }
}

function formatDayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatHourKey(d) {
  return `${formatDayKey(d)}T${String(d.getHours()).padStart(2, '0')}:00`;
}

export async function getAnalytics(range = '7d', force = false) {
  const sync = await syncConversations({ force });
  const { granularity, days } = getRangeConfig(range);
  const allConvs = Object.values(diskCache.conversations || {})
    .sort((a, b) => Date.parse(b.lastModifiedTime || 0) - Date.parse(a.lastModifiedTime || 0));

  const now = new Date();
  const buckets = new Map();
  let effectiveCutoff = 0;

  if (granularity === 'hour') {
    const start = new Date(now);
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() - 23);
    effectiveCutoff = start.getTime();
    for (let i = 0; i < 24; i++) {
      const d = new Date(start.getTime() + i * 3600_000);
      const key = formatHourKey(d);
      buckets.set(key, { key, label: `${String(d.getHours()).padStart(2, '0')}:00`, input: 0, cache: 0, output: 0, totalTokens: 0, cost: 0, requests: 0 });
    }
  } else {
    let minTs = Infinity;
    for (const c of allConvs) {
      for (const g of c.generations || []) {
        const ts = Date.parse(g.timestamp);
        if (Number.isFinite(ts) && ts < minTs) minTs = ts;
      }
    }
    const span = days || Math.max(7, Math.min(90, Number.isFinite(minTs) ? Math.ceil((now.getTime() - minTs) / 86400_000) + 1 : 7));
    const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    startDay.setDate(startDay.getDate() - (span - 1));
    effectiveCutoff = days ? startDay.getTime() : 0;
    for (let i = 0; i < span; i++) {
      const d = new Date(startDay.getTime() + i * 86400_000);
      const key = formatDayKey(d);
      buckets.set(key, { key, label: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`, input: 0, cache: 0, output: 0, totalTokens: 0, cost: 0, requests: 0 });
    }
  }

  const cutoff = effectiveCutoff;

  const models = new Map();
  const totals = {
    requests: 0,
    inputUncached: 0,
    cacheRead: 0,
    thinking: 0,
    response: 0,
    output: 0,
    totalTokens: 0,
    costUsd: 0,
    cacheSavingsUsd: 0,
    streamTokensSum: 0,
    streamSecSum: 0,
    ttftSum: 0,
    ttftCount: 0,
  };

  for (const c of allConvs) {
    for (const g of c.generations || []) {
      const ts = Date.parse(g.timestamp);
      if (!Number.isFinite(ts) || ts < cutoff) continue;

      totals.requests += 1;
      totals.inputUncached += g.inputTokens;
      totals.cacheRead += g.cacheReadTokens;
      totals.thinking += g.thinkingTokens;
      totals.response += g.responseTokens;
      totals.output += g.outputTokens;
      totals.totalTokens += g.totalTokens;
      totals.costUsd += g.cost;
      totals.cacheSavingsUsd += g.cacheSavings;
      if (g.streamingSec !== null && g.streamingSec >= 0.2 && g.outputTokens > 0) {
        totals.streamTokensSum += g.outputTokens;
        totals.streamSecSum += g.streamingSec;
      }
      if (g.ttftSec !== null && g.ttftSec >= 0) { totals.ttftSum += g.ttftSec; totals.ttftCount += 1; }

      const d = new Date(ts);
      const bKey = granularity === 'hour' ? formatHourKey(d) : formatDayKey(d);
      const b = buckets.get(bKey);
      if (b) {
        b.input += g.inputTokens;
        b.cache += g.cacheReadTokens;
        b.output += g.outputTokens;
        b.totalTokens += g.totalTokens;
        b.cost += g.cost;
        b.requests += 1;
      }

      const mKey = g.model || 'Unknown';
      let m = models.get(mKey);
      if (!m) {
        m = { model: mKey, requests: 0, input: 0, cache: 0, output: 0, totalTokens: 0, cost: 0, savings: 0, streamTokensSum: 0, streamSecSum: 0, ttftSum: 0, ttftCount: 0 };
        models.set(mKey, m);
      }
      m.requests += 1;
      m.input += g.inputTokens;
      m.cache += g.cacheReadTokens;
      m.output += g.outputTokens;
      m.totalTokens += g.totalTokens;
      m.cost += g.cost;
      m.savings += g.cacheSavings;
      if (g.streamingSec !== null && g.streamingSec >= 0.2 && g.outputTokens > 0) {
        m.streamTokensSum += g.outputTokens;
        m.streamSecSum += g.streamingSec;
      }
      if (g.ttftSec !== null && g.ttftSec >= 0) { m.ttftSum += g.ttftSec; m.ttftCount += 1; }
    }
  }

  const modelList = Array.from(models.values())
    .map((m) => ({
      model: m.model,
      requests: m.requests,
      totalTokens: m.totalTokens,
      cacheHitPct: (m.input + m.cache) > 0 ? Number(((m.cache / (m.input + m.cache)) * 100).toFixed(1)) : 0,
      avgTps: m.streamSecSum > 0 ? Number((m.streamTokensSum / m.streamSecSum).toFixed(1)) : null,
      avgTtftSec: m.ttftCount > 0 ? Number((m.ttftSum / m.ttftCount).toFixed(2)) : null,
      costUsd: m.cost,
      sharePct: totals.costUsd > 0 ? Number(((m.cost / totals.costUsd) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.costUsd - a.costUsd);

  const recentConversations = allConvs.slice(0, 12).map((c) => {
    const gens = c.generations || [];
    let totalCost = 0;
    let totalTokens = 0;
    for (const g of gens) {
      totalCost += g.cost || 0;
      totalTokens += g.totalTokens || 0;
    }
    return {
      id: c.id,
      title: c.title,
      isSubagent: Boolean(c.isSubagent),
      turns: gens.length,
      totalTokens,
      totalCost,
    };
  });

  const inputAll = totals.inputUncached + totals.cacheRead;
  return {
    range,
    granularity,
    sync,
    totals: {
      requests: totals.requests,
      totalTokens: totals.totalTokens,
      inputUncached: totals.inputUncached,
      cacheRead: totals.cacheRead,
      thinking: totals.thinking,
      response: totals.response,
      output: totals.output,
      cacheHitPct: inputAll > 0 ? Number(((totals.cacheRead / inputAll) * 100).toFixed(1)) : 0,
      costUsd: totals.costUsd,
      cacheSavingsUsd: totals.cacheSavingsUsd,
      avgTps: totals.streamSecSum > 0 ? Number((totals.streamTokensSum / totals.streamSecSum).toFixed(1)) : null,
      avgTtftSec: totals.ttftCount > 0 ? Number((totals.ttftSum / totals.ttftCount).toFixed(2)) : null,
    },
    buckets: Array.from(buckets.values()),
    models: modelList,
    recentConversations,
  };
}

export async function getQuota(force = false) {
  const now = Date.now();
  if (!force && quotaCache.at && !quotaCache.error && now - quotaCache.at < QUOTA_CACHE_TTL_MS && quotaCache.data) {
    return { ...quotaCache, fromCache: true };
  }
  if (quotaInFlight && !force) return quotaInFlight;

  const seq = ++quotaReqSeq;
  const run = (async () => {
    try {
      const payload = force ? { forceRefresh: true } : {};
      const res = await lsRpc('RetrieveUserQuotaSummary', payload);
      const rawGroups = Array.isArray(res?.response?.groups) && res.response.groups.length > 0
        ? res.response.groups
        : (Array.isArray(res?.response?.buckets) && res.response.buckets.length > 0
          ? [{ displayName: 'Limity', description: '', buckets: res.response.buckets }]
          : []);

      const groups = rawGroups.map((g) => ({
        displayName: g.displayName || 'Models',
        description: g.description || '',
        buckets: (g.buckets || []).map((b) => {
          const hasFraction = b.remainingFraction !== undefined && b.remainingFraction !== null && Number.isFinite(Number(b.remainingFraction));
          return {
            bucketId: b.bucketId || '',
            displayName: b.displayName || b.window || 'Limit',
            window: b.window || '',
            remainingPct: hasFraction ? Number(Math.min(100, Math.max(0, Number(b.remainingFraction) * 100)).toFixed(1)) : null,
            disabled: Boolean(b.disabled),
            resetTime: b.resetTime || null,
            description: b.description || '',
          };
        }),
      }));

      const fetchedAt = Date.now();
      const next = {
        at: fetchedAt,
        fetchedAt,
        data: {
          description: res?.response?.description || '',
          groups,
        },
        error: null,
      };
      if (seq === quotaReqSeq) quotaCache = next;
      return { ...next, fromCache: false };
    } catch (err) {
      const nextErr = {
        at: 0,
        fetchedAt: quotaCache.fetchedAt || null,
        data: quotaCache.data,
        error: err.message || 'Could not load quota limits',
      };
      if (seq === quotaReqSeq) quotaCache = nextErr;
      return { ...nextErr, fromCache: Boolean(nextErr.data) };
    } finally {
      if (quotaInFlight === run) quotaInFlight = null;
    }
  })();

  quotaInFlight = run;
  return run;
}
