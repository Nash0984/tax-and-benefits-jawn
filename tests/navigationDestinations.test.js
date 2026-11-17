import test from 'node:test';
import assert from 'node:assert/strict';
import { entryDestinations, navigationDestinations, isCurrentDestination } from '../public/navigationDestinations.js';
import { readDirectoryFilters, directoryFilterUrl } from '../public/programs/filterState.js';

test('entry and shared navigation promote authorized tasks without hiding public services', () => {
  const publicTasks = entryDestinations(null);
  assert.ok(publicTasks.some((item) => item.id === 'person-cases'));
  assert.ok(publicTasks.some((item) => item.id === 'partner'));
  assert.ok(!publicTasks.some((item) => ['staff', 'admin', 'owner'].includes(item.audience)));
  const worker = entryDestinations({ role: 'caseworker' });
  assert.ok(worker.some((item) => item.id === 'cases'));
  assert.ok(!worker.some((item) => item.audience === 'admin'));
  assert.ok(entryDestinations({ role: 'admin' }).some((item) => item.id === 'models'));
  const resident = navigationDestinations({ user: { role: 'admin' } }, '/program-cases.html', '?applicant=1');
  assert.ok(resident.some((item) => item.id === 'person-cases'));
  assert.ok(!resident.some((item) => item.id === 'cases'));
  const staff = navigationDestinations({ user: { role: 'caseworker' } }, '/program-cases.html');
  assert.ok(staff.some((item) => item.id === 'cases'));
  assert.ok(!staff.some((item) => item.id === 'person-cases'));
  assert.equal(isCurrentDestination({ href: '/programs/' }, '/programs/index.html'), true);
  assert.equal(isCurrentDestination({ href: '/program-cases.html', id: 'cases' }, '/program-cases.html', '?applicant=1'), false);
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

test('every staff and administrator destination has exactly one matching current link', () => {
  const staffPaths = ['/caseworker.html', '/program-cases.html', '/review.html', '/support.html'];
  const adminPaths = ['/staff-management.html', '/policy-admin.html', '/program-policy.html', '/ai-provider-settings.html'];
  for (const role of ['caseworker', 'admin']) {
    for (const path of [...staffPaths, ...(role === 'admin' ? adminPaths : [])]) {
      const links = navigationDestinations({ user: { role } }, path);
      assert.deepEqual(links.filter((item) => isCurrentDestination(item, path)).map((item) => item.href), [path],
        `${role} current destination for ${path}`);
      assert.ok(links.every((item) => item.title.trim()), 'Destinations have human-readable titles');
      assert.equal(links.some((item) => item.audience === 'admin'), role === 'admin');
    }
  }
});
