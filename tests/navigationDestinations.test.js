import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESTINATIONS,
  entryDestinations,
  groupDestinations,
  navigationDestinations,
  primaryNavigationDestinations,
  isCurrentDestination,
} from '../public/navigationDestinations.js';
import { readDirectoryFilters, directoryFilterUrl } from '../public/programs/filterState.js';
import { startTestServer } from './helpers/startTestServer.js';

test('public and entry navigation keeps resident, applicant and partner paths distinct', () => {
  const publicTasks = entryDestinations();
  assert.ok(publicTasks.some((item) => item.id === 'person-cases'));
  assert.ok(publicTasks.some((item) => item.id === 'partner'));
  assert.ok(!publicTasks.some((item) => ['resident-account', 'resident-settings', 'vita-test'].includes(item.id)));
  assert.ok(!publicTasks.some((item) => ['staff', 'admin', 'owner'].includes(item.audience)));
  const worker = entryDestinations({ membership: { role: 'caseworker' }, assignedProgramCodes: ['SNAP'], clerkSignedIn: true });
  assert.ok(worker.some((item) => item.id === 'cases'));
  assert.ok(!worker.some((item) => item.audience === 'admin'));
  assert.ok(entryDestinations({ membership: { role: 'admin' }, clerkSignedIn: true }).some((item) => item.id === 'models'));

  const partner = entryDestinations({ clerkSignedIn: true, partnerMemberships: [{ partnerId: 'pantry-1' }] });
  assert.ok(partner.some((item) => item.id === 'partner'));
  assert.ok(!partner.some((item) => ['person-cases', 'directory'].includes(item.id)));
  assert.ok(!partner.some((item) => ['staff', 'admin', 'owner'].includes(item.audience)));
  const staffAndPartner = entryDestinations({
    membership: { role: 'caseworker' }, assignedProgramCodes: ['SNAP'],
    clerkSignedIn: true, partnerMemberships: [{ partnerId: 'pantry-1' }],
  });
  assert.ok(staffAndPartner.some((item) => item.id === 'cases'));
  assert.ok(staffAndPartner.some((item) => item.id === 'partner'));

  const resident = navigationDestinations({}, '/program-cases.html', '?applicant=1');
  assert.ok(resident.some((item) => item.id === 'resident-account'));
  assert.ok(resident.some((item) => item.id === 'person-cases'));
  assert.ok(resident.some((item) => item.id === 'partner'));
  assert.ok(!resident.some((item) => item.id === 'cases'));
  assert.equal(isCurrentDestination(resident.find((item) => item.id === 'person-cases'), '/program-cases.html', '?applicant=1'), true);

  const signedInResident = navigationDestinations({
    person: { personId: 'resident-account' },
  }, '/program-cases.html');
  assert.ok(signedInResident.some((item) => item.id === 'resident-account'));
  assert.ok(signedInResident.some((item) => item.id === 'person-cases'));
  assert.ok(!signedInResident.some((item) => item.id === 'partner'));
  assert.ok(!signedInResident.some((item) => item.audience === 'staff'));

  const staff = navigationDestinations({
    user: { role: 'caseworker' },
    assignedProgramCodes: ['SNAP'],
  }, '/program-cases.html');
  assert.ok(staff.some((item) => item.id === 'cases'));
  assert.ok(!staff.some((item) => item.id === 'person-cases'));
  const staffOnApplicantQuery = navigationDestinations({
    user: { role: 'caseworker' },
    assignedProgramCodes: ['SNAP'],
  }, '/program-cases.html?applicant=1');
  assert.ok(staffOnApplicantQuery.some((item) => item.id === 'cases'));
  assert.ok(!staffOnApplicantQuery.some((item) => item.id === 'person-cases'));
  assert.equal(isCurrentDestination({ href: '/programs/' }, '/programs/index.html'), true);
  assert.equal(isCurrentDestination({ href: '/program-cases.html', id: 'cases' }, '/program-cases.html', '?applicant=1'), false);

  const signedInPartner = navigationDestinations({
    clerkSignedIn: true,
    partnerMemberships: [{ partnerId: 'pantry-1' }],
  }, '/partner.html');
  assert.ok(signedInPartner.some((item) => item.id === 'partner'));
  assert.ok(!signedInPartner.some((item) => ['person-cases', 'resident-account', 'cases', 'owner'].includes(item.id)));
  assert.ok(!navigationDestinations({ clerkSignedIn: true }, '/partner.html').some((item) => item.id === 'partner'));
});

test('directory query round trip preserves agency defaults, explicit scope and unrelated parameters', () => {
  assert.equal(readDirectoryFilters('', 'CA').jurisdiction, 'CA');
  assert.equal(readDirectoryFilters('?jurisdiction=', 'CA').jurisdiction, '');
  const state = { q: 'food & housing', family: 'SNAP', jurisdiction: 'NJ', category: 'Food' };
  const url = directoryFilterUrl('https://example.org/programs/?campaign=retained#results', state);
  assert.ok(url.includes('campaign=retained'));
  assert.ok(url.endsWith('#results'));
  assert.deepEqual(readDirectoryFilters(new URL(url, 'https://example.org').search, 'CA'), state);
  assert.equal(readDirectoryFilters(`?q=${'a'.repeat(1000)}`).q.length, 200);
});

test('shared navigation follows server session capabilities rather than URL context', () => {
  const visitorAtOwnerUrl = navigationDestinations({}, '/platform-owner.html');
  assert.ok(!visitorAtOwnerUrl.some((item) => item.id === 'owner'));
  const owner = navigationDestinations({ isPlatformOwner: true }, '/');
  assert.ok(owner.some((item) => item.id === 'owner'));

  const unknownRole = navigationDestinations({ user: { role: 'reviewer' } }, '/caseworker.html');
  assert.ok(!unknownRole.some((item) => ['income-review', 'cases', 'evidence', 'staff', 'owner'].includes(item.id)));

  const assignedOtherProgram = navigationDestinations({
    user: { role: 'caseworker' },
    assignedProgramCodes: ['MD_SNAP'],
  }, '/caseworker.html');
  assert.ok(assignedOtherProgram.some((item) => item.id === 'cases'));
  assert.ok(!assignedOtherProgram.some((item) => ['income-review', 'evidence'].includes(item.id)));

  const snapWorker = navigationDestinations({
    user: { role: 'caseworker' },
    assignedProgramCodes: ['SNAP'],
    qcFollowUp: true,
    qcReleaseOperator: true,
    isPlatformOwner: false,
  }, '/caseworker.html');
  assert.ok(snapWorker.some((item) => item.id === 'income-review'));
  assert.ok(snapWorker.some((item) => item.id === 'evidence'));
  assert.ok(snapWorker.some((item) => item.id === 'qc-follow-up'));
  assert.ok(snapWorker.some((item) => item.id === 'qc-release-linking'));
  assert.ok(!snapWorker.some((item) => ['staff', 'owner', 'qc-connection'].includes(item.id)));

  const adminWithoutProgram = navigationDestinations({
    user: { role: 'admin' },
    assignedProgramCodes: [],
    programs: { SNAP: true },
  }, '/staff-management.html');
  assert.ok(adminWithoutProgram.some((item) => item.id === 'staff'));
  assert.ok(adminWithoutProgram.some((item) => item.id === 'qc-connection'));
  assert.ok(!adminWithoutProgram.some((item) => ['cases', 'income-review', 'evidence'].includes(item.id)));

  const vitaAvailable = {
    user: { role: 'caseworker' },
    assignedProgramCodes: ['SNAP'],
    vitaPracticeAvailable: true,
  };
  assert.ok(navigationDestinations(vitaAvailable, '/caseworker.html').some((item) => item.id === 'vita-test'));
  assert.ok(!navigationDestinations(vitaAvailable, '/program-cases.html').some((item) => item.id === 'vita-test'));
});

test('destinations render in non-empty task groups and identify the current route mode', () => {
  const groups = groupDestinations(navigationDestinations({}, '/'));
  assert.ok(groups.some((group) => group.title === 'Find services'));
  assert.ok(groups.some((group) => group.title === 'Your applications and cases'));
  assert.ok(groups.some((group) => group.title === 'For community partners'));
  assert.ok(groups.every((group) => group.items.length > 0));
  assert.ok(DESTINATIONS.every((item) => item.section));
  assert.equal(isCurrentDestination({ id: 'resident-account', href: '/resident' }, '/resident/'), true);
  assert.equal(isCurrentDestination({ id: 'resident-settings', href: '/resident/account' }, '/resident/account'), true);
  assert.equal(isCurrentDestination({ href: '/program-cases.html?applicant=1', id: 'person-cases' },
    '/program-cases.html', ''), false);
  const publicQuick = primaryNavigationDestinations(navigationDestinations({}, '/programs/'));
  assert.deepEqual(publicQuick.map((item) => item.id), ['home', 'directory', 'application', 'person-cases']);
  const ownerQuick = primaryNavigationDestinations(navigationDestinations({ isPlatformOwner: true }, '/platform-owner.html'));
  assert.deepEqual(ownerQuick.map((item) => item.id), ['home', 'owner', 'directory', 'rules']);
  const staffQuick = primaryNavigationDestinations(navigationDestinations({ user: { role: 'caseworker' }, assignedProgramCodes: ['SNAP'] }, '/caseworker.html'));
  assert.deepEqual(staffQuick.map((item) => item.id), ['home', 'cases', 'income-review', 'evidence', 'support']);
  const residentQuick = primaryNavigationDestinations(navigationDestinations({ person: { personId: 'p' } }, '/consent.html'));
  assert.deepEqual(residentQuick.map((item) => item.id), ['home', 'person-cases', 'income', 'consent']);
  const staffGroups = groupDestinations(navigationDestinations({ user: { role: 'admin' }, assignedProgramCodes: ['SNAP'] }, '/support.html'));
  assert.equal(staffGroups[0].id, 'casework', 'staff see their own work first');
  assert.equal(groups[0].id, 'find', 'the public sees services first');
});

test('every staff and administrator destination has one matching current link', () => {
  const staffPaths = ['/caseworker.html', '/program-cases.html', '/review.html', '/support.html'];
  const adminPaths = ['/staff-management.html', '/policy-admin.html', '/program-policy.html', '/ai-provider-settings.html'];
  for (const role of ['caseworker', 'admin']) {
    const session = {
      user: { role },
      assignedProgramCodes: ['SNAP'],
      programs: { SNAP: true },
    };
    for (const path of [...staffPaths, ...(role === 'admin' ? adminPaths : [])]) {
      const links = navigationDestinations(session, path);
      assert.deepEqual(links.filter((item) => isCurrentDestination(item, path)).map((item) => item.href), [path],
        `${role} current destination for ${path}`);
      assert.ok(links.every((item) => item.title.trim()), 'Destinations have human-readable titles');
      assert.equal(links.some((item) => item.audience === 'admin'), role === 'admin');
    }
  }
});

test('visible navigation never substitutes for applicant, program, admin or partner authorization', async (t) => {
  const app = await startTestServer({ seedStaffProgramAccess: false });
  t.after(() => app.close());
  const worker = (await app.signIn('worker')).cookie;

  assert.equal((await app.call('/api/person/program-cases', { anonymous: true })).status, 401);
  assert.equal((await app.call('/api/admin/staff', { as: worker })).status, 403);
  assert.equal((await app.call('/api/cases', { as: worker })).status, 403);
  assert.equal((await app.call('/api/admin/partner-records?status=all', { as: worker })).status, 403);
});
