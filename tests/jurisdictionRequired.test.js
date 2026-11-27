import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { findRuleSet, loadRuleSets, snapRuleSetForJurisdiction } from '../src/calculation/snapRules.js';
import { createHandler } from '../src/mcp/server.js';

const ruleSets = loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url)));
const handler = createHandler({ clock: () => new Date(2026, 10, 9) });
const call = (name, args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }).result;
const NOT_LOADED = /Alaska, Hawaii, Guam and the U\.S\. Virgin Islands have their own/;

test('rule sets are found by jurisdiction as well as date', () => {
  assert.equal(findRuleSet(ruleSets, 'SNAP', '2026-11-09', 'MD')?.id, 'snap-fy2027-48-states-dc');
  assert.equal(findRuleSet(ruleSets, 'SNAP', '2026-11-09', 'dc')?.id, 'snap-fy2027-48-states-dc');
  assert.equal(findRuleSet(ruleSets, 'SNAP', '2026-11-09', 'AK'), null);
  assert.equal(snapRuleSetForJurisdiction(ruleSets, 'HI', '2026-11-09').ruleSet, null);
  assert.match(snapRuleSetForJurisdiction(ruleSets, 'HI', '2026-11-09').refusal, NOT_LOADED);
  assert.match(snapRuleSetForJurisdiction(ruleSets, 'PR', '2026-11-09').refusal, /No SNAP rule set here covers PR/);
});

test('every SNAP calculation tool asks for the jurisdiction', () => {
  const calls = [
    ['snap_limits', { householdSize: 1, date: '2026-11-09' }],
    ['snap_benefit', { householdSize: 1, date: '2026-11-09' }],
    ['abawd_status', { age: 40, months: [{ month: '2026-01' }] }],
  ];
  for (const [name, args] of calls) {
    const missing = call(name, args);
    assert.equal(missing.isError, true, name);
    assert.match(missing.content[0].text, /jurisdiction is required/, name);
    assert.equal(call(name, { ...args, jurisdiction: 'MD' }).isError, false, name);
    assert.equal(call(name, { ...args, jurisdiction: 'Maryland' }).isError, true, name);
  }
});

test('the 48 states and DC are served; Alaska, Hawaii, Guam and the Virgin Islands are refused in plain words', () => {
  for (const code of ['AL', 'MD', 'WY', 'DC']) {
    assert.equal(call('snap_limits', { householdSize: 4, date: '2026-11-09', jurisdiction: code }).structuredContent.maximumAllotment, 1023, code);
  }
  for (const code of ['AK', 'HI', 'GU', 'VI']) {
    for (const [name, args] of [['snap_limits', { householdSize: 4 }], ['snap_benefit', { householdSize: 4 }], ['abawd_status', { age: 40, months: [{ month: '2026-01' }] }]]) {
      const refused = call(name, { ...args, jurisdiction: code });
      assert.equal(refused.isError, true, `${name} ${code}`);
      assert.match(refused.content[0].text, name === 'abawd_status' ? /own time-limit provisions/ : NOT_LOADED, `${name} ${code}`);
      assert.match(refused.content[0].text, /I cannot confirm that/);
    }
  }
});

test('abawd_status names the jurisdiction implementation date recorded for a month after the 2025 law', () => {
  const data = call('abawd_status', { jurisdiction: 'MD', age: 60, months: [{ month: '2025-08' }] }).structuredContent;
  assert.equal(data.jurisdiction, 'MD');
  assert.ok(data.notes.some((note) => /MD applied the new age band from 2025-11-01/.test(note)), data.notes.join(' | '));
});

test('an agency rules page answers for its own jurisdiction and refuses another', async (t) => {
  const { startTestServer } = await import('./helpers/startTestServer.js');
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const own = await app.call('/api/rules/tools/snap_limits', { method: 'POST', body: { householdSize: 1, date: '2026-11-09' } });
  assert.equal(own.status, 200, own.text);
  assert.equal(own.json.jurisdiction, 'MD');
  const other = await app.call('/api/rules/tools/snap_limits', { method: 'POST', body: { householdSize: 1, date: '2026-11-09', jurisdiction: 'PA' } });
  assert.equal(other.status, 422);
  assert.match(other.json.message, /answers for MD only/);
});
