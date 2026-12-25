import { AppError } from '../../errors.js';
import { compareProgramReferenceCoverage } from '../../rules/programReferenceCoverage.js';
import { REVIEWED_PORTFOLIO_WORKFLOWS, referenceApplicability } from '../../rules/portfolioReferenceWorkflows.js';
import { programReferenceSelector, validPolicyDate } from '../../rules/programReferencePolicy.js';
import { evidenceHash } from '../../rules/partnerEvaluationSnapshot.js';
import { programReferenceSuggestions } from '../../rules/programReferenceSuggestions.js';
import { canPublishAgencyReferences } from './programReferencePublicationRoutes.js';
import { reviewMark } from '../../rules/shared/currentness.js';

const coverage = '/api/admin/program-reference-coverage';
const suggestions = '/api/program-reference-suggestions';
const selectorKey = (program, selector) => JSON.stringify(programReferenceSelector(program, selector));
const scopeFields = ['program', 'key', 'layer', 'jurisdiction', 'basis'];
const gapFields = [...scopeFields, 'policyDate'];

function applicableScopes({ profile }) {
  return new Map(REVIEWED_PORTFOLIO_WORKFLOWS.flatMap(({ referenceWorkflow: workflow }) =>
    (referenceApplicability(workflow, profile.stateCode) ?? []).map((selector) =>
      [selectorKey(workflow.program, selector), { program: workflow.program, ...selector }])));
}

export function agencyReviewedReferences(runtime, scopes = applicableScopes(runtime)) {
  const { referenceStore } = runtime;
  if (!referenceStore?.reviewedReferences) {
    throw new AppError(503, 'program_reference_store_unavailable', 'Published program reference dates are unavailable.');
  }
  return referenceStore.reviewedReferences().filter((row) => scopes.has(selectorKey(row.program, row)));
}

function coverageStatus({ program, policyDate, ...selector }, scopes, referenceStore) {
  if (!scopes.has(selectorKey(program, selector)) || !referenceStore?.resolve) return 'unverified';
  const { status } = referenceStore.resolve(program, selector, policyDate);
  if (status === 'available') return 'covered';
  if (status === 'missing_reference' || status === 'outside_period') return 'uncovered';
  return 'unverified';
}

export function registerProgramReferenceCoverageRoutes({ route, adminRoute, agencyRuntime, clock, readJson,
  sharedReferences, platformSuggestionQueue }) {
  const agencyReferences = () => agencyReviewedReferences(agencyRuntime());
  const reviewQueue = () => programReferenceSuggestions({ ...agencyRuntime(), clock });
  const selectReference = (rows, { referenceId, contentHash }) => {
    const selected = rows.find(({ id }) => id === referenceId);
    if (!selected || evidenceHash(selected) !== contentHash) {
      throw new AppError(409, 'reviewed_reference_stale', 'That reference is no longer available for this agency. Reload the page and select a current version.');
    }
    return selected;
  };

  route('GET', '/api/program-references', async (_match, _request, user) => {
    const runtime = agencyRuntime();
    const scopes = applicableScopes(runtime);
    const references = agencyReviewedReferences(runtime, scopes);
    if (!runtime.referenceStore?.currentnessRecords) {
      throw new AppError(503, 'program_reference_currentness_unavailable', 'Reference review evidence is unavailable.');
    }
    const currentnessById = new Map((await runtime.referenceStore.currentnessRecords({
      asOf: clock().toISOString().slice(0, 10),
    })).map(({ reference, currentness }) => [reference.id, currentness]));
    const reviewedScopes = new Set(references.map((row) => selectorKey(row.program, row)));
    const shared = new Set(platformSuggestionQueue ? (await sharedReferences.reviewedReferences()).map(evidenceHash) : []);
    return {
      status: 200,
      body: {
        canPublish: canPublishAgencyReferences(runtime, user),
        missingScopes: [...scopes].filter(([key]) => !reviewedScopes.has(key)).map(([, scope]) => scope),
        references: references.map((reference) => {
          const { values, reviewEvidence, ...row } = reference;
          const contentHash = evidenceHash(reference);
          const currentness = currentnessById.get(reference.id);
          return {
            ...row,
            contentHash,
            shared: shared.has(contentHash),
            currentness: currentness ? {
              status: currentness.status,
              effectiveStatus: currentness.effectiveStatus,
              reviewStatus: currentness.reviewStatus,
              ...reviewMark(!reviewEvidence),
              verifiedAt: currentness.verifiedAt,
              reviewDueOn: currentness.reviewDueOn,
              sourceEvidenceStatus: currentness.sourceEvidenceStatus,
            } : {
              status: 'unresolved',
              effectiveStatus: 'unknown',
              reviewStatus: 'unresolved',
              verifiedAt: null,
              reviewDueOn: null,
              sourceEvidenceStatus: 'incomplete',
            },
          };
        }),
      },
    };
  });

  route('POST', `${suggestions}/coverage-gap`, async (_match, request, user) => {
    const body = await readJson(request);
    if (Object.keys(body).length !== gapFields.length || !validPolicyDate(body.policyDate)
      || gapFields.some((field) => !Object.hasOwn(body, field) || typeof body[field] !== 'string')) {
      throw new AppError(400, 'invalid_reference_coverage_gap', 'Send only the reference scope and a valid policy date.');
    }
    const runtime = agencyRuntime();
    const scope = applicableScopes(runtime).get(selectorKey(body.program, body));
    if (!scope) {
      throw new AppError(409, 'reference_coverage_scope_unavailable', 'That reference scope does not apply to this agency.');
    }
    if (!runtime.referenceStore?.resolve) {
      throw new AppError(503, 'program_reference_store_unavailable', 'Published program reference dates are unavailable.');
    }
    const { program, ...selector } = scope;
    const { status } = runtime.referenceStore.resolve(program, selector, body.policyDate);
    if (status === 'invalid_reference') {
      throw new AppError(503, 'program_reference_coverage_unverified', 'The reference coverage could not be verified. No report was sent.');
    }
    if (status !== 'missing_reference') {
      throw new AppError(409, 'reference_coverage_gap_unavailable',
        'This report is only for a scope with no reviewed versions. Reload the page and check the current scope.');
    }
    return { status: 201, body: programReferenceSuggestions({ ...runtime, clock }).reportCoverageGap({
      coverageGap: { ...scope, policyDate: body.policyDate }, actor: `staff:${user.id}`,
    }) };
  });

  route('GET', `${suggestions}/coverage-gap/mine`, async (_match, _request, user) => {
    const runtime = agencyRuntime();
    const scopes = applicableScopes(runtime);
    const reports = programReferenceSuggestions({ ...runtime, clock }).listCoverageGapsForSubmitter(`staff:${user.id}`);
    return { status: 200, body: { reports: reports.map((report) => ({
      ...report, coverageStatus: coverageStatus(report.coverageGap, scopes, runtime.referenceStore),
    })) } };
  });

  route('POST', suggestions, async (_match, request, user) => {
    const body = await readJson(request);
    const destination = body.destination ?? 'agency';
    if (!['agency', 'platform'].includes(destination)
      || Object.keys(body).some((key) => !['referenceId', 'contentHash', 'sourceCitation', 'suggestion', 'destination'].includes(key))) {
      throw new AppError(400, 'invalid_reference_suggestion', 'Use only the listed correction suggestion fields.');
    }
    const selected = selectReference(agencyReferences(), body);
    if (destination === 'platform') {
      if (!platformSuggestionQueue) throw new AppError(503, 'shared_policy_review_unavailable', 'Shared policy review is unavailable.');
      selectReference(await sharedReferences.reviewedReferences(), body);
    }
    const { agencyId } = agencyRuntime();
    const queue = destination === 'platform' ? platformSuggestionQueue : reviewQueue();
    const actor = destination === 'platform' ? `agency:${agencyId}:staff:${user.id}` : `staff:${user.id}`;
     return { status: 201, body: await queue.submit({ reference: { id: selected.id, contentHash: body.contentHash },
       sourceCitation: body.sourceCitation, suggestion: body.suggestion, actor }) };
  });
  const requireReviewer = (user) => {
    if (user.role !== 'admin' && !canPublishAgencyReferences(agencyRuntime(), user)) {
      throw new AppError(403, 'policy_reviewer_required', 'Only authorized agency policy reviewers can review correction suggestions.');
    }
  };
  route('GET', suggestions, async (_match, _request, user) => {
    requireReviewer(user);
    return { status: 200, body: { suggestions: reviewQueue().list() } };
  });
  route('POST', `${suggestions}/([a-f0-9-]{36})/review`, async (match, request, user) => {
    requireReviewer(user);
    const body = await readJson(request);
    if (Object.keys(body).some((key) => key !== 'reportCount')
      || (Object.hasOwn(body, 'reportCount') && (!Number.isSafeInteger(body.reportCount) || body.reportCount < 1))) {
      throw new AppError(400, 'invalid_reference_suggestion_review', 'Send only the number of reports shown in the queue when reviewing a coverage gap.');
    }
    return { status: 200, body: reviewQueue().review(match[1], `staff:${user.id}`, body.reportCount) };
  });

  adminRoute('POST', `${coverage}/preview`, async (_match, request) => {
    const body = await readJson(request);
    const allowed = ['referenceId', 'contentHash', 'from', 'through'];
    if (Object.keys(body).some((key) => !allowed.includes(key)) || typeof body.referenceId !== 'string'
      || typeof body.contentHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.contentHash)
      || !validPolicyDate(body.from) || !validPolicyDate(body.through) || body.from > body.through) {
      throw new AppError(400, 'invalid_reference_coverage_preview', 'Choose a published reference and enter a valid inclusive date range.');
    }
    const { referenceId, from, through } = body;
    const active = agencyReferences();
    const selected = selectReference(active, body);
    const prior = active.filter((row) => selectorKey(row.program, row) === selectorKey(selected.program, selected));
    const proposed = prior.map((row) => row.id === referenceId ? { ...row, from, through } : row);
    return { status: 200, body: compareProgramReferenceCoverage({ prior, proposed }) };
  });
}
