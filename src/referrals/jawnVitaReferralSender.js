import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import {
  NOTICE_VERSION, PURPOSE, SOURCE, TARGET, VALIDITY_MS, VERSION, digest, referralId, signedReferral,
} from './vitaReferralContract.js';

// Adapted from jawn_vita_efile_diy's ieeBenefitScreeningReferral.service.ts.
// This deployment has only an immutable test return, never a browser-provided
// income, a benefit interview answer, or access to a live VITA return.
const inactive = () => new AppError(409, 'vita_consent_not_active', 'This permission is no longer active. Review and give new permission to screen again.');

export function initializeVitaTestStore(db, tenantId) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS vita_test_returns (
      tenant_id TEXT PRIMARY KEY,
      tax_year INTEGER NOT NULL,
      annual_income INTEGER NOT NULL,
      household_size INTEGER NOT NULL,
      children INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS vita_test_screening_consents (
      consent_id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      subject_key TEXT NOT NULL,
      intake_session_id TEXT NOT NULL UNIQUE,
      notice_version TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      issued_at TEXT,
      tax_year INTEGER NOT NULL,
      annual_income INTEGER NOT NULL,
      household_size INTEGER NOT NULL,
      children INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS vita_test_screening_subject
      ON vita_test_screening_consents (tenant_id, subject_key, granted_at);
  `);
  // Fictional return for the explicitly provisioned development accounts.
  db.prepare(`INSERT OR IGNORE INTO vita_test_returns VALUES (?, ?, ?, ?, ?)`)
    .run(tenantId, 2025, 30_000, 2, 1);
}

export function createJawnVitaReferralSender({ db, tenantId, jurisdictionCode, secret, clock }) {
  const getSample = db.prepare('SELECT * FROM vita_test_returns WHERE tenant_id = ?');
  const subjectKey = (clerkId, scope) => digest(`${SOURCE}\0${tenantId}\0${clerkId}${scope ? `\0practice:${scope.id}` : ''}`);
  const scopedSample = (scope) => scope ? {
    tax_year: scope.record.taxYear, annual_income: scope.record.annualIncome,
    household_size: scope.record.householdSize, children: scope.record.children,
  } : getSample.get(tenantId);
  const current = db.prepare(`SELECT * FROM vita_test_screening_consents
    WHERE tenant_id = ? AND subject_key = ? ORDER BY granted_at DESC, rowid DESC LIMIT 1`);
  const find = db.prepare(`SELECT * FROM vita_test_screening_consents
    WHERE tenant_id = ? AND consent_id = ?`);

  function view(row, now) {
    if (!row) return null;
    const status = row.revoked_at ? 'revoked'
      : Date.parse(row.expires_at) <= now.getTime() ? 'expired'
        : row.notice_version !== NOTICE_VERSION ? 'expired' : 'active';
    return { id: row.consent_id, status, expiresAt: row.expires_at, taxYear: row.tax_year };
  }

  function owned(clerkId, consentId, scope) {
    const row = find.get(tenantId, consentId);
    if (!row || row.subject_key !== subjectKey(clerkId, scope)) {
      throw new AppError(404, 'vita_consent_not_found', 'No matching permission was found for this account and agency.');
    }
    return row;
  }

  function referralFor(row) {
    return {
      contractVersion: VERSION,
      referralId: referralId(tenantId, row.intake_session_id, row.consent_id),
      consentId: row.consent_id,
      consentCapturedAt: row.granted_at,
      expiresAt: row.expires_at,
      purpose: PURPOSE,
      sourceProduct: SOURCE,
      targetProduct: TARGET,
      taxpayerSubjectReference: `vita_session:${row.intake_session_id}`,
      tenantId,
      jurisdictionCode,
      taxYear: row.tax_year,
      annualIncome: row.annual_income,
      householdSize: row.household_size,
      children: row.children,
    };
  }

  return Object.freeze({
    read(clerkId, scope) {
      const now = clock();
      const row = current.get(tenantId, subjectKey(clerkId, scope));
      const consent = view(row, now);
      const sample = consent?.status === 'active' ? row : scopedSample(scope);
      return {
        consent,
        screeningId: consent?.status === 'active' ? referralFor(row).referralId : null,
        notice: sample ? {
          version: NOTICE_VERSION, validityHours: VALIDITY_MS / 3_600_000,
          taxYear: sample.tax_year, annualIncome: sample.annual_income,
          householdSize: sample.household_size, children: sample.children, jurisdictionCode,
        } : null,
      };
    },
    grant(clerkId, scope) {
      const now = clock();
      const key = subjectKey(clerkId, scope);
      return withTransaction(db, () => {
        const prior = current.get(tenantId, key);
        if (view(prior, now)?.status === 'active') return view(prior, now);
        const sample = scopedSample(scope);
        if (!sample) throw new AppError(409, 'vita_sample_missing', 'No test tax record is available for this agency.');
        const id = randomUUID();
        db.prepare(`INSERT INTO vita_test_screening_consents
          (consent_id, tenant_id, subject_key, intake_session_id, notice_version, granted_at,
           expires_at, tax_year, annual_income, household_size, children)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, tenantId, key, randomUUID(), NOTICE_VERSION, now.toISOString(),
            new Date(now.getTime() + VALIDITY_MS).toISOString(), sample.tax_year,
            sample.annual_income, sample.household_size, sample.children);
        return view(find.get(tenantId, id), now);
      });
    },
    revoke(clerkId, consentId, scope) {
      const now = clock();
      return withTransaction(db, () => {
        owned(clerkId, consentId, scope);
        db.prepare(`UPDATE vita_test_screening_consents SET revoked_at = ?
          WHERE tenant_id = ? AND consent_id = ? AND revoked_at IS NULL`).run(now.toISOString(), tenantId, consentId);
        return view(find.get(tenantId, consentId), now);
      });
    },
    issue(clerkId, consentId, scope) {
      const now = clock();
      const row = owned(clerkId, consentId, scope);
      if (view(row, now).status !== 'active') throw inactive();
      db.prepare(`UPDATE vita_test_screening_consents SET issued_at = ?
        WHERE tenant_id = ? AND consent_id = ? AND issued_at IS NULL`).run(now.toISOString(), tenantId, consentId);
      return signedReferral(referralFor(row), secret, now);
    },
    consentIsActive(referral, now) {
      const row = find.get(tenantId, referral.consentId);
      if (view(row, now)?.status !== 'active') return false;
      const issued = referralFor(row);
      return Object.keys(referral).length === Object.keys(issued).length
        && Object.entries(issued).every(([key, value]) => referral[key] === value);
    },
  });
}
