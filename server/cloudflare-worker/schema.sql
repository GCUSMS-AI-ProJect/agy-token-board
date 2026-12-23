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
);

CREATE INDEX IF NOT EXISTS idx_daily_day ON daily_usage (day);
CREATE INDEX IF NOT EXISTS idx_daily_model ON daily_usage (model);
