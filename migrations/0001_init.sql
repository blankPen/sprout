-- Sprout sync schema (D1 / SQLite). The Worker only ever stores ciphertext and
-- routing metadata; plaintext never reaches this database.
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0,
  key_epoch INTEGER NOT NULL DEFAULT 1,
  bytes_used INTEGER NOT NULL DEFAULT 0,
  items_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'parent')),
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_members_family ON members(family_id);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  pubkey TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  name_iv TEXT NOT NULL DEFAULT '',
  name_cipher TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_devices_family ON devices(family_id);
CREATE INDEX IF NOT EXISTS idx_devices_member ON devices(member_id);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  family_id TEXT NOT NULL,
  member_id TEXT,
  role TEXT NOT NULL DEFAULT 'parent',
  created_by_device TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  family_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  seq INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  client_updated_at INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, id)
);
CREATE INDEX IF NOT EXISTS idx_items_family_seq ON items(family_id, seq);

CREATE TABLE IF NOT EXISTS item_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  family_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  rev INTEGER NOT NULL,
  client_updated_at INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  archived_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_item ON item_history(family_id, item_id, id);

CREATE TABLE IF NOT EXISTS key_envelopes (
  family_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  iv TEXT NOT NULL,
  wrapped_key TEXT NOT NULL,
  sender_pubkey TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, device_id, epoch)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, window_start)
);
