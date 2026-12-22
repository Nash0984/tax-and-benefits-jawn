CREATE TABLE IF NOT EXISTS platform_rate_limit_windows (
  scope TEXT NOT NULL,
  bucket_key TEXT NOT NULL,
  window_start_ms BIGINT NOT NULL,
  hit_count INTEGER NOT NULL CHECK (hit_count >= 1),
  expires_at_ms BIGINT NOT NULL,
  PRIMARY KEY (scope, bucket_key)
);
CREATE INDEX IF NOT EXISTS platform_rate_limit_windows_expires
  ON platform_rate_limit_windows(expires_at_ms);
