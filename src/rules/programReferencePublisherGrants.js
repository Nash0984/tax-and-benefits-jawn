import { randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';

export const PROGRAM_REFERENCE_PUBLISHER_SCHEMA = `
CREATE TABLE IF NOT EXISTS program_reference_publishers (
  id TEXT PRIMARY KEY, namespace TEXT NOT NULL, principal_hash TEXT NOT NULL, label TEXT NOT NULL,
  revoked_at TEXT, UNIQUE(namespace, principal_hash)
) STRICT;
`;

export function createProgramReferencePublisherGrants(db, namespace, clock) {
  const active = db.prepare(`SELECT id FROM program_reference_publishers
    WHERE namespace=? AND principal_hash=? AND revoked_at IS NULL`);
  const enable = db.prepare(`INSERT INTO program_reference_publishers (id,namespace,principal_hash,label)
    VALUES (?,?,?,?) ON CONFLICT(namespace,principal_hash) DO UPDATE SET label=excluded.label,revoked_at=NULL
    RETURNING id`);
  return {
    find(principal) {
      return principal == null ? null : active.get(namespace, evidenceHash(principal))?.id ?? null;
    },
    list() {
      return db.prepare('SELECT id,label FROM program_reference_publishers WHERE namespace=? AND revoked_at IS NULL ORDER BY label')
        .all(namespace);
    },
    grant(principal, label, actor) {
      return withTransaction(db, () => {
        const { id } = enable.get(randomUUID(), namespace, evidenceHash(principal), label);
        appendAudit(db, { actor, event: 'program.reference_publishing_granted', at: clock().toISOString(),
          details: { grantId: id, scope: namespace } });
        return { id, label };
      });
    },
    revoke(id, actor) {
      return withTransaction(db, () => {
        const at = clock().toISOString();
        const result = db.prepare(`UPDATE program_reference_publishers SET revoked_at=?
          WHERE namespace=? AND id=? AND revoked_at IS NULL`).run(at, namespace, id);
        if (!result.changes) throw new AppError(404, 'policy_publisher_not_found', 'That publisher grant is not active.');
        appendAudit(db, { actor, event: 'program.reference_publishing_revoked', at, details: { grantId: id, scope: namespace } });
        return { id, revoked: true };
      });
    },
  };
}
