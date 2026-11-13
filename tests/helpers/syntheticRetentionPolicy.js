import { createHash } from 'node:crypto';
import { appendAudit } from '../../src/audit/auditLog.js';
import { canonicalJson } from '../../src/partners/canonicalJson.js';

export function seedSyntheticRetentionPolicy(db, agencyId, jurisdictionCode = 'US') {
  const at = '2026-11-06T15:00:00.000Z';
  const policy = {
    id: 'snap-income-evidence-v1',
    program: 'SNAP',
    jurisdictionCode,
    effective: { from: '1900-01-01', to: '9999-12-31' },
    maximumMonthlyAmount: 1000000,
    documentRetention: {
      retentionMonths: 36,
      afterConsentWithdrawal: 'restrict_staff_access_until_expiry',
      sources: [{
        title: '7 CFR 272.1(f) — synthetic federal retention test fixture',
        url: 'https://www.ecfr.gov/current/title-7/section-272.1',
        level: 'federal',
      }],
    },
    sources: [{
      title: 'Synthetic SNAP test rules',
      url: 'https://www.ecfr.gov/current/title-7/section-272.1',
    }],
  };
  const policyJson = canonicalJson(policy);
  const policyHash = createHash('sha256').update(policyJson).digest('hex');
  db.prepare(`INSERT INTO income_policy_revisions
    (id, agency_id, program, policy_id, policy_json, policy_hash, status, created_by, created_at,
     activated_by, activated_at, source_review_note)
    VALUES (?, ?, 'SNAP', ?, ?, ?, 'activated', 'synthetic test fixture', ?, 'synthetic test fixture', ?, ?)`)
    .run(`synthetic-revision-${agencyId}`, agencyId, policy.id, policyJson, policyHash,
      at, at, 'Test-only policy; never an agency or legal approval.');
  appendAudit(db, {
    actor: 'synthetic test fixture',
    event: 'income_policy.revision_activated',
    at,
    details: {
      agencyId,
      program: 'SNAP',
      jurisdictionCode,
      policyId: policy.id,
      policyHash,
      syntheticFixture: true,
    },
  });
}
