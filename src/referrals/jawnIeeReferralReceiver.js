import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { CONTRACT_ID, SOURCE, VALIDITY_MS, authenticReferral, digest, parseReferral } from './vitaReferralContract.js';

// Adapted from jawn_iee's vitaBenefitReferralBoundary.routes.ts: the exact
// signed bytes and scoped referral ID govern reuse, not the transport nonce.
export function createJawnIeeReferralReceiver({ db, tenantId, jurisdictionCode, secret, clock, verifyConsent, screen }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS iee_vita_test_referrals (
      tenant_id TEXT NOT NULL,
      referral_id TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      screening_json TEXT NOT NULL CHECK (json_valid(screening_json)),
      accepted_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, referral_id)
    ) STRICT;
  `);
  const find = db.prepare(`SELECT payload_digest, screening_json FROM iee_vita_test_referrals
    WHERE tenant_id = ? AND referral_id = ?`);
  return Object.freeze({
    read(referralId) {
      const prior = find.get(tenantId, referralId);
      return prior ? JSON.parse(prior.screening_json) : null;
    },
    receive(envelope) {
      const now = clock();
      if (!authenticReferral(envelope, secret, now)) {
        throw new AppError(401, 'vita_product_authentication_failed', 'The referral sender could not be authenticated.');
      }
      const referral = parseReferral(envelope.body);
      if (!referral) throw new AppError(422, 'vita_invalid_referral', 'The screening referral is not valid.');
      if (referral.tenantId !== tenantId || referral.jurisdictionCode !== jurisdictionCode) {
        throw new AppError(403, 'vita_agency_not_authorized', 'The referral does not belong to this receiving agency.');
      }
      const captured = Date.parse(referral.consentCapturedAt);
      const expiry = Date.parse(referral.expiresAt);
      if (captured > now.getTime() || expiry <= now.getTime() || expiry !== captured + VALIDITY_MS) {
        throw new AppError(409, 'vita_consent_not_active', 'This permission is no longer active. Review and give new permission to screen again.');
      }
      const fingerprint = digest(envelope.body);
      return withTransaction(db, () => {
        const prior = find.get(tenantId, referral.referralId);
        if (prior && prior.payload_digest !== fingerprint) {
          throw new AppError(409, 'vita_referral_conflict', 'The referral no longer matches the original screening request.');
        }
        // Check the source before computing or returning a cached result. A
        // valid signature does not make a withdrawn permission active again.
        if (!verifyConsent(referral, now)) {
          throw new AppError(409, 'vita_consent_not_active', 'This permission is no longer active. Review and give new permission to screen again.');
        }
        if (prior) return { result: JSON.parse(prior.screening_json), created: false };
        const result = {
          kind: 'test-benefit-screening',
          contractId: CONTRACT_ID,
          contractVersion: referral.contractVersion,
          taxYear: referral.taxYear,
          ...screen(referral, now),
        };
        const at = now.toISOString();
        db.prepare(`INSERT INTO iee_vita_test_referrals
          (tenant_id, referral_id, payload_digest, screening_json, accepted_at) VALUES (?, ?, ?, ?, ?)`)
          .run(tenantId, referral.referralId, fingerprint, JSON.stringify(result), at);
        appendAudit(db, { actor: SOURCE, event: 'vita.benefit_screening.completed', at,
          details: { referralId: referral.referralId, contractVersion: referral.contractVersion } });
        return { result, created: true };
      });
    },
  });
}
