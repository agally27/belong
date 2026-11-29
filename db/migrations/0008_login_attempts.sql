-- Failed sign-in attempts, shared by every server instance (replaces an in-memory counter).
-- Keys are SHA-256 hashes ("email:" or "net:" prefixed), never raw email addresses or IPs. Rows are pruned after a day.
CREATE TABLE IF NOT EXISTS login_attempts (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_key ON login_attempts(key_hash, created_at);
