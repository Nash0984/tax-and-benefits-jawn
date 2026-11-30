import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromiumPath } from '../scripts/browser/chromiumPath.js';

function directoryWith(...names) {
  const directory = mkdtempSync(join(tmpdir(), 'chromium-path-'));
  for (const name of names) {
    writeFileSync(join(directory, name), '#!/bin/sh\n');
    chmodSync(join(directory, name), 0o755);
  }
  return directory;
}

test('CHROMIUM_PATH wins over anything on PATH', () => {
  const directory = directoryWith('chromium');
  assert.equal(chromiumPath({ CHROMIUM_PATH: '/custom/browser', PATH: directory }), '/custom/browser');
});

test('the first browser name found on PATH is used, in the listed order', () => {
  const directory = directoryWith('google-chrome', 'chromium-browser');
  assert.equal(chromiumPath({ PATH: directory }), join(directory, 'chromium-browser'));
});

test('google-chrome is found when it is the only browser on PATH', () => {
  const directory = directoryWith('google-chrome');
  assert.equal(chromiumPath({ PATH: directory }), join(directory, 'google-chrome'));
});

test('with no browser found, chromium is returned so the error names it', () => {
  assert.equal(chromiumPath({ PATH: directoryWith() }), 'chromium');
  assert.equal(chromiumPath({}), 'chromium');
});
