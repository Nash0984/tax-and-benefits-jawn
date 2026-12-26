import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { familyForSourceProgram } from '../src/programs/programFamilies.js';
import { taxCreditRefundNote } from '../src/programs/taxCreditRefundNote.js';
import { startTestServer } from './helpers/startTestServer.js';

const packages = loadPortfolioCatalog().list();
const current = packages.filter((item) => item.current);

test('every check of a credit the refund rule covers has the note, and no other check does', () => {
  const noted = (items) => items.filter((item) => taxCreditRefundNote(item.programCode, '2026-12-26')).map((item) => item.programCode).sort();
  assert.deepEqual(noted(current), ['AOTC', 'EITC', 'TAX_AOC', 'TAX_CTC', 'TAX_EITC']);
  // A tax credit check added later fails here until someone decides whether the rule covers it.
  const creditFamilies = new Set(['EITC', 'CTC', 'EDUCATION_TAX_CREDITS']);
  const notCovered = new Set(['TAX_LLC']); // The Lifetime Learning Credit cannot be refunded (26 U.S.C. § 25A(c)).
  const checks = packages.filter((item) => (creditFamilies.has(familyForSourceProgram(item.programCode)) || /AOTC|ADOPT/i.test(item.programCode))
    && !notCovered.has(item.programCode));
  assert.ok(checks.length > 5, 'retired copies are looked at too');
  assert.equal(noted(checks).length, checks.length);
});

test('the note starts with tax year 2026 and shows when no date is recorded', () => {
  assert.equal(taxCreditRefundNote('TAX_EITC', '2025-12-31'), null);
  for (const date of ['2026-01-01', '2026-12-31', '2027-02-01', null]) assert.ok(taxCreditRefundNote('TAX_EITC', date), String(date));
});

test('the note names the credit, its section of the rule and the returns it covers', () => {
  for (const [code, credit, section] of [
    ['EITC', 'Earned Income Tax Credit', '26 CFR § 1.32-4'], ['TAX_EITC', 'Earned Income Tax Credit', '26 CFR § 1.32-4'],
    ['AOTC', 'American Opportunity Tax Credit', '26 CFR § 1.25A-7'], ['TAX_AOC', 'American Opportunity Tax Credit', '26 CFR § 1.25A-7'],
    ['tax_ctc', 'Child Tax Credit', '26 CFR § 1.24-3'],
  ]) {
    const note = taxCreditRefundNote(code, '2026-12-26');
    const text = note.paragraphs.join(' ');
    assert.equal(note.source.section, section);
    assert.ok(text.includes(`refunded portion of the ${credit}.`), code);
    assert.match(note.title, /does not cover/);
    assert.match(note.paragraphs[0], /^Do not ask for citizenship or immigration documents because of this rule\./);
    assert.match(text, /tax years ending on or after December 23, 2026.*does not cover returns for 2025 or earlier/);
  }
});

test('staff see the note on a tax credit case and in its check record, and the applicant never does', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const post = async (path, body, options = {}) => {
    const response = await app.call(path, { method: 'POST', body, ...options });
    assert.ok([200, 201].includes(response.status), response.text);
    return response.json;
  };
  const pkg = current.find((item) => item.programCode === 'AOTC');
  const open = async (policyDate) => {
    const created = await post('/api/program-cases', { packageId: pkg.id, policyDate });
    const saved = await app.call(`/api/program-cases/${created.id}/facts`, { method: 'PUT',
      body: { version: created.version, facts: { annualMAGI: 50000 } } });
    assert.equal(saved.status, 200, saved.text);
    return post(`/api/program-cases/${created.id}/evaluate`, { version: saved.json.version });
  };
  const before = await open('2025-12-31');
  assert.equal(before.staffNotes, undefined);
  assert.equal(before.history[0].staffNotes, undefined);
  const after = await open('2026-12-26');
  assert.deepEqual(after.staffNotes, [taxCreditRefundNote('AOTC', '2026-12-26')]);
  assert.deepEqual(after.history[0].staffNotes, after.staffNotes, 'the rule check record keeps what staff were told');
  assert.equal(after.staffReviewReasons, undefined, 'the note asks staff to check nothing');
  assert.deepEqual(after.history[0].ruleChecks.map(({ met }) => met), before.history[0].ruleChecks.map(({ met }) => met));

  // The applicant reads the case, and a report that keeps the earlier check, without the note.
  const issued = await post(`/api/program-cases/${after.id}/access-code`, {});
  const person = { as: (await app.personSignIn(issued.personId, issued.code)).cookie };
  const own = `/api/person/program-cases/${after.id}`;
  const draft = await post(`${own}/lifecycle-events`, { eventType: 'change_report' }, person);
  assert.ok(draft.prior.evaluations[0].result.ruleChecks.length, 'the applicant still sees the check itself');
  assert.doesNotMatch(JSON.stringify(draft), /staffNotes|immigration/);
  const staffView = await app.call(`/api/program-cases/${after.id}`);
  assert.deepEqual(staffView.json.lifecycleEvents[0].prior.evaluations[0].result.staffNotes, after.staffNotes);
  const ownView = await app.call(own, person);
  assert.equal(ownView.status, 200, ownView.text);
  assert.equal(ownView.json.lifecycleEvents.length, 1);
  assert.doesNotMatch(ownView.text, /staffNotes|immigration/);
});
