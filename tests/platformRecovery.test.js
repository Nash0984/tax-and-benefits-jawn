import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('platform recovery uses Neon branch recovery instead of app-managed SQLite backups', () => {
  const recoveryModule = new URL('../src/platform/platformRecovery.js', import.meta.url);
  const script = new URL('../scripts/platform-owner.js', import.meta.url);
  const documentation = readFileSync(new URL('../docs/platform-owner.md', import.meta.url), 'utf8');

  assert.equal(existsSync(recoveryModule), false);
  assert.match(documentation, /Neon.*point-in-time/i);
  assert.match(documentation, /changes the branch's full database state/i);
  assert.match(documentation, /read-only/i);
  assert.doesNotMatch(documentation, /DATA_DIRECTORY\/platform\.db|\.pbak|recovery-keygen|recovery-restore/);

  const result = spawnSync(process.execPath, [script.pathname, 'recovery-backup'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '' },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Only setup-owner is supported/);
  assert.doesNotMatch(result.stderr, /DATABASE_URL|password|platform\.db/i);
});
