/**
 * Telemetry HUD sidecar entrypoint (Antigravity SidecarApp SDK).
 */

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getAnalytics, getConversationDetails, getQuota } from './data.mjs';

const { SidecarApp, Response } = await import('sidecar_sdk').catch(() =>
  import(
    pathToFileURL(
      join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'index.mjs')
    ).href
  )
);

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEC_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const app = new SidecarApp();

const serveHtml = () =>
  new Response(readFileSync(join(__dirname, 'index.html'), 'utf-8'), {
    contentType: 'text/html; charset=utf-8',
    headers: SEC_HEADERS,
  });

const serveJs = (relPath) => () =>
  new Response(readFileSync(join(__dirname, relPath), 'utf-8'), {
    contentType: 'application/javascript; charset=utf-8',
    headers: SEC_HEADERS,
  });

const serveJson = (obj) =>
  new Response(JSON.stringify(obj), {
    contentType: 'application/json; charset=utf-8',
    headers: SEC_HEADERS,
  });

app.page('/', serveHtml);
app.page('/full', serveHtml);

app.api(
  '/styles.css',
  () => new Response(readFileSync(join(__dirname, 'styles.css'), 'utf-8'), { contentType: 'text/css; charset=utf-8', headers: SEC_HEADERS }),
  'GET'
);

app.api('/app.js', serveJs('app.js'), 'GET');
app.api('/ui/i18n.mjs', serveJs('ui/i18n.mjs'), 'GET');
app.api('/ui/formatters.mjs', serveJs('ui/formatters.mjs'), 'GET');
app.api('/ui/charts.mjs', serveJs('ui/charts.mjs'), 'GET');
app.api('/ui/conv-picker.mjs', serveJs('ui/conv-picker.mjs'), 'GET');
app.api('/ui/tooltip.mjs', serveJs('ui/tooltip.mjs'), 'GET');
app.api('/ui/views-basic.mjs', serveJs('ui/views-basic.mjs'), 'GET');
app.api('/ui/views-pro.mjs', serveJs('ui/views-pro.mjs'), 'GET');
app.api('/ui/views-agents.mjs', serveJs('ui/views-agents.mjs'), 'GET');

app.api(
  '/api/conversation',
  async (data) => {
    const requested = typeof data.conversationId === 'string' ? data.conversationId.trim() : '';
    const convId = requested || app.config.conversationId || '';
    const force = data.force === '1' || data.force === 'true';
    return serveJson(await getConversationDetails(convId, force));
  },
  'GET'
);

app.api(
  '/api/analytics',
  async (data) => {
    const range = typeof data.range === 'string' ? data.range : '7d';
    const force = data.force === '1' || data.force === 'true';
    return serveJson(await getAnalytics(range, force));
  },
  'GET'
);

app.api(
  '/api/quota',
  async (data) => {
    const force = data.force === '1' || data.force === 'true';
    return serveJson(await getQuota(force));
  },
  'GET'
);

app.run();
