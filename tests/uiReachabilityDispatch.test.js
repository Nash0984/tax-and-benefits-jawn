import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspectUiReachability } from '../scripts/repository/uiReachability.js';

test('current applicant and support state dispatchers are included beyond their HTML routes', async () => {
  const report = await inspectUiReachability(new URL('../', import.meta.url).pathname);
  const applicant = report.workflowDispatches.find((item) => item.file === 'public/apply.js');
  const steps = applicant.dispatchTables.find((item) => item.variable === 'steps');
  for (const key of ['choose', 'docs', 'done', 'find', 'review-auto', 'send']) {
    assert.ok(steps.branches.some((branch) => branch.key === key), `Missing applicant step ${key}`);
  }
  const support = report.workflowDispatches.find((item) => item.file === 'public/support.js');
  assert.ok(support.navigationControls.length >= 7);
  assert.ok(support.conditionalStates.some((item) => item.value === 'detail'));
  const matrix = JSON.parse(await readFile(new URL('../config/ui-screens.json', import.meta.url), 'utf8'));
  assert.ok(matrix.screens.some((screen) => screen.path === '/support.html'));
  assert.ok(matrix.screens.some((screen) => screen.path === '/apply.html'));
});
