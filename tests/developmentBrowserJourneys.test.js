import test from 'node:test';
import assert from 'node:assert/strict';
import { openInformationJourney } from '../scripts/browser/workflowJourneys.js';

for (const pending of [false, true]) {
  test(`information journey ${pending ? 'resumes a pending request without waiting for its hidden form' : 'opens a request through the visible form'}`, async () => {
    const waits = [];
    const evaluations = [];
    const paths = [];
    const browser = {
      navigate: async () => {},
      wait: async (condition) => {
        // The real page does not mount the request form while a request is open.
        if (pending && condition.includes('#requested-items')) {
          assert.fail('Pending-request resume must not wait for a hidden form');
        }
        waits.push(condition);
      },
      evaluate: async (script) => evaluations.push(script),
      responsive: async () => {},
      screenshot: async () => {},
    };
    const api = async (path) => {
      paths.push(path);
      if (path.endsWith('/access-code')) {
        return { status: 201, value: { personId: 'synthetic-person', code: 'synthetic-code' } };
      }
      return { status: 200, value: { informationRequests: pending
        ? [{ id: 'retained-request', status: 'open' }] : [{ id: 'old-request', status: 'responded' }] } };
    };
    const access = await openInformationJourney(browser, 'https://example.test', api, { id: 'registered-case' });
    assert.equal(access.id, 'registered-case');
    assert.equal(evaluations.length, pending ? 0 : 1);
    assert.equal(waits.some((condition) => condition.includes('awaiting information')), true);
    assert.deepEqual(paths, ['/api/program-cases/registered-case', '/api/program-cases/registered-case/access-code']);
  });
}

test('information journey refuses an unavailable agency case before navigating or issuing codes', async () => {
  const browser = { navigate: async () => assert.fail('must not navigate') };
  const api = async (path) => {
    assert.equal(path, '/api/program-cases/other-agency-case');
    return { status: 404 };
  };
  await assert.rejects(openInformationJourney(browser, 'https://example.test', api, { id: 'other-agency-case' }),
    /belongs to the authenticated agency/);
});
