import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { verifyAuditLog } from '../audit/auditLog.js';
import { withPostgresTransaction } from './postgresPool.js';

const AGENCY_SCHEMA_SQL = readFileSync(
  fileURLToPath(new URL('./agencyPostgresSchema.sql', import.meta.url)),
  'utf8',
);

const AGENCY_ID_PATTERN = /^[a-z0-9-]{2,64}$/;
const GENESIS_HASH = '0'.repeat(64);

function requireAgencyId(agencyId) {
  if (typeof agencyId !== 'string' || !AGENCY_ID_PATTERN.test(agencyId)) {
    throw new TypeError('agencyId must be 2 to 64 lowercase letters, digits, or dashes.');
  }
  return agencyId;
}

function hashAuditRow(previousHash, at, actor, event, caseId, detailsJson) {
  return createHash('sha256')
    .update([previousHash, at, actor, event, caseId ?? '', detailsJson].join('\n'))
    .digest('hex');
}

function sqliteRowsIfExists(sqliteDb, table, query) {
  const exists = sqliteDb.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table);
  return exists ? sqliteDb.prepare(query).all() : [];
}

export async function applyAgencyPostgresSchema(pool) {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(AGENCY_SCHEMA_SQL);
  });
}

export async function withAgencyPostgresScope(pool, agencyId, operation) {
  const cleanAgencyId = requireAgencyId(agencyId);
  return withPostgresTransaction(pool, async (client) => {
    await client.query("SELECT set_config('app.current_agency_id', $1, true)", [cleanAgencyId]);
    return operation(client);
  });
}

export async function verifyAgencyPostgresAuditLog(poolOrClient, agencyId) {
  const cleanAgencyId = requireAgencyId(agencyId);
  const query = `SELECT seq, at, actor, event, case_id, details_json, previous_hash, hash
    FROM agency_audit_log
    WHERE agency_id = $1
    ORDER BY seq`;
  const { rows } = await poolOrClient.query(query, [cleanAgencyId]);
  let expectedPrevious = GENESIS_HASH;
  for (const row of rows) {
    const caseId = row.case_id === null || row.case_id === undefined ? null : Number(row.case_id);
    const recomputed = hashAuditRow(row.previous_hash, row.at, row.actor, row.event, caseId, row.details_json);
    if (row.previous_hash !== expectedPrevious || row.hash !== recomputed) {
      return { ok: false, checked: rows.length, firstBadSequence: Number(row.seq), head: null };
    }
    expectedPrevious = row.hash;
  }
  return { ok: true, checked: rows.length, firstBadSequence: null, head: rows.length > 0 ? expectedPrevious : null };
}

export async function migrateSqliteAgencyToPostgres({ sqliteDb, pool, agencyId }) {
  const cleanAgencyId = requireAgencyId(agencyId);
  const sqliteAuditCheck = verifyAuditLog(sqliteDb);
  if (!sqliteAuditCheck.ok) {
    throw new Error(`SQLite audit_log integrity check failed at sequence ${sqliteAuditCheck.firstBadSequence}.`);
  }

  const partners = sqliteRowsIfExists(sqliteDb, 'partners', 'SELECT * FROM partners ORDER BY id');
  const partnerKeys = sqliteRowsIfExists(sqliteDb, 'partner_keys', 'SELECT * FROM partner_keys ORDER BY id');
  const partnerConsents = sqliteRowsIfExists(sqliteDb, 'partner_consents', 'SELECT * FROM partner_consents ORDER BY id');
  const partnerRecords = sqliteRowsIfExists(sqliteDb, 'partner_records', 'SELECT * FROM partner_records ORDER BY id');
  const cases = sqliteRowsIfExists(sqliteDb, 'cases', 'SELECT * FROM cases ORDER BY id');
  const decisions = sqliteRowsIfExists(sqliteDb, 'decisions', 'SELECT * FROM decisions ORDER BY id');
  const auditRows = sqliteRowsIfExists(sqliteDb, 'audit_log', 'SELECT * FROM audit_log ORDER BY seq');

  return withAgencyPostgresScope(pool, cleanAgencyId, async (client) => {
    for (const row of partners) {
      await client.query(
        `INSERT INTO agency_partners (
           agency_id, id, name, partner_type, public_key_pem, status,
           address, contact_name, contact_email, contact_phone, registered_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (agency_id, id) DO UPDATE SET
           name = EXCLUDED.name,
           partner_type = EXCLUDED.partner_type,
           public_key_pem = EXCLUDED.public_key_pem,
           status = EXCLUDED.status,
           address = EXCLUDED.address,
           contact_name = EXCLUDED.contact_name,
           contact_email = EXCLUDED.contact_email,
           contact_phone = EXCLUDED.contact_phone`,
        [
          cleanAgencyId,
          row.id,
          row.name,
          row.partner_type,
          row.public_key_pem,
          row.status,
          row.address ?? null,
          row.contact_name ?? null,
          row.contact_email ?? null,
          row.contact_phone ?? null,
          row.registered_at,
        ],
      );
    }

    for (const row of partnerKeys) {
      await client.query(
        `INSERT INTO agency_partner_keys (
           agency_id, partner_id, public_key_pem, fingerprint, status,
           added_at, added_by, revoked_at, revoked_by, revoked_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (agency_id, partner_id, fingerprint) DO UPDATE SET
           status = EXCLUDED.status,
           revoked_at = EXCLUDED.revoked_at,
           revoked_by = EXCLUDED.revoked_by,
           revoked_reason = EXCLUDED.revoked_reason`,
        [
          cleanAgencyId,
          row.partner_id,
          row.public_key_pem,
          row.fingerprint,
          row.status,
          row.added_at,
          row.added_by,
          row.revoked_at ?? null,
          row.revoked_by ?? null,
          row.revoked_reason ?? null,
        ],
      );
    }

    for (const row of partnerConsents) {
      await client.query(
        `INSERT INTO agency_partner_consents (
           agency_id, person_id, partner_id, consent_reference, granted_at, expires_at, revoked_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (agency_id, consent_reference) DO UPDATE SET
           expires_at = EXCLUDED.expires_at,
           revoked_at = EXCLUDED.revoked_at`,
        [
          cleanAgencyId,
          row.person_id,
          row.partner_id,
          row.consent_reference,
          row.granted_at,
          row.expires_at ?? null,
          row.revoked_at ?? null,
        ],
      );
    }

    for (const row of partnerRecords) {
      await client.query(
        `INSERT INTO agency_partner_records (
           agency_id, partner_id, record_id, person_id, record_type, program,
           month, activity, activity_description, hours, exemption_code, starts_on, ends_on,
           consent_reference, issued_at, received_at, record_json, signature,
           replaces_record_id, superseded_by, review_status, reviewed_by, reviewed_at, review_note
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
         ON CONFLICT (agency_id, partner_id, record_id) DO UPDATE SET
           superseded_by = EXCLUDED.superseded_by,
           review_status = EXCLUDED.review_status,
           reviewed_by = EXCLUDED.reviewed_by,
           reviewed_at = EXCLUDED.reviewed_at,
           review_note = EXCLUDED.review_note`,
        [
          cleanAgencyId,
          row.partner_id,
          row.record_id,
          row.person_id,
          row.record_type,
          row.program ?? 'snap',
          row.month ?? null,
          row.activity ?? null,
          row.activity_description ?? null,
          row.hours ?? null,
          row.exemption_code ?? null,
          row.starts_on ?? null,
          row.ends_on ?? null,
          row.consent_reference ?? null,
          row.issued_at,
          row.received_at,
          row.record_json,
          row.signature,
          row.replaces_record_id ?? null,
          row.superseded_by ?? null,
          row.review_status,
          row.reviewed_by ?? null,
          row.reviewed_at ?? null,
          row.review_note ?? null,
        ],
      );
    }

    for (const row of cases) {
      await client.query(
        `INSERT INTO agency_cases (
           agency_id, id, application_number, household_name, applied_on, due_on,
           household_size, has_elderly_or_disabled, categorically_eligible,
           unearned_income, shelter_costs, dependent_care, medical_expenses,
           reported_monthly_income, is_synthetic, status, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (agency_id, id) DO UPDATE SET
           status = EXCLUDED.status,
           household_size = EXCLUDED.household_size,
           reported_monthly_income = EXCLUDED.reported_monthly_income`,
        [
          cleanAgencyId,
          row.id,
          row.application_number,
          row.household_name,
          row.applied_on,
          row.due_on,
          row.household_size,
          row.has_elderly_or_disabled,
          row.categorically_eligible,
          row.unearned_income,
          row.shelter_costs,
          row.dependent_care,
          row.medical_expenses,
          row.reported_monthly_income,
          row.is_synthetic,
          row.status,
          row.created_at,
        ],
      );
    }

    for (const row of decisions) {
      await client.query(
        `INSERT INTO agency_decisions (
           agency_id, id, case_id, action, amount, rule_set_id, outcome,
           inputs_json, steps_json, decided_by, decided_at, idempotency_key,
           rules_run_id, reopened_at, reopened_by, reopen_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (agency_id, id) DO UPDATE SET
           reopened_at = EXCLUDED.reopened_at,
           reopened_by = EXCLUDED.reopened_by,
           reopen_reason = EXCLUDED.reopen_reason`,
        [
          cleanAgencyId,
          row.id,
          row.case_id,
          row.action,
          row.amount,
          row.rule_set_id,
          row.outcome,
          row.inputs_json,
          row.steps_json,
          row.decided_by,
          row.decided_at,
          row.idempotency_key,
          row.rules_run_id ?? null,
          row.reopened_at ?? null,
          row.reopened_by ?? null,
          row.reopen_reason ?? null,
        ],
      );
    }

    for (const row of auditRows) {
      await client.query(
        `INSERT INTO agency_audit_log (
           agency_id, seq, at, actor, event, case_id, details_json, previous_hash, hash
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (agency_id, seq) DO NOTHING`,
        [
          cleanAgencyId,
          row.seq,
          row.at,
          row.actor,
          row.event,
          row.case_id ?? null,
          row.details_json,
          row.previous_hash,
          row.hash,
        ],
      );
    }

    const postgresAuditCheck = await verifyAgencyPostgresAuditLog(client, cleanAgencyId);
    if (!postgresAuditCheck.ok) {
      throw new Error(`PostgreSQL agency_audit_log integrity check failed at sequence ${postgresAuditCheck.firstBadSequence}.`);
    }
    if (postgresAuditCheck.head !== sqliteAuditCheck.head) {
      throw new Error('Migrated PostgreSQL audit chain head does not match the source SQLite audit chain head.');
    }

    return {
      agencyId: cleanAgencyId,
      counts: {
        partners: partners.length,
        partnerKeys: partnerKeys.length,
        partnerConsents: partnerConsents.length,
        partnerRecords: partnerRecords.length,
        cases: cases.length,
        decisions: decisions.length,
        auditLog: auditRows.length,
      },
      auditChainHead: postgresAuditCheck.head,
    };
  });
}
