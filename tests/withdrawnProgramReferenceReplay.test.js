import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { createAiProviderSettings } from '../src/ai/providerSettings.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { runZ3 } from '../src/rules/z3Engine.js';

const agencyId = 'test-md';
const staff = { id: 'reference-test-staff' };
const policyDate = '2026-11-21';
const facts = { programHouseholdSize: 1, grossMonthlyIncomeCents: 266000 };
// Freeze the two reviewed records in this historical release fixture, independent of the live release list.
const federal = {
  id: 'liheap-federal-income-authority-v1', program: 'LIHEAP', key: 'income-authority', layer: 'federal',
  jurisdiction: 'US', basis: 'state-plan-income-authority', from: '2025-07-01', through: '2027-08-13',
  values: [150, 60, 110], authority: { authority: 'U.S. Congress', citation: '42 U.S.C. § 8624(b)(2)',
    url: 'https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title42-section8624' },
};
const state = {
  id: 'liheap-md-fy27-v1', program: 'LIHEAP', key: 'household-limits', layer: 'state',
  jurisdiction: 'MD', basis: 'monthly-gross-cents', from: '2026-07-01', through: '2027-06-30',
  values: [266000, 360700, 455300, 550000, 644700, 739300, 834000, 928700],
  authority: { authority: 'Maryland Department of Human Services', citation: 'FY27 OHEP income guidelines for MEAP and EUSP',
    url: 'https://dhs.maryland.gov/documents/OHEP/FY27-OHEP-Income-Guidelines.pdf' },
};

async function withRelease(paths, references, verify) {
  const platform = new DatabaseSync(paths.platform);
  try {
    const referenceStore = createProgramReferenceStore(platform, { references, candidates: [] });
    const db = openDatabase(paths.agency);
    try {
      const providerRegistry = createAiProviderRegistry();
      const cases = createProgramCaseService({ db, agencyId, agencyStateCode: 'MD', environment: 'synthetic',
        referenceStore, providerRegistry, providerSettings: createAiProviderSettings({ db, agencyId, providerRegistry }) });
      return await verify({ db, cases, referenceStore });
    } finally { db.close(); }
  } finally { platform.close(); }
}

const savedRun = (db, caseId, runId) => db.prepare(`SELECT * FROM program_case_evaluations
  WHERE agency_id=? AND case_id=? AND id=?`).get(agencyId, caseId, runId);

function readReplayEvidence(paths, caseId, runId) {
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
    const archive = new DatabaseSync(paths.platform, { readOnly: true });
    try {
      const retained = archive.prepare('SELECT payload,content_hash FROM verified_program_references WHERE id=?');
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
    } finally { archive.close(); }
  } finally { agency.close(); }
}

test('a later rule-store release withdraws a source without changing its historical proof', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'withdrawn-program-reference-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const paths = { agency: join(directory, 'agency.sqlite'), platform: join(directory, 'platform.sqlite') };
  const { id: packageId } = loadPortfolioCatalog().list().find((item) =>
    item.usesVerifiedReferences && item.programCode === 'LIHEAP' && item.jurisdictionCode === 'md');
  const openCase = (cases) => {
    const draft = cases.create({ packageId, policyDate }, staff);
    return cases.saveFacts(draft.id, { version: draft.version, facts }, staff);
  };
  const evaluate = (cases, view) => cases.evaluate(view.id, { version: view.version }, staff);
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
  await withRelease(paths, [federal], async ({ db, cases, referenceStore }) => {
    await t.test('read-only replay proves the recorded result from the pinned archived values', async () => {
      const { values, encodings, result } = readReplayEvidence(paths, caseId, runId);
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
