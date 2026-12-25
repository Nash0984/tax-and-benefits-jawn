import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'config/ui-screens.json')));
function htmlFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.name === 'auth-build') return [];
    return entry.isDirectory() ? htmlFiles(path) : path.endsWith('.html') ? [relative(root, path)] : [];
  });
}
test('every maintained HTML screen is included in the visual review matrix', () => {
  const covered = new Set(manifest.screens.map((screen) => screen.source));
  for (const path of htmlFiles(join(root, 'public'))) assert.ok(covered.has(path), path);
  assert.equal(new Set(manifest.screens.map((screen) => screen.id)).size, manifest.screens.length);
  for (const { id, source } of manifest.screens) assert.ok(existsSync(join(root, source)), `${id} names a missing file: ${source}`);
  for (const { id, heading } of manifest.screens) assert.ok(heading?.trim(), `${id} does not say which title it must show`);
  assert.deepEqual(manifest.widths, [390, 768, 1280]);
});
test('public, applicant, partner, staff, platform administrator, owner and auth routes remain in scope', () => {
  for (const role of ['public', 'applicant', 'partner', 'staff', 'platform-admin', 'owner']) {
    assert.ok(manifest.screens.some((screen) => screen.audience === role), role);
  }
  for (const path of ['/', '/sign-in', '/sign-up', '/staff-access', '/setup.html']) {
    const covered = path === '/'
      ? manifest.screens.some((screen) => screen.server === 'auth' && screen.path === '/staff-auth.html')
        && manifest.screens.some((screen) => screen.server === 'synthetic' && screen.path === '/')
      : manifest.screens.some((screen) => screen.server === 'auth' && screen.path === path);
    assert.ok(covered, path);
  }
});
test('every explicitly mounted React auth route is represented', () => {
  const source = readFileSync(join(root, 'frontend/oidcAuth.jsx'), 'utf8');
  for (const match of source.matchAll(/<Route path="([^"]+)"/g)) {
    const path = match[1].replace(/\/\*\?$/, '') || '/';
    const covered = path === '/'
      ? manifest.screens.some((screen) => screen.server === 'auth' && screen.path === '/staff-auth.html')
      : manifest.screens.some((screen) => screen.server === 'auth' && screen.path === path);
    assert.ok(covered, path);
  }
});
