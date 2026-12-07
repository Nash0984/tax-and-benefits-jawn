import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContinuationItems } from '../public/entryContinuation.js';

test('a visitor without a saved session sees no personalized continuation', () => {
  assert.deepEqual(
    buildContinuationItems({}, { application: null }, { hasSavedDraft: false, hasReceipt: false }),
    [],
  );
});

test('a valid applicant session offers its existing SNAP information route', () => {
  const items = buildContinuationItems(
    {},
    { application: { applicationNumber: '4826' } },
    { hasSavedDraft: false, hasReceipt: false },
  );
  assert.deepEqual(items.map(({ href }) => href), ['/apply.html']);
  assert.doesNotMatch(JSON.stringify(items), /4826|applicationNumber/);
});

test('an account-free draft resumes without an applicant code session', () => {
  const items = buildContinuationItems({}, null, { hasSavedDraft: true, hasReceipt: false });
  assert.deepEqual(items.map(({ href }) => href), ['/application.html']);
  assert.equal(items[0].title, 'Resume your application');
});

test('an account-free receipt is distinguished from an agency-received application', () => {
  const items = buildContinuationItems({}, null, { hasSavedDraft: false, hasReceipt: true });
  assert.deepEqual(items.map(({ href }) => href), ['/application.html']);
  assert.equal(items[0].title, 'View your local application receipt');
  assert.match(items[0].description, /does not show receipt by a government agency/);
});

test('a resident case and an account-free application remain separate actions', () => {
  const items = buildContinuationItems(
    { personSignedIn: true },
    null,
    { hasSavedDraft: true, hasReceipt: false },
  );
  assert.deepEqual(items.map(({ href }) => href), ['/program-cases.html?applicant=1', '/application.html']);
});

test('role continuation links remain distinct for platform, agency, partner, and resident roles', () => {
  const roles = [
    [{ isPlatformOwner: true }, '/platform-owner.html'],
    [{ membership: { role: 'admin' }, assignedProgramCodes: ['SNAP'] }, '/staff-management.html'],
    [{ partnerMemberships: [{ partnerId: 'provider' }] }, '/partner.html'],
    [{ residentAccount: true, clerkSignedIn: true }, '/resident'],
    [{ membership: { role: 'caseworker' }, assignedProgramCodes: ['MEDICAID'] }, '/program-cases.html'],
  ];
  for (const [entry, href] of roles) {
    assert.deepEqual(buildContinuationItems(entry, null, null).map(({ href: actual }) => actual), [href]);
  }
});

test('an invalid combined application state creates no resume link', () => {
  assert.deepEqual(
    buildContinuationItems({}, null, { hasSavedDraft: true, hasReceipt: true }),
    [],
  );
});
