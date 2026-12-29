import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { test } from 'node:test';
import { appendAudit } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import {
  applyAgencyPostgresSchema,
  migrateSqliteAgencyToPostgres,
  verifyAgencyPostgresAuditLog,
  withAgencyPostgresScope,
} from '../src/database/postgresAgencyStore.js';
import { buildPostgresPoolConfig, createPostgresPool } from '../src/database/postgresPool.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { keyFingerprint } from '../src/partners/partnerKeys.js';

function quoteIdentifier(value) {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Invalid identifier.');
  return `"${value}"`;
}

function testDatabaseUrl() {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) throw new Error('Run PostgreSQL agency tests through npm test.');
  const url = new URL(raw);
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/postgres') {
    throw new Error('Agency PostgreSQL tests require the temporary loopback server.');
  }
  return url;
}

function buildSyntheticSqliteAgency(label) {
  const db = openDatabase(':memory:');
  const keys = generateKeyPairSync('ed25519');
  const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const at = '2026-12-20T12:00:00.000Z';
  const partnerId = `partner-${label}`;
  const personId = `person-${label}`;
  const consentRef = randomUUID();
  const record = {
    schemaVersion: '1.0',
    recordId: `rec-${label}-1`,
    partnerId,
    personId,
    recordType: 'hours',
    program: 'snap',
    issuedAt: at,
    hours: { month: '2026-12', activity: 'volunteer', hours: 80 },
  };
  const signature = sign(null, Buffer.from(canonicalJson(record), 'utf8'), keys.privateKey).toString('base64');

  db.prepare('INSERT INTO partners (id, name, partner_type, public_key_pem, status, registered_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(partnerId, `Org ${label}`, 'volunteer_site', publicKeyPem, 'approved', at);
  db.prepare("INSERT INTO partner_keys (partner_id, public_key_pem, fingerprint, status, added_at, added_by) VALUES (?, ?, ?, 'active', ?, 'staff')")
    .run(partnerId, publicKeyPem, keyFingerprint(publicKeyPem), at);
  db.prepare('INSERT INTO partner_consents (person_id, partner_id, consent_reference, granted_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(personId, partnerId, consentRef, at, '2027-12-20T23:59:59.999Z');
  db.prepare(
    `INSERT INTO partner_records (
       partner_id, record_id, person_id, record_type, program, month, activity, hours,
       issued_at, received_at, record_json, signature, review_status
     ) VALUES (?, ?, ?, 'hours', 'snap', '2026-12', 'volunteer', 80, ?, ?, ?, ?, 'approved')`,
  ).run(partnerId, record.recordId, personId, at, at, canonicalJson(record), signature);
  db.prepare(
    `INSERT INTO cases (
       id, application_number, household_name, applied_on, due_on, household_size,
       reported_monthly_income, is_synthetic, status, created_at
     ) VALUES (1, ?, ?, '2026-12-01', '2026-12-31', 2, 1200, 1, 'decided', ?)`,
  ).run(`APP-${label}-001`, `Synthetic ${label}`, at);
  db.prepare(
    `INSERT INTO decisions (
       id, case_id, action, amount, rule_set_id, outcome, inputs_json, steps_json,
       decided_by, decided_at, idempotency_key
     ) VALUES (1, 1, 'approve', 250, 'snap-fy2027', 'benefit', '{}', '[]', 'staff', ?, ?)`,
  ).run(at, `idem-${label}-1`);
  appendAudit(db, { actor: 'staff', event: 'partner.registered', details: { partnerId }, at });
  appendAudit(db, { actor: 'staff', event: 'case.decided', caseId: 1, details: { agency: label }, at });
  return db;
}

test('buildPostgresPoolConfig enforces bounded timeouts and application_name', () => {
  const cfg = buildPostgresPoolConfig({
    connectionString: 'postgres://user:pass@127.0.0.1:5432/jawn',
    statementTimeoutMs: '20000',
    idleInTransactionTimeoutMs: '5000',
  });
  assert.equal(cfg.statement_timeout, 20000);
  assert.equal(cfg.idle_in_transaction_session_timeout, 5000);
  assert.equal(cfg.application_name, 'tax-and-benefits-jawn');

  const fallback = buildPostgresPoolConfig({
    connectionString: 'postgres://user:pass@127.0.0.1:5432/jawn',
    statementTimeoutMs: '99999999',
    idleInTransactionTimeoutMs: '0',
  });
  assert.equal(fallback.statement_timeout, 15000);
  assert.equal(fallback.idle_in_transaction_session_timeout, 10000);
});

test('SQLite agency migration preserves audit chain integrity and FORCE ROW LEVEL SECURITY isolates tenants', async (t) => {
  const baseUrl = testDatabaseUrl();
  const suffix = randomUUID().replaceAll('-', '');
  const schemaName = `test_agency_${suffix}`;
  const roleName = `agency_rls_${suffix.slice(0, 12)}`;
  const admin = createPostgresPool({ connectionString: baseUrl.toString() });
  const scopedUrl = new URL(baseUrl);
  scopedUrl.searchParams.set('options', `-c search_path=${schemaName}`);
  const adminScoped = createPostgresPool({ connectionString: scopedUrl.toString() });
  const alphaDb = buildSyntheticSqliteAgency('alpha');
  const betaDb = buildSyntheticSqliteAgency('beta');

  t.after(async () => {
    alphaDb.close();
    betaDb.close();
    await adminScoped.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`);
    await admin.query(`DROP ROLE IF EXISTS ${quoteIdentifier(roleName)}`);
    await admin.end();
  });

  await admin.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);
  await admin.query(`CREATE ROLE ${quoteIdentifier(roleName)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
  await applyAgencyPostgresSchema(adminScoped);
  await admin.query(`GRANT USAGE ON SCHEMA ${quoteIdentifier(schemaName)} TO ${quoteIdentifier(roleName)}`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${quoteIdentifier(schemaName)} TO ${quoteIdentifier(roleName)}`);
  await admin.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${quoteIdentifier(schemaName)} TO ${quoteIdentifier(roleName)}`);

  const firstAlpha = await migrateSqliteAgencyToPostgres({ sqliteDb: alphaDb, pool: adminScoped, agencyId: 'alpha' });
  const secondAlpha = await migrateSqliteAgencyToPostgres({ sqliteDb: alphaDb, pool: adminScoped, agencyId: 'alpha' });
  assert.deepEqual(firstAlpha, secondAlpha);
  assert.equal(firstAlpha.counts.partners, 1);
  assert.equal(firstAlpha.counts.cases, 1);
  assert.equal(firstAlpha.counts.decisions, 1);
  assert.equal(firstAlpha.counts.auditLog, 2);
  assert.match(firstAlpha.auditChainHead, /^[a-f0-9]{64}$/);

  const betaResult = await migrateSqliteAgencyToPostgres({ sqliteDb: betaDb, pool: adminScoped, agencyId: 'beta' });
  assert.notEqual(betaResult.auditChainHead, firstAlpha.auditChainHead);

  const rlsUrl = new URL(scopedUrl);
  rlsUrl.username = roleName;
  const rlsPool = createPostgresPool({ connectionString: rlsUrl.toString() });
  t.after(() => rlsPool.end());

  await withAgencyPostgresScope(rlsPool, 'alpha', async (client) => {
    const { rows: cases } = await client.query('SELECT agency_id, application_number FROM agency_cases ORDER BY id');
    assert.deepEqual(cases, [{ agency_id: 'alpha', application_number: 'APP-alpha-001' }]);
    const { rows: partners } = await client.query('SELECT agency_id, id FROM agency_partners');
    assert.deepEqual(partners, [{ agency_id: 'alpha', id: 'partner-alpha' }]);
    const audit = await verifyAgencyPostgresAuditLog(client, 'alpha');
    assert.equal(audit.ok, true);
    assert.equal(audit.head, firstAlpha.auditChainHead);

    await assert.rejects(
      () => client.query(
        `INSERT INTO agency_cases (
           agency_id, id, application_number, household_name, applied_on, due_on,
           household_size, reported_monthly_income, status, created_at
         ) VALUES ('beta', 99, 'APP-beta-bad', 'Cross Tenant', '2026-12-01', '2026-12-31', 1, 0, 'ready', '2026-12-20T00:00:00Z')`,
      ),
      /row-level security policy/,
    );
  });

  await withAgencyPostgresScope(rlsPool, 'beta', async (client) => {
    const { rows: cases } = await client.query('SELECT agency_id, application_number FROM agency_cases ORDER BY id');
    assert.deepEqual(cases, [{ agency_id: 'beta', application_number: 'APP-beta-001' }]);
  });

  // Without app.current_agency_id set, FORCE ROW LEVEL SECURITY exposes zero rows.
  const { rows: unscoped } = await rlsPool.query('SELECT * FROM agency_cases');
  assert.equal(unscoped.length, 0);
});
