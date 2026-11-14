import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';

test('platform MCP uses authenticated agency scope, exact tools and the same audited case evaluation', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const rpc = (method, params, options = {}) => app.call('/api/mcp', { method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method, params }, ...options });
  assert.equal((await rpc('tools/list', {}, { anonymous: true })).status, 401);
  const tools = (await rpc('tools/list')).json.result.tools;
  assert.equal(tools.length, 4);
  assert.ok(!tools.some((tool) => /submit|decision/.test(tool.name)));
  assert.equal((await rpc('tools/call', { name: 'make_decision', arguments: {} })).json.error.code, -32602);
  assert.equal((await rpc('tools/call', { name: 'list_program_packages', arguments: { limit: 99999 } })).json.result.isError, true);
  const listed = (await rpc('tools/call', { name: 'list_program_packages', arguments: { limit: 2 } })).json.result.structuredContent;
  assert.equal(listed.packages.length, 2); assert.equal(listed.nationalLegalCoverageVerified, false);
  const pkg = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
  let view = (await app.call('/api/program-cases', { method: 'POST', body: { packageId: pkg.id, policyDate: '2026-11-10' } })).json;
  view = (await app.call(`/api/program-cases/${view.id}/facts`, { method: 'PUT',
    body: { version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 100000 } } })).json;
  const evaluated = (await rpc('tools/call', { name: 'evaluate_program_case', arguments: { caseId: view.id, version: view.version } })).json.result;
  assert.equal(evaluated.isError, false);
  assert.equal(evaluated.structuredContent.state, 'evaluated');
  assert.ok(evaluated.structuredContent.history[0].solver.proof);
  assert.equal(evaluated.structuredContent.decision, null);
  assert.equal((await rpc('tools/call', { name: 'evaluate_program_case', arguments: { caseId: view.id, version: view.version } })).json.result.isError, true);
  assert.ok(app.db.prepare("SELECT 1 FROM audit_log WHERE event='program.evaluation_completed'").get());
});
