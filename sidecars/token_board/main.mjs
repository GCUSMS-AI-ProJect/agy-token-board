import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import { resolveAppDataDir, scanLocalUsage, summarizeUsage } from './parser.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const UI_PATH = join(__dirname, 'ui.html');

const appDataDir = resolveAppDataDir();
const dataDir = join(appDataDir, 'plugin_data', 'agy-token-board');
const settingsPath = join(dataDir, 'settings.json');
const SYNC_INTERVAL_MS = 5 * 60 * 1000;

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function defaultSettings() {
  const host = hostname() || 'device';
  return {
    syncEnabled: false,
    serverUrl: '',
    userId: randomUUID(),
    nickname: host,
    deviceId: host,
    lastSyncAt: null,
    lastSyncError: '',
    lastAccepted: 0,
  };
}

function loadSettings() {
  ensureDir(dataDir);
  if (!existsSync(settingsPath)) {
    const def = defaultSettings();
    saveSettings(def);
    return def;
  }
  try {
    const raw = JSON.parse(readFileSync(settingsPath, 'utf8'));
    return { ...defaultSettings(), ...raw };
  } catch {
    const def = defaultSettings();
    saveSettings(def);
    return def;
  }
}

function saveSettings(next) {
  ensureDir(dataDir);
  writeFileSync(settingsPath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function normalizeServerUrl(url) {
  const trimmed = String(url || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('服务器地址格式无效，请以 http:// 或 https:// 开头');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 地址');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

let settings = loadSettings();

async function syncToBoard({ force = false } = {}) {
  const baseUrl = normalizeServerUrl(settings.serverUrl);
  if (!baseUrl) {
    throw new Error('请先填写自建排行榜地址');
  }
  if (!force && !settings.syncEnabled) {
    return { ok: false, skipped: true };
  }

  const scan = scanLocalUsage(appDataDir);
  const items = scan.buckets.map((b) => ({
    userId: settings.userId,
    nickname: settings.nickname || settings.deviceId,
    deviceId: settings.deviceId,
    day: b.day,
    model: b.model,
    inputTokens: b.inputTokens,
    cacheReadTokens: b.cacheReadTokens,
    outputTokens: b.outputTokens,
    turns: b.turns,
  }));

  if (!items.length) {
    settings = saveSettings({
      ...settings,
      lastSyncAt: Date.now(),
      lastSyncError: '',
      lastAccepted: 0,
    });
    return { ok: true, accepted: 0, lastSyncAt: settings.lastSyncAt };
  }

  const res = await fetch(`${baseUrl}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`服务端返回异常 (HTTP ${res.status})`);
  }
  const json = await res.json();
  settings = saveSettings({
    ...settings,
    lastSyncAt: Date.now(),
    lastSyncError: '',
    lastAccepted: Number(json?.accepted || 0),
  });
  return { ok: true, accepted: settings.lastAccepted, lastSyncAt: settings.lastSyncAt };
}

function buildPayloadPreview() {
  const scan = scanLocalUsage(appDataDir);
  const sample = scan.buckets[scan.buckets.length - 1] || {
    day: new Date().toISOString().slice(0, 10),
    model: 'gemini-model',
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    turns: 0,
  };
  return {
    userId: settings.userId,
    nickname: settings.nickname,
    deviceId: settings.deviceId,
    day: sample.day,
    model: sample.model,
    inputTokens: sample.inputTokens,
    cacheReadTokens: sample.cacheReadTokens,
    outputTokens: sample.outputTokens,
    turns: sample.turns,
  };
}

const app = new SidecarApp();

app.page('/', () => {
  const html = readFileSync(UI_PATH, 'utf8');
  return new Response(html, { contentType: 'text/html; charset=utf-8' });
});

app.api('/api/stats', (data) => {
  const range = ['all', '30d', '7d', 'today'].includes(data?.range) ? data.range : 'all';
  const scan = scanLocalUsage(appDataDir);
  return {
    ...summarizeUsage(scan, range),
    syncEnabled: settings.syncEnabled,
    serverUrl: settings.serverUrl,
    lastSyncAt: settings.lastSyncAt,
  };
}, 'GET');

app.api('/api/settings', () => {
  return {
    ...settings,
    preview: buildPayloadPreview(),
  };
}, 'GET');

app.api('/api/settings', (data) => {
  const normalizedUrl = normalizeServerUrl(data?.serverUrl ?? settings.serverUrl);
  const next = {
    ...settings,
    syncEnabled: Boolean(data?.syncEnabled),
    serverUrl: normalizedUrl,
    userId: String(data?.userId ?? settings.userId).trim().slice(0, 64) || settings.userId,
    nickname: String(data?.nickname ?? settings.nickname).trim().slice(0, 24) || hostname() || 'device',
    deviceId: String(data?.deviceId ?? settings.deviceId).trim().slice(0, 64) || hostname() || 'device',
  };
  settings = saveSettings(next);
  return {
    ...settings,
    preview: buildPayloadPreview(),
  };
}, 'POST');

app.api('/api/sync', async () => {
  try {
    return await syncToBoard({ force: true });
  } catch (err) {
    settings = saveSettings({
      ...settings,
      lastSyncError: String(err?.message || err),
    });
    return { ok: false, error: settings.lastSyncError };
  }
}, 'POST');

app.api('/api/leaderboard', async (data) => {
  const baseUrl = normalizeServerUrl(settings.serverUrl);
  if (!baseUrl) {
    return { configured: false, data: [], models: [], summary: null };
  }
  const qs = new URLSearchParams({
    metric: String(data?.metric || 'total'),
    range: String(data?.range || 'all'),
    model: String(data?.model || 'all'),
  });
  try {
    const res = await fetch(`${baseUrl}/api/leaderboard?${qs.toString()}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { configured: true, error: `服务端返回 HTTP ${res.status}`, data: [], models: [] };
    }
    const json = await res.json();
    return { configured: true, ...json };
  } catch (err) {
    return { configured: true, error: `无法连接排行榜：${err?.message || err}`, data: [], models: [] };
  }
}, 'GET');

// Periodic background sync only when user explicitly opts in.
const timer = setInterval(() => {
  if (!settings.syncEnabled || !settings.serverUrl) return;
  syncToBoard().catch((err) => {
    settings = saveSettings({ ...settings, lastSyncError: String(err?.message || err) });
  });
}, SYNC_INTERVAL_MS);
timer.unref?.();

await app.run();
