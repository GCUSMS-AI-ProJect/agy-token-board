#!/usr/bin/env python3
"""Minimal Token & Cache Leaderboard server (stdlib only: http.server + sqlite3)."""

import json
import os
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "board.db")
INDEX_PATH = os.path.join(BASE_DIR, "index.html")
HOST = os.environ.get("BOARD_HOST", "0.0.0.0")
PORT = int(os.environ.get("BOARD_PORT", "8080"))
MAX_DAILY_TOTAL = 500_000_000

_db_lock = threading.Lock()


def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA temp_store = MEMORY;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def init_db():
    with _db_lock:
        conn = get_conn()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS daily_usage (
                    user_id           TEXT NOT NULL,
                    nickname          TEXT NOT NULL,
                    device_id         TEXT NOT NULL,
                    day               TEXT NOT NULL,
                    model             TEXT NOT NULL,
                    input_tokens      INTEGER NOT NULL DEFAULT 0,
                    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens     INTEGER NOT NULL DEFAULT 0,
                    turns             INTEGER NOT NULL DEFAULT 0,
                    updated_at        INTEGER NOT NULL,
                    PRIMARY KEY (user_id, device_id, day, model)
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_daily_day ON daily_usage (day)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_daily_model ON daily_usage (model)")
            conn.commit()
        finally:
            conn.close()


def clean_int(val):
    try:
        n = int(val)
        return n if n > 0 else 0
    except (TypeError, ValueError):
        return 0


def clean_str(val, max_len, default=""):
    s = str(val if val is not None else default).strip()
    return s[:max_len] if s else default


def upsert_items(items):
    now_ms = int(time.time() * 1000)
    rows = []
    for item in items:
        if not isinstance(item, dict):
            continue
        user_id = clean_str(item.get("userId") or item.get("user_id"), 64)
        device_id = clean_str(item.get("deviceId") or item.get("device_id"), 64, "default")
        day = clean_str(item.get("day"), 10)
        model = clean_str(item.get("model"), 80, "unknown")
        if not user_id or len(day) != 10:
            continue
        nickname = clean_str(item.get("nickname"), 24, user_id[:12])
        inp = clean_int(item.get("inputTokens") if "inputTokens" in item else item.get("input_tokens"))
        cache = clean_int(item.get("cacheReadTokens") if "cacheReadTokens" in item else item.get("cache_read_tokens"))
        out = clean_int(item.get("outputTokens") if "outputTokens" in item else item.get("output_tokens"))
        turns = clean_int(item.get("turns"))
        if inp + cache + out <= 0 or inp + cache + out > MAX_DAILY_TOTAL:
            continue
        rows.append((user_id, nickname, device_id, day, model, inp, cache, out, turns, now_ms))

    if not rows:
        return 0

    with _db_lock:
        conn = get_conn()
        try:
            conn.executemany(
                """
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
                """,
                rows,
            )
            conn.commit()
        finally:
            conn.close()
    return len(rows)


def query_leaderboard(metric, range_key, model_filter):
    order_map = {
        "total": "total_tokens DESC",
        "cache_read": "cache_read_tokens DESC",
        "hit_rate": "hit_rate DESC, total_tokens DESC",
        "output": "output_tokens DESC",
        "input": "input_tokens DESC",
    }
    order_by = order_map.get(metric, order_map["total"])

    wheres = []
    params = []
    today = datetime.now(timezone.utc).date()
    if range_key == "today":
        wheres.append("day = ?")
        params.append(today.isoformat())
    elif range_key == "7d":
        wheres.append("day >= ?")
        params.append((today - timedelta(days=6)).isoformat())
    elif range_key == "30d":
        wheres.append("day >= ?")
        params.append((today - timedelta(days=29)).isoformat())

    if model_filter and model_filter != "all":
        wheres.append("model = ?")
        params.append(model_filter)

    where_sql = ("WHERE " + " AND ".join(wheres)) if wheres else ""
    having_sql = ""
    if metric == "hit_rate":
        having_sql = "HAVING SUM(input_tokens + cache_read_tokens) >= 10000"

    conn = get_conn()
    try:
        rows = conn.execute(
            f"""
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
            {where_sql}
            GROUP BY user_id
            {having_sql}
            ORDER BY {order_by}
            LIMIT 50
            """,
            params,
        ).fetchall()

        summary_row = conn.execute(
            f"""
            SELECT
                COUNT(DISTINCT user_id) AS users,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                COALESCE(SUM(input_tokens + cache_read_tokens + output_tokens), 0) AS total_tokens,
                COALESCE(SUM(turns), 0) AS turns
            FROM daily_usage
            {where_sql}
            """,
            params,
        ).fetchone()

        models = [
            r["model"]
            for r in conn.execute(
                "SELECT DISTINCT model FROM daily_usage ORDER BY model"
            ).fetchall()
        ]
    finally:
        conn.close()

    total_in = summary_row["input_tokens"] + summary_row["cache_read_tokens"]
    avg_hit = round(summary_row["cache_read_tokens"] * 100.0 / total_in, 1) if total_in > 0 else 0.0

    return {
        "metric": metric if metric in order_map else "total",
        "range": range_key,
        "model": model_filter or "all",
        "models": models,
        "summary": {
            "users": summary_row["users"],
            "total_tokens": summary_row["total_tokens"],
            "cache_read_tokens": summary_row["cache_read_tokens"],
            "input_tokens": summary_row["input_tokens"],
            "output_tokens": summary_row["output_tokens"],
            "turns": summary_row["turns"],
            "hit_rate": avg_hit,
        },
        "data": [dict(r) for r in rows],
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path in ("/", "/index.html"):
            with open(INDEX_PATH, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if parsed.path == "/api/health":
            self._send_json({"ok": True})
            return

        if parsed.path == "/api/leaderboard":
            qs = parse_qs(parsed.query)
            metric = qs.get("metric", ["total"])[0]
            range_key = qs.get("range", ["all"])[0]
            model_filter = qs.get("model", ["all"])[0]
            self._send_json(query_leaderboard(metric, range_key, model_filter))
            return

        self._send_json({"error": "not found"}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/report":
            self._send_json({"error": "not found"}, 404)
            return

        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0 or length > 2 * 1024 * 1024:
            self._send_json({"error": "invalid payload size"}, 400)
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json({"error": "invalid json"}, 400)
            return

        items = payload.get("items") if isinstance(payload, dict) and isinstance(payload.get("items"), list) else [payload]
        count = upsert_items(items)
        self._send_json({"ok": True, "accepted": count})


if __name__ == "__main__":
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Token Leaderboard running at http://{HOST}:{PORT}", flush=True)
    server.serve_forever()