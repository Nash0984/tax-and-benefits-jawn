import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitForCondition } from '../scripts/browser/waitForCondition.js';

test('a browser wait keeps trying while the page is still loading', async () => {
  let calls = 0;
  await waitForCondition(async () => {
    calls += 1;
    if (calls === 1) throw new Error("Cannot read properties of null (reading 'textContent')");
    return calls === 3;
  }, 'ready');
  assert.equal(calls, 3);
});

test('a browser wait fails when the condition never holds, and reports the last page error', async () => {
  await assert.rejects(waitForCondition(async () => false, 'never', { attempts: 2 }), /timed out: never$/);
  await assert.rejects(waitForCondition(async () => { throw new Error('page is broken'); }, 'broken', { attempts: 2 }),
    /timed out: broken \(last error: page is broken\)/);
});
