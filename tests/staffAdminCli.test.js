import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';

test('staff admin CLI refuses to print identifiers or create one-time credentials without a terminal', (t) => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'staff-admin-cli-'));
  t.after(() => rmSync(dataDirectory, { recursive: true, force: true }));
  const script = resolve('scripts/staff-admin.js');
  const commands = [
    ['setup-owner', '--agency', 'synthetic-demo'],
    ['add', 'synthetic_user', 'Synthetic User', 'caseworker', '--agency', 'synthetic-demo'],
    ['list', '--agency', 'synthetic-demo'],
  ];

  for (const command of commands) {
    const env = { ...process.env, DATA_DIRECTORY: dataDirectory };
    delete env.APP_AGENCY_ID;
    delete env.CLERK_SECRET_KEY;
    const result = spawnSync(process.execPath, [script, ...command], { env, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /private interactive Shell/);
    assert.doesNotMatch(result.stdout, /Setup code|Temporary password|synthetic_user|synthetic\.owner/);
  }

  const agencyDirectory = agencyDataDirectory(dataDirectory, 'synthetic-demo', 'synthetic-demo');
  const db = openDatabase(join(agencyDirectory, 'app.db'));
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM staff_users').get().count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM staff_owner_setup').get().count, 0);
  } finally { db.close(); }
});
