import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { startTestServer } from './helpers/startTestServer.js';

const referencesPath = '/api/program-references';
const previewPath = '/api/admin/program-reference-coverage/preview';
const suggestionsPath = '/api/program-reference-suggestions';

test('program policy staff see exact agency references and administrators can preview date loss without publishing', async (t) => {
  const platform = new DatabaseSync(':memory:');
  t.after(() => platform.close());
  const referenceStore = createProgramReferenceStore(platform, { candidates: [] });
  const app = await startTestServer({ multiAgency: true, programReferenceStore: referenceStore });
  t.after(() => app.close());
  const current = await app.call(referencesPath);
  assert.equal(current.status, 200, current.text);
  const md = current.json.references.find(({ id }) => id === 'liheap-md-fy27-v1');
  assert.ok(md);
  assert.equal(md.values, undefined);
  assert.equal(current.json.references.some(({ jurisdiction }) => ['IL', 'AK', 'HI', 'PA', 'PHL'].includes(jurisdiction)), false);
  const payload = { referenceId: md.id, contentHash: md.contentHash, from: '2026-07-02', through: md.through };
  const preview = (body, options) => app.call(previewPath, { method: 'POST', body, ...options });
  for (const [from, kind, date] of [['2026-07-02', 'gap', '2026-07-01'], ['2026-06-30', 'overlap', '2026-06-30']]) {
    const response = await preview({ ...payload, from });
    assert.equal(response.status, 200, response.text);
    assert.equal(response.json.ok, false);
    assert.deepEqual(response.json.findings.map(({ kind, from, through }) => [kind, from, through]), [[kind, date, date]]);
  }
  assert.equal((await preview({ ...payload, contentHash: '0'.repeat(64) })).status, 409);
  assert.equal((await preview({ ...payload, from: '2026-02-30' })).status, 400);
  assert.equal((await preview(payload, { as: (await app.signIn('worker')).cookie })).status, 403);
  assert.equal((await app.call(referencesPath, { anonymous: true })).status, 401);
  assert.deepEqual((await app.call(referencesPath)).json, current.json, 'preview does not change the executable reference');
});

test('caseworkers can report a rule concern, and only their agency administrator can mark it reviewed', async (t) => {
  const platform = new DatabaseSync(':memory:');
  t.after(() => platform.close());
  const app = await startTestServer({ multiAgency: true, programReferenceStore: createProgramReferenceStore(platform, { candidates: [] }) });
  t.after(() => app.close());
  const worker = (await app.signIn('worker')).cookie;
  assert.ok(worker);
  const references = (await app.call(referencesPath, { as: worker })).json.references;
  const shared = references.find(({ program }) => program === 'TAX_CTC');
  const body = { referenceId: shared.id, contentHash: shared.contentHash, sourceCitation: 'Synthetic policy authority, section 3',
    suggestion: 'Check this synthetic source against the applicable tax year.' };
  const send = (payload, options) => app.call(suggestionsPath, { method: 'POST', body: payload, as: worker, ...options });
  assert.equal((await send({ ...body, suggestion: 'too short' })).status, 400);
  assert.equal((await send({ ...body, referenceId: 'liheap-il-fy27-v1' })).status, 409);
  assert.equal((await send(body, { as: null })).status, 401);
  const submitted = await send(body);
  assert.equal(submitted.status, 201, submitted.text);
  const { id } = submitted.json;
  assert.equal((await app.call(suggestionsPath, { as: worker })).status, 403);
  const queue = await app.call(suggestionsPath);
  assert.equal(queue.status, 200, queue.text);
  assert.deepEqual(queue.json.suggestions.map(({ id: suggestionId }) => suggestionId), [id]);
  const review = (options) => app.call(`${suggestionsPath}/${id}/review`, { method: 'POST', body: {}, ...options });
  assert.equal((await review({ as: worker })).status, 403);
  const host = 'pennsylvania-demo.localhost';
  const other = (await app.signIn('tester', undefined, host)).cookie;
  assert.ok(other);
  assert.deepEqual((await app.call(suggestionsPath, { as: other, headers: { host } })).json.suggestions, []);
  assert.equal((await review({ as: other, headers: { host } })).status, 409);
  assert.equal((await review()).status, 200);
  assert.equal((await review()).status, 409);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, []);
  assert.deepEqual((await app.call(referencesPath)).json.references, references, 'reviewing a suggestion never changes a reference');
  assert.equal(verifyAuditLog(app.db).ok, true);
  const events = app.db.prepare("SELECT event, details_json FROM audit_log WHERE event LIKE 'program.reference_correction_%' ORDER BY seq").all();
  assert.deepEqual(events.map(({ event }) => event), ['program.reference_correction_suggested', 'program.reference_correction_reviewed']);
  assert.ok(events.every(({ details_json }) => !details_json.includes(body.suggestion)));
});
