import { test } from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process';
test(`canary ${new Date().toISOString()} ${new Date().toString()} child ${execFileSync(process.execPath, ['-p', 'new Date().toISOString()'], { encoding: 'utf8' }).trim()}`, () => assert.fail('canary'));
