import { randomUUID } from 'node:crypto';

const DAY_MS = 24 * 60 * 60 * 1000;

function tableExists(db, table) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table));
}

function tableColumns(db, table) {
  if (!tableExists(db, table)) return new Set();
  return new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name));
}

function addColumn(db, table, columns, column, definition) {
  if (!columns.has(column)) {
    db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
    columns.add(column);
    return true;
  }
  return false;
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function upgradeHouseholdSizeConstraint(db) {
  const table = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='cases'").get();
  if (!table?.sql) return;

  const legacyCheck = /CHECK\s*\(\s*household_size\s+BETWEEN\s+1\s+AND\s+17\s*\)/i;
  if (!legacyCheck.test(table.sql)) return;

  const createTable = table.sql
    .replace(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"cases"|`cases`|\[cases\]|cases)(?=\s|\()/i,
      'CREATE TABLE cases_migration')
    .replace(legacyCheck, 'CHECK (household_size >= 1)');
  if (createTable === table.sql) throw new Error('The legacy cases table definition could not be upgraded safely.');

  const columns = db.prepare('PRAGMA table_info(cases)').all().map((column) => column.name);
  if (!columns.length) throw new Error('The legacy cases table has no columns to preserve.');
  const names = columns.map(quoteIdentifier).join(', ');
  const dependentObjects = db.prepare(`SELECT sql FROM sqlite_schema
    WHERE tbl_name='cases' AND type IN ('index','trigger') AND sql IS NOT NULL
    ORDER BY type,name`).all().map((row) => row.sql);

  db.exec(createTable);
  db.exec(`INSERT INTO cases_migration (${names}) SELECT ${names} FROM cases`);
  db.exec('DROP TABLE cases');
  db.exec('ALTER TABLE cases_migration RENAME TO cases');
  for (const sql of dependentObjects) db.exec(sql);
}

function upgradeCases(db) {
  upgradeHouseholdSizeConstraint(db);
  const columns = tableColumns(db, 'cases');
  if (!columns.size) return;
  addColumn(db, 'cases', columns, 'is_synthetic', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_synthetic IN (0, 1))');
}

function expirationFromGrant(grantedAt) {
  const grantTime = Date.parse(grantedAt);
  if (!Number.isFinite(grantTime)) throw new Error('A legacy consent has an invalid grant date.');
  return new Date(grantTime + 365 * DAY_MS).toISOString();
}

function upgradePartnerConsents(db) {
  const columns = tableColumns(db, 'partner_consents');
  if (!columns.size) return;
  const addedExpiry = addColumn(db, 'partner_consents', columns, 'expires_at', 'TEXT');
  addColumn(db, 'partner_consents', columns, 'consent_reference', 'TEXT');

  if (addedExpiry) {
    const rows = db.prepare('SELECT id, granted_at FROM partner_consents').all();
    const update = db.prepare('UPDATE partner_consents SET expires_at=? WHERE id=?');
    for (const row of rows) update.run(expirationFromGrant(row.granted_at), row.id);
  }

  const missingReferences = db.prepare(`SELECT id FROM partner_consents
    WHERE consent_reference IS NULL OR consent_reference=''`).all();
  const updateReference = db.prepare('UPDATE partner_consents SET consent_reference=? WHERE id=?');
  for (const row of missingReferences) updateReference.run(randomUUID(), row.id);
}

function upgradePartners(db) {
  const columns = tableColumns(db, 'partners');
  if (!columns.size) return;
  addColumn(db, 'partners', columns, 'address', 'TEXT');
  addColumn(db, 'partners', columns, 'contact_name', 'TEXT');
  addColumn(db, 'partners', columns, 'contact_email', 'TEXT');
  addColumn(db, 'partners', columns, 'contact_phone', 'TEXT');
}

function upgradePartnerRecords(db) {
  const columns = tableColumns(db, 'partner_records');
  if (!columns.size) return;
  addColumn(db, 'partner_records', columns, 'program', "TEXT NOT NULL DEFAULT 'snap' CHECK (program IN ('snap', 'medicaid'))");
  addColumn(db, 'partner_records', columns, 'activity_description', 'TEXT');
  addColumn(db, 'partner_records', columns, 'consent_reference', 'TEXT');
  addColumn(db, 'partner_records', columns, 'review_status',
    "TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'declined'))");
  addColumn(db, 'partner_records', columns, 'reviewed_by', 'TEXT');
  addColumn(db, 'partner_records', columns, 'reviewed_at', 'TEXT');
  addColumn(db, 'partner_records', columns, 'review_note', 'TEXT');
}

function upgradeStaffUsers(db) {
  const columns = tableColumns(db, 'staff_users');
  if (!columns.size) return;
  addColumn(db, 'staff_users', columns, 'is_owner',
    'INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1) AND (is_owner = 0 OR role = \'admin\'))');
  addColumn(db, 'staff_users', columns, 'clerk_user_id', 'TEXT');
}

// Requests sent before this column existed keep an empty value: nobody recorded what was on file then.
function upgradeProgramInformationRequests(db) {
  const columns = tableColumns(db, 'program_case_information_requests');
  if (!columns.size) return;
  addColumn(db, 'program_case_information_requests', columns, 'on_file_json',
    'TEXT CHECK (on_file_json IS NULL OR json_valid(on_file_json))');
}

export function migrateLegacyDatabaseSchema(db) {
  const foreignKeysEnabled = Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys) === 1;
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      upgradeCases(db);
      upgradePartners(db);
      upgradePartnerConsents(db);
      upgradePartnerRecords(db);
      upgradeStaffUsers(db);
      upgradeProgramInformationRequests(db);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec(`PRAGMA foreign_keys=${foreignKeysEnabled ? 'ON' : 'OFF'}`);
  }
}
