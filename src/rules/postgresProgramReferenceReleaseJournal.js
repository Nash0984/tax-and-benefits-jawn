import { appendPostgresAudit } from '../audit/postgresAuditLog.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { AppError } from '../errors.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { scopeForReference } from './programReferenceReleaseJournal.js';
import { validateProgramReferences } from './programReferencePolicy.js';

const RELEASE_LOCK_KEY = 71042004;

function unpack(row) {
  const content = JSON.parse(row.payload);
  if (content.scope !== row.scope || content.id !== row.release_id || evidenceHash(content) !== row.content_hash) {
    throw new TypeError('Program reference release integrity check failed.');
  }
  validateProgramReferences(content.records);
  if (content.records.some((record) => scopeForReference(record) !== row.scope)) {
    throw new TypeError('Program reference release contains a record in the wrong scope.');
  }
  return content;
}

async function readLatest(client, namespace) {
  const { rows } = await client.query(
    `SELECT DISTINCT ON (scope) scope, release_id, payload, content_hash
     FROM program_reference_releases
     WHERE namespace = $1
     ORDER BY scope, sequence DESC`,
    [namespace],
  );
  return new Map(rows.map((row) => [row.scope, unpack(row)]));
}

export async function createPostgresProgramReferenceReleaseJournal(pool, {
  namespace = 'shared',
  baseReferences = [],
} = {}) {
  const base = structuredClone(baseReferences);
  const releases = await readLatest(pool, namespace);

  return Object.freeze({
    isPostgres: true,
    read(scope) {
      const release = releases.get(scope);
      return release ? structuredClone(release) : null;
    },
    list() {
      return [...releases.values()].map((release) => structuredClone(release));
    },
    async publish(release, audit, expectedPriorHash) {
      await withPostgresTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [RELEASE_LOCK_KEY]);
        const latest = await readLatest(client, namespace);
        const previous = latest.get(release.scope);
        const prior = (previous?.records ?? base.filter((row) => scopeForReference(row) === release.scope))
          .slice().sort((a, b) => a.id.localeCompare(b.id));
        if (evidenceHash(prior) !== expectedPriorHash) {
          throw new AppError(409, 'reviewed_reference_stale', 'This version is no longer current or publishable in your scope. Reload the reference list.');
        }
        validateProgramReferences(release.records);
        if (release.records.some((record) => scopeForReference(record) !== release.scope)) {
          throw new TypeError('Program reference release contains a record in the wrong scope.');
        }
        await client.query(
          `INSERT INTO program_reference_releases
           (namespace, scope, release_id, payload, content_hash)
           VALUES ($1, $2, $3, $4, $5)`,
          [namespace, release.scope, release.id, JSON.stringify(release), evidenceHash(release)],
        );
        await appendPostgresAudit(client, audit);
      });
      const refreshed = await readLatest(pool, namespace);
      releases.clear();
      for (const [scope, saved] of refreshed) releases.set(scope, saved);
    },
    async refresh() {
      const refreshed = await readLatest(pool, namespace);
      releases.clear();
      for (const [scope, saved] of refreshed) releases.set(scope, saved);
    },
  });
}
