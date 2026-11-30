import { createHash, createPublicKey, verify } from 'node:crypto';
import { canonicalJson } from './canonicalJson.js';

// A partner can hold several signing keys at once, so a new key can be added before the old one is
// revoked. A revoked key never verifies again and cannot be added back.
export const MAX_ACTIVE_PARTNER_KEYS = 5;

export function keyFingerprint(publicKeyPem) {
  const der = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('hex');
}

// Gives every partner registered before keys had their own table one active key, taken from the partner row.
export function migratePartnerKeySchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS partner_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    partner_id TEXT NOT NULL REFERENCES partners (id),
    public_key_pem TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
    added_at TEXT NOT NULL,
    added_by TEXT NOT NULL,
    revoked_at TEXT,
    revoked_by TEXT,
    revoked_reason TEXT,
    UNIQUE (partner_id, fingerprint)
  )`);
  const insert = db.prepare(`INSERT OR IGNORE INTO partner_keys (partner_id, public_key_pem, fingerprint, status, added_at, added_by)
    VALUES (?, ?, ?, 'active', ?, 'migration')`);
  for (const partner of db.prepare('SELECT id, public_key_pem, registered_at FROM partners').all()) {
    let fingerprint;
    try {
      fingerprint = keyFingerprint(partner.public_key_pem);
    } catch {
      continue; // A partner row that holds no readable key gets no key row, and its signatures never verify.
    }
    insert.run(partner.id, partner.public_key_pem, fingerprint, partner.registered_at);
  }
}

// True when the signature matches the record under any active key of the partner. A partner that has
// key rows only ever verifies against them, so revoking every key stops the partner. A partner row
// with no key rows at all (a row written by hand, never migrated) falls back to its own key.
export function verifyPartnerSignature(db, partner, record, signature) {
  let signatureBytes;
  try {
    signatureBytes = Buffer.from(signature, 'base64');
  } catch {
    return false;
  }
  const message = Buffer.from(canonicalJson(record), 'utf8');
  const active = db.prepare("SELECT public_key_pem FROM partner_keys WHERE partner_id = ? AND status = 'active'").all(partner.id);
  const hasKeyRows = active.length > 0 || db.prepare('SELECT 1 FROM partner_keys WHERE partner_id = ?').get(partner.id) !== undefined;
  const candidates = hasKeyRows ? active.map((row) => row.public_key_pem) : [partner.public_key_pem];
  for (const pem of candidates) {
    try {
      if (verify(null, message, createPublicKey(pem), signatureBytes)) return true;
    } catch { /* An unreadable key or signature does not verify. */ }
  }
  return false;
}
