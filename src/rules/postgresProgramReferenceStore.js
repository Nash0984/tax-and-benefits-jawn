import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { programReferenceSelector, validPolicyDate } from './programReferenceStore.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function createPostgresProgramReferenceStore(pool) {
  return Object.freeze({
    async staged() {
      const { rows } = await pool.query(
        'SELECT id, content_hash, payload FROM program_parameter_candidate_batches ORDER BY id',
      );
      return rows.map((row) => {
        const parsed = JSON.parse(row.payload);
        if (evidenceHash(parsed) !== row.content_hash) {
          throw new TypeError(`Staged program-parameter batch ${row.id} failed integrity check.`);
        }
        return parsed;
      });
    },

    async reviewedReferences() {
      const { rows } = await pool.query(
        'SELECT id, content_hash, payload FROM verified_program_references ORDER BY id',
      );
      return rows.map((row) => {
        const parsed = JSON.parse(row.payload);
        if (evidenceHash(parsed) !== row.content_hash) {
          throw new TypeError(`Reviewed program reference ${row.id} failed integrity check.`);
        }
        return parsed;
      });
    },

    async resolve(program, selector, policyDate) {
      if (!validPolicyDate(policyDate)) return { status: 'missing', reason: 'invalid_policy_date' };
      const [prog, parameter, layer, jurisdiction, basis] = programReferenceSelector(program, selector);
      const { rows } = await pool.query(
        `SELECT id, content_hash, payload FROM verified_program_references
         WHERE program = $1 AND parameter = $2 AND layer = $3
           AND jurisdiction = $4 AND basis = $5
           AND effective_from <= $6 AND effective_to >= $6
         ORDER BY effective_from DESC, id ASC`,
        [prog, parameter, layer, jurisdiction, basis, policyDate],
      );
      if (rows.length === 0) return { status: 'missing' };
      if (rows.length > 1) return { status: 'ambiguous', matchingIds: rows.map((r) => r.id) };
      const parsed = JSON.parse(rows[0].payload);
      if (evidenceHash(parsed) !== rows[0].content_hash) {
        throw new TypeError(`Verified program reference ${rows[0].id} failed integrity check.`);
      }
      return { status: 'resolved', reference: parsed, contentHash: rows[0].content_hash };
    },
  });
}

export function createPostgresProgramReferencePublisherGrants(pool, namespace, clock = () => new Date()) {
  const hashPrincipal = (clerkId) => sha256(`program-reference-publisher:${namespace}:${clerkId}`);

  return Object.freeze({
    async find(clerkId) {
      if (typeof clerkId !== 'string' || !clerkId) return null;
      const { rows } = await pool.query(
        `SELECT id, namespace, label, revoked_at FROM program_reference_publishers
         WHERE namespace = $1 AND principal_hash = $2 AND revoked_at IS NULL`,
        [namespace, hashPrincipal(clerkId)],
      );
      return rows[0] ?? null;
    },

    async list() {
      const { rows } = await pool.query(
        `SELECT id, namespace, label, revoked_at AS "revokedAt"
         FROM program_reference_publishers
         WHERE namespace = $1
         ORDER BY id`,
        [namespace],
      );
      return rows;
    },

    async grant({ clerkId, label }) {
      const id = randomUUID();
      const principalHash = hashPrincipal(clerkId);
      await pool.query(
        `INSERT INTO program_reference_publishers (id, namespace, principal_hash, label, revoked_at)
         VALUES ($1, $2, $3, $4, NULL)
         ON CONFLICT (namespace, principal_hash) DO UPDATE
         SET label = excluded.label, revoked_at = NULL`,
        [id, namespace, principalHash, label],
      );
      return this.find(clerkId);
    },

    async revoke(id) {
      const result = await pool.query(
        `UPDATE program_reference_publishers
         SET revoked_at = $1
         WHERE id = $2 AND namespace = $3 AND revoked_at IS NULL`,
        [clock().toISOString(), id, namespace],
      );
      if ((result.rowCount ?? 0) === 0) {
        throw new AppError(404, 'publisher_not_found', 'That publisher grant was not found.');
      }
      return { revoked: true, id };
    },
  });
}

export function createPostgresProgramReferenceSuggestions({ pool, agencyId, clock = () => new Date() }) {
  return Object.freeze({
    async list() {
      const { rows } = await pool.query(
        `SELECT id, agency_id AS "agencyId", reference_id AS "referenceId",
                reference_hash AS "referenceHash", source_citation AS "sourceCitation",
                suggestion, staff_id AS "staffId", submitted_at AS "submittedAt",
                reviewed_at AS "reviewedAt", reviewer_id AS "reviewerId"
         FROM program_reference_suggestions
         WHERE agency_id = $1
         ORDER BY submitted_at DESC, id DESC`,
        [agencyId],
      );
      return rows;
    },

    async review(id, reviewerId) {
      const reviewedAt = clock().toISOString();
      return withPostgresTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `UPDATE program_reference_suggestions
           SET reviewed_at = $1, reviewer_id = $2
           WHERE id = $3 AND agency_id = $4 AND reviewed_at IS NULL
           RETURNING id, agency_id AS "agencyId", reference_id AS "referenceId",
                     reviewed_at AS "reviewedAt", reviewer_id AS "reviewerId"`,
          [reviewedAt, reviewerId, id, agencyId],
        );
        if (rows.length === 0) {
          throw new AppError(404, 'suggestion_not_found', 'That reference suggestion was not found or is already reviewed.');
        }
        return rows[0];
      });
    },
  });
}
