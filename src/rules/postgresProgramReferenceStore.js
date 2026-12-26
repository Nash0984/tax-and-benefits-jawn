import { createHash, randomUUID } from 'node:crypto';
import { appendPostgresAudit } from '../audit/postgresAuditLog.js';
import { AppError } from '../errors.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { loadParameterCandidates } from './programReferenceCandidates.js';
import { PROGRAM_REFERENCES } from './programReferenceData.js';
import {
  assessProgramReferenceCurrentness, programReferenceSelector, validPolicyDate, validateProgramReferences, withoutReplaced,
} from './programReferencePolicy.js';
import { isUsableCurrentness } from './shared/currentness.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function migratePostgresProgramReferenceData(pool, {
  references = PROGRAM_REFERENCES,
  candidates = loadParameterCandidates(),
} = {}) {
  validateProgramReferences(references);
  return withPostgresTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [71042003]);
    for (const candidate of candidates) {
      const id = `${candidate.repository}:${candidate.revision}:${candidate.path}`;
      const payload = JSON.stringify(candidate);
      const contentHash = evidenceHash(candidate);
      await client.query(
        `INSERT INTO program_parameter_candidate_batches (id, content_hash, payload)
         VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
        [id, contentHash, payload],
      );
      const { rows } = await client.query(
        'SELECT content_hash, payload FROM program_parameter_candidate_batches WHERE id = $1',
        [id],
      );
      if (!rows[0] || rows[0].content_hash !== contentHash
        || evidenceHash(JSON.parse(rows[0].payload)) !== contentHash) {
        throw new TypeError(`Staged program-parameter batch ${id} conflicts with its verified source.`);
      }
    }
    for (const reference of references) {
      const payload = JSON.stringify(reference);
      const contentHash = evidenceHash(reference);
      await client.query(
        `INSERT INTO verified_program_references
         (id, program, parameter, layer, jurisdiction, basis, effective_from, effective_to, content_hash, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [reference.id, reference.program, reference.key, reference.layer, reference.jurisdiction,
          reference.basis, reference.from, reference.through, contentHash, payload],
      );
      const { rows } = await client.query(
        'SELECT content_hash, payload FROM verified_program_references WHERE id = $1',
        [reference.id],
      );
      if (!rows[0] || rows[0].content_hash !== contentHash
        || evidenceHash(JSON.parse(rows[0].payload)) !== contentHash) {
        throw new TypeError(`Verified program reference ${reference.id} conflicts with its reviewed source.`);
      }
    }
    return { candidateBatchCount: candidates.length, reviewedReferenceCount: references.length };
  });
}

export function createPostgresProgramReferenceStore(pool, { clock = () => new Date() } = {}) {
  async function reviewedReferences() {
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
  }

  async function currentnessRecords({ asOf = clock().toISOString().slice(0, 10) } = {}) {
    if (!validPolicyDate(asOf)) throw new TypeError('Choose a valid program reference currentness date.');
    const references = await reviewedReferences();
    const rows = references.map((reference) => ({ reference, conflicting: false }));
    for (const row of rows) {
      const selector = JSON.stringify(programReferenceSelector(row.reference.program, row.reference));
      const overlapsAsOf = rows.filter((candidate) =>
        JSON.stringify(programReferenceSelector(candidate.reference.program, candidate.reference)) === selector
        && candidate.reference.from <= asOf && asOf <= candidate.reference.through
        && (candidate.reference.status === undefined || candidate.reference.status === 'active'
          || candidate.reference.status === 'withdrawn' && candidate.reference.withdrawnOn > asOf));
      const inForce = withoutReplaced(overlapsAsOf, ({ reference }) => reference);
      for (const replaced of overlapsAsOf) replaced.replaced = !inForce.includes(replaced);
      if (inForce.length > 1) {
        for (const conflict of inForce) conflict.conflicting = true;
      }
    }
    return rows.map(({ reference, conflicting, replaced }) => ({
      reference,
      currentness: assessProgramReferenceCurrentness(reference, {
        asOf, conflicting, ...(replaced ? { status: 'retired' } : {}),
      }),
    }));
  }

  return Object.freeze({
    async staged() {
      const { rows } = await pool.query(
        'SELECT id, content_hash, payload FROM program_parameter_candidate_batches ORDER BY id',
      );
      const batches = rows.map((row) => {
        const parsed = JSON.parse(row.payload);
        if (evidenceHash(parsed) !== row.content_hash) {
          throw new TypeError(`Staged program-parameter batch ${row.id} failed integrity check.`);
        }
        return parsed;
      });
      return { status: 'candidate_only', batches };
    },

    reviewedReferences,
    currentnessRecords,

    async resolve(program, selector, policyDate) {
      if (!validPolicyDate(policyDate)) return { status: 'invalid_date' };
      const [prog, parameter, layer, jurisdiction, basis] = programReferenceSelector(program, selector);
      const { rows } = await pool.query(
        `SELECT id, content_hash, payload FROM verified_program_references
         WHERE program = $1 AND parameter = $2 AND layer = $3
           AND jurisdiction = $4 AND basis = $5
         ORDER BY effective_from DESC, id ASC`,
        [prog, parameter, layer, jurisdiction, basis],
      );
      if (rows.length === 0) return { status: 'missing_reference' };
      const records = [];
      for (const row of rows) {
        const parsed = JSON.parse(row.payload);
        if (evidenceHash(parsed) !== row.content_hash || parsed.program !== program
          || Object.entries(selector).some(([key, value]) => parsed[key] !== value)) {
          return { status: 'invalid_reference' };
        }
        if (parsed.from <= policyDate && policyDate <= parsed.through) {
          records.push({ ...parsed, contentHash: row.content_hash });
        }
      }
      const inForce = withoutReplaced(records);
      if (inForce.length > 1) return { status: 'ambiguous', matchingIds: inForce.map(({ id }) => id) };
      if (!inForce.length) return { status: 'outside_period' };
      const reference = inForce[0];
      const currentness = assessProgramReferenceCurrentness(reference, {
        asOf: clock().toISOString().slice(0, 10),
        effectiveOn: policyDate,
      });
      return isUsableCurrentness(currentness.status)
        ? { status: 'available', reference, currentness }
        : { status: currentness.status, reference, currentness };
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
      return rows[0]?.id ?? null;
    },

    async list() {
      const { rows } = await pool.query(
        `SELECT id, namespace, label, revoked_at AS "revokedAt"
         FROM program_reference_publishers
         WHERE namespace = $1 AND revoked_at IS NULL
         ORDER BY id`,
        [namespace],
      );
      return rows;
    },

    async grant(clerkId, label, actor) {
      const id = randomUUID();
      const principalHash = hashPrincipal(clerkId);
      return withPostgresTransaction(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO program_reference_publishers (id, namespace, principal_hash, label, revoked_at)
           VALUES ($1, $2, $3, $4, NULL)
           ON CONFLICT (namespace, principal_hash) DO UPDATE
           SET label = excluded.label, revoked_at = NULL
           RETURNING id, label`,
          [id, namespace, principalHash, label],
        );
        await appendPostgresAudit(client, {
          actor,
          event: 'program.reference_publishing_granted',
          at: clock().toISOString(),
          details: { grantId: rows[0].id, scope: namespace },
        });
        return rows[0];
      });
    },

    async revoke(id, actor) {
      return withPostgresTransaction(pool, async (client) => {
        const at = clock().toISOString();
        const result = await client.query(
          `UPDATE program_reference_publishers
           SET revoked_at = $1
           WHERE id = $2 AND namespace = $3 AND revoked_at IS NULL`,
          [at, id, namespace],
        );
        if ((result.rowCount ?? 0) === 0) {
          throw new AppError(404, 'policy_publisher_not_found', 'That publisher grant is not active.');
        }
        await appendPostgresAudit(client, {
          actor,
          event: 'program.reference_publishing_revoked',
          at,
          details: { grantId: id, scope: namespace },
        });
        return { revoked: true, id };
      });
    },
  });
}

export function createPostgresProgramReferenceSuggestions({ pool, agencyId, clock = () => new Date() }) {
  function correctionGroupKey(referenceId, referenceHash, staffId) {
    const origin = /^agency:([^:]+):staff:[^:]+$/.exec(staffId)?.[1];
    if (!origin) return null;
    return sha256(JSON.stringify([origin, referenceId, referenceHash]));
  }

  async function submit({ reference, sourceCitation, suggestion, actor }) {
    const validText = (value, min, max) => typeof value === 'string' && value.trim().length >= min
      && value.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);
    if (!validText(sourceCitation, 5, 500) || !validText(suggestion, 10, 1500)) {
      throw new AppError(400, 'invalid_reference_suggestion', 'Enter the source citation and describe the proposed correction without including case or household details.');
    }
    const id = randomUUID();
    const submittedAt = clock().toISOString();
    await withPostgresTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO program_reference_suggestions
         (id, agency_id, reference_id, reference_hash, source_citation, suggestion, staff_id, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, agencyId, reference.id, reference.contentHash, sourceCitation.trim(), suggestion.trim(), actor, submittedAt],
      );
      await appendPostgresAudit(client, {
        actor,
        event: 'program.reference_correction_suggested',
        at: submittedAt,
        details: { suggestionId: id, referenceId: reference.id, referenceHash: reference.contentHash },
      });
    });
    return { id, submittedAt };
  }

  return Object.freeze({
    submit,

    async list() {
      const { rows } = await pool.query(
        `SELECT id, agency_id AS "agencyId", reference_id AS "referenceId",
                reference_hash AS "referenceHash", source_citation AS "sourceCitation",
                suggestion, staff_id AS "staffId", submitted_at AS "submittedAt",
                reviewed_at AS "reviewedAt", reviewer_id AS "reviewerId"
         FROM program_reference_suggestions
         WHERE agency_id = $1 AND reviewed_at IS NULL
         ORDER BY submitted_at DESC, id DESC`,
        [agencyId],
      );
      return rows.map(({ id, agencyId: rowAgency, referenceId, referenceHash, staffId, ...row }) => ({
        ...row,
        id,
        agencyId: rowAgency,
        referenceId,
        correctionGroupKey: correctionGroupKey(referenceId, referenceHash, staffId),
      }));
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
        await appendPostgresAudit(client, {
          actor: reviewerId,
          event: 'program.reference_correction_reviewed',
          at: reviewedAt,
          details: { suggestionId: id },
        });
        return rows[0];
      });
    },
  });
}
