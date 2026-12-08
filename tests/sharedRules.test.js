import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSharedRuleRelease, installedSharedRules, compileSharedRules, evaluateSharedRules,
  JurisdictionTree, parseJurisdictionTree, SharedRuleError } from '../src/rules/shared/index.js';
import { startTestServer } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { join } from 'node:path';

const scope = { program: 'snap', jurisdiction: 'US', on: '2026-11-01' };
const facts = (earned = 172900) => ({
  hh: { value: 1, unit: 'count', period: 'none' },
  earned: { value: earned, unit: 'cents', period: 'month' },
  unearned: { value: 0, unit: 'cents', period: 'month' },
  ed: { value: false, unit: 'bool', period: 'none' },
  cat: { value: false, unit: 'bool', period: 'none' },
});
const request = (earned) => ({ scope, targets: ['snap.gross-fail'], facts: facts(earned) });
const jurisdictionTree = parseJurisdictionTree(readFileSync(new URL('../rules/shared/jurisdictions.json', import.meta.url), 'utf8'));
const sharedRulesDirectory = fileURLToPath(new URL('../rules/shared/', import.meta.url));
function fixtureRelease(records) {
  return createSharedRuleRelease(records.map((record, i) => ({
    record, source: { repository: 'test', revision: 'test', path: `rules/US/snap/fixture-${i}.json`, sha256: String(i) },
  })), { revision: 'fictional-rule-shapes' }, jurisdictionTree);
}
const record = (id, expr, unit = 'cents', period = 'month') => ({
  format: 'rule-record/1', id, program: 'snap', jurisdiction: 'US', unit, period, kind: 'computation',
  statement: 'Fictional compiler contract test, not policy.', origin: [],
  versions: [{ status: 'active', effective: { from: '2020-01-01' }, logic: { expr },
    evidence: { tier: 3 }, legal_basis: [{ citation: 'Fictional compiler contract', role: 'explains' }] }],
});

test('the entire installed first-party source release is locally available and every dated version is retained', () => {
  const release = installedSharedRules();
  assert.equal(release.identity.recordCount, 6564);
  assert.equal(release.identity.versionCount, 7188);
  assert.equal(release.identity.revision, '6a3c5216879a3ef01fe4bd63d64441a5882d20c7');
  assert.equal(release.identity.jurisdictionSource.revision, 'e8d2220720fe34ebe9dede295f00f7f7dd0f8f01');
  const selected = release.resolve('snap.param.gross-limit', scope);
  assert.equal(selected.record.versions.length, 2);
  assert.equal(selected.version.value['1'], 172900);
  assert.equal(release.resolve('snap.param.gross-limit', { ...scope, on: '2026-09-30' }).version.value['1'], 169600);
  assert.equal(release.resolve('SNAP.PARAM.GROSS-LIMIT', { ...scope, program: 'SNAP', jurisdiction: 'us' }).version.value['1'], 172900);
});

test('every dated first-party rule version resolves or returns an explicit rule error', () => {
  const release = installedSharedRules();
  const manifest = JSON.parse(readFileSync(new URL('../rules/shared/manifest.json', import.meta.url), 'utf8'));
  const explicitErrors = new Set(['ambiguous_jurisdiction', 'ambiguous_rule', 'authority_required', 'rule_not_available']);
  let tested = 0;
  for (const entry of manifest.records) {
    const record = JSON.parse(readFileSync(join(sharedRulesDirectory, entry.path), 'utf8'));
    for (const version of record.versions) {
      if (!['active', 'retired'].includes(version.status)
        || typeof version.effective?.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version.effective.from)) continue;
      tested++;
      try {
        release.resolve(record.id, {
          program: record.program, jurisdiction: record.jurisdiction, on: version.effective.from,
        });
      } catch (error) {
        assert.ok(error instanceof SharedRuleError, `${record.id} must fail as a typed rule error`);
        assert.ok(explicitErrors.has(error.code), `${record.id} produced an unclassified error: ${error.code}`);
      }
    }
  }
  assert.ok(tested > 0, 'The installed release must contain dated rule versions.');
});

test('the real SNAP expression graph uses material despite annotation text and proves both sides of its actual dated boundary', async () => {
  const release = installedSharedRules();
  assert.equal(release.resolve('snap.gross-fail', scope).record.inputs[0].unit, 'see facts.json');
  for (const [earned, expected] of [[172900, false], [172901, true]]) {
    const result = await evaluateSharedRules(request(earned));
    assert.equal(result.status, 'completed', result.message);
    assert.equal(result.values['snap.gross-fail'], expected);
    assert.equal(result.humanDecision, null);
    assert.ok(result.evidence.solver.proof);
    assert.equal(result.evidence.solver.uniqueness, 'unsat');
    assert.equal(result.evidence.rules.length, 6);
    assert.ok(result.evidence.rules.every((item) => item.source.sha256 && item.versionHash && item.record.origin));
    assert.deepEqual(result.evidence.inputs, facts(earned));
  }
});

test('wrong units, different periods, missing facts and unknown operators stay unresolved, never a policy outcome', async () => {
  const invalid = facts();
  invalid.earned.period = 'year';
  const result = await evaluateSharedRules({ ...request(), facts: invalid });
  assert.equal(result.status, 'needs_attention'); assert.equal(result.code, 'period_mismatch'); assert.equal(result.values, null);
  assert.ok(result.evidence.rules.length > 0);
  const missing = facts(); delete missing.cat;
  assert.equal((await evaluateSharedRules({ ...request(), facts: missing })).code, 'missing_fact');
  const wrong = facts(); wrong.earned.unit = 'count';
  assert.equal((await evaluateSharedRules({ ...request(), facts: wrong })).code, 'unit_mismatch');
  const release = fixtureRelease([record('shape', { op: 'execute', args: [1] })]);
  const unsupported = await evaluateSharedRules({ scope, targets: ['shape'], facts: {} }, { release });
  assert.equal(unsupported.code, 'unsupported_operator'); assert.equal(unsupported.values, null);
});

test('exact percentage rounding, division, integer table keys and failed constraints do not use JavaScript float rounding', async () => {
  const release = fixtureRelease([
    record('round', { op: 'pct', of: { fact: 'amount' }, rate: 12.5, mode: 'half-up' }),
    record('divide', { op: 'div', args: [{ fact: 'amount' }, 0] }),
    { ...record('table', null), kind: 'parameter', versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: { '1': 100, '3': 300 } }] },
    record('lookup', { op: 'lookup', table: 'table', key: { fact: 'size' } }),
  ]);
  const rounded = await evaluateSharedRules({ scope, targets: ['round'],
    facts: { amount: { value: 1004, unit: 'cents', period: 'month' } } }, { release });
  assert.equal(rounded.status, 'completed'); assert.equal(rounded.values.round, 126);
  const divide = await evaluateSharedRules({ scope, targets: ['divide'],
    facts: { amount: { value: 1004, unit: 'cents', period: 'month' } } }, { release });
  assert.equal(divide.status, 'needs_attention'); assert.equal(divide.values, null);
  const gap = await evaluateSharedRules({ scope, targets: ['lookup'],
    facts: { size: { value: 2, unit: 'count', period: 'none' } } }, { release });
  assert.equal(gap.status, 'needs_attention'); assert.equal(gap.values, null);
});

test('ambiguous versions, cycles, replacement authority and bounds are checked from records rather than assumed by identifiers', async () => {
  const base = record('a', { ref: 'b' });
  const cycle = fixtureRelease([base, record('b', { ref: 'a' })]);
  assert.throws(() => compileSharedRules({ release: cycle, scope, targets: ['a'], facts: {} }), { code: 'rule_cycle' });
  const ambiguous = fixtureRelease([{ ...base, versions: [...base.versions, ...base.versions] }]);
  assert.throws(() => ambiguous.resolve('a', scope), { code: 'ambiguous_rule' });
  const federal = { ...record('limit', null), kind: 'parameter', limit: 'max',
    versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: 100 }] };
  const state = { ...record('limit', null), jurisdiction: 'MD',
    versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: 101 }] };
  const layered = { ...scope, jurisdiction: 'MD' };
  assert.throws(() => fixtureRelease([federal, state]).resolve('limit', layered), { code: 'authority_required' });
  const bounded = { ...record('state-value', null), jurisdiction: 'MD', bounded_by: 'limit',
    versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: 101 }] };
  const result = await evaluateSharedRules({ scope: layered, targets: ['state-value'], facts: {} },
    { release: fixtureRelease([federal, bounded]) });
  assert.equal(result.status, 'needs_attention'); assert.equal(result.values, null);
});

test('the pinned jurisdiction graph supplies federal, state and local precedence without caller-selected layers', () => {
  const installed = installedSharedRules();
  assert.equal(installed.isJurisdictionWithin('PHL', 'PA'), true);
  assert.equal(installed.isJurisdictionWithin('PHL', 'US'), true);
  assert.equal(installed.isJurisdictionWithin('NY', 'PA'), false);
  const parameter = (jurisdiction, value, authority) => ({
    ...record('limit', null), jurisdiction, kind: 'parameter', limit: 'max',
    ...(authority ? { authority } : {}),
    versions: [{ status: 'active', effective: { from: '2020-01-01' }, value }],
  });
  const release = fixtureRelease([
    parameter('US', 100),
    parameter('PA', 101, { type: 'option', replaces: 'limit' }),
    parameter('PHL', 102, { type: 'option', replaces: 'limit' }),
  ]);
  const selected = release.resolve('limit', { program: 'snap', jurisdiction: 'phl', on: '2026-11-01' });
  assert.equal(selected.record.jurisdiction, 'PHL');
  assert.equal(selected.version.value, 102);
  assert.deepEqual(selected.history.map((item) => item.jurisdiction), ['PHL', 'PA', 'US']);
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'PHL',
    jurisdictions: ['US', 'NY'], on: '2026-11-01' }), { code: 'invalid_scope' });
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'unknown',
    on: '2026-11-01' }), { code: 'jurisdiction_not_available' });
});

test('the jurisdiction graph rejects competing same-level rules instead of choosing by list order', () => {
  const tree = new JurisdictionTree([
    { id: 'root', name: 'Root', type: 'federal', parents: [] },
    { id: 'left', name: 'Left', type: 'state', parents: ['root'] },
    { id: 'right', name: 'Right', type: 'state', parents: ['root'] },
    { id: 'child', name: 'Child', type: 'local', parents: ['left', 'right'] },
  ]);
  const release = createSharedRuleRelease([
    { record: { ...record('limit', null), jurisdiction: 'left', kind: 'parameter',
      versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: 1 }] },
    source: { repository: 'test', revision: 'test', path: 'left.json', sha256: 'left' } },
    { record: { ...record('limit', null), jurisdiction: 'right', kind: 'parameter',
      versions: [{ status: 'active', effective: { from: '2020-01-01' }, value: 2 }] },
    source: { repository: 'test', revision: 'test', path: 'right.json', sha256: 'right' } },
  ], { revision: 'fictional-multiple-parents' }, tree);
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'child', on: '2026-11-01' }),
    { code: 'ambiguous_jurisdiction' });
  assert.throws(() => new JurisdictionTree([
    { id: 'one', name: 'One', type: 'state', parents: ['two'] },
    { id: 'two', name: 'Two', type: 'state', parents: ['one'] },
  ]), { code: 'invalid_jurisdiction_tree' });
});

test('unused former identifiers are not an active compatibility layer', () => {
  const base = { ...record('current', 1), former_ids: ['unused'] };
  const release = fixtureRelease([base]);
  assert.throws(() => release.resolve('unused', scope), { code: 'rule_not_available' });
  assert.throws(() => { release.resolve('current', scope).record.versions[0].logic.expr = 99; }, TypeError);
  const retired = record('historic', 123);
  retired.versions[0].status = 'retired'; retired.versions[0].effective.to = '2025-12-31';
  const historical = fixtureRelease([retired]);
  assert.equal(historical.resolve('historic', { ...scope, on: '2025-01-01' }).record.id, 'historic');
  assert.throws(() => historical.resolve('historic', scope), { code: 'rule_not_available' });
});

test('typed solver results retain negative integers, exact percentages and literal Unicode text without solver injection', async () => {
  const text = 'A \"quoted\" \\\\u{61} 😃';
  const release = fixtureRelease([
    record('negative', { op: 'sub', args: [0, 1] }, 'count', 'none'),
    record('percentage', 1.25, 'percent', 'none'),
    record('text', { fact: 'label' }, 'text', 'none'),
    record('count-rounding', { op: 'pct', of: { fact: 'population' }, rate: 12.5, mode: 'ceil' }, 'count', 'none'),
  ]);
  const result = await evaluateSharedRules({ scope, targets: ['negative', 'percentage', 'text', 'count-rounding'],
    facts: { label: { value: text, unit: 'text', period: 'none' },
      population: { value: 101, unit: 'count', period: 'none' } } }, { release });
  assert.equal(result.status, 'completed', JSON.stringify({ code: result.code, solver: result.evidence?.solver }));
  assert.equal(result.values.negative, -1);
  assert.deepEqual(result.values.percentage, { exact: '5/4' });
  assert.equal(result.values.text, text);
  assert.equal(result.values['count-rounding'], 13);
});

test('HTTP and platform MCP use the same agency-scoped service, retain evidence, and cannot create a case decision', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const call = (url, options) => app.call(url, options);
  assert.equal((await call('/api/shared-rules?program=SNAP', { anonymous: true })).status, 401);
  const listed = await call('/api/shared-rules?program=SNAP&limit=2');
  assert.equal(listed.status, 200, listed.text); assert.equal(listed.json.records.length, 2);
  assert.equal(listed.json.release.recordCount, 6564);
  const evaluated = await call('/api/shared-rules/policy-tests', { method: 'POST', body: request() });
  assert.equal(evaluated.status, 201, evaluated.text);
  assert.equal(evaluated.json.result.values['snap.gross-fail'], false);
  assert.equal(evaluated.json.purpose, 'policy-test');
  assert.equal(evaluated.json.result.evidence.release.jurisdictionSource.revision, 'e8d2220720fe34ebe9dede295f00f7f7dd0f8f01');
  assert.equal((await call('/api/shared-rules/policy-tests', { method: 'POST',
    body: { ...request(), scope: { ...scope, jurisdictions: ['US', 'MD'] } } })).status, 400);
  const id = evaluated.json.id;
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`)).json.result.evidence.ruleHash,
    evaluated.json.result.evidence.ruleHash);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM program_case_decisions').get().n, 0);
  const otherHost = app.tenants[1].hostnames[0];
  const other = (await app.signIn('tester', undefined, otherHost)).cookie;
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`, { as: other, headers: { host: otherHost } })).status, 404);
  const rpc = await call('/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'read_shared_rule_test', arguments: { runId: id } } } });
  assert.equal(rpc.json.result.structuredContent.id, id);
  assert.equal((await call('/api/admin/staff/tester/program-access', { method: 'PATCH',
    body: { programCode: 'SNAP', granted: false } })).status, 200);
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`)).status, 403);
  assert.equal(verifyAuditLog(app.db).ok, true);
});
