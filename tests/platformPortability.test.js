import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter((path) => path && existsSync(new URL(path, root)));

test('no Replit configuration files are tracked', () => {
  const config = /(^|\/)(\.replit|replit\.md|\.replitignore|\.replit-artifact)(\/|$)/i;
  assert.deepEqual(tracked.filter((path) => config.test(path)), []);
});

test('no @replit packages are declared or locked', () => {
  const manifests = tracked.filter((path) => /(^|\/)package(-lock)?\.json$/.test(path));
  assert.ok(manifests.includes('package.json'));
  assert.deepEqual(manifests.filter((path) => read(path).includes('@replit/')), []);
});

test('no code or build file binds to the Replit runtime', () => {
  // Documents and rule records keep their history, so only files that run or configure a run are read.
  const runtime = /^(src|scripts|public|frontend|config|infra|tests|\.github)\/|^(Dockerfile|package\.json|\.npmrc)$/;
  const binding = /\bREPL_ID\b|\bREPLIT_[A-Z0-9_]+|replit\.(dev|com)\b/i;
  const self = 'tests/platformPortability.test.js';
  const found = tracked.filter((path) => path !== self && runtime.test(path) && binding.test(read(path)));
  assert.deepEqual(found, []);
});
