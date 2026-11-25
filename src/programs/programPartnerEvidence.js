import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { AppError } from '../errors.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { withTransaction } from '../database/openDatabase.js';
import { createRateLimiter } from '../server/rateLimiter.js';
import { exactProgramInput } from './programCaseStore.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';

const ID = /^[A-Za-z0-9-]{3,64}$/;
const reject = (status, code, message) => new AppError(status, code, message);

export function createProgramPartnerEvidence({ db, agencyId, store, environment, clock, partnerRules }) {
  const limiter = createRateLimiter({ limit: 120, windowMs: 60000, clock });
  function consentActive(row, partnerId) {
    return db.prepare(`SELECT 1 FROM partner_consents WHERE person_id=? AND partner_id=? AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at>?)`).get(row.person_id, partnerId, store.now());
  }
  function authorize(row, partner, consentReference) {
    if (!partner || partner.status !== 'approved') throw reject(403, 'program_partner_unavailable', 'The partner is not approved for this agency.');
    const consent = consentReference
      ? db.prepare(`SELECT 1 FROM partner_consents WHERE person_id=? AND partner_id=? AND consent_reference=?
          AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)`)
        .get(row.person_id, partner.id, consentReference, store.now())
      : consentActive(row, partner.id);
    if (!consent) throw reject(403, 'program_partner_consent_required', 'Current consent for this person and partner is required.');
  }
  function federalSnapPartnerRule(row, record) {
    const code = row.program_code.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const effective = partnerRules?.effective;
    if (!code.includes('SNAP') || !effective?.from || !effective?.to
      || row.policy_date < effective.from || row.policy_date > effective.to) return null;

    if (record.evidenceType === 'exemption') {
      return partnerRules.exemptions?.find((item) => item.code === record.evidenceCode && item.verified === true) ?? null;
    }
    if (record.evidenceType === 'participation') {
      return partnerRules.hourActivities?.find((item) => item.code === record.evidenceCode && item.verified === true) ?? null;
    }
    return null;
  }
  function submit(body, actor = null) {
    if (environment !== 'synthetic') throw reject(409, 'program_processing_authority_required', 'This development evidence channel accepts synthetic records only.');
    if (actor !== null && (typeof actor !== 'string' || !/^partner_member:user_[A-Za-z0-9]{1,100}$/.test(actor))) {
      throw new TypeError('A partner member audit identity must be a verified Clerk user ID.');
    }
    exactProgramInput(body, ['record', 'signature']);
    const { record, signature } = body;
    exactProgramInput(record, ['schemaVersion', 'recordId', 'partnerId', 'caseId', 'programCode', 'jurisdictionCode',
      'evidenceType', 'evidenceCode', 'observedOn', 'issuedAt', 'assertions', 'consentReference']);
    if (!limiter.hit(String(record.partnerId).slice(0, 64)).allowed) throw reject(429, 'program_partner_rate_limited', 'Wait a minute before sending more records.');
    if (record.schemaVersion !== 'program-evidence-v1' || !ID.test(record.recordId ?? '') || !ID.test(record.partnerId ?? '')
      || typeof record.caseId !== 'string' || !/^[a-f0-9-]{36}$/.test(record.caseId)
      || !['income', 'exemption', 'participation', 'document'].includes(record.evidenceType)
      || typeof record.evidenceCode !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(record.evidenceCode)
      || typeof record.observedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.observedOn)
      || !Number.isFinite(Date.parse(record.observedOn)) || new Date(record.observedOn).toISOString().slice(0, 10) !== record.observedOn
      || typeof record.issuedAt !== 'string' || !Number.isFinite(Date.parse(record.issuedAt))
      || Math.abs(clock().getTime() - Date.parse(record.issuedAt)) > 300000) throw reject(400, 'invalid_program_evidence', 'Use the program evidence schema and current timestamp.');
    if (record.consentReference !== undefined
      && (typeof record.consentReference !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.consentReference))) {
      throw reject(400, 'invalid_program_evidence', 'Use the consent reference shown in the person’s consent record.');
    }
    const row = store.find(record.caseId);
    if (record.programCode !== row.program_code || record.jurisdictionCode !== row.jurisdiction_code) throw reject(409, 'program_evidence_scope_mismatch', 'Evidence must name exactly this case’s program and jurisdiction.');
    const partner = db.prepare('SELECT * FROM partners WHERE id=?').get(record.partnerId);
    if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) || !partner) throw reject(401, 'bad_signature', 'A registered partner signature is required.');
    let valid = false;
    try { valid = verify(null, Buffer.from(canonicalJson(record)), createPublicKey(partner.public_key_pem), Buffer.from(signature, 'base64')); } catch { /* reject below */ }
    if (!valid) throw reject(401, 'bad_signature', 'The signature does not match this record.');
    authorize(row, partner, record.consentReference);
    const applicableRule = federalSnapPartnerRule(row, record);
    if (applicableRule && !applicableRule.partnerTypes.includes(partner.partner_type)) {
      throw reject(403, 'not_allowed_for_partner_type',
        `A ${partner.partner_type} partner cannot submit this SNAP evidence type.`);
    }
    if (!record.assertions || typeof record.assertions !== 'object' || Array.isArray(record.assertions)) throw reject(400, 'invalid_program_evidence', 'Assertions must be named program fields.');
    const fields = new Map(store.currentPackage(row).requiredFacts.map((field) => [field.name, field]));
    for (const [key, value] of Object.entries(record.assertions)) {
      const field = fields.get(key);
      if (!field || !field.partnerAssertable || !validPortfolioFact(key, field.type, value)) {
        throw reject(400, 'invalid_program_evidence_field', 'Partner assertions must be typed case facts, never policy parameters or computed eligibility.');
      }
    }
    const hash = evidenceHash(record);
    const prior = db.prepare('SELECT id,record_hash,case_id FROM program_case_partner_evidence WHERE agency_id=? AND partner_id=? AND record_id=?').get(agencyId, record.partnerId, record.recordId);
    if (prior) {
      if (prior.record_hash !== hash || prior.case_id !== row.id) throw reject(409, 'program_evidence_duplicate_conflict', 'That record identifier is already bound to different evidence.');
      if (actor) withTransaction(db, () => store.audit(actor, 'program.partner_evidence_resent', row, {
        evidenceId: prior.id, recordHash: hash, status: 'retained',
      }));
      return { id: prior.id, accepted: true, duplicate: true, status: 'retained' };
    }
    const id = randomUUID();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_case_partner_evidence(id,agency_id,case_id,partner_id,record_id,record_json,record_hash,signature,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(id, agencyId, row.id, record.partnerId, record.recordId, JSON.stringify(record), hash, signature, store.now());
      db.prepare("UPDATE program_cases SET state='draft',decision_json=NULL,attestation_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?").run(store.now(), row.id, agencyId);
      store.audit(actor ?? `partner:${partner.id}`, 'program.partner_evidence_received', row, { evidenceId: id, recordHash: hash, status: 'pending' });
    });
    return { id, accepted: true, duplicate: false, status: 'pending', applied: false };
  }
  function review(caseId, evidenceId, body, user) {
    exactProgramInput(body, ['version', 'status', 'applyAssertions', 'note']);
    const row = store.find(caseId); store.checkVersion(row, body.version);
    const item = db.prepare('SELECT * FROM program_case_partner_evidence WHERE id=? AND case_id=? AND agency_id=?').get(evidenceId, caseId, agencyId);
    if (!item) throw reject(404, 'program_evidence_not_found', 'That evidence is unavailable.');
    if (item.status !== 'pending') throw reject(409, 'program_evidence_already_reviewed', 'This signed evidence was already reviewed. Preserve it and submit a correction separately.');
    if (!['approved', 'declined'].includes(body.status) || typeof body.applyAssertions !== 'boolean'
      || body.status !== 'approved' && body.applyAssertions || typeof body.note !== 'string' || body.note.trim().length < 10 || body.note.length > 1500) {
      throw reject(400, 'invalid_program_evidence_review', 'Record an approval or decline, an application choice, and a reason of 10–1500 characters.');
    }
    const partner = db.prepare('SELECT * FROM partners WHERE id=?').get(item.partner_id);
    if (body.status === 'approved') authorize(row, partner, JSON.parse(item.record_json).consentReference);
    const record = JSON.parse(item.record_json);
    const actor = `staff:${user.id}`;
    const reviewValue = { status: body.status, applied: body.applyAssertions, note: body.note.trim(), actor, at: store.now() };
    withTransaction(db, () => {
      db.prepare('UPDATE program_case_partner_evidence SET status=?,review_json=? WHERE id=? AND agency_id=?').run(body.status, JSON.stringify(reviewValue), evidenceId, agencyId);
      const facts = body.applyAssertions ? { ...JSON.parse(row.facts_json), ...record.assertions } : JSON.parse(row.facts_json);
      db.prepare("UPDATE program_cases SET facts_json=?,state='draft',decision_json=NULL,attestation_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(JSON.stringify(facts), store.now(), caseId, agencyId);
      store.audit(actor, 'program.partner_evidence_reviewed', row, { evidenceId, recordHash: item.record_hash, status: body.status,
        applied: body.applyAssertions, noteHash: evidenceHash(reviewValue.note), factsHash: evidenceHash(facts) });
    });
    return store.view(caseId);
  }
  return { submit, review };
}
