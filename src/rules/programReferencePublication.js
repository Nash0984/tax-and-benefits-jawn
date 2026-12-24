import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { compareProgramReferenceCoverage } from './programReferenceCoverage.js';
import { scopeForReference } from './programReferenceReleaseJournal.js';
import { validateProgramReferences } from './programReferencePolicy.js';

const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min
  && value.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);
const inputFields = ['referenceId', 'contentHash', 'mode', 'from', 'through', 'values', 'authority', 'citation', 'url', 'reason'];

function reviewedRecords(records, reference, actor, at) {
  const reviewEvidence = { verifiedAt: at.slice(0, 10), verifiedBy: actor };
  const content = { ...reference, id: undefined, reviewEvidence };
  const reviewed = { ...reference, id: `reference-${evidenceHash(content)}`, reviewEvidence };
  validateProgramReferences([reviewed]);
  return { records: records.map((row) => row.id === reference.id ? reviewed : row), reference: reviewed };
}

export function programReferencePublication({ journal, references, clock }) {
  function prepare(body, publishing) {
    const allowed = publishing ? [...inputFields, 'previewHash', 'confirmGaps', 'confirmSource'] : inputFields;
    if (Object.keys(body).some((key) => !allowed.includes(key))
      || !['add', 'replace'].includes(body.mode) || !text(body.reason, 10, 1500)
      || !text(body.authority, 4, 200) || !text(body.citation, 4, 500) || !text(body.url, 10, 2000)
      || typeof body.referenceId !== 'string' || typeof body.contentHash !== 'string') {
      throw new AppError(400, 'invalid_reference_release', 'Choose a table and provide valid dates, values, a primary source, and a change reason.');
    }
    const available = references();
    const template = available.find(({ id }) => id === body.referenceId);
    if (!template || evidenceHash(template) !== body.contentHash) {
      throw new AppError(409, 'reviewed_reference_stale', 'This version is no longer current or publishable in your scope. Reload the reference list.');
    }
    const { program, key, layer, jurisdiction, basis } = template;
    const scope = scopeForReference(template);
    const prior = available.filter((row) => scopeForReference(row) === scope).sort((a, b) => a.id.localeCompare(b.id));
    const updated = { program, key, layer, jurisdiction, basis, from: body.from, through: body.through,
      values: body.values, authority: { authority: body.authority.trim(), citation: body.citation.trim(), url: body.url.trim() } };
    const attempt = { scope, priorHash: evidenceHash(prior), mode: body.mode, replaces: template.id,
      updated, reason: body.reason.trim() };
    const previewHash = evidenceHash(attempt);
    const reference = { id: `reference-${previewHash}`, ...updated };
    try { validateProgramReferences([reference]); } catch {
      throw new AppError(400, 'invalid_reference_release', 'Check the date range, number and units of values, and the HTTPS primary-source address.');
    }
    const records = [...prior.filter(({ id }) => body.mode !== 'replace' || id !== template.id), reference];
    const report = compareProgramReferenceCoverage({ prior, proposed: records });
    return { attempt, previewHash, records, report, reference };
  }
  return {
    preview(body) {
      const { report, previewHash } = prepare(body, false);
      return { ...report, previewHash };
    },
    async publish(body, authorize) {
      if (journal.isPostgres) {
        const actor = await authorize();
        const { attempt, previewHash, records, report, reference } = prepare(body, true);
        if (body.previewHash !== previewHash || typeof body.confirmGaps !== 'boolean' || body.confirmSource !== true) {
          throw new AppError(409, 'reference_preview_required', 'Review the current date preview before publishing this exact version.');
        }
        if (report.findings.some(({ kind }) => kind === 'overlap')) {
          throw new AppError(409, 'reference_release_overlap', 'The proposed dates overlap another reviewed table. Resolve each overlap before publishing.');
        }
        if (report.findings.length && !body.confirmGaps) {
          throw new AppError(409, 'reference_release_gap', 'Confirm the exact dates intentionally left uncovered, or correct the proposed date range.');
        }
        const { updated, ...review } = attempt;
        const at = clock().toISOString();
        const publication = reviewedRecords(records, reference, actor, at);
        const boundedDates = report.findings.map((entry) => ({
          ...entry,
          proposedReferenceIds: entry.proposedReferenceIds?.map((referenceId) =>
            referenceId === reference.id ? publication.reference.id : referenceId),
          disposition: 'deliberately_bounded',
        }));
        const id = `release-${evidenceHash({
          previewHash, referenceId: publication.reference.id, records: publication.records, boundedDates, actor, at,
        })}`;
        await journal.publish({
          ...review, id, referenceId: publication.reference.id, records: publication.records, boundedDates, actor, at,
        }, {
          actor,
          event: 'program.reference_published',
          at,
          details: {
            releaseId: id, referenceId: publication.reference.id, scope: attempt.scope, boundedDateCount: boundedDates.length,
          },
        }, attempt.priorHash);
        return { releaseId: id, referenceId: publication.reference.id, boundedDates };
      }
      return withTransaction(journal.db, () => {
        const actor = authorize();
        const { attempt, previewHash, records, report, reference } = prepare(body, true);
        if (body.previewHash !== previewHash || typeof body.confirmGaps !== 'boolean' || body.confirmSource !== true) {
          throw new AppError(409, 'reference_preview_required', 'Review the current date preview before publishing this exact version.');
        }
        if (report.findings.some(({ kind }) => kind === 'overlap')) {
          throw new AppError(409, 'reference_release_overlap', 'The proposed dates overlap another reviewed table. Resolve each overlap before publishing.');
        }
        if (report.findings.length && !body.confirmGaps) {
          throw new AppError(409, 'reference_release_gap', 'Confirm the exact dates intentionally left uncovered, or correct the proposed date range.');
        }
        const { updated, ...review } = attempt;
        const at = clock().toISOString();
        const publication = reviewedRecords(records, reference, actor, at);
        const boundedDates = report.findings.map((entry) => ({
          ...entry,
          proposedReferenceIds: entry.proposedReferenceIds?.map((referenceId) =>
            referenceId === reference.id ? publication.reference.id : referenceId),
          disposition: 'deliberately_bounded',
        }));
        const id = `release-${evidenceHash({
          previewHash, referenceId: publication.reference.id, records: publication.records, boundedDates, actor, at,
        })}`;
        journal.record({
          ...review, id, referenceId: publication.reference.id, records: publication.records, boundedDates, actor, at,
        });
        appendAudit(journal.db, { actor, event: 'program.reference_published', at,
          details: {
            releaseId: id, referenceId: publication.reference.id, scope: attempt.scope, boundedDateCount: boundedDates.length,
          } });
        return { releaseId: id, referenceId: publication.reference.id, boundedDates };
      });
    },
  };
}
