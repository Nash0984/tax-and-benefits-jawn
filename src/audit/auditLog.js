import { createHash } from 'node:crypto';

// Each audit row stores the hash of the row before it, so changing or deleting a middle row breaks the chain.
// Cutting rows off the end is not detectable from the database alone. Keep copies of the printed chain head for that.
const GENESIS_HASH = '0'.repeat(64);

function hashRow(previousHash, at, actor, event, caseId, detailsJson) {
  return createHash('sha256')
    .update([previousHash, at, actor, event, caseId ?? '', detailsJson].join('\n'))
    .digest('hex');
}

export function appendAudit(db, { actor, event, caseId = null, details = {}, at = new Date().toISOString() }) {
  const last = db.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get();
  const previousHash = last ? last.hash : GENESIS_HASH;
  const detailsJson = JSON.stringify(details);
  const hash = hashRow(previousHash, at, actor, event, caseId, detailsJson);
  db.prepare(
    'INSERT INTO audit_log (at, actor, event, case_id, details_json, previous_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(at, actor, event, caseId, detailsJson, previousHash, hash);
  return hash;
}

export function verifyAuditLog(db) {
  const rows = db
    .prepare('SELECT seq, at, actor, event, case_id, details_json, previous_hash, hash FROM audit_log ORDER BY seq')
    .all();
  let expectedPrevious = GENESIS_HASH;
  for (const row of rows) {
    const recomputed = hashRow(row.previous_hash, row.at, row.actor, row.event, row.case_id, row.details_json);
    if (row.previous_hash !== expectedPrevious || row.hash !== recomputed) {
      return { ok: false, checked: rows.length, firstBadSequence: row.seq, head: null };
    }
    expectedPrevious = row.hash;
  }
  return { ok: true, checked: rows.length, firstBadSequence: null, head: rows.length > 0 ? expectedPrevious : null };
}
