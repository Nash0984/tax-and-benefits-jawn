import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { verifyPartnerSignature } from '../partners/partnerKeys.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { withTransaction } from '../database/openDatabase.js';
import { createRateLimiter } from '../server/rateLimiter.js';
import { exactProgramInput } from './programCaseStore.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { recordFactHistory } from './informationOnFile.js';

const ID = /^[A-Za-z0-9-]{3,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const reject = (status, code, message) => new AppError(status, code, message);

export function createProgramCaseEvidence({ db, agencyId, store, environment, clock, partnerRules }) {
  const partnerLimiter = createRateLimiter({ limit: 120, windowMs: 60000, clock });
  const residentLimiter = createRateLimiter({ limit: 30, windowMs: 60000, clock });

  function consentActive(row, partnerId) {
    return db.prepare(`SELECT 1 FROM partner_consents WHERE person_id=? AND partner_id=? AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at>?)`).get(row.person_id, partnerId, store.now());
  }

  function authorizePartner(row, partner, consentReference) {
    if (!partner || partner.status !== 'approved') {
      throw reject(403, 'program_partner_unavailable', 'The partner is not approved for this agency.');
    }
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

  function validateAssertions(row, record, sourceType) {
    if (!record.assertions || typeof record.assertions !== 'object' || Array.isArray(record.assertions)
      || sourceType === 'resident' && !Object.keys(record.assertions).length) {
      throw reject(400, 'invalid_program_evidence', 'Evidence must contain a named program-fact object.');
    }
    const fields = new Map(store.currentPackage(row).requiredFacts.map((field) => [field.name, field]));
    for (const [key, value] of Object.entries(record.assertions)) {
      const field = fields.get(key);
      const permitted = sourceType === 'resident' ? field?.editableByApplicant : field?.partnerAssertable;
      if (!field || !permitted || !validPortfolioFact(key, field.type, value)) {
        throw reject(400, 'invalid_program_evidence_field',
          sourceType === 'resident'
            ? 'Resident evidence may support only reported facts the applicant is allowed to provide.'
            : 'Partner assertions must be typed case facts, never policy parameters or computed eligibility.');
      }
    }
  }

  function saveEvidence({ row, sourceType, sourceId, partnerId = null, record, signature = null, actor, version = null }) {
    const hash = evidenceHash(record);
    let result;
    withTransaction(db, () => {
      const prior = db.prepare(`SELECT id,record_hash,case_id FROM program_case_evidence
        WHERE agency_id=? AND source_type=? AND source_id=? AND record_id=?`)
        .get(agencyId, sourceType, sourceId, record.recordId);
      if (prior) {
        if (prior.record_hash !== hash || prior.case_id !== row.id) {
          throw reject(409, 'program_evidence_duplicate_conflict', 'That record identifier is already bound to different evidence.');
        }
        if (actor) store.audit(actor, 'program.case_evidence_resent', row, {
          evidenceId: prior.id, sourceType, recordHash: hash, status: 'retained',
        });
        result = { id: prior.id, accepted: true, duplicate: true, status: 'retained' };
        return;
      }
      if (version !== null) store.checkVersion(store.find(row.id), version);
      const id = randomUUID();
      db.prepare(`INSERT INTO program_case_evidence
        (id,agency_id,case_id,source_type,source_id,partner_id,record_id,record_json,record_hash,signature,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, agencyId, row.id, sourceType, sourceId, partnerId, record.recordId, JSON.stringify(record), hash, signature, store.now());
      db.prepare("UPDATE program_cases SET state='draft',decision_json=NULL,attestation_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(store.now(), row.id, agencyId);
      store.audit(actor, 'program.case_evidence_received', row, { evidenceId: id, sourceType, recordHash: hash, status: 'pending' });
      result = { id, accepted: true, duplicate: false, status: 'pending', applied: false };
    });
    return result;
  }

  function submitPartner(body, actor = null) {
    if (environment !== 'synthetic') {
      throw reject(409, 'program_processing_authority_required', 'This evidence route accepts test records only.');
    }
    if (actor !== null && (typeof actor !== 'string' || !/^partner_member:user_[A-Za-z0-9]{1,100}$/.test(actor))) {
      throw new TypeError('A partner member audit identity must be a verified Clerk user ID.');
    }
    exactProgramInput(body, ['record', 'signature']);
    const { record, signature } = body;
    exactProgramInput(record, ['schemaVersion', 'recordId', 'partnerId', 'caseId', 'programCode', 'jurisdictionCode',
      'evidenceType', 'evidenceCode', 'observedOn', 'issuedAt', 'assertions', 'consentReference']);
    if (!partnerLimiter.hit(String(record.partnerId).slice(0, 64)).allowed) {
      throw reject(429, 'program_partner_rate_limited', 'Wait a minute before sending more records.');
    }
    if (record.schemaVersion !== 'program-evidence-v1' || !ID.test(record.recordId ?? '') || !ID.test(record.partnerId ?? '')
      || typeof record.caseId !== 'string' || !UUID.test(record.caseId)
      || !['income', 'exemption', 'participation', 'document'].includes(record.evidenceType)
      || typeof record.evidenceCode !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(record.evidenceCode)
      || typeof record.observedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.observedOn)
      || !Number.isFinite(Date.parse(record.observedOn)) || new Date(record.observedOn).toISOString().slice(0, 10) !== record.observedOn
      || typeof record.issuedAt !== 'string' || !Number.isFinite(Date.parse(record.issuedAt))
      || Math.abs(clock().getTime() - Date.parse(record.issuedAt)) > 300000) {
      throw reject(400, 'invalid_program_evidence', 'Use the program evidence schema and current timestamp.');
    }
    if (record.consentReference !== undefined
      && (typeof record.consentReference !== 'string' || !UUID.test(record.consentReference))) {
      throw reject(400, 'invalid_program_evidence', 'Use the consent reference shown in the person’s consent record.');
    }
    const row = store.find(record.caseId);
    if (!sameCode(record.programCode, row.program_code) || !sameCode(record.jurisdictionCode, row.jurisdiction_code)) {
      throw reject(409, 'program_evidence_scope_mismatch', 'Evidence must name exactly this case’s program and jurisdiction.');
    }
    const partner = db.prepare('SELECT * FROM partners WHERE id=?').get(record.partnerId);
    if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) || !partner) {
      throw reject(401, 'bad_signature', 'A registered partner signature is required.');
    }
    if (!verifyPartnerSignature(db, partner, record, signature)) throw reject(401, 'bad_signature', 'The signature does not match this record.');
    authorizePartner(row, partner, record.consentReference);
    const applicableRule = federalSnapPartnerRule(row, record);
    if (applicableRule && !applicableRule.partnerTypes.includes(partner.partner_type)) {
      throw reject(403, 'not_allowed_for_partner_type', `A ${partner.partner_type} partner cannot submit this SNAP evidence type.`);
    }
    validateAssertions(row, record, 'community_partner');
    return saveEvidence({ row, sourceType: 'community_partner', sourceId: partner.id, partnerId: partner.id,
      record, signature, actor: actor ?? `partner:${partner.id}` });
  }

  function submitResident(caseId, body, person) {
    if (environment !== 'synthetic') {
      throw reject(409, 'program_processing_authority_required', 'This evidence route accepts test records only.');
    }
    const row = store.find(caseId);
    if (row.person_id !== person.personId) throw reject(404, 'program_case_not_found', 'That program case is unavailable.');
    if (!residentLimiter.hit(person.personId).allowed) {
      throw reject(429, 'program_resident_evidence_rate_limited', 'Wait a minute before sending more case information.');
    }
    exactProgramInput(body, ['version', 'recordId', 'evidenceCode', 'observedOn', 'issuedAt', 'sourceDescription', 'value']);
    if (!UUID.test(body.recordId ?? '') || typeof body.evidenceCode !== 'string'
      || !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(body.evidenceCode)
      || typeof body.observedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.observedOn)
      || !Number.isFinite(Date.parse(body.observedOn)) || new Date(body.observedOn).toISOString().slice(0, 10) !== body.observedOn
      || typeof body.issuedAt !== 'string' || !Number.isFinite(Date.parse(body.issuedAt))
      || Math.abs(clock().getTime() - Date.parse(body.issuedAt)) > 300000
      || typeof body.sourceDescription !== 'string' || body.sourceDescription.trim().length < 3
      || body.sourceDescription.trim().length > 300 || CONTROL.test(body.sourceDescription)) {
      throw reject(400, 'invalid_program_evidence', 'Provide a valid source, fact, observation date, and current submission time.');
    }
    const field = store.currentPackage(row).requiredFacts.find((item) => item.name === body.evidenceCode);
    if (!field || field.editableByApplicant !== true || !validPortfolioFact(field.name, field.type, body.value)) {
      throw reject(400, 'invalid_program_evidence_field', 'Choose a reported fact that this program allows the applicant to provide.');
    }
    const record = {
      schemaVersion: 'program-evidence-v1',
      recordId: body.recordId,
      sourceType: 'resident',
      caseId: row.id,
      programCode: row.program_code,
      jurisdictionCode: row.jurisdiction_code,
      evidenceType: 'applicant_statement',
      evidenceCode: field.name,
      observedOn: body.observedOn,
      issuedAt: body.issuedAt,
      sourceDescription: body.sourceDescription.trim(),
      assertions: { [field.name]: body.value },
    };
    validateAssertions(row, record, 'resident');
    return saveEvidence({ row, sourceType: 'resident', sourceId: person.personId, record, version: body.version,
      actor: `person:${person.personId}` });
  }

  function review(caseId, evidenceId, body, user) {
    exactProgramInput(body, ['version', 'status', 'applyAssertions', 'note']);
    const row = store.find(caseId);
    const item = db.prepare('SELECT * FROM program_case_evidence WHERE id=? AND case_id=? AND agency_id=?')
      .get(evidenceId, caseId, agencyId);
    if (!item) throw reject(404, 'program_evidence_not_found', 'That evidence is unavailable.');
    if (item.status !== 'pending') {
      throw reject(409, 'program_evidence_already_reviewed', 'This evidence was already reviewed. Preserve it and submit a correction separately.');
    }
    if (!['approved', 'declined'].includes(body.status) || typeof body.applyAssertions !== 'boolean'
      || body.status !== 'approved' && body.applyAssertions || typeof body.note !== 'string'
      || body.note.trim().length < 10 || body.note.length > 1500 || CONTROL.test(body.note)) {
      throw reject(400, 'invalid_program_evidence_review', 'Record an approval or decline, an application choice, and a reason of 10–1,500 characters.');
    }
    const actor = actorIdentifier(user);
    withTransaction(db, () => {
      const currentRow = store.find(caseId);
      store.checkVersion(currentRow, body.version);
      const currentItem = db.prepare('SELECT * FROM program_case_evidence WHERE id=? AND case_id=? AND agency_id=?')
        .get(evidenceId, caseId, agencyId);
      if (!currentItem) throw reject(404, 'program_evidence_not_found', 'That evidence is unavailable.');
      if (currentItem.status !== 'pending') {
        throw reject(409, 'program_evidence_already_reviewed', 'This evidence was already reviewed. Preserve it and submit a correction separately.');
      }
      const record = JSON.parse(currentItem.record_json);
      if (currentItem.source_type === 'community_partner') {
        const partner = db.prepare('SELECT * FROM partners WHERE id=?').get(currentItem.partner_id);
        if (body.status === 'approved') authorizePartner(currentRow, partner, record.consentReference);
      } else if (currentItem.source_type !== 'resident' || currentItem.source_id !== currentRow.person_id) {
        throw reject(409, 'program_evidence_source_mismatch', 'The evidence source no longer matches this case.');
      }
      validateAssertions(currentRow, record, currentItem.source_type);
      const reviewValue = { status: body.status, applied: body.applyAssertions, note: body.note.trim(), actor, at: store.now() };
      const evidenceUpdate = db.prepare(`UPDATE program_case_evidence SET status=?,review_json=?
        WHERE id=? AND agency_id=? AND status='pending'`)
        .run(body.status, JSON.stringify(reviewValue), evidenceId, agencyId);
      if (evidenceUpdate.changes !== 1) {
        throw reject(409, 'program_evidence_already_reviewed', 'This evidence was already reviewed. Preserve it and submit a correction separately.');
      }
      const facts = body.applyAssertions
        ? { ...JSON.parse(currentRow.facts_json), ...record.assertions }
        : JSON.parse(currentRow.facts_json);
      const caseUpdate = db.prepare(`UPDATE program_cases SET facts_json=?,state='draft',decision_json=NULL,
        attestation_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=? AND version=?`)
        .run(JSON.stringify(facts), store.now(), caseId, agencyId, currentRow.version);
      if (caseUpdate.changes !== 1) throw reject(409, 'stale_program_case', 'The case changed; reload it before reviewing evidence.');
      if (body.applyAssertions) recordFactHistory(db, { agencyId, caseId, before: JSON.parse(currentRow.facts_json),
        after: record.assertions, actor, at: store.now(), source: 'case_evidence', evidenceId });
      store.audit(actor, 'program.case_evidence_reviewed', currentRow, { evidenceId, sourceType: currentItem.source_type,
        recordHash: currentItem.record_hash, status: body.status, applied: body.applyAssertions,
        noteHash: evidenceHash(reviewValue.note), factsHash: evidenceHash(facts) });
    });
    return store.view(caseId);
  }

  return { submitPartner, submitResident, review };
}
