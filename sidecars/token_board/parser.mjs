import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Resolve the Antigravity app data root without blocking symlinks/junctions.
 */
export function resolveAppDataDir() {
  const candidates = [
    process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR,
    process.env.ANTIGRAVITY_APP_DATA_DIR,
    join(homedir(), '.gemini', 'antigravity'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'brain'))) return dir;
  }
  return candidates[0];
}

// Lightweight in-memory file cache keyed by path so repeated refreshes only re-read changed logs.
const fileCache = new Map();

function cleanInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function parseLogFile(filePath, convId) {
  let st;
  try {
    st = statSync(filePath);
  } catch {
    return [];
  }
  const cached = fileCache.get(filePath);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
    return cached.entries;
  }

  let raw = '';
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }

  const seenSteps = new Set();
  const entries = [];
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (
      !line ||
      (!line.includes('"input_tokens"') &&
        !line.includes('"cache_read_tokens"') &&
        !line.includes('"output_tokens"'))
    ) {
      continue;
    }
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const input = cleanInt(obj.input_tokens);
    const cacheRead = cleanInt(obj.cache_read_tokens);
    const output = cleanInt(obj.output_tokens);
    if (input + cacheRead + output <= 0) continue;

    const stepKey = `${convId}|${obj.step_index ?? ''}`;
    if (seenSteps.has(stepKey)) continue;
    seenSteps.add(stepKey);

    const createdAt = typeof obj.created_at === 'string' ? obj.created_at : '';
    const day = createdAt.length >= 10 ? createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const model = typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : 'unknown';

    entries.push({ day, model, input, cacheRead, output });
  }

  fileCache.set(filePath, { size: st.size, mtimeMs: st.mtimeMs, entries });
  return entries;
}

/**
 * Scan brain/ logs and return ONLY aggregated numeric counts per (day, model).
 * Chat content, thinking text, tool outputs, and account info are never retained or returned.
 */
export function scanLocalUsage(appDataDir = resolveAppDataDir()) {
  const brainDir = join(appDataDir, 'brain');
  const buckets = new Map();
  let conversations = 0;

  if (!existsSync(brainDir)) {
    return { appDataDir, conversations: 0, buckets: [] };
  }

  let dirs = [];
  try {
    dirs = readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return { appDataDir, conversations: 0, buckets: [] };
  }

  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const logsDir = join(brainDir, d.name, '.system_generated', 'logs');
    const fullLog = join(logsDir, 'transcript_full.jsonl');
    const compactLog = join(logsDir, 'transcript.jsonl');
    const target = existsSync(fullLog) ? fullLog : existsSync(compactLog) ? compactLog : null;
    if (!target) continue;

    const entries = parseLogFile(target, d.name);
    if (!entries.length) continue;
    conversations += 1;

    for (const e of entries) {
      const key = `${e.day}|${e.model}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          day: e.day,
          model: e.model,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          turns: 0,
        };
        buckets.set(key, b);
      }
      b.inputTokens += e.input;
      b.cacheReadTokens += e.cacheRead;
      b.outputTokens += e.output;
      b.turns += 1;
    }
  }

  return {
    appDataDir,
    conversations,
    buckets: [...buckets.values()].sort((a, b) => a.day.localeCompare(b.day) || a.model.localeCompare(b.model)),
  };
}

function dayCutoff(rangeKey) {
  const now = new Date();
  if (rangeKey === 'today') return now.toISOString().slice(0, 10);
  if (rangeKey === '7d') return new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10);
  if (rangeKey === '30d') return new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10);
  return '';
}

export function summarizeUsage(scan, rangeKey = 'all') {
  const cutoff = dayCutoff(rangeKey);
  const filtered = cutoff ? scan.buckets.filter((b) => b.day >= cutoff) : scan.buckets;

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let turns = 0;
  const byModel = new Map();

  for (const b of filtered) {
    inputTokens += b.inputTokens;
    cacheReadTokens += b.cacheReadTokens;
    outputTokens += b.outputTokens;
    turns += b.turns;

    let m = byModel.get(b.model);
    if (!m) {
      m = { model: b.model, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, totalTokens: 0, turns: 0, hitRate: 0 };
      byModel.set(b.model, m);
    }
    m.inputTokens += b.inputTokens;
    m.cacheReadTokens += b.cacheReadTokens;
    m.outputTokens += b.outputTokens;
    m.totalTokens += b.inputTokens + b.cacheReadTokens + b.outputTokens;
    m.turns += b.turns;
  }

  for (const m of byModel.values()) {
    const denom = m.inputTokens + m.cacheReadTokens;
    m.hitRate = denom > 0 ? Number(((m.cacheReadTokens * 100) / denom).toFixed(1)) : 0;
  }

  const totalInput = inputTokens + cacheReadTokens;
  const hitRate = totalInput > 0 ? Number(((cacheReadTokens * 100) / totalInput).toFixed(1)) : 0;

  return {
    range: rangeKey,
    conversations: scan.conversations,
    summary: {
      totalTokens: inputTokens + cacheReadTokens + outputTokens,
      cacheReadTokens,
      inputTokens,
      outputTokens,
      turns,
      hitRate,
    },
    models: [...byModel.values()].sort((a, b) => b.totalTokens - a.totalTokens),
  };
}
