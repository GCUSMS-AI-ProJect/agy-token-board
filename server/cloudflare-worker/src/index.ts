export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const MAX_DAILY_TOTAL = 500_000_000;
const MAX_BATCH_SIZE = 500;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function cleanInt(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function cleanStr(val: unknown, maxLen: number, fallback = ""): string {
  const s = String(val ?? fallback).trim();
  return s ? s.slice(0, maxLen) : fallback;
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function handleReport(request: Request, env: Env): Promise<Response> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 2 * 1024 * 1024) {
    return jsonResponse({ error: "payload too large" }, 413);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid json" }, 400);
  }

  const rawItems: unknown[] =
    body && typeof body === "object" && Array.isArray(body.items) ? body.items : [body];

  if (rawItems.length > MAX_BATCH_SIZE) {
    return jsonResponse({ error: "too many items" }, 400);
  }

  const nowMs = Date.now();
  const stmt = env.DB.prepare(`
    INSERT INTO daily_usage (
      user_id, nickname, device_id, day, model,
      input_tokens, cache_read_tokens, output_tokens, turns, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, device_id, day, model) DO UPDATE SET
      nickname          = excluded.nickname,
      input_tokens      = MAX(daily_usage.input_tokens, excluded.input_tokens),
      cache_read_tokens = MAX(daily_usage.cache_read_tokens, excluded.cache_read_tokens),
      output_tokens     = MAX(daily_usage.output_tokens, excluded.output_tokens),
      turns             = MAX(daily_usage.turns, excluded.turns),
      updated_at        = excluded.updated_at
  `);

  const batch: D1PreparedStatement[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    const userId = cleanStr(it.userId ?? it.user_id, 64);
    const deviceId = cleanStr(it.deviceId ?? it.device_id, 64, "default");
    const day = cleanStr(it.day, 10);
    const model = cleanStr(it.model, 80, "unknown");
    if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;

    const nickname = cleanStr(it.nickname, 24, userId.slice(0, 12));
    const inp = cleanInt(it.inputTokens ?? it.input_tokens);
    const cache = cleanInt(it.cacheReadTokens ?? it.cache_read_tokens);
    const out = cleanInt(it.outputTokens ?? it.output_tokens);
    const turns = cleanInt(it.turns);
    if (inp + cache + out <= 0 || inp + cache + out > MAX_DAILY_TOTAL) continue;

    batch.push(stmt.bind(userId, nickname, deviceId, day, model, inp, cache, out, turns, nowMs));
  }

  if (batch.length > 0) {
    await env.DB.batch(batch);
  }
  return jsonResponse({ ok: true, accepted: batch.length });
}

async function handleLeaderboard(url: URL, env: Env): Promise<Response> {
  const metric = url.searchParams.get("metric") || "total";
  const rangeKey = url.searchParams.get("range") || "all";
  const modelFilter = url.searchParams.get("model") || "all";

  const orderMap: Record<string, string> = {
    total: "total_tokens DESC",
    cache_read: "cache_read_tokens DESC",
    hit_rate: "hit_rate DESC, total_tokens DESC",
    output: "output_tokens DESC",
    input: "input_tokens DESC",
  };
  const orderBy = orderMap[metric] || orderMap.total;

  const wheres: string[] = [];
  const params: string[] = [];
  if (rangeKey === "today") {
    wheres.push("day = ?");
    params.push(isoDateDaysAgo(0));
  } else if (rangeKey === "7d") {
    wheres.push("day >= ?");
    params.push(isoDateDaysAgo(6));
  } else if (rangeKey === "30d") {
    wheres.push("day >= ?");
    params.push(isoDateDaysAgo(29));
  }

  if (modelFilter && modelFilter !== "all") {
    wheres.push("model = ?");
    params.push(modelFilter);
  }

  const whereSql = wheres.length ? `WHERE ${wheres.join(" AND ")}` : "";
  const havingSql = metric === "hit_rate" ? "HAVING SUM(input_tokens + cache_read_tokens) >= 10000" : "";

  const rowsRes = await env.DB.prepare(`
    SELECT
      user_id,
      MAX(nickname) AS nickname,
      COUNT(DISTINCT device_id) AS devices,
      SUM(input_tokens) AS input_tokens,
      SUM(cache_read_tokens) AS cache_read_tokens,
      SUM(output_tokens) AS output_tokens,
      SUM(input_tokens + cache_read_tokens + output_tokens) AS total_tokens,
      SUM(turns) AS turns,
      ROUND(
        CASE WHEN SUM(input_tokens + cache_read_tokens) > 0
          THEN SUM(cache_read_tokens) * 100.0 / SUM(input_tokens + cache_read_tokens)
          ELSE 0 END, 1
      ) AS hit_rate,
      MAX(updated_at) AS updated_at
    FROM daily_usage
    ${whereSql}
    GROUP BY user_id
    ${havingSql}
    ORDER BY ${orderBy}
    LIMIT 50
  `).bind(...params).all();

  const summary = await env.DB.prepare(`
    SELECT
      COUNT(DISTINCT user_id) AS users,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS total_tokens,
      COALESCE(SUM(turns), 0) AS turns
    FROM daily_usage
    ${whereSql}
  `).bind(...params).first<Record<string, number>>();

  const modelsRes = await env.DB.prepare(
    "SELECT DISTINCT model FROM daily_usage ORDER BY model"
  ).all<{ model: string }>();

  const inp = Number(summary?.input_tokens || 0);
  const cache = Number(summary?.cache_read_tokens || 0);
  const totalIn = inp + cache;
  const hitRate = totalIn > 0 ? Number(((cache * 100) / totalIn).toFixed(1)) : 0;

  return jsonResponse({
    metric: metric in orderMap ? metric : "total",
    range: rangeKey,
    model: modelFilter,
    models: (modelsRes.results || []).map((r) => r.model),
    summary: {
      users: Number(summary?.users || 0),
      total_tokens: Number(summary?.total_tokens || 0),
      cache_read_tokens: cache,
      input_tokens: inp,
      output_tokens: Number(summary?.output_tokens || 0),
      turns: Number(summary?.turns || 0),
      hit_rate: hitRate,
    },
    data: rowsRes.results || [],
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({ ok: true });
    }
    if (url.pathname === "/api/report" && request.method === "POST") {
      return handleReport(request, env);
    }
    if (url.pathname === "/api/leaderboard" && request.method === "GET") {
      return handleLeaderboard(url, env);
    }
    return env.ASSETS.fetch(request);
  },
};
