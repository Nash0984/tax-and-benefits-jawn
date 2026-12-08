import { createHash, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { validateDocumentRetentionPolicy } from './policyValidation.js';
import { installedSharedRules } from './shared/release.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const digest = (value) => createHash('sha256')
  .update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const dateValid = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function createDocumentRetentionPolicyService({
  db, agencyId, jurisdictionCode = 'US', clock = () => new Date(), legacySnapPolicyForDate = () => null,
}) {
  const sharedRules = installedSharedRules();
  const now = () => clock().toISOString();

  function requireHealthyAudit() {
    if (!verifyAuditLog(db).ok) {
      fail(503, 'audit_unavailable', 'Retention policy changes are disabled while the audit trail needs repair.');
    }
  }

  function validate(policy) {
    const errors = validateDocumentRetentionPolicy(policy, {
      jurisdictionCode,
      isJurisdictionWithin: sharedRules.isJurisdictionWithin,
    });
    if (errors.length) throw new AppError(400, 'invalid_document_retention_policy', errors.join(' '));
    if (Buffer.byteLength(canonicalJson(policy)) > 64 * 1024) {
      fail(413, 'document_retention_policy_too_large', 'The retention policy package exceeds the supported size.');
    }
  }

  function policyForDate(program, date, scopeJurisdiction = jurisdictionCode) {
    if (!['SNAP', 'MEDICAID', 'TAX'].includes(program)) {
      throw new AppError(400, 'invalid_retention_program', 'Select SNAP, MEDICAID, or TAX explicitly.');
    }
    const asOf = date ?? now().slice(0, 10);
    if (!dateValid(asOf)) {
      throw new AppError(400, 'invalid_policy_date', 'Retention policy lookup needs a valid YYYY-MM-DD date.');
    }
    let scopeLinks;
    try {
      if (!sharedRules.isJurisdictionWithin(scopeJurisdiction, jurisdictionCode)) return null;
      scopeLinks = new Set(sharedRules.jurisdictionChain(scopeJurisdiction).map(({ id }) => id.toLowerCase()));
    } catch {
      return null;
    }
    const rows = db.prepare(`SELECT policy_json, status, activated_at, id FROM document_retention_policy_revisions
      WHERE agency_id=? AND program=? AND status IN ('activated','superseded')
        AND activated_at IS NOT NULL
        AND json_extract(policy_json, '$.effective.from') <= ?
        AND json_extract(policy_json, '$.effective.to') >= ?
      ORDER BY (status='activated') DESC, activated_at DESC, id DESC`)
      .all(agencyId, program, asOf, asOf);
    const selectedByJurisdiction = new Map();
    for (const row of rows) {
      const policy = JSON.parse(row.policy_json);
      const scope = policy.jurisdictionCode?.toLowerCase();
      if (scope && scopeLinks.has(scope) && !selectedByJurisdiction.has(scope)) {
        selectedByJurisdiction.set(scope, policy);
      }
    }
    if (selectedByJurisdiction.size > 1) {
      throw new AppError(409, 'document_retention_scope_ambiguous',
        'More than one active retention policy applies across this jurisdiction hierarchy. Resolve the policy relationship before storing documents.');
    }
    return selectedByJurisdiction.values().next().value ?? null;
  }

  function activePolicyForDate(program, date) {
    const policy = policyForDate(program, date, jurisdictionCode);
    if (policy) return policy;
    if (program !== 'SNAP') return null;
    const legacy = legacySnapPolicyForDate(date);
    return legacy?.documentRetention
      ? {
        id: legacy.id,
        program: 'SNAP',
        jurisdictionCode: legacy.jurisdictionCode ?? jurisdictionCode,
        documentRetention: legacy.documentRetention,
      }
      : null;
  }

  function summary(row) {
    const policy = JSON.parse(row.policy_json);
    return {
      id: row.id,
      agencyId: row.agency_id,
      program: row.program,
      policyId: row.policy_id,
      policyHash: row.policy_hash,
      status: row.status,
      jurisdictionCode: policy.jurisdictionCode,
      recordCategory: policy.recordCategory,
      effective: policy.effective,
      documentRetention: policy.documentRetention,
      sources: policy.sources,
      createdBy: row.created_by,
      createdAt: row.created_at,
      activatedBy: row.activated_by,
      activatedAt: row.activated_at,
      sourceReviewNote: row.source_review_note,
    };
  }

  function list(program) {
    const selectedProgram = program ?? null;
    if (selectedProgram !== null
      && !['SNAP', 'MEDICAID', 'TAX'].includes(selectedProgram)) {
      throw new AppError(400, 'invalid_retention_program', 'Select SNAP, MEDICAID, or TAX.');
    }
    const revisions = selectedProgram
      ? db.prepare(`SELECT * FROM document_retention_policy_revisions
          WHERE agency_id=? AND program=? ORDER BY created_at DESC LIMIT 100`)
        .all(agencyId, selectedProgram).map(summary)
      : db.prepare(`SELECT * FROM document_retention_policy_revisions
          WHERE agency_id=? ORDER BY created_at DESC LIMIT 100`)
        .all(agencyId).map(summary);
    return {
      agencyId,
      jurisdictionCode,
      program: selectedProgram,
      activePolicies: selectedProgram
        ? { [selectedProgram]: activePolicyForDate(selectedProgram, now().slice(0, 10)) }
        : Object.fromEntries(['SNAP', 'MEDICAID', 'TAX'].map((item) => [
          item, activePolicyForDate(item, now().slice(0, 10)),
        ])),
      revisions,
    };
  }

  function stage(input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'policy'
      || !input.policy || typeof input.policy !== 'object' || Array.isArray(input.policy)) {
      fail(400, 'invalid_document_retention_policy_request', 'Provide only the document-retention policy package.');
    }
    const policy = clone(input.policy);
    validate(policy);
    const existing = db.prepare(`SELECT 1 FROM document_retention_policy_revisions
      WHERE agency_id=? AND program=? AND policy_id=?`)
      .get(agencyId, policy.program, policy.id);
    if (existing) fail(409, 'document_retention_policy_id_exists', 'Use a new version ID; policy records are immutable.');

    const id = randomUUID();
    const at = now();
    const policyJson = canonicalJson(policy);
    const policyHash = digest(policyJson);
    withTransaction(db, () => {
      db.prepare(`INSERT INTO document_retention_policy_revisions
        (id, agency_id, program, policy_id, policy_json, policy_hash, status, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'staged', ?, ?)`)
        .run(id, agencyId, policy.program, policy.id, policyJson, policyHash, actor, at);
      appendAudit(db, {
        actor,
        event: 'document_retention_policy.revision_staged',
        at,
        details: {
          agencyId,
          program: policy.program,
          jurisdictionCode: policy.jurisdictionCode,
          revisionId: id,
          policyId: policy.id,
          policyHash,
          effective: policy.effective,
          recordCategory: policy.recordCategory,
          sourceCount: policy.sources.length,
        },
      });
    });
    return getRevision(id);
  }

  function activate(id, input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'reason,sourceReviewed'
      || input.sourceReviewed !== true || typeof input.reason !== 'string'
      || input.reason.trim().length < 20 || input.reason.length > 500) {
      fail(400, 'document_retention_review_required',
        'Review the cited authorities and provide a 20–500 character activation reason.');
    }
    const revision = db.prepare(`SELECT * FROM document_retention_policy_revisions
      WHERE agency_id=? AND id=?`).get(agencyId, id);
    if (!revision) fail(404, 'document_retention_policy_not_found', 'That retention policy revision was not found.');
    if (revision.status !== 'staged') {
      fail(409, 'document_retention_policy_immutable', 'Only a staged retention policy can be activated.');
    }
    const policy = JSON.parse(revision.policy_json);
    validate(policy);
    const activeRows = db.prepare(`SELECT id, policy_json FROM document_retention_policy_revisions
      WHERE agency_id=? AND upper(program)=upper(?) AND status='activated' AND activated_at IS NOT NULL`)
      .all(agencyId, policy.program);
    const overlapping = activeRows.filter((row) => {
      const prior = JSON.parse(row.policy_json);
      return sameCode(prior.jurisdictionCode, policy.jurisdictionCode)
        && prior.effective.from <= policy.effective.to
        && policy.effective.from <= prior.effective.to;
    });
    const replaceExactWindow = overlapping.length === 1
      && overlapping[0].policy_json
      && (() => {
        const prior = JSON.parse(overlapping[0].policy_json);
        return prior.effective.from === policy.effective.from && prior.effective.to === policy.effective.to;
      })();
    if (overlapping.length && !replaceExactWindow) {
      fail(409, 'document_retention_policy_effective_overlap',
        'An active policy overlaps these effective dates. Use a non-overlapping date range or replace the exact same window.');
    }

    const at = now();
    withTransaction(db, () => {
      if (replaceExactWindow) {
        db.prepare(`UPDATE document_retention_policy_revisions SET status='superseded'
          WHERE agency_id=? AND id=? AND status='activated'`).run(agencyId, overlapping[0].id);
      }
      db.prepare(`UPDATE document_retention_policy_revisions
        SET status='activated', activated_by=?, activated_at=?, source_review_note=?
        WHERE agency_id=? AND id=? AND status='staged'`)
        .run(actor, at, input.reason.trim(), agencyId, id);
      appendAudit(db, {
        actor,
        event: 'document_retention_policy.revision_activated',
        at,
        details: {
          agencyId,
          program: policy.program,
          jurisdictionCode: policy.jurisdictionCode,
          revisionId: id,
          policyId: policy.id,
          policyHash: revision.policy_hash,
          effective: policy.effective,
          recordCategory: policy.recordCategory,
          sourceReviewAttested: true,
          reasonHash: digest(input.reason.trim()),
          sourceCount: policy.sources.length,
        },
      });
    });
    return getRevision(id);
  }

  function getRevision(id) {
    const row = db.prepare(`SELECT * FROM document_retention_policy_revisions
      WHERE agency_id=? AND id=?`).get(agencyId, id);
    if (!row) fail(404, 'document_retention_policy_not_found', 'That retention policy revision was not found.');
    return { ...summary(row), policy: JSON.parse(row.policy_json) };
  }

  return { list, stage, activate, getRevision, policyForDate };
}
