import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { factLabel, isHouseholdFact } from '../src/programs/informationOnFile.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

const packages = loadPortfolioCatalog().list().filter((item) => item.current);
const byProgram = (code) => packages.find((item) => item.programCode === code);

async function openCase(app, packageValue, policyDate = '2026-11-10') {
  const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate } });
  assert.equal(created.status, 201, created.text);
  const path = `/api/program-cases/${created.json.id}`;
  const issued = (await app.call(`${path}/access-code`, { method: 'POST', body: {} })).json;
  const person = await app.personSignIn(issued.personId, issued.code);
  return { path, own: `/api/person/program-cases/${created.json.id}`, person, view: created.json };
}
const read = async (app, path) => (await app.call(path)).json;
const fact = (view, name) => view.informationOnFile.facts.find((item) => item.name === name);
const ok = (result) => { assert.ok([200, 201].includes(result.status), result.text); return result.json; };

test('staff see each fact with its source, date and status, and only verified facts need a reason to ask again', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const { path, own, person, view } = await openCase(app, byProgram('nm_medicaid'));
  assert.equal(fact(view, 'magiIncome').status, 'missing');
  assert.equal(fact(view, 'magiIncome').label, 'MAGI income');
  assert.equal(fact(view, 'federalPovertyLevel'), undefined, 'policy figures are not asked of a household');

  const saved = ok(await app.call(`${own}/facts`, { method: 'PUT', as: person.cookie, body: { version: view.version, facts: { magiIncome: 70000 } } }));
  assert.equal(saved.informationOnFile, undefined, 'the applicant page does not receive the staff list');
  app.db.prepare("UPDATE program_case_fact_history SET recorded_at='2026-10-20T15:00:00.000Z'").run();
  let staff = await read(app, path);
  assert.equal(staff.informationOnFile.asOf, '2026-11-06');
  assert.deepEqual(fact(staff, 'magiIncome'), { name: 'magiIncome', label: 'MAGI income', type: 'Int', value: 70000,
    status: 'reported', source: 'applicant', sourceName: null, date: '2026-10-20' });

  // Saving the same value again keeps the first source and date.
  staff = ok(await app.call(`${path}/facts`, { method: 'PUT', body: { version: staff.version, facts: { magiIncome: 70000, federalPovertyLevel: 100000 } } }));
  assert.equal(fact(staff, 'magiIncome').source, 'applicant');
  assert.equal(fact(staff, 'magiIncome').date, '2026-10-20');

  const sent = ok(await app.call(`${own}/evidence`, { method: 'POST', as: person.cookie, body: { version: staff.version,
    recordId: randomUUID(), evidenceCode: 'magiIncome', observedOn: '2026-11-01', issuedAt: '2026-11-06T15:00:00Z', sourceDescription: 'October pay statement', value: 72000 } }));
  staff = await read(app, path);
  assert.equal(fact(staff, 'magiIncome').status, 'reported');
  assert.deepEqual(fact(staff, 'magiIncome').pending, [{ source: 'applicant_evidence', sourceName: 'October pay statement', value: 72000, date: '2026-11-01' }]);
  assert.equal(staff.informationOnFile.counts.waiting, 1);

  staff = ok(await app.call(`${path}/evidence/${sent.id}/review`, { method: 'POST', body: { version: staff.version, status: 'approved',
    applyAssertions: true, note: 'Compared with the pay statement.' } }));
  assert.equal(fact(staff, 'magiIncome').status, 'verified');
  assert.equal(fact(staff, 'magiIncome').value, 72000);
  assert.equal(fact(staff, 'magiIncome').date, '2026-11-01', 'the age is the age of the information, not of the review');

  const ask = (facts, extra = {}) => app.call(`${path}/information-requests`, { method: 'POST',
    body: { version: staff.version, facts, items: [], dueOn: null, responsibleParty: 'applicant', ...extra } });
  const refused = await ask([{ name: 'magiIncome' }]);
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error, 'program_information_on_file');
  assert.equal((await ask([{ name: 'magiIncome', reason: 'because' }])).status, 400);
  assert.equal((await ask([{ name: 'federalPovertyLevel' }])).status, 400);
  assert.equal((await ask([{ name: 'magiIncome', reason: 'outdated' }, { name: 'magiIncome', reason: 'outdated' }])).status, 400);
  assert.equal((await ask([])).status, 400, 'a request still has to ask for something');
  assert.equal((await read(app, path)).informationRequests.length, 0);

  staff = ok(await ask([{ name: 'magiIncome', reason: 'outdated' }], { items: ['The names of everyone who files taxes with you.'] }));
  const [request] = staff.informationRequests;
  assert.deepEqual(request.items, ['Your household’s income, counted by tax-based (MAGI) rules. What we have on file is outdated.', 'The names of everyone who files taxes with you.']);
  assert.deepEqual(request.onFile.asked, [{ name: 'magiIncome', reason: 'outdated' }]);
  assert.equal(request.onFile.counts.verified, 1);
  assert.equal(JSON.stringify(request.onFile).includes('72000'), false, 'the record of what was on file holds no amounts');
  const applicant = await read({ call: (url) => app.call(url, { as: person.cookie }) }, own);
  assert.equal(applicant.informationRequests[0].onFile, undefined);
  assert.equal(applicant.informationOnFile, undefined);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('a value that changed after it was checked is no longer verified, and the checked record still shows', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const { path, own, person, view } = await openCase(app, byProgram('nm_medicaid'));
  const keys = generateKeyPairSync('ed25519');
  const partnerId = 'records-partner';
  ok(await app.call('/api/admin/partners', { method: 'POST', body: { id: partnerId, name: 'Records Partner', partnerType: 'volunteer_site',
    publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) } }));
  ok(await app.call('/api/consents', { method: 'POST', body: { personId: view.personId, partnerId } }));
  const record = { schemaVersion: 'program-evidence-v1', recordId: randomUUID(), partnerId, caseId: view.id,
    programCode: view.programCode, jurisdictionCode: view.jurisdictionCode, evidenceType: 'income', evidenceCode: 'pay',
    observedOn: '2026-11-02', issuedAt: '2026-11-06T15:00:00Z', assertions: { magiIncome: 60000 } };
  const sent = ok(await app.call('/api/partner/program-evidence', { method: 'POST', anonymous: true,
    body: { record, signature: sign(null, Buffer.from(canonicalJson(record)), keys.privateKey).toString('base64') } }));
  let staff = await read(app, path);
  staff = ok(await app.call(`${path}/evidence/${sent.id}/review`, { method: 'POST', body: { version: staff.version, status: 'approved',
    applyAssertions: true, note: 'Signed partner record reviewed.' } }));
  assert.equal(fact(staff, 'magiIncome').status, 'verified');
  assert.equal(fact(staff, 'magiIncome').sourceName, 'Records Partner');
  ok(await app.call(`${own}/facts`, { method: 'PUT', as: person.cookie, body: { version: staff.version, facts: { magiIncome: 90000 } } }));
  staff = await read(app, path);
  assert.equal(fact(staff, 'magiIncome').status, 'reported');
  assert.equal(fact(staff, 'magiIncome').source, 'applicant');
  assert.deepEqual(fact(staff, 'magiIncome').otherRecords.map(({ value, sourceName, verified }) => ({ value, sourceName, verified })),
    [{ value: 60000, sourceName: 'Records Partner', verified: true }]);
});

test('a sent renewal counts as a record in the case, a draft does not, and nothing crosses between programs', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const { path, own, person, view } = await openCase(app, byProgram('nm_medicaid'));
  let report = ok(await app.call(`${own}/lifecycle-events`, { method: 'POST', as: person.cookie, body: { eventType: 'renewal' } }));
  report = ok(await app.call(`${own}/lifecycle-events/${report.id}`, { method: 'PUT', as: person.cookie,
    body: { version: report.version, effectiveOn: '2026-12-01', summary: '', facts: { magiIncome: 51000 } } }));
  assert.equal(fact(await read(app, path), 'magiIncome').otherRecords, undefined, 'an unsent draft is not on file');
  ok(await app.call(`${own}/lifecycle-events/${report.id}/submit`, { method: 'POST', as: person.cookie, body: { version: report.version } }));
  const onFile = fact(await read(app, path), 'magiIncome');
  assert.equal(onFile.status, 'missing');
  assert.deepEqual(onFile.otherRecords, [{ source: 'renewal', sourceName: null, value: 51000, date: '2026-11-06', verified: false }]);

  // The same person's TANF case holds nothing from Medicaid.
  const tanf = ok(await app.call('/api/program-cases', { method: 'POST', body: { packageId: byProgram('nj_tanf').id, policyDate: '2026-11-10' } }));
  app.db.prepare('UPDATE program_cases SET person_id=? WHERE id=?').run(view.personId, tanf.id);
  const other = await read(app, `/api/program-cases/${tanf.id}`);
  assert.equal(other.personId, view.personId);
  assert.ok(other.informationOnFile.facts.length);
  assert.ok(other.informationOnFile.facts.every((item) => item.status === 'missing' && !item.otherRecords && !item.pending));
});

test('every current program lists its own household facts with a readable label', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const programs = new Map(packages.map((item) => [item.programCode, item]));
  let listed = 0;
  for (const packageValue of programs.values()) {
    const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: packageValue.id, policyDate: '2026-11-10' } });
    if (created.status !== 201) { assert.equal(created.status, 409, created.text); continue; }
    const expected = packageValue.requiredFacts.filter(isHouseholdFact).map((item) => item.name);
    assert.deepEqual(created.json.informationOnFile.facts.map((item) => item.name), expected, packageValue.programCode);
    const named = new Set(packageValue.requiredFacts.filter((item) => item.label).map((item) => item.name));
    for (const item of created.json.informationOnFile.facts) {
      if (!named.has(item.name)) assert.doesNotMatch(item.label, /[a-z][A-Z]|_/, item.label);
      assert.doesNotMatch(item.label, /\bcents\b/i, item.label);
    }
    listed += 1;
  }
  assert.ok(listed > 100, `${listed} programs were opened`);
});

test('program figures and agency findings are left out, and household facts are not', () => {
  const listed = (name) => isHouseholdFact({ name, role: 'staff_verified_input' });
  for (const name of ['snapApplicableResourceLimitCents', 'fplMonthlyCents', 'percentOfFpl', 'ssi_couple_limit', 'compatThresholdPercent',
    'marketplaceMaxPct', 'wic_income_test_passed']) assert.equal(listed(name), false, name);
  for (const name of ['resourceCents', 'timeLimitReached', 'householdSize', 'hasShutoffNotice', 'assessedValueIncreasePct', 'snapEnrolled']) {
    assert.equal(listed(name), true, name);
  }
  // A package can use a figure to run its check and still have nothing to ask a household for.
  assert.ok(packages.some((item) => item.requiredFacts.some((definition) => definition.role !== 'policy_parameter' && !isHouseholdFact(definition))));
});

test('labels keep the words staff know', () => {
  assert.equal(factLabel({ name: 'grossMonthlyIncomeCents' }), 'Gross monthly income');
  assert.equal(factLabel({ name: 'earned_income_cents' }), 'Earned income');
  assert.equal(factLabel({ name: 'childrenUnder19' }), 'Children under 19');
  assert.equal(factLabel({ name: 'grossMonthlyIncomeCents', label: 'Gross monthly household income (cents)' }), 'Gross monthly household income');
  assert.equal(factLabel({ name: 'age', label: 'Age in years' }), 'Age in years');
});

test('a database from before this change opens, keeps its requests and says when a source was not recorded', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'on-file-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'agency.sqlite');
  openDatabase(file).close();
  const old = new DatabaseSync(file);
  old.exec('DROP TABLE program_case_fact_history; ALTER TABLE program_case_information_requests DROP COLUMN on_file_json;');
  old.close();
  const upgraded = openDatabase(file);
  assert.ok(upgraded.prepare('PRAGMA table_info(program_case_information_requests)').all().some(({ name }) => name === 'on_file_json'));
  assert.equal(upgraded.prepare('SELECT COUNT(*) AS n FROM program_case_fact_history').get().n, 0);
  upgraded.close();

  const app = await startTestServer(); t.after(() => app.close());
  const { path } = await openCase(app, byProgram('nm_medicaid'));
  app.db.prepare(`UPDATE program_cases SET facts_json='{"magiIncome":41000}'`).run();
  assert.deepEqual(fact(await read(app, path), 'magiIncome'), { name: 'magiIncome', label: 'MAGI income', type: 'Int', value: 41000,
    status: 'reported', source: 'not_recorded', sourceName: null, date: null });
});
