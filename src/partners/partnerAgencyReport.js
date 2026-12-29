import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { AppError } from '../errors.js';
import { canonicalJson } from './canonicalJson.js';
import { keyFingerprint } from './partnerKeys.js';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function monthBounds(month) {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, '0')}` };
}

function pointOfContactFrom(row, prefix = '') {
  const name = prefix === 'partner_' ? row.partner_contact_name ?? null : row.contact_name ?? null;
  const email = prefix === 'partner_' ? row.partner_contact_email ?? null : row.contact_email ?? null;
  const phone = prefix === 'partner_' ? row.partner_contact_phone ?? null : row.contact_phone ?? null;
  if (name === null && email === null && phone === null) return null;
  return { name, email, phone };
}

function verifyEd25519(publicKeyPem, payload, signatureBase64) {
  if (typeof publicKeyPem !== 'string' || typeof signatureBase64 !== 'string' || signatureBase64.length === 0) {
    return false;
  }
  try {
    const publicKey = createPublicKey(publicKeyPem);
    if (publicKey.asymmetricKeyType !== 'ed25519') return false;
    return verify(
      null,
      Buffer.from(canonicalJson(payload), 'utf8'),
      publicKey,
      Buffer.from(signatureBase64, 'base64'),
    );
  } catch {
    return false;
  }
}

function resolvePartnerSigningKey(db, row, parsedRecord) {
  const candidates = db
    .prepare('SELECT public_key_pem, fingerprint, status FROM partner_keys WHERE partner_id = ? ORDER BY id ASC')
    .all(row.partner_id);
  const allCandidates = [
    ...candidates.map((item) => ({ pem: item.public_key_pem, fingerprint: item.fingerprint, status: item.status })),
    { pem: row.partner_public_key_pem, fingerprint: keyFingerprint(row.partner_public_key_pem), status: 'legacy' },
  ];
  for (const candidate of allCandidates) {
    if (verifyEd25519(candidate.pem, parsedRecord, row.signature)) {
      return {
        partnerPublicKeyPem: candidate.pem,
        partnerKeyFingerprint: candidate.fingerprint,
        partnerKeyStatus: candidate.status,
      };
    }
  }
  return {
    partnerPublicKeyPem: row.partner_public_key_pem,
    partnerKeyFingerprint: keyFingerprint(row.partner_public_key_pem),
    partnerKeyStatus: 'unverified',
  };
}

export function createAgencyReportSigner({ privateKeyPem } = {}) {
  let privateKey;
  let publicKey;
  if (typeof privateKeyPem === 'string' && privateKeyPem.trim() !== '') {
    privateKey = createPrivateKey(privateKeyPem);
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      throw new TypeError('Agency report signing key must be Ed25519.');
    }
    publicKey = createPublicKey(privateKey);
  } else {
    ({ privateKey, publicKey } = generateKeyPairSync('ed25519'));
  }
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const fingerprint = keyFingerprint(publicKeyPem);
  return {
    publicKeyPem,
    keyFingerprint: fingerprint,
    signReport(report) {
      return sign(null, Buffer.from(canonicalJson(report), 'utf8'), privateKey).toString('base64');
    },
  };
}

export function createSignedAgencyPartnerReport({
  partners,
  db,
  agencyId,
  personId,
  program = 'snap',
  from,
  to,
  actor,
  signer,
  clock = () => new Date(),
}) {
  if (!['snap', 'medicaid'].includes(program)) {
    throw new AppError(400, 'invalid_value', 'program must be snap or medicaid.');
  }
  if (!MONTH_PATTERN.test(from ?? '') || !MONTH_PATTERN.test(to ?? '') || from > to) {
    throw new AppError(400, 'invalid_value', 'from and to must be months, YYYY-MM, with from first.');
  }
  if (!signer || typeof signer.signReport !== 'function') {
    throw new TypeError('An agency report signer is required.');
  }
  const monthlySummary = program === 'medicaid'
    ? partners.medicaidMonthlyStatus(personId, from, to)
    : partners.monthlyStatus(personId, from, to);
  const { first: rangeStart } = monthBounds(from);
  const { last: rangeEnd } = monthBounds(to);

  const rows = db
    .prepare(
      `SELECT r.*, p.name AS partner_name, p.partner_type AS partner_type,
              p.public_key_pem AS partner_public_key_pem,
              p.address AS partner_address,
              p.contact_name AS partner_contact_name,
              p.contact_email AS partner_contact_email,
              p.contact_phone AS partner_contact_phone
       FROM partner_records r
       JOIN partners p ON p.id = r.partner_id
       WHERE r.person_id = ?
         AND r.program = ?
         AND r.review_status = 'approved'
         AND r.superseded_by IS NULL
         AND (
           (r.record_type = 'hours' AND r.month >= ? AND r.month <= ?)
           OR (r.record_type = 'exemption' AND r.starts_on <= ? AND r.ends_on >= ?)
         )
       ORDER BY COALESCE(r.month, r.starts_on) ASC, r.received_at ASC, r.id ASC`,
    )
    .all(personId, program, from, to, rangeEnd, rangeStart);

  let completeRecords = 0;
  let incompleteRecords = 0;
  const approvedRecords = rows.map((row) => {
    const parsedRecord = JSON.parse(row.record_json);
    const keyInfo = resolvePartnerSigningKey(db, row, parsedRecord);
    const partnerPointOfContact = pointOfContactFrom(row, 'partner_');
    const cmsAuditMissing = row.record_type === 'hours'
      ? [
        ...(!row.partner_address ? ['partner_address'] : []),
        ...(!partnerPointOfContact ? ['partner_point_of_contact'] : []),
        ...(!row.activity_description ? ['activity_description'] : []),
      ]
      : [];
    if (cmsAuditMissing.length === 0) completeRecords += 1;
    else incompleteRecords += 1;

    return {
      partnerId: row.partner_id,
      partnerName: row.partner_name,
      partnerType: row.partner_type,
      partnerAddress: row.partner_address ?? null,
      partnerPointOfContact,
      consentReference: row.consent_reference ?? null,
      activityDescription: row.activity_description ?? null,
      cmsAuditMissing,
      reviewedBy: row.reviewed_by ?? null,
      reviewedAt: row.reviewed_at ?? null,
      reviewNote: row.review_note ?? null,
      receivedAt: row.received_at,
      record: parsedRecord,
      partnerSignature: row.signature,
      partnerPublicKeyPem: keyInfo.partnerPublicKeyPem,
      partnerKeyFingerprint: keyInfo.partnerKeyFingerprint,
      partnerKeyStatus: keyInfo.partnerKeyStatus,
    };
  });

  const issuedAt = clock().toISOString();
  const report = {
    schemaVersion: '1.0',
    reportType: 'agency_partner_determination_support',
    agencyId: agencyId ?? null,
    personId,
    program,
    period: { from, to },
    issuedAt,
    issuedBy: actor ?? 'staff',
    monthlySummary,
    approvedRecords,
    cmsAuditSummary: { completeRecords, incompleteRecords },
  };
  const signature = signer.signReport(report);

  appendAudit(db, {
    actor: actor ?? 'staff',
    event: 'partner.signed_report_issued',
    details: {
      personId,
      program,
      from,
      to,
      recordCount: approvedRecords.length,
      incompleteRecords,
      keyFingerprint: signer.keyFingerprint,
    },
    at: issuedAt,
  });

  return {
    report,
    signature,
    publicKeyPem: signer.publicKeyPem,
    keyFingerprint: signer.keyFingerprint,
  };
}

export function verifySignedAgencyPartnerReport(envelope) {
  if (!envelope || typeof envelope !== 'object' || !envelope.report || typeof envelope.signature !== 'string'
    || typeof envelope.publicKeyPem !== 'string' || typeof envelope.keyFingerprint !== 'string') {
    return { ok: false, reason: 'invalid_envelope' };
  }
  let derivedFingerprint;
  try {
    const publicKey = createPublicKey(envelope.publicKeyPem);
    if (publicKey.asymmetricKeyType !== 'ed25519') return { ok: false, reason: 'invalid_agency_key_type' };
    derivedFingerprint = keyFingerprint(publicKey.export({ type: 'spki', format: 'pem' }));
  } catch {
    return { ok: false, reason: 'invalid_agency_key' };
  }
  if (derivedFingerprint !== envelope.keyFingerprint) {
    return { ok: false, reason: 'agency_key_fingerprint_mismatch' };
  }
  if (!verifyEd25519(envelope.publicKeyPem, envelope.report, envelope.signature)) {
    return { ok: false, reason: 'bad_agency_signature' };
  }
  const records = envelope.report.approvedRecords;
  if (!Array.isArray(records)) {
    return { ok: false, reason: 'invalid_records_list' };
  }
  for (const entry of records) {
    if (!entry || !entry.record || !verifyEd25519(entry.partnerPublicKeyPem, entry.record, entry.partnerSignature)) {
      return { ok: false, reason: 'bad_partner_signature', recordId: entry?.record?.recordId ?? null };
    }
  }
  return { ok: true, keyFingerprint: derivedFingerprint, recordCount: records.length };
}
