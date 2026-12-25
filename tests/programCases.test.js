import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { hasReviewedReplacement } from '../src/rules/portfolioReferenceWorkflows.js';
import { inspectPortfolioExpression, portfolioFactDeclarations } from '../src/rules/portfolioExpressions.js';
import { runZ3 } from '../src/rules/z3Engine.js';
import { extractStaticRules } from '../scripts/portfolio/staticRuleExtraction.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

test('portfolio import parses but never executes source and preserves static standalone and array rules', async () => {
  const source = `const FY2026 = new Date('2025-10-01'); export const A = {id:'one',z3Logic:'(assert eligible)',effectiveDate:FY2026};
    export const B = [A]; export const untrusted = (() => {throw new Error('must never execute')})();`;
  const parsed = await extractStaticRules(source, 'synthetic.ts');
  assert.equal(parsed.rules.length, 2);
  assert.equal(parsed.rules[0].effectiveDate, '2025-10-01');
  assert.equal(parsed.unresolved.length, 1);
  assert.equal(parsed.unresolved[0].exportName, 'untrusted');
});

test('portfolio encodings reject solver commands, symbol injection, unresolved types and broken syntax', () => {
  for (const text of ['(assert true)(exit)', '(check-sat)', '(assert (unknown data))', '(assert (<= x 1)) (reset)',
    '(assert (and flag (> flag 1)))', '(assert (not __proto__))', '(assert true', '(assert (= portfolio_check_0 1))']) {
    assert.throws(() => inspectPortfolioExpression(text), undefined, text);
  }
  assert.deepEqual(inspectPortfolioExpression('(assert (and enrolled (<= income 10)))').requiredFacts,
    [{ name: 'enrolled', type: 'Bool' }, { name: 'income', type: 'Int' }]);
  assert.throws(() => portfolioFactDeclarations([{ z3Logic: '(assert (<= income federalPovertyLevel))' }], { income: 1, federalPovertyLevel: 0 }));
  assert.throws(() => portfolioFactDeclarations([{ z3Logic: '(assert (<= totalTanfMonthsReceived 60))' }], { totalTanfMonthsReceived: -1 }));
});

test('imported encoding boundary checks produce actual Z3 proof and preserve non-executable source requirements', async () => {
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  const full = loadPortfolioCatalog().get(packageValue.id);
  assert.ok(full.encodings.some((rule) => rule.z3Logic.includes('138')));
  for (const income of [138000, 138001]) {
    const result = await runZ3({ kind: 'portfolio', facts: { values: { magiIncome: income, federalPovertyLevel: 100000 } },
      rules: { encodings: full.encodings } });
    assert.equal(result.status, 'sat');
    assert.equal(result.uniqueness, 'unsat');
    assert.ok(result.proof);
    assert.equal(result.model.outcome_code, income === 138000 ? 0 : 1);
  }
  const wic = loadPortfolioCatalog().list().find((item) => item.programCode === 'WIC' && item.jurisdictionCode === 'US'
    && item.rules.some((rule) => rule.source.path.includes('/engine/policy/governedRules/')));
  assert.ok(wic.manualRules.length > 0);
  assert.ok(wic.rules.length > wic.manualRules.length);
});

test('program-specific applicant facts reach staff evaluation, explicit decision, idempotent synthetic submission and retained corrections', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const catalog = await app.call('/api/program-cases/catalog');
  assert.equal(catalog.status, 200, catalog.text);
  const packageValue = catalog.json.packages.find((item) => item.programCode === 'nm_medicaid');
  const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } });
  assert.equal(created.status, 201, created.text);
  let view = created.json;
  const path = `/api/program-cases/${view.id}`;
  assert.equal((await app.call(`${path}/submit`, { method: 'POST', body: { version: view.version, idempotencyKey: randomUUID() } })).status, 409);
  const issued = await app.call(`${path}/access-code`, { method: 'POST', body: {} });
  const person = await app.personSignIn(issued.json.personId, issued.json.code);
  const ownPath = `/api/person/program-cases/${view.id}`;
  const facts = { magiIncome: 100000, federalPovertyLevel: 100000 };
  assert.equal((await app.call(`${ownPath}/facts`, { method: 'PUT', as: person.cookie,
    body: { version: view.version, facts } })).status, 403, 'applicant cannot initialize authoritative policy inputs');
  const staffValues = await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts } });
  assert.equal(staffValues.status, 200, staffValues.text); view = staffValues.json;
  assert.equal((await app.call(`${ownPath}/facts`, { method: 'PUT', as: person.cookie,
    body: { version: view.version, facts: { ...facts, federalPovertyLevel: 999999 } } })).status, 403);
  const saved = await app.call(`${ownPath}/facts`, { method: 'PUT', as: person.cookie, body: { version: view.version, facts } });
  assert.equal(saved.status, 200, saved.text); view = saved.json;
  const provided = await app.call(`${ownPath}/attest`, { method: 'POST', as: person.cookie, body: { version: view.version } });
  assert.equal(provided.status, 200, provided.text); view = provided.json;
  assert.equal(view.state, 'provided');
  assert.equal(view.history.length, 0, 'applicant does not receive staff model prompts and proofs');
  const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  assert.equal(evaluated.status, 200, evaluated.text); view = evaluated.json;
  assert.equal(view.state, 'evaluated');
  assert.equal(view.history[0].llmStatus, 'disabled');
  assert.ok(view.history[0].solver.proof);
  assert.equal(view.decision, null);
  assert.equal((await app.call(`${path}/decision`, { method: 'POST', as: person.cookie,
    body: { version: view.version, decision: 'approve', note: 'Synthetic human decision.', manualRulesReviewed: true } })).status, 401);
  const decided = await app.call(`${path}/decision`, { method: 'POST', body: {
    version: view.version, decision: 'approve', note: 'Staff reviewed the synthetic facts and source scope.', manualRulesReviewed: true,
  } });
  assert.equal(decided.status, 200, decided.text); view = decided.json;
  const submitBody = { version: view.version, idempotencyKey: randomUUID() };
  const submitted = await app.call(`${path}/submit`, { method: 'POST', body: submitBody });
  assert.equal(submitted.status, 200, submitted.text); view = submitted.json;
  assert.equal(view.state, 'submitted');
  assert.equal(view.submissions[0].authorityReceipt, false);
  const retried = await app.call(`${path}/submit`, { method: 'POST', body: submitBody });
  assert.equal(retried.status, 200, retried.text);
  assert.equal(retried.json.submissions.length, 1);
  const packetReader = (await app.signIn('worker')).cookie;
  assert.equal((await app.call(path, { as: packetReader })).json.submissions.length, 1);
  assert.equal((await app.call('/api/admin/staff/worker/program-access', {
    method: 'PATCH', body: { programCode: view.programCode, granted: false },
  })).status, 200);
  assert.equal((await app.call(path, { as: packetReader })).status, 404, 'retained submission packets follow the case assignment');
  const changed = await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { ...facts, magiIncome: 200000 } } });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.decision, null);
  assert.equal(changed.json.history[0].current, false);
  assert.equal(changed.json.submissions.length, 1);
  assert.equal((await app.call(`${path}/facts`, { method: 'PUT', body: { version: 1, facts } })).status, 409);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM program_case_evaluations').get().n, 1);
});

test('program cases are agency- and person-isolated; wrong program facts and caller-supplied encodings cannot cross the boundary', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const catalog = (await app.call('/api/program-cases/catalog')).json;
  const packageValue = catalog.packages.find((item) => item.programCode === 'nm_medicaid');
  const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } });
  assert.equal(created.status, 201, created.text);
  const view = created.json; const path = `/api/program-cases/${view.id}`;
  assert.equal((await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { monthlyGrossIncome: 1 } } })).status, 400);
  assert.equal((await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version, z3Logic: '(assert true)' } })).status, 400);
  const unrelated = await app.personSession('different-person');
  assert.equal((await app.call(`/api/person/program-cases/${view.id}`, { as: unrelated.cookie })).status, 404);
  assert.deepEqual((await app.call('/api/person/program-cases', { as: unrelated.cookie })).json.cases, []);
  const headers = { host: app.tenants[1].hostnames[0] };
  const signed = await app.signIn('tester', undefined, headers.host);
  const other = await app.call(path, { as: signed.cookie, headers });
  assert.equal(other.status, 404, other.text);
});

test('every imported runnable package type-checks and proves its recorded result in actual Z3', async () => {
  const catalog = loadPortfolioCatalog();
  const packages = catalog.list().filter((item) => {
    const pkg = catalog.get(item.id);
    // Reviewed workflows use server-derived source values. Their proofs are
    // exercised through intake, binding and evaluation in the reference tests.
    return !item.usesVerifiedReferences && (!item.executionIssue
      || (hasReviewedReplacement(pkg) && pkg.encodings.length > 0 && pkg.encodings.length <= 30));
  });
  assert.ok(packages.length >= 100);
  // The solver reads only the fact values and the rule text, and many packages share both.
  // Every package is type-checked here, and each different solver input is proved once.
  const jobs = new Map();
  for (const item of packages) {
    const { encodings } = catalog.get(item.id);
    const values = Object.fromEntries(item.requiredFacts.map((field) => [field.name,
      field.type === 'Bool' ? false : field.type === 'String' ? 'synthetic' : 100000]));
    const label = `${item.programCode}/${item.jurisdictionCode}`;
    assert.doesNotThrow(() => portfolioFactDeclarations(encodings, values), label);
    const key = canonicalJson({ values, rules: encodings.map(({ z3Logic }) => z3Logic) });
    if (jobs.has(key)) jobs.get(key).labels.push(label);
    else jobs.set(key, { labels: [label], values, encodings });
  }
  const distinct = [...jobs.values()];
  for (let start = 0; start < distinct.length; start += 6) {
    await Promise.all(distinct.slice(start, start + 6).map(async ({ labels, values, encodings }) => {
      const result = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
      assert.equal(result.status, 'sat', `${labels.join(', ')}: solver status`);
      assert.equal(result.uniqueness, 'unsat', `${labels.join(', ')}: reproducible result`);
      assert.ok(result.proof, `${labels.join(', ')}: proof retained`);
    }));
  }
});

test('signed partner evidence enters the agency review queue and changes only after staff review', async (t) => {
  const app = await startTestServer({ clock: () => new Date('2026-11-10T12:00:00Z') }); t.after(() => app.close());
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  let view = (await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } })).json;
  const path = `/api/program-cases/${view.id}`;
  const keys = generateKeyPairSync('ed25519');
  const partnerId = 'synthetic-program-partner';
  const registered = await app.call('/api/admin/partners', { method: 'POST', body: { id: partnerId, name: 'Synthetic Program Partner',
    partnerType: 'volunteer_site', publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) } });
  assert.equal(registered.status, 201, registered.text);
  const record = { schemaVersion: 'program-evidence-v1', recordId: randomUUID(), partnerId, caseId: view.id,
    programCode: view.programCode, jurisdictionCode: view.jurisdictionCode, evidenceType: 'income', evidenceCode: 'synthetic_income',
    observedOn: '2026-11-09', issuedAt: '2026-11-10T12:00:00Z', assertions: { magiIncome: 100000 } };
  const envelope = (value) => ({ record: value, signature: sign(null, Buffer.from(canonicalJson(value)), keys.privateKey).toString('base64') });
  const send = (value) => app.call('/api/partner/program-evidence', { method: 'POST', anonymous: true, body: envelope(value) });
  assert.equal((await send(record)).status, 403);
  const consent = await app.call('/api/consents', { method: 'POST', body: { personId: view.personId, partnerId } });
  assert.equal(consent.status, 201);
  assert.match(consent.json.consentReference, /^[0-9a-f-]{36}$/i);
  assert.equal((await send({ ...record, programCode: 'SNAP' })).status, 409);
  assert.equal((await send({ ...record, assertions: { federalPovertyLevel: 999999 } })).status, 400);
  assert.equal((await send({ ...record, consentReference: '00000000-0000-4000-8000-000000000000' })).status, 403,
    'an unrelated reference cannot reuse another grant');
  assert.equal((await app.call('/api/partner/program-evidence', { method: 'POST', anonymous: true, body: {
    ...envelope(record), record: { ...record, assertions: { magiIncome: 1 } },
  } })).status, 401);
  const referencedRecord = { ...record, consentReference: consent.json.consentReference };
  const received = await send(referencedRecord);
  assert.equal(received.status, 201, received.text);
  assert.equal(received.json.applied, false);
  assert.equal((await send(referencedRecord)).json.duplicate, true);
  const resident = await app.personSession(view.personId);
  const consentView = await app.call('/api/person/consents', { as: resident.cookie });
  assert.equal(consentView.json.consents[0].consentReference, consent.json.consentReference);
  view = (await app.call(path)).json;
  assert.deepEqual(view.facts, {});
  const pendingQueue = await app.call('/api/program-cases?evidenceReview=pending');
  assert.equal(pendingQueue.status, 200, pendingQueue.text);
  assert.equal(pendingQueue.json.cases.length, 1);
  assert.equal(pendingQueue.json.cases[0].id, view.id);
  assert.equal(pendingQueue.json.cases[0].pendingEvidenceCount, 1);
  assert.equal((await app.call('/api/program-cases?evidenceReview=unknown')).status, 400);
  const saved = await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version,
    facts: { magiIncome: 0, federalPovertyLevel: 100000 } } });
  view = saved.json;
  const worker = (await app.signIn('worker')).cookie;
  assert.equal((await app.call('/api/admin/staff/worker/program-access', {
    method: 'PATCH', body: { programCode: view.programCode, granted: false },
  })).status, 200);
  assert.equal((await app.call(`${path}/evidence/${received.json.id}/review`, { method: 'POST', as: worker, body: {
    version: view.version, status: 'approved', applyAssertions: true, note: 'Reviewed signed synthetic income source.',
  } })).status, 404);
  assert.deepEqual((await app.call('/api/admin/consents?status=all', { as: worker })).json.consents, []);
  const reviewed = await app.call(`${path}/evidence/${received.json.id}/review`, { method: 'POST', body: {
    version: view.version, status: 'approved', applyAssertions: true, note: 'Reviewed signed synthetic income source.', } });
  assert.equal(reviewed.status, 200, reviewed.text); view = reviewed.json;
  assert.equal(view.facts.magiIncome, 100000);
  assert.equal(view.decision, null);
  assert.deepEqual((await app.call('/api/program-cases?evidenceReview=pending')).json.cases, []);
  const staffCases = (await app.call('/api/program-cases')).json.cases;
  assert.equal(staffCases.find((item) => item.id === view.id).pendingEvidenceCount, 0);
  const applicant = await app.personSession(view.personId);
  const applicantCases = await app.call('/api/person/program-cases', { as: applicant.cookie });
  assert.equal(Object.hasOwn(applicantCases.json.cases[0], 'pendingEvidenceCount'), false);
  const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  assert.equal(evaluated.status, 200, evaluated.text);
  assert.equal(evaluated.json.history[0].inputSnapshot.evidence[0].recordHash, view.evidence[0].recordHash);
  assert.equal((await app.call('/api/consents/revoke', { method: 'POST', body: { personId: view.personId, partnerId } })).status, 200);
  assert.equal((await send({ ...referencedRecord, recordId: randomUUID() })).status, 403,
    'revoking the grant blocks later submissions that cite its reference');
  const afterRevocation = (await app.call(path)).json;
  assert.equal(afterRevocation.history[0].current, false, 'authorization changes make prior evaluation stale without deleting evidence');
  assert.equal((await app.call(`${path}/decision`, { method: 'POST', body: { version: afterRevocation.version,
    decision: 'approve', note: 'Synthetic staff review must not use stale evidence.', manualRulesReviewed: true } })).status, 409);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('resident evidence shares the case review queue, stays pending, and applies only after staff approval', async (t) => {
  const app = await startTestServer({ clock: () => new Date('2026-11-10T12:00:00Z') });
  t.after(() => app.close());
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  let view = (await app.call('/api/program-cases', {
    method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' },
  })).json;
  const path = `/api/program-cases/${view.id}`;
  const facts = await app.call(`${path}/facts`, {
    method: 'PUT', body: { version: view.version, facts: { magiIncome: 0, federalPovertyLevel: 100000 } },
  });
  assert.equal(facts.status, 200, facts.text);
  view = facts.json;
  const code = await app.call(`${path}/access-code`, { method: 'POST', body: {} });
  const resident = await app.personSignIn(code.json.personId, code.json.code);
  const body = {
    version: view.version, recordId: randomUUID(), evidenceCode: 'magiIncome',
    observedOn: '2026-11-09', issuedAt: '2026-11-10T12:00:00Z',
    sourceDescription: 'November income statement', value: 100000,
  };
  const ownPath = `/api/person/program-cases/${view.id}`;
  const submitted = await app.call(`${ownPath}/evidence`, { method: 'POST', as: resident.cookie, body });
  assert.equal(submitted.status, 201, submitted.text);
  assert.equal(submitted.json.status, 'pending');
  assert.equal(submitted.json.applied, false);
  const retry = await app.call(`${ownPath}/evidence`, { method: 'POST', as: resident.cookie, body });
  assert.equal(retry.status, 201, retry.text);
  assert.equal(retry.json.duplicate, true);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM program_case_evidence WHERE source_type='resident'").get().count, 1);
  const otherResident = await app.personSession('different-person');
  assert.equal((await app.call(`${ownPath}/evidence`, { method: 'POST', as: otherResident.cookie, body })).status, 404);
  assert.equal((await app.call(`${ownPath}/evidence`, { method: 'POST', as: resident.cookie, body: {
    ...body, recordId: randomUUID(), evidenceCode: 'federalPovertyLevel',
  } })).status, 400, 'an applicant cannot submit staff-verified policy inputs');

  view = (await app.call(path)).json;
  assert.equal(view.evidence.length, 1);
  assert.equal(view.evidence[0].sourceType, 'resident');
  assert.equal(view.evidence[0].status, 'pending');
  assert.equal(view.facts.magiIncome, 0, 'the resident assertion is not applied before staff review');
  assert.equal((await app.call('/api/program-cases?evidenceReview=pending')).json.cases[0].pendingEvidenceCount, 1);
  const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  assert.equal(evaluated.status, 200, evaluated.text);
  view = evaluated.json;
  const blocked = await app.call(`${path}/decision`, { method: 'POST', body: {
    version: view.version, decision: 'approve', note: 'Reviewed all current case facts.', manualRulesReviewed: true,
  } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.error, 'program_pending_case_evidence');

  const reviewVersion = view.version;
  const reviewed = await app.call(`${path}/evidence/${submitted.json.id}/review`, { method: 'POST', body: {
    version: reviewVersion, status: 'approved', applyAssertions: true, note: 'Compared the reported value with its source.',
  } });
  assert.equal(reviewed.status, 200, reviewed.text);
  assert.equal(reviewed.json.facts.magiIncome, 100000);
  assert.equal(reviewed.json.evidence[0].status, 'approved');
  assert.equal(reviewed.json.evidence[0].review.applied, true);
  assert.equal(reviewed.json.history[0].current, false);
  const staleReview = await app.call(`${path}/evidence/${submitted.json.id}/review`, { method: 'POST', body: {
    version: reviewVersion, status: 'declined', applyAssertions: false, note: 'A stale second review must not overwrite approval.',
  } });
  assert.equal(staleReview.status, 409);
  assert.equal((await app.call(path)).json.evidence[0].status, 'approved');
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('program evidence uses explicit SNAP partner-type rules without applying them to other programs', async (t) => {
  const app = await startTestServer({ clock: () => new Date('2026-11-10T12:00:00Z') });
  t.after(() => app.close());
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'pa_snap');
  const view = (await app.call('/api/program-cases', {
    method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' },
  })).json;
  const keys = new Map([
    ['snap-employer', { type: 'employer', pair: generateKeyPairSync('ed25519') }],
    ['snap-volunteer-site', { type: 'volunteer_site', pair: generateKeyPairSync('ed25519') }],
  ]);
  for (const [id, { type, pair }] of keys) {
    const response = await app.call('/api/admin/partners', { method: 'POST', body: {
      id, name: id, partnerType: type, publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }),
    } });
    assert.equal(response.status, 201, response.text);
    assert.equal((await app.call('/api/consents', {
      method: 'POST', body: { personId: view.personId, partnerId: id },
    })).status, 201);
  }

  async function submit(partnerId) {
    const { pair } = keys.get(partnerId);
    const record = {
      schemaVersion: 'program-evidence-v1', recordId: randomUUID(), partnerId, caseId: view.id,
      programCode: view.programCode, jurisdictionCode: view.jurisdictionCode,
      evidenceType: 'participation', evidenceCode: 'work', observedOn: '2026-11-09',
      issuedAt: '2026-11-10T12:00:00Z', assertions: {},
    };
    const signature = sign(null, Buffer.from(canonicalJson(record)), pair.privateKey).toString('base64');
    return app.call('/api/partner/program-evidence', {
      method: 'POST', anonymous: true, body: { record, signature },
    });
  }

  const wrongCategory = await submit('snap-volunteer-site');
  assert.equal(wrongCategory.status, 403);
  assert.equal(wrongCategory.json.error, 'not_allowed_for_partner_type');
  const correctCategory = await submit('snap-employer');
  assert.equal(correctCategory.status, 201, correctCategory.text);
  assert.equal(correctCategory.json.status, 'pending');
  assert.equal(correctCategory.json.applied, false);
});

test('optional model assistance is tenant-controlled, bounded and auditable, including rejected responses', async (t) => {
  let invalid = false; let request;
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'synthetic-text', displayName: 'Synthetic fixture', tasks: ['explanation'], capabilities: ['text', 'structured-output'],
    validateModelId: (id) => id === 'synthetic-model-v1',
    generate: async (input) => { request = input; return { schemaVersion: 'rules-assistance-v1',
      summary: 'The named synthetic encoding was checked. Human staff retain the decision.', flags: [], ...(invalid ? { decision: 'approve' } : {}) }; },
  }] }); t.after(() => app.close());
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  let view = (await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } })).json;
  const path = `/api/program-cases/${view.id}`;
  view = (await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 100000 } } })).json;
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'primary-text', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
    taskRoutes: { explanation: 'primary-text', document_assistance: null, income_extraction: null, translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  assert.equal(evaluated.status, 200, evaluated.text); view = evaluated.json;
  assert.equal(view.history[0].llmStatus, 'completed');
  assert.ok(view.history[0].provider.promptHash);
  assert.equal(request.schemaVersion, 'rules-assistance-v1');
  assert.doesNotMatch(JSON.stringify(request.input), new RegExp(`${view.id}|${view.personId}`));
  assert.equal(view.decision, null);
  invalid = true;
  const rejected = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  // An invalid model answer is discarded and recorded. It must not block the evaluation.
  assert.equal(rejected.status, 200, rejected.text);
  const history = (await app.call(path)).json.history;
  assert.equal(history[0].status, 'completed');
  assert.equal(history[0].llmStatus, 'failed');
  assert.equal(history[0].assistanceErrorCode, 'invalid_rules_assistance');
  assert.equal(history[0].assistance, null);
  assert.deepEqual(history[0].ruleChecks, history[1].ruleChecks, 'The rule checks are identical with the assistant completed and failed.');
  assert.equal(history[0].rawModelResponse.output.decision, 'approve', 'rejected output remains evidence, never a decision');
  assert.equal((await app.call(path)).json.decision, null);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('a model provider outage does not block a program case evaluation', async (t) => {
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'outage-text', displayName: 'Synthetic outage fixture', tasks: ['explanation'], capabilities: ['text', 'structured-output'],
    validateModelId: (id) => id === 'outage-model-v1',
    generate: async () => { throw Object.assign(new Error('Provider unavailable.'), { code: 'provider_service_error' }); },
  }] }); t.after(() => app.close());
  const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  let view = (await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } })).json;
  const path = `/api/program-cases/${view.id}`;
  view = (await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 100000 } } })).json;
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'outage', providerId: 'outage-text', modelId: 'outage-model-v1', enabled: true }],
    taskRoutes: { explanation: 'outage', document_assistance: null, income_extraction: null, translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } });
  assert.equal(evaluated.status, 200, evaluated.text);
  const run = evaluated.json.history[0];
  assert.equal(run.status, 'completed');
  assert.equal(run.llmStatus, 'failed');
  assert.equal(run.assistanceErrorCode, 'provider_service_error');
  assert.ok(run.ruleChecks.length > 0);
  assert.equal(evaluated.json.decision, null, 'A person still decides.');
  assert.equal(verifyAuditLog(app.db).ok, true);
});
