import assert from 'node:assert/strict';
import test from 'node:test';
import { differentRuleResult, originalRuleResult, snapshotMatchLabel } from '../public/evidence-help.js';

test('rule help distinguishes a contradiction, a different result, and an unfinished check', () => {
  assert.match(originalRuleResult('unsat'), /could not fit together/);
  assert.match(originalRuleResult('failed'), /did not finish/);
  assert.match(differentRuleResult('sat'), /A different result was possible/);
  assert.match(differentRuleResult('unsat'), /No different result was possible/);
  assert.match(differentRuleResult('unknown'), /could not rule out/);
  assert.match(differentRuleResult(null), /No result recorded/);
});

test('saved record help distinguishes a match, mismatch, and missing comparison', () => {
  assert.equal(snapshotMatchLabel(true, 'test-fingerprint'), 'The saved record matches its fingerprint.');
  assert.equal(snapshotMatchLabel(false, 'test-fingerprint'), 'The saved record does not match its fingerprint.');
  assert.equal(snapshotMatchLabel(null, 'test-fingerprint'), 'No fingerprint comparison is recorded.');
  assert.equal(snapshotMatchLabel(false, null), 'No fingerprint comparison is recorded.');
});
