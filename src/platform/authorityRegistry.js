import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import {
  AUTHORITY_PACKAGE_LEVELS,
  buildAuthorityPackagePlacement,
} from './authorityPackageMap.js';

export const AUTHORITY_REGISTER_SOURCE = Object.freeze({
  fileId: '1lH0aXOwHta1eTJvcgYuZIHIE1Z5fAe7m',
  fileName: 'SNAP_Medicaid_Master_Register - Legal Authorities.csv',
  modifiedAt: '2026-10-07T19:18:27.330Z',
  sha256: '427e00469875e25f33ca00a7722ad087c8e37425d9b2d1ee8330157a2e7303af',
});

const HEADERS = Object.freeze([
  'citation',
  'program',
  'jurisdiction',
  'topic',
  'status',
  'notes',
  'verification_tier',
  'primary_source_url',
  'url_verification_note',
  'baseline_relationship',
]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 1000;
const MAX_CELL_LENGTH = 20000;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const fail = (status, code, message) => { throw new AppError(status, code, message); };

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let quoteClosed = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        quoteClosed = true;
      } else {
        cell += character;
      }
    } else if (character === ',' || character === '\n' || character === '\r') {
      if (character === ',') {
        row.push(cell);
      } else {
        row.push(cell.replace(/\r$/, ''));
        if (row.some((value) => value !== '')) rows.push(row);
        row = [];
        if (character === '\r' && text[index + 1] === '\n') index += 1;
      }
      cell = '';
      quoteClosed = false;
    } else if (character === '"') {
      if (cell || quoteClosed) fail(500, 'authority_seed_invalid', 'The source register has malformed CSV quoting.');
      quoted = true;
    } else {
      if (quoteClosed) fail(500, 'authority_seed_invalid', 'The source register has characters after a closing CSV quote.');
      cell += character;
    }
  }
  if (quoted) fail(500, 'authority_seed_invalid', 'The source register ends inside a quoted CSV field.');
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

function loadSeed() {
  const content = readFileSync(new URL('./data/snap-medicaid-authorities.csv', import.meta.url), 'utf8');
  if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
    fail(500, 'authority_seed_invalid', 'The source register exceeds the accepted import size.');
  }
  const actualHash = sha256(content);
  if (actualHash !== AUTHORITY_REGISTER_SOURCE.sha256) {
    fail(500, 'authority_seed_hash_mismatch', 'The source register changed. Preserve the existing snapshot and prepare a reviewed new version.');
  }
  const rows = parseCsv(content.replace(/^\uFEFF/, ''));
  const headers = rows.shift();
  if (!headers || headers.length !== HEADERS.length || headers.some((value, index) => value !== HEADERS[index])) {
    fail(500, 'authority_seed_invalid', 'The source register columns do not match the expected source format.');
  }
  if (!rows.length || rows.length > MAX_RECORDS || rows.some((record) => record.length !== HEADERS.length
    || record.some((value) => value.length > MAX_CELL_LENGTH))) {
    fail(500, 'authority_seed_invalid', 'The source register contains an invalid row count or field length.');
  }
  return rows.map((values, index) => {
    const data = Object.fromEntries(HEADERS.map((header, column) => [header, values[column]]));
    const sourceRow = index + 2;
    const sourceRecordHash = sha256(JSON.stringify(data));
    const sourceRecordKey = sha256(`${AUTHORITY_REGISTER_SOURCE.fileId}\u0000${sourceRow}`);
    const id = sha256(`${sourceRecordKey}\u0000${actualHash}`);
    return {
      id,
      sourceRecordKey,
      sourceRow,
      sourceRecordHash,
      ...data,
    };
  });
}

const seedRecords = loadSeed();

function safePrimarySourceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function mapRecord(row) {
  const tierMatch = row.verification_tier.match(/^TIER-[A-Z]/i);
  return {
    id: row.id,
    sourceRow: row.source_row,
    sourceRecordHash: row.source_record_hash,
    citation: row.citation,
    program: row.program,
    jurisdiction: row.jurisdiction,
    topic: row.topic,
    status: row.status,
    notes: row.notes,
    verificationTier: row.verification_tier,
    verificationGrade: tierMatch ? tierMatch[0].toUpperCase() : 'OTHER',
    primarySourceUrl: row.primary_source_url,
    safePrimarySourceUrl: safePrimarySourceUrl(row.primary_source_url),
    urlVerificationNote: row.url_verification_note,
    baselineRelationship: row.baseline_relationship,
    importedAt: row.imported_at,
    sourceFileId: row.source_file_id,
    sourceFileName: row.source_file_name,
    sourceModifiedAt: row.source_modified_at,
    sourceSha256: row.source_sha256,
    executable: false,
    rejectionState: 'not_rejected',
    packagePlacement: buildAuthorityPackagePlacement({
      program: row.program,
      jurisdiction: row.jurisdiction,
      baselineRelationship: row.baseline_relationship,
    }),
  };
}

export function createAuthorityRegistry({ db, requireOwner, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  db.exec(`CREATE TABLE IF NOT EXISTS platform_authority_snapshot (
      source_file_id TEXT NOT NULL,
      source_sha256 TEXT NOT NULL,
      source_file_name TEXT NOT NULL,
      source_modified_at TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      record_count INTEGER NOT NULL,
      PRIMARY KEY(source_file_id, source_sha256)
    );
    CREATE TABLE IF NOT EXISTS platform_authority_record (
      id TEXT PRIMARY KEY,
      source_record_key TEXT NOT NULL,
      source_row INTEGER NOT NULL,
      source_record_hash TEXT NOT NULL,
      source_file_id TEXT NOT NULL,
      source_file_name TEXT NOT NULL,
      source_modified_at TEXT NOT NULL,
      source_sha256 TEXT NOT NULL,
      citation TEXT NOT NULL,
      program TEXT NOT NULL,
      jurisdiction TEXT NOT NULL,
      topic TEXT NOT NULL,
      status TEXT NOT NULL,
      notes TEXT NOT NULL,
      verification_tier TEXT NOT NULL,
      primary_source_url TEXT NOT NULL,
      url_verification_note TEXT NOT NULL,
      baseline_relationship TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      UNIQUE(source_file_id, source_sha256, source_row),
      FOREIGN KEY(source_file_id, source_sha256)
        REFERENCES platform_authority_snapshot(source_file_id, source_sha256)
    );
    CREATE INDEX IF NOT EXISTS platform_authority_record_order
      ON platform_authority_record(source_file_id, source_row);
    CREATE INDEX IF NOT EXISTS platform_authority_record_program
      ON platform_authority_record(program, jurisdiction);`);

  const importedAt = now();
  const insertedRows = withTransaction(db, () => {
    const prior = db.prepare(`SELECT record_count FROM platform_authority_snapshot
      WHERE source_file_id=? AND source_sha256=?`)
      .get(AUTHORITY_REGISTER_SOURCE.fileId, AUTHORITY_REGISTER_SOURCE.sha256);
    if (prior) return 0;
    if (!verifyAuditLog(db).ok) {
      fail(503, 'platform_audit_unavailable', 'The platform audit trail needs attention before source records can be imported.');
    }
    db.prepare(`INSERT INTO platform_authority_snapshot
      (source_file_id, source_sha256, source_file_name, source_modified_at, imported_at, record_count)
      VALUES (?, ?, ?, ?, ?, ?)`).run(
      AUTHORITY_REGISTER_SOURCE.fileId,
      AUTHORITY_REGISTER_SOURCE.sha256,
      AUTHORITY_REGISTER_SOURCE.fileName,
      AUTHORITY_REGISTER_SOURCE.modifiedAt,
      importedAt,
      seedRecords.length,
    );
    const insert = db.prepare(`INSERT INTO platform_authority_record (
      id, source_record_key, source_row, source_record_hash, source_file_id, source_file_name,
      source_modified_at, source_sha256, citation, program, jurisdiction, topic, status, notes,
      verification_tier, primary_source_url, url_verification_note, baseline_relationship, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const record of seedRecords) {
      insert.run(
        record.id,
        record.sourceRecordKey,
        record.sourceRow,
        record.sourceRecordHash,
        AUTHORITY_REGISTER_SOURCE.fileId,
        AUTHORITY_REGISTER_SOURCE.fileName,
        AUTHORITY_REGISTER_SOURCE.modifiedAt,
        AUTHORITY_REGISTER_SOURCE.sha256,
        record.citation,
        record.program,
        record.jurisdiction,
        record.topic,
        record.status,
        record.notes,
        record.verification_tier,
        record.primary_source_url,
        record.url_verification_note,
        record.baseline_relationship,
        importedAt,
      );
    }
    appendAudit(db, {
      actor: 'system:authority-register-import',
      event: 'platform.authority_register.imported',
      at: importedAt,
      details: {
        sourceFileId: AUTHORITY_REGISTER_SOURCE.fileId,
        sourceFileName: AUTHORITY_REGISTER_SOURCE.fileName,
        sourceSha256: AUTHORITY_REGISTER_SOURCE.sha256,
        importedRecordCount: seedRecords.length,
        rejectionCount: 0,
        recordsExecutable: false,
      },
    });
    return seedRecords.length;
  });

  function list(clerkId, filters = {}) {
    requireOwner(clerkId);
    const allowedKeys = ['search', 'program', 'jurisdiction', 'verificationTier', 'packageLevel', 'limit', 'offset'];
    if (!filters || Array.isArray(filters) || typeof filters !== 'object'
      || Object.keys(filters).some((key) => !allowedKeys.includes(key))) {
      fail(400, 'invalid_authority_filter', 'Only the listed source-register filters are accepted.');
    }
    for (const key of ['search', 'program', 'jurisdiction', 'verificationTier']) {
      if (filters[key] !== undefined && (typeof filters[key] !== 'string' || filters[key].length > 200)) {
        fail(400, 'invalid_authority_filter', `The ${key} filter is invalid or too long.`);
      }
    }
    const limit = filters.limit ?? 40;
    const offset = filters.offset ?? 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100
      || !Number.isInteger(offset) || offset < 0 || offset > 10000) {
      fail(400, 'invalid_authority_filter', 'The result page is out of range.');
    }
    if (filters.verificationTier && !['TIER-A', 'TIER-B', 'TIER-C', 'TIER-D', 'OTHER'].includes(filters.verificationTier)) {
      fail(400, 'invalid_authority_filter', 'Choose a listed verification tier.');
    }
    if (filters.packageLevel && !AUTHORITY_PACKAGE_LEVELS.includes(filters.packageLevel)) {
      fail(400, 'invalid_authority_filter', 'Choose a listed candidate package layer.');
    }
    const allRows = db.prepare(`SELECT * FROM platform_authority_record
      WHERE source_file_id=? ORDER BY source_row ASC`).all(AUTHORITY_REGISTER_SOURCE.fileId);
    const all = allRows.map(mapRecord);
    const search = (filters.search ?? '').trim().toLocaleLowerCase();
    const filtered = all.filter((record) => {
      if (filters.program && record.program.toLocaleLowerCase() !== filters.program.toLocaleLowerCase()) return false;
      if (filters.jurisdiction && record.jurisdiction.toLocaleLowerCase() !== filters.jurisdiction.toLocaleLowerCase()) return false;
      if (filters.verificationTier && record.verificationGrade !== filters.verificationTier) return false;
      if (filters.packageLevel && record.packagePlacement.level !== filters.packageLevel) return false;
      if (!search) return true;
      return [
        record.citation, record.program, record.jurisdiction, record.topic, record.status, record.notes,
        record.verificationTier, record.primarySourceUrl, record.urlVerificationNote, record.baselineRelationship,
      ].join(' ').toLocaleLowerCase().includes(search);
    });
    const snapshot = db.prepare(`SELECT source_file_id, source_file_name, source_modified_at,
      source_sha256, imported_at, record_count FROM platform_authority_snapshot
      WHERE source_file_id=? AND source_sha256=?`)
      .get(AUTHORITY_REGISTER_SOURCE.fileId, AUTHORITY_REGISTER_SOURCE.sha256);
    const distinct = (key) => [...new Set(all.map((record) => record[key]).filter(Boolean))].sort();
    const verificationCounts = Object.fromEntries(['TIER-A', 'TIER-B', 'TIER-C', 'TIER-D', 'OTHER']
      .map((grade) => [grade, all.filter((record) => record.verificationGrade === grade).length]));
    return {
      total: filtered.length,
      totalRecords: all.length,
      limit,
      offset,
      programs: distinct('program'),
      jurisdictions: distinct('jurisdiction'),
      verificationGrades: ['TIER-A', 'TIER-B', 'TIER-C', 'TIER-D', 'OTHER'].filter((grade) => verificationCounts[grade] > 0),
      packageLevels: AUTHORITY_PACKAGE_LEVELS.filter((level) => all.some((record) => record.packagePlacement.level === level)),
      verificationCounts,
      statuses: distinct('status'),
      source: {
        fileId: snapshot.source_file_id,
        fileName: snapshot.source_file_name,
        modifiedAt: snapshot.source_modified_at,
        sha256: snapshot.source_sha256,
        importedAt: snapshot.imported_at,
        recordCount: snapshot.record_count,
        url: `https://drive.google.com/file/d/${encodeURIComponent(snapshot.source_file_id)}/view`,
      },
      records: filtered.slice(offset, offset + limit),
    };
  }

  return {
    list,
    imported: Object.freeze({
      sourceFileId: AUTHORITY_REGISTER_SOURCE.fileId,
      sourceSha256: AUTHORITY_REGISTER_SOURCE.sha256,
      rowCount: seedRecords.length,
      insertedRows,
    }),
  };
}
