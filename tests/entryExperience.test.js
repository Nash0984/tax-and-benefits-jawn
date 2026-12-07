import assert from 'node:assert/strict';
import test from 'node:test';
import { entryExperience } from '../public/entryExperience.js';
import { navigationDestinations, safeAgencyDestination } from '../public/navigationDestinations.js';

test('verified roles have different landings and authorized primary actions', () => {
  const rows = [
    [{ isPlatformOwner: true, clerkSignedIn: true }, 'owner', '/platform-owner.html'],
    [{ membership: { role: 'admin' }, clerkSignedIn: true }, 'admin', '/staff-management.html'],
    [{ membership: { role: 'caseworker' }, assignedProgramCodes: ['MEDICAID'], clerkSignedIn: true },
      'staff', '/program-cases.html'],
    [{ membership: { role: 'caseworker' }, assignedProgramCodes: [], clerkSignedIn: true },
      'staff', '/support.html'],
    [{ partnerMemberships: [{ partnerId: 'hospital' }], clerkSignedIn: true }, 'partner', '/partner.html'],
    [{ residentAccount: true, clerkSignedIn: true }, 'resident', '/resident'],
    [{ personSignedIn: true }, 'person', '/program-cases.html?applicant=1'],
    [{ clerkSignedIn: true, currentAgencyId: 'agency' }, 'unlinked', undefined],
    [{}, 'visitor', undefined],
  ];
  for (const [entry, kind, primary] of rows) {
    const experience = entryExperience(entry);
    assert.equal(experience.kind, kind);
    assert.equal(experience.primaryDestination?.href, primary);
    assert.ok(experience.title && experience.description);
    const available = navigationDestinations({ ...entry, user: entry.membership });
    assert.ok(experience.destinations.every(({ id }) => available.some((item) => item.id === id)));
    if (['staff', 'admin', 'partner', 'owner'].includes(kind)) {
      assert.equal(experience.destinations.some(({ audience }) => audience === 'resident'), false);
    }
    if (kind === 'partner') assert.deepEqual(experience.destinations.map(({ id }) => id), ['partner']);
    if (kind === 'owner') assert.deepEqual(experience.destinations, []);
  }
});

test('entry and shared navigation apply the same program and QC permissions', () => {
  const entry = { membership: { role: 'caseworker' }, assignedProgramCodes: ['MEDICAID'],
    clerkSignedIn: true, programs: { SNAP: true } };
  const ids = entryExperience(entry).destinations.map(({ id }) => id);
  assert.ok(ids.includes('cases') && ids.includes('support'));
  for (const id of ['income-review', 'evidence', 'staff', 'models', 'qc-follow-up', 'qc-release-linking']) {
    assert.equal(ids.includes(id), false);
  }
  assert.ok(entryExperience({ ...entry, qcFollowUp: true }).destinations.some(({ id }) => id === 'qc-follow-up'));
  const both = entryExperience({ ...entry, partnerMemberships: [{ partnerId: 'hospital' }] });
  assert.equal(both.kind, 'staff');
  assert.equal(both.destinations.filter(({ id }) => id === 'partner').length, 1);
});

test('the public agency chooser allows account-free applications and only known internal destinations', () => {
  for (const route of ['/', '/application.html', '/resident', '/resident/account', '/partner.html',
    '/apply.html', '/program-cases.html?applicant=1', '/signin.html', '/staff-auth.html']) {
    assert.equal(safeAgencyDestination(route), route);
  }
  for (const route of ['https://evil.invalid', '//evil.invalid', '/\\evil.invalid', '/api/admin/staff',
    '/caseworker.html', '/application.html?agency=other', 'javascript:alert(1)', null, undefined]) {
    assert.equal(safeAgencyDestination(route), null);
  }
});
