-- 6-digit pairing codes replace long invite links and key rotation.
-- An invite row now carries the slow-KDF lookup value (token_hash) plus the
-- family keyring sealed with a key derived from the 6-digit code. Old
-- link-based invites cannot be redeemed by the new flow, so drop them.
DELETE FROM invites;
ALTER TABLE invites ADD COLUMN wrap_salt TEXT NOT NULL DEFAULT '';
ALTER TABLE invites ADD COLUMN wrap_iv TEXT NOT NULL DEFAULT '';
ALTER TABLE invites ADD COLUMN wrap_cipher TEXT NOT NULL DEFAULT '';
ALTER TABLE invites ADD COLUMN wrap_iter INTEGER NOT NULL DEFAULT 0;
