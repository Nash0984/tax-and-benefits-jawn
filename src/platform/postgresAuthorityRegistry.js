import { AppError } from '../errors.js';
import { AUTHORITY_REGISTER_SOURCE } from './authorityRegistry.js';
import {
  AUTHORITY_PACKAGE_LEVELS,
  buildAuthorityPackagePlacement,
} from './authorityPackageMap.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };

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
    sourceRow: Number(row.source_row),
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

export function createPostgresAuthorityRegistry({ pool, requireOwner }) {
  async function list(clerkId, filters = {}) {
    await requireOwner(clerkId);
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

    const [{ rows: allRows }, { rows: snapshotRows }] = await Promise.all([
      pool.query(
        'SELECT * FROM platform_authority_record WHERE source_file_id = $1 ORDER BY source_row ASC',
        [AUTHORITY_REGISTER_SOURCE.fileId],
      ),
      pool.query(
        `SELECT source_file_id, source_file_name, source_modified_at,
                source_sha256, imported_at, record_count
         FROM platform_authority_snapshot
         WHERE source_file_id = $1 AND source_sha256 = $2`,
        [AUTHORITY_REGISTER_SOURCE.fileId, AUTHORITY_REGISTER_SOURCE.sha256],
      ),
    ]);

    const snapshot = snapshotRows[0] ?? null;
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
      source: snapshot ? {
        fileId: snapshot.source_file_id,
        fileName: snapshot.source_file_name,
        modifiedAt: snapshot.source_modified_at,
        sha256: snapshot.source_sha256,
        importedAt: snapshot.imported_at,
        recordCount: Number(snapshot.record_count),
        url: `https://drive.google.com/file/d/${encodeURIComponent(snapshot.source_file_id)}/view`,
      } : null,
      records: filtered.slice(offset, offset + limit),
    };
  }

  return Object.freeze({
    list,
    imported: Object.freeze({
      sourceFileId: AUTHORITY_REGISTER_SOURCE.fileId,
      sourceSha256: AUTHORITY_REGISTER_SOURCE.sha256,
    }),
  });
}
