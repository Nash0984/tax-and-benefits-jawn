import { createHash } from 'node:crypto';
import pg from 'pg';
import { withPostgresTransaction } from '../database/postgresPool.js';

const { Pool } = pg;
const GENESIS_HASH = '0'.repeat(64);
const AUDIT_CHAIN_LOCK_KEY = 71042001;

function hashRow(previousHash, at, actor, event, caseId, detailsJson) {
  return createHash('sha256')
    .update([previousHash, at, actor, event, caseId ?? '', detailsJson].join('\n'))
    .digest('hex');
}

async function appendOnClient(client, { actor, event, caseId = null, details = {}, at = new Date().toISOString() }) {
  await client.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_CHAIN_LOCK_KEY]);
  const { rows } = await client.query('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1');
  const previousHash = rows.length > 0 ? rows[0].hash : GENESIS_HASH;
  const detailsJson = JSON.stringify(details);
  const hash = hashRow(previousHash, at, actor, event, caseId, detailsJson);
  await client.query(
    `INSERT INTO audit_log (at, actor, event, case_id, details_json, previous_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [at, actor, event, caseId, detailsJson, previousHash, hash],
  );
  return hash;
}

export async function appendPostgresAudit(poolOrClient, entry) {
  if (typeof poolOrClient.release === 'function') {
    return appendOnClient(poolOrClient, entry);
  }
  if (poolOrClient instanceof Pool || typeof poolOrClient.connect === 'function') {
    return withPostgresTransaction(poolOrClient, (client) => appendOnClient(client, entry));
  }
  return appendOnClient(poolOrClient, entry);
}

export async function verifyPostgresAuditLog(poolOrClient) {
  const { rows } = await poolOrClient.query(
    'SELECT seq, at, actor, event, case_id, details_json, previous_hash, hash FROM audit_log ORDER BY seq',
  );
  let expectedPrevious = GENESIS_HASH;
  for (const row of rows) {
    const caseId = row.case_id === null || row.case_id === undefined ? null : Number(row.case_id);
    const recomputed = hashRow(row.previous_hash, row.at, row.actor, row.event, caseId, row.details_json);
    if (row.previous_hash !== expectedPrevious || row.hash !== recomputed) {
      return { ok: false, checked: rows.length, firstBadSequence: Number(row.seq), head: null };
    }
    expectedPrevious = row.hash;
  }
  return { ok: true, checked: rows.length, firstBadSequence: null, head: rows.length > 0 ? expectedPrevious : null };
}
