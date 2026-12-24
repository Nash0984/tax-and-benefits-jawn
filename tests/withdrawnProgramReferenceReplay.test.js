import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { createAiProviderSettings } from '../src/ai/providerSettings.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createDocumentStore } from '../src/documents/documentStore.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { replayArchivedPortfolioResult, runZ3 } from '../src/rules/z3Engine.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const agencyId = 'test-md';
const staff = { id: 1 };
const policyDate = '2026-11-21';
const facts = { programHouseholdSize: 1, grossMonthlyIncomeCents: 266000 };
const reviewEvidence = { verifiedAt: '2026-11-20', verifiedBy: 'test-reviewer' };
// Freeze the reviewed records used by these release fixtures, independent of the live release list.
const federal = {
  id: 'liheap-federal-income-authority-v1', program: 'LIHEAP', key: 'income-authority', layer: 'federal',
  jurisdiction: 'US', basis: 'state-plan-income-authority', from: '2025-07-01', through: '2027-08-13',
  values: [150, 60, 110], authority: { authority: 'U.S. Congress', citation: '42 U.S.C. § 8624(b)(2)',
    url: 'https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title42-section8624' }, reviewEvidence,
};
const state = {
  id: 'liheap-md-fy27-v1', program: 'LIHEAP', key: 'household-limits', layer: 'state',
  jurisdiction: 'MD', basis: 'monthly-gross-cents', from: '2026-07-01', through: '2027-06-30',
  values: [266000, 360700, 455300, 550000, 644700, 739300, 834000, 928700],
  authority: { authority: 'Maryland Department of Human Services', citation: 'FY27 OHEP income guidelines for MEAP and EUSP',
    url: 'https://dhs.maryland.gov/documents/OHEP/FY27-OHEP-Income-Guidelines.pdf' }, reviewEvidence,
};
const priorState = {
  ...state, id: 'liheap-md-fy26-v1', from: '2025-07-01', through: '2026-06-30',
  values: [260800, 352500, 444100, 535800, 627500, 719100, 810800, 902500],
  authority: { ...state.authority, citation: 'FY26 OHEP income guidelines for MEAP and EUSP',
    url: 'https://dhs.maryland.gov/documents/OHEP/OHEP_Englishbrochure_2026.pdf' },
};

function releasePaths(t) {
  const directory = mkdtempSync(join(tmpdir(), 'withdrawn-program-reference-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { agency: join(directory, 'agency.sqlite'), uploads: join(directory, 'uploads') };
}

function openCase(cases, date = policyDate) {
  const { id: packageId } = loadPortfolioCatalog().list().find((item) =>
    item.usesVerifiedReferences && item.programCode === 'LIHEAP' && item.jurisdictionCode === 'md');
  const draft = cases.create({ packageId, policyDate: date }, staff);
  return cases.saveFacts(draft.id, { version: draft.version, facts }, staff);
}

const evaluate = (cases, view) => cases.evaluate(view.id, { version: view.version }, staff);

async function withRelease(paths, references, verify) {
  const platform = await createPostgresPlatformFixture();
  try {
    for (const reference of [federal, state, priorState]) {
      await platform.pool.query(
        'UPDATE verified_program_references SET content_hash=$1, payload=$2 WHERE id=$3',
        [evidenceHash(reference), JSON.stringify(reference), reference.id],
      );
    }
    const referenceStore = createProgramReferenceStore({ references, candidates: [] });
    const db = openDatabase(paths.agency);
    try {
      const providerRegistry = createAiProviderRegistry();
      const cases = createProgramCaseService({ db, agencyId, agencyStateCode: 'MD', environment: 'synthetic',
        documentStore: createDocumentStore(paths.uploads), clock: () => new Date(`${policyDate}T12:00:00.000Z`),
        referenceStore, providerRegistry, providerSettings: createAiProviderSettings({ db, agencyId, providerRegistry }) });
      return await verify({ db, cases, referenceStore, pool: platform.pool });
    } finally { db.close(); }
  } finally { await platform.close(); }
}

const savedRun = (db, caseId, runId) => db.prepare(`SELECT * FROM program_case_evaluations
  WHERE agency_id=? AND case_id=? AND id=?`).get(agencyId, caseId, runId);

async function readReplayEvidence(paths, caseId, runId, pool) {
  const agency = new DatabaseSync(paths.agency, { readOnly: true });
  try {
    const run = savedRun(agency, caseId, runId);
    assert.equal(run.status, 'completed');
    const input = JSON.parse(run.input_json);
    const rules = JSON.parse(run.rule_json);
    const result = JSON.parse(run.result_json);
    assert.equal(evidenceHash(input), run.input_hash);
    assert.equal(rules.hash, run.rule_hash);
    assert.equal(verifyAuditLog(agency).ok, true);
    const { details_json } = agency.prepare(`SELECT details_json FROM audit_log
      WHERE event='program.evaluation_completed' AND json_extract(details_json,'$.runId')=?`).get(runId);
    const completed = JSON.parse(details_json);
    assert.equal(completed.inputHash, run.input_hash);
    assert.equal(completed.ruleHash, run.rule_hash);
    assert.equal(completed.resultHash, evidenceHash(result));

    const { basis, facts: pinnedFacts } = input.datedReferenceInput;
    assert.deepEqual(basis, input.policyBinding.snapshot);
    assert.deepEqual(basis.references.map(({ id }) => id), [federal.id, state.id]);
    const ids = basis.references.map(({ id }) => id);
    const { rows } = await pool.query(
      'SELECT id, payload, content_hash FROM verified_program_references WHERE id = ANY($1::text[])',
      [ids],
    );
    const retained = new Map(rows.map((row) => [row.id, row]));
    const [, table] = basis.references.map(({ contentHash, ...pin }) => {
      const row = retained.get(pin.id);
      assert.ok(row, `Missing archived reference ${pin.id}`);
      const source = JSON.parse(row.payload);
      assert.equal(row.content_hash, contentHash);
      assert.equal(evidenceHash(source), contentHash);
      assert.deepEqual(source, pin);
      assert.ok(source.from <= input.policyDate && input.policyDate <= source.through);
      return source;
    });
    // Read the household-size row from the archived table rather than trusting the recorded derived fact.
    const values = { grossMonthlyIncomeCents: input.facts.grossMonthlyIncomeCents,
      referenceIncomeLimitCents: table.values[input.facts.programHouseholdSize - 1] };
    assert.equal(values.referenceIncomeLimitCents, 266000);
    assert.deepEqual(values, pinnedFacts);
    return { values, encodings: rules.encodings, result };
  } finally { agency.close(); }
}

test('a later rule-store release withdraws a source without changing its historical proof', async (t) => {
  const paths = releasePaths(t);
  const { caseId, runId, original } = await withRelease(paths, [federal, state], async ({ db, cases }) => {
    const evaluated = await evaluate(cases, openCase(cases));
    const [run] = evaluated.history;
    assert.equal(run.current, true);
    assert.deepEqual(run.ruleChecks.map(({ met }) => met), [true]);
    assert.equal(run.completeEligibilityDetermination, false);
    assert.equal(evaluated.decision, null);
    return { caseId: evaluated.id, runId: run.id, original: savedRun(db, evaluated.id, run.id) };
  });

  // Close and reopen both databases with an independently loaded release that omits the state table.
  await withRelease(paths, [federal], async ({ db, cases, referenceStore, pool }) => {
    await t.test('read-only replay verifies the recorded result from the pinned archived values', async () => {
      const { values, encodings, result } = await readReplayEvidence(paths, caseId, runId, pool);
      const before = cases.read(caseId, staff);
      const auditCount = db.prepare('SELECT count(*) AS count FROM audit_log').get().count;
      const archived = await replayArchivedPortfolioResult(result, encodings.length);
      assert.equal(archived.status, 'verified');
      assert.equal(archived.proofStatus, 'proof_format_unavailable');
      assert.equal(archived.compilerVersion, result.compilerVersion);
      assert.equal(archived.recordedSolverVersion, result.solver.solver);
      const replay = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
      assert.equal(result.solver.status, 'sat');
      assert.equal(result.solver.uniqueness, 'unsat');
      assert.ok(result.solver.proof);
      assert.equal(replay.status, 'sat');
      assert.equal(replay.uniqueness, 'unsat');
      assert.ok(replay.proof);
      assert.equal(replay.smtlib, result.solver.smtlib);
      assert.equal(replay.uniquenessAssertion, result.solver.uniquenessAssertion);
      assert.deepEqual(replay.model, { portfolio_check_0: 1, outcome_code: 0 });
      assert.deepEqual(replay.model, result.solver.model);
      assert.deepEqual(cases.read(caseId, staff), before);
      assert.equal(db.prepare('SELECT count(*) AS count FROM audit_log').get().count, auditCount);
      assert.deepEqual(savedRun(db, caseId, runId), original);
    });

    await t.test('a withdrawn source cannot support new checks or decisions', async () => {
      const resolve = ({ program, key, layer, jurisdiction, basis }) =>
        referenceStore.resolve(program, { key, layer, jurisdiction, basis }, policyDate);
      assert.equal(resolve(federal).status, 'available');
      assert.equal(resolve(state).status, 'missing_reference');
      const fresh = cases.read(openCase(cases).id, staff);
      assert.equal(fresh.policyBinding.snapshot, null);
      assert.equal(fresh.policyBinding.referenceStatus, 'missing_reference');
      const historical = cases.read(caseId, staff);
      assert.equal(historical.history[0].id, runId);
      assert.equal(historical.history[0].current, false);
      assert.equal(historical.policyBinding.snapshot.references[1].id, state.id);
      for (const view of [fresh, historical]) {
        await assert.rejects(evaluate(cases, view), { code: 'program_reference_missing_reference' });
        assert.throws(() => cases.decide(view.id, {
          version: view.version, decision: 'approve', note: 'Reviewed the documented requirements.', manualRulesReviewed: true,
        }, staff), { code: 'program_reference_missing_reference' });
      }
      assert.deepEqual(cases.read(fresh.id, staff), fresh);
      assert.deepEqual(cases.read(caseId, staff), historical);
      assert.deepEqual(savedRun(db, caseId, runId), original);
    });
  });
});

async function fileAndCheckLifecycleEvent(cases, caseId, person, eventType, evidence) {
  const isCorrection = eventType === 'change_report';
  const effectiveOn = isCorrection ? '2026-07-02' : '2026-07-01';
  const changeCategory = isCorrection ? 'income' : null;
  let event = cases.createLifecycleEvent(caseId, { eventType }, person);
  const { id } = event;
  const file = () => cases.submitLifecycleEvent(caseId, id, { version: event.version }, person);
  event = cases.saveLifecycleEvent(caseId, id, { version: event.version, effectiveOn, changeCategory,
    summary: 'Report household income for review.', facts }, person);
  event = cases.addLifecycleEvidence(caseId, id, evidence, 'income.pdf', 'income', person);
  event = file();
  assert.equal(event.status, 'submitted');
  if (isCorrection) {
    const firstFiling = event.submittedSnapshot;
    event = cases.updateLifecycleStatus(caseId, id, {
      version: event.version, status: 'needs_information', note: 'Please correct the reported monthly income.',
      residentInstructions: 'Update the monthly income amount you reported in this draft.',
    }, staff);
    event = cases.saveLifecycleEvent(caseId, id, { version: event.version, effectiveOn, changeCategory,
      summary: 'Correct the reported monthly income.', facts: { grossMonthlyIncomeCents: 265000 } }, person);
    event = file();
    assert.deepEqual(event.revisions.filter(({ action }) => action === 'submitted_for_staff_review')
      .map(({ snapshot }) => snapshot.submittedSnapshot), [firstFiling, event.submittedSnapshot]);
    assert.equal(event.submittedSnapshot.facts.grossMonthlyIncomeCents, 265000);
  }
  event = cases.reviewLifecycleEvidence(caseId, id, event.evidence[0].id, {
    version: event.version, evidenceStatus: 'accepted', note: 'Reviewed the synthetic income evidence.',
  }, staff);
  event = cases.updateLifecycleStatus(caseId, id, {
    version: event.version, status: 'in_review', note: 'Begin review of the filed report.',
  }, staff);
  const reviewed = await cases.evaluateLifecycleEvent(caseId, id, { version: event.version }, staff);
  const { evaluation } = reviewed;
  assert.equal(evaluation.status, 'completed');
  assert.equal(evaluation.current, true);
  assert.equal(evaluation.input.effectiveOn, effectiveOn);
  assert.equal(evaluation.input.datedReferenceInput.basis.references[1].id, state.id);
  assert.equal(evaluation.input.datedReferenceInput.facts.referenceIncomeLimitCents, 266000);
  assert.equal(evaluation.result.ruleChecks[0].met, true);
  assert.ok(evaluation.result.solver.proof);
  return reviewed;
}

const lifecycleRuns = (db, caseId) => db.prepare(`SELECT * FROM program_case_lifecycle_evaluations
  WHERE agency_id=? AND case_id=? ORDER BY rowid`).all(agencyId, caseId);

test('a later rule-store release blocks checks for a filed renewal and a refiled correction', async (t) => {
  const paths = releasePaths(t);
  const evidence = Buffer.from('%PDF-1.4 synthetic lifecycle income evidence');
  const { original, originalRun, eventRuns } = await withRelease(paths, [federal, priorState, state], async ({ db, cases }) => {
    const draft = openCase(cases, priorState.through);
    const person = { personId: draft.personId };
    const filed = cases.attest(draft.id, { version: draft.version }, person);
    assert.equal(filed.workflowState, 'filed');
    assert.equal(filed.filings.length, 1);
    const checked = await evaluate(cases, filed);
    const [run] = checked.history;
    assert.equal(run.current, true);
    assert.equal(run.inputSnapshot.datedReferenceInput.basis.references[1].id, priorState.id);
    assert.equal(run.ruleChecks[0].met, false);
    const decided = cases.decide(filed.id, {
      version: checked.version, decision: 'deny', note: 'Synthetic determination using the original case date.',
      manualRulesReviewed: true,
    }, staff);
    for (const eventType of ['renewal', 'change_report']) {
      await fileAndCheckLifecycleEvent(cases, decided.id, person, eventType, evidence);
    }
    const original = cases.read(decided.id, staff);
    return { original, originalRun: savedRun(db, original.id, run.id), eventRuns: lifecycleRuns(db, original.id) };
  });

  // The base case date is still covered. Only the period used by the two lifecycle events loses its source.
  await withRelease(paths, [federal, priorState], async ({ db, cases }) => {
    const caseId = original.id;
    const reopened = cases.read(caseId, staff);
    assert.equal(reopened.history[0].current, true, 'the original dated check is still backed by a published source');
    assert.deepEqual(reopened, {
      ...original,
      lifecycleEvents: original.lifecycleEvents.map((event) => ({
        ...event, evaluation: { ...event.evaluation, current: false },
      })),
    }, 'only the currency of the earlier event results changes after withdrawal');

    for (const event of reopened.lifecycleEvents) {
      await t.test(`staff cannot recheck or finish processing the filed ${event.eventType}`, async () => {
        await assert.rejects(cases.evaluateLifecycleEvent(caseId, event.id, { version: event.version }, staff),
          { status: 409, code: 'program_reference_outside_period' });
        assert.throws(() => cases.updateLifecycleStatus(caseId, event.id, {
          version: event.version, status: 'processed', note: 'Try to finish processing without a fresh result.',
        }, staff), { status: 409, code: 'program_lifecycle_evaluation_required' });
        assert.deepEqual(cases.readLifecycleEvidence(caseId, event.id, event.evidence[0].id, null, staff).raw, evidence);
      });
    }
    assert.deepEqual(cases.read(caseId, staff), reopened, 'rejected actions leave the case and both event histories intact');
    assert.deepEqual(savedRun(db, caseId, originalRun.id), originalRun);
    assert.deepEqual(lifecycleRuns(db, caseId), eventRuns, 'no new check was saved and no prior proof was rewritten');
    assert.equal(verifyAuditLog(db).ok, true);
  });
});
